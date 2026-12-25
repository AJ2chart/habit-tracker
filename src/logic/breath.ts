// Lot 21 : mode Respiration (préréglages de respiration de la tuile Méditation).
import { flattenPlan, intervalAt } from "./intervals";
import type { IntervalPlan } from "./types";

/** Inspire : le cercle grossit ; expire : il rétrécit ; toute autre étape (Bloque, Retiens) : il garde sa taille. */
export type BreathKind = "in" | "out" | "hold";

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();

export function breathKind(name: string): BreathKind {
  const n = fold(name);
  if (n.startsWith("inspir")) return "in";
  if (n.startsWith("expir")) return "out";
  return "hold";
}

/** Taille du cercle, de vide (expiré) à plein (inspiré), en part de sa taille maximale. */
export const BREATH_MIN = 0.35;
export const BREATH_MAX = 1;

export interface BreathState {
  /** Nom de la phase (« Inspire », « Bloque ») */
  name: string;
  kind: BreathKind;
  /** Taille du cercle (BREATH_MIN à BREATH_MAX) */
  scale: number;
  /** Seconde en cours dans la phase (1 à `seconds`) */
  second: number;
  /** Rang de la phase dans la séquence ; le cercle va de `from` à `to` ; part faite (0 à 1) et secondes restantes, exactes */
  index: number;
  from: number;
  to: number;
  progress: number;
  leftSec: number;
  /** Durée de la phase en secondes (un point par seconde) */
  seconds: number;
  /** Cycle en cours (1 à `cycles`) */
  cycle: number;
  cycles: number;
}

/** Taille du cercle à un moment de la phase : de `from` à `to`, en douceur. `worklet` : aussi calculée par l'animation. */
export function breathScale(from: number, to: number, progress: number): number {
  "worklet";
  return from + ((to - from) * (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, progress))))) / 2;
}

/** État de la respiration après `elapsedSec` secondes ; null une fois la séquence finie. */
export function breathAt(plan: IntervalPlan, elapsedSec: number): BreathState | null {
  const flat = flattenPlan(plan);
  const pos = intervalAt(flat, Math.max(0, elapsedSec));
  if (!pos) return null;
  const cur = flat[pos.index];
  const kind = breathKind(cur.name);
  const inPhase = cur.sec - pos.leftSec;
  const progress = cur.sec > 0 ? inPhase / cur.sec : 1;
  // Rétention : plein après une inspiration, petit après une expiration (ou avant la première).
  const before = flat
    .slice(0, pos.index)
    .reverse()
    .map((i) => breathKind(i.name))
    .find((k) => k !== "hold");
  const held = before === "in" ? BREATH_MAX : BREATH_MIN;
  const [from, to] = kind === "in" ? [BREATH_MIN, BREATH_MAX] : kind === "out" ? [BREATH_MAX, BREATH_MIN] : [held, held];
  const [cycle, cycles] = cur.round ? cur.round.split("/").map(Number) : [1, 1];
  return { name: cur.name, kind, scale: breathScale(from, to, progress), index: pos.index, from, to, progress, leftSec: pos.leftSec, second: Math.min(cur.sec, Math.floor(inPhase) + 1), seconds: cur.sec, cycle, cycles };
}

/** Durée totale arrondie à la minute : « ≈ 3 min » (« ≈ 1 min » au moins). */
export const breathTotalLabel = (totalSec: number) => `≈ ${Math.max(1, Math.round(totalSec / 60))} min`;
