import { addDays, mondayOf, monthEnd, monthStart, range } from "./dates";
import { periodStart, type Period } from "./days";
import { habitState, type HabitState } from "./evening";
import { habitStart, heldStats, type HabitStats } from "./habit-stats";
import { routineTrack } from "./routine-stats";
import type { Data, DayKey, Habit } from "./types";

// ——— Suivi des habitudes (lot 49b) : semaine, mois, année, calendrier ———

/** De quoi suivre une habitude, ou la routine du matin, jour par jour. */
export interface HabitTrack {
  habit: Habit;
  /** Premier jour suivi : avant, rien n'est « pas noté » */
  start: DayKey;
  stateOf: (k: DayKey) => HabitState;
}

/** « hors » : avant le début de l'habitude ou à venir, jamais montré comme « pas noté ». */
export type DayMark = "fait" | "echec" | "vide" | "hors";
export interface MarkedDay {
  day: DayKey;
  mark: DayMark;
}

export type HabitView = "semaine" | "mois" | "annee";

/** Vue de départ : la semaine depuis l'onglet Semaine (sans période), sinon la plus proche de la période de l'Analyse. */
export const habitViewFor = (periode?: string): HabitView => (periode === "30" ? "mois" : periode === "90" || periode === "all" ? "annee" : "semaine");

/** Une barre de l'année passe en jaune à partir de cette part de jours tenus (en %). */
export const YEAR_GOAL = 70;

const trackOf = (data: Data, habit: Habit, today: DayKey): HabitTrack => ({ habit, start: habitStart(data, habit, today), stateOf: (k) => habitState(data, k, habit.id) });

/** La routine du matin en tête (si un jour en a eu une), puis les habitudes suivies. */
export function habitTracks(data: Data, today: DayKey): HabitTrack[] {
  const routine = routineTrack(data, today);
  return [...(routine ? [routine] : []), ...data.habits.filter((h) => !h.archived).map((h) => trackOf(data, h, today))];
}

export const trackStats = (data: Data, t: HabitTrack, period: Period, today: DayKey): HabitStats => heldStats(data, t.habit, t.start, t.stateOf, period, today);

export const markOf = (t: HabitTrack, k: DayKey, today: DayKey): DayMark => (k < t.start || k > today ? "hors" : (t.stateOf(k) ?? "vide"));

const marks = (t: HabitTrack, from: DayKey, to: DayKey, today: DayKey): MarkedDay[] => range(from, to).map((day) => ({ day, mark: markOf(t, day, today) }));

/** Jours tenus, échecs, et jours suivis (`total`, sans les jours « hors »). */
export function countMarks(days: MarkedDay[]) {
  const n = (m: DayMark) => days.filter((d) => d.mark === m).length;
  return { held: n("fait"), failed: n("echec"), total: days.length - n("hors") };
}

/** La semaine en cours, du lundi au dimanche. */
export const weekMarks = (t: HabitTrack, today: DayKey) => marks(t, mondayOf(today), addDays(mondayOf(today), 6), today);

/** Les 30 derniers jours, du plus ancien à aujourd'hui (mêmes jours que « 30 jours » dans l'Analyse). */
export const monthMarks = (data: Data, t: HabitTrack, today: DayKey) => marks(t, periodStart(data, "30", today), today, today);

export interface MonthBar {
  /** Premier jour du mois */
  month: DayKey;
  held: number;
  failed: number;
  /** Jours suivis du mois ; 0 : l'habitude n'existait pas encore */
  total: number;
  /** Part des jours suivis, en % */
  heldPct: number;
  failedPct: number;
}

/** Les 12 derniers mois, celui d'aujourd'hui compris. */
export function yearBars(t: HabitTrack, today: DayKey): MonthBar[] {
  const months = [monthStart(today)];
  while (months.length < 12) months.unshift(monthStart(addDays(months[0], -1)));
  return months.map((month) => {
    const n = countMarks(marks(t, month, monthEnd(month), today));
    const pct = (x: number) => (n.total ? Math.round((x / n.total) * 100) : 0);
    return { month, ...n, heldPct: pct(n.held), failedPct: pct(n.failed) };
  });
}

/** Calendrier d'un mois : cases vides avant le 1er (semaine du lundi), et s'il reste des mois à voir de chaque côté. */
export function monthCalendar(t: HabitTrack, month: DayKey, today: DayKey): { blanks: number; days: MarkedDay[]; previous: boolean; next: boolean } {
  return {
    blanks: range(mondayOf(month), month).length - 1,
    days: marks(t, month, monthEnd(month), today),
    previous: month > t.start,
    next: monthEnd(month) < today,
  };
}
