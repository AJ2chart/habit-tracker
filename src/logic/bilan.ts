// Bilan d'un programme fini (lot 48c) : échecs et leurs causes, progression de chaque exercice.
import { failNotes, type Climb, type ClimbSession } from "./climb";
import { isDeload, sessionProgram } from "./seances";
import { sessionsBetween, trendDelta, trendLine, type ExerciseDone } from "./sport";
import type { Data } from "./types";

export interface ReviewExercise {
  typeId: string;
  name: string;
  /** « 4 × 5 → 4 × 8 » */
  line: string;
  /** 1 progrès, −1 baisse, 0 stable ou écarts contraires ; null : fait une seule fois, pas comparé */
  trend: -1 | 0 | 1 | null;
  /** Rien n'a changé entre les deux séances */
  stable: boolean;
}

export interface PlanReview {
  fails: ClimbSession[];
  /** « fatigue 2, flemme 1, pas notée 1 » */
  causes: string;
  /** En progrès d'abord, puis sans progrès, en baisse, et ceux faits une seule fois */
  exercises: ReviewExercise[];
  best: ReviewExercise | null;
  stable: string[];
  down: string[];
  up: number;
  /** Exercices faits au moins deux fois */
  compared: number;
}

export const NO_CAUSE = "pas notée";
const MAX_CAUSES = 3;

function causesLine(data: Data, fails: ClimbSession[]): string {
  const counts = new Map<string, number>();
  let none = 0;
  for (const { slot } of fails) {
    const ids = data.failCauses[slot.date]?.[slot.id] ?? [];
    const names = data.causes.filter((c) => ids.includes(c.id)).map((c) => c.name);
    if (!names.length) none++;
    for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  const list = [...counts].sort((a, b) => b[1] - a[1]);
  const more = list.length - MAX_CAUSES;
  return [...list.slice(0, MAX_CAUSES).map(([name, n]) => `${name}\u00a0${n}`), more > 0 ? `${more}\u00a0autre${more > 1 ? "s" : ""}` : "", none ? `${NO_CAUSE.replace(" ", "\u00a0")}\u00a0${none}` : ""].filter(Boolean).join(", ");
}

/** Écart en part de la première séance : kilos soulevés si l'exercice a une charge les deux fois, sinon répétitions, durée ou distance. */
function gain(first: ExerciseDone, last: ExerciseDone): number {
  const loaded = first.maxLoad > 0 && last.maxLoad > 0;
  const total = (e: ExerciseDone) => (loaded ? e.volumeKg : e.each.reduce((n, s) => n + s.value, 0));
  return total(first) > 0 ? (total(last) - total(first)) / total(first) : 0;
}

/** « Squat, Curl » ; au-delà de deux, « Squat, Curl et 3 autres ». */
export function someNames(names: string[]): string {
  const more = names.length - 2;
  return names.slice(0, 2).join(", ") + (more > 0 ? ` et ${more}\u00a0autre${more > 1 ? "s" : ""}` : "");
}

/** Première et dernière séance faite de chaque exercice, séances deload exclues (une série de moins n'est pas une baisse). */
export function planReview(data: Data, climb: Climb): PlanReview {
  const { sessions } = climb;
  const done = new Map(sessionsBetween(data, sessions[0].slot.date, sessions[sessions.length - 1].slot.date).map((s) => [s.workout.slotId, s.exercises]));
  const byType = new Map<string, ExerciseDone[]>();
  for (const { slot, state } of sessions) {
    if (state !== "faite" || slot.deload || isDeload(sessionProgram(data, slot)?.name ?? "")) continue;
    for (const e of done.get(slot.id) ?? []) byType.set(e.typeId, [...(byType.get(e.typeId) ?? []), e]);
  }
  let best: ReviewExercise | null = null;
  let bestGain = -Infinity;
  const exercises = [...byType].map(([typeId, list]): ReviewExercise => {
    const [first, last] = [list[0], list[list.length - 1]];
    if (list.length < 2) return { typeId, name: first.name, line: trendLine(first, first), trend: null, stable: false };
    const { trend, text } = trendDelta(first, last);
    const exercise = { typeId, name: first.name, line: trendLine(first, last), trend, stable: text === "stable" };
    if (trend === 1 && gain(first, last) > bestGain) [best, bestGain] = [exercise, gain(first, last)];
    return exercise;
  });
  const rank = (e: ReviewExercise) => (e.trend === null ? 3 : 1 - e.trend);
  exercises.sort((a, b) => rank(a) - rank(b));
  const fails = sessions.filter((s) => s.state === "echec");
  return {
    fails,
    causes: causesLine(data, fails),
    exercises,
    best,
    stable: exercises.filter((e) => e.stable).map((e) => e.name),
    down: exercises.filter((e) => e.trend === -1).map((e) => e.name),
    up: exercises.filter((e) => e.trend === 1).length,
    compared: exercises.filter((e) => e.trend !== null).length,
  };
}

/** Causes d'un échec dans la liste du bilan. */
export const failCause = (data: Data, s: ClimbSession): string => failNotes(data, s.slot).causes ?? NO_CAUSE;

/** Précision sous un exercice de la liste ; rien pour un progrès : la flèche le dit. */
export const reviewHint = (e: ReviewExercise): string | undefined =>
  e.trend === null ? "Fait une seule fois" : e.trend === -1 ? "En baisse" : e.stable ? "Sans progrès" : undefined;
