import { addDays, mondayOf } from "./dates";
import { paceSecPerKm } from "./workout";
import type { Data, DayKey, ExerciseKind, Measure, Workout } from "./types";

// ——— Données sport pour l'Analyse (lecture seule, pas encore d'écran) ———
// Une série = une mesure du bloc Séance : valeur (répétitions, secondes ou mètres), charge et temps éventuels.

/** Genre d'un type de mesure de sport, d'après les exercices qui l'utilisent (le plus récent l'emporte). */
function kindsByType(data: Data): Record<string, ExerciseKind> {
  const out: Record<string, ExerciseKind> = {};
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
}

/** Totaux d'un exercice d'après ses séries. */
function summarize(typeId: string, name: string, kind: ExerciseKind, sets: Measure[]): ExerciseDone {
  const d: ExerciseDone = { typeId, name, kind, sets: sets.length, reps: 0, maxLoad: 0, volumeKg: 0, seconds: 0, meters: 0, pace: null };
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

/** Progression d'un exercice (type de mesure) : un point par jour où il a été fait. */
export function exerciseProgress(data: Data, typeId: string): ({ date: DayKey; best: number } & ExerciseDone)[] {
  const kind = kindsByType(data)[typeId];
  if (!kind) return [];
  const name = data.measureTypes.find((t) => t.id === typeId)?.name ?? "Exercice";
  return Object.keys(data.measures)
    .sort()
    .flatMap((date) => {
      const sets = data.measures[date].filter((m) => m.typeId === typeId);
      if (!sets.length) return [];
      // Meilleure série : la plus lourde en charge, sinon la plus grande valeur (reps, secondes, mètres).
      const best = Math.max(...sets.map((m) => (kind === "reps" && m.load ? m.load : m.value)));
      return [{ date, best, ...summarize(typeId, name, kind, sets) }];
    });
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
