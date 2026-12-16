import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import {
  isBlockReminderObsolete,
  isDayFilled,
  isMorningDone,
  morningMessage,
  morningRepeats,
  plannedBlockReminders,
  plannedMorning,
  plannedReminders,
  signalBanner,
  wakeScreenTarget,
  type Data,
  type MorningSettings,
  type ReminderSettings,
} from '@/logic';

import { syncWakeScreen } from './wake-screen';

const CHANNEL = 'evening-reminder';
const PREFIX = 'reminder-';
const MORNING = 'morning-';
/** Rappels avant les blocs : canal à part, réglable séparément dans Android (et relayé par la montre). */
const BLOCK_CHANNEL = 'block-reminder';
const BLOCK = 'bloc-';

/** Affiche les notifications même quand l'appli est ouverte. (Version web : reminders.web.ts.) */
Notifications.setNotificationHandler({
  // Intervalles et méditation, appli ouverte : l'écran les affiche déjà ; on garde le son et la vibration, sans bandeau.
  handleNotification: async (n) => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: signalBanner(n.request.content.data?.kind),
    shouldShowList: true,
  }),
});

async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Rappels du matin et du soir',
    description: 'Rappelle de noter la nuit et de remplir la journée.',
    // eslint-disable-next-line import/namespace -- AndroidImportance existe bien (enum réexporté que le plugin d'import ne suit pas) ; vérifié par TypeScript.
    importance: Notifications.AndroidImportance.HIGH,
  });
  await Notifications.setNotificationChannelAsync(BLOCK_CHANNEL, {
    name: 'Rappels avant les blocs',
    description: 'Prévient quelques minutes avant un bloc du planning (rendez-vous, séance…).',
    // eslint-disable-next-line import/namespace -- voir plus haut.
    importance: Notifications.AndroidImportance.HIGH,
  });
}

/** Demande l'autorisation d'envoyer des notifications ; renvoie true si elle est accordée. */
export async function requestReminderPermission(): Promise<boolean> {
  await ensureChannel(); // Android : le canal doit exister avant la demande.
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const res = await Notifications.requestPermissionsAsync();
  return res.granted;
}

export async function hasReminderPermission(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}

/**
 * Android 12+ : « Alarmes et rappels », pour que le rappel du matin et les bips d'intervalles sonnent à
 * l'heure même en veille (refusée par défaut depuis Android 14). Toujours vrai ailleurs.
 */
export async function hasExactAlarmPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  return (await Notifications.getExactAlarmPermissionsAsync()).granted;
}

/** Ouvre la page Android « Alarmes et rappels » de l'appli ; renvoie l'état au retour (ou au prochain lancement). */
export async function requestExactAlarmPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  return (await Notifications.requestExactAlarmPermissionsAsync()).granted;
}

let running: Promise<void> | null = null;

/**
 * Reprogramme les rappels des 7 prochains jours (et ceux des blocs des 2 prochains jours) d'après
 * les données actuelles, et retire de l'écran les rappels devenus inutiles : journée remplie,
 * bloc coché ou retiré. Un bloc coché, retiré ou supprimé perd donc son rappel au rechargement suivant.
 * Appelée à chaque rechargement des données ; les appels simultanés sont regroupés.
 */
export function syncReminders(data: Data, settings: ReminderSettings, morning: MorningSettings): Promise<void> {
  const job = async () => {
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      await Promise.all(
        scheduled
          .filter((n) => [PREFIX, MORNING, BLOCK].some((p) => n.identifier.startsWith(p)))
          .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
      );

      // Rappels déjà affichés pour une journée maintenant remplie (ou rappels désactivés) : on les retire.
      const presented = await Notifications.getPresentedNotificationsAsync();
      for (const n of presented) {
        const day = n.request.content.data?.day as string | undefined;
        const id = n.request.identifier;
        if (!day) continue;
        if (id.startsWith(PREFIX) && (!settings.enabled || isDayFilled(data, day, settings.criteria))) await Notifications.dismissNotificationAsync(id);
        if (id.startsWith(MORNING) && (!morning.enabled || isMorningDone(data, day, morning))) await Notifications.dismissNotificationAsync(id);
        const block = n.request.content.data?.block as string | undefined;
        if (id.startsWith(BLOCK) && block && isBlockReminderObsolete(data, day, block)) await Notifications.dismissNotificationAsync(id);
      }

      const blocks = plannedBlockReminders(data, new Date());
      const allowed = await hasReminderPermission();
      // Écran plein au réveil : le prochain matin pas fait ; annulé (et retiré s'il est affiché) une fois le check-in fait.
      syncWakeScreen(allowed ? wakeScreenTarget(data, morning, new Date()) : null);
      if ((!settings.enabled && !morning.enabled && !blocks.length) || !allowed) return;
      await ensureChannel();
      for (const r of blocks) {
        await Notifications.scheduleNotificationAsync({
          identifier: `${BLOCK}${r.id}`,
          content: { title: r.title, body: r.body, data: { day: r.day, block: r.block } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: BLOCK_CHANNEL },
        });
      }
      for (const { day, at } of plannedMorning(data, morning, new Date())) {
        const msg = morningMessage(data, day, morning);
        // Mode insistant : non balayable (Android 13 et avant) et reposté toutes les 20 min pendant 2 h, car
        // depuis Android 14 une notification « en cours » peut être balayée. Toutes disparaissent une fois le check-in fait.
        for (const r of morningRepeats(at, morning.sticky, new Date())) {
          await Notifications.scheduleNotificationAsync({
            identifier: r.repeat ? `${MORNING}${day}-r${r.repeat}` : `${MORNING}${day}`,
            content: { title: msg.title, body: msg.body, data: { day }, sticky: morning.sticky, autoDismiss: !morning.sticky },
            // « alarmClock » : à l'heure exacte même en veille, si Android l'autorise (sinon livraison normale).
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: CHANNEL, delivery: 'alarmClock' },
          });
        }
      }
      for (const { day, at } of plannedReminders(data, settings, new Date())) {
        await Notifications.scheduleNotificationAsync({
          identifier: `${PREFIX}${day}-${at.getHours()}${String(at.getMinutes()).padStart(2, '0')}`,
          content: {
            title: 'Ta journée n’est pas encore remplie',
            body: 'Quelques secondes : humeur, énergie, une note. Touche pour l’ouvrir.',
            data: { day },
            sticky: true, // Android : impossible à balayer ; disparaît quand la journée est remplie.
            autoDismiss: false,
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
        });
      }
    } catch {
      // Les rappels ne doivent jamais empêcher l'appli de fonctionner.
    }
  };
  running = (running ?? Promise.resolve()).then(job);
  return running;
}
