// Lot 15c : exercices (types de mesure où les séances notent leurs séries), doublons nés des imports et fusion.
import type { Data, MeasureType } from "./types";

const plain = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Clé de comparaison d'un nom d'exercice : sans accents, majuscules, espaces, tirets ni ponctuation (« Pull-ups » = « pull ups »). */
export const exerciseKey = (name: string) => plain(name).replace(/[^a-z0-9]/g, "");

/** Petits mots ignorés pour rapprocher deux noms (« Extension triceps à la poulie » ≈ « Extension triceps poulie »). */
const SMALL = new Set(["a", "au", "aux", "avec", "d", "de", "des", "du", "en", "l", "la", "le", "les", "sur"]);
const words = (name: string) => new Set(plain(name).split(/[^a-z0-9]+/).filter((w) => w && !SMALL.has(w)));

/** Deux exercices notent leurs séries de la même façon (répétitions, durée ou distance) : on peut les fusionner. */
export const canMerge = (a: Pick<MeasureType, "id" | "kind" | "unit">, b: Pick<MeasureType, "id" | "kind" | "unit">) =>
  a.id !== b.id && a.kind === b.kind && (a.unit === "m") === (b.unit === "m");

export interface ExerciseItem {
  type: MeasureType;
  /** Séries notées (toutes séances confondues) */
  sets: number;
  /** Modèles (ni archivés, ni copies du jour) qui l'utilisent */
  models: string[];
}

/** Exercices des séances : types de mesure (non archivés) utilisés par un modèle, par ordre alphabétique. */
export function exerciseList(data: Pick<Data, "programs" | "measureTypes" | "measures">): ExerciseItem[] {
  const used = new Map<string, Set<string>>();
  for (const p of data.programs)
    for (const e of p.exercises) {
      if (!e.measureTypeId) continue;
      const set = used.get(e.measureTypeId) ?? new Set<string>();
      if (!p.archived && !p.sourceId) set.add(p.name);
      used.set(e.measureTypeId, set);
    }
  const sets = new Map<string, number>();
  for (const list of Object.values(data.measures)) for (const m of list) sets.set(m.typeId, (sets.get(m.typeId) ?? 0) + 1);
  return data.measureTypes
    .filter((t) => !t.archived && used.has(t.id))
    .map((t) => ({ type: t, sets: sets.get(t.id) ?? 0, models: [...(used.get(t.id) ?? [])] }))
    .sort((a, b) => a.type.name.localeCompare(b.type.name, "fr"));
}

/** Deux noms qui désignent sans doute le même exercice : même clé, ou les mots de l'un (2 au moins) tous dans l'autre. */
export function likelySame(a: string, b: string): boolean {
  if (exerciseKey(a) === exerciseKey(b)) return true;
  const [x, y] = [words(a), words(b)];
  const [small, big] = x.size <= y.size ? [x, y] : [y, x];
  return small.size >= 2 && [...small].every((w) => big.has(w));
}

/**
 * Doublons possibles, à proposer à la fusion : paires d'exercices compatibles aux noms proches. Le premier est
 * celui à garder par défaut (le plus de séries notées). Un exercice n'apparaît que dans une paire.
 */
export function duplicateSuggestions(list: ExerciseItem[]): [ExerciseItem, ExerciseItem][] {
  const out: [ExerciseItem, ExerciseItem][] = [];
  const taken = new Set<string>();
  for (const [i, a] of list.entries())
    for (const b of list.slice(i + 1)) {
      if (taken.has(a.type.id) || taken.has(b.type.id) || !canMerge(a.type, b.type) || !likelySame(a.type.name, b.type.name)) continue;
      out.push(b.sets > a.sets ? [b, a] : [a, b]);
      taken.add(a.type.id);
      taken.add(b.type.id);
    }
  return out;
}

/** Ligne « Exercices » de l'onglet Séances : « 12 », ou « 12 · 2 doublons » s'il y a des doublons possibles. */
export function exercisesLabel(data: Pick<Data, "programs" | "measureTypes" | "measures">): string {
  const list = exerciseList(data);
  const n = duplicateSuggestions(list).length;
  return n ? `${list.length} · ${n} doublon${n > 1 ? "s" : ""}` : String(list.length);
}
