// Nouveau programme (lot 57c) : une semaine composée dans Aube, répétée à l'identique, ou une séance de plus dans un programme lancé.
import { baseName } from "./climb";
import { addDays, fromKey, mondayOf } from "./dates";
import { exerciseKey, typeLabel } from "./exercises";
import { lastDoneSets, TYPE_TABS } from "./plan-edit";
import { DEFAULT_SESSION_MIN, defaultPlanStart, MAX_PLAN_WEEKS, toHM, toMin, WEEKDAYS_FR, type ImportedProgram } from "./program-import";
import { planWeekOf } from "./program-sheet";
import { withoutVariant } from "./plan-weeks";
import { isDeload, isFreeSession, modelId } from "./seances";
import type { Data, DayKey, ExerciseType, Plan, Program, Slot } from "./types";
import { checkProgramDraft, programToDraft, type ExerciseDraft } from "./workout";

/** Séance de la semaine composée ; posée sur deux jours, elle a les mêmes exercices. */
export interface NewSession {
  name: string;
  drafts: ExerciseDraft[];
  /** Séance du dernier programme dont elle vient */
  from?: string;
}
export interface NewEntry {
  /** 0 = lundi … 6 = dimanche */
  weekday: number;
  /** Nom de la séance (`NewSession.name`) */
  name: string;
  /** "HH:MM" ; '' = sans heure */
  hour: string;
  min: number;
}
export interface NewWeek {
  sessions: NewSession[];
  /** Dans l'ordre des jours, puis des heures */
  entries: NewEntry[];
}

export const EMPTY_WEEK: NewWeek = { sessions: [], entries: [] };
/** Heure proposée quand aucun programme n'en donne. */
const DEFAULT_HOUR = "18:00";

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** « Lundi » */
export const weekdayLabel = (weekday: number) => capital(WEEKDAYS_FR[weekday]);
const weekdayIndex = (day: DayKey) => (fromKey(day).getDay() + 6) % 7;

/** La valeur la plus fréquente ; à égalité, la première rencontrée. */
function mostCommon<T>(list: T[], key: (x: T) => string = String): T | undefined {
  const count = new Map<string, { x: T; n: number }>();
  for (const x of list) {
    const c = count.get(key(x));
    if (c) c.n++;
    else count.set(key(x), { x, n: 1 });
  }
  return [...count.values()].reduce<{ x: T; n: number } | undefined>((a, b) => (a && a.n >= b.n ? a : b), undefined)?.x;
}

// ——— Le dernier programme ———

interface PlanSession {
  slot: Slot;
  model: Program;
  /** « Pull A », sans la marque d'une variante ni « deload » */
  name: string;
  deload: boolean;
}

const plainName = (name: string) => baseName(withoutVariant(name)).replace(/\s*[-–—(]*\s*d[ée]load\s*\)?\s*$/i, "").trim() || name.trim();

/** Séances du programme qui ont des exercices ; une séance réglée à part compte pour celle dont elle vient. */
function planSessions(data: Data, plan: Plan): PlanSession[] {
  const byId = new Map(data.programs.map((p) => [p.id, p]));
  return Object.values(data.slots)
    .flat()
    .filter((s) => s.planId === plan.id && s.date >= plan.start && s.kind === "seance" && !s.skipped && !s.routineStep)
    .sort((a, b) => (a.date + (a.start || "99")).localeCompare(b.date + (b.start || "99")))
    .flatMap((slot) => {
      const model = byId.get(modelId(data, slot.programId) ?? "");
      return model?.exercises.length && !isFreeSession(model) ? [{ slot, model, name: plainName(model.name), deload: isDeload(model.name) }] : [];
    });
}

/** Le programme dont on peut repartir : le dernier commencé, sinon le dernier créé ; null s'il n'y en a pas. */
export function lastPlan(data: Data, today: DayKey): Plan | null {
  const plans = data.imports.filter((p) => !p.removed && planSessions(data, p).length).sort((a, b) => b.start.localeCompare(a.start));
  return plans.find((p) => p.start <= today) ?? plans[0] ?? null;
}

/** Heure la plus fréquente du programme ; 18:00 s'il n'en a aucune. */
export const usualHour = (data: Data, plan: Plan | null, name?: string): string =>
  mostCommon((plan ? planSessions(data, plan) : []).filter((s) => !s.slot.untimed && s.slot.start && (!name || s.name === name)).map((s) => s.slot.start)) ?? (name ? usualHour(data, plan) : DEFAULT_HOUR);

const minutesOf = (s: Slot) => (!s.untimed && s.start && s.end > s.start ? toMin(s.end) - toMin(s.start) : DEFAULT_SESSION_MIN);

/** Exercices de la séance avec les charges vraiment soulevées la dernière fois ; jamais fait, la charge prévue. */
function upToDate(data: Data, model: Program, today: DayKey): ExerciseDraft[] {
  const exercises = model.exercises.map((e) => {
    const sets = e.kind === "reps" ? lastDoneSets(data, { id: "", date: today, programId: model.id }, e.measureTypeId) : [];
    return { ...e, loadSet: undefined, load: sets.length ? Math.max(...sets.map((m) => m.load ?? 0)) || null : e.load };
  });
  return programToDraft({ id: "", name: "", exercises }).exercises;
}

/**
 * Semaine la plus courante du programme (mêmes séances les mêmes jours) ; à égalité, la plus récente. Une semaine allégée
 * ne compte que s'il n'y en a pas d'autre, et une variante « Pull A · S3 » laisse la place à la Pull A normale.
 */
export function typicalWeek(data: Data, plan: Plan, today: DayKey): NewWeek {
  const all = planSessions(data, plan);
  const weeks = new Map<number, PlanSession[]>();
  for (const s of all) weeks.set(planWeekOf(plan, s.slot.date), [...(weeks.get(planWeekOf(plan, s.slot.date)) ?? []), s]);
  const normal = [...weeks].filter(([n, l]) => !plan.deloadWeeks?.includes(n) && !l.some((s) => s.deload || s.slot.deload));
  const pool = (normal.length ? normal : [...weeks]).map(([, l]) => l).reverse();
  const place = (s: PlanSession) => `${weekdayIndex(s.slot.date)}|${exerciseKey(s.name)}`;
  const shape = (l: PlanSession[]) => l.map(place).sort().join(" ");
  const chosen = mostCommon(pool, shape) ?? [];
  const alike = pool.filter((l) => shape(l) === shape(chosen)).flat();
  const entries = [...new Map(chosen.map((s) => [place(s), s])).values()].map((s): NewEntry => {
    const slot = mostCommon(alike.filter((x) => place(x) === place(s)).map((x) => x.slot), (x) => (x.untimed ? "" : x.start))!;
    return { weekday: weekdayIndex(slot.date), name: s.name, hour: slot.untimed ? "" : slot.start, min: minutesOf(slot) };
  });
  const sessions: NewSession[] = [];
  for (const e of entries) {
    const known = sessions.find((s) => exerciseKey(s.name) === exerciseKey(e.name));
    if (known) {
      e.name = known.name;
      continue;
    }
    // Du plus récent au plus ancien : la séance normale d'abord, une variante ou une version allégée à défaut.
    const models = all.filter((s) => exerciseKey(s.name) === exerciseKey(e.name)).map((s) => s.model).reverse();
    const model = models.find((m) => exerciseKey(m.name) === exerciseKey(e.name)) ?? models.find((m) => !isDeload(m.name)) ?? models[0];
    sessions.push({ name: e.name, drafts: upToDate(data, model, today), from: model.id });
  }
  return { sessions, entries: sortEntries(entries) };
}

// ——— Composer la semaine ———

const sortEntries = (list: NewEntry[]) => [...list].sort((a, b) => a.weekday - b.weekday || (a.hour || "99").localeCompare(b.hour || "99"));

/** Types proposés pour une séance ; « Hybride » les mélange tous. */
export type SessionKind = ExerciseType | "Hybride";
export const SESSION_KINDS: { kind: SessionKind; label: string; hint: string }[] = [
  { kind: "Pull", label: "Pull", hint: "Dos, biceps" },
  { kind: "Push", label: "Push", hint: "Pectoraux, épaules, triceps" },
  { kind: "Jambes", label: typeLabel("Jambes"), hint: "Jambes" },
  { kind: "Hybride", label: "Hybride", hint: "Un peu de tout" },
  { kind: "Cardio", label: "Cardio", hint: "Course, vélo, fractionné" },
];
export const kindLabel = (k: SessionKind) => (k === "Hybride" ? k : typeLabel(k));
/** Type montré à l'ouverture de la liste d'exercices. */
export const firstType = (k: SessionKind): ExerciseType => (k === "Hybride" ? TYPE_TABS[0] : k);

/** « Pull A », ou la première lettre libre ; tirets, accents et majuscules ignorés. */
export function freeSessionName(kind: SessionKind, taken: string[]): string {
  const used = new Set(taken.map(exerciseKey));
  for (let i = 0; ; i++) {
    const name = `${kindLabel(kind)} ${i < 26 ? String.fromCharCode(65 + i) : i + 1}`;
    if (!used.has(exerciseKey(name))) return name;
  }
}

/** Pose une séance un jour : nouvelle, ou la même qu'un autre jour. */
export const placeSession = (w: NewWeek, weekday: number, s: NewSession, hour: string): NewWeek => {
  const min = w.entries.find((e) => e.name === s.name)?.min ?? DEFAULT_SESSION_MIN;
  return {
    sessions: w.sessions.some((x) => x.name === s.name) ? w.sessions : [...w.sessions, s],
    entries: sortEntries([...w.entries, { weekday, name: s.name, hour, min }]),
  };
};

/** Retire la séance de ce jour ; plus posée nulle part, son nom redevient libre. */
export function removeEntry(w: NewWeek, entry: NewEntry): NewWeek {
  const entries = w.entries.filter((e) => e !== entry);
  return { entries, sessions: w.sessions.filter((s) => entries.some((e) => e.name === s.name)) };
}

/** Jours qui suivent l'heure de celui-ci : la même séance à la même heure. Une heure différente a été choisie exprès. */
export const sameEntries = (w: NewWeek, entry: NewEntry) => w.entries.filter((e) => e.name === entry.name && e.hour === entry.hour);

export const editEntry = (w: NewWeek, entry: NewEntry, drafts: ExerciseDraft[], hour: string): NewWeek => {
  const same = new Set(sameEntries(w, entry));
  return {
    sessions: w.sessions.map((s) => (s.name === entry.name ? { ...s, drafts } : s)),
    entries: sortEntries(w.entries.map((e) => (same.has(e) ? { ...e, hour } : e))),
  };
};

/** « Lundi, mercredi et vendredi » */
export function daysLabel(entries: NewEntry[]): string {
  const names = [...new Set(entries.map((e) => e.weekday))].sort((a, b) => a - b).map((d) => WEEKDAYS_FR[d]);
  return capital(names.length > 1 ? `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}` : (names[0] ?? ""));
}

// ——— « Tu commences quand ? » ———

const planEnd = (data: Data, plan: Plan): DayKey => {
  const last = planSessions(data, plan).at(-1)?.slot.date ?? "";
  const end = addDays(plan.start, plan.weeks * 7 - 1);
  return last > end ? last : end;
};
/** Programmes pas finis qui ont encore leurs séances, avec leur dernier jour. */
const openPlans = (data: Data, today: DayKey) =>
  data.imports.filter((p) => !p.removed && planSessions(data, p).length).map((plan) => ({ plan, end: planEnd(data, plan) })).filter((x) => x.end >= today);

/** Le programme en cours, dont un tableau peut remplacer les séances à venir ; null s'il est fini ou pas commencé. */
export const runningPlan = (data: Data, today: DayKey): Plan | null => openPlans(data, today).find((x) => x.plan.start <= today)?.plan ?? null;

/** Ce programme, s'il n'est ni fini ni retiré. */
export const openPlan = (data: Data, today: DayKey, id: string | null): Plan | null => openPlans(data, today).find((x) => x.plan.id === id)?.plan ?? null;

/** Lundi proposé : celui qui suit la fin du programme en cours, sinon le prochain. `min` : un lundi passé créerait des séances déjà ratées. */
export function newPlanStart(data: Data, today: DayKey): { min: DayKey; start: DayKey } {
  const min = defaultPlanStart(today);
  const end = openPlans(data, today).reduce((a, x) => (x.end > a ? x.end : a), "");
  const after = end ? addDays(mondayOf(end), 7) : min;
  return { min, start: after > min ? after : min };
}

/** « 4 janvier » */
const dayMonth = (day: DayKey) => fromKey(day).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });

/** « Force finit le 3 janvier : les deux programmes se chevauchent. » ; '' sinon. */
export function overlapNote(data: Data, start: DayKey, weeks: number, today: DayKey): string {
  const other = openPlans(data, today).find((x) => x.end >= start && x.plan.start < addDays(start, weeks * 7));
  return other ? `${other.plan.name} finit le ${dayMonth(other.end)}\u00a0: les deux programmes se chevauchent.` : "";
}

/** « Du lundi 4 janvier au dimanche 31 janvier » */
export const planSpan = (start: DayKey, weeks: number) => `Du lundi ${dayMonth(start)} au dimanche ${dayMonth(addDays(start, weeks * 7 - 1))}`;

export const newPlanName = (start: DayKey) => `Programme du ${dayMonth(start)}`;
export const clampWeeks = (n: number) => Math.min(MAX_PLAN_WEEKS, Math.max(1, n));

/** La semaine répétée `weeks` fois, prête pour `importPlan`. */
export function buildNewPlan(w: NewWeek, weeks: number, name: string): { ok: true; program: ImportedProgram } | { ok: false; error: string } {
  if (!w.entries.length) return { ok: false, error: "Ajoute au moins une séance." };
  const models: ImportedProgram["models"] = [];
  for (const s of w.sessions) {
    const r = checkProgramDraft({ name: s.name, exercises: s.drafts });
    if (!r.ok) return { ok: false, error: `${s.name}. ${r.error}` };
    models.push({ key: s.name, name: s.name, exercises: r.value.exercises });
  }
  const sessions = Array.from({ length: weeks }, (_, i) =>
    w.entries.map((e) => ({ week: i + 1, weekday: e.weekday, model: e.name, time: e.hour || null, durationMin: e.hour ? Math.min(e.min, 1439 - toMin(e.hour)) : e.min })),
  ).flat();
  return { ok: true, program: { name, weeks, models, sessions } };
}

// ——— « + » sur un jour d'un programme lancé ———

export interface PlanChoice {
  model: { id: string; name: string };
  start: string;
  end: string;
  untimed: boolean;
}

/** Début et fin d'une séance ajoutée à cette heure ('' = sans heure), sans dépasser minuit. */
export const newTimes = (hour: string, min = DEFAULT_SESSION_MIN) =>
  hour ? { start: hour, end: toHM(Math.min(toMin(hour) + min, 1439)), untimed: false } : { start: "", end: "", untimed: true };

/** Séances du programme à reprendre un autre jour, à leur heure la plus fréquente : ni variantes, ni versions allégées. */
export function planChoices(data: Data, plan: Plan): PlanChoice[] {
  const all = planSessions(data, plan);
  const models = [...new Map(all.filter((s) => !s.deload && exerciseKey(s.model.name) === exerciseKey(s.name)).map((s) => [s.model.id, s.model])).values()];
  return models.map((m) => {
    const slot = mostCommon(all.filter((s) => s.model.id === m.id).map((s) => s.slot), (s) => (s.untimed ? "" : s.start))!;
    return { model: { id: m.id, name: m.name }, ...newTimes(slot.untimed ? "" : slot.start, minutesOf(slot)) };
  });
}

/** Noms déjà pris dans un programme. */
export const planNames = (data: Pick<Data, "programs">, plan: Plan): string[] => data.programs.filter((p) => p.planId === plan.id).map((p) => plainName(p.name));
