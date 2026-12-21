import { weekday } from "./dates";
import { DEFAULT_SESSION_MIN, parseHour, toHM, toMin, WEEKDAYS_FR } from "./program-import";
import type { Data, DayKey, Slot } from "./types";

// ——— P1 : heures d'un programme déjà importé ———

/** Jour de la semaine d'une date : 0 = lundi … 6 = dimanche. */
const weekdayMon = (d: DayKey) => (weekday(d) + 6) % 7;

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

export interface PlanDay {
  /** 0 = lundi … 6 = dimanche */
  weekday: number;
  /** Modèles prévus ce jour-là (noms, sans doublon) */
  models: string[];
  /** Heure la plus fréquente de ce jour ; "" = sans heure */
  time: string;
  /** Plusieurs séances à venir à la même date : leurs heures restent, pas de champ */
  several: boolean;
}

/** Jours de la semaine où le programme a des séances à venir, avec l'heure actuelle la plus fréquente. */
export function planDays(upcoming: Slot[]): PlanDay[] {
  const out: PlanDay[] = [];
  for (let wd = 0; wd < 7; wd++) {
    const list = upcoming.filter((s) => weekdayMon(s.date) === wd);
    if (!list.length) continue;
    const count = new Map<string, number>();
    for (const s of list) count.set(s.start, (count.get(s.start) ?? 0) + 1);
    // À égalité, la plus tôt (sans heure en dernier), comme à l'import.
    const time = [...count.entries()].sort((a, b) => b[1] - a[1] || (a[0] || "99").localeCompare(b[0] || "99"))[0][0];
    const dates = list.map((s) => s.date);
    out.push({ weekday: wd, models: [...new Set(list.map((s) => s.title.trim()))], time, several: new Set(dates).size < dates.length });
  }
  return out;
}

const SHORT = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

/**
 * Résumé des heures : jours de même heure regroupés, dans l'ordre de la semaine
 * (« Lun, Mer, Ven 18:00 · Sam 10:00 », « Mar sans heure »). Un jour à plusieurs séances : « heures variées ».
 */
export function planHoursSummary(days: PlanDay[]): string {
  const groups: { label: string; days: string[] }[] = [];
  for (const d of days) {
    const label = d.several ? "heures variées" : d.time || "sans heure";
    const g = groups.find((x) => x.label === label);
    if (g) g.days.push(SHORT[d.weekday]);
    else groups.push({ label, days: [SHORT[d.weekday]] });
  }
  return groups.map((g) => `${g.days.join(", ")} ${g.label}`).join(" · ");
}

export interface SlotTime {
  id: string;
  start: string;
  end: string;
  untimed: boolean;
}

/**
 * Heures saisies (par jour de la semaine ; vide = sans heure) → nouvelles heures des séances à venir.
 * Un jour à plusieurs séances, ou absent de `times`, est laissé tel quel ; la durée de chaque séance est gardée.
 * Seules les séances qui changent sont renvoyées.
 */
export function planTimeChanges(upcoming: Slot[], times: Record<number, string>): { ok: true; changes: SlotTime[] } | { ok: false; error: string } {
  const parsed = new Map<number, string>();
  for (const d of planDays(upcoming)) {
    if (d.several || times[d.weekday] === undefined) continue;
    const raw = times[d.weekday].trim();
    const day = WEEKDAYS_FR[d.weekday];
    if (!raw) {
      parsed.set(d.weekday, "");
      continue;
    }
    const time = parseHour(raw);
    if (!time) return { ok: false, error: `Heure du ${day} invalide : écris-la comme 18:30 (ou laisse vide).` };
    const longest = Math.max(...upcoming.filter((s) => weekdayMon(s.date) === d.weekday).map(lengthMin));
    if (toMin(time) + longest > 24 * 60) return { ok: false, error: `Le ${day}, la séance finirait après minuit : choisis une heure plus tôt.` };
    parsed.set(d.weekday, time);
  }
  const changes: SlotTime[] = [];
  for (const s of upcoming) {
    const time = parsed.get(weekdayMon(s.date));
    if (time === undefined || time === s.start) continue;
    changes.push(time ? { id: s.id, start: time, end: toHM(toMin(time) + lengthMin(s)), untimed: false } : { id: s.id, start: "", end: "", untimed: true });
  }
  return { ok: true, changes };
}
