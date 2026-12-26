// Onglet Séances avec programme (lot 48a) : le programme est une montagne, un point par séance du début au drapeau.
import { addDays, fromKey, plural } from "./dates";
import { exerciseKey } from "./exercises";
import { planWeekOf } from "./program-sheet";
import { doneSummary, estimateMinutes, isDeloadSession, isFreeSession, lastSets, modelId, sessionDone, sessionProgram } from "./seances";
import { formatDuration } from "./sleep";
import type { Data, DayKey, Plan, Slot } from "./types";
import { exerciseSummary, formatLoad } from "./workout";

export type ClimbState = "faite" | "echec" | "avenir";

export interface ClimbSession {
  slot: Slot;
  /** « echec » : pas faite un jour passé, ou notée ✕ le soir même */
  state: ClimbState;
  /** 1 = première semaine du programme */
  week: number;
  /** Séances du même type (« Pull A », deload et variantes « · S3 » comprises) */
  type: string;
}

export interface Climb {
  plan: Plan;
  /** Toutes les séances du programme, dans l'ordre des dates */
  sessions: ClimbSession[];
  /** Où en est le soleil : la première séance à faire ; `sessions.length` = au drapeau, plus rien à faire */
  current: number;
  /** Semaine d'aujourd'hui dans le programme */
  week: number;
  weeks: number;
}

/** « Pull A · S3 » (variante d'un tableau importé) et « Pull A – Déload » sont des « Pull A ». */
const baseName = (name: string) => name.replace(/\s*[·–—-]\s*(S\d+|d[ée]load)\s*$/i, "").trim();

export function sessionType(data: Data, s: Slot): string {
  const id = modelId(data, s.programId);
  const model = data.programs.find((p) => p.id === id);
  // Une séance libre n'a pas de modèle : « Pull B » refaite garde son titre (lot 48b).
  return exerciseKey(baseName(model && !isFreeSession(model) ? model.name : s.title));
}

/** Le programme en cours et ses séances ; null si aucun n'est en cours, ou s'il n'a plus de séance. */
export function climbOf(data: Data, today: DayKey): Climb | null {
  const bySlot = (plan: Plan) =>
    Object.values(data.slots)
      .flat()
      .filter((s) => s.planId === plan.id && s.kind === "seance" && !s.skipped && !s.routineStep)
      .sort((a, b) => (a.date + (a.start || "99")).localeCompare(b.date + (b.start || "99")));
  const plans = data.imports.filter((p) => !p.removed && p.start <= today).sort((a, b) => a.start.localeCompare(b.start));
  for (const plan of plans) {
    const slots = bySlot(plan);
    // Une séance déplacée après la dernière semaine prolonge le programme.
    const end = [addDays(plan.start, plan.weeks * 7 - 1), slots.at(-1)?.date ?? ""].sort()[1];
    if (!slots.length || end < today) continue;
    const sessions = slots.map((slot): ClimbSession => {
      const failed = slot.date < today || (slot.date === today && !!data.sessionFails[today]?.includes(slot.id));
      return { slot, state: sessionDone(data, slot) ? "faite" : failed ? "echec" : "avenir", week: Math.max(1, planWeekOf(plan, slot.date)), type: sessionType(data, slot) };
    });
    const next = sessions.findIndex((s) => s.state === "avenir");
    return { plan, sessions, current: next < 0 ? sessions.length : next, week: planWeekOf(plan, today), weeks: Math.max(plan.weeks, planWeekOf(plan, end)) };
  }
  return null;
}

// ——— Le sentier : même tracé que l'image `assets/images/ciel/montagne.png` (espace de 400 × 380) ———

export type Point = { x: number; y: number };
export const CLIMB_W = 400;
export const CLIMB_H = 380;
/** Courbes de la maquette (docs/maquettes/lot-45-tous-les-onglets.html, `#rg`), descendues de 30. */
const CURVES: [number, number, number, number, number, number, number, number][] = [
  [0, 218.4, 40, 217, 58, 203.2, 92, 201.8],
  [92, 201.8, 126, 200.4, 140, 197.7, 166, 179.8],
  [166, 179.8, 192, 161.9, 208, 172.9, 234, 152.2],
  [234, 152.2, 260, 131.5, 282, 138.4, 322, 108],
];
const STEPS = 40;
/** Points du sentier et leur distance depuis le départ. */
const TRAIL: (Point & { d: number })[] = [];
for (const [x0, y0, x1, y1, x2, y2, x3, y3] of CURVES)
  for (let i = TRAIL.length ? 1 : 0; i <= STEPS; i++) {
    const t = i / STEPS;
    const [a, b, c, e] = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t ** 3];
    const [x, y] = [a * x0 + b * x1 + c * x2 + e * x3, 30 + a * y0 + b * y1 + c * y2 + e * y3];
    const last = TRAIL.at(-1);
    TRAIL.push({ x, y, d: last ? last.d + Math.hypot(x - last.x, y - last.y) : 0 });
  }

/** Point du sentier à la part `t` (0 = départ, 1 = drapeau) de sa longueur. */
function trailAt(t: number): Point {
  const d = Math.min(1, Math.max(0, t)) * TRAIL[TRAIL.length - 1].d;
  const i = Math.max(1, TRAIL.findIndex((p) => p.d >= d));
  const [a, b] = [TRAIL[i - 1], TRAIL[i]];
  const k = (d - a.d) / (b.d - a.d);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

/** Place de la séance `i` parmi `n` ; après la dernière, le drapeau. */
export const climbPoint = (i: number, n: number): Point => trailAt(i >= n ? 1 : n === 1 ? 0.5 : 0.03 + (0.92 * i) / (n - 1));

/** Places où le doigt peut porter le soleil : les séances (le drapeau n'en est pas une). */
export const climbSpots = (n: number): Point[] => Array.from({ length: n }, (_, i) => climbPoint(i, n));

/** La place la plus proche du doigt, en largeur seulement. */
export function nearestSpot(x: number, spots: Point[]): number {
  let best = 0;
  spots.forEach((p, i) => {
    if (Math.abs(p.x - x) < Math.abs(spots[best].x - x)) best = i;
  });
  return best;
}

/** Au-delà, un point par semaine : les points se toucheraient. */
export const CLIMB_MAX_DOTS = 30;

export interface ClimbDot extends Point {
  key: string;
  state: ClimbState;
  /** Séance montrée ; null pour un point de semaine */
  index: number | null;
}

/**
 * Points du sentier. Par semaine : rouge si une séance est en échec, jaune si toutes sont faites, sinon contour.
 * `type` (séances du même type montrées) : leurs points s'ajoutent alors aux points de semaine.
 */
export function climbDots(climb: Climb, type: string | null = null): ClimbDot[] {
  const n = climb.sessions.length;
  const all = climb.sessions.map((s, index): ClimbDot => ({ key: s.slot.id, state: s.state, index, ...climbPoint(index, n) }));
  if (n <= CLIMB_MAX_DOTS) return all;
  const weeks = [...new Set(climb.sessions.map((s) => s.week))].map((week): ClimbDot => {
    const list = all.filter((_, i) => climb.sessions[i].week === week);
    const state = list.some((d) => d.state === "echec") ? "echec" : list.every((d) => d.state === "faite") ? "faite" : "avenir";
    return { key: `semaine-${week}`, state, index: null, ...climbPoint((list[0].index! + list[list.length - 1].index!) / 2, n) };
  });
  return type ? [...weeks, ...all.filter((_, i) => climb.sessions[i].type === type)] : weeks;
}

/** « S1 », « S2 »… sous la première séance de chaque semaine ; une semaine sur deux ou trois quand il y en a beaucoup. */
export function climbLabels(climb: Climb): (Point & { week: number; now: boolean })[] {
  const step = Math.ceil(climb.weeks / 7);
  const out: (Point & { week: number; now: boolean })[] = [];
  climb.sessions.forEach((s, i) => {
    if (climb.sessions[i - 1]?.week === s.week || (s.week - 1) % step) return;
    const p = climbPoint(i, climb.sessions.length);
    // Semaine presque vide : son nom toucherait celui d'avant.
    if (!out.length || p.x - out[out.length - 1].x >= 30) out.push({ ...p, week: s.week, now: s.week === climb.week });
  });
  return out;
}

// ——— Textes ———

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** « aujourd'hui », « demain », « samedi » (dans la semaine), sinon « le 12 janv. ». */
export function dayWord(day: DayKey, today: DayKey): string {
  if (day === today) return "aujourd’hui";
  if (day === addDays(today, 1)) return "demain";
  if (day === addDays(today, -1)) return "hier";
  if (day > addDays(today, -7) && day < addDays(today, 7)) return fromKey(day).toLocaleDateString("fr-FR", { weekday: "long" });
  return `le ${fromKey(day).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`;
}
const when = (s: Slot, today: DayKey) => [dayWord(s.date, today), s.untimed ? "" : s.start].filter(Boolean).join(" ");

/** Programme tel qu'il se fait : « 07:00, 35 min, 5 exercices ». */
export function plannedLine(data: Data, s: Slot): string {
  const program = sessionProgram(data, s);
  const min = estimateMinutes(data, s);
  return [
    s.untimed ? "" : s.start,
    min ? formatDuration(min) : "",
    program?.exercises.length ? plural(program.exercises.length, "exercice") : "",
    program && isDeloadSession(s, program) ? "deload" : "",
  ]
    .filter(Boolean)
    .join(", ");
}

export interface ClimbHead {
  title: string;
  sub: string;
  /** Séance du titre ; null au drapeau, ou pour « Séance libre » */
  slot: Slot | null;
  /** La séance est à faire aujourd'hui : bouton jaune */
  start: boolean;
}

/** Titre de l'onglet, soleil à sa place : la séance du jour, ou la prochaine un jour de repos. */
export function climbHead(data: Data, climb: Climb, today: DayKey): ClimbHead {
  const next = climb.sessions[climb.current]?.slot;
  if (next?.date === today) return { title: next.title, sub: plannedLine(data, next), slot: next, start: true };
  const done = climb.sessions.filter((s) => s.slot.date === today).at(-1);
  if (done) {
    const word = done.state === "faite" ? "Faite" : "Échec";
    return { title: done.slot.title, sub: next ? `${word}. Prochaine\u00a0: ${next.title}, ${when(next, today)}` : `${word}. C’était la dernière séance`, slot: done.slot, start: false };
  }
  if (next) return { title: next.title, sub: `Repos aujourd’hui. ${capital(when(next, today))}`, slot: next, start: false };
  const held = climb.sessions.filter((s) => s.state === "faite").length;
  return { title: "Programme fini", sub: `${held} sur ${plural(climb.sessions.length, "séance")} ${held > 1 ? "faites" : "faite"}`, slot: null, start: false };
}

const STATE_WORD = { faite: "faite", echec: "échec", avenir: "à venir" } as const;
/** « Samedi 5 décembre, échec » : sous-titre de la séance choisie sur le sentier. */
export const climbSub = (s: ClimbSession): string =>
  `${capital(fromKey(s.slot.date).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }))}, ${STATE_WORD[s.state]}`;

/** Pour un échec : ses causes et la note du soir (« Que changes-tu demain ? »), notées dans le journal ; null = pas noté. */
export function failNotes(data: Data, s: Slot): { causes: string | null; decision: string | null } {
  const ids = data.failCauses[s.date]?.[s.id] ?? [];
  const causes = data.causes.filter((x) => ids.includes(x.id)).map((x) => x.name);
  return { causes: causes.length ? causes.join(", ") : null, decision: data.journal[s.date]?.text.trim() || null };
}

/** « Tractions, dernière fois 4 × 7, vise 4 × 8 » : premier exercice de la séance déjà fait ; « vise » = le prévu du modèle. */
export function nextAim(data: Data, s: Slot): { typeId: string; name: string; last: string; aim: string } | null {
  const program = sessionProgram(data, s);
  for (const e of program?.exercises ?? []) {
    if (!e.measureTypeId || e.kind === "intervalles") continue;
    const sets = lastSets(data, s, e.measureTypeId);
    if (!sets.length) continue;
    const last = doneSummary(e, sets);
    const load = e.load ? formatLoad(e.load) : "";
    // Même charge des deux côtés : la dire une fois suffit, la ligne reste courte.
    const aim = exerciseSummary(e);
    return { typeId: e.measureTypeId, name: e.name, last, aim: load && last.endsWith(load) ? aim.replace(` · ${load}`, "") : aim };
  }
  return null;
}

/** Séances du jour hors programme (séance libre, autre séance planifiée), hors routine du matin. */
export const besideClimb = (sessions: Slot[], climb: Climb) => sessions.filter((s) => s.planId !== climb.plan.id && !s.routineStep);
