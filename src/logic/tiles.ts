// Tuiles « Lancer » de l'onglet Séances (chantier Séances, S3) : préréglages, préréglage par défaut, habitude liée.
import { INTERVAL_PRESETS, parsePlan, planTotalSec } from "./intervals";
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
}

export interface TileSettings {
  presets: TilePreset[];
  defaultId: string;
  /** Habitude cochée quand une pratique de la tuile est enregistrée ; null = aucune */
  habitId: string | null;
}

const plan = (id: string) => INTERVAL_PRESETS.find((p) => p.id === id)!.plan;

/** Respiration 4-7-8 : inspire 4 s, retiens 7 s, expire 8 s, 19 fois (6 min). */
const BREATH_478: IntervalPlan = {
  warmupSec: 0,
  groups: [{ repeat: 19, steps: [{ name: "Inspire", sec: 4 }, { name: "Retiens", sec: 7 }, { name: "Expire", sec: 8 }] }],
  cooldownSec: 0,
  sound: "gong",
};

/** Préréglages d'origine (« Rétablir les préréglages d'origine » y revient). */
export function defaultTiles(): Record<TileId, TileSettings> {
  return {
    stretching: { presets: [{ id: "stretching-8", name: "8 postures × 45 s", plan: plan("stretching") }], defaultId: "stretching-8", habitId: null },
    meditation: {
      presets: [
        { id: "med-10", name: "10 min", minutes: 10 },
        { id: "med-5", name: "5 min", minutes: 5 },
        { id: "med-20", name: "20 min", minutes: 20 },
        { id: "breath-478", name: "Respiration 4-7-8", plan: BREATH_478 },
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
  return p ? { id: o.id, name: o.name, plan: p, ...short } : null;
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
  for (const id of TILE_IDS) {
    const t = (raw as Record<string, unknown>)[id] as Record<string, unknown> | undefined;
    if (!t || typeof t !== "object" || !Array.isArray(t.presets)) continue;
    const presets = t.presets.map(readPreset).filter((p): p is TilePreset => !!p);
    if (!presets.length) continue;
    const defaultId = typeof t.defaultId === "string" && presets.some((p) => p.id === t.defaultId) ? t.defaultId : presets[0].id;
    out[id] = { presets, defaultId, habitId: typeof t.habitId === "string" ? t.habitId : null };
  }
  return out;
}

export const serializeTiles = (t: Record<TileId, TileSettings>) => ({ [TILES_KEY]: JSON.stringify(t) });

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

/** Préréglage en cours de saisie : minuteur simple (Méditation seulement) ou séquence d'intervalles. */
export interface PresetDraft {
  name: string;
  mode: "minutes" | "sequence";
  minutes: string;
  intervals: IntervalDraft;
}

/** La tuile Méditation peut avoir un minuteur simple ; les autres tuiles ont toujours une séquence. */
export const tileAllowsMinutes = (tile: TileId) => tile === "meditation";

/** Brouillon d'un nouveau préréglage (sans préréglage) ou d'un préréglage à modifier. */
export function presetDraft(tile: TileId, p?: TilePreset): PresetDraft {
  if (p)
    return {
      name: p.name,
      mode: p.minutes ? "minutes" : "sequence",
      minutes: p.minutes ? String(p.minutes) : "10",
      intervals: p.plan ? planToDraft(p.plan) : { ...NEW_INTERVALS, sound: tile === "meditation" ? "gong" : "bip" },
    };
  const minutes = tileAllowsMinutes(tile);
  return { name: "", mode: minutes ? "minutes" : "sequence", minutes: "10", intervals: { ...NEW_INTERVALS, sound: minutes ? "gong" : "bip" } };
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
