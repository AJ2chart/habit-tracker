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

/**
 * « Ressenti au réveil » : toujours posée en premier, juste après l'énergie (texte court facultatif,
 * avec ses #étiquettes). Réponse rangée dans `answers` sous cet identifiant. Question fixe : pas réglable.
 */
export const WAKE_QUESTION: MorningQuestion = { id: "wake", label: "Ressenti au réveil" };

/** « Ma priorité du jour » : toujours présente, réponse dans la colonne `note`. */
export const PRIORITY_QUESTION: MorningQuestion = { id: "priority", label: "Ma priorité du jour" };

/** Questions réglables proposées au départ. */
export const DEFAULT_QUESTIONS: MorningQuestion[] = [
  { id: "obstacle", label: "Ce qui pourrait faire dérailler ma journée" },
  { id: "motivation", label: "Ce qui me motive aujourd’hui" },
];

/** Champ court qui suit « Ce qui pourrait faire dérailler ma journée » (réponse rangée sous cet identifiant). */
export const PARADE = { parentId: "obstacle", id: "obstacle.parade", label: "Ma parade" } as const;

/** Libellés de départ remplacés (déc. 2026) : mis à jour s'ils n'ont pas été personnalisés. */
const OLD_OBSTACLE_LABEL = "Ce qui pourrait me freiner";
const OLD_GRATITUDE = { id: "gratitude", label: "Une chose pour laquelle je suis reconnaissant" };

/** Questions retirées : leurs anciennes réponses restent lisibles sous ce libellé. */
export const RETIRED_QUESTIONS: Record<string, string> = { [OLD_GRATITUDE.id]: OLD_GRATITUDE.label };

/** Libellé à afficher pour une réponse enregistrée : question actuelle, question retirée, sinon « Autre question ». */
export function answerLabel(id: string, questions: MorningQuestion[]): string {
  if (id === PARADE.id) return PARADE.label;
  if (id === WAKE_QUESTION.id) return WAKE_QUESTION.label;
  return questions.find((q) => q.id === id)?.label ?? RETIRED_QUESTIONS[id] ?? "Autre question";
}

/**
 * Met à jour les questions enregistrées avant déc. 2026 : « freiner » devient « faire dérailler ma journée »
 * (même identifiant, réponses gardées) et « reconnaissant » laisse sa place à « Ce qui me motive aujourd’hui »
 * (nouvel identifiant ; les anciennes réponses restent lisibles). Une question renommée à la main n'est pas touchée.
 */
export function upgradeQuestions(qs: MorningQuestion[]): MorningQuestion[] {
  const hasMotivation = qs.some((q) => q.id === "motivation");
  return qs.map((q) => {
    if (q.id === "obstacle" && q.label === OLD_OBSTACLE_LABEL) return { ...q, label: DEFAULT_QUESTIONS[0].label };
    if (q.id === OLD_GRATITUDE.id && q.label === OLD_GRATITUDE.label && !hasMotivation) return { ...DEFAULT_QUESTIONS[1] };
    return q;
  });
}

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
    if (typeof id !== "string" || !id.trim() || id === PRIORITY_QUESTION.id || id === WAKE_QUESTION.id || typeof label !== "string") continue;
    const l = label.trim().slice(0, MAX_QUESTION_LENGTH);
    if (!l || out.some((x) => x.id === id)) continue;
    out.push({ id, label: l });
    if (out.length >= MAX_QUESTIONS) break;
  }
  return upgradeQuestions(out);
}

export const serializeQuestions = (qs: MorningQuestion[]) => JSON.stringify(qs.slice(0, MAX_QUESTIONS).map(({ id, label }) => ({ id, label })));

/** Identifiant libre pour une nouvelle question (stable ensuite, même si elle est renommée). */
export function newQuestionId(existing: MorningQuestion[], seed = Date.now()): string {
  let n = seed;
  let id = `q${n.toString(36)}`;
  while (existing.some((q) => q.id === id) || id === PRIORITY_QUESTION.id || id === WAKE_QUESTION.id || id in RETIRED_QUESTIONS) id = `q${(++n).toString(36)}`;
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

/**
 * Priorité du jour à afficher : le nom du bloc épinglé s'il est encore au planning (pas retiré ni supprimé),
 * sinon l'ancienne priorité écrite (avant déc. 2026), sinon "".
 */
export function priorityText(data: Data, k: DayKey): string {
  const m = data.morning[k];
  if (!m) return "";
  if (m.prioritySlot) {
    const s = (data.slots[k] ?? []).find((x) => x.id === m.prioritySlot && !x.skipped);
    if (s) return s.title;
  }
  return m.note.trim();
}

/** Bloc épinglé comme priorité ce jour-là, s'il est encore au planning. */
export function priorityId(data: Data, k: DayKey): string | null {
  const id = data.morning[k]?.prioritySlot;
  return id && (data.slots[k] ?? []).some((x) => x.id === id && !x.skipped) ? id : null;
}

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
    if (!m || !priorityText(data, k)) continue;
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
