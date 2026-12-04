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
