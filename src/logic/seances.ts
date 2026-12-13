// Onglet Séances (chantier Séances, S1) : semaine des pastilles, compteur, carte d'un jour.
import { addDays, fromKey, mondayOf } from "./dates";
import { slotsForDay } from "./reminders";
import { formatSeconds } from "./timer";
import { formatDistance, formatLoad, totalSets } from "./workout";
import type { Data, DayKey, Exercise, Measure, Program, Slot } from "./types";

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
export function doneSummary(e: Pick<Exercise, "kind">, sets: Pick<Measure, "value" | "load">[]): string {
  if (!sets.length) return "—";
  const vals = sets.map((m) => setValue(e.kind, m.value));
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
