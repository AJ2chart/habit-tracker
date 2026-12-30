import type { SQLiteDatabase } from 'expo-sqlite';

import { asExerciseType, parseAnswers, readPlan, toKey } from '@/logic';

import { parseWeeks } from './deload';
import type {
  BlockKind,
  Category,
  Cause,
  Data,
  DayOffKind,
  Measure,
  MeasureKind,
  Energy,
  Goal,
  Habit,
  Exercise,
  ExerciseKind,
  PlannedExercise,
  Program,
  Plan,
  Workout,
  JournalEntry,
  Mood,
  MorningEntry,
  PriorityKept,
  DayNote,
  NotepadNote,
  RecurringRule,
  RoutineDayStep,
  SleepEntry,
  Slot,
  WeeklyReview,
  WeekTask,
} from '@/logic';

/** Identifiant unique, sans dépendance native. */
export const newId = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);

type HabitRow = {
  id: string;
  name: string;
  per_week: number;
  archived: number;
  created_at: string;
  after_what: string;
  ramp_from: number | null;
  ramp_to: number | null;
  unit: string;
  path_from: string | null;
  anchored: number;
  pauses: string;
};
/** Jours d'arrêt d'une habitude (base v28) ; '' = jamais arrêtée. */
export const parsePauses = (s: string): NonNullable<Habit['pauses']> => (s ? (JSON.parse(s) as NonNullable<Habit['pauses']>) : []);
type CheckRow = { habit_id: string; date: string; at: string | null };
type RuleRow = {
  id: string;
  title: string;
  start_time: string;
  end_time: string;
  habit_id: string | null;
  type: RecurringRule['type'];
  days: string;
  from_date: string;
  until_date: string | null;
  kind: BlockKind;
  untimed: number;
  reminder_min: number | null;
  work: number;
  measure_ids: string;
  program_id: string | null;
  category_id: string | null;
  practice: string | null;
  note: string;
};
type SlotRow = {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  title: string;
  habit_id: string | null;
  rule_id: string | null;
  done: number;
  note: string;
  kind: BlockKind;
  untimed: number;
  reminder_min: number | null;
  skipped: number;
  measure_ids: string;
  program_id: string | null;
  category_id: string | null;
  practice: string | null;
  carried: number;
  carried_from: string | null;
  placed: number;
  origin: string | null;
  postponed: number;
  copy_of: string | null;
  copied: number;
  plan_id: string | null;
  deload: number;
  routine_step: string | null;
};
type NotepadRow = { id: string; icon: string | null; title: string; body: string; pinned: number; created_at: string; updated_at: string };
type JournalRow = { date: string; mood: number | null; energy: number | null; text: string };
type GoalRow = { id: string; title: string; area: string; target: number | null; start: number | null; unit: string; due: string | null; type_id: string | null; habit_id: string | null; habit_from: string | null; created_on: string };
type GoalStepRow = { id: string; goal_id: string; title: string; done_on: string | null };
type GoalAmountRow = { id: string; goal_id: string; date: string; amount: number };
type SleepRow = { date: string; bed_time: string; wake_time: string; quality: number | null; awakenings: number | null };
type MorningRow = { date: string; mood: number | null; energy: number | null; note: string; answers: string; priority_kept: number | null; priority_slot: string | null };
type NoteRow = { id: string; date: string; time: string; text: string };
type PlanRow = { date: string; validated_at: string };
type ReviewRow = { week_start: string; good: string; hard: string; change: string };

/** Type d'un bloc lu en base : un ancien type (TSSR, Routine) se lit comme une tâche (lot 15, base v14). */
const asKind = (k: string): BlockKind => (k === 'rdv' || k === 'seance' ? k : 'tache');
type DayOffRow = { date: string; kind: DayOffKind };
type MeasureTypeRow = { id: string; name: string; unit: string; kind: MeasureKind; archived: number; merged_into: string | null; can_undo: number; exercise_type: string | null; retex: string };
type CategoryRow = { id: string; name: string; color: string; position: number; archived: number };
type ProgramRow = { id: string; name: string; archived: number; source_id: string | null; plan_id: string | null };
type ExerciseRow = {
  id: string;
  program_id: string;
  name: string;
  kind: ExerciseKind;
  sets: number; sets_by_hand: number | null;
  target: number;
  rest_sec: number;
  measure_type_id: string | null;
  load: number | null;
  load_set: string | null;
  note: string;
  intervals: string | null;
};
type MeasureRow = { id: string; date: string; type_id: string; value: number; time: string; slot_id: string | null; load: number | null; seconds: number | null };
type WorkoutRow = { id: string; slot_id: string; date: string; program_id: string | null; plan_id: string | null; duration_sec: number | null; rpe: number | null; note: string | null; rest_end_ms: number | null; rest_total_ms: number | null; planned: string | null };
type PlanImportRow = { id: string; name: string; weeks: number; start_date: string; removed: number; deload_weeks: string };

/** Liste d'identifiants enregistrée en JSON ; un contenu abîmé donne une liste vide. */
export function parseIds(raw: string | null | undefined): string[] {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Prévu gardé avec une séance, en JSON ; absent ou abîmé = inconnu. */
function parsePlanned(raw: string | null): PlannedExercise[] | null {
  try {
    const v: unknown = JSON.parse(raw ?? 'null');
    return Array.isArray(v) ? (v as PlannedExercise[]) : null;
  } catch {
    return null;
  }
}

/** Routine gardée avec un jour, en JSON ; absente ou abîmée = pas de routine ce jour-là. */
function parseDaySteps(raw: string): RoutineDayStep[] {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? (v as RoutineDayStep[]).filter((s) => typeof s?.id === 'string' && typeof s.label === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Données de l'appli, par parties : chaque partie vient de sa table (les programmes, de deux tables). Après une
 * écriture, seules les parties dont une table a changé sont relues (`loadChanged`) ; le reste est gardé tel quel.
 */
type Part = { tables: string[]; load: (db: SQLiteDatabase) => Promise<Partial<Data>> };

const PARTS: Part[] = [
  {
    tables: ['habits'],
    load: async (db) => ({
      habits: (await db.getAllAsync<HabitRow>('SELECT * FROM habits ORDER BY created_at')).map(
        // created_at est écrit par SQLite en temps universel (« 2026-12-23 22:30:00 ») : ramené au jour du téléphone.
        (h): Habit => ({
          id: h.id,
          name: h.name,
          perWeek: h.per_week,
          archived: h.archived === 1,
          createdOn: toKey(new Date(`${h.created_at.replace(' ', 'T')}Z`)),
          after: h.after_what,
          ramp: h.ramp_from && h.ramp_to ? { from: h.ramp_from, to: h.ramp_to, unit: h.unit } : null,
          pathFrom: h.path_from,
          anchored: h.anchored === 1,
          pauses: parsePauses(h.pauses),
        }),
      ),
    }),
  },
  {
    tables: ['habit_checks'],
    load: async (db) => {
      const checks: Data['checks'] = {};
      const checkTimes: Data['checkTimes'] = {};
      for (const c of await db.getAllAsync<CheckRow>('SELECT habit_id, date, at FROM habit_checks')) {
        (checks[c.date] ??= []).push(c.habit_id);
        if (c.at) (checkTimes[c.date] ??= {})[c.habit_id] = c.at;
      }
      return { checks, checkTimes };
    },
  },
  {
    tables: ['habit_fails'],
    load: async (db) => {
      const fails: Data['fails'] = {};
      for (const f of await db.getAllAsync<{ habit_id: string; date: string }>('SELECT habit_id, date FROM habit_fails')) (fails[f.date] ??= []).push(f.habit_id);
      return { fails };
    },
  },
  {
    tables: ['session_fails'],
    load: async (db) => {
      const sessionFails: Data['sessionFails'] = {};
      for (const f of await db.getAllAsync<{ slot_id: string; date: string }>('SELECT slot_id, date FROM session_fails')) (sessionFails[f.date] ??= []).push(f.slot_id);
      return { sessionFails };
    },
  },
  {
    tables: ['causes'],
    load: async (db) => ({
      causes: (await db.getAllAsync<{ id: string; name: string; position: number; settled_on: string | null }>('SELECT id, name, position, settled_on FROM causes ORDER BY position')).map(
        (x): Cause => ({ id: x.id, name: x.name, position: x.position, settledOn: x.settled_on }),
      ),
    }),
  },
  {
    tables: ['fail_causes'],
    load: async (db) => {
      const failCauses: Data['failCauses'] = {};
      for (const f of await db.getAllAsync<{ date: string; target_id: string; cause_id: string }>('SELECT date, target_id, cause_id FROM fail_causes'))
        ((failCauses[f.date] ??= {})[f.target_id] ??= []).push(f.cause_id);
      return { failCauses };
    },
  },
  {
    tables: ['recurring_rules'],
    load: async (db) => ({
      rules: (await db.getAllAsync<RuleRow>('SELECT * FROM recurring_rules')).map(
        (r): RecurringRule => ({
          id: r.id,
          title: r.title,
          start: r.start_time,
          end: r.end_time,
          habitId: r.habit_id,
          type: r.type,
          days: JSON.parse(r.days) as number[],
          from: r.from_date,
          until: r.until_date,
          kind: asKind(r.kind),
          untimed: r.untimed === 1,
          reminderMin: r.reminder_min,
          work: r.work === 1,
          measureIds: parseIds(r.measure_ids),
          programId: r.program_id,
          categoryId: r.category_id,
          practice: r.practice ?? null,
          note: r.note,
        }),
      ),
    }),
  },
  {
    tables: ['slots'],
    load: async (db) => {
      const slots: Data['slots'] = {};
      const skipped: Data['skipped'] = {};
      for (const s of await db.getAllAsync<SlotRow>('SELECT * FROM slots ORDER BY date, untimed DESC, start_time'))
        (s.skipped === 1 ? (skipped[s.date] ??= []) : (slots[s.date] ??= [])).push({
          id: s.id,
          date: s.date,
          start: s.start_time,
          end: s.end_time,
          title: s.title,
          habitId: s.habit_id,
          ruleId: s.rule_id,
          done: s.done === 1,
          note: s.note,
          kind: asKind(s.kind),
          untimed: s.untimed === 1,
          reminderMin: s.reminder_min,
          measureIds: parseIds(s.measure_ids),
          programId: s.program_id,
          categoryId: s.category_id,
          practice: s.practice ?? null,
          carried: s.carried,
          ...(s.carried_from ? { carriedFrom: s.carried_from } : {}),
          ...(s.placed === 1 ? { placed: true } : {}),
          ...(s.origin ? { origin: s.origin } : {}),
          ...(s.postponed ? { postponed: s.postponed } : {}),
          ...(s.copy_of ? { copyOf: s.copy_of } : {}),
          ...(s.copied === 1 ? { copied: true } : {}),
          ...(s.plan_id ? { planId: s.plan_id } : {}),
          ...(s.deload === 1 ? { deload: true } : {}),
          ...(s.routine_step ? { routineStep: s.routine_step } : {}),
          ...(s.skipped === 1 ? { skipped: true } : {}),
        } satisfies Slot);
      return { slots, skipped };
    },
  },
  {
    tables: ['journal_entries'],
    load: async (db) => {
      const journal: Data['journal'] = {};
      for (const j of await db.getAllAsync<JournalRow>('SELECT date, mood, energy, text FROM journal_entries'))
        journal[j.date] = { date: j.date, mood: j.mood as Mood | null, energy: j.energy as Energy | null, text: j.text } satisfies JournalEntry;
      return { journal };
    },
  },
  {
    tables: ['star_goals', 'goal_steps', 'goal_amounts'],
    load: async (db) => {
      const [goals, steps, amounts] = await Promise.all([
        db.getAllAsync<GoalRow>('SELECT id, title, area, target, start, unit, due, type_id, habit_id, habit_from, created_on FROM star_goals WHERE archived = 0 ORDER BY created_at, rowid'),
        db.getAllAsync<GoalStepRow>('SELECT id, goal_id, title, done_on FROM goal_steps ORDER BY created_at, rowid'),
        db.getAllAsync<GoalAmountRow>('SELECT id, goal_id, date, amount FROM goal_amounts ORDER BY date, created_at, rowid'),
      ]);
      return {
        goals: goals.map(
          (g): Goal => ({
            id: g.id,
            title: g.title,
            area: g.area,
            target: g.target,
            start: g.start,
            unit: g.unit,
            due: g.due,
            typeId: g.type_id,
            habitId: g.habit_id,
            habitFrom: g.habit_from,
            createdOn: g.created_on,
            steps: steps.filter((s) => s.goal_id === g.id).map((s) => ({ id: s.id, title: s.title, doneOn: s.done_on })),
            amounts: amounts.filter((a) => a.goal_id === g.id).map((a) => ({ id: a.id, date: a.date, amount: a.amount })),
          }),
        ),
      };
    },
  },
  {
    tables: ['weekly_reviews'],
    load: async (db) => {
      const reviews: Data['reviews'] = {};
      for (const r of await db.getAllAsync<ReviewRow>('SELECT week_start, good, hard, change FROM weekly_reviews'))
        reviews[r.week_start] = { weekStart: r.week_start, good: r.good, hard: r.hard, change: r.change } satisfies WeeklyReview;
      return { reviews };
    },
  },
  {
    tables: ['week_tasks'],
    load: async (db) => ({ weekTasks: await db.getAllAsync<WeekTask>('SELECT id, week, title FROM week_tasks ORDER BY created_at, rowid') }),
  },
  {
    tables: ['sleep_entries'],
    load: async (db) => {
      const sleep: Data['sleep'] = {};
      for (const n of await db.getAllAsync<SleepRow>('SELECT date, bed_time, wake_time, quality, awakenings FROM sleep_entries'))
        sleep[n.date] = { date: n.date, bed: n.bed_time, wake: n.wake_time, quality: n.quality as SleepEntry['quality'], awakenings: n.awakenings };
      return { sleep };
    },
  },
  {
    tables: ['morning_entries'],
    load: async (db) => {
      const morning: Data['morning'] = {};
      for (const m of await db.getAllAsync<MorningRow>('SELECT date, mood, energy, note, answers, priority_kept, priority_slot FROM morning_entries'))
        morning[m.date] = {
          date: m.date,
          mood: m.mood as Mood | null,
          energy: m.energy as Energy | null,
          note: m.note,
          answers: parseAnswers(m.answers),
          priorityKept: m.priority_kept as PriorityKept | null,
          prioritySlot: m.priority_slot ?? null,
        } satisfies MorningEntry;
      return { morning };
    },
  },
  {
    tables: ['day_plans'],
    load: async (db) => {
      const plans: Data['plans'] = {};
      for (const p of await db.getAllAsync<PlanRow>('SELECT date, validated_at FROM day_plans')) plans[p.date] = p.validated_at;
      return { plans };
    },
  },
  {
    tables: ['day_notes'],
    load: async (db) => {
      const notes: Data['notes'] = {};
      for (const n of await db.getAllAsync<NoteRow>('SELECT id, date, time, text FROM day_notes ORDER BY date, time, created_at')) (notes[n.date] ??= []).push(n satisfies DayNote);
      return { notes };
    },
  },
  {
    tables: ['days_off'],
    load: async (db) => {
      const daysOff: Data['daysOff'] = {};
      for (const d of await db.getAllAsync<DayOffRow>('SELECT date, kind FROM days_off')) daysOff[d.date] = d.kind;
      return { daysOff };
    },
  },
  {
    tables: ['measure_types'],
    load: async (db) => ({
      measureTypes: (await db.getAllAsync<MeasureTypeRow>('SELECT id, name, unit, kind, archived, merged_into, merge_log IS NOT NULL AS can_undo, exercise_type, retex FROM measure_types ORDER BY created_at, rowid')).map((m) => ({
        id: m.id,
        name: m.name,
        unit: m.unit,
        kind: m.kind,
        archived: m.archived === 1,
        mergedInto: m.merged_into,
        canUndoMerge: m.can_undo === 1,
        exerciseType: asExerciseType(m.exercise_type),
        retex: m.retex,
      })),
    }),
  },
  {
    tables: ['measures'],
    load: async (db) => {
      const measures: Data['measures'] = {};
      for (const m of await db.getAllAsync<MeasureRow>('SELECT id, date, type_id, value, time, slot_id, load, seconds FROM measures ORDER BY date, time, created_at, rowid'))
        (measures[m.date] ??= []).push({
          id: m.id,
          date: m.date,
          typeId: m.type_id,
          value: m.value,
          time: m.time,
          slotId: m.slot_id,
          load: m.load,
          seconds: m.seconds,
        } satisfies Measure);
      return { measures };
    },
  },
  {
    tables: ['programs', 'program_exercises'],
    load: async (db) => {
      const [programs, exercises] = await Promise.all([
        db.getAllAsync<ProgramRow>('SELECT id, name, archived, source_id, plan_id FROM programs ORDER BY created_at, rowid'),
        db.getAllAsync<ExerciseRow>(
          'SELECT id, program_id, name, kind, sets, sets_by_hand, target, rest_sec, measure_type_id, load, load_set, note, intervals FROM program_exercises ORDER BY program_id, position, rowid',
        ),
      ]);
      const byProgram: Record<string, Exercise[]> = {};
      for (const e of exercises)
        (byProgram[e.program_id] ??= []).push({
          id: e.id,
          name: e.name,
          kind: e.kind,
          sets: e.sets,
          ...(e.sets_by_hand ? { setsByHand: e.sets_by_hand } : {}),
          target: e.target,
          restSec: e.rest_sec,
          measureTypeId: e.measure_type_id,
          load: e.load,
          ...(e.load_set ? { loadSet: e.load_set } : {}),
          note: e.note,
          intervals: readPlan(e.intervals),
        });
      return {
        programs: programs.map(
          (p): Program => ({ id: p.id, name: p.name, archived: p.archived === 1, exercises: byProgram[p.id] ?? [], sourceId: p.source_id, planId: p.plan_id }),
        ),
      };
    },
  },
  {
    tables: ['categories'],
    load: async (db) => ({
      categories: (await db.getAllAsync<CategoryRow>('SELECT id, name, color, position, archived FROM categories ORDER BY position, created_at, rowid')).map(
        (c): Category => ({ id: c.id, name: c.name, color: c.color, position: c.position, archived: c.archived === 1 }),
      ),
    }),
  },
  {
    tables: ['workouts'],
    load: async (db) => ({
      workouts: (await db.getAllAsync<WorkoutRow>('SELECT id, slot_id, date, program_id, plan_id, duration_sec, rpe, note, rest_end_ms, rest_total_ms, planned FROM workouts ORDER BY date, created_at, rowid')).map(
        (w): Workout => ({ id: w.id, slotId: w.slot_id, date: w.date, programId: w.program_id, planId: w.plan_id, durationSec: w.duration_sec, rpe: w.rpe, note: w.note, rest: w.rest_end_ms != null ? { endAt: w.rest_end_ms, totalMs: w.rest_total_ms ?? 0 } : null, planned: parsePlanned(w.planned) }),
      ),
    }),
  },
  {
    tables: ['program_plans'],
    load: async (db) => ({
      imports: (await db.getAllAsync<PlanImportRow>('SELECT id, name, weeks, start_date, removed, deload_weeks FROM program_plans ORDER BY created_at, rowid')).map(
        (p): Plan => ({ id: p.id, name: p.name, weeks: p.weeks, start: p.start_date, removed: p.removed === 1, deloadWeeks: parseWeeks(p.deload_weeks) }),
      ),
    }),
  },
  {
    tables: ['notepad_notes'],
    load: async (db) => ({
      notepad: (await db.getAllAsync<NotepadRow>('SELECT id, icon, title, body, pinned, created_at, updated_at FROM notepad_notes ORDER BY created_at, rowid')).map(
        (n): NotepadNote => ({ id: n.id, icon: n.icon, title: n.title, body: n.body, pinned: n.pinned === 1, createdAt: n.created_at, updatedAt: n.updated_at }),
      ),
    }),
  },
  {
    tables: ['routine_checks'],
    load: async (db) => {
      const routineChecks: Data['routineChecks'] = {};
      for (const r of await db.getAllAsync<{ date: string; step_id: string }>('SELECT date, step_id FROM routine_checks')) (routineChecks[r.date] ??= []).push(r.step_id);
      return { routineChecks };
    },
  },
  {
    tables: ['routine_days'],
    load: async (db) => {
      const routineDays: Data['routineDays'] = {};
      for (const r of await db.getAllAsync<{ date: string; steps: string }>('SELECT date, steps FROM routine_days')) {
        const steps = parseDaySteps(r.steps);
        if (steps.length) routineDays[r.date] = steps;
      }
      return { routineDays };
    },
  },
];

/** Tables lues par `loadData` (une écriture ailleurs, ex. réglages, ne change pas les données). */
export const DATA_TABLES = new Set(PARTS.flatMap((p) => p.tables));

/** Toutes les données de l'appli. */
export async function loadData(db: SQLiteDatabase): Promise<Data> {
  return Object.assign({}, ...(await Promise.all(PARTS.map((p) => p.load(db))))) as Data;
}

/**
 * Données après une écriture : seules les parties dont une table figure dans `changed` sont relues, le reste
 * vient de `prev`. Sans `prev`, ou `changed` contenant `*` (tout a pu changer) : tout est relu. Renvoie toujours
 * un nouvel objet, pour que les écrans qui relisent autre chose (réglages) au changement de données le fassent.
 */
export async function loadChanged(db: SQLiteDatabase, prev: Data | null, changed: Set<string>): Promise<Data> {
  if (!prev || changed.has('*')) return loadData(db);
  const parts = PARTS.filter((p) => p.tables.some((t) => changed.has(t)));
  return Object.assign({}, prev, ...(await Promise.all(parts.map((p) => p.load(db))))) as Data;
}
