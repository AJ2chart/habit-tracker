import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { OLD_SIGNAL_CHANNELS, SIGNAL_CHANNELS, intervalSignal, type SignalKind } from '@/logic';

// Signaux des chronos (lot 17) : une catégorie Android par cas (src/logic/signals.ts), qui sonne et vibre
// sur le téléphone verrouillé comme sur la montre qui relaie les notifications. (Version web : timer.web.ts.)
const ID = 'chrono-fin';

let channelsReady: Promise<void> | null = null;
/** Crée les trois catégories et supprime les anciennes (une fois par lancement de l'appli). */
export function setupSignalChannels(): Promise<void> {
  if (Platform.OS !== 'android') return Promise.resolve();
  channelsReady ??= (async () => {
    for (const old of OLD_SIGNAL_CHANNELS) await Notifications.deleteNotificationChannelAsync(old);
    for (const ch of Object.values(SIGNAL_CHANNELS))
      await Notifications.setNotificationChannelAsync(ch.id, {
        name: ch.name,
        description: ch.description,
        importance:
          ch.importance === 'high'
            ? // eslint-disable-next-line import/namespace -- AndroidImportance existe bien (enum réexporté que le plugin d'import ne suit pas) ; vérifié par TypeScript.
              Notifications.AndroidImportance.HIGH
            : // eslint-disable-next-line import/namespace -- voir plus haut.
              Notifications.AndroidImportance.DEFAULT,
        sound: ch.sound,
        vibrationPattern: ch.vibration,
      });
  })().catch(() => {
    channelsReady = null; // réessayé à la prochaine demande
  });
  return channelsReady;
}
const ensureChannel = setupSignalChannels;

// Les demandes passent l'une après l'autre : « +15 s » tapé vite ne laisse jamais deux notifications.
let queue: Promise<void> = Promise.resolve();
const enqueue = (job: () => Promise<void>) => {
  queue = queue.then(job).catch(() => {
    // Une notification ratée ne doit jamais bloquer la séance.
  });
  return queue;
};

const clear = async () => {
  await Notifications.cancelScheduledNotificationAsync(ID);
  await Notifications.dismissNotificationAsync(ID);
};

/** Programme la notification de fin de repos ou de méditation minutée (remplace la précédente). */
export function scheduleTimerEnd(at: Date, title: string, body: string, kind: Extract<SignalKind, 'repos' | 'meditation'>): Promise<void> {
  return enqueue(async () => {
    await clear();
    if (at.getTime() <= Date.now() || !(await Notifications.getPermissionsAsync()).granted) return;
    await ensureChannel();
    await Notifications.scheduleNotificationAsync({
      identifier: ID,
      content: { title, body, data: { kind } },
      // Fin de repos : « alarmClock », à l'heure exacte même téléphone en veille (autorisation « Alarmes et
      // rappels » ; sans elle, livraison normale). La méditation garde la livraison habituelle.
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: at,
        channelId: SIGNAL_CHANNELS[kind].id,
        ...(kind === 'repos' ? { delivery: 'alarmClock' as const } : {}),
      },
    });
  });
}

/** Annule la notification de fin (repos passé, pause, écran quitté) et la retire si elle est affichée. */
export function cancelTimerEnd(): Promise<void> {
  return enqueue(clear);
}

/** Demande l'autorisation des notifications au début d'une séance ou d'une méditation. */
export async function requestTimerPermission(): Promise<boolean> {
  await ensureChannel();
  if ((await Notifications.getPermissionsAsync()).granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

// ——— Intervalles : une notification par changement, programmée d'avance ———
// Catégorie « Intervalles » (bip) ou « Méditation » (gong) selon le son choisi pour la séquence.
const INTERVAL = 'intervalle-';

const clearIntervals = async () => {
  const ids = (await Notifications.getAllScheduledNotificationsAsync()).map((n) => n.identifier);
  const shown = (await Notifications.getPresentedNotificationsAsync()).map((n) => n.request.identifier);
  await Promise.all([
    ...ids.filter((id) => id.startsWith(INTERVAL)).map((id) => Notifications.cancelScheduledNotificationAsync(id)),
    ...shown.filter((id) => id.startsWith(INTERVAL)).map((id) => Notifications.dismissNotificationAsync(id)),
  ]);
};

export interface IntervalChange {
  at: Date;
  title: string;
  body: string;
}

let direct = 0;
/**
 * Lot 22 — Signal immédiat, déclenché par l'écran à l'heure exacte quand l'appli est ouverte : même catégorie
 * (son, vibration, montre) que les notifications programmées, mais sans le retard d'Android sur une alarme
 * programmée (1 à 2 s vus sur le téléphone). Hors de la file : rien ne doit le retarder. L'écran ne l'appelle
 * que si les notifications sont autorisées (sinon il vibre lui-même).
 */
export async function signalIntervalNow(title: string, body: string, sound: 'bip' | 'gong'): Promise<void> {
  try {
    await ensureChannel();
    const kind = intervalSignal(sound);
    const prev = `${INTERVAL}direct-${direct}`;
    direct += 1;
    await Notifications.scheduleNotificationAsync({
      identifier: `${INTERVAL}direct-${direct}`,
      content: { title, body, data: { kind } },
      trigger: { channelId: SIGNAL_CHANNELS[kind].id },
    });
    // Le signal précédent est retiré de la liste : un seul à la fois.
    void Notifications.dismissNotificationAsync(prev).catch(() => {});
  } catch {
    // Un signal raté ne doit jamais bloquer la séquence.
  }
}

/** Remplace les notifications de changement d'intervalle par celles-ci (celles déjà passées sont ignorées). */
export function scheduleIntervalChanges(changes: IntervalChange[], sound: 'bip' | 'gong'): Promise<void> {
  return enqueue(async () => {
    await clearIntervals();
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    await ensureChannel();
    const kind = intervalSignal(sound);
    const now = Date.now();
    for (const [i, c] of changes.entries()) {
      if (c.at.getTime() <= now) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: `${INTERVAL}${i}`,
        content: { title: c.title, body: c.body, data: { kind } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: c.at, channelId: SIGNAL_CHANNELS[kind].id },
      });
    }
  });
}

/** Annule les changements à venir et retire ceux affichés (pause, arrêt, écran quitté). */
export function cancelIntervalChanges(): Promise<void> {
  return enqueue(clearIntervals);
}

/** Notifications autorisées : sinon l'écran vibre lui-même aux changements (appli ouverte seulement). */
export async function hasTimerPermission(): Promise<boolean> {
  return (await Notifications.getPermissionsAsync()).granted;
}
