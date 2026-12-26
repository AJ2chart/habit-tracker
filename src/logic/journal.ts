import { addDays, range } from "./dates";
import { isEveningWritten } from "./evening";
import type { Data, DayKey, Mood } from "./types";

// Onglet Journal (lot 50) : le ciel des 30 derniers soirs, et une entrée par jour, soirs pas écrits compris.

export const SKY_EVENINGS = 30;

export interface SkyEvening {
  day: DayKey;
  written: boolean;
  /** null : soir pas écrit, ou écrit sans humeur (une note seule) */
  mood: Mood | null;
}

/** Les 30 derniers soirs, du plus ancien au plus récent. Le soir même n'y entre qu'une fois écrit : avant, rien n'est manqué. */
export function skyEvenings(data: Data, today: DayKey): SkyEvening[] {
  const last = isEveningWritten(data, today) ? today : addDays(today, -1);
  return range(addDays(last, 1 - SKY_EVENINGS), last).map((day) => ({ day, written: isEveningWritten(data, day), mood: data.journal[day]?.mood ?? null }));
}

/** Jours consignés (du plus récent au plus ancien) complétés par les jours vides jusqu'à hier : un soir oublié se voit. */
export function withEmptyDays(keys: DayKey[], today: DayKey): DayKey[] {
  if (!keys.length) return [];
  return range(keys[keys.length - 1], keys[0] === today ? today : addDays(today, -1)).reverse();
}

/** « 2 sur 3 » : habitudes tenues ce jour-là ; null si rien n'a été noté (ni ✓, ni ✕), pour ne pas passer pour un échec. */
export function habitsKept(data: Data, day: DayKey): string | null {
  const active = data.habits.filter((h) => !h.archived).map((h) => h.id);
  const done = active.filter((id) => data.checks[day]?.includes(id)).length;
  return done || active.some((id) => data.fails[day]?.includes(id)) ? `${done} sur ${active.length}` : null;
}
