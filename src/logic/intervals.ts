import { formatSeconds } from "./timer";
import type { IntervalPlan, IntervalStep } from "./types";

// ——— Étape minutée générique : séquence d'intervalles (fractionné, stretching, méditation) ———

/** Intervalle à plat, dans l'ordre d'exécution. `round` : « 3/10 » dans un groupe répété. */
export interface FlatInterval {
  name: string;
  sec: number;
  /** Début, en secondes depuis le début de la séquence */
  startSec: number;
  round?: string;
}

export const MAX_INTERVAL_SEC = 3 * 3600;
export const MAX_REPEAT = 99;
export const MAX_STEPS = 30;
/** Au-delà, la séquence est refusée : autant de notifications programmées que de changements. */
export const MAX_FLAT = 200;

/** Liste à plat : échauffement, chaque répétition de chaque groupe, retour au calme. */
export function flattenPlan(p: IntervalPlan): FlatInterval[] {
  const out: FlatInterval[] = [];
  let t = 0;
  const push = (name: string, sec: number, round?: string) => {
    if (sec <= 0) return;
    out.push({ name, sec, startSec: t, ...(round ? { round } : {}) });
    t += sec;
  };
  push("Échauffement", p.warmupSec);
  for (const g of p.groups)
    for (let r = 1; r <= g.repeat; r++) for (const s of g.steps) push(s.name, s.sec, g.repeat > 1 ? `${r}/${g.repeat}` : undefined);
  push("Retour au calme", p.cooldownSec);
  return out;
}

export const planTotalSec = (p: IntervalPlan) => flattenPlan(p).reduce((n, i) => n + i.sec, 0);

/** Intervalle en cours après `elapsedSec` secondes : son rang et le temps qui lui reste ; null une fois fini. */
export function intervalAt(flat: FlatInterval[], elapsedSec: number): { index: number; leftSec: number } | null {
  for (const [index, i] of flat.entries()) {
    const end = i.startSec + i.sec;
    if (elapsedSec < end) return { index, leftSec: end - elapsedSec };
  }
  return null;
}

/** Un signal de séquence : heure exacte (ms), texte de la notification. */
export interface IntervalChangeAt {
  at: number;
  title: string;
  body: string;
}

/**
 * Lot 22 — Heures exactes des signaux d'une séquence qui finit à `endAt` (ms) : un par début d'intervalle,
 * puis « Terminé » à la fin. Chaque heure tombe pile sur le changement affiché par l'écran
 * (même calcul que le chrono : fin − temps restant).
 */
export function intervalChanges(flat: FlatInterval[], endAt: number, title: string): IntervalChangeAt[] {
  const total = flat.reduce((n, i) => n + i.sec, 0);
  const changes = flat.map((it, i) => {
    const next = flat[i + 1];
    return {
      at: endAt - (total - it.startSec) * 1000,
      title: `${it.name}${it.round ? ` · ${it.round}` : ""}`,
      body: next ? `${formatSeconds(it.sec)} · ensuite ${next.name}` : formatSeconds(it.sec),
    };
  });
  changes.push({ at: endAt, title: "Terminé", body: title });
  return changes;
}

/**
 * Signaux encore à venir après `now`. `withDueNow` (départ de la séquence) garde aussi ceux tombés
 * depuis `graceMs` au plus : le premier intervalle sonne au départ. Ailleurs (reprise, retour dans
 * l'appli), un signal passé n'est jamais rejoué : il a déjà sonné, par l'écran ou par une notification.
 */
export function upcomingChanges(changes: IntervalChangeAt[], now: number, withDueNow = false, graceMs = 1000): IntervalChangeAt[] {
  return changes.filter((c) => c.at > now || (withDueNow && c.at > now - graceMs));
}

/** « 10 × (Effort 30 s · Récup 30 s) », échauffement et retour au calme en plus. */
export function planSummary(p: IntervalPlan): string {
  const parts: string[] = [];
  if (p.warmupSec) parts.push(`échauffement ${formatSeconds(p.warmupSec)}`);
  for (const g of p.groups) {
    const steps = g.steps.map((s) => `${s.name} ${formatSeconds(s.sec)}`).join(" · ");
    parts.push(g.repeat > 1 ? `${g.repeat} × (${steps})` : steps);
  }
  if (p.cooldownSec) parts.push(`retour au calme ${formatSeconds(p.cooldownSec)}`);
  return parts.join(", ");
}

/** Vérifie une séquence (base, import) ; null si elle est abîmée ou vide. */
export function parsePlan(v: unknown): IntervalPlan | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const sec = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= MAX_INTERVAL_SEC ? x : null);
  const warmupSec = sec(o.warmupSec ?? 0);
  const cooldownSec = sec(o.cooldownSec ?? 0);
  if (warmupSec == null || cooldownSec == null || !Array.isArray(o.groups)) return null;
  const groups = [];
  for (const g of o.groups as unknown[]) {
    const gg = g as { repeat?: unknown; steps?: unknown };
    if (!gg || typeof gg.repeat !== "number" || !Number.isInteger(gg.repeat) || gg.repeat < 1 || gg.repeat > MAX_REPEAT || !Array.isArray(gg.steps)) return null;
    const steps: IntervalStep[] = [];
    for (const s of gg.steps as unknown[]) {
      const ss = s as { name?: unknown; sec?: unknown };
      const n = sec(ss?.sec);
      if (typeof ss?.name !== "string" || !ss.name.trim() || !n) return null;
      steps.push({ name: ss.name.trim(), sec: n });
    }
    if (!steps.length || steps.length > MAX_STEPS) return null;
    groups.push({ repeat: gg.repeat, steps });
  }
  const plan: IntervalPlan = { warmupSec, groups, cooldownSec, sound: o.sound === "gong" ? "gong" : "bip" };
  const flat = flattenPlan(plan);
  return flat.length && flat.length <= MAX_FLAT ? plan : null;
}

/** Séquence lue en base (JSON) ; null si absente ou abîmée. */
export function readPlan(raw: string | null | undefined): IntervalPlan | null {
  if (!raw) return null;
  try {
    return parsePlan(JSON.parse(raw));
  } catch {
    return null;
  }
}

const POSTURES = ["Chat-vache", "Enfant", "Chien tête en bas", "Fente basse gauche", "Fente basse droite", "Pigeon gauche", "Pigeon droite", "Pince assise"];

export type PresetId = "hiit-30-30" | "hiit-45-15" | "stretching" | "meditation";

/** Préréglages fournis. */
export const INTERVAL_PRESETS: { id: PresetId; name: string; plan: IntervalPlan }[] = [
  {
    id: "hiit-30-30",
    name: "Fractionné 30/30 ×10",
    plan: { warmupSec: 0, groups: [{ repeat: 10, steps: [{ name: "Effort", sec: 30 }, { name: "Récup", sec: 30 }] }], cooldownSec: 0, sound: "bip" },
  },
  {
    id: "hiit-45-15",
    name: "Fractionné 45/15 ×12",
    plan: { warmupSec: 0, groups: [{ repeat: 12, steps: [{ name: "Effort", sec: 45 }, { name: "Récup", sec: 15 }] }], cooldownSec: 0, sound: "bip" },
  },
  {
    id: "stretching",
    name: "Stretching 8 postures × 45 s",
    plan: { warmupSec: 0, groups: [{ repeat: 1, steps: POSTURES.map((name) => ({ name, sec: 45 })) }], cooldownSec: 0, sound: "bip" },
  },
  {
    id: "meditation",
    name: "Méditation 10 min",
    plan: { warmupSec: 0, groups: [{ repeat: 1, steps: [{ name: "Méditation", sec: 600 }] }], cooldownSec: 0, sound: "gong" },
  },
];

export const presetById = (id: string | null | undefined) => INTERVAL_PRESETS.find((p) => p.id === id);
