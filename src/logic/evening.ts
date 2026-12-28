import { addDays } from "./dates";
import { daysBefore, labelAt } from "./habit-path";
import { fold } from "./search";
import { doneTitle, sessionDone } from "./seances";
import type { Cause, Data, DayKey, Mood } from "./types";

// Journal du soir (lots 45a1 et 45a2) : habitudes et séances à trois états, causes d'un échec et question de la note.

/** ✓ fait, ✕ échec, `null` = pas noté (jamais compté comme un échec). */
export type HabitState = "fait" | "echec" | null;

export const habitState = (data: Data, day: DayKey, habitId: string): HabitState =>
  (data.checks[day] ?? []).includes(habitId) ? "fait" : (data.fails[day] ?? []).includes(habitId) ? "echec" : null;

/** Un appui : pas noté → fait → échec → pas noté. */
export const nextHabitState = (s: HabitState): HabitState => (s === null ? "fait" : s === "fait" ? "echec" : null);

/** Une ligne du journal : une habitude, ou une séance du jour (`id` : celui de l'habitude ou du bloc). */
export interface EveningLine {
  kind: "habitude" | "seance";
  id: string;
  name: string;
  state: HabitState;
  /** Heure "HH:MM" d'une habitude faite avec l'appli (minuteur, intervalles) ; null si cochée à la main */
  time: string | null;
  /** Causes choisies (identifiants), pour un échec */
  causes: string[];
}

const causesOf = (data: Data, day: DayKey, id: string, state: HabitState) => (state === "echec" ? (data.failCauses[day]?.[id] ?? []) : []);

/**
 * « Habitudes du jour » : celles sans heure ce jour-là, hors étapes de la routine (`routineHabits`). Toujours dans
 * l'ordre de création : une habitude notée ne change pas de place sous le doigt.
 */
export function eveningHabits(data: Data, day: DayKey, routineHabits: string[]): EveningLine[] {
  const elsewhere = new Set([...routineHabits, ...(data.slots[day] ?? []).filter((s) => !s.skipped && !s.routineStep).map((s) => s.habitId)]);
  return data.habits
    .filter((h) => !h.archived && !elsewhere.has(h.id))
    .map((h) => {
      const state = habitState(data, day, h.id);
      return { kind: "habitude", id: h.id, name: labelAt(h, daysBefore(data, h, day)), state, time: data.checkTimes[day]?.[h.id] ?? null, causes: causesOf(data, day, h.id, state) };
    });
}

/**
 * Séances du jour, hors routine du matin. Le journal ne montre que celles pas faites à son ouverture ; une séance finie
 * ensuite n'est plus un échec, même si elle avait été notée ainsi.
 */
export function eveningSessions(data: Data, day: DayKey): EveningLine[] {
  return (data.slots[day] ?? [])
    .filter((s) => s.kind === "seance" && !s.skipped && !s.routineStep)
    .map((s) => {
      const state: HabitState = sessionDone(data, s) ? "fait" : (data.sessionFails[day] ?? []).includes(s.id) ? "echec" : null;
      return { kind: "seance", id: s.id, name: doneTitle(data, s), state, time: null, causes: causesOf(data, day, s.id, state) };
    });
}

/** Journal du soir rempli : une humeur ou une note. */
export const isEveningWritten = (data: Data, day: DayKey) => data.journal[day]?.mood != null || !!data.journal[day]?.text.trim();

/**
 * Ce que le check-in du matin reprend de la veille (lot 45b1). `missing` : journal vide, à rattraper (jamais avant le
 * premier journal écrit : l'appli vient d'être installée). `note` : celle d'un soir avec au moins un échec.
 */
export function lastEvening(data: Data, today: DayKey): { day: DayKey; missing: boolean; note: string | null } {
  const day = addDays(today, -1);
  const written = isEveningWritten(data, day);
  const missing = !written && Object.keys(data.journal).some((k) => k < day && isEveningWritten(data, k));
  const failed = !!data.fails[day]?.length || eveningSessions(data, day).some((s) => s.state === "echec");
  return { day, missing, note: (failed && data.journal[day]?.text.trim()) || null };
}

/** Longueur maximale d'une cause écrite (maquette du lot 45). */
export const CAUSE_MAX = 24;
/** Cause telle qu'elle est gardée : en minuscules, espaces simples. */
export const cleanCause = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase().slice(0, CAUSE_MAX).trim();
/** Même cause, écrite avec d'autres accents, majuscules, tirets ou espaces. */
export const causeKey = (s: string) => fold(cleanCause(s)).replace(/[\s-]+/g, " ").trim();

/**
 * Causes à proposer le soir de `day`, réglées comprises (l'écran ne les montre que si elles y sont choisies) : les plus
 * utilisées d'abord, puis les siennes, de la plus récente à la plus ancienne, puis celles de départ. Les choix du soir
 * même ne comptent pas : l'ordre ne change pas sous le doigt.
 */
export function eveningCauses(data: Data, day: DayKey): Cause[] {
  const used = new Map<string, number>();
  for (const [k, fails] of Object.entries(data.failCauses))
    if (k !== day) for (const ids of Object.values(fails)) for (const id of ids) used.set(id, (used.get(id) ?? 0) + 1);
  return [...data.causes].sort((a, b) => (used.get(b.id) ?? 0) - (used.get(a.id) ?? 0) || a.position - b.position);
}

/** Au-delà, les noms ne tiendraient plus dans le champ : on dit leur nombre. */
const NAMES_MAX = 40;

/** Espace insécable avant « ? » et « : » : le signe ne passe jamais seul à la ligne. */
const glue = (s: string) => s.replace(/ ([?:])/g, "\u00a0$1");

/** Texte gris de la note : les échecs sans cause choisie, puis demain (`late`, soir rattrapé le lendemain : aujourd'hui) ; sans échec, la journée selon l'humeur. */
export function eveningPrompt(mood: Mood | null, failed: Pick<EveningLine, "kind" | "name" | "causes">[], late = false): string {
  if (failed.length) {
    const next = `Que changes-tu ${late ? "aujourd’hui" : "demain"} ?`;
    const open = failed.filter((f) => !f.causes.length);
    if (!open.length) return glue(next);
    const names = open.map((f) => f.name).join(", ");
    const word = open.every((f) => f.kind === "habitude") ? "habitude" : open.every((f) => f.kind === "seance") ? "séance" : "échec";
    const who = open.length > 2 || names.length > NAMES_MAX ? `${open.length} ${word}${open.length > 1 ? "s" : ""}` : names;
    return glue(`${who} : pourquoi as-tu échoué ?\n${next}`);
  }
  if (mood === null) return "Une note sur ta journée…";
  return glue(mood < 3 ? "Qu’aurais-tu pu faire mieux ?" : "Qu’as-tu bien fait ?");
}
