// Activités d'un jour, rangées en trois temps (lot 16a) — Matin, Journée, Soir ; le ciel (sky.ts) les montre à la suite.
import { sortSlots } from "./recurring";
import { parsePractice } from "./tiles";
import { activeRules } from "./settings-home";
import { isRoutineSlot, matchStep, type MorningItem } from "./routine";
import type { Data, DayKey, Slot } from "./types";
import { EVENING_TIME } from "./blocks";
import { opensSession } from "./workout";

export type MomentKey = "matin" | "journee" | "soir";
export const MOMENT_LABELS: Record<MomentKey, string> = { matin: "Matin", journee: "Journée", soir: "Soir" };

/** Icône d'une activité, déduite de son type et de sa catégorie (dessin dans `components/today/activity-parts.tsx`). */
export type ActivityIcon =
  | "checkin"
  | "respiration"
  | "journal"
  | "seance"
  | "meditation"
  | "stretching"
  | "fractionne"
  | "travail"
  | "ordinateur"
  | "livre"
  | "tache"
  | "rdv";

/** Une activité d'un temps : check-in (sauf s'il est une étape de la routine du matin), bloc à heure fixe ou journal du soir. */
export type Activity =
  /** `late` (lot 37) : le Matin est passé ; pas fait, le check-in est alors manqué */
  | { kind: "checkin"; key: "checkin"; time: string; end: string; title: string; done: boolean; icon: ActivityIcon; late: boolean }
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

// ——— Table des icônes (lot 16c) : un seul endroit, l'ordre compte ———
// 1. check-in → soleil ; journal → lune (fixés dans `dayMoments`)
// 2. bloc Séance → haltère
// 3. méditation, stretching, fractionné (pratique du bloc, habitude liée, tuile Séances ou nom) → leur icône
// 4. bloc « lié au travail » → mallette
// 5. catégorie, puis mots du titre (TSSR → ordinateur, lecture → livre…)
// 6. type : Tâche → coche, RDV → calendrier

/** Pratiques des tuiles Séances, reconnues dans un nom (accents et majuscules ignorés). */
const PRACTICES: [RegExp, ActivityIcon][] = [
  [/\bmeditation\b/, "meditation"],
  [/\b(stretching|etirements?|souplesse)\b/, "stretching"],
  [/\b(fractionne|hiit|intervalles?)\b/, "fractionne"],
];

/** Mots d'une catégorie ou d'un titre → icône. */
export const CATEGORY_ICONS: [RegExp, ActivityIcon][] = [
  [/\b(travail|boulot|bureau)\b/, "travail"],
  [/\b(tssr|informatique|ordinateur|code|coding|dev)\b/, "ordinateur"],
  [/\b(lecture|lire|livres?)\b/, "livre"],
  [/\b(sport|muscu|musculation|course|velo)\b/, "seance"],
];

const match = (table: [RegExp, ActivityIcon][], ...texts: string[]) => {
  for (const t of texts) {
    const n = norm(t);
    const hit = table.find(([re]) => re.test(n));
    if (hit) return hit[1];
  }
  return null;
};

/** Icône déduite d'un bloc, selon la table ci-dessus. */
export function slotIcon(data: Pick<Data, "rules" | "categories"> & Partial<Pick<Data, "habits">>, s: Slot): ActivityIcon {
  if (s.kind === "seance") return "seance";
  // Lot 18 : bloc avec pratique → l'icône de sa tuile.
  const tile = parsePractice(s.practice)?.tile;
  if (tile) return tile;
  const habit = s.habitId ? data.habits?.find((h) => h.id === s.habitId)?.name : undefined;
  const practice = match(PRACTICES, habit ?? "", s.title);
  if (practice) return practice;
  if (isWorkSlot(data, s)) return "travail";
  const cat = data.categories.find((c) => c.id === s.categoryId)?.name ?? "";
  const word = match(CATEGORY_ICONS, cat, s.title);
  if (word) return word;
  return s.kind === "rdv" ? "rdv" : "tache";
}

/** Icône déduite d'un nom seul (habitude du widget Journée, lot 19d) : pratique, puis mots de la table ; sinon null. */
export function nameIcon(name: string): ActivityIcon | null {
  return match(PRACTICES, name) ?? match(CATEGORY_ICONS, name);
}

/** Icône affichée sur Aujourd'hui : comme `slotIcon` (partagée avec les widgets), le souffle en plus pour une respiration. */
const todayIcon = (data: Data, s: Slot): ActivityIcon => (/\brespirations?\b/.test(norm(s.title)) ? "respiration" : slotIcon(data, s));

/** Icône d'une étape de la routine du matin : sa pratique (nom, séquence), sinon méditation pour un minuteur simple. */
export function routineIcon(item: MorningItem): ActivityIcon {
  if (item.kind === "checkin") return "checkin";
  if (item.kind === "session") return "seance";
  if (/\brespirations?\b/.test(norm(item.label))) return "respiration";
  const tile = parsePractice(item.practice)?.tile;
  if (tile) return tile;
  const practice = match(PRACTICES, item.label, item.preset ?? "");
  if (practice) return practice;
  if (item.preset) return "fractionne";
  return item.durationMin ? "meditation" : "tache";
}

/**
 * Activité manquée : bloc pas fait alors que son heure de fin est passée (jour passé, ou aujourd'hui après la fin),
 * ou check-in pas fait une fois le Matin passé (lot 37).
 */
export function isMissed(a: Activity, day: DayKey, today: DayKey, now: string): boolean {
  if (a.done) return false;
  if (a.kind === "checkin") return a.late;
  if (a.kind !== "slot") return false;
  return day < today || (day === today && !!a.end && a.end <= now);
}

/**
 * Appui simple sur une activité (lot 51) : vrai, il la coche (ou la décoche) ; faux, il l'ouvre. Séances, pratiques,
 * check-in et journal s'ouvrent toujours ; un jour à venir, rien ne se coche d'un appui.
 */
export const tapChecks = (a: Activity, day: DayKey, today: DayKey): boolean => a.kind === "slot" && slotChecks(a.slot, day, today);

/** Le même pour un bloc ou une tâche sans heure (lot 53). */
export const slotChecks = (s: Pick<Slot, "kind" | "practice">, day: DayKey, today: DayKey): boolean => s.kind !== "seance" && !s.practice && day <= today;

/** Séance en cours (lot 44e) : une série au moins est validée, et elle n'est pas finie. */
export const isSessionRunning = (data: Pick<Data, "workouts">, a: Activity): boolean =>
  a.kind === "slot" && a.slot.kind === "seance" && !a.done && data.workouts.some((w) => w.slotId === a.slot.id);

/**
 * Activité du moment, à droite de sa ligne (lot 44f) : « en cours » si elle a commencé, sinon son heure. Une séance avec
 * modèle n'a commencé qu'à sa première série (lot 44e) ; le journal, à écrire d'un coup, garde son heure.
 */
export function currentLabel(data: Pick<Data, "workouts">, a: Activity, day: DayKey, today: DayKey, now: string): string {
  const begun = a.kind === "slot" && (opensSession(a.slot) ? isSessionRunning(data, a) : a.time <= now && !isMissed(a, day, today, now));
  return begun ? "en cours" : a.time;
}

export interface MomentsInput {
  day: DayKey;
  today: DayKey;
  now: string;
  /** Heure du réveil (check-in) */
  wake: string;
  /** Check-in fait : nuit et énergie notées, rien d'autre (lot 43, `isMorningEntryDone`) */
  checkInDone: boolean;
  /** Le check-in est une étape de la routine affichée (lot 44a) : il n'est pas répété au Matin */
  checkInInRoutine?: boolean;
  /** Journal du soir écrit */
  journalDone: boolean;
}

/**
 * Les trois temps d'un jour. Check-in au Matin ; journal du soir à 21:00 (jour passé
 * ou aujourd'hui) ; les blocs à heure fixe rangés par leur heure de début. Les blocs sans heure n'y sont pas
 * (liste des tâches). Aujourd'hui, le temps qui contient « maintenant » est en cours, ceux d'avant sont passés ;
 * un jour passé est tout passé, un jour à venir tout à venir.
 */
export function dayMoments(data: Data, input: MomentsInput): Moment[] {
  const { day, today, now, wake } = input;
  const bounds = workBounds(data, day);
  const nowMoment = day === today ? momentOf(now, bounds) : null;
  const byMoment: Record<MomentKey, Activity[]> = { matin: [], journee: [], soir: [] };
  if (day <= today && !input.checkInInRoutine)
    byMoment.matin.push({ kind: "checkin", key: "checkin", time: wake, end: "", title: "Check-in", done: input.checkInDone, icon: "checkin", late: nowMoment !== "matin" });
  for (const s of sortSlots(data.slots[day] ?? []))
    if (!s.untimed && !s.skipped && !isRoutineSlot(s)) // fait avant de devenir une étape (lot 44d) : déjà dans la routine
      byMoment[momentOf(s.start, bounds)].push({ kind: "slot", key: s.id, time: s.start, end: s.end, title: s.title, done: s.done, icon: todayIcon(data, s), slot: s });
  if (day <= today) {
    const soir = byMoment.soir;
    const at = soir.findIndex((a) => a.time > EVENING_TIME);
    soir.splice(at < 0 ? soir.length : at, 0, { kind: "journal", key: "journal", time: EVENING_TIME, end: "", title: "Journal", done: input.journalDone, icon: "journal" });
  }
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

/** Check-in oublié : pas fait alors que le Matin est passé (lot 37). */
export const missedCheckIn = (m: Moment) => m.items.find((a) => a.kind === "checkin" && a.late && !a.done) ?? null;

/**
 * Résumé d'un temps replié : « 4 faits », « Travail » (activité unique faite), « 2 faits · 1 non fait ».
 * Un check-in oublié passe en premier : « Check-in non fait », ou « Check-in non fait · +2 » avec 2 autres activités manquées.
 */
export function foldSummary(m: Moment): string {
  const done = m.items.filter((a) => a.done).length;
  const missed = m.items.filter((a) => !a.done).length;
  if (!m.items.length) return "rien de prévu";
  if (missedCheckIn(m)) return `Check-in non fait${missed > 1 ? ` · +${missed - 1}` : ""}`;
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

/** Le matin est passé (jour d'avant, ou Journée commencée) : une étape qui reste est « pas faite » (lot 45c). */
export const isMorningOver = (data: Data, day: DayKey, today: DayKey, now: string): boolean => day < today || (day === today && momentOf(now, workBounds(data, day)) !== "matin");

/**
 * La routine du matin est l'action du moment (lot 44a) : pas finie, et aucune autre activité n'a commencé. Le matin,
 * l'heure d'un bloc ne suffit pas : la routine garde la place (réveil tardif) tant qu'il n'est ni coché ni entamé.
 * À partir de la Journée, un bloc commence à son heure (on est au travail), le journal à la sienne : la routine
 * passe alors en ligne et ne reprend plus la place.
 */
export function isRoutineCurrent(data: Data, input: { day: DayKey; today: DayKey; now: string; items: MorningItem[]; journalDone: boolean }): boolean {
  const { day, today, now, items } = input;
  if (day !== today || !items.length || items.every((i) => i.done) || input.journalDone || now >= EVENING_TIME) return false;
  const bounds = workBounds(data, day);
  return !(data.slots[day] ?? []).some(
    (s) =>
      !s.untimed &&
      !s.skipped &&
      !isRoutineSlot(s) &&
      // Un bloc qui fait la même chose qu'une étape n'est pas une autre activité (même déjà fait).
      !matchStep(data, items, s) &&
      (s.done || data.workouts.some((w) => w.slotId === s.id) || (s.start <= now && momentOf(s.start, bounds) !== "matin")),
  );
}
