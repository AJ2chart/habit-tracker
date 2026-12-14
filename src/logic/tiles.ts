// Tuiles « Lancer » de l'onglet Séances (chantier Séances, S3) : préréglages, préréglage par défaut, habitude liée.
import { INTERVAL_PRESETS, parsePlan, planTotalSec } from "./intervals";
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
