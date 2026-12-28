import { addDays, plural } from "./dates";
import { ANCHOR_DAYS, pathDays, quantity, rampLabels } from "./habit-path";
import { habitsFull, trackOf } from "./habit-track";
import { isChecked } from "./habits";
import { fold } from "./search";
import { draftChanged } from "./sheet-close";
import type { Data, DayKey, Habit, Ramp } from "./types";

// ——— Fiche d'une habitude (lot 56b) : la même pour créer, modifier et reprendre ———

export interface HabitDraft {
  name: string;
  after: string;
  perWeek: number;
  /** « Démarrer petit » */
  small: boolean;
  /** Chiffres tels que tapés */
  from: string;
  to: string;
  unit: string;
}

export const NEW_HABIT: HabitDraft = { name: "", after: "", perWeek: 7, small: false, from: "", to: "", unit: "" };

export const habitDraft = (h: Habit): HabitDraft => ({
  name: h.name,
  after: h.after ?? "",
  perWeek: h.perWeek,
  small: !!h.ramp,
  from: h.ramp ? String(h.ramp.from) : "",
  to: h.ramp ? String(h.ramp.to) : "",
  unit: h.ramp?.unit ?? "",
});

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
/** « après le dîner » écrit en entier : le mot est déjà dans la question. */
export const cleanAfter = (s: string) => clean(s).replace(/^apr[eè]s\s+/i, "");

/** « Lire 20 pages » → Lire, 20, pages. Null sans quantité, ou pour une heure (« Se coucher à 22 h »). */
export function splitQuantity(name: string): { name: string; to: number; unit: string } | null {
  const m = /^(.*?\S)\s+(\d{1,4})\s*(\p{L}.*)$/u.exec(clean(name));
  return m && !/(^|\s)(à|avant|vers|d[eè]s)$/iu.test(m[1]) ? { name: m[1], to: Number(m[2]), unit: m[3] } : null;
}

/** Le quart, arrondi : 20 → 5. */
const quarter = (n: number) => Math.max(1, Math.round(n / 4));

/** « Démarrer petit » allumé ou éteint : la quantité du nom remplit les paliers, et revient dans le nom (`was`) si on l'éteint. */
export function toggleSmall(d: HabitDraft, was: string | null): { draft: HabitDraft; was: string | null } {
  if (d.small) return { draft: was ? { ...d, name: was, small: false, from: "", to: "", unit: "" } : { ...d, small: false }, was: null };
  const q = d.to ? null : splitQuantity(d.name);
  return q ? { draft: { ...d, small: true, name: q.name, from: String(quarter(q.to)), to: String(q.to), unit: q.unit }, was: d.name } : { draft: { ...d, small: true }, was: null };
}

/** « 5 pages » de « Trop haut ? Repartir à 5 pages » ; null avec des paliers, sans quantité, ou si le quart n'est pas plus petit. */
export function lighterStart(h: Habit): string | null {
  const q = h.ramp ? null : splitQuantity(h.name);
  return q && quarter(q.to) < q.to ? quantity(quarter(q.to), q.unit) : null;
}

/** Paliers saisis ; null s'ils sont éteints ou incomplets, ou si le départ n'est pas plus petit que l'allure. */
export function draftRamp(d: HabitDraft): Ramp | null {
  const [from, to, unit] = [Number(d.from), Number(d.to), clean(d.unit)];
  return d.small && from > 0 && to > from && unit ? { from, to, unit } : null;
}

export interface HabitPlan {
  /** Ce qui sera écrit */
  fields: Required<Pick<Habit, "name" | "after" | "perWeek" | "anchored">> & { ramp: Ramp | null; pathFrom: DayKey | null };
  /** Habitude modifiée, ou arrêtée du même nom, reprise avec son historique ; null : une nouvelle */
  base: Habit | null;
  canSave: boolean;
  /** Il faut d'abord en arrêter une : elle prend une place et il n'y en a plus */
  needsStop: boolean;
  /** Aperçu du chemin */
  path: { done: number; steps: string[] | null; anchored: boolean };
  /** Ce qui va se passer, sous le chemin */
  say: string;
}

/** Ce que donnera la fiche ; `editing` : l'habitude modifiée, `start` : la fiche telle qu'ouverte. */
export function habitPlan(data: Data, d: HabitDraft, editing: Habit | null, start: HabitDraft, today: DayKey): HabitPlan {
  const name = clean(d.name);
  const same = data.habits.filter((h) => name && h.id !== editing?.id && fold(clean(h.name)) === fold(name));
  // Garder son nom reste permis, même si une autre le portait déjà.
  const twin = editing && fold(clean(editing.name)) === fold(name) ? undefined : same.find((h) => !h.archived);
  const base = editing ?? (twin ? null : (same.at(-1) ?? null));
  const ramp = draftRamp(d);
  const restart = !!ramp && !!base && !base.ramp;
  const anchored = !!base && !restart && trackOf(data, base, today).anchored;
  // Reparti à zéro : un jour déjà coché aujourd'hui appartient à l'ancien chemin.
  const pathFrom = restart ? (isChecked(data, today, base.id) ? addDays(today, 1) : today) : (base?.pathFrom ?? null);
  const total = base ? pathDays(data, { ...base, pathFrom: null }, today) : 0;
  const kept = total ? `${total > 1 ? `Tes ${total} jours faits restent` : "Ton jour fait reste"} au calendrier.` : "";
  const placed = !!editing && !trackOf(data, editing, today).anchored;

  let say = "";
  if (twin) say = `Tu suis déjà « ${twin.name} ».`;
  else if (d.small && !ramp) say = d.from && d.to && Number(d.from) >= Number(d.to) ? "Le départ doit être plus petit que l’allure de croisière." : "Il faut un départ, une allure et une unité (pages, min).";
  else {
    const back = base && !editing ? "Tu l’as déjà suivie : tu la reprends" : "";
    if (back && !restart) say = total ? `${back} avec ${total > 1 ? `tes ${total} jours faits` : "ton jour fait"}.` : `${back}.`;
    else if (restart && total) say = [back && `${back}.`, "Le chemin repart à 0.", kept].filter(Boolean).join(" ");
    else say = [back && `${back}.`, ramp && "Un palier de plus tous les 22 jours faits."].filter(Boolean).join(" ");
  }
  return {
    fields: { name, after: cleanAfter(d.after), perWeek: d.perWeek, ramp, pathFrom, anchored },
    base,
    canSave: !!name && !twin && (!d.small || !!ramp) && (!editing || draftChanged(start, d)),
    needsStop: !placed && !anchored && habitsFull(data, today),
    path: { done: base && !restart ? pathDays(data, base, today) : 0, steps: ramp && rampLabels(ramp), anchored },
    say,
  };
}

/** « Pas encore ancrée : 12 jours faits sur les 30 derniers, il en faut 21. » : 66 jours faits, mais pas assez tenue. */
export const notYet = ({ held, need }: { held: number; need: number }) => `Pas encore ancrée\u00a0: ${plural(held, "jour fait", "jours faits")} sur les 30 derniers, il en faut ${need}.`;

/** Titre de la page d'une habitude. */
export const pathTitle = (done: number, anchored: boolean) => (anchored ? "Ancrée" : done > ANCHOR_DAYS ? `${done} jours faits` : `${plural(done, "jour")} sur ${ANCHOR_DAYS}`);
