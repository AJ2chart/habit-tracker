import { singular } from "./exercises";
import type { ExerciseKind, ExerciseType } from "./types";

// ——— Lot 58a : pose du bonhomme pendant une série ———

export type Pose = "couche" | "press" | "halt" | "curl" | "pull" | "ring" | "squat" | "row" | "pompe" | "gainage" | "course" | "pulley" | "rameur" | "lombaire" | "sit";

/** Mots d'un nom, essayés dans cet ordre : « Leg press » avant « press », « Curl incliné » avant « incliné », « Tirage poitrine » avant « poitrine »,
 * « Tirage horizontal » avant « tirage ». Lot 65b3 : `pulley` = poulie haute, `rameur` = poulie basse, assis (l'appareil de cardio est « course »). */
const WORDS: [Pose, string[]][] = [
  ["gainage", ["gainage", "planche", "plank", "crunch", "abdo", "abdominaux", "hollow", "russian twist", "sit up", "releve de jambe", "leg raise", "knee raise", "dead bug", "bird dog", "ab wheel", "roue abdominale", "pallof", "core", "l sit", "superman"]],
  ["lombaire", ["lombaire", "back extension", "hyperextension", "extension du dos"]],
  ["pompe", ["pompe", "push up", "pushup", "burpee", "mountain climber"]],
  ["halt", ["elevation", "lateral raise", "front raise", "oiseau", "rear delt", "reverse fly", "face pull", "shrug", "trapeze", "farmer", "fermier"]],
  ["course", ["cardio", "course", "footing", "run", "running", "velo", "bike", "rameur", "rowing machine", "corde a sauter", "jump rope", "hiit", "tabata", "fractionne", "elliptique", "natation", "marche", "sprint", "jumping jack", "tapis", "endurance", "vma", "ski erg"]],
  ["rameur", ["tirage horizontal", "tirage assis", "tirage poulie basse", "rowing assis", "rowing poulie", "rowing a la poulie", "rowing cable", "seated row", "cable row", "seated cable row"]],
  ["row", ["souleve de terre", "deadlift", "rdl", "good morning", "row", "rowing", "tirage menton"]],
  ["squat", ["jambe", "squat", "fente", "lunge", "presse", "leg", "cuisse", "mollet", "calf", "calve", "hip thrust", "pont fessier", "glute", "fessier", "ischio", "quadriceps", "step up", "adducteur", "abducteur", "nordic", "chaise"]],
  ["couche", ["skull crusher", "barre au front", "pullover", "pull over"]],
  ["ring", ["dip", "ring", "anneau"]],
  ["curl", ["curl", "biceps", "triceps", "hammer", "marteau", "kickback"]],
  ["pulley", ["pulldown", "pull down", "tirage"]],
  ["pull", ["pull", "traction", "chin up"]],
  ["couche", ["couche", "bench", "incline", "decline", "chest", "pec", "pectoraux", "poitrine", "ecarte", "fly", "floor press"]],
  ["press", ["developpe", "press", "militaire", "overhead", "ohp", "epaule", "shoulder"]],
];
const KEYS = WORDS.map(([pose, list]) => [pose, list.map((k) => ` ${singular(k)} `)] as const);

const BY_TYPE: Record<ExerciseType, Pose> = { Push: "press", Pull: "pull", Jambes: "squat", Gainage: "gainage", Cardio: "course" };

/** Pose d'un exercice d'après son nom (accents, majuscules et pluriels ignorés), sinon son type, sinon sa façon de se compter. */
export function poseOf(name: string, type: ExerciseType | null, kind: ExerciseKind = "reps"): Pose {
  const text = ` ${singular(name)} `;
  const found = KEYS.find(([, keys]) => keys.some((k) => text.includes(k)))?.[0];
  return found ?? (type ? BY_TYPE[type] : kind === "duree" ? "gainage" : kind === "reps" ? "press" : "course");
}
