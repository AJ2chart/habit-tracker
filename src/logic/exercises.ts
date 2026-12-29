// Lot 15c : exercices (types de mesure où les séances notent leurs séries), doublons nés des imports et fusion.
import { EXERCISE_TYPES, type Data, type Exercise, type ExerciseKind, type ExerciseType, type MeasureType } from "./types";
import { exerciseSummary, programToDraft, type ExerciseDraft } from "./workout";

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

/** « Nom », sans coupure de ligne entre le nom et ses guillemets. */
export const quoted = (name: string) => `«\u00a0${name}\u00a0»`;
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}` : names[0]);

/** Ce que fera la fusion, dit avant de la lancer (lot 31b) : qui disparaît, qui reste, séries déplacées, modèles touchés. */
export function mergeSummary(keep: ExerciseItem, drop: ExerciseItem): string[] {
  const [k, d] = [quoted(keep.type.name), quoted(drop.type.name)];
  const n = drop.sets;
  return [
    `${d} disparaît, ${k} est gardé.`,
    n ? `${n} série${n > 1 ? "s passent" : " passe"} sur ${k}.` : "Aucune série à déplacer.",
    drop.models.length ? `${list(drop.models)} ${drop.models.length > 1 ? "utiliseront" : "utilisera"} ${k}.` : "Aucun modèle ne change.",
  ];
}

/** « Les 57 séries sont réunies sous ce nom. » (lot 57e1) ; sans rien de noté, ce que la réunion change quand même. */
export const joinNote = (sets: number): string => (sets > 1 ? `Les ${sets} séries sont réunies sous ce nom.` : "Les deux deviennent un seul exercice.");

/**
 * Nom tapé dans la fiche d'un exercice (lot 57e1) : `name` à enregistrer, ou `taken`, l'exercice qui le porte déjà et
 * avec lequel le réunir. null : inchangé, ou sans une lettre ni un chiffre.
 */
export function renameExerciseTo(types: MeasureType[], id: string, raw: string): { name: string; taken?: MeasureType } | null {
  const own = types.find((t) => t.id === id);
  const name = raw.replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim();
  const key = exerciseKey(name);
  if (!own || !key || name === own.name) return null;
  const taken = types.find((t) => !t.archived && canMerge(t, own) && exerciseKey(t.name) === key);
  return taken ? { name, taken } : { name };
}
/** Longueur d'un nom d'exercice, partout où il se tape. */
export const NAME_MAX = 60;

/** Exercices fusionnés dans celui-ci et qu'on peut encore en séparer (une ligne « Séparer » chacun). */
export const undoableMerges = (types: MeasureType[], keptId: string): MeasureType[] => types.filter((t) => t.mergedInto === keptId && t.canUndoMerge);

/** Ligne « Exercices » de l'onglet Séances : « 12 », ou « 12 · 2 doublons » s'il y a des doublons possibles. */
export function exercisesLabel(data: Pick<Data, "programs" | "measureTypes" | "measures">): string {
  const list = exerciseList(data);
  const n = duplicateSuggestions(list).length;
  return n ? `${list.length} · ${n} doublon${n > 1 ? "s" : ""}` : String(list.length);
}

// ——— Lot P3b : type d'un exercice et tuiles « Ajouter un exercice » ———

/** Nom affiché d'un type (lot 57a) : « Legs », gardé « Jambes » dans la base et les tableaux. */
export const typeLabel = (t: ExerciseType): string => (t === "Jambes" ? "Legs" : t);

/** Type reconnu dans un texte (base, colonne Type d'un tableau : « Legs » ou « Jambes »), accents et majuscules ignorés ; null sinon. */
export const asExerciseType = (raw: string | null | undefined): ExerciseType | null =>
  EXERCISE_TYPES.find((t) => [t, typeLabel(t)].some((n) => exerciseKey(n) === exerciseKey(raw ?? ""))) ?? null;

/** Mots d'un nom, sans accents ni pluriel, séparés par des espaces : « Pull-ups », « pull up » → « pull up ». */
export const singular = (name: string) =>
  plain(name)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => (w.length > 2 ? w.replace(/s+$/, "") : w))
    .join(" ");

/** Mots-clés de chaque type, essayés dans cet ordre (« Leg curl » : Jambes avant Pull ; « Pallof press » : Gainage avant Push). */
export const GUESSES: [ExerciseType, string[]][] = [
  ["Gainage", ["gainage", "planche", "plank", "crunch", "abdo", "abdominaux", "hollow", "russian twist", "sit up", "releve de jambe", "leg raise", "knee raise", "dead bug", "bird dog", "ab wheel", "roue abdominale", "pallof", "core", "l sit", "lombaire", "superman"]],
  ["Cardio", ["cardio", "course", "footing", "run", "running", "velo", "bike", "rameur", "rowing machine", "corde a sauter", "jump rope", "hiit", "tabata", "fractionne", "elliptique", "natation", "marche", "sprint", "burpee", "jumping jack", "mountain climber", "tapis", "endurance", "vma", "ski erg"]],
  ["Jambes", ["jambe", "squat", "fente", "lunge", "presse", "leg", "cuisse", "mollet", "calf", "calve", "hip thrust", "pont fessier", "glute", "fessier", "souleve de terre", "deadlift", "rdl", "ischio", "quadriceps", "step up", "adducteur", "abducteur", "good morning", "nordic", "chaise"]],
  ["Pull", ["pull", "tirage", "traction", "chin up", "pulldown", "row", "rowing", "curl", "biceps", "face pull", "shrug", "oiseau", "rear delt", "reverse fly", "dos", "dorsaux", "hammer", "marteau", "trapeze"]],
  ["Push", ["push", "pompe", "developpe", "bench", "press", "dips", "triceps", "ecarte", "fly", "pec", "pectoraux", "poitrine", "chest", "elevation laterale", "elevation frontale", "lateral raise", "front raise", "epaule", "shoulder", "militaire", "overhead", "ohp", "skull crusher", "barre au front", "kickback"]],
];
const GUESS_KEYS = GUESSES.map(([type, list]) => [type, list.map((k) => ` ${singular(k)} `)] as const);

/** Type deviné d'après le nom ; une distance est du Cardio ; null si rien ne correspond. */
export function guessExerciseType(name: string, unit = ""): ExerciseType | null {
  const text = ` ${singular(name)} `;
  return GUESS_KEYS.find(([, keys]) => keys.some((k) => text.includes(k)))?.[0] ?? (unit === "m" ? "Cardio" : null);
}

/** Type d'un exercice : celui choisi, sinon deviné. */
export const exerciseTypeOf = (t: Pick<MeasureType, "name" | "unit" | "exerciseType">): ExerciseType | null => t.exerciseType ?? guessExerciseType(t.name, t.unit);

/** Exercice déjà connu portant ce nom et noté de la même façon (celui qui l'a repris après une fusion). */
export function findExercise(types: MeasureType[], name: string, kind: ExerciseKind): MeasureType | undefined {
  const key = exerciseKey(name);
  const measure = kind === "reps" || kind === "distance" ? "nombre" : "duree";
  const same = types.filter((t) => t.kind === measure && (t.unit === "m") === (kind === "distance") && exerciseKey(t.name) === key);
  let found = same.find((t) => !t.archived) ?? same.find((t) => t.mergedInto);
  for (let n = 0; found?.mergedInto && n < 20; n++) found = types.find((t) => t.id === found!.mergedInto);
  return found && !found.archived ? found : undefined;
}

/**
 * Nom tapé dans un modèle qui est celui d'un exercice fusionné (lot 31b) : phrase qui prévient que ses séries iront
 * sur l'exercice gardé ; null pour tout autre nom.
 */
export function mergedNameWarning(types: MeasureType[], name: string, kind: ExerciseKind): string | null {
  const kept = findExercise(types, name, kind);
  if (!kept || exerciseKey(kept.name) === exerciseKey(name)) return null;
  const undo = undoableMerges(types, kept.id).some((t) => exerciseKey(t.name) === exerciseKey(name));
  return `${quoted(name.trim())} est fusionné avec ${quoted(kept.name)}\u00a0: il s’appellera ${quoted(kept.name)} et ses séries y seront notées.${undo ? ` Pour les séparer\u00a0: sa fiche dans ${quoted("Mes exercices")}.` : ""}`;
}

/** Type d'un exercice en cours de saisie : choisi dans sa fiche, sinon celui de l'exercice du même nom, sinon deviné. */
export function draftExerciseType(types: MeasureType[], d: Pick<ExerciseDraft, "name" | "kind" | "type">): ExerciseType | null {
  if (d.type) return d.type;
  const known = findExercise(types, d.name, d.kind);
  return known ? exerciseTypeOf(known) : guessExerciseType(d.name, d.kind === "distance" ? "m" : "");
}

/** Tuile d'un exercice : son type et ses derniers réglages, prêts à ajouter à une séance. */
export interface ExerciseTile {
  id: string;
  name: string;
  type: ExerciseType | null;
  /** « 4 × 8 à 70 kg » */
  summary: string;
  draft: ExerciseDraft;
}

/**
 * Tuiles de « Ajouter un exercice », par ordre alphabétique. Derniers réglages : ceux de la dernière séance où
 * l'exercice a été noté, avec la charge la plus lourde de ce jour-là ; jamais noté : ceux du dernier modèle créé qui l'utilise.
 */
export function exerciseTiles(data: Pick<Data, "programs" | "measureTypes" | "measures" | "workouts">): ExerciseTile[] {
  const last = new Map<string, Exercise>();
  const byId = new Map(data.programs.map((p) => [p.id, p]));
  for (const w of [...data.workouts].reverse().sort((a, b) => b.date.localeCompare(a.date))) {
    const done = (data.measures[w.date] ?? []).filter((m) => m.slotId === w.slotId);
    for (const e of (done.length && w.programId && byId.get(w.programId)?.exercises) || []) {
      if (!e.measureTypeId || last.has(e.measureTypeId)) continue;
      const sets = done.filter((m) => m.typeId === e.measureTypeId);
      if (sets.length) last.set(e.measureTypeId, { ...e, load: e.kind === "reps" ? Math.max(0, ...sets.map((m) => m.load ?? 0)) || null : null });
    }
  }
  const planned = new Map<string, Exercise>();
  for (const p of data.programs) for (const e of p.exercises) if (e.measureTypeId) planned.set(e.measureTypeId, e);
  return exerciseList(data).flatMap(({ type }) => {
    const e = last.get(type.id) ?? planned.get(type.id);
    if (!e) return [];
    // Une charge reprise d'ailleurs n'est pas réglée à la main ici (lot 57b).
    const exercise = { ...e, name: type.name, loadSet: undefined };
    return [{ id: type.id, name: type.name, type: exerciseTypeOf(type), summary: exerciseSummary(exercise), draft: programToDraft({ id: "", name: "", exercises: [exercise] }).exercises[0] }];
  });
}
