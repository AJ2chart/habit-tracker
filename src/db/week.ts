import type { SQLiteDatabase } from 'expo-sqlite';

import { deleteSlot, ensureOccurrences, moveSlot, setFailCause, setSessionState, setSlotDone, skipSlot } from '@/db/actions';
import { undoable } from '@/db/undo';
import { addDays, fromKey, isTask, pendingCopy, weekMove, type Data, type DayKey, type Slot, type WeekItem } from '@/logic';

type Back = () => Promise<void>;

/** Bloc d'une ligne de Semaine : une répétition pas encore créée ce jour-là l'est avant d'être déplacée, cochée ou ouverte. */
export async function weekSlot(db: SQLiteDatabase, data: Data, s: Slot): Promise<Slot> {
  if (!s.ruleId || data.slots[s.date]?.some((x) => x.id === s.id)) return s;
  await ensureOccurrences(db, data, s.date);
  const row = await db.getFirstAsync<{ id: string }>('SELECT id FROM slots WHERE rule_id = ? AND date = ?', s.ruleId, s.date);
  return row ? { ...s, id: row.id } : s;
}

/**
 * Met une activité au jour `to`, à la même heure (lot 63a). Ratée, elle le reste le jour prévu : une tâche y laisse son
 * original (lot 53) ; une séance ou un rendez-vous se déplace, et `carried_from` retient le jour. Ratée deux fois, le premier.
 */
export async function moveInWeek(db: SQLiteDatabase, data: Data, slot: Slot, to: DayKey, today: DayKey, now: string): Promise<Back> {
  const s = await weekSlot(db, data, slot);
  const how = weekMove(data, s, today, now);
  return undoable(db, s, async () => {
    const id = await moveSlot(db, s, { date: to, start: s.start, end: s.end, untimed: !!s.untimed }, how === 'copie', data, today);
    if (how === 'trace') await db.runAsync('UPDATE slots SET carried_from = CASE WHEN carried = 0 THEN ? ELSE carried_from END, carried = MAX(carried, 1) WHERE id = ?', s.date, s.id);
    return id;
  });
}

/** « C'était fait » : cochée au jour de la ligne. Une tâche reportée depuis y revient, ses autres jours manqués restent. */
export async function doneInWeek(db: SQLiteDatabase, data: Data, item: WeekItem): Promise<Back> {
  const s = await weekSlot(db, data, item.slot);
  const { day } = item;
  if (s.date !== day) {
    const from = s.carriedFrom ?? addDays(s.date, -(s.carried ?? 0));
    const days = Math.max(0, Math.round((fromKey(day).getTime() - fromKey(from).getTime()) / 86_400_000));
    return undoable(db, s, async () => {
      await db.runAsync("UPDATE slots SET date = ?, done = 1, carried = ?, carried_from = ?, updated_at = datetime('now') WHERE id = ?", day, days, days ? from : null, s.id);
    });
  }
  if (s.kind !== 'seance') return undoable(db, s, () => setSlotDone(db, s, true));
  // Un échec noté et ses causes s'effacent : « Annuler » les remet.
  const failed = !!data.sessionFails[day]?.includes(s.id);
  const causes = data.failCauses[day]?.[s.id] ?? [];
  await setSessionState(db, s, 'fait');
  return async () => {
    await setSessionState(db, s, failed ? 'echec' : null);
    for (const c of causes) await setFailCause(db, day, s.id, c, true);
  };
}

/** Supprime ce jour-là ; une tâche ratée part avec la copie qui l'attend, sinon elle reviendrait aussitôt. */
export async function removeInWeek(db: SQLiteDatabase, data: Data, slot: Slot): Promise<Back> {
  const s = await weekSlot(db, data, slot);
  return undoable(db, s, async () => {
    const copy = isTask(s) ? pendingCopy(data.slots, s) : undefined;
    await skipSlot(db, s);
    if (copy) await deleteSlot(db, copy.id);
  });
}
