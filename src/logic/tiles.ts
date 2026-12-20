// Tuiles « Lancer » de l'onglet Séances (chantier Séances, S3) : préréglages, préréglage par défaut, habitude liée.
import { breathKind } from "./breath";
import { INTERVAL_PRESETS, MAX_REPEAT, parsePlan, planTotalSec } from "./intervals";
import { checkIntervalDraft, NEW_INTERVALS, parseCount, planToDraft, type IntervalDraft } from "./workout";
import { formatDuration } from "./sleep";
import type { Habit, IntervalPlan } from "./types";

export type TileId = "stretching" | "meditation" | "fractionne";
export const TILE_IDS: TileId[] = ["stretching", "meditation", "fractionne"];
export const TILE_NAMES: Record<TileId, string> = { stretching: "Stretching", meditation: "Méditation", fractionne: "Fractionné" };
/** Clé des réglages (table settings, comprise dans la sauvegarde). */
export const TILES_KEY = "seance_tiles";

/** Un préréglage : minuteur simple (minutes, écran Méditation) ou séquence (écran Intervalles). */
export interface TilePreset {
  id: string;
  name: string;
  minutes?: number;
  plan?: IntervalPlan;
  /** Ce qu'affiche la tuile (« 30/30 ») ; sinon la durée */
  short?: string;
  /** Lot 21 : séquence jouée en mode Respiration (cercle, sans son ni vibration) au lieu du décompte Intervalles */
  breath?: true;
}

export interface TileSettings {
  presets: TilePreset[];
  defaultId: string;
  /** Habitude cochée quand une pratique de la tuile est enregistrée ; null = aucune */
  habitId: string | null;
}

const plan = (id: string) => INTERVAL_PRESETS.find((p) => p.id === id)!.plan;

/** Séquence de respiration : les étapes répétées `repeat` fois (cycles). */
const breathPlan = (repeat: number, steps: [string, number][]): IntervalPlan => ({
  warmupSec: 0,
  groups: [{ repeat, steps: steps.map(([name, sec]) => ({ name, sec })) }],
  cooldownSec: 0,
  sound: "gong",
});

/** Respiration 4-7-8 : inspire 4 s, retiens 7 s, expire 8 s, 19 fois (6 min). */
const BREATH_478 = breathPlan(19, [["Inspire", 4], ["Retiens", 7], ["Expire", 8]]);

/** Lot 21 : préréglages de respiration ajoutés à la tuile Méditation (aussi chez qui a déjà des réglages). */
export const BREATH_PRESETS: TilePreset[] = [
  { id: "breath-carre", name: "Carré 4-4-4-4", plan: breathPlan(10, [["Inspire", 4], ["Bloque", 4], ["Expire", 4], ["Bloque", 4]]), breath: true },
  { id: "breath-2525", name: "2-5-2-5", plan: breathPlan(10, [["Inspire", 2], ["Bloque", 5], ["Expire", 2], ["Bloque", 5]]), breath: true },
];

/**
 * Version des réglages des tuiles, gardée avec eux. Des réglages plus anciens reçoivent à la lecture ce qui a été
 * ajouté depuis (v2 : préréglages de respiration) ; une fois réenregistrés, un préréglage supprimé ne revient plus.
 */
export const TILES_VERSION = 2;

/** Préréglages d'origine (« Rétablir les préréglages d'origine » y revient). */
export function defaultTiles(): Record<TileId, TileSettings> {
  return {
    stretching: { presets: [{ id: "stretching-8", name: "8 postures × 45 s", plan: plan("stretching") }], defaultId: "stretching-8", habitId: null },
    meditation: {
      presets: [
        { id: "med-10", name: "10 min", minutes: 10 },
        { id: "med-5", name: "5 min", minutes: 5 },
        { id: "med-20", name: "20 min", minutes: 20 },
        { id: "breath-478", name: "Respiration 4-7-8", plan: BREATH_478, breath: true },
        ...BREATH_PRESETS,
      ],
      defaultId: "med-10",
      habitId: null,
    },
    fractionne: {
      presets: [
        { id: "hiit-30-30", name: "30/30 × 10", plan: plan("hiit-30-30"), short: "30/30" },
        { id: "hiit-45-15", name: "45/15 × 12", plan: plan("hiit-45-15"), short: "45/15" },
      ],
      defaultId: "hiit-30-30",
      habitId: null,
    },
  };
}

function readPreset(v: unknown): TilePreset | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== "string" || typeof o.name !== "string" || !o.name.trim()) return null;
  const short = typeof o.short === "string" && o.short.trim() ? { short: o.short } : {};
  if (typeof o.minutes === "number" && Number.isInteger(o.minutes) && o.minutes >= 1 && o.minutes <= 180) return { id: o.id, name: o.name, minutes: o.minutes, ...short };
  const p = parsePlan(o.plan);
  return p ? { id: o.id, name: o.name, plan: p, ...short, ...(o.breath === true ? { breath: true as const } : {}) } : null;
}

/** v1 → v2 : le 4-7-8 passe en mode Respiration, le carré et le 2-5-2-5 s'ajoutent (sauf nom déjà pris ou tuile pleine). */
function upgradeMeditation(t: TileSettings): TileSettings {
  let presets = t.presets.map((p) => (p.id === "breath-478" && p.plan ? { ...p, breath: true as const } : p));
  for (const b of BREATH_PRESETS)
    if (presets.length < PRESETS_MAX && !presets.some((p) => p.id === b.id || fold(p.name) === fold(b.name))) presets = [...presets, b];
  return { ...t, presets };
}

/** Réglages des tuiles ; une valeur abîmée ou absente redonne les préréglages d'origine de la tuile. */
export function parseTiles(settings: Record<string, string>): Record<TileId, TileSettings> {
  const out = defaultTiles();
  let raw: unknown;
  try {
    raw = JSON.parse(settings[TILES_KEY] ?? "{}");
  } catch {
    return out;
  }
  if (!raw || typeof raw !== "object") return out;
  const version = Number((raw as Record<string, unknown>).v) || 1;
  for (const id of TILE_IDS) {
    const t = (raw as Record<string, unknown>)[id] as Record<string, unknown> | undefined;
    if (!t || typeof t !== "object" || !Array.isArray(t.presets)) continue;
    const presets = t.presets.map(readPreset).filter((p): p is TilePreset => !!p);
    if (!presets.length) continue;
    const defaultId = typeof t.defaultId === "string" && presets.some((p) => p.id === t.defaultId) ? t.defaultId : presets[0].id;
    out[id] = { presets, defaultId, habitId: typeof t.habitId === "string" ? t.habitId : null };
    if (id === "meditation" && version < 2) out[id] = upgradeMeditation(out[id]);
  }
  return out;
}

export const serializeTiles = (t: Record<TileId, TileSettings>) => ({ [TILES_KEY]: JSON.stringify({ ...t, v: TILES_VERSION }) });

/** Écran qui joue un préréglage : minuteur simple, mode Respiration (lot 21) ou décompte Intervalles. */
export const presetScreen = (p: TilePreset) => (p.minutes ? "/meditation" : p.breath ? "/respiration" : "/intervalles") as "/meditation" | "/respiration" | "/intervalles";

export const defaultPreset = (t: TileSettings): TilePreset => t.presets.find((p) => p.id === t.defaultId) ?? t.presets[0];

/** Durée d'un préréglage en secondes. */
export const presetSeconds = (p: TilePreset) => (p.minutes ? p.minutes * 60 : p.plan ? planTotalSec(p.plan) : 0);

/** Ce qu'affiche la tuile ou la ligne : « 30/30 », « 10 min », « 6 min ». */
export const presetHint = (p: TilePreset) => p.short ?? formatDuration(Math.max(1, Math.round(presetSeconds(p) / 60)));

/** Retirer un préréglage : jamais le dernier ; le défaut passe au premier restant s'il était retiré. */
export function removePreset(t: TileSettings, id: string): TileSettings {
  const presets = t.presets.filter((p) => p.id !== id);
  if (!presets.length) return t;
  return { ...t, presets, defaultId: presets.some((p) => p.id === t.defaultId) ? t.defaultId : presets[0].id };
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();

/** Habitude à proposer pour une tuile : une habitude active du même nom (accents et majuscules ignorés). */
export function suggestedHabit(habits: Habit[], tile: TileId): Habit | undefined {
  return habits.find((h) => !h.archived && fold(h.name) === fold(TILE_NAMES[tile]));
}

/** Habitude liée encore valable (pas archivée ni supprimée). */
export const linkedHabit = (habits: Habit[], t: TileSettings) => habits.find((h) => h.id === t.habitId && !h.archived);

// --- S3b : créer et modifier un préréglage ---

export const PRESET_NAME_MAX = 40;
export const PRESETS_MAX = 12;
export const PRESET_MINUTES_MAX = 180;

/**
 * Respiration en cours de saisie (lot 21) : nombre de cycles et secondes de chaque phase ; une rétention
 * (« Bloque ») à 0 est sautée.
 */
export interface BreathDraft {
  cycles: string;
  inhale: string;
  holdIn: string;
  exhale: string;
  holdOut: string;
}
export const NEW_BREATH: BreathDraft = { cycles: "10", inhale: "4", holdIn: "4", exhale: "4", holdOut: "4" };
export const BREATH_PHASE_MAX = 60;

/** Brouillon d'après une séquence de respiration : Inspire, rétention, Expire, rétention du premier groupe. */
export function planToBreath(p: IntervalPlan): BreathDraft {
  const g = p.groups[0];
  if (!g) return NEW_BREATH;
  const d = { cycles: String(g.repeat), inhale: "0", holdIn: "0", exhale: "0", holdOut: "0" };
  let last: "in" | "out" | null = null;
  for (const st of g.steps) {
    const k = breathKind(st.name);
    if (k === "in") d.inhale = String(st.sec);
    else if (k === "out") d.exhale = String(st.sec);
    else if (last === "in") d.holdIn = String(st.sec);
    else d.holdOut = String(st.sec);
    if (k !== "hold") last = k;
  }
  return d;
}

/** Séquence dont le premier groupe a une inspiration et une expiration. */
const hasBreathSteps = (p: IntervalPlan) => {
  const kinds = (p.groups[0]?.steps ?? []).map((st) => breathKind(st.name));
  return kinds.includes("in") && kinds.includes("out");
};

/** Vérifie une respiration saisie : séquence Inspire, Bloque, Expire, Bloque (rétentions à 0 sautées). */
export function checkBreathDraft(d: BreathDraft): { ok: true; value: IntervalPlan } | { ok: false; error: string } {
  const cycles = parseCount(d.cycles, 1, MAX_REPEAT);
  if (cycles == null) return { ok: false, error: `Nombre de cycles entre 1 et ${MAX_REPEAT}.` };
  const phases: [string, string, number][] = [
    ["Inspire", d.inhale, 1],
    ["Bloque", d.holdIn, 0],
    ["Expire", d.exhale, 1],
    ["Bloque", d.holdOut, 0],
  ];
  const steps: { name: string; sec: number }[] = [];
  for (const [name, v, min] of phases) {
    const sec = parseCount(v.trim() === "" && min === 0 ? "0" : v, min, BREATH_PHASE_MAX);
    if (sec == null) return { ok: false, error: `${name} : entre ${min} et ${BREATH_PHASE_MAX} secondes.` };
    if (sec > 0) steps.push({ name, sec });
  }
  return { ok: true, value: { warmupSec: 0, groups: [{ repeat: cycles, steps }], cooldownSec: 0, sound: "gong" } };
}

/** Préréglage en cours de saisie : minuteur simple et respiration (Méditation seulement) ou séquence d'intervalles. */
export interface PresetDraft {
  name: string;
  mode: "minutes" | "sequence" | "breath";
  minutes: string;
  intervals: IntervalDraft;
  breath: BreathDraft;
}

/** La tuile Méditation peut avoir un minuteur simple ; les autres tuiles ont toujours une séquence. */
export const tileAllowsMinutes = (tile: TileId) => tile === "meditation";

/** Brouillon d'un nouveau préréglage (sans préréglage) ou d'un préréglage à modifier. */
export function presetDraft(tile: TileId, p?: TilePreset): PresetDraft {
  if (p)
    return {
      name: p.name,
      mode: p.minutes ? "minutes" : p.breath && tileAllowsMinutes(tile) ? "breath" : "sequence",
      minutes: p.minutes ? String(p.minutes) : "10",
      intervals: p.plan ? planToDraft(p.plan) : { ...NEW_INTERVALS, sound: tile === "meditation" ? "gong" : "bip" },
      // Une séquence qui a déjà Inspire et Expire garde ses durées si on la passe en Respiration.
      breath: p.plan && (p.breath || hasBreathSteps(p.plan)) ? planToBreath(p.plan) : NEW_BREATH,
    };
  const minutes = tileAllowsMinutes(tile);
  return { name: "", mode: minutes ? "minutes" : "sequence", minutes: "10", intervals: { ...NEW_INTERVALS, sound: minutes ? "gong" : "bip" }, breath: NEW_BREATH };
}

/**
 * Vérifie un préréglage saisi et l'ajoute à la tuile (id absent) ou remplace celui qui porte cet id.
 * Le libellé court d'origine (« 30/30 ») n'est gardé que si la séquence n'a pas changé.
 */
export function savePresetDraft(
  t: TileSettings,
  tile: TileId,
  d: PresetDraft,
  id: string | null,
  newId: () => string,
): { ok: true; value: TileSettings } | { ok: false; error: string } {
  const old = id ? t.presets.find((p) => p.id === id) : undefined;
  if (id && !old) return { ok: false, error: "Ce préréglage n’existe plus." };
  const name = d.name.trim();
  if (!name) return { ok: false, error: "Donne un nom au préréglage." };
  if (name.length > PRESET_NAME_MAX) return { ok: false, error: `Nom trop long (${PRESET_NAME_MAX} caractères au plus).` };
  if (t.presets.some((p) => p.id !== id && fold(p.name) === fold(name))) return { ok: false, error: `Un préréglage s’appelle déjà « ${name} ».` };
  if (!id && t.presets.length >= PRESETS_MAX) return { ok: false, error: `${PRESETS_MAX} préréglages au plus par tuile : supprimes-en un d’abord.` };
  let preset: TilePreset;
  if (d.mode === "minutes" && tileAllowsMinutes(tile)) {
    const minutes = parseCount(d.minutes, 1, PRESET_MINUTES_MAX);
    if (minutes == null) return { ok: false, error: `Durée en minutes, entre 1 et ${PRESET_MINUTES_MAX}.` };
    preset = { id: id ?? newId(), name, minutes };
  } else if (d.mode === "breath" && tileAllowsMinutes(tile)) {
    const r = checkBreathDraft(d.breath);
    if (!r.ok) return r;
    preset = { id: id ?? newId(), name, plan: r.value, breath: true };
  } else {
    const r = checkIntervalDraft(d.intervals, "Séquence");
    if (!r.ok) return r;
    const short = old?.short && old.plan && JSON.stringify(old.plan) === JSON.stringify(r.value) ? { short: old.short } : {};
    preset = { id: id ?? newId(), name, plan: r.value, ...short };
  }
  const presets = id ? t.presets.map((p) => (p.id === id ? preset : p)) : [...t.presets, preset];
  return { ok: true, value: { ...t, presets } };
}

// --- Lot 18 : bloc avec pratique (une tâche qui lance une pratique d'une tuile) ---

/** Pratique d'un bloc, gardée en base sous la forme « tuile:préréglage » (ex. « meditation:med-10 »). */
export const practiceKey = (tile: TileId, presetId: string) => `${tile}:${presetId}`;

/** Lit la pratique d'un bloc ; null si absente ou tuile inconnue. */
export function parsePractice(v: string | null | undefined): { tile: TileId; presetId: string } | null {
  if (!v) return null;
  const i = v.indexOf(":");
  const tile = TILE_IDS.find((t) => t === (i < 0 ? v : v.slice(0, i)));
  return tile ? { tile, presetId: i < 0 ? "" : v.slice(i + 1) } : null;
}

/**
 * Tuile et préréglage qu'un bloc lance. Un préréglage supprimé depuis : le bloc garde la tuile et prend son
 * préréglage par défaut. null si le bloc n'a pas de pratique.
 */
export function practicePreset(tiles: Record<TileId, TileSettings>, v: string | null | undefined): { tile: TileId; preset: TilePreset } | null {
  const p = parsePractice(v);
  if (!p) return null;
  const t = tiles[p.tile];
  return { tile: p.tile, preset: t.presets.find((x) => x.id === p.presetId) ?? defaultPreset(t) };
}

/** Ce qu'affiche la fiche : « Méditation · 10 min » ; « Aucune » sans pratique. */
export function practiceLabel(tiles: Record<TileId, TileSettings>, v: string | null | undefined): string {
  const p = practicePreset(tiles, v);
  return p ? `${TILE_NAMES[p.tile]} · ${p.preset.name}` : "Aucune";
}
