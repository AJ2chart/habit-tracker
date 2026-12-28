import { addDays, mondayOf, range } from "./dates";
import { FACTOR_MIN_DAYS, moodDays, periodStart, type AnalysisTile, type Period } from "./days";
import { habitState, type HabitState } from "./evening";
import { isStoppedOn } from "./habit-path";
import type { Data, DayKey, Habit } from "./types";

// ——— Analyse : habitudes dans le temps (lot 34) ———

/** Semaines montrées en barres, la semaine en cours comprise. */
export const HABIT_WEEKS = 12;
/** Sous ce nombre de semaines complètes, pas de tendance. */
const TREND_MIN_WEEKS = 3;
/** Humeur du soir : échecs notés nécessaires pour comparer (comme « Tes écarts d’humeur »). */
export const MOOD_MIN_WITHOUT = 2;

export interface HabitWeek {
  /** Lundi */
  week: DayKey;
  /** Jours tenus du lundi au dimanche */
  count: number;
  /** Objectif hebdomadaire actuel atteint */
  reached: boolean;
  current: boolean;
}

export interface HabitStats {
  habit: Habit;
  /** Jours tenus sur `total` jours de la période (depuis le début de l'habitude s'il est plus récent) */
  held: number;
  total: number;
  /** Échecs notés ; le reste (`total` - `held` - `failed`) n'est pas noté */
  failed: number;
  /** De la plus ancienne à la semaine en cours, 12 au plus */
  weeks: HabitWeek[];
  /** Écart en jours par semaine : 2 dernières semaines complètes contre celles d'avant ; null sous 3 semaines complètes */
  delta: number | null;
  /** Humeur du soir moyenne (sur 5) des jours faits et des échecs notés (jamais les jours pas notés) ; null s'il n'y a pas assez de soirs notés */
  mood: { withAvg: number; withDays: number; withoutAvg: number; withoutDays: number } | null;
}

export type HabitTrend = "en hausse" | "en baisse" | "stable";

/** Hausse ou baisse à partir d'un jour par semaine d'écart. */
export const habitTrend = (s: Pick<HabitStats, "delta">): HabitTrend | null =>
  s.delta == null ? null : s.delta >= 1 ? "en hausse" : s.delta <= -1 ? "en baisse" : "stable";

/** Début d'une habitude : sa création, ou son premier jour noté s'il est plus ancien (jour passé noté après coup). */
export function habitStart(data: Data, habit: Habit, today: DayKey): DayKey {
  let first = habit.createdOn ?? today;
  for (const [k, ids] of [...Object.entries(data.checks), ...Object.entries(data.fails)]) if (k < first && ids.includes(habit.id)) first = k;
  return first < today ? first : today;
}

export const habitStats = (data: Data, habit: Habit, period: Period, today: DayKey): HabitStats =>
  heldStats(data, habit, habitStart(data, habit, today), (k) => habitState(data, k, habit.id), period, today, (k) => isStoppedOn(habit, k));

/** Calcul commun à une habitude et à la routine du matin (lot 44a) : `stateOf` dit si un jour est tenu, manqué ou inconnu, à partir de `start` ; `off` : jour où l'habitude était arrêtée, jamais « pas noté ». */
export function heldStats(data: Data, habit: Habit, start: DayKey, stateOf: (k: DayKey) => HabitState, period: Period, today: DayKey, off: (k: DayKey) => boolean = () => false): HabitStats {
  const count = (a: DayKey, b: DayKey, state: HabitState) => range(a, b).filter((k) => stateOf(k) === state).length;
  // « Tout » part du début de l'habitude, même si rien d'autre n'était encore noté dans l'appli.
  const periodFrom = period === "all" ? start : periodStart(data, period, today);
  const from = periodFrom > start ? periodFrom : start;
  const thisWeek = mondayOf(today);
  const weeks: HabitWeek[] = [];
  for (let week = mondayOf(from); week <= thisWeek; week = addDays(week, 7)) {
    const held = count(week, addDays(week, 6), "fait");
    weeks.push({ week, count: held, reached: held >= habit.perWeek, current: week === thisWeek });
  }
  // Semaine complète : finie, et entièrement dans la période (une semaine entamée, ou d'arrêt, ferait croire à une baisse).
  const full = weeks.filter((w) => !w.current && w.week >= from && !range(w.week, addDays(w.week, 6)).some(off)).map((w) => w.count);
  const avg = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  const moods = moodDays(data, from, today);
  const evenings = (state: HabitState) => moods.filter((k) => stateOf(k) === state).map((k) => data.journal[k].mood! + 1);
  const withMood = evenings("fait");
  const withoutMood = evenings("echec");
  return {
    habit,
    held: count(from, today, "fait"),
    failed: count(from, today, "echec"),
    total: range(from, today).filter((k) => stateOf(k) || !off(k)).length,
    weeks: weeks.slice(-HABIT_WEEKS),
    delta: full.length < TREND_MIN_WEEKS ? null : avg(full.slice(-2)) - avg(full.slice(0, -2)),
    mood:
      withMood.length < FACTOR_MIN_DAYS || withoutMood.length < MOOD_MIN_WITHOUT
        ? null
        : { withAvg: avg(withMood), withDays: withMood.length, withoutAvg: avg(withoutMood), withoutDays: withoutMood.length },
  };
}

/** Habitudes suivies (non archivées), dans leur ordre habituel. */
export const allHabitStats = (data: Data, period: Period, today: DayKey): HabitStats[] =>
  data.habits.filter((h) => !h.archived).map((h) => habitStats(data, h, period, today));

const shortName = (name: string) => (name.length > 26 ? `${name.slice(0, 25).trimEnd()}…` : name);

/** « 4 habitudes suivies · Méditation en hausse » : l'habitude qui bouge le plus, sans score global. */
export function habitTile(stats: Pick<HabitStats, "habit" | "delta">[]): AnalysisTile {
  const n = stats.length;
  const known = stats.filter((s) => s.delta != null);
  const [top] = known.filter((s) => habitTrend(s) !== "stable").sort((a, b) => Math.abs(b.delta!) - Math.abs(a.delta!));
  const line = !n
    ? "aucune pour l’instant"
    : top
      ? `${shortName(top.habit.name)} ${habitTrend(top)}`
      : known.length
        ? "pas de grand changement"
        : "tendance après 3 semaines complètes";
  return { value: n, unit: n > 1 ? "habitudes suivies" : "habitude suivie", line };
}
