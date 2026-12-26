// Menu d'appui long (lot 52) : où va une activité envoyée « Ce soir » ou « Demain », et quand elle est copiée plutôt que déplacée.
import { addDays } from "./dates";
import { toHM, toMin } from "./program-import";
import type { Data, DayKey, Slot } from "./types";

const TONIGHT = "19:00";
/** Après cette heure, « Ce soir » n'est plus proposé. */
const TONIGHT_LAST = "21:00";
/** Durée donnée à une tâche sans heure envoyée à ce soir, comme dans la fiche d'un bloc. */
const DEFAULT_MINUTES = 60;

export type MoveTo = "soir" | "demain";
export interface MoveTarget {
  date: DayKey;
  start: string;
  end: string;
  untimed: boolean;
}

/** Heure de « Ce soir » : 19:00, sinon la prochaine heure ronde ; null après 21:00. */
export function tonightTime(now: string): string | null {
  if (now > TONIGHT_LAST) return null;
  return now <= TONIGHT ? TONIGHT : toHM(Math.ceil(toMin(now) / 60) * 60);
}

/** Fin d'un bloc commençant à `start`, de la même durée que `s`, sans dépasser minuit. */
function endFrom(start: string, s: Pick<Slot, "start" | "end" | "untimed">): string {
  const minutes = s.untimed || !s.start || !s.end ? 0 : (toMin(s.end) - toMin(s.start) + 1440) % 1440;
  return toHM(Math.min(toMin(start) + (minutes || DEFAULT_MINUTES), 1439));
}

/**
 * L'activité garde sa place et c'est une copie qui part : son heure de fin est passée, elle est notée en échec, ou des
 * séries y sont déjà notées. La déplacer effacerait ce qui s'est passé ce jour-là (« Planning tenu » serait trop beau).
 */
export function movesAsCopy(data: Pick<Data, "sessionFails" | "workouts">, s: Slot, today: DayKey, now: string): boolean {
  if (s.date < today || (s.date === today && !!s.end && s.end <= now)) return true;
  return !!data.sessionFails[s.date]?.includes(s.id) || data.workouts.some((w) => w.slotId === s.id);
}

/** Nouvelle place de l'activité ; null si le choix n'a pas lieu d'être (faite, déjà à cette place, soirée trop avancée). */
export function moveTarget(s: Slot, to: MoveTo, today: DayKey, now: string): MoveTarget | null {
  if (s.done) return null;
  if (to === "demain") {
    const date = addDays(today, 1);
    return s.date === date ? null : { date, start: s.start, end: s.end, untimed: !!s.untimed };
  }
  const start = tonightTime(now);
  if (!start || (s.date === today && !s.untimed && s.start === start)) return null;
  return { date: today, start, end: endFrom(start, s), untimed: false };
}

/** « Choisir un moment » pour une activité déjà passée : heure proposée pour sa copie, aujourd'hui, à la prochaine heure ronde. */
export function copyMoment(s: Slot, today: DayKey, now: string): MoveTarget {
  const start = toHM(Math.min(Math.floor(toMin(now) / 60) + 1, 22) * 60);
  return { date: today, start, end: endFrom(start, s), untimed: false };
}
