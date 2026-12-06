import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

// Notification de fin de repos (séance) ou de méditation : une seule à la fois, identifiant fixe.
// Elle vibre sur le téléphone et sur la montre qui relaie les notifications. (Version web : timer.web.ts.)
const CHANNEL = 'chrono';
const ID = 'chrono-fin';

async function ensureChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Fin de repos et de méditation',
    description: 'Prévient quand le repos entre deux séries ou le minuteur de méditation est fini.',
    // eslint-disable-next-line import/namespace -- AndroidImportance existe bien (enum réexporté que le plugin d'import ne suit pas) ; vérifié par TypeScript.
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 400, 200, 400],
  });
}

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

/** Programme la notification de fin (remplace la précédente). */
export function scheduleTimerEnd(at: Date, title: string, body: string): Promise<void> {
  return enqueue(async () => {
    await clear();
    if (at.getTime() <= Date.now() || !(await Notifications.getPermissionsAsync()).granted) return;
    await ensureChannel();
    await Notifications.scheduleNotificationAsync({
      identifier: ID,
      content: { title, body },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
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
// Bip (ou gong) et vibration à chaque changement, sur le téléphone verrouillé comme sur la montre qui
// relaie les notifications. Canaux à part : le son d'un canal Android ne change plus une fois créé.
const INTERVAL = 'intervalle-';
const SOUND_CHANNEL = { bip: 'intervalles-bip', gong: 'intervalles-gong' } as const;

async function ensureIntervalChannels() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(SOUND_CHANNEL.bip, {
    name: 'Changements d’intervalle',
    description: 'Bip et vibration à chaque changement d’intervalle (fractionné, stretching).',
    // eslint-disable-next-line import/namespace -- voir plus haut.
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'bip.wav',
    vibrationPattern: [0, 300, 150, 300],
  });
  await Notifications.setNotificationChannelAsync(SOUND_CHANNEL.gong, {
    name: 'Début et fin de méditation',
    description: 'Gong au début et à la fin d’une méditation minutée.',
    // eslint-disable-next-line import/namespace -- voir plus haut.
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'gong.wav',
    vibrationPattern: [0, 500],
  });
}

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

/** Remplace les notifications de changement d'intervalle par celles-ci (celles déjà passées sont ignorées). */
export function scheduleIntervalChanges(changes: IntervalChange[], sound: 'bip' | 'gong'): Promise<void> {
  return enqueue(async () => {
    await clearIntervals();
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    await ensureIntervalChannels();
    const now = Date.now();
    for (const [i, c] of changes.entries()) {
      if (c.at.getTime() <= now) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: `${INTERVAL}${i}`,
        content: { title: c.title, body: c.body, data: { kind: 'intervalle' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: c.at, channelId: SOUND_CHANNEL[sound] },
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
