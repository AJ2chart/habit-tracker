import { formatSeconds } from "./timer";
import type { Exercise, ExerciseKind, Measure, Program, Slot } from "./types";

// ——— Séance : où en est-on dans le programme ———

/** Position dans la séance : exercice et série (à partir de 0). */
export interface SessionPos {
  ex: number;
  set: number;
}

export const totalSets = (p: Program) => p.exercises.reduce((n, e) => n + e.sets, 0);

/** Position après `done` séries validées ; null quand la séance est finie (ou vide). */
export function positionAfter(p: Program, done: number): SessionPos | null {
  let left = Math.max(0, done);
  for (const [ex, e] of p.exercises.entries()) {
    if (left < e.sets) return { ex, set: left };
    left -= e.sets;
  }
  return null;
}

/** Séries déjà notées pour ce bloc avec ce programme : la séance reprend là où elle s'était arrêtée. */
export function setsDoneForSlot(p: Program, measures: Measure[], slotId: string): number {
  const types = new Set(p.exercises.map((e) => e.measureTypeId).filter(Boolean));
  return Math.min(totalSets(p), measures.filter((m) => m.slotId === slotId && types.has(m.typeId)).length);
}

/** « 4 × 15 », « 3 × 45 s ». */
export const exerciseSummary = (e: Pick<Exercise, "kind" | "sets" | "target">) =>
  `${e.sets} × ${e.kind === "duree" ? formatSeconds(e.target) : e.target}`;

/** « Ensuite : … » : l'exercice suivant, ou la fin de la séance. */
export function upNextLabel(p: Program, pos: SessionPos): string {
  const next = p.exercises[pos.ex + 1];
  return next ? `Ensuite : ${next.name} · ${exerciseSummary(next)}` : "Ensuite : fin de la séance";
}

/** Pas des boutons − / + : une répétition, ou 5 secondes. */
export const valueStep = (kind: ExerciseKind) => (kind === "duree" ? 5 : 1);

/** Repos après la série validée : aucun après la toute dernière série de la séance. */
export function restAfter(p: Program, pos: SessionPos): number {
  const isLast = pos.ex === p.exercises.length - 1 && pos.set === p.exercises[pos.ex].sets - 1;
  return isLast ? 0 : p.exercises[pos.ex].restSec;
}

/** Bloc qui s'ouvre en écran Séance : type Séance lié à un programme. */
export const opensSession = (s: Pick<Slot, "kind" | "programId">) => s.kind === "seance" && !!s.programId;

// ——— Saisie d'un programme (Réglages) ———

export const MAX_SETS = 20;

/**
 * Durée tapée : « 90 », « 1:30 », « 1 min 30 », « 45 s », « 2 min ». null si illisible.
 * Un nombre seul compte en secondes.
 */
export function parseDuration(text: string): number | null {
  const t = text.trim().toLowerCase().replace(",", ".");
  let m = /^(\d{1,3}):([0-5]\d)$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d{1,4})\s*(s|sec|secondes?)?$/.exec(t);
  if (m) return Number(m[1]);
  m = /^(\d{1,3})\s*(min|mn|m)\s*(\d{1,2})?\s*(s|sec)?$/.exec(t);
  if (m && (!m[3] || Number(m[3]) < 60)) return Number(m[1]) * 60 + Number(m[3] ?? 0);
  return null;
}

/** Nombre entier tapé, entre min et max ; null sinon. */
export function parseCount(text: string, min: number, max: number): number | null {
  const t = text.trim();
  if (!/^\d{1,4}$/.test(t)) return null;
  const n = Number(t);
  return n >= min && n <= max ? n : null;
}

export interface ExerciseDraft {
  name: string;
  kind: ExerciseKind;
  sets: string;
  target: string;
  rest: string;
}

export interface ProgramDraft {
  name: string;
  exercises: ExerciseDraft[];
}

export const NEW_EXERCISE: ExerciseDraft = { name: "", kind: "reps", sets: "3", target: "10", rest: "1:30" };

/** Brouillon d'après un programme enregistré. */
export const programToDraft = (p: Program): ProgramDraft => ({
  name: p.name,
  exercises: p.exercises.map((e) => ({
    name: e.name,
    kind: e.kind,
    sets: String(e.sets),
    target: e.kind === "duree" ? formatClockInput(e.target) : String(e.target),
    rest: formatClockInput(e.restSec),
  })),
});

/** « 90 » → « 1:30 », « 45 » → « 0:45 » : la forme proposée dans les champs de durée. */
export const formatClockInput = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

export type ProgramCheck =
  | { ok: true; value: { name: string; exercises: { name: string; kind: ExerciseKind; sets: number; target: number; restSec: number }[] } }
  | { ok: false; error: string };

/** Vérifie la saisie et donne un message simple pour la première erreur. */
export function checkProgramDraft(d: ProgramDraft): ProgramCheck {
  const name = d.name.trim();
  if (!name) return { ok: false, error: "Donne un nom au programme." };
  if (!d.exercises.length) return { ok: false, error: "Ajoute au moins un exercice." };
  const exercises = [];
  for (const [i, e] of d.exercises.entries()) {
    const n = `Exercice ${i + 1}`;
    if (!e.name.trim()) return { ok: false, error: `${n} : donne-lui un nom.` };
    const sets = parseCount(e.sets, 1, MAX_SETS);
    if (sets == null) return { ok: false, error: `${n} : nombre de séries entre 1 et ${MAX_SETS}.` };
    const target = e.kind === "duree" ? parseDuration(e.target) : parseCount(e.target, 1, 9999);
    if (target == null || target < 1)
      return { ok: false, error: e.kind === "duree" ? `${n} : durée par série invalide (ex. 0:45 ou 45).` : `${n} : nombre de répétitions invalide.` };
    const restSec = parseDuration(e.rest || "0");
    if (restSec == null) return { ok: false, error: `${n} : temps de repos invalide (ex. 1:30 ou 90).` };
    exercises.push({ name: e.name.trim(), kind: e.kind, sets, target, restSec });
  }
  return { ok: true, value: { name, exercises } };
}

/** « 3 exercices · 10 séries » */
export function programSummary(p: Program): string {
  const n = p.exercises.length;
  const s = totalSets(p);
  return `${n} exercice${n > 1 ? "s" : ""} · ${s} série${s > 1 ? "s" : ""}`;
}
