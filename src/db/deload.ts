import type { SQLiteDatabase } from 'expo-sqlite';

import { addDays, deloadPairs, planWeekOf, type DayKey } from '@/logic';

// P3a : semaines deload d'un programme. À appeler dans une transaction.
// La semaine est notée sur le programme (`deload_weeks`) et recopiée sur chaque séance (`slots.deload`) tant qu'elle
// n'est ni faite ni commencée : passer une semaine en deload ne change jamais une séance déjà faite.

/** Séance encore modifiable : ni cochée, ni commencée. */
const NOT_STARTED = `done = 0 AND id NOT IN (SELECT slot_id FROM measures WHERE slot_id IS NOT NULL)
  AND id NOT IN (SELECT slot_id FROM workouts)`;

/** Numéros de semaine enregistrés en JSON ; un contenu abîmé donne une liste vide. */
export function parseWeeks(raw: string | null | undefined): number[] {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x) && x >= 1) : [];
  } catch {
    return [];
  }
}

export async function planDeloadWeeks(db: SQLiteDatabase, planId: string) {
  const row = await db.getFirstAsync<{ start_date: string; deload_weeks: string }>('SELECT start_date, deload_weeks FROM program_plans WHERE id = ?', planId);
  return row ? { start: row.start_date, weeks: parseWeeks(row.deload_weeks) } : null;
}

/** Ajoute ou retire des semaines deload, puis remet ses séances non commencées d'accord avec elles. */
export async function writeDeloadWeeks(db: SQLiteDatabase, planId: string, change: (weeks: number[]) => number[]) {
  const plan = await planDeloadWeeks(db, planId);
  if (!plan) throw new Error('Programme introuvable.');
  const weeks = [...new Set(change(plan.weeks))].sort((a, b) => a - b);
  await db.runAsync('UPDATE program_plans SET deload_weeks = ? WHERE id = ?', JSON.stringify(weeks), planId);
  await refreshDeload(db, planId);
}

/** Séances non commencées du programme : deload si leur semaine l'est (après un ajout, un déplacement, un import). */
export async function refreshDeload(db: SQLiteDatabase, planId: string) {
  const plan = await planDeloadWeeks(db, planId);
  if (!plan) return;
  await db.runAsync(`UPDATE slots SET deload = 0 WHERE plan_id = ? AND deload = 1 AND ${NOT_STARTED}`, planId);
  for (const w of plan.weeks) {
    const monday = addDays(plan.start, (w - 1) * 7);
    await db.runAsync(`UPDATE slots SET deload = 1 WHERE plan_id = ? AND date BETWEEN ? AND ? AND ${NOT_STARTED}`, planId, monday, addDays(monday, 6));
  }
}

/**
 * Range les modèles « deload » en double d'un modèle normal : archivés, leurs séances à venir non commencées passent
 * sur le modèle normal et leur semaine devient deload (une séance hors programme est marquée elle-même). Séances
 * faites, commencées ou passées, copies « juste aujourd'hui » et répétitions : inchangées. Sert à la migration v19,
 * à la restauration d'une sauvegarde plus ancienne et après un import (`planId` : ce programme seulement).
 */
export async function foldDeloadModels(db: SQLiteDatabase, today: DayKey, planId?: string) {
  const models = await db.getAllAsync<{ id: string; name: string; planId: string | null }>(
    'SELECT id, name, plan_id AS planId FROM programs WHERE archived = 0 AND source_id IS NULL ORDER BY created_at, rowid',
  );
  const weeks = new Map<string, Set<number>>();
  for (const { deload, normal } of deloadPairs(planId ? models.filter((m) => m.planId === planId) : models)) {
    const slots = await db.getAllAsync<{ date: string; plan_id: string | null; start_date: string | null }>(
      `SELECT s.date, s.plan_id, p.start_date FROM slots s LEFT JOIN program_plans p ON p.id = s.plan_id
       WHERE s.date >= ? AND s.done = 0 AND s.skipped = 0 AND s.program_id = ?
         AND s.id NOT IN (SELECT slot_id FROM measures WHERE slot_id IS NOT NULL) AND s.id NOT IN (SELECT slot_id FROM workouts)`,
      today,
      deload.id,
    );
    for (const s of slots)
      if (s.plan_id && s.start_date && s.date >= s.start_date) {
        if (!weeks.has(s.plan_id)) weeks.set(s.plan_id, new Set());
        weeks.get(s.plan_id)!.add(planWeekOf({ start: s.start_date }, s.date));
      }
    // Le titre suit le modèle, sauf s'il avait été changé à la main.
    await db.runAsync(
      `UPDATE slots SET program_id = ?, title = CASE WHEN trim(title) = ? THEN ? ELSE title END, deload = 1, updated_at = datetime('now')
       WHERE program_id = ? AND date >= ? AND rule_id IS NULL AND skipped = 0 AND ${NOT_STARTED}`,
      normal.id,
      deload.name.trim(),
      normal.name,
      deload.id,
      today,
    );
    await db.runAsync("UPDATE programs SET archived = 1, updated_at = datetime('now') WHERE id = ?", deload.id);
  }
  for (const [id, list] of weeks) await writeDeloadWeeks(db, id, (old) => [...old, ...list]);
}
