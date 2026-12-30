import type { SQLiteDatabase } from 'expo-sqlite';

import { addDays, planPrefix, type DayKey } from '@/logic';

/*
 * Ce qu'un plan d'objectif a mis dans le planning suit l'objectif (lot 62e1). Le lien est dans l'identifiant (`goal-plan.ts`) ;
 * une tâche ratée puis recopiée le garde par `copy_of`. Seul ce qui n'est pas fait bouge.
 */
const LINK = 'COALESCE(copy_of, id)';
const STEP = `${LINK} LIKE 'but:%:etape:' || ? || ':%'`;
const TOUCHED = "updated_at = datetime('now')";

/** Objectif retiré : ses tâches à venir sont mises de côté et sa répétition s'arrête ; remis, elles reviennent. */
export async function planFollowsGoal(db: SQLiteDatabase, goalId: string, removed: boolean, today: DayKey) {
  const mine = `${planPrefix(goalId)}%`;
  await db.runAsync(`UPDATE slots SET skipped = ?, ${TOUCHED} WHERE ${LINK} LIKE ? AND done = 0 AND copied = 0 AND date >= ? AND skipped = ?`, removed ? 1 : 0, mine, today, removed ? 0 : 1);
  const stopped = addDays(today, -1);
  if (removed) {
    await db.runAsync("DELETE FROM slots WHERE rule_id LIKE ? AND date >= ? AND done = 0 AND note = ''", mine, today);
    await db.runAsync(`UPDATE recurring_rules SET until_date = ?, ${TOUCHED} WHERE id LIKE ? AND (until_date IS NULL OR until_date >= ?)`, stopped, mine, today);
  } else {
    // Une étape déjà faite ne ramène pas sa tâche.
    await db.runAsync(`UPDATE slots SET skipped = 1, ${TOUCHED} WHERE ${LINK} LIKE ? AND done = 0 AND skipped = 0 AND EXISTS (SELECT 1 FROM goal_steps g WHERE g.goal_id = ? AND g.done_on IS NOT NULL AND COALESCE(slots.copy_of, slots.id) LIKE '%:etape:' || g.id || ':%')`, mine, goalId);
    await db.runAsync(`UPDATE recurring_rules SET until_date = (SELECT due FROM star_goals WHERE id = ?), ${TOUCHED} WHERE id LIKE ? AND until_date = ?`, goalId, mine, stopped);
  }
}

/** La tâche d'une étape cochée dans le planning coche l'étape, le jour de la tâche. */
export async function stepFollowsSlot(db: SQLiteDatabase, slot: { id: string; date: DayKey }, done: boolean) {
  await db.runAsync(`UPDATE goal_steps SET done_on = ? WHERE EXISTS (SELECT 1 FROM slots WHERE slots.id = ? AND COALESCE(slots.copy_of, slots.id) LIKE 'but:' || goal_steps.goal_id || ':etape:' || goal_steps.id || ':%')`, done ? slot.date : null, slot.id);
}

/** Étape cochée sur la page : sa tâche du jour est faite, celle d'un jour à venir n'a plus lieu d'être ; décochée, elles reviennent. */
export async function slotFollowsStep(db: SQLiteDatabase, stepId: string, day: DayKey | null) {
  if (day) {
    await db.runAsync(`UPDATE slots SET done = 1, ${TOUCHED} WHERE ${STEP} AND done = 0 AND copied = 0 AND date <= ?`, stepId, day);
    await db.runAsync(`UPDATE slots SET skipped = 1, ${TOUCHED} WHERE ${STEP} AND done = 0 AND date > ?`, stepId, day);
  } else {
    await db.runAsync(`UPDATE slots SET done = 0, ${TOUCHED} WHERE ${STEP} AND done = 1`, stepId);
    await db.runAsync(`UPDATE slots SET skipped = 0, ${TOUCHED} WHERE ${STEP} AND skipped = 1`, stepId);
  }
}

/** Étape retirée : sa tâche pas faite aussi. */
export const dropStepSlot = (db: SQLiteDatabase, stepId: string) => db.runAsync(`DELETE FROM slots WHERE ${STEP} AND done = 0 AND copied = 0`, stepId);
