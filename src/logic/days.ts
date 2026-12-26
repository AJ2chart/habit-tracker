// Lot 5 : « qu'est-ce qui fait mes bons et mes mauvais jours ? »
// Résumé d'un jour (partagé par Semaine, Analyse et Journal), grille et constats de la semaine,
// facteurs qui pèsent sur l'humeur du soir, jours difficiles, 30 jours, sport, filtres du Journal.
// Humeur et énergie sont notées de 0 à 4 (affichées de 1 à 5).
import { addDays, fromKey, mondayOf, range, weekday } from "./dates";
import { goalProgress, isActiveAt } from "./goals";
import { planBalance } from "./planning";
import { plannedOccurrences } from "./recurring";
import { fold, search, tagsOf } from "./search";
import { isDayNoted } from "./reminders";
import { sleepMinutes } from "./sleep";
import { sessionsBetween, trendDelta, trendLine, weeklyVolume, type ExerciseDone } from "./sport";
import type { Data, DayKey, Slot } from "./types";

// ——— Résumé d'un jour ———

/** Nuit courte : moins de 6 h. */
export const SHORT_NIGHT_MIN = 6 * 60;

export interface DaySummary {
  day: DayKey;
  /** Durée de la nuit (rattachée au jour du réveil), en minutes */
  sleepMin: number | null;
  /** Énergie du matin (0 à 4) */
  energyAm: number | null;
  /** Humeur du soir (0 à 4) */
  mood: number | null;
  /** Séance faite ce jour-là (séance finie, ou bloc Séance coché) */
  sport: boolean;
  /** Durée des séances finies, en minutes (null si séance cochée sans durée) */
  sportMin: number | null;
  /** Blocs Séance prévus ce jour-là (retirés exclus) et faits */
  sessionsPlanned: number;
  sessionsDone: number;
  habitsDone: number;
  habitsTotal: number;
  /** Étiquettes du jour (soir, matin, réponses, notes rapides, descriptions des blocs), sans doublon */
  tags: string[];
}

/** Étiquettes d'un jour : note du soir, matin et ses réponses, notes rapides, descriptions des blocs. */
export function dayTags(data: Data, k: DayKey): string[] {
  const m = data.morning[k];
  return [
    ...new Set([
      ...tagsOf(data.journal[k]?.text),
      ...tagsOf(m?.note),
      ...Object.values(m?.answers ?? {}).flatMap((a) => tagsOf(a)),
      ...(data.notes[k] ?? []).flatMap((n) => tagsOf(n.text)),
      ...(data.slots[k] ?? []).flatMap((s) => tagsOf(s.note)),
    ]),
  ];
}

const isSession = (s: Slot) => s.kind === "seance" && !s.skipped;

/** Résumé d'un jour : ce que montrent la grille, la ligne du Journal et le détail du jour. */
export function daySummary(data: Data, k: DayKey): DaySummary {
  const night = data.sleep[k];
  const workouts = data.workouts.filter((w) => w.date === k && w.durationSec != null);
  const sessions = (data.slots[k] ?? []).filter(isSession);
  const doneSessions = sessions.filter((s) => s.done || workouts.some((w) => w.slotId === s.id));
  // Lot 44a : une séance de la routine du matin est du sport, mais ne compte pas dans « faites / prévues ».
  const listed = (l: Slot[]) => l.filter((s) => !s.routineStep).length;
  const sport = workouts.length > 0 || doneSessions.length > 0;
  const seconds = workouts.reduce((a, w) => a + (w.durationSec ?? 0), 0);
  const active = data.habits.filter((h) => !h.archived);
  const checked = data.checks[k] ?? [];
  return {
    day: k,
    sleepMin: night ? sleepMinutes(night.bed, night.wake) : null,
    energyAm: data.morning[k]?.energy ?? null,
    mood: data.journal[k]?.mood ?? null,
    sport,
    sportMin: seconds ? Math.round(seconds / 60) : null,
    sessionsPlanned: listed(sessions),
    sessionsDone: listed(doneSessions),
    habitsDone: active.filter((h) => checked.includes(h.id)).length,
    habitsTotal: active.length,
    tags: dayTags(data, k),
  };
}

/** Humeur du soir ≤ 2 sur 5 : jour difficile. */
export const isHardMood = (mood: number | null) => mood != null && mood <= 1;

/**
 * Couleur du sommeil (0 = rouge … 4 = vert, palette de l'humeur) selon la durée :
 * moins de 5 h, moins de 6 h, moins de 6 h 30, moins de 7 h, 7 h et plus.
 */
export function sleepLevel(min: number): 0 | 1 | 2 | 3 | 4 {
  if (min < 5 * 60) return 0;
  if (min < 6 * 60) return 1;
  if (min < 6 * 60 + 30) return 2;
  if (min < 7 * 60) return 3;
  return 4;
}

/** « 7h40 », « 6h », « 45' » : durée compacte pour une case de la grille. */
export function compactDuration(min: number): string {
  if (min < 60) return `${min}'`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h${String(m).padStart(2, "0")}` : `${h}h`;
}

/** « Séance 45' · Habitudes 4/5 » : ligne de résumé du Journal (vide s'il n'y a rien à dire). */
export function dayActivityLine(s: DaySummary): string {
  const parts: string[] = [];
  if (s.sport) parts.push(s.sportMin ? `Séance ${compactDuration(s.sportMin)}` : "Séance faite");
  if (s.habitsTotal) parts.push(`Habitudes ${s.habitsDone}/${s.habitsTotal}`);
  return parts.join(" · ");
}

// ——— Semaine ———

export interface WeekDay extends DaySummary {
  isToday: boolean;
  future: boolean;
}

/** Les 7 jours de la semaine (du lundi au dimanche). */
export function weekGrid(data: Data, monday: DayKey, today: DayKey): WeekDay[] {
  return range(monday, addDays(monday, 6)).map((k) => ({ ...daySummary(data, k), isToday: k === today, future: k > today }));
}

export interface Finding {
  day: DayKey;
  /** Couleur de l'étiquette du jour : niveau 0 (rouge) à 4 (vert) */
  level: number;
  text: string;
  /** Plus fort = plus marquant */
  weight: number;
}

const NIGHT = (min: number) => compactDuration(min).replace("h", " h ").replace(/ $/, "").replace("'", " min");

/**
 * « Ce que la semaine montre » : les 3 constats les plus marquants (règles simples), dans l'ordre des jours.
 * - nuit de moins de 6 h suivie d'une humeur du soir ≤ 2 ;
 * - bon jour (humeur ≥ 4) après une nuit de 7 h ou plus.
 */
export function weekFindings(data: Data, monday: DayKey, today: DayKey): Finding[] {
  const out: Finding[] = [];
  for (const d of weekGrid(data, monday, today)) {
    if (d.future) continue;
    if (d.sleepMin != null && d.sleepMin < SHORT_NIGHT_MIN && isHardMood(d.mood))
      out.push({ day: d.day, level: d.mood!, weight: 30 + (SHORT_NIGHT_MIN - d.sleepMin) / 10, text: `Nuit de ${NIGHT(d.sleepMin)}, puis une soirée difficile.` });
    if (d.mood != null && d.mood >= 3 && d.sleepMin != null && d.sleepMin >= 7 * 60)
      out.push({ day: d.day, level: d.mood, weight: 10, text: `Bonne nuit (${NIGHT(d.sleepMin)}) et une soirée ${d.mood === 4 ? "super" : "bien"}.` });
  }
  // Les 3 plus marquants, affichés dans l'ordre des jours.
  return out
    .sort((a, b) => b.weight - a.weight || a.day.localeCompare(b.day))
    .slice(0, 3)
    .sort((a, b) => a.day.localeCompare(b.day) || b.weight - a.weight);
}

export interface WeekBar {
  label: string;
  done: number;
  target: number;
  /** Détail facultatif (« Suivi via … ») */
  hint?: string;
}

/** Objectifs de la semaine en barres : séances faites / prévues, habitudes, objectifs hebdomadaires. */
export function weekBars(data: Data, monday: DayKey, newId: () => string): WeekBar[] {
  const days = range(monday, addDays(monday, 6));
  let planned = 0;
  let done = 0;
  for (const k of days) {
    const sessions = [...(data.slots[k] ?? []), ...plannedOccurrences(data, k, newId)].filter(isSession);
    planned += sessions.length;
    done += daySummary(data, k).sessionsDone;
  }
  const habits = data.habits.filter((h) => !h.archived);
  const checks = days.reduce((a, k) => a + habits.filter((h) => (data.checks[k] ?? []).includes(h.id)).length, 0);
  const bars: WeekBar[] = [];
  if (planned) bars.push({ label: "Séances", done, target: planned });
  if (habits.length) bars.push({ label: "Habitudes", done: checks, target: habits.reduce((a, h) => a + h.perWeek, 0) });
  for (const g of data.goals.filter((x) => x.level === "hebdo" && isActiveAt(x, monday))) {
    const p = goalProgress(data, g, monday);
    const habit = g.habitId ? data.habits.find((h) => h.id === g.habitId) : undefined;
    bars.push({ label: g.title, done: p.current, target: p.target, hint: habit ? `Suivi via « ${habit.name} »` : undefined });
  }
  return bars;
}

// ——— Semaine : planning tenu (lot 47) ———

/** Sous ce pourcentage, le soleil d'un jour passé est rouge clair, posé sur l'horizon. */
export const PLAN_LOW = 50;

/** passe : jour fini ; aujourdhui : monte au fil de la journée ; avenir : contour clair ; vide : rien de prévu, petit contour gris. */
export type WeekPlanState = "passe" | "aujourdhui" | "avenir" | "vide";

export interface WeekPlanDay {
  day: DayKey;
  state: WeekPlanState;
  done: number;
  total: number;
  /** Part tenue, de 0 à 100 ; null pour un jour à venir ou sans rien de prévu */
  pct: number | null;
  /** Rouge clair : seulement un jour passé sous 50 %, jamais aujourd'hui */
  low: boolean;
}

export interface WeekPlan {
  days: WeekPlanDay[];
  /** Total fait / total prévu des jours passés ; null s'il n'y a encore rien à compter (le lundi, par exemple) */
  pct: number | null;
}

const share = (done: number, total: number) => (total ? Math.round((done / total) * 100) : null);

/**
 * « Planning tenu » : `planBalance` de chaque jour, plus deux choses qu'il ne voit pas dans un jour passé :
 * - une tâche reportée a changé de date ; elle compte comme non tenue chacun des `carried` jours qui précèdent ;
 * - un bloc répété n'est créé qu'en ouvrant le jour ; prévu un jour où l'appli est restée fermée, il compte aussi.
 * Limite : une tâche reportée puis déplacée à la main garde `carried`, ses jours manqués sont alors comptés
 * juste avant sa nouvelle date.
 */
export function weekPlan(data: Data, monday: DayKey, today: DayKey): WeekPlan {
  const carried = Object.values(data.slots)
    .flat()
    .filter((s) => s.carried && !s.skipped && !s.routineStep)
    .map((s) => ({ from: addDays(s.date, -s.carried!), to: s.date }));
  let n = 0;
  const days = range(monday, addDays(monday, 6)).map((day): WeekPlanDay => {
    if (day > today) return { day, state: "avenir", done: 0, total: 0, pct: null, low: false };
    const slots = [...(data.slots[day] ?? []), ...plannedOccurrences(data, day, () => `prevu-${n++}`)];
    const { done, total: kept } = planBalance({ ...data, slots: { [day]: slots } }, day);
    const total = kept + (day < today ? carried.filter((c) => c.from <= day && day < c.to).length : 0);
    const pct = share(done, total);
    if (pct == null) return { day, state: "vide", done, total, pct, low: false };
    return day === today ? { day, state: "aujourdhui", done, total, pct, low: false } : { day, state: "passe", done, total, pct, low: pct < PLAN_LOW };
  });
  const past = days.filter((d) => d.state === "passe");
  const sum = (f: (d: WeekPlanDay) => number) => past.reduce((a, d) => a + f(d), 0);
  return { days, pct: share(sum((d) => d.done), sum((d) => d.total)) };
}

// ——— Analyse : période ———

export type Period = "30" | "90" | "all";
export const PERIOD_LABELS: Record<Period, string> = { "30": "30 j", "90": "90 j", all: "Tout" };
/** Sous ce nombre de jours notés, les tendances restent fragiles (bandeau). */
export const RELIABLE_DAYS = 21;

/** Premier jour de la période (aujourd'hui compris) ; « Tout » part du premier jour qui a des données. */
export function periodStart(data: Data, period: Period, today: DayKey): DayKey {
  if (period !== "all") return addDays(today, -Number(period) + 1);
  const first = [...Object.keys(data.journal), ...Object.keys(data.morning), ...Object.keys(data.sleep), ...data.workouts.map((w) => w.date)].sort()[0];
  return first && first < today ? first : today;
}

/** Jours de la période dont l'humeur du soir est notée. */
export const moodDays = (data: Data, from: DayKey, to: DayKey) => range(from, to).filter((k) => data.journal[k]?.mood != null);

// ——— Analyse : ce qui pèse sur tes journées ———

/** Un facteur ne compte qu'à partir de 4 jours (et 2 jours sans lui pour comparer). */
export const FACTOR_MIN_DAYS = 4;

export interface MoodFactor {
  key: string;
  label: string;
  /** Écart moyen de l'humeur du soir les jours avec le facteur, comparés aux jours sans (en points sur 5) */
  delta: number;
  /** Jours avec le facteur (humeur notée), du plus récent au plus ancien */
  days: DayKey[];
}

/**
 * Écart moyen de l'humeur du soir les jours avec chaque facteur (séance faite, nuit < 6 h, chaque étiquette,
 * chaque habitude cochée) par rapport aux autres jours. Seulement les facteurs présents 4 jours ou plus ;
 * les 6 plus marquants (en valeur absolue).
 */
export function moodFactors(data: Data, from: DayKey, to: DayKey, top = 6): MoodFactor[] {
  const base = moodDays(data, from, to);
  const summaries = new Map(base.map((k) => [k, daySummary(data, k)]));
  const candidates: { key: string; label: string; has: (k: DayKey) => boolean }[] = [
    { key: "sport", label: "Séance faite", has: (k) => summaries.get(k)!.sport },
    { key: "short-night", label: "Nuit de moins de 6 h", has: (k) => (summaries.get(k)!.sleepMin ?? Infinity) < SHORT_NIGHT_MIN },
  ];
  for (const h of data.habits.filter((x) => !x.archived)) candidates.push({ key: `habit:${h.id}`, label: h.name, has: (k) => (data.checks[k] ?? []).includes(h.id) });
  const tags = new Set(base.flatMap((k) => summaries.get(k)!.tags));
  for (const t of tags) candidates.push({ key: `tag:${t}`, label: `#${t}`, has: (k) => summaries.get(k)!.tags.includes(t) });
  const avg = (list: DayKey[]) => list.reduce((a, k) => a + data.journal[k].mood!, 0) / list.length;
  const out: MoodFactor[] = [];
  for (const c of candidates) {
    const withF = base.filter(c.has);
    const without = base.filter((k) => !c.has(k));
    if (withF.length < FACTOR_MIN_DAYS || without.length < 2) continue;
    const delta = Math.round((avg(withF) - avg(without)) * 10) / 10;
    if (delta === 0) continue;
    out.push({ key: c.key, label: c.label, delta, days: [...withF].reverse() });
  }
  return out.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || b.days.length - a.days.length || a.label.localeCompare(b.label)).slice(0, top);
}

/** « +0,8 », « −1,2 » : écart signé, virgule française. */
export const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1).replace(".", ",")}`;

// ——— Analyse : jours difficiles ———

export interface HardDay {
  day: DayKey;
  mood: number;
  sleepMin: number | null;
  /** Séances prévues non faites, la veille et le jour même (jours passés seulement) */
  skippedBefore: number;
  skipped: number;
  tagsBefore: string[];
  tags: string[];
  /** Note du soir sur une seule ligne (l'écran la coupe à deux) ; null si elle est vide ou ne contient que des étiquettes */
  note: string | null;
}

/** Extrait de la note du soir : espaces et retours à la ligne réduits. Des étiquettes seules sont déjà affichées à part. */
export function noteExcerpt(text?: string | null): string | null {
  const flat = (text ?? "").replace(/\s+/g, " ").trim();
  return flat.split(" ").some((w) => /[\p{L}\p{N}]/u.test(w) && !w.startsWith("#")) ? flat : null;
}

const skippedOn = (data: Data, k: DayKey, today: DayKey) => {
  if (k >= today) return 0;
  const s = daySummary(data, k);
  return Math.max(0, s.sessionsPlanned - s.sessionsDone);
};

/** Jours d'humeur ≤ 2 sur la période, du plus récent au plus ancien, avec ce qui les entoure. */
export function hardDays(data: Data, from: DayKey, to: DayKey, today: DayKey): HardDay[] {
  return moodDays(data, from, to)
    .filter((k) => isHardMood(data.journal[k].mood))
    .reverse()
    .map((k) => {
      const before = addDays(k, -1);
      return {
        day: k,
        mood: data.journal[k].mood!,
        sleepMin: daySummary(data, k).sleepMin,
        skippedBefore: skippedOn(data, before, today),
        skipped: skippedOn(data, k, today),
        tagsBefore: dayTags(data, before),
        tags: dayTags(data, k),
        note: noteExcerpt(data.journal[k].text),
      };
    });
}

/** Les points communs n'ont de sens qu'à partir de 4 jours difficiles sur la période. */
export const COMMON_MIN_DAYS = 4;

export interface CommonPoint {
  label: string;
  /** Jours difficiles concernés, sur `total` jours où la donnée existe : « 3 sur 4 » */
  count: number;
  total: number;
}

/**
 * Points communs des jours difficiles : nuit de moins de 6 h (sur les nuits notées seulement), séance sautée et
 * étiquettes (la veille ou le jour même, comptées une fois). Seulement ce qui revient au moins 2 fois et au moins
 * un jour sur deux ; les `top` plus fréquents. Null s'il y a moins de 4 jours difficiles.
 */
export function commonPoints(days: HardDay[], top = 5): CommonPoint[] | null {
  if (days.length < COMMON_MIN_DAYS) return null;
  const nights = days.filter((d) => d.sleepMin != null);
  const tagDays = days.map((d) => new Set([...d.tagsBefore, ...d.tags]));
  const points: CommonPoint[] = [
    { label: "Nuit de moins de 6 h", count: nights.filter((d) => d.sleepMin! < SHORT_NIGHT_MIN).length, total: nights.length },
    { label: "Séance sautée la veille ou le jour même", count: days.filter((d) => d.skippedBefore + d.skipped > 0).length, total: days.length },
    ...[...new Set(tagDays.flatMap((s) => [...s]))].sort((a, b) => a.localeCompare(b)).map((t) => ({ label: `#${t}`, count: tagDays.filter((s) => s.has(t)).length, total: days.length })),
  ];
  // Tri stable : à égalité, la nuit et la séance passent avant les étiquettes (alphabétiques).
  return points
    .filter((p) => p.count >= 2 && p.count * 2 >= p.total)
    .sort((a, b) => b.count / b.total - a.count / a.total)
    .slice(0, top);
}

// ——— Analyse : 30 jours en un coup d'œil ———

export interface GlancePoint {
  day: DayKey;
  mood: number | null;
  sleepMin: number | null;
  sport: boolean;
  sportMin: number | null;
}

/** Les `n` derniers jours (aujourd'hui compris), du plus ancien au plus récent. */
export function glance(data: Data, today: DayKey, n = 30): GlancePoint[] {
  return range(addDays(today, -n + 1), today).map((k) => {
    const s = daySummary(data, k);
    return { day: k, mood: s.mood, sleepMin: s.sleepMin, sport: s.sport, sportMin: s.sportMin };
  });
}

/** Point le plus proche d'une position du curseur (0 = début, 1 = fin). */
export const glanceIndex = (count: number, ratio: number) => Math.max(0, Math.min(count - 1, Math.round(ratio * (count - 1))));

// ——— Analyse : sport ———

export interface ExerciseTrend {
  typeId: string;
  name: string;
  /** Première puis dernière séance de la période : « 4 × 8 → 4 × 10 à 39 kg » */
  line: string;
  /** Écart en clair (« +2 rép. », « stable ») ; null avec une seule séance */
  delta: { text: string; trend: -1 | 0 | 1 } | null;
  /** Nombre de séances avec cet exercice */
  times: number;
}

export interface SportStats {
  sessions: number;
  previous: number;
  totalMin: number;
  /** Tous les exercices faits sur la période, les plus fréquents d'abord */
  exercises: ExerciseTrend[];
  weeks: { week: DayKey; sessions: number; minutes: number }[];
  /** Pratiques chronométrées hors séance (tuiles « Lancer », étapes de la routine du matin) : nom, fois, minutes */
  practices: { typeId: string; name: string; times: number; minutes: number }[];
}

/** Durées notées hors séance (sans bloc) sur la période, regroupées par type de mesure, les plus fréquentes d'abord. */
export function practicesBetween(data: Data, from: DayKey, to: DayKey): SportStats["practices"] {
  const types = new Map(data.measureTypes.filter((t) => t.kind === "duree").map((t) => [t.id, t.name]));
  const by = new Map<string, { times: number; sec: number }>();
  for (const [day, list] of Object.entries(data.measures)) {
    if (day < from || day > to) continue;
    for (const m of list) {
      if (m.slotId || !types.has(m.typeId)) continue;
      const cur = by.get(m.typeId) ?? { times: 0, sec: 0 };
      by.set(m.typeId, { times: cur.times + 1, sec: cur.sec + m.value });
    }
  }
  return [...by.entries()]
    .map(([typeId, v]) => ({ typeId, name: types.get(typeId)!, times: v.times, minutes: Math.round(v.sec / 60) }))
    .sort((a, b) => b.times - a.times || a.name.localeCompare(b.name));
}

/** Sport sur la période : séances (et écart avec la période d'avant), progression par exercice, volume par semaine. */
export function sportStats(data: Data, from: DayKey, to: DayKey): SportStats {
  const length = range(from, to).length;
  const sessions = sessionsBetween(data, from, to);
  const previous = sessionsBetween(data, addDays(from, -length), addDays(from, -1)).length;
  // Séances finies seulement : une séance en cours, à moitié notée, passerait pour une baisse.
  const done = new Map<string, ExerciseDone[]>();
  for (const s of sessions) for (const e of s.exercises) done.set(e.typeId, [...(done.get(e.typeId) ?? []), e]);
  const exercises: ExerciseTrend[] = [...done.entries()].map(([typeId, list]) => {
    const last = list[list.length - 1];
    return { typeId, name: last.name, line: trendLine(list[0], last), delta: list.length > 1 ? trendDelta(list[0], last) : null, times: list.length };
  });
  exercises.sort((a, b) => b.times - a.times || a.name.localeCompare(b.name));
  const weeks = weeklyVolume(data, mondayOf(from), to).map((w) => ({ week: w.week, sessions: w.sessions, minutes: Math.round(w.durationSec / 60) }));
  return {
    sessions: sessions.length,
    previous,
    totalMin: Math.round(sessions.reduce((a, s) => a + (s.workout.durationSec ?? 0), 0) / 60),
    exercises,
    weeks,
    practices: practicesBetween(data, from, to),
  };
}

// ——— Analyse : tuiles de l'accueil (lot 30) ———

/** Ce que montre une tuile : un chiffre clé, son nom, une ligne. */
export interface AnalysisTile {
  value: number | string;
  unit: string;
  line: string;
}

/** Période reçue d'une adresse (écrans Sport et Humeur) ; 30 jours si elle manque ou n'existe pas. */
export const parsePeriod = (v: unknown): Period => (v === "90" || v === "all" ? v : "30");

/** Période en toutes lettres (sous-titre des écrans Sport et Humeur). */
export const PERIOD_TITLES: Record<Period, string> = { "30": "30 derniers jours", "90": "90 derniers jours", all: "Depuis le début" };

/** « 12 séances · 2 de plus qu'avant » ; sur « Tout », il n'y a pas d'avant à comparer. */
export function sportTile(stats: Pick<SportStats, "sessions" | "previous">, period: Period): AnalysisTile {
  const diff = stats.sessions - stats.previous;
  const line =
    period === "all"
      ? "depuis le début"
      : !stats.sessions && !stats.previous
        ? "aucune sur la période"
        : diff === 0
          ? "autant qu’avant"
          : `${Math.abs(diff)} de ${diff > 0 ? "plus" : "moins"} qu’avant`;
  return { value: stats.sessions, unit: stats.sessions > 1 ? "séances" : "séance", line };
}

/** « 3 jours difficiles · dernier : jeu. 17 » ; le mois est ajouté s'il n'est pas celui d'aujourd'hui (« lun. 30 nov. »). */
export function moodTile(days: Pick<HardDay, "day">[], today: DayKey): AnalysisTile {
  const n = days.length;
  const last = days[0]?.day;
  const sameMonth = last?.slice(0, 7) === today.slice(0, 7);
  const when = last && fromKey(last).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", ...(sameMonth ? {} : { month: "short" as const }) });
  return { value: n, unit: n > 1 ? "jours difficiles" : "jour difficile", line: when ? `dernier : ${when}` : "aucun sur la période" };
}

// ——— Journal ———

export type JournalFilter = { kind: "all" } | { kind: "hard" } | { kind: "sport" } | { kind: "tag"; tag: string };

/** Étiquettes les plus fréquentes du journal (pastilles de filtre), des plus utilisées aux moins utilisées. */
export function frequentTags(data: Data, today: DayKey, n = 4): string[] {
  const counts = new Map<string, number>();
  for (const k of journalDayKeys(data, today)) for (const t of dayTags(data, k)) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([t]) => t);
}

/** Jours qui ont quelque chose à montrer dans le Journal (notés ou avec une séance), jusqu'à aujourd'hui. */
function journalDayKeys(data: Data, today: DayKey): DayKey[] {
  const keys = new Set([...Object.keys(data.journal), ...Object.keys(data.morning), ...Object.keys(data.notes), ...Object.keys(data.slots), ...data.workouts.map((w) => w.date)]);
  return [...keys].filter((k) => k <= today && (isDayNoted(data, k) || daySummary(data, k).sport));
}

/**
 * Jours du Journal, du plus récent au plus ancien, selon la recherche et le filtre (les deux s'ajoutent).
 * Recherche « #mot » : jours qui portent cette étiquette (accents et majuscules ignorés, tirets compris) ;
 * sinon, recherche dans tout le texte (comme avant). `questions` : libellés des questions du matin.
 */
export function journalDays(data: Data, today: DayKey, query: string, filter: JournalFilter, questions: Record<string, string> = {}): DayKey[] {
  let keys = journalDayKeys(data, today);
  const q = query.trim();
  if (q.startsWith("#") && q.length > 1) {
    const want = fold(q.slice(1));
    keys = keys.filter((k) => dayTags(data, k).some((t) => fold(t) === want));
  } else if (q && q !== "#") {
    const hits = new Set(search(data, q, questions).map((r) => r.date));
    keys = keys.filter((k) => hits.has(k));
  }
  return keys.filter((k) => matchesJournalFilter(data, k, filter)).sort().reverse();
}

/** Le jour passe-t-il le filtre du Journal (pastille) ? */
export function matchesJournalFilter(data: Data, k: DayKey, filter: JournalFilter): boolean {
  if (filter.kind === "hard") return isHardMood(data.journal[k]?.mood ?? null);
  if (filter.kind === "sport") return daySummary(data, k).sport;
  if (filter.kind === "tag") {
    const want = fold(filter.tag);
    return dayTags(data, k).some((t) => fold(t) === want);
  }
  return true;
}

/** Jour de la semaine en toutes lettres (« lundi »). */
export const weekdayName = (k: DayKey) => ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"][weekday(k)];

export interface JournalMonth {
  /** « 2026-12 » */
  month: string;
  days: DayKey[];
  /** Jours d'humeur ≤ 2 et jours avec une séance faite, parmi `days` */
  hard: number;
  sport: number;
}

/** Jours du Journal regroupés par mois (dans l'ordre reçu), avec le résumé de chaque mois. */
export function journalMonths(data: Data, keys: DayKey[]): JournalMonth[] {
  const out: JournalMonth[] = [];
  for (const k of keys) {
    const m = k.slice(0, 7);
    let g = out[out.length - 1];
    if (!g || g.month !== m) out.push((g = { month: m, days: [], hard: 0, sport: 0 }));
    g.days.push(k);
    if (isHardMood(data.journal[k]?.mood ?? null)) g.hard++;
    if (daySummary(data, k).sport) g.sport++;
  }
  return out;
}

/** « 18 jours · 3 difficiles · 7 avec sport » : résumé d'un mois du Journal. */
export function journalMonthLine(g: JournalMonth): string {
  const parts = [`${g.days.length} jour${g.days.length > 1 ? "s" : ""}`];
  if (g.hard) parts.push(`${g.hard} difficile${g.hard > 1 ? "s" : ""}`);
  if (g.sport) parts.push(`${g.sport} avec sport`);
  return parts.join(" · ");
}
