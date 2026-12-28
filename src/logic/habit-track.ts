import { addDays, mondayOf, monthEnd, range } from "./dates";
import { habitState, type HabitState } from "./evening";
import { habitStart } from "./habit-stats";
import { ANCHOR_DAYS, isStoppedOn } from "./habit-path";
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
  /** Ancrée (lot 56b), une fois pour toutes : 66 jours faits, et assez tenue ce jour-là */
  anchored: boolean;
}

/** « hors » : avant le début de l'habitude, à venir ou pendant un arrêt, jamais montré comme « pas noté ». */
export type DayMark = "fait" | "echec" | "vide" | "hors";
export interface MarkedDay {
  day: DayKey;
  mark: DayMark;
}

type Track = Omit<HabitTrack, "anchored">;
const withAnchor = (t: Track, today: DayKey): HabitTrack => ({ ...t, anchored: !!t.habit.anchored || hasAnchored(t, today) });

/** De quoi suivre une seule habitude, même arrêtée. */
export const trackOf = (data: Data, habit: Habit, today: DayKey): HabitTrack =>
  withAnchor({ habit, start: habitStart(data, habit, today), stateOf: (k) => habitState(data, k, habit.id) }, today);

/** La routine du matin en tête (si un jour en a eu une), puis les habitudes suivies. */
export function habitTracks(data: Data, today: DayKey): HabitTrack[] {
  const routine = routineTrack(data, today);
  return [...(routine ? [withAnchor(routine, today)] : []), ...activeHabits(data).map((h) => trackOf(data, h, today))];
}

export const markOf = (t: Track, k: DayKey, today: DayKey): DayMark => (k < t.start || k > today ? "hors" : (t.stateOf(k) ?? (isStoppedOn(t.habit, k) ? "hors" : "vide")));

const marks = (t: Track, from: DayKey, to: DayKey, today: DayKey): MarkedDay[] => range(from, to).map((day) => ({ day, mark: markOf(t, day, today) }));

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

/** Le jour compte sur le chemin : fait, et depuis son début (reparti à zéro quand on pose des paliers). */
const onPath = (t: Track, k: DayKey) => t.stateOf(k) === "fait" && (!t.habit.pathFrom || k >= t.habit.pathFrom);

/** Jours faits depuis le début du chemin ; un jour raté ne fait pas reculer. */
export const doneDays = (t: Track, today: DayKey) => range(t.start, today).filter((k) => onPath(t, k)).length;

/** Part du chemin parcourue, de 0 à 1. */
export const pathShare = (done: number) => Math.min(1, done / ANCHOR_DAYS);

/** Point du chemin, dans le cadre des images (400 × 200) ; appelé aussi pendant l'animation. */
export function pathPoint(share: number): { x: number; y: number } {
  "worklet";
  return { x: 34 + share * 318, y: 138 - 86 * share ** 1.25 };
}

// ——— Ancrée (lot 56b) ———

/** Jours suivis regardés pour dire si l'habitude tient. */
const ANCHOR_WINDOW = 30;

/** Jours suivis (ni arrêt, ni avant le début) jusqu'à aujourd'hui, qui ne compte pas tant qu'il n'est pas noté. */
const trackedDays = (t: Track, today: DayKey) => marks(t, t.start, today, today).filter((d) => d.mark !== "hors" && (d.day !== today || d.mark !== "vide"));

/** Jours faits sur les 30 derniers jours suivis, et ceux qu'il faut : 70 % de l'objectif. */
function heldOf(days: MarkedDay[], perWeek: number): { held: number; need: number } {
  const n = countDays(days.slice(-ANCHOR_WINDOW), perWeek);
  return { held: n.held, need: Math.ceil((n.goal * 7) / 10) };
}
export const heldLately = (t: Track, today: DayKey) => heldOf(trackedDays(t, today), t.habit.perWeek);

/** Un jour au moins, 66 jours étaient faits et l'habitude tenait : elle garde son drapeau même si elle retombe ensuite. */
function hasAnchored(t: Track, today: DayKey): boolean {
  const days = trackedDays(t, today);
  let done = 0;
  return days.some((d, i) => {
    if (!onPath(t, d.day)) return false;
    done++;
    const { held, need } = heldOf(days.slice(Math.max(0, i + 1 - ANCHOR_WINDOW), i + 1), t.habit.perWeek);
    return done >= ANCHOR_DAYS && held >= need;
  });
}

/** Ancrée, donc hors du ciel et des 5 places. La routine du matin y reste toujours. */
export const isApart = (t: HabitTrack) => t.anchored && t.habit.id !== ROUTINE_ID;

/** À partir de ce nombre de jours sans une habitude quotidienne, la semaine le dit en premier. */
const GAP_MIN = 2;

/** Jours de suite sans l'habitude jusqu'à hier ; 0 si elle est déjà faite aujourd'hui ou n'est pas visée tous les jours. */
export function daysWithout(t: HabitTrack, today: DayKey): number {
  if (t.habit.id === ROUTINE_ID || t.habit.perWeek < 7 || markOf(t, today, today) === "fait") return 0;
  let n = 0;
  for (let k = addDays(today, -1); ["vide", "echec"].includes(markOf(t, k, today)); k = addDays(k, -1)) n++;
  return n;
}

/** La plus longue absence, si elle atteint 2 jours ; `index` -1 sinon. */
export function longestGap(tracks: HabitTrack[], today: DayKey): { index: number; days: number } {
  const gaps = tracks.map((t) => daysWithout(t, today));
  const days = Math.max(0, ...gaps);
  return days >= GAP_MIN ? { index: gaps.indexOf(days), days } : { index: -1, days: 0 };
}

// ——— Compléter un jour oublié ———

/** Jours qu'on peut encore noter, aujourd'hui compris : plus tard, la cause serait inventée. */
export const FILL_DAYS = 7;

/** La routine se lit sans se modifier. */
export const canFill = (t: HabitTrack, k: DayKey, today: DayKey) => t.habit.id !== ROUTINE_ID && k > addDays(today, -FILL_DAYS) && markOf(t, k, today) !== "hors";

// ——— Cinq habitudes au plus ———

/** Habitudes actives au plus, routine du matin et habitudes ancrées non comptées. */
export const HABIT_MAX = 5;
export const activeHabits = (data: Pick<Data, "habits">) => data.habits.filter((h) => !h.archived);
/** Celles qui occupent une des 5 places. */
export const placedHabits = (data: Data, today: DayKey) => activeHabits(data).filter((h) => !trackOf(data, h, today).anchored);
/** Une habitude de plus demande d'en arrêter une. */
export const habitsFull = (data: Data, today: DayKey) => placedHabits(data, today).length >= HABIT_MAX;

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
