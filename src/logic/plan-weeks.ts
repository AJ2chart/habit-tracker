import { addDays, plural } from "./dates";
import { planUpcoming } from "./plan-times";
import { exerciseKey } from "./exercises";
import { DEFAULT_SESSION_MIN, parseHour, toHM, toMin } from "./program-import";
import { planWeekOf } from "./program-sheet";
import { totalSets } from "./workout";
import { isDeload, modelId, modelMinutes, sessionDone, sessionProgram } from "./seances";
import type { Data, DayKey, Plan, Program, Slot } from "./types";

// ——— P3a : écran « Semaines » d'un programme (séances d'une semaine, semaine deload) ———

/**
 * État d'une séance du programme : faite, commencée, passée sans être faite, ou encore modifiable
 * (à venir, même règle que « Heures » et « Retirer ce programme »).
 */
export type PlanSessionState = "faite" | "commencée" | "passée" | "à venir";

export interface PlanWeek {
  /** 1 = semaine du lundi de départ */
  week: number;
  monday: DayKey;
  deload: boolean;
  /** Semaine finie : plus rien à y changer */
  past: boolean;
  sessions: { slot: Slot; state: PlanSessionState }[];
}

/** Toutes les semaines du programme, y compris celles d'une séance déplacée après la fin prévue. */
export function planWeeks(data: Data, plan: Plan, today: DayKey): PlanWeek[] {
  const started = new Set(data.workouts.map((w) => w.slotId));
  for (const list of Object.values(data.measures)) for (const m of list) if (m.slotId) started.add(m.slotId);
  const slots = Object.values(data.slots)
    .flat()
    .filter((s) => s.planId === plan.id && s.date >= plan.start)
    .sort((a, b) => (a.date + (a.start || "99")).localeCompare(b.date + (b.start || "99")));
  const last = slots.length ? planWeekOf(plan, slots[slots.length - 1].date) : 0;
  return Array.from({ length: Math.max(plan.weeks, last) }, (_, i) => {
    const monday = addDays(plan.start, i * 7);
    return {
      week: i + 1,
      monday,
      deload: !!plan.deloadWeeks?.includes(i + 1),
      past: addDays(monday, 6) < today,
      sessions: slots
        .filter((s) => planWeekOf(plan, s.date) === i + 1)
        .map((slot) => ({ slot, state: sessionDone(data, slot) ? "faite" : started.has(slot.id) ? "commencée" : slot.date < today ? "passée" : "à venir" })),
    };
  });
}

/** Semaine montrée à l'ouverture : celle d'aujourd'hui, sinon la première (pas commencé) ou la dernière (fini). */
export const currentPlanWeek = (plan: Pick<Plan, "start">, count: number, today: DayKey) => Math.min(Math.max(planWeekOf(plan, today), 1), count);

/** « 6 exercices · 12 séries » d'une séance (séries déjà réduites en semaine deload) ; '' sans modèle. */
export function planSessionSummary(data: Data, s: Slot): string {
  const p = sessionProgram(data, s);
  return p ? `${plural(p.exercises.length, "exercice")} · ${plural(totalSets(p), "série")}` : "Sans modèle";
}

export interface PlanSessionDraft {
  date: DayKey;
  /** Heure tapée ; vide = sans heure fixe */
  time: string;
  /** Modèle choisi (jamais une copie « juste aujourd'hui ») */
  model: string | null;
}

export interface PlanSessionInput {
  /** Absent = séance ajoutée */
  id?: string;
  date: DayKey;
  start: string;
  end: string;
  untimed: boolean;
  /** Absent = modèle inchangé (la copie « juste aujourd'hui » de la séance est alors gardée) */
  model?: { id: string; name: string };
}

export const planSessionDraft = (data: Data, s: Slot): PlanSessionDraft => ({ date: s.date, time: s.start, model: modelId(data, s.programId) });

/** Séance saisie → à écrire. La durée est gardée ; elle devient celle du modèle quand le modèle change. */
export function checkPlanSession(data: Data, d: PlanSessionDraft, slot: Slot | null): { ok: true; value: PlanSessionInput } | { ok: false; error: string } {
  const model = data.programs.find((p) => p.id === d.model);
  if (!model) return { ok: false, error: "Choisis un modèle de séance." };
  const changed = !slot || modelId(data, slot.programId) !== model.id;
  const base = { ...(slot ? { id: slot.id } : {}), date: d.date, ...(changed ? { model: { id: model.id, name: model.name } } : {}) };
  if (!d.time.trim()) return { ok: true, value: { ...base, start: "", end: "", untimed: true } };
  const start = parseHour(d.time);
  if (!start) return { ok: false, error: "Heure invalide : écris-la comme 18:30 (ou laisse vide)." };
  const kept = !changed && slot.start && toMin(slot.end) > toMin(slot.start) ? toMin(slot.end) - toMin(slot.start) : null;
  const min = kept ?? modelMinutes(data, model.id) ?? DEFAULT_SESSION_MIN;
  if (toMin(start) + min > 24 * 60) return { ok: false, error: "La séance finirait après minuit : choisis une heure plus tôt." };
  return { ok: true, value: { ...base, start, end: toHM(toMin(start) + min), untimed: false } };
}

/** Nom sans le mot « deload » : « Pull A – Déload » → « pulla ». */
const withoutDeload = (name: string) => exerciseKey(name).replace("deload", "");
/** Nom sans la marque de variante d'un tableau réimporté : « Push A deload · S8 (2) » → « Push A deload ». */
export const withoutVariant = (name: string) => name.replace(/\s*·\s*S\d+(\s*\(\d+\))?\s*$/i, "");

/**
 * Modèles « deload » en double d'un modèle normal (même nom sans « deload », même programme), avec ce modèle normal.
 * Un modèle deload sans version normale n'est pas un double : il reste.
 */
export function deloadPairs<T extends Pick<Program, "id" | "name" | "planId">>(models: T[]): { deload: T; normal: T }[] {
  const out: { deload: T; normal: T }[] = [];
  for (const d of models) {
    if (!isDeload(d.name)) continue;
    const same = models.filter((m) => !isDeload(m.name) && (m.planId ?? null) === (d.planId ?? null));
    const find = (key: string) => (key ? same.find((m) => exerciseKey(m.name) === key) : undefined);
    const normal = find(withoutDeload(d.name)) ?? find(withoutDeload(withoutVariant(d.name)));
    if (normal) out.push({ deload: d, normal });
  }
  return out;
}

/** Autres programmes qui ont encore des séances à venir, le premier commencé d'abord : à venir, ou à cheval sur celui-ci (lot 57e2). */
export const otherPlans = (data: Data, planId: string, today: DayKey): Plan[] =>
  data.imports.filter((p) => !p.removed && p.id !== planId && planUpcoming(data, p.id, today).length > 0).sort((a, b) => a.start.localeCompare(b.start));
