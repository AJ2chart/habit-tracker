// Importer un tableau Excel (lot 57d2) : remplacer les séances à venir de son programme, ou en faire un nouveau.
import { addDays, plural, weekday } from "./dates";
import { exerciseKey, typeLabel } from "./exercises";
import { openPlan, runningPlan, weekdayLabel } from "./new-plan";
import { planRows, weekChanges, weeksLabel, type PlanRow } from "./plan-paste";
import { planUpcoming } from "./plan-times";
import { planWeekOf, parsePlanSheet, lateSession, planReimport, sheetErrors, sheetExercises, sheetLength, sheetTypes, sheetVariants, type Reimport, type SheetSession } from "./program-sheet";
import { withoutVariant } from "./plan-weeks";
import { DEFAULT_SESSION_MIN, toHM, toMin, type ImportedProgram } from "./program-import";
import type { Data, DayKey, Plan } from "./types";

/** Tableau lu, et le programme auquel il se rapporte. */
export interface PlanFile {
  sessions: SheetSession[];
  /** Programme dont il porte le numéro, même fini ou retiré */
  from: Plan | null;
  /** Programme dont il peut remplacer les séances à venir ; null : seulement un nouveau */
  target: Plan | null;
  /** Nom du nouveau programme */
  name: string;
}

export interface SheetRecap {
  program: ImportedProgram;
  rows: PlanRow[];
  /** Ce que le tableau change en plus d'une semaine à l'autre */
  notes: string[];
  /** Semaines où ce jour est attendu */
  weeksOn: (weekday: number) => number;
  /** Présent : les séances à venir de `plan` sont remplacées */
  replace?: { plan: Plan; value: Reimport };
}

type Checked<T> = { ok: true; value: T } | { ok: false; errors: string[] };

/** « Force hiver » pour « Force hiver (1).xlsx » ; '' quand Android donne un numéro à la place du nom. */
export const sheetFileTitle = (file: string): string => (/([^/:]+)\.xlsx$/i.exec(file)?.[1] ?? "").replace(/\s*\(\d+\)$/, "").trim();

export function readPlanFile(bytes: Uint8Array, file: string, data: Data, today: DayKey): Checked<PlanFile> {
  const sheet = parsePlanSheet(bytes);
  if (!sheet.ok) return sheet;
  const from = data.imports.find((p) => p.id === sheet.planId) ?? null;
  return { ok: true, value: { sessions: sheet.sessions, from, target: openPlan(data, today, sheet.planId) ?? runningPlan(data, today), name: from?.name ?? (sheetFileTitle(file) || "Mon programme") } };
}

const typeNotes = (types: Reimport["types"]) => types.map((t) => `${t.name} passe en ${typeLabel(t.type)}, dans toute l’appli.`);

function replaceRecap(data: Data, plan: Plan, sessions: SheetSession[], today: DayKey): Checked<SheetRecap> {
  const r = planReimport(data, plan, sessions, today);
  if (!r.ok) return r;
  const v = r.value;
  const program: ImportedProgram = {
    name: plan.name,
    weeks: v.weeks,
    models: v.models.map((m, i) => ({ key: String(i), name: m.name, exercises: m.exercises })),
    sessions: v.sessions.map((s) => ({
      week: planWeekOf(plan, s.date),
      weekday: (weekday(s.date) + 6) % 7,
      model: String(s.model),
      time: s.start || null,
      durationMin: s.start ? toMin(s.end) - toMin(s.start) : DEFAULT_SESSION_MIN,
    })),
    deloadWeeks: plan.deloadWeeks,
  };
  // Jours encore à venir, sans ceux où une séance est déjà faite ou commencée.
  const open = new Set(planUpcoming(data, plan.id, today).map((s) => s.id));
  const gone = new Set(Object.values(data.slots).flat().filter((s) => s.planId === plan.id && !s.skipped && !open.has(s.id)).map((s) => s.date));
  const weeksOn = (day: number) => Array.from({ length: v.weeks }, (_, w) => addDays(plan.start, w * 7 + day)).filter((d) => d >= today && !gone.has(d)).length;
  const notes = [...(v.weeks > plan.weeks ? [`${plan.name} passe de ${plan.weeks} à ${plural(v.weeks, "semaine")}.`] : []), ...typeNotes(v.types)];
  return { ok: true, value: { program, rows: planRows(program, data, plan, false), notes, weeksOn, replace: { plan, value: v } } };
}

function newRecap(data: Data, file: PlanFile): Checked<SheetRecap> {
  const { errors, err } = sheetErrors();
  // Premières semaines effacées du tableau : le programme commence quand même par une semaine remplie.
  const skipped = file.sessions.reduce((n, s) => Math.min(n, s.week), Infinity) - 1;
  const sessions = file.sessions.map((s) => ({ ...s, week: s.week - skipped, title: withoutVariant(s.title) }));
  const slots = Object.values(data.slots).flat().filter((s) => !!file.from && s.planId === file.from.id);
  const variants = sheetVariants(sessions, sheetExercises(data, file.from?.id ?? null, sessions, err));
  const types = sheetTypes(data, sessions);
  const typeOf = (e: { name: string; kind: string }) => types.find((t) => t.kind === e.kind && exerciseKey(t.name) === exerciseKey(e.name))?.type;
  const weeks = Math.max(...sessions.map((s) => s.week));
  const program: ImportedProgram = {
    name: file.name,
    weeks,
    models: variants.map((v, i) => ({ key: String(i), name: v.name, exercises: v.exercises.map((e) => ({ ...e, type: typeOf(e) })) })),
    sessions: sessions.map((s) => {
      const durationMin = sheetLength(slots, s.title);
      if (s.time && toMin(s.time) + durationMin > 24 * 60) err(s.line, lateSession(s));
      return { week: s.week, weekday: s.weekday, model: String(variants.findIndex((v) => v.sessions.includes(s))), time: s.time, durationMin };
    }),
    deloadWeeks: file.from?.deloadWeeks?.map((w) => w - skipped).filter((w) => sessions.some((s) => s.week === w)),
  };
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { program, rows: planRows(program, data, file.from, false), notes: typeNotes(types), weeksOn: () => weeks } };
}

export const sheetRecap = (data: Data, file: PlanFile, replace: boolean, today: DayKey): Checked<SheetRecap> =>
  replace && file.target ? replaceRecap(data, file.target, file.sessions, today) : newRecap(data, file);

/** À l'ouverture : « Remplacer » si le tableau porte le numéro du programme et qu'il y reste des séances à venir. */
export function firstRecap(data: Data, file: PlanFile, today: DayKey): Checked<SheetRecap> {
  if (!file.target || file.target.id !== file.from?.id) return sheetRecap(data, file, false, today);
  const replaced = sheetRecap(data, file, true, today);
  if (replaced.ok) return replaced;
  const fresh = sheetRecap(data, file, false, today);
  return fresh.ok ? fresh : replaced;
}

/** Heures changées dans Aube, posées sur toutes les semaines ; les autres lignes gardent les heures du tableau, semaine par semaine. */
export const touchedRows = (before: PlanRow[], rows: PlanRow[]) => rows.filter((r) => before.find((x) => x.key === r.key)?.hour !== r.hour);

/** Une séance dont l'heure n'est pas celle de sa ligne : « Lundi, Push A : 07:00 en semaine 3. » */
export function hourChanges(p: ImportedProgram, rows: PlanRow[]): string[] {
  return rows.flatMap((r) => {
    const other = new Map<string, number[]>();
    for (const i of r.sessions) {
      const { time, week } = p.sessions[i];
      if ((time ?? "") !== r.hour) other.set(time ?? "", [...(other.get(time ?? "") ?? []), week]);
    }
    return [...other].map(([hour, weeks]) => `${weekdayLabel(r.weekday)}, ${r.name}\u00a0: ${hour || "sans heure"} en ${weeksLabel(weeks)}.`);
  });
}

export const recapChanges = (r: SheetRecap, p: ImportedProgram, rows: PlanRow[]): string[] => [...r.notes, ...weekChanges(p, rows, r.weeksOn), ...hourChanges(p, rows)];

/** Les heures du récapitulatif, reposées sur les séances à écrire. */
export const withRecapHours = (v: Reimport, p: ImportedProgram): Reimport => ({
  ...v,
  sessions: v.sessions.map((s, i) => {
    const { time, durationMin } = p.sessions[i];
    return { ...s, start: time ?? "", end: time ? toHM(toMin(time) + durationMin) : "", untimed: !time };
  }),
});
