import { fold, tagsOf } from "./search";
import { addDays } from "./dates";
import type { Data, DayKey } from "./types";

/** Étiquettes de départ, proposées tant qu'on n'a pas les siennes. Groupées par thème, du plus courant au moins courant. */
export const STARTER_TAGS = [
  // contexte
  "travail", "famille", "amis", "seul",
  // corps
  "sport", "fatigue", "malade", "douleur",
  // charge
  "réunions", "rush", "écrans",
  // ressenti
  "stress", "anxiété", "calme", "fierté",
  // dehors
  "nature", "sortie",
] as const;

/** Nombre d'utilisations de chaque étiquette : notes du soir, du matin, rapides et des créneaux. */
export function tagCounts(data: Data): Map<string, number> {
  const counts = new Map<string, number>();
  const add = (text?: string | null) => {
    for (const t of tagsOf(text)) counts.set(t, (counts.get(t) ?? 0) + 1);
  };
  for (const j of Object.values(data.journal)) add(j.text);
  for (const m of Object.values(data.morning)) {
    add(m.note);
    for (const a of Object.values(m.answers ?? {})) add(a);
  }
  for (const list of Object.values(data.slots)) for (const s of list) add(s.note);
  for (const list of Object.values(data.notes ?? {})) for (const n of list) add(n.text);
  return counts;
}

/**
 * Étiquettes à proposer : d'abord les siennes, des plus utilisées aux moins utilisées,
 * puis les étiquettes de départ pas encore utilisées. Une étiquette n'apparaît qu'une fois
 * (accents et majuscules ignorés).
 */
export function suggestTags(data: Data): string[] {
  const own = [...tagCounts(data).entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  const seen = new Set(own.map(fold));
  return [...own, ...STARTER_TAGS.filter((t) => !seen.has(fold(t)))];
}

/** Étiquettes d'un jour (notes du soir, du matin, réponses, notes rapides, créneaux). */
function tagsOfDay(data: Data, k: DayKey): string[] {
  const m = data.morning[k];
  return [
    ...tagsOf(data.journal[k]?.text),
    ...tagsOf(m?.note),
    ...Object.values(m?.answers ?? {}).flatMap((a) => tagsOf(a)),
    ...(data.notes?.[k] ?? []).flatMap((n) => tagsOf(n.text)),
    ...(data.slots[k] ?? []).flatMap((s) => tagsOf(s.note)),
  ];
}

/**
 * Les `n` étiquettes à proposer en pastilles : les plus utilisées sur les 60 derniers jours
 * (à égalité, la plus récente d'abord), complétées par les suggestions habituelles.
 */
export function topTags(data: Data, today: DayKey, n = 6): string[] {
  const stats = new Map<string, { count: number; last: number }>();
  for (let i = 0; i < 60; i++) {
    for (const t of tagsOfDay(data, addDays(today, -i))) {
      const st = stats.get(t) ?? { count: 0, last: i };
      st.count++;
      st.last = Math.min(st.last, i);
      stats.set(t, st);
    }
  }
  const recent = [...stats.entries()].sort((a, b) => b[1].count - a[1].count || a[1].last - b[1].last || a[0].localeCompare(b[0])).map(([t]) => t);
  const seen = new Set(recent.map(fold));
  return [...recent, ...suggestTags(data).filter((t) => !seen.has(fold(t)))].slice(0, n);
}

/** Recherche d'étiquette : celles qui commencent par le texte tapé, puis celles qui le contiennent (accents ignorés). */
export function searchTags(all: string[], query: string, n = 6): string[] {
  const q = fold(cleanTag(query));
  if (!q) return [];
  const starts = all.filter((t) => fold(t).startsWith(q));
  const contains = all.filter((t) => !fold(t).startsWith(q) && fold(t).includes(q));
  return [...starts, ...contains].slice(0, n);
}

/** Texte tapé → étiquette valide : sans « # » ni espaces, lettres, chiffres, « _ » et « - » seulement, en minuscules. */
export const cleanTag = (s: string) =>
  s
    .trim()
    .replace(/^#+/, "")
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{N}_-]/gu, "")
    .toLowerCase()
    .slice(0, 30);

// « - » n'est pas échappé : avec le drapeau « u », « \- » hors crochets est refusé (plantait sur #mal-de-tête).
const tagRe = (tag: string) => new RegExp(`(^|\\s)#${tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}_-])`, "iu");

/** Ajoute l'étiquette à la fin de la note, ou la retire si elle y est déjà. */
export function toggleTag(text: string, tag: string): string {
  const re = tagRe(tag);
  if (re.test(text)) return text.replace(re, "").replace(/[ \t]{2,}/g, " ").trim();
  const t = text.replace(/\s+$/, "");
  return t ? `${t} #${tag}` : `#${tag}`;
}
