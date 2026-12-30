import { plural } from "./dates";
import { quantity, rampSteps, stageAt } from "./habit-path";
import type { Habit } from "./types";

// ——— Lire pour finir des livres (lot 62e2) : des pages par jour à un nombre de livres ———

export const PAGES_PER_BOOK = 300;
/** Tenir 9 jours sur 10 suffit : le calcul ne demande pas un sans-faute. */
const HELD = 9;

export const isPages = (unit: string) => /^pages?$/i.test(unit.trim());
/** Environ 2 min par page, à 5 min près. */
export const readingMinutes = (pages: number) => Math.max(5, Math.round(pages * 0.4) * 5);

/** Rang du palier au jour `i` (0 : le premier), en tenant 9 jours sur 10, `done` jours étant déjà faits. */
const stageOn = (levels: number[], done: number, i: number) => Math.min(levels.length - 1, stageAt(done + Math.floor((i * HELD) / 10)));

/** Livres finis au soir de chaque jour, sur `days` jours. */
export function booksByDay(levels: number[], done: number, days: number): number[] {
  let pages = 0; // en dixièmes, pour rester en nombres entiers
  return Array.from({ length: Math.max(0, days) }, (_, i) => (pages += levels[stageOn(levels, done, i)] * HELD) / (PAGES_PER_BOOK * 10));
}

/** Premier jour de chaque palier atteint sur `days` jours : 0, 25, 49. */
export function stageDays(levels: number[], done: number, days: number): { pages: number; at: number }[] {
  const out: { pages: number; at: number }[] = [];
  for (let i = 0, last = -1; i < days; i++) {
    const s = stageOn(levels, done, i);
    if (s !== last) out.push({ pages: levels[s], at: i });
    last = s;
  }
  return out;
}

/** « Lire 20 pages » → 20 : le nombre de pages écrit dans un nom ; null sinon. */
const pagesIn = (name: string) => {
  const m = /\s(\d{1,4})\s*pages?$/i.exec(name.trim());
  return m ? Number(m[1]) : null;
};

/** Pages par jour d'une habitude de lecture, palier par palier ; null si elle ne se compte pas en pages. */
export function readingLevels(h: Pick<Habit, "name" | "ramp">): number[] | null {
  if (h.ramp) return isPages(h.ramp.unit) ? rampSteps(h.ramp) : null;
  const n = pagesIn(h.name);
  return n ? [n] : null;
}

export const pagesText = (n: number) => quantity(n, "pages");
export const booksText = (n: number) => plural(n, "livre");
