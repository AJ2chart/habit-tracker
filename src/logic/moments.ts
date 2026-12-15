// Lot 16a : Aujourd'hui en trois temps — Matin, Journée, Soir.
import { sortSlots } from "./recurring";
import { activeRules } from "./settings-home";
import type { MorningItem } from "./reminders";
import type { Data, DayKey, Slot } from "./types";
import { EVENING_TIME } from "./blocks";

export type MomentKey = "matin" | "journee" | "soir";
export const MOMENT_LABELS: Record<MomentKey, string> = { matin: "Matin", journee: "Journée", soir: "Soir" };

/** Icône d'une activité, déduite de son type et de sa catégorie (dessin dans `moments.tsx`). */
export type ActivityIcon = "checkin" | "journal" | "meditation" | "timer" | "seance" | "travail" | "rdv" | "lecture" | "ecran" | "tache";

/** Une activité d'un temps : check-in, étape de la routine du matin, bloc à heure fixe ou journal du soir. */
export type Activity =
  | { kind: "checkin"; key: "checkin"; time: string; end: string; title: string; done: boolean; icon: ActivityIcon }
  | { kind: "routine"; key: string; time: string; end: string; title: string; done: boolean; icon: ActivityIcon; item: MorningItem }
  | { kind: "slot"; key: string; time: string; end: string; title: string; done: boolean; icon: ActivityIcon; slot: Slot }
  | { kind: "journal"; key: "journal"; time: string; end: string; title: string; done: boolean; icon: ActivityIcon };

export interface Moment {
  key: MomentKey;
  label: string;
  /** "past" : replié ; "current" : déplié avec l'activité en cours ; "future" : en ronds */
  state: "past" | "current" | "future";
  items: Activity[];
  /** Heures affichées à côté du nom (« 06:00 – 08:00 ») ; vide sans activité à heure fixe */
  range: string;
}

const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Bloc « lié au travail » : occurrence d'une répétition cochée « lié au travail » dans la fiche. */
export const isWorkSlot = (data: Pick<Data, "rules">, s: Slot) => !!s.ruleId && !!data.rules.find((r) => r.id === s.ruleId)?.work;

/** Heures par défaut quand rien n'est « lié au travail » (aucun jour travaillé connu). */
export const DEFAULT_WORK_HOURS = { start: "08:00", end: "18:00" } as const;

/**
 * Bornes de la Journée : du premier au dernier bloc « lié au travail » du jour. Un jour sans travail
 * (week-end, jour off) reprend les heures habituelles des répétitions « lié au travail » ; à défaut, 08:00 – 18:00.
 */
export function workBounds(data: Pick<Data, "rules" | "slots">, day: DayKey): { start: string; end: string; worked: boolean } {
  const work = (data.slots[day] ?? []).filter((s) => !s.untimed && !s.skipped && isWorkSlot(data, s));
  const span = (list: { start: string; end: string }[]) => ({
    start: list.reduce((m, s) => (s.start < m ? s.start : m), list[0].start),
    end: list.reduce((m, s) => (s.end > m ? s.end : m), list[0].end),
  });
  if (work.length) return { ...span(work), worked: true };
  const rules = activeRules(data.rules, day).filter((r) => r.from <= day && r.work && !r.untimed && r.start && r.end);
  if (rules.length) return { ...span(rules), worked: false };
  return { ...DEFAULT_WORK_HOURS, worked: false };
}

/** Temps d'une heure : avant la Journée → Matin, à partir de sa fin → Soir (un bloc à cheval compte par son début). */
export const momentOf = (time: string, bounds: { start: string; end: string }): MomentKey =>
  time < bounds.start ? "matin" : time >= bounds.end ? "soir" : "journee";

/** Icône déduite d'un bloc : séance, travail, lecture, écran (TSSR), RDV, sinon tâche. */
export function slotIcon(data: Pick<Data, "rules" | "categories">, s: Slot): ActivityIcon {
  const cat = norm(data.categories.find((c) => c.id === s.categoryId)?.name ?? "");
  const title = norm(s.title);
  if (s.kind === "seance" || cat.includes("sport")) return "seance";
  if (isWorkSlot(data, s) || cat.includes("travail")) return "travail";
  if (/\b(lire|lecture|livre)\b/.test(title) || cat.includes("lecture")) return "lecture";
  if (cat.includes("tssr") || /\btssr\b/.test(title)) return "ecran";
  if (/\bmeditation\b/.test(title)) return "meditation";
  if (/\b(stretching|etirements?)\b/.test(title)) return "timer";
  if (s.kind === "rdv") return "rdv";
  return "tache";
}

/** Icône d'une étape de la routine : séquence (stretching, fractionné) → minuteur, durée → méditation. */
export const routineIcon = (item: MorningItem): ActivityIcon => (item.preset ? "timer" : item.durationMin ? "meditation" : "tache");

/** Bloc manqué : pas fait alors que son heure de fin est passée (jour passé, ou aujourd'hui après la fin). */
export function isMissed(a: Activity, day: DayKey, today: DayKey, now: string): boolean {
  if (a.kind !== "slot" || a.done) return false;
  return day < today || (day === today && !!a.end && a.end <= now);
}

export interface MomentsInput {
  day: DayKey;
  today: DayKey;
  now: string;
  /** Heure du réveil (check-in) */
  wake: string;
  /** Check-in fait (nuit et énergie, et planning validé s'il fait partie de la routine) */
  checkInDone: boolean;
  /** Étapes « habitude » de la routine du matin (méditation, stretching…), ronds du Matin */
  routine: MorningItem[];
  /** Journal du soir écrit */
  journalDone: boolean;
}

/**
 * Les trois temps d'un jour. Check-in et routine du matin au Matin ; journal du soir à 21:00 (jour passé
 * ou aujourd'hui) ; les blocs à heure fixe rangés par leur heure de début. Les blocs sans heure n'y sont pas
 * (liste des tâches). Aujourd'hui, le temps qui contient « maintenant » est en cours, ceux d'avant sont passés ;
 * un jour passé est tout passé, un jour à venir tout à venir.
 */
export function dayMoments(data: Data, input: MomentsInput): Moment[] {
  const { day, today, now, wake } = input;
  const bounds = workBounds(data, day);
  const byMoment: Record<MomentKey, Activity[]> = { matin: [], journee: [], soir: [] };
  if (day <= today) {
    byMoment.matin.push({ kind: "checkin", key: "checkin", time: wake, end: "", title: "Check-in", done: input.checkInDone, icon: "checkin" });
    for (const item of input.routine)
      byMoment.matin.push({ kind: "routine", key: item.key, time: "", end: "", title: item.label, done: item.done, icon: routineIcon(item), item });
  }
  for (const s of sortSlots(data.slots[day] ?? []))
    if (!s.untimed && !s.skipped)
      byMoment[momentOf(s.start, bounds)].push({ kind: "slot", key: s.id, time: s.start, end: s.end, title: s.title, done: s.done, icon: slotIcon(data, s), slot: s });
  if (day <= today) {
    const soir = byMoment.soir;
    const at = soir.findIndex((a) => a.time > EVENING_TIME);
    soir.splice(at < 0 ? soir.length : at, 0, { kind: "journal", key: "journal", time: EVENING_TIME, end: "", title: "Journal", done: input.journalDone, icon: "journal" });
  }
  const nowMoment = day === today ? momentOf(now, bounds) : null;
  const order: MomentKey[] = ["matin", "journee", "soir"];
  return order.map((key, i) => {
    const items = byMoment[key];
    const state: Moment["state"] =
      day < today || (nowMoment && i < order.indexOf(nowMoment)) ? "past" : nowMoment === key ? "current" : "future";
    return { key, label: MOMENT_LABELS[key], state, items, range: momentRange(items) };
  });
}

/** « 06:00 – 08:00 » : de la première heure à la dernière fin des activités à heure fixe. */
export function momentRange(items: Activity[]): string {
  const timed = items.filter((a) => a.time);
  if (!timed.length) return "";
  const from = timed.reduce((m, a) => (a.time < m ? a.time : m), timed[0].time);
  const to = timed.reduce((m, a) => ((a.end || a.time) > m ? a.end || a.time : m), from);
  return from === to ? from : `${from} – ${to}`;
}

/**
 * Activité en cours d'un temps (aujourd'hui seulement) : la première pas faite et pas manquée,
 * dans l'ordre du temps. C'est elle qui porte le seul bouton jaune.
 */
export function currentActivity(m: Moment, day: DayKey, today: DayKey, now: string): Activity | null {
  if (m.state !== "current") return null;
  return m.items.find((a) => !a.done && !isMissed(a, day, today, now)) ?? null;
}

/** Résumé d'un temps replié : « 4 faits », « Travail » (activité unique faite), « 2 faits · 1 non fait ». */
export function foldSummary(m: Moment): string {
  const done = m.items.filter((a) => a.done).length;
  const missed = m.items.filter((a) => !a.done).length;
  if (!m.items.length) return "rien de prévu";
  if (m.items.length === 1 && done === 1) return m.items[0].title;
  const parts = done ? [`${done} ${done > 1 ? "faits" : "fait"}`] : [];
  if (missed) parts.push(`${missed} non ${missed > 1 ? "faits" : "fait"}`);
  return parts.join(" · ");
}

/** Temps restant d'un bloc en cours : « reste 7 h 18 », « reste 25 min » ; vide s'il n'a pas commencé ou est fini. */
export function remainingLabel(start: string, end: string, now: string): string {
  if (!start || !end || now < start || now >= end) return "";
  const left = toMin(end) - toMin(now);
  const h = Math.floor(left / 60);
  const m = left % 60;
  return `reste ${h ? `${h} h${m ? ` ${String(m).padStart(2, "0")}` : ""}` : `${m} min`}`;
}

/** Avancement d'un bloc en cours, de 0 à 1. */
export function slotProgress(start: string, end: string, now: string): number {
  if (!start || !end) return 0;
  const a = toMin(start);
  const b = toMin(end);
  if (b <= a) return 0;
  return Math.min(1, Math.max(0, (toMin(now) - a) / (b - a)));
}
