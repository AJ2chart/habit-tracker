import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/**
 * Écran plein au réveil : module natif local `modules/aube-wake` (Android, version 1.6.0 et suivantes).
 * Absent (version web, ancienne version installée) : toutes les fonctions ne font rien, le rappel du
 * matin habituel reste le seul. Version web : wake-screen.web.ts.
 */
type AubeWake = {
  canUseFullScreen(): boolean;
  openFullScreenSettings(): void;
  sync(at: number | null, day: string | null): void;
};

const native = Platform.OS === 'android' ? requireOptionalNativeModule<AubeWake>('AubeWake') : null;

/** Le module natif est présent dans la version installée. */
export const wakeScreenAvailable = () => !!native;

/** Android permet l'écran plein (toujours vrai avant Android 14) ; faux sans le module. */
export function canUseWakeScreen(): boolean {
  try {
    return !!native?.canUseFullScreen();
  } catch {
    return false;
  }
}

/** Ouvre la page Android de l'autorisation « notifications plein écran ». */
export function openWakeScreenSettings() {
  try {
    native?.openFullScreenSettings();
  } catch {
    // Page absente sur ce téléphone : rien à faire.
  }
}

/** Programme le prochain écran du matin (ou l'annule avec null). */
export function syncWakeScreen(target: { day: string; at: Date } | null) {
  try {
    native?.sync(target ? target.at.getTime() : null, target ? target.day : null);
  } catch {
    // L'écran plein ne doit jamais empêcher les rappels habituels.
  }
}
