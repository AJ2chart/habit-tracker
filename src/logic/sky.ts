// Aujourd'hui, « le lever du jour » (lot 44b) : action du moment, liste des activités et hauteur du soleil.
import { EVENING_TIME } from "./blocks";
import { addDays, fromKey } from "./dates";
import { isMissed, isMorningOver, isSessionRunning, momentOf, workBounds, type Activity, type Moment } from "./moments";
import type { MorningItem } from "./routine";
import type { Data, DayKey } from "./types";

/** Ce que dit le ciel : une ligne au-dessus, le titre en grand, et l'activité ou l'étape que lance le bouton jaune. */
export type Hero =
  | { kind: "step"; sub: string; title: string; step: MorningItem }
  | { kind: "activity"; sub: string; title: string; activity: Activity }
  /** Écrire et poser ses tâches, après la routine (lot 54a) */
  | { kind: "prepare"; sub: string; title: string }
  /** Entre deux activités, ou plus rien de prévu : temps libre, la plus ancienne activité pas faite (lot 51) ou la tâche la plus en retard (lot 53) ; aucun bouton */
  | { kind: "free"; sub: string; title: string }
  | { kind: "past"; sub: string; title: string }
  | { kind: "future"; sub: string; title: string };

export interface HeroInput {
  day: DayKey;
  today: DayKey;
  now: string;
  /** Étapes de la routine affichée ce jour-là ; [] sans routine */
  routine: MorningItem[];
  /** La routine est l'action du moment (`isRoutineCurrent`) */
  routineCurrent: boolean;
  /** Humeur du soir en toutes lettres (jour passé) */
  moodLabel?: string | null;
  /** Habitudes du journal du soir : faites et total */
  habits?: { done: number; total: number };
  /** Activités prévues un jour à venir (blocs, et routine s'il y en a une) */
  planned?: number;
  /** « Prépare ta journée » pas encore fait aujourd'hui (« C'est parti ») */
  prepare?: boolean;
  /** Tâche la plus en retard (lot 53) */
  late?: { title: string; days: number } | null;
}

/** L'activité suivante devient l'action du moment un quart d'heure avant son heure ; avant, c'est du temps libre. */
export const SOON_MIN = 15;

const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const count = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Toutes les activités du jour, dans l'ordre. */
export const dayItems = (moments: Moment[]): Activity[] => moments.flatMap((m) => m.items);

/**
 * Activité du moment, aujourd'hui : la première commencée, ni faite ni manquée ; sinon la suivante, si elle commence
 * dans moins d'un quart d'heure, ou si elle est du matin et qu'on y est encore (elle vient après la routine).
 * Lot 44e : une séance pas faite garde la place après son heure de fin, jusqu'au début de l'activité suivante.
 */
export function heroActivity(data: Data, moments: Moment[], day: DayKey, today: DayKey, now: string): Activity | null {
  if (day !== today) return null;
  const items = dayItems(moments);
  const left = items.filter((a) => !a.done && !isMissed(a, day, today, now));
  const begun = left.find((a) => a.kind === "checkin" || a.time <= now);
  if (begun) return begun;
  const late = items.findLast((a) => a.time <= now);
  if (late?.kind === "slot" && late.slot.kind === "seance" && !late.done) return late;
  const next = left[0];
  if (!next) return null;
  const bounds = workBounds(data, day);
  const morning = momentOf(now, bounds) === "matin" && momentOf(next.time, bounds) === "matin";
  return morning || toMin(next.time) - toMin(now) <= SOON_MIN ? next : null;
}

/**
 * « Prépare ta journée » (lot 54a) : routine finie, ou laissée en route une fois le matin passé ; sans routine, après le
 * check-in. Une activité commencée garde le ciel ; plus proposé le soir. Renvoie la ligne au-dessus du titre, sinon null.
 */
function prepareSub(data: Data, items: Activity[], activity: Activity | null, input: HeroInput): string | null {
  const { day, today, now, routine } = input;
  if (!input.prepare || (activity && (activity.kind === "checkin" || activity.time <= now)) || momentOf(now, workBounds(data, day)) === "soir") return null;
  if (!routine.length) return items.some((a) => a.kind === "checkin" && a.done) ? "Check-in fait" : null;
  const done = routine.filter((i) => i.done).length;
  if (done === routine.length) return "Routine faite";
  return isMorningOver(data, day, today, now) ? `Routine du matin, ${done} sur ${routine.length}` : null;
}

/** « Hier », « Demain », sinon le jour : « Mardi ». */
export function dayName(day: DayKey, today: DayKey): string {
  if (day === addDays(today, -1)) return "Hier";
  if (day === addDays(today, 1)) return "Demain";
  const d = fromKey(day).toLocaleDateString("fr-FR", { weekday: "long" });
  return d.charAt(0).toUpperCase() + d.slice(1);
}

export function dayHero(data: Data, moments: Moment[], input: HeroInput): Hero {
  const { day, today, now, routine } = input;
  const items = dayItems(moments);
  if (day < today) {
    const done = items.filter((a) => a.done).length;
    const parts = [
      routine.length ? `Routine ${routine.filter((i) => i.done).length} sur ${routine.length}` : done ? count(done, "activité faite", "activités faites") : "",
      input.moodLabel ? `humeur ${input.moodLabel.toLowerCase()}` : "",
    ].filter(Boolean);
    const sub = parts.join(", ") || "Rien de noté";
    return { kind: "past", title: dayName(day, today), sub: sub.charAt(0).toUpperCase() + sub.slice(1) };
  }
  if (day > today) {
    const n = input.planned ?? 0;
    return { kind: "future", title: dayName(day, today), sub: n ? count(n, "activité prévue", "activités prévues") : "Rien de prévu" };
  }
  const step = routine.find((i) => !i.done);
  if (input.routineCurrent && step) {
    const done = routine.filter((i) => i.done).length;
    return { kind: "step", step, title: step.label, sub: done ? `Routine du matin, ${done} sur ${routine.length}` : "Routine du matin" };
  }
  const activity = heroActivity(data, moments, day, today, now);
  const prepare = prepareSub(data, items, activity, input);
  if (prepare) return { kind: "prepare", title: "Prépare ta journée", sub: prepare };
  if (activity) {
    const ready = routine.length > 0 && !step && !items.some((a) => a.done) && momentOf(now, workBounds(data, day)) === "matin";
    const sub =
      activity.kind === "checkin"
        ? "Nuit et énergie · 30 s"
        : activity.kind === "journal"
          ? "Fais le point sur ta journée."
          : isSessionRunning(data, activity)
            ? "Séance en cours"
            : isMissed(activity, day, today, now)
              ? `Pas faite, prévue à ${activity.time}`
              : activity.time > now
            ? ready
              ? `Routine faite, à ${activity.time}`
              : `À ${activity.time}`
            : `Jusqu’à ${activity.end}`;
    return { kind: "activity", activity, title: activity.title, sub };
  }
  const next = items.find((a) => !a.done && a.time > now);
  const written = items.some((a) => a.kind === "journal" && a.done);
  const night = !next && now >= EVENING_TIME && written;
  // Lot 51 : tant qu'une activité du jour n'est pas faite, ce n'est pas du « temps libre » (une séance commencée n'est pas un oubli).
  const missed = items.filter((a) => isMissed(a, day, today, now) && !isSessionRunning(data, a));
  if (night) return { kind: "free", title: "Bonne nuit", sub: nightLine(items, missed, input.habits) };
  if (missed.length) return { kind: "free", title: missed[0].title, sub: next ? `Pas fait. ${next.title} à ${next.time}` : "Pas fait." };
  // Lot 53 : puis la tâche la plus en retard, avant le temps libre.
  if (input.late) {
    const sub = `${input.late.days}\u00a0j de retard.`;
    return { kind: "free", title: input.late.title, sub: next ? `${sub} ${next.title} à ${next.time}` : sub };
  }
  if (next) return { kind: "free", title: "Temps libre", sub: `${next.title} à ${next.time}` };
  return { kind: "free", title: "Temps libre", sub: "Rien d’autre de prévu" };
}

/**
 * Ligne au-dessus de « Bonne nuit » (lot 51b) : d'abord ce qui n'est pas fait, puis les habitudes s'il en manque.
 * « Planning tenu » seulement si tout ce qui était prévu à une heure est fait (une séance laissée en route ne l'est pas).
 */
function nightLine(items: Activity[], missed: Activity[], habits: HeroInput["habits"]): string {
  if (missed.length) return missed.length > 1 ? `${missed.length} activités pas faites` : `Pas fait\u00a0: ${missed[0].title}`;
  const slots = items.filter((a) => a.kind === "slot");
  const held = slots.length > 0 && slots.every((a) => a.done);
  const lacking = !!habits && habits.done < habits.total;
  if (!lacking) return held ? "Planning tenu" : "Ta journée est écrite";
  const tally = `abitudes ${habits.done} sur ${habits.total}`;
  return held ? `Planning tenu, h${tally}` : `H${tally}`;
}

/** Le ciel, dans l'espace de la maquette (400 × 392) ; opacités de 0 à 1. */
export interface SkyState {
  /** Centre du soleil ou de la lune ; `side` : au milieu (0), au bord gauche (-1) ou droit (1) */
  y: number;
  side: -1 | 0 | 1;
  moon: boolean;
  /** Couches posées sur la nuit de l'aube : lueur, plein jour, nuit du soir */
  glow: number;
  light: number;
  night: number;
  stars: number;
}

/** Hauteurs du soleil : derrière les collines, puis en plein jour. */
const SUN_LOW = 338;
const SUN_HIGH = 238;
const SUN_LATE = 282;

/**
 * Ciel d'un jour. Aujourd'hui, le soleil monte avec la part de la routine faite (sans routine : avec le check-in),
 * quelle que soit l'heure ; la journée de travail finie, il descend ; à l'heure du journal, la lune et les étoiles.
 * Un autre jour, il est du côté d'aujourd'hui : à droite pour un jour passé, à gauche pour un jour à venir.
 */
export function skyState(data: Data, input: { day: DayKey; today: DayKey; now: string; routine: Pick<MorningItem, "done">[]; checkInDone: boolean }): SkyState {
  const { day, today, now, routine } = input;
  if (day < today) return { y: 272, side: 1, moon: false, glow: 1, light: 0, night: 0, stars: 0 };
  if (day > today) return { y: 272, side: -1, moon: false, glow: 0, light: 0, night: 1, stars: 0.9 };
  if (now >= EVENING_TIME) return { y: 234, side: 0, moon: true, glow: 0, light: 0, night: 1, stars: 0.9 };
  const part = routine.length ? routine.filter((i) => i.done).length / routine.length : input.checkInDone ? 1 : 0;
  const y = SUN_LOW - part * (SUN_LOW - SUN_HIGH);
  const glow = Math.min(1, part * 2);
  if (now >= workBounds(data, day).end) return { y: Math.max(SUN_LATE, y), side: 0, moon: false, glow: Math.max(0.6, glow), light: Math.min(0.35, Math.max(0, part * 2 - 1)), night: 0, stars: 0 };
  return { y, side: 0, moon: false, glow, light: Math.max(0, part * 2 - 1), night: 0, stars: Math.max(0, 0.8 - part * 1.2) };
}
