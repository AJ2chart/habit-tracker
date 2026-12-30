import type { SQLiteDatabase } from 'expo-sqlite';

import { addedMonths, goalView, monthTasks, planChanges, planPrefix, stepSlotId, weighRuleId, WEIGH_TITLE, type Data, type DayKey, type Goal, type MonthTask, type GoalAnswer } from '@/logic';

import { addGoalStep, addRule, addSlot, saveGoal } from './actions';
import { newId } from './repo';
import { inTransaction } from './serial';

const addMonths = async (db: SQLiteDatabase, data: Data, tasks: MonthTask[], today: DayKey) => {
  for (const t of tasks) await addSlot(db, { date: t.date, start: '', end: '', untimed: true, title: t.title, habitId: null, kind: 'tache' }, data, today, false, t.id);
};

/** « C'est parti » de « Ton plan » (lot 62e1) : la réponse arrive dans le planning, tout ou rien. `step` : la première étape écrite. */
export async function applyGoalPlan(db: SQLiteDatabase, data: Data, goal: Goal, answer: GoalAnswer, step: string, today: DayKey) {
  await inTransaction(db, async () => {
    if (answer.do === 'date') await saveGoal(db, { ...goal, due: answer.due }, today, goal.id);
    if (answer.do === 'mois') await addMonths(db, data, monthTasks(data, goalView(data, goal, today), today, answer.day), today);
    if (answer.do === 'pesee') await addRule(db, { title: WEIGH_TITLE, start: '', end: '', untimed: true, habitId: null, kind: 'tache', type: 'custom', days: [answer.weekday], from: today, until: goal.due && goal.due >= today ? goal.due : null }, weighRuleId(goal.id, newId()));
    if (answer.do === 'etape') {
      const title = step.replace(/\s+/g, ' ').trim();
      const known = goal.steps.find((s) => !s.doneOn && s.title.toLowerCase() === title.toLowerCase());
      const id = known?.id ?? (await addGoalStep(db, goal.id, title));
      await addSlot(db, { date: answer.date, start: answer.start, end: answer.end, title, habitId: null, kind: 'tache' }, data, today, false, stepSlotId(goal.id, id, answer.date));
    }
  });
}

/** Objectif modifié dans sa fiche : mois ajoutés au bout, et répétition jusqu'à la nouvelle date. */
export async function extendGoalPlan(db: SQLiteDatabase, data: Data, goal: Goal, today: DayKey) {
  await inTransaction(db, async () => {
    await addMonths(db, data, addedMonths(data, goal, today), today);
    await db.runAsync('UPDATE recurring_rules SET until_date = ? WHERE id LIKE ? AND (until_date IS NULL OR until_date >= ?)', goal.due, `${planPrefix(goal.id)}%`, today);
  });
}

/** Tables qui peuvent changer le montant d'un mois ; `*` : tout, `jour` : un nouveau jour. */
const WATCHED = ['star_goals', 'goal_amounts', 'jour', '*'];

/** Remet les tâches d'épargne à venir d'accord avec le montant du mois. */
export async function syncGoalPlans(db: SQLiteDatabase, data: Data, today: DayKey, changed: Set<string>) {
  if (!WATCHED.some((t) => changed.has(t))) return;
  const list = planChanges(data, today);
  if (!list.length) return;
  await inTransaction(db, async () => {
    for (const x of list) await db.runAsync("UPDATE slots SET title = ?, skipped = ?, updated_at = datetime('now') WHERE id = ? AND done = 0", x.title, x.skipped ? 1 : 0, x.id);
  });
}
