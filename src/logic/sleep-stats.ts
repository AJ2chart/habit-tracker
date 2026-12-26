import { addDays, mondayOf, plural, range } from "./dates";
import { daySummary, FACTOR_MIN_DAYS, periodStart, SHORT_NIGHT_MIN, type AnalysisTile, type Period } from "./days";
import { MOOD_MIN_WITHOUT } from "./habit-stats";
import { formatDuration, sleepMinutes } from "./sleep";
import type { Data, DayKey } from "./types";

// ——— Analyse : sommeil et croisements (lot 35) ———
// Une nuit est rattachée au jour du réveil : celle qui suit une séance est notée le lendemain de la séance.

/**
 * Comparaison de deux groupes de jours. Sans assez de jours (4 d'un côté, 2 de l'autre), elle ne contient
 * aucune valeur, seulement les jours qui manquent de chaque côté.
 */
export type Comparison<T = number> =
  | { ready: true; a: { days: number; value: T }; b: { days: number; value: T } }
  | { ready: false; missing: [number, number] };

const mean = (list: number[]) => list.reduce((x, y) => x + y, 0) / list.length;

export function compare<S, T>(a: S[], b: S[], value: (list: S[]) => T): Comparison<T> {
  const [needA, needB] = a.length >= b.length ? [FACTOR_MIN_DAYS, MOOD_MIN_WITHOUT] : [MOOD_MIN_WITHOUT, FACTOR_MIN_DAYS];
  if (a.length < needA || b.length < needB) return { ready: false, missing: [Math.max(0, needA - a.length), Math.max(0, needB - b.length)] };
  return { ready: true, a: { days: a.length, value: value(a) }, b: { days: b.length, value: value(b) } };
}

/** « Pas encore de quoi comparer : il manque 2 soirs après une nuit de moins de 6 h. » */
export function missingLine(missing: [number, number], unit: string, sides: [string, string]): string {
  const parts = missing.flatMap((n, i) => (n ? [`${plural(n, unit)} ${sides[i]}`] : []));
  return `Pas encore de quoi comparer\u00a0: il manque ${parts.join(" et ")}.`;
}

/** Semaines montrées au plus sur « Tout » : au-delà, les barres seraient trop fines sur un téléphone. */
export const SLEEP_WEEKS = 52;

export interface SleepBar {
  /** Jour du réveil (barre d'une nuit) ou lundi (barre d'une semaine) */
  day: DayKey;
  /** Durée de la nuit, ou moyenne de la semaine ; null si rien n'est noté */
  minutes: number | null;
}

export interface SleepStats {
  nights: number;
  /** Durée moyenne, en minutes */
  minutes: number;
  short: number;
  /** Réveils par nuit, sur les nuits où ils sont notés ; null si aucune */
  awakenings: number | null;
  by: "nuit" | "semaine";
  /** De la plus ancienne à la plus récente, nuits ou semaines sans donnée comprises */
  bars: SleepBar[];
  /** Humeur du soir (sur 5) : nuit de 6 h ou plus (a), de moins de 6 h (b) */
  moodByLength: Comparison;
  /** Humeur du soir (sur 5) : 0 ou 1 réveil (a), 2 ou plus (b) */
  moodByAwakenings: Comparison;
}

const nightMinutes = (data: Data, k: DayKey): number | null => {
  const n = data.sleep[k];
  return n ? sleepMinutes(n.bed, n.wake) : null;
};

/** Sommeil sur la période ; null sans aucune nuit notée. */
export function sleepStats(data: Data, period: Period, today: DayKey): SleepStats | null {
  const days = range(periodStart(data, period, today), today);
  const nights = days.flatMap((day) => {
    const minutes = nightMinutes(data, day);
    const mood = data.journal[day]?.mood;
    return minutes == null ? [] : [{ day, minutes, awakenings: data.sleep[day].awakenings, mood: mood == null ? null : mood + 1 }];
  });
  if (!nights.length) return null;
  const average = (list: { minutes: number }[]) => (list.length ? Math.round(mean(list.map((n) => n.minutes))) : null);
  const bars: SleepBar[] =
    period === "30"
      ? days.map((day) => ({ day, minutes: nightMinutes(data, day) }))
      : [...new Set(days.map(mondayOf))].slice(-SLEEP_WEEKS).map((day) => ({ day, minutes: average(nights.filter((n) => mondayOf(n.day) === day)) }));
  const awake = nights.flatMap((n) => (n.awakenings == null ? [] : [n.awakenings]));
  const evenings = nights.flatMap((n) => (n.mood == null ? [] : [{ ...n, mood: n.mood }]));
  const mood = (list: typeof evenings) => mean(list.map((n) => n.mood));
  return {
    nights: nights.length,
    minutes: average(nights)!,
    short: nights.filter((n) => n.minutes < SHORT_NIGHT_MIN).length,
    awakenings: awake.length ? mean(awake) : null,
    by: period === "30" ? "nuit" : "semaine",
    bars,
    moodByLength: compare(evenings.filter((n) => n.minutes >= SHORT_NIGHT_MIN), evenings.filter((n) => n.minutes < SHORT_NIGHT_MIN), mood),
    moodByAwakenings: compare(
      evenings.filter((n) => n.awakenings != null && n.awakenings <= 1),
      evenings.filter((n) => n.awakenings != null && n.awakenings >= 2),
      mood,
    ),
  };
}

/** « 7 h 12 par nuit en moyenne · 5 nuits de moins de 6 h ». */
export function sleepTile(stats: Pick<SleepStats, "minutes" | "short"> | null): AnalysisTile {
  if (!stats) return { value: 0, unit: "nuit notée", line: "aucune sur la période" };
  return { value: formatDuration(stats.minutes), unit: "par nuit en moyenne", line: `${stats.short ? plural(stats.short, "nuit") : "aucune nuit"} de moins de 6 h` };
}

export interface SportEffects {
  /** Nuit suivante, en minutes : avec (a) et sans (b) séance la veille */
  night: Comparison;
  /** Énergie du lendemain matin (sur 5) : avec (a) et sans (b) séance la veille */
  energy: Comparison;
  /** Séances faites sur prévues : après une nuit de 6 h ou plus (a), de moins de 6 h (b) */
  sessions: Comparison<{ done: number; planned: number }>;
}

/** « Séances, nuits et énergie » de l'écran Sport. La veille doit être dans la période ; les séances d'aujourd'hui peuvent encore se faire. */
export function sportEffects(data: Data, from: DayKey, today: DayKey): SportEffects {
  const days = range(from, today).map((k) => ({ ...daySummary(data, k), next: addDays(k, 1) }));
  const split = (valueOf: (next: DayKey) => number | null) => {
    const known = days.flatMap((d) => {
      const value = d.next <= today ? valueOf(d.next) : null;
      return value == null ? [] : [{ sport: d.sport, value }];
    });
    return compare(known.filter((d) => d.sport), known.filter((d) => !d.sport), (list) => mean(list.map((d) => d.value)));
  };
  const planned = days.filter((d) => d.day < today && d.sessionsPlanned > 0 && d.sleepMin != null);
  return {
    night: split((k) => nightMinutes(data, k)),
    energy: split((k) => {
      const e = data.morning[k]?.energy;
      return e == null ? null : e + 1;
    }),
    sessions: compare(planned.filter((d) => d.sleepMin! >= SHORT_NIGHT_MIN), planned.filter((d) => d.sleepMin! < SHORT_NIGHT_MIN), (list) => ({
      done: list.reduce((n, d) => n + d.sessionsDone, 0),
      planned: list.reduce((n, d) => n + d.sessionsPlanned, 0),
    })),
  };
}
