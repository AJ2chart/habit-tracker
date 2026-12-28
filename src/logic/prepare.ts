// « Prépare ta journée » (lot 54a) : le texte libre du matin, ses étiquettes, et la sélection dont on fait une tâche.
import { tagsOf } from "./search";
import type { Data, DayKey } from "./types";

/** Rangés dans les réponses du matin (`answers`) : la base ne change pas, recherche et sauvegarde les lisent déjà. */
export const PREPARE = { text: "prepare", tags: "prepare.tags", at: "prepare.at" } as const;

/** Réglage : dernier jour où « C'est parti » a été touché ; l'écran n'est plus proposé ce jour-là. */
export const PREPARE_DONE_KEY = "prepare_done";

/** Réglage : tâches en retard gardées pour aujourd'hui (« Aujourd'hui », lot 54b), après leur jour ; un autre jour, il ne vaut plus rien. */
export const PREPARE_KEPT_KEY = "prepare_kept";
export function keptTasks(value: string | undefined, today: DayKey): string[] {
  const [day, ...ids] = (value ?? "").split(" ");
  return day === today ? ids : [];
}
export const keepTask = (value: string | undefined, today: DayKey, id: string): string => [today, ...new Set([...keptTasks(value, today), id])].join(" ");

export interface Prepared {
  text: string;
  tags: string[];
  /** "HH:MM" de la première frappe ; "" sans texte */
  at: string;
}

export function preparedOf(data: Data, day: DayKey): Prepared {
  const a = data.morning[day]?.answers ?? {};
  return { text: a[PREPARE.text] ?? "", tags: tagsOf(a[PREPARE.tags]), at: a[PREPARE.at] ?? "" };
}

/** Réponses à enregistrer pour ce texte. L'heure est celle de la première frappe ; un texte vidé l'efface. */
export function prepareText(text: string, at: string, now: string): Record<string, string> {
  const empty = !text.trim();
  return { [PREPARE.text]: empty ? "" : text, [PREPARE.at]: empty ? "" : at || now };
}

export const prepareTags = (tags: string[]): Record<string, string> => ({ [PREPARE.tags]: tags.map((t) => `#${t}`).join(" ") });

/** Réponses du matin qui se lisent : toutes, sauf l'heure du texte. */
export const readableAnswers = (answers: Record<string, string> | undefined): [string, string][] =>
  Object.entries(answers ?? {}).filter(([id, text]) => id !== PREPARE.at && text.trim());

/** Mots d'un texte ; un signe seul (« : », « ? ») n'en est pas un. */
export const wordCount = (text: string): number => text.match(/\S*[\p{L}\p{N}]\S*/gu)?.length ?? 0;
export function wordLabel(text: string): string {
  const n = wordCount(text);
  return `${n} mot${n > 1 ? "s" : ""}`;
}

/**
 * Nom de la tâche à faire du texte sélectionné ; "" sans sélection. Plusieurs lignes n'en font qu'une, et la première
 * lettre passe en majuscule : la sélection commence souvent au milieu d'une phrase.
 */
export function selectedTask(text: string, start: number, end: number): string {
  const picked = text.slice(Math.min(start, end), Math.max(start, end)).replace(/\s+/g, " ").trim();
  const [first = ""] = picked;
  return first.toLocaleUpperCase("fr") + picked.slice(first.length);
}
