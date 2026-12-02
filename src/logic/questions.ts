import { addDays } from "./dates";
import type { Data, DayKey, Mood, PriorityKept } from "./types";

/**
 * Questions guidées du matin. Elles restent les mêmes d'un jour à l'autre (pas de rotation)
 * pour pouvoir comparer les réponses dans le temps. Chaque question garde un identifiant
 * stable : la renommer garde ses réponses.
 */
export interface MorningQuestion {
  id: string;
  label: string;
}

/** « Ma priorité du jour » : toujours présente, réponse dans la colonne `note`. */
export const PRIORITY_QUESTION: MorningQuestion = { id: "priority", label: "Ma priorité du jour" };

/** Questions réglables proposées au départ. */
export const DEFAULT_QUESTIONS: MorningQuestion[] = [
  { id: "obstacle", label: "Ce qui pourrait me freiner" },
  { id: "gratitude", label: "Une chose pour laquelle je suis reconnaissant" },
];

/** Questions réglables au plus : les 2 de départ + 3 en plus. */
export const MAX_QUESTIONS = 5;
export const MAX_QUESTION_LENGTH = 120;

/**
 * Lit les questions réglables enregistrées (JSON). Absent ou illisible : questions de départ.
 * Une liste vide est gardée (toutes supprimées). Les entrées abîmées, en double ou vides sont écartées.
 */
export function parseQuestions(raw: string | undefined): MorningQuestion[] {
  if (raw == null) return DEFAULT_QUESTIONS;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return DEFAULT_QUESTIONS;
  }
  if (!Array.isArray(parsed)) return DEFAULT_QUESTIONS;
  const out: MorningQuestion[] = [];
  for (const q of parsed) {
    if (!q || typeof q !== "object") continue;
    const { id, label } = q as { id?: unknown; label?: unknown };
    if (typeof id !== "string" || !id.trim() || id === PRIORITY_QUESTION.id || typeof label !== "string") continue;
    const l = label.trim().slice(0, MAX_QUESTION_LENGTH);
    if (!l || out.some((x) => x.id === id)) continue;
    out.push({ id, label: l });
    if (out.length >= MAX_QUESTIONS) break;
  }
  return out;
}

export const serializeQuestions = (qs: MorningQuestion[]) => JSON.stringify(qs.slice(0, MAX_QUESTIONS).map(({ id, label }) => ({ id, label })));

/** Identifiant libre pour une nouvelle question (stable ensuite, même si elle est renommée). */
export function newQuestionId(existing: MorningQuestion[], seed = Date.now()): string {
  let n = seed;
  let id = `q${n.toString(36)}`;
  while (existing.some((q) => q.id === id) || id === PRIORITY_QUESTION.id) id = `q${(++n).toString(36)}`;
  return id;
}

/** Réponses enregistrées (JSON) → objet ; valeurs non textuelles ou vides écartées. */
export function parseAnswers(raw: string | null | undefined): Record<string, string> {
  if (!raw) return {};
  try {
    const p = JSON.parse(raw) as unknown;
    if (!p || typeof p !== "object" || Array.isArray(p)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(p)) if (typeof v === "string" && v) out[k] = v;
    return out;
  } catch {
    return {};
  }
}

export const PRIORITY_KEPT_LABELS: Record<PriorityKept, string> = { 2: "Tenue", 1: "En partie", 0: "Non" };

export interface PriorityStats {
  /** Jours avec une priorité écrite le matin */
  set: number;
  /** Dont le bilan du soir est noté */
  answered: number;
  kept: number;
  partial: number;
  missed: number;
  /** Part des priorités tenues (entièrement), en % des bilans notés */
  rate: number;
  /** Humeur du soir moyenne selon le bilan, quand il y a au moins 2 jours de chaque côté */
  mood: { kept: number; missed: number } | null;
}

/** Priorités du matin tenues ou non sur les `windowDays` derniers jours (aujourd'hui compris). */
export function priorityStats(data: Data, today: DayKey, windowDays = 30): PriorityStats {
  let set = 0;
  let kept = 0;
  let partial = 0;
  let missed = 0;
  const moods: Record<"kept" | "missed", Mood[]> = { kept: [], missed: [] };
  for (let i = 0; i < windowDays; i++) {
    const k = addDays(today, -i);
    const m = data.morning[k];
    if (!m?.note.trim()) continue;
    set++;
    if (m.priorityKept == null) continue;
    if (m.priorityKept === 2) kept++;
    else if (m.priorityKept === 1) partial++;
    else missed++;
    const evening = data.journal[k]?.mood;
    if (evening != null && m.priorityKept !== 1) moods[m.priorityKept === 2 ? "kept" : "missed"].push(evening);
  }
  const answered = kept + partial + missed;
  const avg = (l: Mood[]) => l.reduce<number>((a, b) => a + b, 0) / l.length;
  return {
    set,
    answered,
    kept,
    partial,
    missed,
    rate: answered ? Math.round((kept / answered) * 100) : 0,
    mood: moods.kept.length >= 2 && moods.missed.length >= 2 ? { kept: avg(moods.kept), missed: avg(moods.missed) } : null,
  };
}
