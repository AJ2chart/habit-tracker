// Onglet Séances sans programme (lot 48b) : les 30 derniers jours en relief, un point par séance faite.
import { dayWord, plannedLine, sessionType, type ClimbHead, type ClimbSession, type Point } from "./climb";
import { addDays, plural, range } from "./dates";
import { slotsForDay } from "./reminders";
import { FREE_SESSION, sessionDone, sessionHistory, sessionProgram, type HistoryItem } from "./seances";
import type { Data, DayKey, Slot } from "./types";
import { opensSession, setsDoneForSlot } from "./workout";

export const RELIEF_DAYS = 30;

/** Même espace que la montagne (400 × 380). Un jour, le premier jour, la plaine, un cran de hauteur, le plus haut permis. */
const DAY_W = 11.4;
const FIRST_X = 16;
const PLAIN = 262;
const STEP = 17;
const TOP = 150;
/** Le soleil d'aujourd'hui, à droite des séances d'aujourd'hui pour qu'elles restent visibles et touchables. */
const HOME_X = FIRST_X + (RELIEF_DAYS - 1) * DAY_W + 20;

export interface SessionRelief {
  /** Séances faites des 30 derniers jours, dans l'ordre */
  sessions: (ClimbSession & { slot: HistoryItem })[];
  /** Leur place, puis celle d'aujourd'hui en dernier */
  spots: Point[];
  /** Hauteur (y) du relief à cette abscisse */
  ground: (x: number) => number;
}

/** Plus les séances sont rapprochées, plus le relief est haut. Pas de rouge ni de drapeau : une séance pas faite n'y est pas. */
export function sessionRelief(data: Data, today: DayKey): SessionRelief {
  const from = addDays(today, 1 - RELIEF_DAYS);
  const slots = sessionHistory(data)
    .filter((s) => s.date >= from && s.date <= today && !s.routineStep)
    .reverse();
  const days = range(from, today);
  const xs = slots.map((s) => {
    // Plusieurs séances le même jour : côte à côte, sinon un seul point se verrait.
    const same = slots.filter((o) => o.date === s.date);
    return FIRST_X + (days.indexOf(s.date) + (0.6 * (same.indexOf(s) + 0.5)) / same.length - 0.3) * DAY_W;
  });
  const near = (x: number) => xs.reduce((sum, o) => sum + Math.exp(-(((x - o) / DAY_W) ** 2) / 18), 0);
  const step = Math.min(STEP, (PLAIN - TOP) / Math.max(1, ...xs.map(near)));
  const ground = (x: number) => PLAIN - near(x) * step;
  return {
    sessions: slots.map((slot) => ({ slot, state: "faite", week: 1, type: sessionType(data, slot) })),
    spots: [...xs, HOME_X].map((x) => ({ x, y: ground(x) })),
    ground,
  };
}

/** « 13 séances en 30 jours » */
export const reliefCount = (n: number) => `${n ? plural(n, "séance") : "aucune séance"} en ${RELIEF_DAYS} jours`;

/** Séances du jour, répétitions comprises ; celle de la routine du matin n'est pas dans la liste du jour (lot 44a). */
export const daySessions = (data: Data, day: DayKey): Slot[] => slotsForDay(data, day).filter((s) => s.kind === "seance" && !s.skipped && !s.routineStep);

/** La séance a au moins une série notée : « Reprendre ». */
export function sessionStarted(data: Data, s: Slot): boolean {
  const program = sessionProgram(data, s);
  return !!program && setsDoneForSlot(program, data.measures[s.date] ?? [], s.id) > 0;
}

/** Une séance notée ce jour-là, même d'une seule série : elle garde son prévu (même règle que `freezePastSessions`). */
export const slotNoted = (data: Pick<Data, "workouts" | "measures">, s: Pick<Slot, "id" | "date">): boolean =>
  data.workouts.some((w) => w.slotId === s.id) || (data.measures[s.date] ?? []).some((m) => m.slotId === s.id);

/** Ce que toucher une séance ouvre (lot 65b2) : 'faite' se relit et se corrige, 'reprendre' continue, 'preparer' règle ses exercices. */
export const sessionOpening = (data: Data, s: Slot): "faite" | "reprendre" | "preparer" => (sessionDone(data, s) ? "faite" : sessionStarted(data, s) ? "reprendre" : "preparer");

/** Prochain programme importé qui n'a pas commencé. */
export const comingPlan = (data: Data, today: DayKey) => data.imports.filter((p) => !p.removed && p.start > today).sort((a, b) => a.start.localeCompare(b.start))[0];

/** Titre sans programme : la séance prévue aujourd'hui (celle déjà commencée d'abord), sinon « Séance libre » (`slot` null). */
export function freeHead(data: Data, today: DayKey): ClimbHead {
  const todo = daySessions(data, today).filter((s) => opensSession(s) && !sessionDone(data, s) && !data.sessionFails[today]?.includes(s.id));
  const slot = todo.find((s) => sessionStarted(data, s)) ?? todo[0];
  if (slot) return { title: slot.title, sub: plannedLine(data, slot) || "Prévue aujourd’hui", slot, start: true };
  const plan = comingPlan(data, today);
  return { title: FREE_SESSION, sub: plan ? `Ton programme commence ${dayWord(plan.start, today)}` : "Aucun programme en cours", slot: null, start: false };
}

/** La dernière séance faite qui a des exercices : elle seule peut être refaite. */
export const lastToRedo = (data: Data): HistoryItem | undefined => sessionHistory(data).find((s) => !s.routineStep && !!sessionProgram(data, s)?.exercises.length);
