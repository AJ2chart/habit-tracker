import type { SQLiteDatabase } from 'expo-sqlite';

import { refreshDeload } from './deload';

/**
 * Lot 65a : une séance ajoutée à la main avec une séance du programme, à une date du programme, lui appartient (point,
 * compteur, nouvel écran). Ses séries ne changent pas. Jamais une répétition ni une étape de la routine du matin, ni un
 * programme retiré ; il dure jusqu'à la fin de sa dernière semaine, ou à sa dernière séance si elle a été repoussée après.
 * À appeler dans une transaction. `slotId` : cette séance seulement ; sans lui, toutes (migration v34, vieille sauvegarde).
 */
export async function joinPlan(db: SQLiteDatabase, slotId?: string) {
  const rows = await db.getAllAsync<{ id: string; plan: string }>(
    `SELECT s.id, p.id AS plan FROM slots s
       JOIN programs m ON m.id = s.program_id
       JOIN program_plans p ON p.id = m.plan_id
     WHERE s.plan_id IS NULL AND s.kind = 'seance' AND s.rule_id IS NULL AND s.routine_step IS NULL AND s.skipped = 0
       AND p.removed = 0 AND s.date >= p.start_date
       AND s.date <= MAX(date(p.start_date, '+' || (p.weeks * 7 - 1) || ' days'), COALESCE((SELECT MAX(x.date) FROM slots x WHERE x.plan_id = p.id AND x.skipped = 0), ''))
       AND (? IS NULL OR s.id = ?)`,
    slotId ?? null,
    slotId ?? null,
  );
  for (const r of rows) {
    await db.runAsync("UPDATE slots SET plan_id = ?, updated_at = datetime('now') WHERE id = ?", r.plan, r.id);
    await db.runAsync('UPDATE workouts SET plan_id = ? WHERE slot_id = ? AND plan_id IS NULL', r.plan, r.id);
  }
  for (const plan of new Set(rows.map((r) => r.plan))) await refreshDeload(db, plan);
}
