import { addDays, mondayOf } from "./dates";
import { formatSeconds } from "./timer";
import { formatDistance, formatLoad, paceSecPerKm } from "./workout";
import type { Data, DayKey, ExerciseKind, Measure, PlannedExercise, Workout } from "./types";

// ——— Données sport pour l'Analyse (lecture seule, pas encore d'écran) ———
// Une série = une mesure du bloc Séance : valeur (répétitions, secondes ou mètres), charge et temps éventuels.

/** Genre d'un type de mesure de sport, d'après les exercices qui l'utilisent (le plus récent l'emporte). */
function kindsByType(data: Data): Record<string, ExerciseKind> {
  const out: Record<string, ExerciseKind> = {};
  // Retiré de tous les modèles depuis (lot 33) : son genre est encore dans le prévu des séances.
  for (const w of data.workouts) for (const e of w.planned ?? []) out[e.typeId] = e.kind;
  for (const p of data.programs) for (const e of p.exercises) if (e.measureTypeId) out[e.measureTypeId] = e.kind;
  return out;
}

export interface ExerciseDone {
  typeId: string;
  name: string;
  kind: ExerciseKind;
  sets: number;
  /** Répétitions cumulées (mode répétitions) */
  reps: number;
  /** Charge la plus lourde (kg), 0 sans charge */
  maxLoad: number;
  /** Tonnage : Σ répétitions × charge (kg) */
  volumeKg: number;
  /** Durée cumulée (secondes) : durée, intervalles, temps des séries en distance */
  seconds: number;
  /** Distance cumulée (mètres) */
  meters: number;
  /** Allure moyenne (s/km) des séries en distance avec un temps ; null sinon */
  pace: number | null;
  /** Valeur (répétitions, secondes ou mètres) et charge (kg, 0 sans charge) de chaque série */
  each: { value: number; load: number }[];
}

/** Totaux d'un exercice d'après ses séries. */
function summarize(typeId: string, name: string, kind: ExerciseKind, sets: Measure[]): ExerciseDone {
  const d: ExerciseDone = { typeId, name, kind, sets: sets.length, reps: 0, maxLoad: 0, volumeKg: 0, seconds: 0, meters: 0, pace: null, each: sets.map((m) => ({ value: m.value, load: m.load ?? 0 })) };
  let timedMeters = 0;
  let timedSec = 0;
  for (const m of sets) {
    const load = m.load ?? 0;
    if (kind === "reps") {
      d.reps += m.value;
      d.volumeKg += m.value * load;
      d.maxLoad = Math.max(d.maxLoad, load);
    } else if (kind === "distance") {
      d.meters += m.value;
      d.seconds += m.seconds ?? 0;
      if (m.seconds) {
        timedMeters += m.value;
        timedSec += m.seconds;
      }
    } else d.seconds += m.value;
  }
  d.pace = paceSecPerKm(timedSec, timedMeters);
  return d;
}

export interface SessionDone {
  workout: Workout;
  /** Nom du modèle (celui d'origine pour une copie « juste aujourd'hui ») */
  programName: string;
  planName: string | null;
  exercises: ExerciseDone[];
}

/** Séances finies entre deux jours inclus, dans l'ordre des dates. */
export function sessionsBetween(data: Data, from: DayKey, to: DayKey): SessionDone[] {
  const kinds = kindsByType(data);
  const names = Object.fromEntries(data.measureTypes.map((t) => [t.id, t.name]));
  const bySlot: Record<string, Measure[]> = {};
  for (const [day, list] of Object.entries(data.measures)) {
    if (day < from || day > to) continue;
    for (const m of list) if (m.slotId) (bySlot[m.slotId] ??= []).push(m);
  }
  return data.workouts
    .filter((w) => w.durationSec != null && w.date >= from && w.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((w) => {
      const p = data.programs.find((x) => x.id === w.programId);
      const model = p?.sourceId ? (data.programs.find((x) => x.id === p.sourceId) ?? p) : p;
      const groups: Record<string, Measure[]> = {};
      for (const m of bySlot[w.slotId] ?? []) if (kinds[m.typeId]) (groups[m.typeId] ??= []).push(m);
      return {
        workout: w,
        programName: model?.name ?? "Séance",
        planName: data.imports.find((x) => x.id === w.planId)?.name ?? null,
        exercises: Object.entries(groups).map(([typeId, sets]) => summarize(typeId, names[typeId] ?? "Exercice", kinds[typeId], sets)),
      };
    });
}

// ——— Progression d'une séance à l'autre (lot 32) ———

/** Valeur d'une série dans son unité ; les répétitions restent un simple nombre (« 4 × 8 »). */
const setValue = (kind: ExerciseKind, v: number) => (kind === "reps" ? String(v) : kind === "distance" ? formatDistance(v) : formatSeconds(v));

/** « 8 » si toutes les séries se valent, sinon « 6–8 ». */
function spread(values: number[], show: (v: number) => string): string {
  const [a, b] = [show(Math.min(...values)), show(Math.max(...values))];
  return a === b ? a : `${a}–${b}`;
}

/** Ce qui a été fait (« 4 × 8 », « 5 km ») et sa charge (« 39 kg », « 35–39 kg », vide sans charge). */
function doneParts(e: ExerciseDone): { work: string; load: string } {
  const one = spread(e.each.map((s) => s.value), (v) => setValue(e.kind, v));
  return {
    work: e.sets === 1 && e.kind !== "reps" ? one : `${e.sets} × ${one}`,
    load: e.maxLoad ? spread(e.each.map((s) => s.load), (v) => formatLoad(v).replace(" kg", "")) + " kg" : "",
  };
}

const withLoad = (work: string, load: string) => (load ? `${work} à ${load}` : work);

/** « 4 × 8 → 4 × 10 à 39 kg » ; la charge n'est dite qu'une fois si elle n'a pas changé. */
export function trendLine(first: ExerciseDone, last: ExerciseDone): string {
  const a = doneParts(first);
  const b = doneParts(last);
  if (a.load !== b.load) return `${withLoad(a.work, a.load)} → ${withLoad(b.work, b.load)}`;
  return withLoad(a.work === b.work ? a.work : `${a.work} → ${b.work}`, a.load);
}

/**
 * Écart en clair entre deux séances d'un exercice : « +2 rép. », « +5 kg · −2 rép. », « stable ».
 * Par série quand toutes les séries d'une séance se valent, sinon sur le total de la séance.
 * `trend` : 1 progrès, −1 baisse, 0 stable ou écarts de sens contraires (on montre, sans conclure).
 */
export function trendDelta(first: ExerciseDone, last: ExerciseDone): { text: string; trend: -1 | 0 | 1 } {
  const { kind } = last;
  const parts: { diff: number; text: string }[] = [];
  const add = (diff: number, text: (abs: number) => string) => {
    if (Math.abs(diff) > 1e-6) parts.push({ diff, text: `${diff > 0 ? "+" : "−"}${text(Math.abs(diff))}` });
  };
  add(last.maxLoad - first.maxLoad, formatLoad);
  add(last.sets - first.sets, (n) => `${n} ${n > 1 ? "séries" : "série"}`);
  const even = [first, last].every((e) => e.each.every((s) => s.value === e.each[0].value));
  const total = (e: ExerciseDone) => e.each.reduce((n, s) => n + s.value, 0);
  const diff = even ? last.each[0].value - first.each[0].value : total(last) - total(first);
  add(diff, (n) => `${setValue(kind, n)}${kind === "reps" ? " rép." : ""}${even ? "" : " au total"}`);
  // Même charge maximale, mêmes répétitions, mais des séries plus (ou moins) lourdes : 35–39 kg → 39 kg.
  if (!parts.length) add(last.volumeKg - first.volumeKg, (n) => `${formatLoad(n)} soulevés au total`);
  const up = parts.some((p) => p.diff > 0);
  const down = parts.some((p) => p.diff < 0);
  return { text: parts.map((p) => p.text).join(" · ") || "stable", trend: up === down ? 0 : up ? 1 : -1 };
}

// ——— Détail d'un exercice (lot 33) ———

export interface ExerciseSession {
  /** Identifiant de la séance */
  id: string;
  date: DayKey;
  /** Point de la courbe, et le même en toutes lettres */
  value: number;
  valueText: string;
  /** « 4 × 10 à 39 kg » */
  done: string;
  /** Prévu gardé avec la séance ; null si inconnu (séance d'avant le lot 33) ou si l'exercice n'était pas prévu */
  planned: string | null;
}

export interface ExerciseDetail {
  name: string;
  /** Meilleure série de toutes les séances finies, et le premier jour où elle a été faite */
  record: { text: string; date: DayKey };
  metric: "Volume" | "Répétitions" | "Durée" | "Distance";
  /** Séances finies de la période, dans l'ordre des dates */
  sessions: ExerciseSession[];
  /** Au moins une séance de la période n'a pas son prévu */
  unknownPlan: boolean;
}

/** « 1 248 kg » (espace insécable). */
const formatVolume = (kg: number) => formatLoad(kg).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");

/** « 4 × 10 à 39 kg » d'un exercice prévu ; deux passages du même exercice sont ajoutés (« + »). */
const plannedLine = (list: PlannedExercise[]) =>
  list.map((e) => withLoad(e.sets === 1 && e.kind !== "reps" ? setValue(e.kind, e.target) : `${e.sets} × ${setValue(e.kind, e.target)}`, e.load ? formatLoad(e.load) : "")).join(" + ") || null;

/** Record, courbe et prévu / fait d'un exercice entre deux jours inclus ; null s'il n'a jamais été fait. */
export function exerciseDetail(data: Data, typeId: string, from: DayKey, to: DayKey): ExerciseDetail | null {
  const all = sessionsBetween(data, "", to).flatMap((s) => s.exercises.filter((e) => e.typeId === typeId).map((e) => ({ workout: s.workout, e })));
  if (!all.length) return null;
  const { kind, name } = all[0].e;

  // Record : la charge la plus lourde, puis le plus de répétitions ; sans charge, la plus grande valeur.
  let best = { value: -1, load: -1, date: "" };
  for (const { workout, e } of all) for (const s of e.each) if (s.load > best.load || (s.load === best.load && s.value > best.value)) best = { ...s, date: workout.date };

  // Un exercice fusionné depuis (lot 31b) garde son ancien identifiant dans le prévu : on suit la fusion.
  const current = new Map(data.measureTypes.map((t) => [t.id, t.mergedInto ?? t.id]));
  const shown = all.filter((x) => x.workout.date >= from);
  const loaded = kind === "reps" && shown.length > 0 && shown.every((x) => x.e.maxLoad > 0);
  const sessions = shown.map(({ workout, e }): ExerciseSession => {
    const value = loaded ? e.volumeKg : e.each.reduce((n, s) => n + s.value, 0);
    return {
      id: workout.id,
      date: workout.date,
      value,
      valueText: loaded ? formatVolume(value) : `${setValue(kind, value)}${kind === "reps" ? " rép." : ""}`,
      done: trendLine(e, e),
      planned: plannedLine((workout.planned ?? []).filter((p) => (current.get(p.typeId) ?? p.typeId) === typeId)),
    };
  });
  return {
    name,
    record: { text: withLoad(`${setValue(kind, best.value)}${kind === "reps" ? " rép." : ""}`, best.load ? formatLoad(best.load) : ""), date: best.date },
    metric: loaded ? "Volume" : kind === "reps" ? "Répétitions" : kind === "distance" ? "Distance" : "Durée",
    sessions,
    unknownPlan: shown.some((x) => !x.workout.planned),
  };
}

export interface WeekVolume {
  /** Lundi de la semaine */
  week: DayKey;
  sessions: number;
  durationSec: number;
  reps: number;
  volumeKg: number;
  meters: number;
}

/** Volume par semaine (du lundi au dimanche) entre deux jours inclus ; les semaines vides comptent pour 0. */
export function weeklyVolume(data: Data, from: DayKey, to: DayKey): WeekVolume[] {
  const weeks: WeekVolume[] = [];
  for (let w = mondayOf(from); w <= to; w = addDays(w, 7)) weeks.push({ week: w, sessions: 0, durationSec: 0, reps: 0, volumeKg: 0, meters: 0 });
  for (const s of sessionsBetween(data, from, to)) {
    const v = weeks.find((x) => x.week === mondayOf(s.workout.date));
    if (!v) continue;
    v.sessions++;
    v.durationSec += s.workout.durationSec ?? 0;
    for (const e of s.exercises) {
      v.reps += e.reps;
      v.volumeKg += e.volumeKg;
      v.meters += e.meters;
    }
  }
  return weeks;
}
