import { weekday } from "./dates";
import { atStage } from "./habit-path";
import type { Data, DayKey, DayOffKind, RecurringRule, Slot } from "./types";

const WD_FULL = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const ORDER = [1, 2, 3, 4, 5, 6, 0];

export function ruleMatches(rule: RecurringRule, day: DayKey): boolean {
  if (day < rule.from) return false;
  if (rule.until && day > rule.until) return false;
  const wd = weekday(day);
  switch (rule.type) {
    case "daily":
      return true;
    case "weekdays":
      return wd >= 1 && wd <= 5;
    case "custom":
      return rule.days.includes(wd);
  }
}

export function ruleLabel(rule: RecurringRule): string {
  if (rule.type === "daily") return "Tous les jours";
  if (rule.type === "weekdays") return "En semaine";
  const days = ORDER.filter((w) => rule.days.includes(w));
  if (days.length === 1) return `Tous les ${WD_FULL[days[0]]}s`;
  return days.map((w) => WD_FULL[w].slice(0, 3)).join(", ");
}

/**
 * Occurrences à créer pour ce jour : une par règle applicable qui n'a pas
 * encore de créneau enregistré. Les créneaux existants ne sont jamais modifiés.
 * Un jour off ou de vacances (dayOff), les règles liées au travail ne créent rien.
 */
export function missingOccurrences(
  day: DayKey,
  rules: RecurringRule[],
  existing: Slot[],
  isHabitChecked: (habitId: string) => boolean,
  newId: () => string,
  dayOff?: DayOffKind | null,
): Slot[] {
  return rules
    .filter((r) => ruleMatches(r, day) && !(dayOff && r.work) && !existing.some((s) => s.ruleId === r.id))
    .map((r) => ({
      id: newId(),
      date: day,
      start: r.untimed ? "" : r.start,
      end: r.untimed ? "" : r.end,
      title: r.title,
      habitId: r.habitId,
      ruleId: r.id,
      done: r.habitId ? isHabitChecked(r.habitId) : false,
      kind: r.kind ?? "tache",
      untimed: !!r.untimed,
      reminderMin: r.reminderMin ?? null,
      measureIds: r.measureIds ?? [],
      programId: r.programId ?? null,
      categoryId: r.categoryId ?? null,
      practice: r.practice ?? null,
    }));
}

/**
 * Blocs répétés pas encore créés pour ce jour, d'après les données : tient compte des blocs
 * déjà enregistrés, de ceux retirés « juste aujourd'hui » (jamais recréés) et du jour off.
 */
export function plannedOccurrences(data: Data, day: DayKey, newId: () => string): Slot[] {
  const existing = [...(data.slots[day] ?? []), ...(data.skipped[day] ?? [])];
  return missingOccurrences(day, data.rules, existing, (h) => (data.checks[day] ?? []).includes(h), newId, data.daysOff[day]).map((s) => atStage(data, s, day));
}

/** Blocs sans heure d'abord (« dans la journée »), puis par heure de début. */
export const sortSlots = (slots: Slot[]) =>
  [...slots].sort((a, b) => Number(!a.untimed) - Number(!b.untimed) || a.start.localeCompare(b.start));

/** Heure affichée d'un bloc : « 09:00–10:00 », ou « Dans la journée » s'il n'a pas d'heure. */
export const slotTimeLabel = (s: Pick<Slot, "start" | "end" | "untimed">) => (s.untimed ? "Dans la journée" : `${s.start}–${s.end}`);

/** Créneau en cours (pas encore coché), sinon le prochain de la journée ; null s'il n'y en a plus. Les blocs sans heure n'y figurent pas. */
export function currentOrNext(slots: Slot[], now: string): { slot: Slot; current: boolean } | null {
  const list = sortSlots(slots).filter((s) => !s.done && !s.untimed);
  const cur = list.find((s) => s.start <= now && now < s.end);
  if (cur) return { slot: cur, current: true };
  const next = list.find((s) => s.start > now);
  return next ? { slot: next, current: false } : null;
}
