// Onglet Séances avec programme (lot 48a) : le programme est une montagne, un point par séance du début au drapeau.
import { addDays, formatDayShort, fromKey, plural } from "./dates";
import { exerciseKey } from "./exercises";
import { planWeekOf } from "./program-sheet";
import { doneSummary, estimateMinutes, isDeloadSession, isFreeSession, lastSets, modelId, sessionDone, sessionProgram, stoppedLabel } from "./seances";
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
  /**
   * Où en est le soleil : la séance du jour, même faite, jusqu'à minuit (lot 48d) ; sinon la prochaine ;
   * `sessions.length` = au drapeau, plus rien à faire.
   */
  current: number;
  /** La prochaine séance à faire ; null s'il n'y en a plus */
  next: Slot | null;
  /** Semaine d'aujourd'hui dans le programme */
  week: number;
  weeks: number;
}

/** « Pull A · S3 » (variante d'un tableau importé) et « Pull A – Déload » sont des « Pull A ». */
export const baseName = (name: string) => name.replace(/\s*[·–—-]\s*(S\d+|d[ée]load)\s*$/i, "").trim();

export function sessionType(data: Data, s: Pick<Slot, "programId" | "title">): string {
  const id = modelId(data, s.programId);
  const model = data.programs.find((p) => p.id === id);
  // Une séance libre n'a pas de modèle : « Pull B » refaite garde son titre (lot 48b).
  return exerciseKey(baseName(model && !isFreeSession(model) ? model.name : s.title));
}

/** Séances d'un programme, dans l'ordre : ni retirées, ni celles de la routine du matin. */
const planSlots = (data: Data, plan: Plan): Slot[] =>
  Object.values(data.slots)
    .flat()
    .filter((s) => s.planId === plan.id && s.kind === "seance" && !s.skipped && !s.routineStep)
    .sort((a, b) => (a.date + (a.start || "99")).localeCompare(b.date + (b.start || "99")));

/** La montagne d'un programme, en cours ou non ; null s'il n'a plus de séance. */
export function planClimb(data: Data, plan: Plan, today: DayKey, slots = planSlots(data, plan)): Climb | null {
  if (!slots.length) return null;
  const sessions = slots.map((slot): ClimbSession => {
    const failed = slot.date < today || (slot.date === today && !!data.sessionFails[today]?.includes(slot.id));
    return { slot, state: sessionDone(data, slot) ? "faite" : failed ? "echec" : "avenir", week: Math.max(1, planWeekOf(plan, slot.date)), type: sessionType(data, slot) };
  });
  const next = sessions.findIndex((s) => s.state === "avenir");
  // Séance du jour faite ou notée ✕ : le soleil reste sur elle, sauf s'il en reste une à faire ce jour-là, ou plus aucune (bilan).
  const last = sessions.findLastIndex((s) => s.slot.date === today);
  const current = next < 0 ? sessions.length : last >= 0 && sessions[next].slot.date !== today ? last : next;
  // Une séance déplacée après la dernière semaine prolonge le programme.
  return { plan, sessions, current, next: sessions[next]?.slot ?? null, week: planWeekOf(plan, today), weeks: Math.max(plan.weeks, planWeekOf(plan, slots[slots.length - 1].date)) };
}

/** Plus aucune séance à venir : le soleil est au drapeau (lot 48c). */
export const climbFinished = (c: Climb): boolean => c.current >= c.sessions.length;

/** Jour de repos : la séance du soleil est à venir un autre jour. Elle s'ouvre alors comme les suivantes (lot 61). */
export const climbRest = (c: Climb, today: DayKey): boolean => !climbFinished(c) && c.sessions[c.current].slot.date > today;

/** Séances tenues d'un programme : « 21 sur 24 ». */
export const heldLabel = (c: Climb): string => `${c.sessions.filter((s) => s.state === "faite").length} sur ${c.sessions.length}`;

/** Programmes finis, le dernier d'abord (lot 57e1) : « 23 nov. – 20 déc. », avec l'année si ce n'est pas celle-ci. */
export function finishedPlans(data: Data, today: DayKey): { plan: Plan; dates: string; held: string }[] {
  return data.imports
    .filter((p) => !p.removed && p.start <= today)
    .sort((a, b) => b.start.localeCompare(a.start))
    .flatMap((plan) => {
      const climb = planClimb(data, plan, today);
      if (!climb || !climbFinished(climb)) return [];
      const end = addDays(plan.start, plan.weeks * 7 - 1);
      return [{ plan, dates: `${formatDayShort(plan.start)} – ${formatDayShort(end)}${end.slice(0, 4) === today.slice(0, 4) ? "" : ` ${end.slice(0, 4)}`}`, held: heldLabel(climb) }];
    });
}

/** Un programme fini garde l'onglet Séances jusqu'au suivant, 7 jours au plus après sa dernière séance (lot 48c). */
export const REVIEW_DAYS = 7;

/** Le programme en cours, sinon le dernier fini depuis 7 jours au plus ; null sans l'un ni l'autre. */
export function climbOf(data: Data, today: DayKey): Climb | null {
  const plans = data.imports.filter((p) => !p.removed && p.start <= today).sort((a, b) => a.start.localeCompare(b.start));
  let finished: Climb | null = null;
  for (const plan of plans) {
    const slots = planSlots(data, plan);
    if (!slots.length) continue;
    // Un programme commencé après remplace le bilan du précédent, même si son propre bilan est déjà passé.
    finished = null;
    if (addDays(slots[slots.length - 1].date, REVIEW_DAYS) < today) continue;
    const climb = planClimb(data, plan, today, slots)!;
    if (!climbFinished(climb)) return climb;
    finished = climb;
  }
  return finished;
}

/** Au-delà, une séance ratée n'est plus proposée à rattraper. */
const CATCH_UP_DAYS = 7;

/**
 * Séance du programme en cours, du même type que celle qu'on ajoute, ratée depuis moins de 7 jours (lot 48d) : la plus
 * récente. L'ajouter en plus compterait un échec et une séance de trop. Null pour une séance posée avant la ratée.
 */
export function missedTwin(data: Data, added: Pick<Slot, "date" | "programId" | "title">, today: DayKey): Slot | null {
  const type = sessionType(data, added);
  const twin = climbOf(data, today)?.sessions.findLast((s) => s.state === "echec" && s.type === type && s.slot.date < today && s.slot.date > addDays(today, -CATCH_UP_DAYS));
  return twin && twin.slot.date < added.date ? twin.slot : null;
}

/** Exercices de la séance rattrapée : ceux choisis à l'ajout s'ils ont été changés ; undefined = elle garde les siens. */
export const caughtProgram = (data: Data, missed: Slot, programId: string | null): string | undefined =>
  programId && modelId(data, programId) !== modelId(data, missed.programId) ? programId : undefined;

/** « Pull A de vendredi n'est pas faite. » : le constat sous la question « Rattraper Pull A ? ». */
export const catchUpNote = (missed: Slot, today: DayKey): string =>
  `${missed.title} ${missed.date === addDays(today, -1) ? "d’hier" : `de ${dayWord(missed.date, today)}`} n’est pas faite.`;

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

/** Places où le doigt peut porter le soleil : les séances, et le drapeau (`summit`) une fois le programme fini. */
export const climbSpots = (n: number, summit = false): Point[] => Array.from({ length: summit ? n + 1 : n }, (_, i) => climbPoint(i, n));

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
/** « lundi 07:00 » */
export const slotWhen = (s: Slot, today: DayKey) => [dayWord(s.date, today), s.untimed ? "" : s.start].filter(Boolean).join(" ");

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
  /** Séance du titre ; null pour un programme fini, ou pour « Séance libre » */
  slot: Slot | null;
  /** La séance est à faire aujourd'hui : bouton jaune */
  start: boolean;
  /** Séance du programme supprimée aujourd'hui, à remettre (lot 65a) */
  back?: Slot;
}

/**
 * Titre de l'onglet, soleil à sa place : la séance du jour, ou la prochaine un jour de repos. Jamais « Repos aujourd'hui »
 * s'il reste une séance à faire hors programme (`beside`), ni si celle du jour vient d'être supprimée (`removed`).
 */
export function climbHead(data: Data, climb: Climb, today: DayKey, beside: Slot[] = [], removed: Slot[] = []): ClimbHead {
  const { next } = climb;
  if (!next) return { title: heldLabel(climb), sub: "Programme fini, séances tenues", slot: null, start: false };
  if (next.date === today) return { title: next.title, sub: plannedLine(data, next), slot: next, start: true };
  const after = `Prochaine\u00a0: ${next.title}, ${slotWhen(next, today)}`;
  const done = climb.sessions[climb.current];
  if (done.slot.date === today) {
    const stopped = done.state === "faite" ? stoppedLabel(data, done.slot) : "";
    return { title: done.slot.title, sub: stopped ? `${stopped}.\n${after}` : `${done.state === "faite" ? "Faite" : "Échec"}. ${after}`, slot: done.slot, start: false };
  }
  const todo = beside.find((s) => !sessionDone(data, s) && !data.sessionFails[today]?.includes(s.id));
  if (todo) return { title: todo.title, sub: plannedLine(data, todo) || "Prévue aujourd’hui", slot: todo, start: true };
  const back = removed.find((s) => s.planId === climb.plan.id);
  // « Supprimé » est dans le bandeau, son nom sur « Remettre Pull A » : le titre ne le redit pas (lot 65b3).
  if (back) return { title: "Pas de séance", sub: after, slot: null, start: false, back };
  return { title: next.title, sub: `Repos aujourd’hui. ${capital(slotWhen(next, today))}`, slot: next, start: false };
}

/** Séance d'un programme gardé, hors routine : la supprimer lui en retire une (lot 65a). */
export const inPlan = (data: Pick<Data, "imports">, s: Slot): boolean => s.kind === "seance" && !!s.planId && !s.routineStep && data.imports.some((p) => p.id === s.planId && !p.removed);
export const PLAN_LOSS = "Ton programme aura une séance de moins.";

/** Séances du programme supprimées aujourd'hui, à remettre à leur place ; pas si une séance du même type est déjà là. */
export function removedToday(data: Data, today: DayKey): Slot[] {
  const here = new Set((data.slots[today] ?? []).filter((s) => s.kind === "seance" && !s.routineStep).map((s) => sessionType(data, s)));
  return (data.skipped[today] ?? []).filter((s) => {
    if (s.ruleId || !inPlan(data, s) || here.has(sessionType(data, s))) return false;
    here.add(sessionType(data, s)); // supprimée deux fois : proposée une fois
    return true;
  });
}

/** « Samedi 5 décembre » */
export const longDay = (day: DayKey): string => capital(fromKey(day).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }));

/** « Samedi 26 décembre », avec l'année si ce n'est plus la même. */
export const dayTitle = (day: DayKey, today: DayKey): string => (day.slice(0, 4) === today.slice(0, 4) ? longDay(day) : `${longDay(day)} ${day.slice(0, 4)}`);

const STATE_WORD = { faite: "faite", echec: "échec", avenir: "à venir" } as const;
/** « Samedi 5 décembre, échec » : sous-titre de la séance choisie sur le sentier. */
export const climbSub = (data: Data, s: ClimbSession): string => {
  const stopped = s.state === "faite" ? stoppedLabel(data, s.slot) : "";
  return `${longDay(s.slot.date)}, ${stopped ? stopped.charAt(0).toLowerCase() + stopped.slice(1) : STATE_WORD[s.state]}`;
};

/** Pour un échec : ses causes et la note du soir (« Que changes-tu demain ? »), notées dans le journal ; null = pas noté. */
export function failNotes(data: Data, s: Slot): { causes: string | null; decision: string | null } {
  const ids = data.failCauses[s.date]?.[s.id] ?? [];
  const causes = data.causes.filter((x) => ids.includes(x.id)).map((x) => x.name);
  return { causes: causes.length ? causes.join(", ") : null, decision: data.journal[s.date]?.text.trim() || null };
}

/**
 * « Tractions, dernière fois 4 × 7, vise 4 × 8 » : premier exercice de la séance déjà fait ; « vise » = le prévu du modèle.
 * Séance deload : « deload : 3 × 8 », sinon l'allègement se lit comme un recul (lot 48d) ; séries réglées à la main : « vise » (lot 57f).
 */
export function nextAim(data: Data, s: Slot): { typeId: string; name: string; last: string; aim: string } | null {
  const program = sessionProgram(data, s);
  for (const e of program?.exercises ?? []) {
    if (!e.measureTypeId || e.kind === "intervalles") continue;
    const sets = lastSets(data, s, e.measureTypeId);
    if (!sets.length) continue;
    const last = doneSummary(e, sets);
    const load = e.load ? ` à ${formatLoad(e.load)}` : "";
    // Même charge des deux côtés : la dire une fois suffit, la ligne reste courte.
    const aim = load && sets.every((m) => (m.load ?? 0) === e.load) ? exerciseSummary(e).replace(load, "") : exerciseSummary(e);
    return { typeId: e.measureTypeId, name: e.name, last, aim: isDeloadSession(s, program) && !e.setsByHand ? `deload\u00a0: ${aim}` : `vise ${aim}` };
  }
  return null;
}

/** Jour de repos, « Exercices prévus » (lot 61) : leur nombre, et « Tractions, vise 4 × 8 » si l'un d'eux a déjà été fait ; null sans exercice. */
export function plannedExercises(data: Data, s: Slot): { count: number; hint?: string } | null {
  const count = sessionProgram(data, s)?.exercises.length ?? 0;
  const aim = nextAim(data, s);
  return count ? { count, hint: aim ? `${aim.name}, ${aim.aim}` : undefined } : null;
}

/** Séances du jour hors programme (séance libre, autre séance planifiée), hors routine du matin. */
export const besideClimb = (sessions: Slot[], climb: Climb) => sessions.filter((s) => s.planId !== climb.plan.id && !s.routineStep);
