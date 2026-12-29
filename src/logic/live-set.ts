import { formatClock, formatSeconds } from "./timer";
import type { Exercise, Measure } from "./types";
import { decimalInput, formatDistance, formatLoad, LOAD_STEP, MAX_DISTANCE_KM, MAX_LOAD_KG, parseCount, parseDecimal } from "./workout";

// ——— Lot 58a : la série affichée pendant la séance, réglée avec − / + ou au clavier ———

/** Réalisé d'une série : valeur (répétitions, secondes ou mètres), charge (kg), temps d'une distance (secondes). */
export interface DoneSet {
  value: number;
  load: number;
  seconds: number | null;
}

type Counted = Pick<Exercise, "kind" | "target">;

/** À partir de 5 min prévues, une durée se règle en minutes : « 20 min » plutôt que « 1200 s ». */
const LONG_SEC = 300;
const inMinutes = (e: Counted) => e.kind !== "distance" && e.kind !== "reps" && e.target >= LONG_SEC;

export interface SetField {
  key: keyof DoneSet;
  label: string;
  unit: string;
  /** Noms lus des boutons − et + */
  less: string;
  more: string;
  /** Clavier avec une virgule */
  decimal: boolean;
}

/**
 * « kg », ou « kg de lest » (lot 65b3) : la dernière fois décide. Faite sans charge, un poids ajouté est du lest, réglé avant
 * la séance ou pendant ; jamais faite, une charge prévue (`load`) est celle de l'exercice.
 */
export const isWeighted = (last: Pick<Measure, "load">[], load: number | null | undefined): boolean => (last.length ? last.some((m) => !!m.load) : !!load);

/** Les nombres à régler, dans l'ordre de l'écran. `weighted` : voir `isWeighted`. */
export function setFields(e: Counted, weighted: boolean): SetField[] {
  if (e.kind === "reps")
    return [
      { key: "load", label: "Kilos", unit: weighted ? "kg" : "kg de lest", less: `${decimalInput(LOAD_STEP)} kg de moins`, more: `${decimalInput(LOAD_STEP)} kg de plus`, decimal: true },
      { key: "value", label: "Répétitions", unit: "reps", less: "Une répétition de moins", more: "Une répétition de plus", decimal: false },
    ];
  if (e.kind === "distance")
    return [
      { key: "value", label: "Distance en km", unit: "km", less: "100 mètres de moins", more: "100 mètres de plus", decimal: true },
      { key: "seconds", label: "Temps en minutes", unit: "min", less: "15 secondes de moins", more: "15 secondes de plus", decimal: true },
    ];
  return inMinutes(e)
    ? [{ key: "value", label: "Minutes", unit: "min", less: "Une minute de moins", more: "Une minute de plus", decimal: true }]
    : [{ key: "value", label: "Secondes", unit: "s", less: "5 secondes de moins", more: "5 secondes de plus", decimal: false }];
}

/** Sans charge (lot 65a) : écrit à la place du nombre ; « + » ajoute du lest, toucher le texte ouvre le clavier. */
export const BODYWEIGHT = "Poids du corps";

/** Texte d'un nombre dans son champ : « 62,5 », « 27:18 » ; vide pour un temps pas noté. */
export function setFieldText(e: Counted, key: keyof DoneSet, v: DoneSet): string {
  if (key === "load") return decimalInput(v.load);
  if (key === "seconds") return v.seconds ? formatClock(v.seconds) : "";
  if (e.kind === "distance") return decimalInput(v.value / 1000);
  return inMinutes(e) ? String(Math.round((v.value / 60) * 100) / 100).replace(".", ",") : String(v.value);
}

/** Temps d'une distance tapé avec le clavier des nombres, qui n'a pas de « : » : « 27,18 » vaut « 27:18 », et « 27 », 27 min. */
function parseTime(text: string): number | null {
  const m = /^(\d{1,3})(?:[:.,;\s-]([0-5]?\d))?$/.exec(text.trim());
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : null;
}

/** Nombre tapé dans un champ ; null si illisible (la valeur d'avant est gardée). Un temps vidé n'est plus noté. */
export function typeSetField(e: Counted, key: keyof DoneSet, v: DoneSet, text: string): DoneSet | null {
  if (key === "seconds") {
    if (!text.trim()) return { ...v, seconds: null };
    const seconds = parseTime(text);
    return seconds == null ? null : { ...v, seconds: seconds || null };
  }
  if (key === "load") {
    const load = parseDecimal(text, 0, MAX_LOAD_KG);
    return load == null ? null : { ...v, load };
  }
  const n = e.kind === "distance" ? parseDecimal(text, 0, MAX_DISTANCE_KM) : inMinutes(e) ? parseDecimal(text, 0, 999) : parseCount(text, 0, 9999);
  return n == null ? null : { ...v, value: Math.round(n * (e.kind === "distance" ? 1000 : inMinutes(e) ? 60 : 1)) };
}

/** − ou + sur un nombre. Un temps pas encore noté part de `time` (la dernière fois), sinon de 6 min au km. */
export function stepSetField(e: Counted, key: keyof DoneSet, v: DoneSet, dir: 1 | -1, time?: number | null): DoneSet {
  if (key === "load") return { ...v, load: Math.min(MAX_LOAD_KG, Math.max(0, v.load + dir * LOAD_STEP)) };
  if (key === "seconds") return { ...v, seconds: v.seconds ? Math.max(0, v.seconds + dir * 15) || null : (time ?? Math.round(v.value * 0.36)) || null };
  const step = e.kind === "distance" ? 100 : e.kind === "reps" ? 1 : inMinutes(e) ? 60 : 5;
  return { ...v, value: Math.max(0, v.value + dir * step) };
}

/** Une série en quelques mots : « 8 à 50 kg », « 8 reps », « 45 s », « 5 km en 27:18 ». */
export function setLabel(e: Pick<Exercise, "kind">, m: Pick<Measure, "value" | "load"> & { seconds?: number | null }): string {
  if (e.kind === "reps") return m.load ? `${m.value} à ${formatLoad(m.load)}` : `${m.value} rep${m.value > 1 ? "s" : ""}`;
  if (e.kind === "distance") return formatDistance(m.value) + (m.seconds ? ` en ${formatClock(m.seconds)}` : "");
  return formatSeconds(m.value);
}

/** Retex (lot 58c) : une phrase par exercice, courte pour se lire d'un coup d'œil entre deux séries. */
export const RETEX_MAX = 90;
export const cleanRetex = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, RETEX_MAX).trim();

/** La prochaine série en grand, pendant le repos ; `times` : les répétitions, après le × (« 30 kg × 10 »). */
export function nextSetText(e: Counted, load: number): { main: string; times: string } {
  if (e.kind === "reps" && load) return { main: formatLoad(load), times: String(e.target) };
  return { main: setLabel(e, { value: e.target, load: null }), times: "" };
}

/** « Série 2, développé couché » : le nom au milieu d'une phrase. Un sigle (« TRX ») garde ses majuscules. */
export const inSentence = (name: string) => (/^\p{Lu}(\p{Lu}|\d)/u.test(name) ? name : name.charAt(0).toLowerCase() + name.slice(1));
