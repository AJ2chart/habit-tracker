import type { SQLiteBindValue, SQLiteDatabase } from 'expo-sqlite';

import { inTransaction } from './serial';

type Row = Record<string, SQLiteBindValue>;
type Snapshot = Record<string, Map<SQLiteBindValue, Row>>;

/** Tout ce que retirer ou déplacer un bloc peut changer : lui, ses copies, sa répétition, les séances de son programme (deload), ses séries. */
async function snapshot(db: SQLiteDatabase, slot: { id: string; ruleId: string | null; planId?: string | null; copyOf?: string | null }, copyId: string | null): Promise<Snapshot> {
  const read = async (sql: string, ...params: SQLiteBindValue[]) => new Map((await db.getAllAsync<Row>(sql, ...params)).map((r) => [r.id, r]));
  return {
    slots: await read('SELECT * FROM slots WHERE id IN (?, ?) OR rule_id = ? OR plan_id = ? OR copy_of = ?', slot.id, copyId, slot.ruleId, slot.planId ?? null, slot.copyOf ?? slot.id),
    recurring_rules: await read('SELECT * FROM recurring_rules WHERE id = ?', slot.ruleId),
    measures: await read('SELECT * FROM measures WHERE slot_id = ?', slot.id),
    workouts: await read('SELECT * FROM workouts WHERE slot_id = ?', slot.id),
  };
}

/**
 * Fait `action` (qui renvoie l'identifiant du bloc créé, s'il y en a un) et renvoie de quoi l'annuler (lot 52). Seul ce
 * que l'action a changé est remis : ce qui est coché ou modifié entre-temps reste.
 */
export async function undoable(db: SQLiteDatabase, slot: { id: string; ruleId: string | null; planId?: string | null; copyOf?: string | null }, action: () => Promise<string | null | void>): Promise<() => Promise<void>> {
  const before = await snapshot(db, slot, null);
  const copyId = (await action()) ?? null;
  const after = await snapshot(db, slot, copyId);
  return () =>
    inTransaction(db, async () => {
      for (const table of Object.keys(before)) {
        for (const id of after[table].keys()) if (!before[table].has(id)) await db.runAsync(`DELETE FROM ${table} WHERE id = ?`, id);
        for (const [id, row] of before[table]) {
          const now = after[table].get(id);
          const cols = Object.keys(row).filter((k) => !now || now[k] !== row[k]);
          if (!cols.length) continue;
          const values = cols.map((k) => row[k]);
          if (now) await db.runAsync(`UPDATE ${table} SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...values, id);
          else await db.runAsync(`INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...values);
        }
      }
    });
}
