// Écran Aujourd'hui : types de bloc, rappels avant les blocs, Volt (la batterie de la routine) et arc de la journée.
import { fromKey } from "./dates";
import { currentOrNext, plannedOccurrences, sortSlots } from "./recurring";
import type { MorningItem, MorningSettings } from "./reminders";
import type { BlockKind, Data, DayKey, RuleType, Slot } from "./types";

export const KIND_LABELS: Record<BlockKind, string> = {
  routine: "Routine",
  seance: "Séance",
  rdv: "RDV",
  tssr: "TSSR",
  tache: "Tâche",
};

/** Délais de rappel proposés, en minutes ; null = pas de rappel. */
export const REMINDER_CHOICES: (number | null)[] = [null, 10, 15, 30, 60];

/** Rappel proposé par défaut selon le type de bloc (modifiable dans « Options »). */
export const DEFAULT_REMINDER_BY_KIND: Record<BlockKind, number | null> = {
  routine: null,
  seance: 15,
  rdv: 30,
  tssr: 15,
  tache: null,
};

/** « Aucun », « 10 min », « 1 h ». */
export const reminderLabel = (m: number | null | undefined) => (m == null ? "Aucun" : m >= 60 && m % 60 === 0 ? `${m / 60} h` : `${m} min`);

/**
 * Détail d'un bloc sous son titre dans le planning : horaire, type (sauf « Tâche », le type par défaut),
 * rappel, répétition, habitude liée, début de la description. Vide s'il n'y a rien à dire.
 */
export function blockDetail(slot: Slot, habitName?: string): string {
  return [
    slot.untimed || !slot.start ? "" : `${slot.start}–${slot.end}`,
    slot.kind && slot.kind !== "tache" ? KIND_LABELS[slot.kind] : "",
    slot.reminderMin != null && !slot.untimed ? `rappel ${reminderLabel(slot.reminderMin)} avant` : "",
    slot.ruleId ? "↻" : "",
    habitName ?? "",
    slot.note?.split("\n")[0].trim() ?? "",
  ]
    .filter(Boolean)
    .join(" · ");
}

// ——— Feuille « Nouveau bloc » ———

export const REPEAT_LABELS: Record<"once" | RuleType, string> = {
  once: "Une fois",
  daily: "Tous les jours",
  weekdays: "En semaine",
  custom: "Certains jours",
};

/** Ce que la feuille « Nouveau bloc » renvoie. */
export type NewBlock = {
  title: string;
  kind: BlockKind;
  untimed: boolean;
  start: string;
  end: string;
  repeat: "once" | RuleType;
  days: number[];
  work: boolean;
  reminderMin: number | null;
  measureIds: string[];
  habitId: string | null;
  /** Programme de séance (type Séance seulement) */
  programId: string | null;
};

/** Résumé des options repliées : « Une fois · rappel 15 min avant · lié au travail · à noter : km ». */
export function optionsSummary(b: Pick<NewBlock, "repeat" | "untimed" | "reminderMin" | "work" | "measureIds">, data: Pick<Data, "measureTypes">): string {
  const measures = b.measureIds.map((id) => data.measureTypes.find((t) => t.id === id)).filter((t) => !!t);
  return [
    REPEAT_LABELS[b.repeat],
    b.untimed ? "" : b.reminderMin == null ? "sans rappel" : `rappel ${reminderLabel(b.reminderMin)} avant`,
    b.work && b.repeat !== "once" ? "lié au travail" : "",
    measures.length ? `à noter : ${measures.map((t) => t.unit || t.name).join(" · ")}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const toHM = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

// ——— Bonjour ———

/** Longueur maximale du prénom (champ de Réglages). */
export const FIRST_NAME_MAX = 30;

/** Prénom tel qu'enregistré : espaces en trop retirés, 30 caractères au plus ; vide = pas de prénom. */
export const cleanFirstName = (raw: string | undefined) => (raw ?? "").replace(/\s+/g, " ").trim().slice(0, FIRST_NAME_MAX).trim();

/** « Bonjour Camille » avec un prénom (réglage `first_name`), « Bonjour » sans (le point jaune est ajouté par l'écran). */
export const greeting = (firstName: string | undefined) => {
  const name = cleanFirstName(firstName);
  return name ? `Bonjour ${name}` : "Bonjour";
};

// ——— Rappels avant les blocs ———

export interface BlockReminder {
  /** Identifiant stable (jour + règle ou bloc), pour annuler et reprogrammer */
  id: string;
  day: DayKey;
  /** Règle (bloc répété) ou bloc ponctuel concerné */
  block: string;
  at: Date;
  title: string;
  body: string;
}

/**
 * Rappels à programmer avant les blocs des `days` prochains jours (blocs à venir des répétitions
 * compris) : seulement les blocs avec une heure et un rappel, pas encore faits, pas retirés,
 * et dont l'heure du rappel n'est pas passée.
 */
export function plannedBlockReminders(data: Data, now: Date, days = 2): BlockReminder[] {
  const out: BlockReminder[] = [];
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  for (let i = 0; i < days; i++) {
    const d = fromKey(today);
    d.setDate(d.getDate() + i);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    let n = 0;
    const slots = [...(data.slots[day] ?? []), ...plannedOccurrences(data, day, () => `v${n++}`)];
    for (const s of sortSlots(slots)) {
      if (s.untimed || s.done || s.reminderMin == null || !s.start) continue;
      const at = fromKey(day);
      at.setHours(0, toMin(s.start) - s.reminderMin, 0, 0);
      if (at <= now) continue;
      out.push({
        id: `${day}-${s.ruleId ?? s.id}`,
        day,
        block: s.ruleId ?? s.id,
        at,
        title: `${s.title} dans ${reminderLabel(s.reminderMin)}`,
        body: `${s.start}–${s.end}`,
      });
    }
  }
  return out;
}

/**
 * Rappel déjà affiché devenu inutile : le bloc (règle ou bloc ponctuel `block`) a été coché,
 * retiré ou supprimé ce jour-là. Il est alors enlevé de l'écran du téléphone (et de la montre).
 */
export function isBlockReminderObsolete(data: Data, day: DayKey, block: string): boolean {
  let n = 0;
  const slots = [...(data.slots[day] ?? []), ...plannedOccurrences(data, day, () => `v${n++}`)];
  const s = slots.find((x) => (x.ruleId ?? x.id) === block);
  return !s || s.done;
}

// ——— Volt : la batterie de la routine, puis de la journée ———

/** Ce que Volt propose de faire ensuite (bouton « Go »). */
export type VoltNext = { kind: "step"; item: MorningItem; label: string } | { kind: "slot"; slot: Slot; label: string } | { kind: "add"; label: string };

export interface VoltState {
  /** "routine" tant qu'une étape du matin reste à faire, puis "journee" */
  phase: "routine" | "journee";
  /** Charge de 0 à 100 */
  percent: number;
  message: string;
  next: VoltNext | null;
}

const STEP_ACTIONS: Record<string, string> = { sleep: "Noter la nuit", plan: "Valider le planning", journal: "Humeur du matin" };
export const voltStepLabel = (item: MorningItem) => STEP_ACTIONS[item.key] ?? item.label;

/**
 * Charge de Volt : part de la routine du matin faite. Une fois la routine faite (ou sans routine),
 * Volt suit la journée : part des blocs du jour faits, et propose le bloc en cours ou le prochain.
 */
export function voltState(routine: MorningItem[], slots: Slot[], now: string): VoltState {
  const left = routine.filter((i) => !i.done);
  if (left.length) {
    const percent = Math.round((100 * (routine.length - left.length)) / routine.length);
    const label = voltStepLabel(left[0]);
    const message =
      left.length === 1
        ? `Encore « ${label} » et la routine est chargée à bloc.`
        : `Encore ${left.length} étapes pour charger la routine à bloc.`;
    return { phase: "routine", percent, message, next: { kind: "step", item: left[0], label } };
  }
  const blocks = slots.filter((s) => !s.skipped);
  const routineDone = routine.length > 0 ? "Routine faite. " : "";
  if (!blocks.length)
    return { phase: "journee", percent: routine.length ? 100 : 0, message: `${routineDone}Rien de prévu pour l’instant.`, next: { kind: "add", label: "Ajouter un bloc" } };
  const done = blocks.filter((s) => s.done).length;
  const percent = Math.round((100 * done) / blocks.length);
  if (done === blocks.length) return { phase: "journee", percent, message: `${routineDone}Journée chargée à bloc.`, next: null };
  const hit = currentOrNext(blocks, now);
  const untimed = sortSlots(blocks).find((s) => s.untimed && !s.done);
  const slot = hit?.slot ?? untimed ?? null;
  return {
    phase: "journee",
    percent,
    message: `${routineDone}Blocs faits : ${done}/${blocks.length}.`,
    next: slot ? { kind: "slot", slot, label: slot.title } : null,
  };
}

// ——— Arc de la journée, du réveil au coucher ———

export interface DayArc {
  /** "HH:MM" */
  wake: string;
  /** "HH:MM" (peut être après minuit) */
  bed: string;
  /** Avancement de 0 (réveil) à 1 (coucher) */
  progress: number;
}

/**
 * Réveil : la nuit notée ce jour-là, sinon l'heure du rappel du matin (s'il est activé), sinon 07:00.
 * Coucher : celui de la dernière nuit notée, sinon 23:00. Un coucher après minuit compte pour la nuit suivante.
 */
export function dayArc(data: Data, day: DayKey, now: string, morning?: Pick<MorningSettings, "enabled" | "time">): DayArc {
  const wake = data.sleep[day]?.wake ?? (morning?.enabled ? morning.time : "07:00");
  const last = Object.keys(data.sleep)
    .filter((k) => k <= day)
    .sort()
    .pop();
  const bed = last ? data.sleep[last].bed : "23:00";
  const w = toMin(wake);
  let b = toMin(bed);
  if (b <= w) b += 24 * 60;
  let n = toMin(now);
  if (n < w && n + 24 * 60 <= b) n += 24 * 60; // entre minuit et le coucher
  const progress = Math.min(1, Math.max(0, (n - w) / (b - w)));
  return { wake: toHM(w), bed: toHM(b), progress };
}
