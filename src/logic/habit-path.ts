import { addDays } from "./dates";
import { isPages, readingMinutes } from "./reading";
import { fold } from "./search";
import type { Data, DayKey, Habit, Ramp, Slot } from "./types";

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

// ——— Dans le planning (lot 62e2) : le bloc répété d'une habitude à paliers dit ce qu'il y a à faire ce jour-là ———

const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Fin d'un bloc de `minutes` ; il ne passe pas minuit. */
export function endAfter(start: string, minutes: number): string {
  const t = Math.min(23 * 60 + 59, minutesOf(start) + minutes);
  return [Math.floor(t / 60), t % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

type Block = Pick<Slot, "title" | "start" | "end" | "untimed" | "habitId">;

/**
 * Titre et fin d'un bloc répété, au palier du jour : « Lire 10 pages », 20 min. Un titre réécrit à la main reste, et une
 * durée réglée à la main aussi (seule celle d'un palier de lecture change).
 */
export function atStage<T extends Block>(data: Pick<Data, "checks" | "habits">, block: T, day: DayKey): T {
  const h = block.habitId ? data.habits.find((x) => x.id === block.habitId) : undefined;
  if (!h?.ramp) return block;
  const [name, title, unit] = [fold(h.name), fold(block.title), fold(h.ramp.unit)];
  const amount = title === name ? "" : title.startsWith(`${name} `) ? title.slice(name.length + 1) : null;
  const written = amount ? /^(\d+) (.+)$/.exec(amount) : null;
  if (amount == null || (amount && (!written || (written[2] !== unit && written[2] !== fold(quantity(1, h.ramp.unit).slice(2)))))) return block;
  const done = daysBefore(data, h, day);
  const steps = rampSteps(h.ramp);
  const known = [...steps, ...(written ? [Number(written[1])] : [])].map(readingMinutes);
  const follows = isPages(h.ramp.unit) && !block.untimed && known.includes(minutesOf(block.end) - minutesOf(block.start));
  return { ...block, title: nameAt(h, done), end: follows ? endAfter(block.start, readingMinutes(steps[stageAt(done)])) : block.end };
}

/** Blocs répétés déjà créés, d'aujourd'hui et à venir, pas faits, à remettre au palier du jour. */
export function stageChanges(data: Pick<Data, "checks" | "habits" | "slots">, today: DayKey): { id: string; title: string; end: string }[] {
  if (!data.habits.some((h) => h.ramp && !h.archived)) return [];
  return Object.keys(data.slots)
    .filter((day) => day >= today)
    .flatMap((day) =>
      data.slots[day].flatMap((s) => {
        const next = s.ruleId && !s.done ? atStage(data, s, day) : s;
        return next.title === s.title && next.end === s.end ? [] : [{ id: s.id, title: next.title, end: next.end }];
      }),
    );
}

/** Début de l'identifiant de l'activité créée par le plan d'un objectif : elle s'arrête avec son habitude. */
export const habitRulePrefix = (habitId: string) => `habitude:${habitId}:`;
