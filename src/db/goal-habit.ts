import type { SQLiteDatabase } from 'expo-sqlite';

import { addDays, endAfter, habitRulePrefix, habitRules, stageChanges, type Data, type DayKey, type Goal, type ReadingPlan } from '@/logic';

import { addRule, writeHabit, writeRule } from './actions';
import { newId } from './repo';
import { inTransaction } from './serial';

const link = (db: SQLiteDatabase, goalId: string, habitId: string, from: DayKey) =>
  db.runAsync("UPDATE star_goals SET habit_id = ?, habit_from = ?, updated_at = datetime('now') WHERE id = ?", habitId, from, goalId);

const addActivity = (db: SQLiteDatabase, habitId: string, title: string, start: string, minutes: number, from: DayKey) =>
  addRule(db, { title, start, end: endAfter(start, minutes), habitId, kind: 'tache', type: 'daily', days: [], from }, `${habitRulePrefix(habitId)}${newId()}`);

/**
 * « C'est parti » d'un objectif de lecture (lot 62e2) : l'habitude, son activité de chaque jour à `start`, et le lien, tout
 * ou rien. Déjà planifiée, elle garde son activité. `stopId` : habitude arrêtée pour lui faire une place.
 */
export async function applyReadingPlan(db: SQLiteDatabase, data: Data, goal: Goal, plan: ReadingPlan, start: string, today: DayKey, stopId: string | null) {
  await inTransaction(db, async () => {
    const id = await writeHabit(db, plan.habit, today, stopId);
    const { name } = plan.habit.fields;
    const rules = habitRules(data, id, today);
    if (rules.length === 1) await writeRule(db, rules[0].id, { ...rules[0], title: name, start, end: endAfter(start, plan.minutes), untimed: false, type: 'daily', days: [] }, today);
    // Plusieurs activités (semaine, week-end) : leurs heures et leurs jours restent, seul le titre change.
    else for (const r of rules) await writeRule(db, r.id, { ...r, title: name }, today);
    if (!rules.length) await addActivity(db, id, name, start, plan.minutes, plan.first);
    await link(db, goal.id, id, plan.first);
  });
}

/** Un autre chiffre : relie une habitude, et la met chaque jour dans le planning à `start` si elle n'y est pas (« » : non). */
export async function linkHabit(db: SQLiteDatabase, data: Data, goal: Goal, habitId: string, start: string, now: string, today: DayKey) {
  await inTransaction(db, async () => {
    // Lue dans la base : elle vient peut-être d'être créée.
    const habit = await db.getFirstAsync<{ name: string; per_week: number }>('SELECT name, per_week FROM habits WHERE id = ?', habitId);
    const first = start && start < now ? addDays(today, 1) : today;
    const planned = habitRules(data, habitId, today).length > 0;
    if (habit && start && !planned && habit.per_week === 7) await addActivity(db, habitId, habit.name, start, 30, first);
    await link(db, goal.id, habitId, planned ? today : first);
  });
}

/** Tables qui peuvent changer le palier du jour, ou les blocs qui l'affichent ; `*` : tout, `jour` : un nouveau jour. */
const WATCHED = ['habits', 'habit_checks', 'slots', 'jour', '*'];

/** Remet les blocs répétés, d'aujourd'hui et à venir, au palier de leur habitude : « Lire 10 pages » après 22 jours faits. */
export async function syncStages(db: SQLiteDatabase, data: Data, today: DayKey, changed: Set<string>) {
  if (!WATCHED.some((t) => changed.has(t))) return;
  const list = stageChanges(data, today);
  if (!list.length) return;
  await inTransaction(db, async () => {
    for (const x of list) await db.runAsync("UPDATE slots SET title = ?, end_time = ?, updated_at = datetime('now') WHERE id = ? AND done = 0", x.title, x.end, x.id);
  });
}
