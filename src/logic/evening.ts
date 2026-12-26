import type { Data, DayKey, Habit, Mood } from "./types";

// Journal du soir (lot 45a1) : habitudes à trois états et question de la note.

/** ✓ fait, ✕ échec, `null` = pas noté (jamais compté comme un échec). */
export type HabitState = "fait" | "echec" | null;

export const habitState = (data: Data, day: DayKey, habitId: string): HabitState =>
  (data.checks[day] ?? []).includes(habitId) ? "fait" : (data.fails[day] ?? []).includes(habitId) ? "echec" : null;

/** Un appui : pas noté → fait → échec → pas noté. */
export const nextHabitState = (s: HabitState): HabitState => (s === null ? "fait" : s === "fait" ? "echec" : null);

export interface EveningHabit {
  habit: Habit;
  state: HabitState;
  /** Heure "HH:MM" si elle a été faite avec l'appli (minuteur, intervalles) ; null si cochée à la main */
  time: string | null;
}

/**
 * « Habitudes du jour » : celles sans heure ce jour-là, hors étapes de la routine (`routineHabits`). Toujours dans
 * l'ordre de création : une habitude notée ne change pas de place sous le doigt.
 */
export function eveningHabits(data: Data, day: DayKey, routineHabits: string[]): EveningHabit[] {
  const elsewhere = new Set([...routineHabits, ...(data.slots[day] ?? []).filter((s) => !s.skipped && !s.routineStep).map((s) => s.habitId)]);
  return data.habits
    .filter((h) => !h.archived && !elsewhere.has(h.id))
    .map((habit) => ({ habit, state: habitState(data, day, habit.id), time: data.checkTimes[day]?.[habit.id] ?? null }));
}

/** Au-delà, les noms des habitudes ne tiendraient plus dans le champ : on dit leur nombre. */
const NAMES_MAX = 40;

/** Espace insécable avant « ? » et « : » : le signe ne passe jamais seul à la ligne. */
const glue = (s: string) => s.replace(/ ([?:])/g, "\u00a0$1");

/** Texte gris de la note : il questionne les échecs, sinon la journée selon l'humeur. */
export function eveningPrompt(mood: Mood | null, failed: string[]): string {
  if (failed.length) {
    const names = failed.join(", ");
    const who = failed.length > 2 || names.length > NAMES_MAX ? `${failed.length} habitude${failed.length > 1 ? "s" : ""}` : names;
    return glue(`${who} : pourquoi as-tu échoué ?\nQue changes-tu demain ?`);
  }
  if (mood === null) return "Une note sur ta journée…";
  return glue(mood < 3 ? "Qu’aurais-tu pu faire mieux ?" : "Qu’as-tu bien fait ?");
}
