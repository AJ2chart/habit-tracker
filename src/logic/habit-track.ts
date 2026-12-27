import { addDays, mondayOf, monthEnd, range } from "./dates";
import { habitState, type HabitState } from "./evening";
import { habitStart } from "./habit-stats";
import { ROUTINE_ID, routineTrack } from "./routine-stats";
import { stepName } from "./routine";
import type { Data, DayKey, Habit } from "./types";

// ——— Écran Habitudes (lots 49b et 56a) : la semaine de toutes, puis le chemin et le mois d'une seule ———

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

const trackOf = (data: Data, habit: Habit, today: DayKey): HabitTrack => ({ habit, start: habitStart(data, habit, today), stateOf: (k) => habitState(data, k, habit.id) });

/** La routine du matin en tête (si un jour en a eu une), puis les habitudes suivies. */
export function habitTracks(data: Data, today: DayKey): HabitTrack[] {
  const routine = routineTrack(data, today);
  return [...(routine ? [routine] : []), ...activeHabits(data).map((h) => trackOf(data, h, today))];
}

export const markOf = (t: HabitTrack, k: DayKey, today: DayKey): DayMark => (k < t.start || k > today ? "hors" : (t.stateOf(k) ?? "vide"));

const marks = (t: HabitTrack, from: DayKey, to: DayKey, today: DayKey): MarkedDay[] => range(from, to).map((day) => ({ day, mark: markOf(t, day, today) }));

/** La semaine de `day`, du lundi au dimanche. */
export const weekMarks = (t: HabitTrack, day: DayKey, today: DayKey) => marks(t, mondayOf(day), addDays(mondayOf(day), 6), today);

/** Calendrier d'un mois : cases vides avant le 1er (semaine du lundi), et s'il reste des mois à voir de chaque côté. */
export function monthCalendar(t: HabitTrack, month: DayKey, today: DayKey): { blanks: number; days: MarkedDay[]; previous: boolean; next: boolean } {
  return {
    blanks: range(mondayOf(month), month).length - 1,
    days: marks(t, month, monthEnd(month), today),
    previous: month > t.start,
    next: monthEnd(month) < today,
  };
}

export interface DayCount {
  held: number;
  failed: number;
  blank: number;
  /** Jours suivis, sans les jours « hors » */
  total: number;
  /** Jours à tenir : l'objectif par semaine ramené aux jours suivis */
  goal: number;
}

/** Jours tenus, échecs et pas notés, face à l'objectif. */
export function countDays(days: MarkedDay[], perWeek: number): DayCount {
  const n = (m: DayMark) => days.filter((d) => d.mark === m).length;
  const total = days.length - n("hors");
  return { held: n("fait"), failed: n("echec"), blank: n("vide"), total, goal: total && Math.max(1, Math.round((total * Math.min(7, perWeek)) / 7)) };
}

/** Hauteur du soleil d'une habitude, de 0 (rien) à 1 (objectif tenu) ; null : pas encore suivie. */
export const heldLevel = (n: DayCount): number | null => (n.total ? Math.min(1, n.held / n.goal) : null);

/** Rang de l'habitude la moins faite, la première à égalité ; -1 si aucune n'est suivie. */
export function leastDone(counts: DayCount[]): number {
  let low = -1;
  counts.forEach((n, i) => {
    const level = heldLevel(n);
    if (level != null && (low < 0 || level < heldLevel(counts[low])!)) low = i;
  });
  return low;
}

// ——— Le chemin : 66 jours faits pour ancrer une habitude ———

/** Moyenne pour qu'une habitude devienne automatique (P. Lally, UCL), la même pour toutes. */
export const ANCHOR_DAYS = 66;

/** Jours faits depuis le début ; un jour raté ne fait pas reculer. */
export const doneDays = (t: HabitTrack, today: DayKey) => range(t.start, today).filter((k) => t.stateOf(k) === "fait").length;

/** Part du chemin parcourue, de 0 à 1. */
export const pathShare = (done: number) => Math.min(1, done / ANCHOR_DAYS);

/** Point du chemin, dans le cadre des images (400 × 200) ; appelé aussi pendant l'animation. */
export function pathPoint(share: number): { x: number; y: number } {
  "worklet";
  return { x: 34 + share * 318, y: 138 - 86 * share ** 1.25 };
}

// ——— Compléter un jour oublié ———

/** Jours qu'on peut encore noter, aujourd'hui compris : plus tard, la cause serait inventée. */
export const FILL_DAYS = 7;

/** La routine se lit sans se modifier. */
export const canFill = (t: HabitTrack, k: DayKey, today: DayKey) => t.habit.id !== ROUTINE_ID && k > addDays(today, -FILL_DAYS) && markOf(t, k, today) !== "hors";

// ——— Cinq habitudes au plus ———

/** Habitudes actives au plus, routine du matin non comptée. */
export const HABIT_MAX = 5;
export const activeHabits = (data: Pick<Data, "habits">) => data.habits.filter((h) => !h.archived);
/** Une habitude de plus demande d'en arrêter une. */
export const habitsFull = (data: Pick<Data, "habits">) => activeHabits(data).length >= HABIT_MAX;

/** Place d'un nom court, et du plus long premier mot, sous un soleil. */
const SHORT = 8;
const WORD_MAX = 12;

/** « Morning push ups » → « Push ups », « Lire 20 pages » → « Lire ». */
export function shortHabitName(name: string): string {
  const s = stepName(name);
  if (s.length <= SHORT) return s;
  const [word] = s.split(" ");
  return word.length > WORD_MAX ? `${word.slice(0, WORD_MAX - 1)}…` : word;
}
