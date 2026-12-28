import { addDays } from "./dates";
import type { Data, DayKey, Habit, Ramp } from "./types";

// ——— Une habitude sur son chemin (lot 56b) : paliers, nom complet, jours d'arrêt. Lu par la routine et le journal du soir. ———

/** Moyenne pour qu'une habitude devienne automatique (P. Lally, UCL), la même pour toutes. */
export const ANCHOR_DAYS = 66;
/** Un palier de plus tous les 22 jours faits : trois paliers sur le chemin. */
export const STAGE_DAYS = ANCHOR_DAYS / 3;

/** Départ, milieu (moyenne géométrique arrondie), allure de croisière : 5, 10, 20. */
export const rampSteps = (r: Pick<Ramp, "from" | "to">): number[] => [r.from, Math.round(Math.sqrt(r.from * r.to)), r.to];

/** « 5 pages », « 1 page ». */
export const quantity = (n: number, unit: string) => `${n} ${n === 1 ? unit.replace(/^(?!fois)(\S{2,})s(?=\s|$)/i, "$1") : unit}`;

export const rampLabels = (r: Ramp): string[] => rampSteps(r).map((n) => quantity(n, r.unit));

/** Palier en cours, de 0 à 2, après `done` jours faits. */
export const stageAt = (done: number) => Math.min(2, Math.floor(done / STAGE_DAYS));

/** Jours faits sur le chemin jusqu'à `until` compris ; ceux d'avant son début restent au calendrier sans compter ici. */
export const pathDays = (data: Pick<Data, "checks">, h: Habit, until: DayKey) =>
  Object.entries(data.checks).filter(([k, ids]) => k <= until && (!h.pathFrom || k >= h.pathFrom) && ids.includes(h.id)).length;

/** « Lire 10 pages » : le nom et le palier après `done` jours faits. */
export const nameAt = (h: Habit, done: number) => (h.ramp ? `${h.name} ${rampLabels(h.ramp)[stageAt(done)]}` : h.name);

/** « Lire 10 pages, après le dîner ». */
export const labelAt = (h: Habit, done: number) => `${nameAt(h, done)}${h.after ? `, après ${h.after}` : ""}`;

/**
 * Jours faits qui décident du palier à tenir le jour `day` : ceux d'avant. Cocher le 22e jour ne change pas ce qui était
 * demandé ce jour-là ; le palier suivant commence le lendemain.
 */
export const daysBefore = (data: Pick<Data, "checks">, h: Habit, day: DayKey) => (h.ramp ? pathDays(data, h, addDays(day, -1)) : 0);

/** Jour où l'habitude était arrêtée. */
export const isStoppedOn = (h: Habit, k: DayKey) => !!h.pauses?.some((p) => k >= p.from && (!p.to || k <= p.to));
