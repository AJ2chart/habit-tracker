// Onglet Séances (chantier Séances, S1) : semaine des pastilles, compteur, carte d'un jour.
import { addDays, fromKey, mondayOf } from "./dates";
import { planTotalSec } from "./intervals";
import { slotsForDay } from "./reminders";
import { formatDuration } from "./sleep";
import { formatClock, formatSeconds } from "./timer";
import { formatDistance, formatLoad, totalSets } from "./workout";
import type { Data, DayKey, Exercise, Measure, Program, Slot, Workout } from "./types";

/** État d'un jour dans la rangée des pastilles. */
export type SessionDayState = "faite" | "prevue" | "manquee" | "repos";

export interface SessionDay {
  day: DayKey;
  state: SessionDayState;
  /** Blocs Séance du jour (répétitions à venir comprises), dans l'ordre de la journée */
  sessions: Slot[];
}

const isSession = (s: Slot) => s.kind === "seance" && !s.skipped;

/** Séance faite : bloc coché, ou séance finie (durée enregistrée). */
export const sessionDone = (data: Data, s: Slot) => s.done || data.workouts.some((w) => w.slotId === s.id && w.durationSec != null);

/** État d'un jour : rien de prévu (repos), une séance pas faite un jour passé (manquée), à venir (prévue), sinon faite. */
export function sessionDayState(data: Data, sessions: Slot[], day: DayKey, today: DayKey): SessionDayState {
  if (!sessions.length) return "repos";
  const left = sessions.filter((s) => !sessionDone(data, s));
  if (!left.length) return "faite";
  return day < today ? "manquee" : "prevue";
}

/** Les 7 jours (lundi → dimanche) de la semaine qui contient `day`. */
export function sessionWeek(data: Data, day: DayKey, today: DayKey): SessionDay[] {
  const monday = mondayOf(day);
  return Array.from({ length: 7 }, (_, i) => {
    const k = addDays(monday, i);
    const sessions = slotsForDay(data, k).filter(isSession);
    return { day: k, state: sessionDayState(data, sessions, k, today), sessions };
  });
}

/** Compteur « faites / prévues » de la semaine : blocs Séance seulement. */
export function sessionWeekCount(data: Data, week: SessionDay[]): { done: number; planned: number } {
  const all = week.flatMap((d) => d.sessions);
  return { done: all.filter((s) => sessionDone(data, s)).length, planned: all.length };
}

/** Une valeur de série : répétitions, durée ou distance. */
function setValue(kind: Exercise["kind"], v: number): string {
  if (kind === "duree" || kind === "intervalles") return formatSeconds(v);
  if (kind === "distance") return formatDistance(v);
  return String(v);
}

/**
 * Ce qui a été fait pour un exercice : séries identiques « 4 × 8 · 70 kg », sinon « 8 · 8 · 7 · 6 · 70 kg »
 * (charge la plus lourde) ; « — » si aucune série notée.
 */
export function doneSummary(e: Pick<Exercise, "kind">, sets: (Pick<Measure, "value" | "load"> & { seconds?: number | null })[]): string {
  if (!sets.length) return "—";
  // Distance : le temps mis, s'il est noté (« 5,25 km en 27:18 »).
  const vals = sets.map((m) => setValue(e.kind, m.value) + (e.kind === "distance" && m.seconds ? ` en ${formatClock(m.seconds)}` : ""));
  const same = vals.every((v) => v === vals[0]);
  const base = same ? (vals.length === 1 ? vals[0] : `${vals.length} × ${vals[0]}`) : vals.join(" · ");
  const load = Math.max(0, ...sets.map((m) => m.load ?? 0));
  return load ? `${base} · ${formatLoad(load)}` : base;
}

/** Programme d'un bloc Séance (copie « juste aujourd'hui » comprise). */
export const sessionProgram = (data: Data, s: Slot): Program | undefined => (s.programId ? data.programs.find((p) => p.id === s.programId) : undefined);

/** Séries notées pour ce bloc, groupées par exercice du modèle (dans l'ordre du modèle). */
export function doneExercises(data: Data, s: Slot): { name: string; summary: string }[] {
  const program = sessionProgram(data, s);
  if (!program) return [];
  const measures = (data.measures[s.date] ?? []).filter((m) => m.slotId === s.id);
  return program.exercises.map((e) => ({ name: e.name, summary: doneSummary(e, measures.filter((m) => m.typeId === e.measureTypeId)) }));
}

/** « 6 exercices · 18 séries · semaine 3/8 » (semaine seulement pour un programme importé encore suivi). */
export function sessionMeta(data: Data, s: Slot): string {
  const program = sessionProgram(data, s);
  if (!program) return "";
  const n = program.exercises.length;
  const sets = totalSets(program);
  const plan = program.planId ? data.imports.find((p) => p.id === program.planId && !p.removed) : undefined;
  const week = plan ? Math.floor((fromKey(s.date).getTime() - fromKey(plan.start).getTime()) / (7 * 86_400_000)) + 1 : 0;
  return [
    `${n} exercice${n > 1 ? "s" : ""}`,
    `${sets} série${sets > 1 ? "s" : ""}`,
    plan && week >= 1 && week <= plan.weeks ? `semaine ${week}/${plan.weeks}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Ligne « Programme » de l'onglet : « Force · 3 / 8 » (semaine en cours), « Force · dès le 14 déc. », sinon « Aucun ». */
export function planLabel(data: Data, today: DayKey): string {
  const plans = data.imports.filter((p) => !p.removed).sort((a, b) => a.start.localeCompare(b.start));
  const days = (p: { start: DayKey }) => Math.floor((fromKey(today).getTime() - fromKey(p.start).getTime()) / 86_400_000);
  const current = plans.find((p) => days(p) >= 0 && days(p) < p.weeks * 7);
  if (current) return `${current.name} · ${Math.floor(days(current) / 7) + 1} / ${current.weeks}`;
  const next = plans.find((p) => days(p) < 0);
  if (next) return `${next.name} · dès le ${fromKey(next.start).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}`;
  return "Aucun";
}

/** Modèles de séance listés (ni archivés, ni copies « juste aujourd'hui »). */
export const sessionModels = (data: Pick<Data, "programs">): Program[] => data.programs.filter((p) => !p.archived && !p.sourceId);

/** Historique : les séances faites, la plus récente d'abord. */
export function sessionHistory(data: Data): Slot[] {
  return Object.values(data.slots)
    .flat()
    .filter((s) => isSession(s) && sessionDone(data, s))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.start || "99").localeCompare(a.start || "99"));
}

/** « 30 min 14 · ressenti 7/10 » : durée réelle et ressenti d'une séance faite (vide si rien de noté). */
export function doneLength(data: Data, s: Slot): string {
  const w = data.workouts.find((x) => x.slotId === s.id);
  return [w?.durationSec ? formatSeconds(w.durationSec) : "", w?.rpe ? `ressenti ${w.rpe}/10` : ""].filter(Boolean).join(" · ");
}

// ——— S2 : note « pour la prochaine fois », durée estimée ———

/** Modèle d'origine d'un programme (une copie « juste aujourd'hui » compte pour son modèle). */
export function modelId(data: Pick<Data, "programs">, programId: string | null | undefined): string | null {
  if (!programId) return null;
  return data.programs.find((p) => p.id === programId)?.sourceId ?? programId;
}

/** Séances finies du même modèle que ce bloc, sans lui, de la plus récente à la plus ancienne. */
function sameModel(data: Data, s: Slot): Workout[] {
  const model = modelId(data, s.programId);
  if (!model) return [];
  return data.workouts.filter((w) => w.slotId !== s.id && w.durationSec != null && w.date <= s.date && modelId(data, w.programId) === model).reverse();
}

/** Note laissée à la dernière séance du même modèle ('' si effacée ou jamais écrite). */
export function previousNote(data: Data, s: Slot): string {
  return sameModel(data, s).find((w) => w.note != null)?.note ?? "";
}

/** Note de fin de séance pré-remplie : la sienne si déjà saisie, sinon celle de la dernière fois. */
export function notePrefill(data: Data, s: Slot): { note: string; fromLast: boolean } {
  const own = data.workouts.find((w) => w.slotId === s.id)?.note;
  if (own != null) return { note: own, fromLast: false };
  const note = previousNote(data, s);
  return { note, fromLast: !!note };
}

/** Temps d'un exercice sans les repos, en secondes : ~3 s par répétition, durée prévue, 6 min/km, séquence. */
function exerciseSec(e: Exercise): number {
  if (e.kind === "intervalles") return e.intervals ? planTotalSec(e.intervals) : e.target;
  if (e.kind === "reps") return e.sets * e.target * 3;
  if (e.kind === "distance") return e.sets * e.target * 0.36;
  return e.sets * e.target;
}

/**
 * Durée estimée d'une séance, en minutes arrondies à 5 : moyenne des 3 dernières séances réelles du même modèle ;
 * à défaut, calcul (exercices et repos prévus). null sans modèle ou sans exercice.
 */
export function estimateMinutes(data: Data, s: Slot): number | null {
  const program = sessionProgram(data, s);
  if (!program?.exercises.length) return null;
  const last = sameModel(data, s)
    .filter((w) => (w.durationSec ?? 0) > 0)
    .slice(0, 3);
  const sec = last.length
    ? last.reduce((n, w) => n + (w.durationSec ?? 0), 0) / last.length
    : program.exercises.reduce((n, e) => n + exerciseSec(e) + e.restSec * e.sets, 0);
  return Math.max(5, Math.round(sec / 300) * 5);
}

/** « ~55 min », « ~1 h 15 » ; vide sans estimation. */
export function estimateLabel(data: Data, s: Slot): string {
  const m = estimateMinutes(data, s);
  return m == null ? "" : `~${formatDuration(m)}`;
}

/** « cette semaine », « semaine prochaine », « semaine dernière », « dans 3 semaines », « il y a 2 semaines ». */
export function weekRelative(day: DayKey, today: DayKey): string {
  const n = Math.round((fromKey(mondayOf(day)).getTime() - fromKey(mondayOf(today)).getTime()) / (7 * 86_400_000));
  if (n === 0) return "cette semaine";
  if (n === 1) return "semaine prochaine";
  if (n === -1) return "semaine dernière";
  return n > 0 ? `dans ${n} semaines` : `il y a ${-n} semaines`;
}

/** « 7 – 13 déc. », « 28 déc. – 3 janv. » : du lundi au dimanche de la semaine qui contient `day`. */
export function weekRange(day: DayKey): string {
  const monday = mondayOf(day);
  const sunday = addDays(monday, 6);
  const f = (k: DayKey, month: boolean) => fromKey(k).toLocaleDateString("fr-FR", month ? { day: "numeric", month: "short" } : { day: "numeric" });
  const sameMonth = monday.slice(0, 7) === sunday.slice(0, 7);
  return `${f(monday, !sameMonth)} – ${f(sunday, true)}`;
}
