import { range } from "./dates";
import type { HabitState } from "./evening";
import { isRoutine, isStepDone, morningChecklist, ROUTINE_NAME, type MorningItem, type RoutineStep } from "./routine";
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

/** Identifiant de la routine parmi les habitudes suivies. */
export const ROUTINE_ID = "routine-du-matin";

/** Matins finis et connus d'une période, combien sont complets, et l'étape la plus souvent sautée. */
export interface RoutineSkips {
  known: number;
  held: number;
  top: { label: string; skipped: number; days: number } | null;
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

/** Ce que la routine laisse de côté, du jour `from` au jour `to`. */
export function routineSkips(data: Data, from: DayKey, to: DayKey, today: DayKey): RoutineSkips {
  // Aujourd'hui n'est pas fini : ce qui reste à faire n'est pas « sauté ». Un jour sans routine gardée est inconnu.
  const known = range(from, to).filter((k) => k < today && data.routineDays[k]);
  const steps = new Map<string, { label: string; skipped: number; days: number }>();
  for (const k of known)
    for (const s of data.routineDays[k]) {
      const e = steps.get(s.id) ?? { label: s.label, skipped: 0, days: 0 };
      steps.set(s.id, { label: s.label, days: e.days + 1, skipped: e.skipped + (isStepDone(data, k, s) ? 0 : 1) });
    }
  const [top] = [...steps.values()].filter((s) => s.skipped).sort((a, b) => b.skipped - a.skipped || b.skipped / b.days - a.skipped / a.days);
  return { known: known.length, held: known.filter((k) => isRoutineHeld(data, k)).length, top: top ?? null };
}
