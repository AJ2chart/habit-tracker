import { addDays } from "./dates";
import { planUpcoming } from "./plan-times";
import { exerciseKey } from "./exercises";
import { planWeekOf } from "./program-sheet";
import { isDeload, sessionDone } from "./seances";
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
