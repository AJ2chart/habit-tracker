import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

import { widgetSnapshot, type Data } from '@/logic';

/**
 * Widgets Android (module natif local `modules/aube-widgets`, version 1.7.0 et suivantes). Absent (version
 * web, ancienne version installée) : rien ne se passe. Le widget ne lit jamais la base chiffrée : il n'a que
 * la copie déposée ici (`widgetSnapshot` : blocs des 7 prochains jours et charge de Volt, rien d'autre).
 */
type AubeWidgets = { sync(json: string): void };

const native = Platform.OS === 'android' ? requireOptionalNativeModule<AubeWidgets>('AubeWidgets') : null;

let last = '';
let latest: Data | null = null;
let midnight: ReturnType<typeof setTimeout> | null = null;

function push(data: Data) {
  if (!native) return;
  const json = JSON.stringify(widgetSnapshot(data, new Date()));
  if (json === last) return;
  try {
    native.sync(json);
    last = json;
  } catch {
    // Un widget ne doit jamais gêner l'appli.
  }
}

/** Passage de minuit, appli ouverte : nouvelle copie (la Semaine du widget avance d'un jour). */
function armMidnight() {
  if (midnight) clearTimeout(midnight);
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
  midnight = setTimeout(() => {
    if (latest) push(latest);
    armMidnight();
  }, next.getTime() - now.getTime());
}

/**
 * Met à jour la copie des widgets d'après les données : appelée à chaque rechargement (ouverture de
 * l'appli, retour sur un écran, après chaque changement du planning ou des habitudes) et à minuit.
 * Rien n'est envoyé si la copie n'a pas changé.
 */
export function syncWidgets(data: Data) {
  if (!native) return;
  latest = data;
  push(data);
  armMidnight();
}
