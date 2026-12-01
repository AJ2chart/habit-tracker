import { addDays } from './dates';
import { isMorningDone, type MorningSettings } from './reminders';
import type { Data, DayKey } from './types';

/**
 * Ouverture automatique d'Aube au déverrouillage du téléphone, pendant les plages des routines.
 *
 * Les horaires vivent ici (une seule source) : l'appli les envoie au module natif à chaque
 * chargement des données. Le module natif garde une copie (et les mêmes valeurs par défaut)
 * pour fonctionner après un redémarrage, avant même que l'appli ait été ouverte.
 * Plus tard, un réglage dans l'appli pourra remplacer `AUTO_OPEN_WINDOWS` (voir `autoOpenWindows`).
 */

export type RoutinePeriod = 'morning' | 'evening';

/** Une plage horaire, "HH:MM" → "HH:MM" (fin exclue). Une plage peut passer minuit (début > fin). */
export interface TimeWindow {
  start: string;
  end: string;
}

/** Horaires des plages : à modifier ici. */
export const AUTO_OPEN_WINDOWS: Record<RoutinePeriod, TimeWindow> = {
  morning: { start: '05:00', end: '07:00' },
  evening: { start: '21:00', end: '23:00' },
};

/** Durée de « Plus tard », en minutes. */
export const AUTO_OPEN_SNOOZE_MINUTES = 15;

export const ROUTINE_LABELS: Record<RoutinePeriod, string> = {
  morning: 'Routine du matin',
  evening: 'Entrée du soir',
};

/** Horaires à utiliser : aujourd'hui les constantes ; demain, éventuellement des réglages enregistrés. */
export function autoOpenWindows(_settings?: Record<string, string>): Record<RoutinePeriod, TimeWindow> {
  return AUTO_OPEN_WINDOWS;
}

const minutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

/** Vrai si `hm` ("HH:MM") tombe dans la plage (début inclus, fin exclue). */
export function inWindow(w: TimeWindow, hm: string): boolean {
  const m = minutes(hm);
  const s = minutes(w.start);
  const e = minutes(w.end);
  if (s === e) return false;
  return s < e ? m >= s && m < e : m >= s || m < e;
}

/** Plage en cours à l'heure `hm`, ou null. */
export function periodAt(windows: Record<RoutinePeriod, TimeWindow>, hm: string): RoutinePeriod | null {
  return (Object.keys(windows) as RoutinePeriod[]).find((p) => inWindow(windows[p], hm)) ?? null;
}

/**
 * Jour auquel se rattache la routine : le jour même, sauf pour une plage qui passe minuit,
 * où la partie après minuit compte encore pour la veille.
 */
export function routineDay(w: TimeWindow, today: DayKey, hm: string): DayKey {
  return minutes(w.start) > minutes(w.end) && minutes(hm) < minutes(w.end) ? addDays(today, -1) : today;
}

/** Entrée du soir remplie : humeur ou texte dans le journal du jour. */
export const isEveningDone = (data: Data, day: DayKey) => !!data.journal[day] && (!!data.journal[day].text || data.journal[day].mood !== null);

/**
 * Routine « remplie ». Le matin : toutes les étapes choisies dans Réglages → Rappel du matin.
 * Routine du matin désactivée = rien à remplir, donc considérée comme faite (pas d'ouverture).
 */
export function isRoutineDone(data: Data, day: DayKey, period: RoutinePeriod, morning: MorningSettings): boolean {
  if (period === 'evening') return isEveningDone(data, day);
  return !morning.enabled || isMorningDone(data, day, morning);
}

/** État partagé avec le module natif (copie de ce qu'il garde dans ses SharedPreferences). */
export interface AutoOpenState {
  enabled: boolean;
  /** Dernier jour où chaque routine a été faite */
  done: Partial<Record<RoutinePeriod, DayKey>>;
  /** Dernier jour où chaque routine a été passée (« Passer aujourd'hui ») */
  skipped: Partial<Record<RoutinePeriod, DayKey>>;
  /** Fin du « Plus tard », en millisecondes (0 = aucun) */
  snoozedUntil: number;
}

/** Contexte du téléphone au moment du déverrouillage (lu par le natif). */
export interface UnlockContext {
  now: Date;
  inCall: boolean;
  appInForeground: boolean;
  canDrawOverlays: boolean;
}

const hmOf = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const keyOf = (d: Date): DayKey => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Plage dont la surveillance doit tourner maintenant (service natif actif), ou null.
 * Le « Plus tard » n'arrête pas la surveillance : il suspend seulement les ouvertures.
 * Même règle que `AutoOpenLogic.activePeriod` côté Kotlin.
 */
export function watchingPeriod(state: AutoOpenState, windows: Record<RoutinePeriod, TimeWindow>, now: Date): RoutinePeriod | null {
  if (!state.enabled) return null;
  const hm = hmOf(now);
  const p = periodAt(windows, hm);
  if (!p) return null;
  const day = routineDay(windows[p], keyOf(now), hm);
  if (state.done[p] === day || state.skipped[p] === day) return null;
  return p;
}

/**
 * Faut-il ouvrir Aube à ce déverrouillage ? Renvoie la routine à afficher, ou null.
 * Même règle que `AutoOpenLogic.periodToOpen` côté Kotlin (garder les deux identiques).
 */
export function shouldAutoOpen(state: AutoOpenState, windows: Record<RoutinePeriod, TimeWindow>, ctx: UnlockContext): RoutinePeriod | null {
  const p = watchingPeriod(state, windows, ctx.now);
  if (!p) return null;
  if (ctx.now.getTime() < state.snoozedUntil) return null;
  if (ctx.inCall || ctx.appInForeground || !ctx.canDrawOverlays) return null;
  return p;
}
