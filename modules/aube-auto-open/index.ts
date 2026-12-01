import { requireOptionalNativeModule } from 'expo';

import type { DayKey, RoutinePeriod, TimeWindow } from '@/logic';

/**
 * Ouverture automatique d'Aube au déverrouillage (module natif Android, dossier android/).
 * Sans le module (version web, tests, ancien APK), chaque fonction ne fait rien et
 * `getStatus()` renvoie `available: false` : l'appli ne plante jamais.
 */

export type AutoOpenPermission = 'overlay' | 'exactAlarm' | 'notifications' | 'battery';

export interface AutoOpenStatus {
  available: boolean;
  enabled: boolean;
  /** Service de surveillance en cours */
  watching: boolean;
  activePeriod: RoutinePeriod | null;
  snoozedUntil: number;
  done: Partial<Record<RoutinePeriod, DayKey | null>>;
  skipped: Partial<Record<RoutinePeriod, DayKey | null>>;
  windows: Partial<Record<RoutinePeriod, TimeWindow>>;
  /** Dernier obstacle : "service_blocked" (Android a refusé la surveillance) ou "overlay_missing" */
  problem: string | null;
  sdk: number;
  permissions: Record<AutoOpenPermission, boolean>;
}

interface NativeModule {
  setWindow(period: RoutinePeriod, start: string, end: string): void;
  setRoutineDone(period: RoutinePeriod, date: DayKey, done: boolean): void;
  snooze(minutes: number): number;
  skipToday(period: RoutinePeriod): void;
  setEnabled(enabled: boolean): void;
  getStatus(): AutoOpenStatus;
  openSettings(kind: AutoOpenPermission): boolean;
}

const native = requireOptionalNativeModule<NativeModule>('AubeAutoOpen');

export const UNAVAILABLE: AutoOpenStatus = {
  available: false,
  enabled: false,
  watching: false,
  activePeriod: null,
  snoozedUntil: 0,
  done: {},
  skipped: {},
  windows: {},
  problem: null,
  sdk: 0,
  permissions: { overlay: false, exactAlarm: false, notifications: false, battery: false },
};

/** Exécute un appel natif sans jamais faire planter l'appli. */
function safe<T>(fn: (m: NativeModule) => T, fallback: T): T {
  if (!native) return fallback;
  try {
    return fn(native);
  } catch (e) {
    console.warn('[ouverture auto]', e);
    return fallback;
  }
}

export const isAutoOpenAvailable = () => !!native;

export const setWindows = (windows: Record<RoutinePeriod, TimeWindow>) =>
  safe((m) => (Object.keys(windows) as RoutinePeriod[]).forEach((p) => m.setWindow(p, windows[p].start, windows[p].end)), undefined);

/** Routine faite (ou de nouveau à faire avec `done = false`) pour ce jour. */
export const setRoutineDone = (period: RoutinePeriod, date: DayKey, done = true) => safe((m) => m.setRoutineDone(period, date, done), undefined);

/** « Plus tard » : renvoie l'heure de fin (ms), ou null sans module. */
export const snooze = (minutes = 15): number | null => safe((m) => m.snooze(minutes), null);

export const skipToday = (period: RoutinePeriod) => safe((m) => m.skipToday(period), undefined);

export const setEnabled = (enabled: boolean) => safe((m) => m.setEnabled(enabled), undefined);

export const getStatus = (): AutoOpenStatus => safe((m) => ({ ...UNAVAILABLE, ...m.getStatus() }), UNAVAILABLE);

export const openSettings = (kind: AutoOpenPermission) => safe((m) => m.openSettings(kind), false);
