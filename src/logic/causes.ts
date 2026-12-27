import { addDays, range } from "./dates";
import { periodStart, type Period } from "./days";
import { habitState, isEveningWritten } from "./evening";
import { habitStart } from "./habit-stats";
import type { Data, DayKey, Habit } from "./types";

// ——— Analyse : causes des échecs d'une habitude (lot 45b2) ———

/** Une cause absente depuis ce nombre de jours peut être « réglée ». */
export const SETTLE_DAYS = 30;
/** Soirs remplis sur ces 30 jours pour le croire : trop de soirs vides cacheraient la cause. */
export const SETTLE_MIN_EVENINGS = 25;

export interface CauseLine {
  id: string;
  name: string;
  settled: boolean;
  /** Échecs de la période avec cette cause */
  count: number;
  /** Même nombre sur la période d'avant ; null si elle n'était pas suivie en entier */
  previous: number | null;
  /** Jours sans cette cause, s'il est temps de demander « Réglée ? » ; null sinon */
  askAfter: number | null;
}

export interface HabitCauses {
  /** Les plus fréquentes d'abord, puis les réglées */
  lines: CauseLine[];
  /** Jour où la période d'avant sera suivie en entier ; null si elle l'est déjà, ou sur « Tout » */
  comparedOn: DayKey | null;
}

/** Premier jour où un échec a été noté : avant, l'appli ne connaissait que les coches. */
const firstFail = (data: Data): DayKey | undefined => [...Object.entries(data.fails), ...Object.entries(data.sessionFails)].flatMap(([k, ids]) => (ids.length ? [k] : [])).sort()[0];

/**
 * Jours depuis la dernière fois où la cause a été choisie, si « Réglée ? » peut être demandé : absente partout depuis
 * 30 jours, soirs remplis, et chaque habitude qu'elle touchait faite entre-temps, sans échec resté sans cause.
 */
function settleAfter(data: Data, causeId: string, today: DayKey): number | null {
  const uses = Object.entries(data.failCauses).flatMap(([k, fails]) => Object.entries(fails).flatMap(([target, ids]) => (ids.includes(causeId) ? [{ k, target }] : [])));
  const last = uses.map((u) => u.k).sort().at(-1);
  if (!last || last > addDays(today, -SETTLE_DAYS)) return null;
  const window = range(addDays(today, 1 - SETTLE_DAYS), today);
  if (window.filter((k) => isEveningWritten(data, k)).length < SETTLE_MIN_EVENINGS) return null;
  const habits = data.habits.filter((h) => !h.archived && uses.some((u) => u.target === h.id));
  const ok = habits.every((h) => {
    const states = window.map((k) => habitState(data, k, h.id));
    return states.includes("fait") && window.every((k, i) => states[i] !== "echec" || !!data.failCauses[k]?.[h.id]?.length);
  });
  return ok ? range(last, today).length - 1 : null;
}

/** Une cause des échecs d'un mois ; `id` null : échecs sans cause choisie. */
export interface FailReason {
  id: string | null;
  name: string;
  count: number;
  settled: boolean;
  /** Jours sans cette cause, s'il est temps de demander « Réglée ? » (`ask`) ; null sinon */
  askAfter: number | null;
}

/** « Pourquoi tu échoues » (lot 56a) : les causes des échecs de `from` à `to`. `ask` : avec celles à régler, même absentes. */
export function failReasons(data: Data, habitId: string, from: DayKey, to: DayKey, today: DayKey, ask: boolean): FailReason[] {
  const fails = range(from, to).filter((k) => habitState(data, k, habitId) === "echec");
  const causes = (k: DayKey) => data.failCauses[k]?.[habitId] ?? [];
  const lines = data.causes.flatMap((x): FailReason[] => {
    const count = fails.filter((k) => causes(k).includes(x.id)).length;
    const known = ask && !x.settledOn && Object.values(data.failCauses).some((f) => f[habitId]?.includes(x.id));
    const askAfter = known ? settleAfter(data, x.id, today) : null;
    return count || askAfter ? [{ id: x.id, name: x.name, count, settled: !!x.settledOn, askAfter }] : [];
  });
  const bare = fails.filter((k) => !causes(k).length).length;
  if (bare) lines.push({ id: null, name: "sans cause", count: bare, settled: false, askAfter: null });
  return lines.sort((a, b) => b.count - a.count || Number(!a.id) - Number(!b.id) || a.name.localeCompare(b.name));
}

/** Causes des échecs d'une habitude sur la période, comparées à la période d'avant. */
export function habitCauses(data: Data, habit: Habit, period: Period, today: DayKey): HabitCauses {
  const start = habitStart(data, habit, today);
  const from = period === "all" ? start : periodStart(data, period, today);
  const length = range(from, today).length;
  const before = addDays(from, -length);
  const times = (id: string, a: DayKey, b: DayKey) => range(a, b).filter((k) => data.failCauses[k]?.[habit.id]?.includes(id)).length;
  // La période d'avant ne se compare que suivie en entier : quelques jours notés donneraient une fausse hausse.
  const known = [start, firstFail(data) ?? today].sort()[1];
  const comparable = period !== "all" && known <= before;
  const lines = data.causes.flatMap((x): CauseLine[] => {
    const ever = Object.values(data.failCauses).some((fails) => fails[habit.id]?.includes(x.id));
    if (!ever) return [];
    const line = {
      id: x.id,
      name: x.name,
      settled: !!x.settledOn,
      count: times(x.id, from, today),
      previous: comparable ? times(x.id, before, addDays(from, -1)) : null,
      askAfter: x.settledOn ? null : settleAfter(data, x.id, today),
    };
    return line.settled || line.count || line.previous || line.askAfter ? [line] : [];
  });
  lines.sort((a, b) => Number(a.settled) - Number(b.settled) || b.count - a.count || (b.previous ?? 0) - (a.previous ?? 0) || a.name.localeCompare(b.name));
  return { lines, comparedOn: period === "all" || comparable ? null : addDays(known, 2 * length - 1) };
}
