import type { SQLiteDatabase } from 'expo-sqlite';

import { parseAnswers, readPlan } from '@/logic';
import type {
  BlockKind,
  Category,
  Data,
  DayOffKind,
  Measure,
  MeasureKind,
  Energy,
  Goal,
  Habit,
  Exercise,
  ExerciseKind,
  Program,
  Plan,
  Workout,
  JournalEntry,
  Mood,
  MorningEntry,
  PriorityKept,
  DayNote,
  RecurringRule,
  SleepEntry,
  Slot,
  WeeklyReview,
} from '@/logic';

/** Identifiant unique, sans dépendance native. */
export const newId = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);

type HabitRow = { id: string; name: string; per_week: number; archived: number };
type CheckRow = { habit_id: string; date: string };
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
  carried: number;
};
type JournalRow = { date: string; mood: number | null; energy: number | null; text: string };
type GoalRow = {
  id: string;
  level: Goal['level'];
  parent_id: string | null;
  title: string;
  kind: Goal['kind'];
  habit_id: string | null;
  current: number;
  target: number;
  unit: string;
  step: number;
  period_start: string;
  end_date: string | null;
};
type SleepRow = { date: string; bed_time: string; wake_time: string; quality: number | null; awakenings: number | null };
type MorningRow = { date: string; mood: number | null; energy: number | null; note: string; answers: string; priority_kept: number | null; priority_slot: string | null };
type NoteRow = { id: string; date: string; time: string; text: string };
type PlanRow = { date: string; validated_at: string };
type ReviewRow = { week_start: string; good: string; hard: string; change: string };
type DayOffRow = { date: string; kind: DayOffKind };
type MeasureTypeRow = { id: string; name: string; unit: string; kind: MeasureKind; archived: number };
type CategoryRow = { id: string; name: string; color: string; position: number; archived: number };
type ProgramRow = { id: string; name: string; archived: number; source_id: string | null; plan_id: string | null };
type ExerciseRow = {
  id: string;
  program_id: string;
  name: string;
  kind: ExerciseKind;
  sets: number;
  target: number;
  rest_sec: number;
  measure_type_id: string | null;
  load: number | null;
  note: string;
  intervals: string | null;
};
type MeasureRow = { id: string; date: string; type_id: string; value: number; time: string; slot_id: string | null; load: number | null; seconds: number | null };
type WorkoutRow = { id: string; slot_id: string; date: string; program_id: string | null; plan_id: string | null; duration_sec: number | null; rpe: number | null };
type PlanImportRow = { id: string; name: string; weeks: number; start_date: string; removed: number };

/** Liste d'identifiants enregistrée en JSON ; un contenu abîmé donne une liste vide. */
export function parseIds(raw: string | null | undefined): string[] {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Charge toutes les données nécessaires aux calculs. */
export async function loadData(db: SQLiteDatabase): Promise<Data> {
  const [habits, checks, rules, slots, journal, goals, reviews, sleep, morning, plans, notes, daysOff, measureTypes, measures, programs, exercises, categories, workouts, imports] = await Promise.all([
    db.getAllAsync<HabitRow>('SELECT id, name, per_week, archived FROM habits ORDER BY created_at'),
    db.getAllAsync<CheckRow>('SELECT habit_id, date FROM habit_checks'),
    db.getAllAsync<RuleRow>('SELECT * FROM recurring_rules'),
    db.getAllAsync<SlotRow>('SELECT * FROM slots ORDER BY date, untimed DESC, start_time'),
    db.getAllAsync<JournalRow>('SELECT date, mood, energy, text FROM journal_entries'),
    db.getAllAsync<GoalRow>('SELECT * FROM goals WHERE archived = 0 ORDER BY created_at'),
    db.getAllAsync<ReviewRow>('SELECT week_start, good, hard, change FROM weekly_reviews'),
    db.getAllAsync<SleepRow>('SELECT date, bed_time, wake_time, quality, awakenings FROM sleep_entries'),
    db.getAllAsync<MorningRow>('SELECT date, mood, energy, note, answers, priority_kept, priority_slot FROM morning_entries'),
    db.getAllAsync<PlanRow>('SELECT date, validated_at FROM day_plans'),
    db.getAllAsync<NoteRow>('SELECT id, date, time, text FROM day_notes ORDER BY date, time, created_at'),
    db.getAllAsync<DayOffRow>('SELECT date, kind FROM days_off'),
    db.getAllAsync<MeasureTypeRow>('SELECT id, name, unit, kind, archived FROM measure_types ORDER BY created_at, rowid'),
    db.getAllAsync<MeasureRow>('SELECT id, date, type_id, value, time, slot_id, load, seconds FROM measures ORDER BY date, time, created_at, rowid'),
    db.getAllAsync<ProgramRow>('SELECT id, name, archived, source_id, plan_id FROM programs ORDER BY created_at, rowid'),
    db.getAllAsync<ExerciseRow>(
      'SELECT id, program_id, name, kind, sets, target, rest_sec, measure_type_id, load, note, intervals FROM program_exercises ORDER BY program_id, position, rowid',
    ),
    db.getAllAsync<CategoryRow>('SELECT id, name, color, position, archived FROM categories ORDER BY position, created_at, rowid'),
    db.getAllAsync<WorkoutRow>('SELECT id, slot_id, date, program_id, plan_id, duration_sec, rpe FROM workouts ORDER BY date, created_at, rowid'),
    db.getAllAsync<PlanImportRow>('SELECT id, name, weeks, start_date, removed FROM program_plans ORDER BY created_at, rowid'),
  ]);

  const data: Data = {
    habits: [],
    checks: {},
    rules: [],
    slots: {},
    journal: {},
    goals: [],
    reviews: {},
    sleep: {},
    morning: {},
    plans: {},
    notes: {},
    daysOff: {},
    measureTypes: [],
    measures: {},
    skipped: {},
    programs: [],
    categories: [],
    workouts: [],
    imports: [],
  };

  data.habits = habits.map(
    (h): Habit => ({ id: h.id, name: h.name, perWeek: h.per_week, archived: h.archived === 1 }),
  );
  for (const c of checks) (data.checks[c.date] ??= []).push(c.habit_id);
  data.rules = rules.map(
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
      kind: r.kind,
      untimed: r.untimed === 1,
      reminderMin: r.reminder_min,
      work: r.work === 1,
      measureIds: parseIds(r.measure_ids),
      programId: r.program_id,
      categoryId: r.category_id,
      note: r.note,
    }),
  );
  for (const s of slots)
    (s.skipped === 1 ? (data.skipped[s.date] ??= []) : (data.slots[s.date] ??= [])).push({
      id: s.id,
      date: s.date,
      start: s.start_time,
      end: s.end_time,
      title: s.title,
      habitId: s.habit_id,
      ruleId: s.rule_id,
      done: s.done === 1,
      note: s.note,
      kind: s.kind,
      untimed: s.untimed === 1,
      reminderMin: s.reminder_min,
      measureIds: parseIds(s.measure_ids),
      programId: s.program_id,
      categoryId: s.category_id,
      carried: s.carried,
      ...(s.skipped === 1 ? { skipped: true } : {}),
    } satisfies Slot);
  for (const j of journal)
    data.journal[j.date] = {
      date: j.date,
      mood: j.mood as Mood | null,
      energy: j.energy as Energy | null,
      text: j.text,
    } satisfies JournalEntry;
  data.goals = goals.map(
    (g): Goal => ({
      id: g.id,
      level: g.level,
      parentId: g.parent_id,
      title: g.title,
      kind: g.kind,
      habitId: g.habit_id,
      current: g.current,
      target: g.target,
      unit: g.unit,
      step: g.step,
      periodStart: g.period_start,
      endDate: g.end_date,
    }),
  );
  for (const r of reviews)
    data.reviews[r.week_start] = {
      weekStart: r.week_start,
      good: r.good,
      hard: r.hard,
      change: r.change,
    } satisfies WeeklyReview;

  for (const n of sleep)
    data.sleep[n.date] = {
      date: n.date,
      bed: n.bed_time,
      wake: n.wake_time,
      quality: n.quality as SleepEntry['quality'],
      awakenings: n.awakenings,
    };

  for (const m of morning)
    data.morning[m.date] = {
      date: m.date,
      mood: m.mood as Mood | null,
      energy: m.energy as Energy | null,
      note: m.note,
      answers: parseAnswers(m.answers),
      priorityKept: m.priority_kept as PriorityKept | null,
      prioritySlot: m.priority_slot ?? null,
    } satisfies MorningEntry;
  for (const p of plans) data.plans[p.date] = p.validated_at;
  for (const n of notes) (data.notes[n.date] ??= []).push(n satisfies DayNote);
  for (const d of daysOff) data.daysOff[d.date] = d.kind;
  data.measureTypes = measureTypes.map((m) => ({ id: m.id, name: m.name, unit: m.unit, kind: m.kind, archived: m.archived === 1 }));
  for (const m of measures)
    (data.measures[m.date] ??= []).push({
      id: m.id,
      date: m.date,
      typeId: m.type_id,
      value: m.value,
      time: m.time,
      slotId: m.slot_id,
      load: m.load,
      seconds: m.seconds,
    } satisfies Measure);

  const byProgram: Record<string, Exercise[]> = {};
  for (const e of exercises)
    (byProgram[e.program_id] ??= []).push({
      id: e.id,
      name: e.name,
      kind: e.kind,
      sets: e.sets,
      target: e.target,
      restSec: e.rest_sec,
      measureTypeId: e.measure_type_id,
      load: e.load,
      note: e.note,
      intervals: readPlan(e.intervals),
    });
  data.programs = programs.map(
    (p): Program => ({ id: p.id, name: p.name, archived: p.archived === 1, exercises: byProgram[p.id] ?? [], sourceId: p.source_id, planId: p.plan_id }),
  );
  data.workouts = workouts.map(
    (w): Workout => ({ id: w.id, slotId: w.slot_id, date: w.date, programId: w.program_id, planId: w.plan_id, durationSec: w.duration_sec, rpe: w.rpe }),
  );
  data.imports = imports.map((p): Plan => ({ id: p.id, name: p.name, weeks: p.weeks, start: p.start_date, removed: p.removed === 1 }));

  data.categories = categories.map((c): Category => ({ id: c.id, name: c.name, color: c.color, position: c.position, archived: c.archived === 1 }));

  return data;
}
