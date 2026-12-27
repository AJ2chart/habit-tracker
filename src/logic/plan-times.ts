import { DEFAULT_SESSION_MIN, toHM, toMin } from "./program-import";
import type { Data, DayKey, Slot } from "./types";

// ——— Séances à venir d'un programme et leurs heures ———

/** Durée d'une séance en minutes (fin − début), ou la durée par défaut d'une séance sans heure. */
const lengthMin = (s: Slot) => (s.start && s.end && toMin(s.end) > toMin(s.start) ? toMin(s.end) - toMin(s.start) : DEFAULT_SESSION_MIN);

/**
 * Séances à venir d'un programme qu'on peut encore changer : à partir d'aujourd'hui, ni cochées, ni commencées
 * (aucune série notée, aucune mesure). Même règle que « Retirer ce programme ».
 */
export function planUpcoming(data: Pick<Data, "slots" | "workouts" | "measures">, planId: string, today: DayKey): Slot[] {
  const started = new Set(data.workouts.map((w) => w.slotId));
  for (const list of Object.values(data.measures)) for (const m of list) if (m.slotId) started.add(m.slotId);
  const out: Slot[] = [];
  for (const [date, list] of Object.entries(data.slots)) {
    if (date < today) continue;
    for (const s of list) if (s.planId === planId && !s.done && !started.has(s.id)) out.push(s);
  }
  return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

export interface SlotTime {
  id: string;
  start: string;
  end: string;
  untimed: boolean;
}

/** La séance à cette heure (vide = sans heure), sa durée gardée, sans dépasser minuit. */
export function timeAt(s: Slot, start: string): SlotTime {
  return start ? { id: s.id, start, end: toHM(Math.min(toMin(start) + lengthMin(s), 1439)), untimed: false } : { id: s.id, start: "", end: "", untimed: true };
}
