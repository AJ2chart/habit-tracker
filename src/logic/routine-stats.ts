import { range } from "./dates";
import { FACTOR_MIN_DAYS, periodStart, SHORT_NIGHT_MIN, type Period } from "./days";
import type { HabitState } from "./evening";
import { heldStats, type HabitStats } from "./habit-stats";
import { isRoutine, isStepDone, morningChecklist, ROUTINE_NAME, type MorningItem, type RoutineStep } from "./routine";
import { sleepMinutes } from "./sleep";
import { compare, type Comparison } from "./sleep-stats";
import type { Data, DayKey, Habit } from "./types";

// ——— Routine du matin gardée jour par jour (lot 44a) : jours passés et Analyse. À part de routine.ts, lu par les rappels. ———

/**
 * Routine affichée un jour : celle des réglages aujourd'hui, celle gardée avec le jour pour un jour passé
 * (aucune avant le lot 44a), aucune pour un jour à venir. [] = pas de routine, le check-in reste au Matin.
 */
export function dayRoutine(data: Data, day: DayKey, today: DayKey, m: { routine: RoutineStep[] }): MorningItem[] {
  if (day > today) return [];
  const items =
    day === today
      ? morningChecklist(data, day, m)
      : (data.routineDays[day] ?? []).map((s): MorningItem => ({ key: s.id, kind: s.kind, label: s.label, done: isStepDone(data, day, s), ...(s.habitId ? { habitId: s.habitId } : {}) }));
  return isRoutine(items) ? items : [];
}

/** Identifiant de la routine dans la liste des habitudes de l'Analyse. */
export const ROUTINE_ID = "routine-du-matin";

export interface RoutineStats {
  /** Comme une habitude visée chaque jour : jours tenus, semaines, humeur du soir avec et sans */
  stats: HabitStats;
  /** Matins connus et finis (avant aujourd'hui) de la période */
  known: number;
  /** Étape la plus souvent sautée, sur les jours où elle était dans la routine (4 au moins) ; null si aucune */
  mostSkipped: { label: string; skipped: number; days: number } | null;
  /** Jours tenus : après une nuit de 6 h ou plus (a), de moins de 6 h (b) */
  byNight: Comparison;
}

/** Routine tenue : toutes les étapes de ce jour-là sont faites. */
export const isRoutineHeld = (data: Data, k: DayKey) => {
  const steps = data.routineDays[k];
  return !!steps?.length && steps.every((s) => isStepDone(data, k, s));
};

/** La routine suivie comme une habitude visée chaque jour ; aujourd'hui n'est pas un échec tant qu'il n'est pas fini. Null tant qu'aucun jour n'a eu de routine. */
export function routineTrack(data: Data, today: DayKey): { habit: Habit; start: DayKey; stateOf: (k: DayKey) => HabitState } | null {
  const [start] = Object.keys(data.routineDays).sort();
  if (!start || start > today) return null;
  return { habit: { id: ROUTINE_ID, name: ROUTINE_NAME, perWeek: 7 }, start, stateOf: (k) => (isRoutineHeld(data, k) ? "fait" : k < today && data.routineDays[k] ? "echec" : null) };
}

/** Suivi de la routine sur la période ; null tant qu'aucun jour n'a eu de routine. */
export function routineStats(data: Data, period: Period, today: DayKey): RoutineStats | null {
  const track = routineTrack(data, today);
  if (!track) return null;
  const { start } = track;
  const from = [periodStart(data, period, today), start].sort()[1];
  // Aujourd'hui n'est pas fini : ce qui reste à faire n'est pas « sauté ». Un jour sans routine gardée est inconnu.
  const known = range(from, today).filter((k) => k < today && data.routineDays[k]);
  const steps = new Map<string, { label: string; skipped: number; days: number }>();
  for (const k of known)
    for (const s of data.routineDays[k]) {
      const e = steps.get(s.id) ?? { label: s.label, skipped: 0, days: 0 };
      steps.set(s.id, { label: s.label, days: e.days + 1, skipped: e.skipped + (isStepDone(data, k, s) ? 0 : 1) });
    }
  const [top] = [...steps.values()].filter((s) => s.skipped && s.days >= FACTOR_MIN_DAYS).sort((a, b) => b.skipped / b.days - a.skipped / a.days || b.skipped - a.skipped);
  const nights = known.flatMap((k) => (data.sleep[k] ? [{ k, minutes: sleepMinutes(data.sleep[k].bed, data.sleep[k].wake) }] : []));
  return {
    stats: heldStats(data, track.habit, start, track.stateOf, period, today),
    known: known.length,
    mostSkipped: top ?? null,
    byNight: compare(
      nights.filter((n) => n.minutes >= SHORT_NIGHT_MIN),
      nights.filter((n) => n.minutes < SHORT_NIGHT_MIN),
      (list) => list.filter((n) => isRoutineHeld(data, n.k)).length,
    ),
  };
}
