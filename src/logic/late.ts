// Tâches en retard (lot 53) : depuis quand, à partir de quand elles remontent en haut de la liste, et ce que devient un report.
import { addDays, fromKey } from "./dates";
import type { DayKey, Slot } from "./types";

/** Une tâche notée à la volée n'est en retard qu'au bout de 3 jours ; prévue exprès pour un jour, dès le lendemain. */
const LOOSE_DAYS = 3;

const daysBetween = (a: DayKey, b: DayKey) => Math.round((fromKey(b).getTime() - fromKey(a).getTime()) / 86_400_000);

/** Ni séance, ni rendez-vous, ni rien de ce qui se répète (habitude comprise). */
export const isTask = (s: Partial<Slot>): boolean =>
  (s.kind ?? "tache") === "tache" && !s.ruleId && !s.habitId && !s.routineStep;

/** Jour où la tâche était prévue au départ ; d'avant le lot 53, il se déduit de ses jours de report. */
export const originOf = (s: Pick<Slot, "date"> & Partial<Slot>): DayKey => s.origin ?? addDays(s.date, -(s.carried ?? 0));

/** Jours de retard d'une tâche sans heure ; 0 si elle n'est pas en retard, ou reportée à un jour qui n'est pas encore là. */
export function lateDays(s: Slot, today: DayKey): number {
  if (!isTask(s) || !s.untimed || s.done || s.skipped || s.date > today) return 0;
  const n = daysBetween(originOf(s), today);
  return n >= (s.placed ? 1 : LOOSE_DAYS) ? n : 0;
}

/** Tâches d'un jour, les retards d'abord et le plus ancien en haut ; le reste garde son ordre. */
export function withLate(slots: Slot[], day: DayKey, today: DayKey): { slot: Slot; late: number }[] {
  return slots.map((slot) => ({ slot, late: day === today ? lateDays(slot, today) : 0 })).sort((a, b) => b.late - a.late);
}

/** Tâches montrées à part dans « Prépare ta journée » (lot 54b) : trois au plus, pour décider sans se noyer. */
const LATE_SHOWN = 3;

/**
 * « En retard » et « Tâches » de « Prépare ta journée » (lot 54b), à partir de la liste de `withLate` : les plus en retard
 * à part, le reste avec les autres tâches. Une tâche gardée pour aujourd'hui (`kept`) est décidée : elle passe dans « Tâches ».
 */
export function splitLate<T extends { slot: Slot; late: number }>(tasks: T[], kept: string[]): { late: T[]; rest: T[] } {
  const late = tasks.filter((t) => t.late && !kept.includes(t.slot.id)).slice(0, LATE_SHOWN);
  return { late, rest: tasks.filter((t) => !late.includes(t)) };
}

/** Reports au bout desquels une tâche ne se repousse plus : elle se fait ou se supprime (lot 54b). */
const MAX_POSTPONED = 3;
export const mustDecide = (s: Slot, today: DayKey): boolean => isTask(s) && !s.done && s.date <= today && (s.postponed ?? 0) >= MAX_POSTPONED;

/** Plus la tâche attend, plus son retard ressort : 0 (1 ou 2 jours), 1 (dès 3), 2 (dès 7). */
export const lateTone = (days: number): 0 | 1 | 2 => (days >= 7 ? 2 : days >= 3 ? 1 : 0);

/**
 * Ce que l'appli retient d'une tâche déplacée au jour `to`. Due aujourd'hui ou avant, son retard compte toujours depuis le
 * départ, et partir plus loin qu'aujourd'hui est un report de plus. Pas encore due, ou notée à la volée aujourd'hui même :
 * elle est seulement placée à ce jour.
 */
export function rescheduled(s: Pick<Slot, "date"> & Partial<Slot>, to: DayKey, today: DayKey): { origin: DayKey; postponed: number } {
  const origin = originOf(s);
  const due = origin < today || (origin === today && !!s.placed);
  return { origin: due ? origin : to, postponed: (s.postponed ?? 0) + (due && to > today && to > s.date ? 1 : 0) };
}

/** La copie encore à faire d'une tâche ratée, où qu'elle soit : la tâche n'existe qu'une fois. */
export const pendingCopy = (slots: Record<DayKey, Slot[]>, s: Slot): Slot | undefined => {
  const root = s.copyOf ?? s.id;
  return Object.values(slots)
    .flat()
    .find((x) => x.copyOf === root && x.id !== s.id && !x.done && !x.copied);
};
