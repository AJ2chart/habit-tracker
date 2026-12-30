import type { SQLiteDatabase } from 'expo-sqlite';

import {
  addDays,
  causeKey,
  cleanCause,
  cleanRetex,
  exerciseKey,
  guessExerciseType,
  renameExerciseTo,
  datedSessions,
  EXERCISE_KINDS,
  EXERCISE_TYPES,
  FREE_SESSION,
  mondayOf,
  LOAD_TOUCHED,
  NOTE_MAX,
  nowHM,
  noteStampOf,
  parsePlan,
  planTotalSec,
  isChecked,
  isTask,
  originOf,
  pendingCopy,
  rescheduled,
  daySets,
  isDeloadSession,
  habitRulePrefix,
  plannedOccurrences,
  parseAnswers,
  slotNote,
  toKey,
  type HabitPlan,
  type BlockFields,
  type Data,
  type DayKey,
  type DayOffKind,
  type Energy,
  type Goal,
  type HabitState,
  type ExerciseKind,
  type ExerciseType,
  type MeasureKind,
  type Mood,
  type MoveTarget,
  type MorningItem,
  type RoutineDayStep,
  type PlannedExercise,
  type PriorityKept,
  type RecurringRule,
  type Slot,
  type WorkoutEdit,
  type ExerciseValue,
  type ImportedProgram,
  type Reimport,
  type SlotTime,
  type PlanSessionInput,
  CATEGORY_NAME_MAX,
} from '@/logic';

import { foldDeloadModels, refreshDeload, writeDeloadWeeks } from './deload';
import { dropStepSlot, planFollowsGoal, slotFollowsStep, stepFollowsSlot } from './goal-links';
import { joinPlan } from './plan-join';
import { freezePastSessions } from './merge';
import { newId, parsePauses } from './repo';
import { inTransaction, serial } from './serial';

/** Dans une transaction : l'échec n'en est plus un, ses causes non plus. */
const dropCauses = (db: SQLiteDatabase, date: DayKey, targetId: string) => db.runAsync('DELETE FROM fail_causes WHERE date = ? AND target_id = ?', date, targetId);

/**
 * Dans une transaction : note une habitude ce jour-là, faite, en échec ou pas notée (`null`) ; jamais deux états à la
 * fois, et les créneaux liés suivent. `at` : heure, si elle a été faite avec l'appli.
 */
async function markHabit(db: SQLiteDatabase, date: DayKey, habitId: string, state: HabitState, at: string | null) {
  if (state !== 'fait') await db.runAsync('DELETE FROM habit_checks WHERE habit_id = ? AND date = ?', habitId, date);
  if (state !== 'echec') await db.runAsync('DELETE FROM habit_fails WHERE habit_id = ? AND date = ?', habitId, date);
  // Déjà cochée : l'heure connue reste, sauf si l'appli en donne une nouvelle.
  if (state === 'fait')
    await db.runAsync('INSERT INTO habit_checks (habit_id, date, at) VALUES (?, ?, ?) ON CONFLICT(habit_id, date) DO UPDATE SET at = COALESCE(excluded.at, at)', habitId, date, at);
  if (state !== 'echec') await dropCauses(db, date, habitId);
  if (state === 'echec') await db.runAsync('INSERT OR IGNORE INTO habit_fails (habit_id, date) VALUES (?, ?)', habitId, date);
  await db.runAsync("UPDATE slots SET done = ?, updated_at = datetime('now') WHERE date = ? AND habit_id = ?", state === 'fait' ? 1 : 0, date, habitId);
}

/** Lot 45a1 : note une habitude ce jour-là (journal du soir). */
export async function setHabitState(db: SQLiteDatabase, date: DayKey, habitId: string, state: HabitState) {
  await inTransaction(db, () => markHabit(db, date, habitId, state, null));
}

/** Lot 45a2 : note une séance du jour (journal du soir) ; l'habitude liée suit. */
export async function setSessionState(db: SQLiteDatabase, slot: Pick<Slot, 'id' | 'date' | 'habitId'>, state: HabitState) {
  await inTransaction(db, async () => {
    await db.runAsync("UPDATE slots SET done = ?, updated_at = datetime('now') WHERE id = ?", state === 'fait' ? 1 : 0, slot.id);
    if (state === 'echec') await db.runAsync('INSERT OR IGNORE INTO session_fails (slot_id, date) VALUES (?, ?)', slot.id, slot.date);
    else {
      await db.runAsync('DELETE FROM session_fails WHERE slot_id = ? AND date = ?', slot.id, slot.date);
      await dropCauses(db, slot.date, slot.id);
    }
    if (slot.habitId) await markHabit(db, slot.date, slot.habitId, state, null);
  });
}

/** Lot 45a2 : choisit ou retire une cause d'un échec (`targetId` : l'habitude ou le bloc Séance). */
export async function setFailCause(db: SQLiteDatabase, date: DayKey, targetId: string, causeId: string, on: boolean) {
  await inTransaction(db, async () => {
    if (on) await db.runAsync('INSERT OR IGNORE INTO fail_causes (date, target_id, cause_id) VALUES (?, ?, ?)', date, targetId, causeId);
    else await db.runAsync('DELETE FROM fail_causes WHERE date = ? AND target_id = ? AND cause_id = ?', date, targetId, causeId);
  });
}

/** Écrit une cause et la choisit pour cet échec. Déjà connue, même réglée ou écrite autrement : elle revient, sans doublon. */
export async function addFailCause(db: SQLiteDatabase, date: DayKey, targetId: string, text: string): Promise<string | null> {
  const key = causeKey(text);
  if (!key) return null;
  let id = '';
  await inTransaction(db, async () => {
    const known = (await db.getAllAsync<{ id: string; name: string }>('SELECT id, name FROM causes')).find((x) => causeKey(x.name) === key);
    id = known?.id ?? newId();
    if (known) await db.runAsync('UPDATE causes SET settled_on = NULL WHERE id = ?', id);
    else await db.runAsync('INSERT INTO causes (id, name, position) VALUES (?, ?, (SELECT MIN(0, COALESCE(MIN(position), 0)) - 1 FROM causes))', id, cleanCause(text));
    await db.runAsync('INSERT OR IGNORE INTO fail_causes (date, target_id, cause_id) VALUES (?, ?, ?)', date, targetId, id);
  });
  return id;
}

/** Cause réglée : plus proposée le soir ; les échecs passés la gardent. */
export async function settleCause(db: SQLiteDatabase, id: string, today: DayKey) {
  await db.runAsync('UPDATE causes SET settled_on = ? WHERE id = ?', today, id);
}

/** Coche ou décoche une habitude ce jour-là ; décochée, elle n'est plus notée (ce n'est pas un échec). */
export const setHabitChecked = (db: SQLiteDatabase, date: DayKey, habitId: string, on: boolean) => setHabitState(db, date, habitId, on ? 'fait' : null);

/** Coche ou décoche un créneau ; s'il est lié à une habitude, l'habitude suit. */
export async function setSlotDone(
  db: SQLiteDatabase,
  slot: { id: string; date: DayKey; habitId: string | null },
  done: boolean,
) {
  if (slot.habitId) return setHabitChecked(db, slot.date, slot.habitId, done);
  await db.runAsync("UPDATE slots SET done = ?, updated_at = datetime('now') WHERE id = ?", done ? 1 : 0, slot.id);
  await stepFollowsSlot(db, slot, done);
  // Lot 53 : une tâche ratée cochée après coup était faite, sa copie n'a plus lieu d'être (décochée, `carryOverTasks` la refait).
  if (!done) return;
  await db.runAsync(
    'DELETE FROM slots WHERE id != ? AND done = 0 AND copied = 0 AND copy_of = (SELECT COALESCE(copy_of, id) FROM slots WHERE id = ?)',
    slot.id,
    slot.id,
  );
  await db.runAsync('UPDATE slots SET copied = 0 WHERE id = ? AND copied = 1', slot.id);
}

/** Heures enregistrées : vides pour un bloc sans heure. */
const times = (b: { start: string; end: string; untimed?: boolean }) => (b.untimed ? ['', ''] : [b.start, b.end]);
/** Mesures à noter, enregistrées en JSON (identifiants de types de mesure, sans doublon). */
const ids = (list: string[] | undefined) => JSON.stringify([...new Set(list ?? [])]);
const reminder = (m: number | null | undefined) => {
  if (m == null) return null;
  if (!Number.isInteger(m) || m < 0) throw new Error('Rappel invalide.');
  return m;
};

export async function addSlot(
  db: SQLiteDatabase,
  s: { date: DayKey; start: string; end: string; title: string; habitId: string | null; note?: string } & BlockFields,
  data: Data,
  today: DayKey = toKey(new Date()),
  /** Séance d'un programme : elle lui revient (lot 65a) ; false pour une copie, qui reste à part */
  join = true,
  id = newId(),
) {
  const done = s.habitId ? isChecked(data, s.date, s.habitId) : false;
  await db.runAsync(
    'INSERT INTO slots (id, date, start_time, end_time, title, habit_id, rule_id, done, kind, untimed, reminder_min, measure_ids, program_id, category_id, practice, note, placed) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    s.date,
    ...times(s),
    s.title,
    s.habitId,
    done ? 1 : 0,
    s.kind ?? 'tache',
    s.untimed ? 1 : 0,
    reminder(s.reminderMin),
    ids(s.measureIds),
    s.programId ?? null,
    s.categoryId ?? null,
    s.practice ?? null,
    s.note ?? '',
    s.date > today ? 1 : 0, // créée pour un autre jour : prévue exprès (lot 53)
  );
  if (join && s.programId) await inTransaction(db, () => joinPlan(db, id));
  return id;
}

export async function addRule(db: SQLiteDatabase, r: Omit<RecurringRule, 'id'>, id = newId()) {
  await db.runAsync(
    'INSERT INTO recurring_rules (id, title, start_time, end_time, habit_id, type, days, from_date, until_date, kind, untimed, reminder_min, work, measure_ids, program_id, category_id, practice, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    r.title,
    ...times(r),
    r.habitId,
    r.type,
    JSON.stringify(r.days),
    r.from,
    r.until ?? null,
    r.kind ?? 'tache',
    r.untimed ? 1 : 0,
    reminder(r.reminderMin),
    r.work ? 1 : 0,
    ids(r.measureIds),
    r.programId ?? null,
    r.categoryId ?? null,
    r.practice ?? null,
    r.note ?? '',
  );
  return id;
}

/** Crée les occurrences des tâches répétées qui manquent pour ce jour. Renvoie le nombre créé. */
export async function ensureOccurrences(db: SQLiteDatabase, data: Data, day: DayKey): Promise<number> {
  const missing = plannedOccurrences(data, day, newId);
  if (!missing.length) return 0;
  let added = 0;
  await inTransaction(db, async () => {
    for (const s of missing) {
      // Deux appels rapprochés avec des données pas encore relues créaient la même répétition deux fois
      // (« Lecture » en double) : on vérifie dans la base, dans la transaction, qu'elle n'existe pas déjà.
      if (await db.getFirstAsync('SELECT 1 FROM slots WHERE rule_id = ? AND date = ?', s.ruleId, s.date)) continue;
      added++;
      await db.runAsync(
        'INSERT INTO slots (id, date, start_time, end_time, title, habit_id, rule_id, done, kind, untimed, reminder_min, measure_ids, program_id, category_id, practice) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        s.id,
        s.date,
        s.start,
        s.end,
        s.title,
        s.habitId,
        s.ruleId,
        s.done ? 1 : 0,
        s.kind ?? 'tache',
        s.untimed ? 1 : 0,
        s.reminderMin ?? null,
        ids(s.measureIds),
        s.programId ?? null,
        s.categoryId ?? null,
        s.practice ?? null,
      );
    }
  });
  return added;
}

export async function saveSlotNote(db: SQLiteDatabase, slotId: string, note: string) {
  await db.runAsync("UPDATE slots SET note = ?, updated_at = datetime('now') WHERE id = ?", note, slotId);
}

/**
 * Modifie un bloc (éditeur, « cette occurrence ») : seuls les champs fournis changent.
 * Changer la date d'une occurrence d'un bloc répété la détache de la répétition, et laisse à sa
 * place d'origine une occurrence retirée, pour que la répétition ne la recrée pas.
 */
export async function updateSlotBlock(
  db: SQLiteDatabase,
  id: string,
  patch: BlockFields & { start?: string; end?: string; title?: string; date?: DayKey; habitId?: string | null; note?: string },
  today: DayKey = toKey(new Date()),
) {
  const has = (k: keyof typeof patch) => Object.prototype.hasOwnProperty.call(patch, k);
  if (patch.untimed === false && (!patch.start || !patch.end)) throw new Error('Heure de début et de fin attendues.');
  if (patch.title != null && !patch.title.trim()) throw new Error('Titre attendu.');
  const [start, end] = patch.untimed ? ['', ''] : [patch.start ?? null, patch.end ?? null];
  const rem = has('reminderMin') ? reminder(patch.reminderMin) : null;
  await inTransaction(db, async () => {
    const repeated = !!(await db.getFirstAsync('SELECT 1 FROM slots WHERE id = ? AND rule_id IS NOT NULL', id));
    if (patch.date) {
      const cur = await db.getFirstAsync<{ date: string; rule_id: string | null; title: string; carried: number; origin: string | null; placed: number; postponed: number }>(
        'SELECT date, rule_id, title, carried, origin, placed, postponed FROM slots WHERE id = ?',
        id,
      );
      if (cur && cur.date !== patch.date && cur.rule_id) {
        await db.runAsync(
          "INSERT INTO slots (id, date, start_time, end_time, title, habit_id, rule_id, done, skipped) VALUES (?, ?, '', '', ?, NULL, ?, 0, 1)",
          newId(),
          cur.date,
          cur.title,
          cur.rule_id,
        );
        await db.runAsync('UPDATE slots SET rule_id = NULL WHERE id = ?', id);
      }
      if (cur && cur.date !== patch.date) {
        // Lot 53 : déplacée, donc prévue exprès pour ce jour ; son retard compte toujours depuis le départ.
        const r = rescheduled({ ...cur, placed: cur.placed === 1 }, patch.date, today);
        await db.runAsync('UPDATE slots SET placed = 1, origin = ?, postponed = ? WHERE id = ?', r.origin, r.postponed, id);
        // Ce qui est déjà noté suit le bloc (lot 48d), sinon une séance commencée puis rattrapée perd ses séries. Pas finie :
        // son début ne compte plus, la durée irait d'un jour à l'autre.
        await db.runAsync('UPDATE measures SET date = ? WHERE slot_id = ?', patch.date, id);
        await db.runAsync('UPDATE workouts SET date = ?, started_ms = CASE WHEN duration_sec IS NULL THEN 0 ELSE started_ms END WHERE slot_id = ?', patch.date, id);
      }
    }
    await db.runAsync(
      `UPDATE slots SET kind = COALESCE(?, kind), untimed = COALESCE(?, untimed),
         start_time = CASE WHEN ? THEN ? ELSE start_time END, end_time = CASE WHEN ? THEN ? ELSE end_time END,
         reminder_min = CASE WHEN ? THEN ? ELSE reminder_min END, measure_ids = COALESCE(?, measure_ids),
         program_id = CASE WHEN ? THEN ? ELSE program_id END,
         category_id = CASE WHEN ? THEN ? ELSE category_id END,
         practice = CASE WHEN ? THEN ? ELSE practice END,
         habit_id = CASE WHEN ? THEN ? ELSE habit_id END,
         deload = CASE WHEN ? AND plan_id IS NULL AND program_id IS NOT ? THEN 0 ELSE deload END,
         title = COALESCE(?, title), date = COALESCE(?, date), note = COALESCE(?, note),
         updated_at = datetime('now') WHERE id = ?`,
      patch.kind ?? null,
      patch.untimed == null ? null : patch.untimed ? 1 : 0,
      start != null ? 1 : 0,
      start,
      end != null ? 1 : 0,
      end,
      has('reminderMin') ? 1 : 0,
      rem,
      patch.measureIds ? ids(patch.measureIds) : null,
      has('programId') ? 1 : 0,
      patch.programId ?? null,
      has('categoryId') ? 1 : 0,
      patch.categoryId ?? null,
      has('practice') ? 1 : 0,
      patch.practice ?? null,
      has('habitId') ? 1 : 0,
      patch.habitId ?? null,
      // Séance hors programme marquée deload (ancien modèle « deload ») : un autre modèle la remet à la normale.
      has('programId') ? 1 : 0,
      patch.programId ?? null,
      patch.title?.trim() ?? null,
      patch.date ?? null,
      patch.note ?? null,
      id,
    );
    // P3a : une séance de programme déplacée suit la semaine où elle arrive (deload ou non).
    if (patch.date) {
      const cur = await db.getFirstAsync<{ plan_id: string | null }>('SELECT plan_id FROM slots WHERE id = ?', id);
      if (cur?.plan_id) await refreshDeload(db, cur.plan_id);
    }
    // Lot 65a : une autre séance choisie, ou un autre jour. Sortie d'une répétition, elle reste hors programme.
    if (!repeated && (patch.programId || patch.date)) await joinPlan(db, id);
  });
}

/** Copie d'un bloc le même jour (bloc ponctuel, pas coché, sans report). Renvoie l'identifiant de la copie. */
export async function duplicateSlot(db: SQLiteDatabase, slot: Slot, data: Data, ruleNote = '', join = true) {
  return addSlot(
    db,
    {
      date: slot.date,
      start: slot.start,
      end: slot.end,
      title: slot.title,
      habitId: slot.habitId,
      kind: slot.kind,
      untimed: slot.untimed,
      reminderMin: slot.reminderMin,
      measureIds: slot.measureIds,
      programId: slot.programId,
      categoryId: slot.categoryId,
      practice: slot.practice,
      note: slot.note || ruleNote,
    },
    data,
    undefined,
    join,
  );
}

/**
 * Envoie un bloc à une autre place (appui long, lot 52). `copy` : il reste où il est et c'est une copie ponctuelle qui
 * part, hors programme mais avec la même semaine deload ; renvoie alors son identifiant. Sinon il est déplacé, et une
 * occurrence d'un bloc répété garde la description de sa répétition en la quittant. Une tâche ratée déjà copiée : c'est
 * sa copie qui est déplacée (lot 53).
 */
export async function moveSlot(db: SQLiteDatabase, slot: Slot, to: MoveTarget, copy: boolean, data: Data, today: DayKey = toKey(new Date())): Promise<string | null> {
  if (!copy) {
    await updateSlotBlock(db, slot.id, { ...to, ...(slot.ruleId && to.date !== slot.date ? { note: slotNote(data, slot) } : {}) }, today);
    return null;
  }
  const twin = pendingCopy(data.slots, slot);
  if (twin) {
    await updateSlotBlock(db, twin.id, { ...to }, today);
    return null;
  }
  const id = await duplicateSlot(db, { ...slot, ...to }, data, slotNote(data, slot), false);
  await linkCopy(db, id, slot, to.date, today);
  if (slot.deload) await markDeload(db, id);
  return id;
}

/** Lot 53 : la copie `id` d'une tâche ratée prend sa suite (retard, reports), et l'appli n'en fera pas d'autre. */
export async function linkCopy(db: SQLiteDatabase, id: string, slot: Slot, date: DayKey, today: DayKey) {
  if (!isTask(slot)) return;
  // Ratée, elle était prévue ce jour-là : une tâche à une heure l'est toujours.
  const r = rescheduled({ ...slot, placed: true }, date, today);
  await inTransaction(db, async () => {
    await db.runAsync('UPDATE slots SET placed = 1, origin = ?, postponed = ?, copy_of = ? WHERE id = ?', r.origin, r.postponed, slot.copyOf ?? slot.id, id);
    await db.runAsync('UPDATE slots SET copied = 1 WHERE id = ?', slot.id);
  });
}

/** Copie d'une séance en semaine deload : elle garde sa série de moins. */
export const markDeload = (db: SQLiteDatabase, slotId: string) => db.runAsync('UPDATE slots SET deload = 1 WHERE id = ?', slotId);

/**
 * Transforme un bloc ponctuel en bloc répété à partir de son jour : la répétition est créée et ce bloc
 * en devient l'occurrence du jour (pas de doublon, ses mesures et sa coche restent).
 */
export async function makeSlotRepeat(db: SQLiteDatabase, slotId: string, r: Omit<RecurringRule, 'id'>) {
  const ruleId = await addRule(db, r);
  await db.runAsync("UPDATE slots SET rule_id = ?, updated_at = datetime('now') WHERE id = ?", ruleId, slotId);
  return ruleId;
}

/** Arrête une répétition après ce jour : les occurrences suivantes non faites et sans description disparaissent, ce jour reste. */
export async function endRuleAfter(db: SQLiteDatabase, ruleId: string, day: DayKey) {
  await inTransaction(db, async () => {
    await clearFutureOccurrences(db, ruleId, addDays(day, 1));
    await db.runAsync("UPDATE recurring_rules SET until_date = ?, updated_at = datetime('now') WHERE id = ?", day, ruleId);
  });
}

/**
 * Report des tâches : chaque tâche sans heure, ponctuelle, non cochée d'un jour passé passe à `today`,
 * avec le nombre de jours de report. Seules les tâches datées d'après la mise à jour (réglage carry_from)
 * sont concernées. Lot 53 : une tâche à heure fixe ratée reste à sa place, et une copie sans heure arrive à `today` (une
 * seule, et seulement pour les jours à partir du réglage missed_from, posé au premier passage).
 * Renvoie le nombre de tâches reportées ou copiées.
 */
export async function carryOverTasks(db: SQLiteDatabase, today: DayKey): Promise<number> {
  return serial(async () => {
    const since = async (key: string) => {
      const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
      if (!row) await db.runAsync('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', key, today);
      return row?.value ?? today;
    };
    const [carryFrom, missedFrom] = [await since('carry_from'), await since('missed_from')];
    const r = await db.runAsync(
      `UPDATE slots SET carried_from = CASE WHEN carried = 0 THEN date ELSE COALESCE(carried_from, date(date, '-' || carried || ' days')) END,
         carried = carried + CAST(julianday(?) - julianday(date) AS INTEGER), date = ?, updated_at = datetime('now')
       WHERE date < ? AND date >= ? AND untimed = 1 AND rule_id IS NULL AND habit_id IS NULL AND done = 0 AND skipped = 0 AND kind = 'tache'`,
      today,
      today,
      today,
      carryFrom,
    );
    const missed = await db.getAllAsync<{ id: string; date: string; carried: number; origin: string | null }>(
      `SELECT id, date, carried, origin FROM slots
       WHERE date < ? AND date >= ? AND untimed = 0 AND rule_id IS NULL AND habit_id IS NULL AND routine_step IS NULL AND done = 0 AND skipped = 0 AND copied = 0 AND kind = 'tache'`,
      today,
      missedFrom,
    );
    for (const m of missed) {
      const next = addDays(m.date, 1);
      // La copie d'abord : interrompu entre les deux, le passage suivant la retrouve et n'en refait pas.
      await db.runAsync(
        `INSERT INTO slots (id, date, start_time, end_time, title, kind, untimed, measure_ids, category_id, practice, note, placed, origin, postponed, copy_of, carried, carried_from)
         SELECT ?, ?, '', '', title, kind, 1, measure_ids, category_id, practice, note, 1, ?, postponed, COALESCE(copy_of, id), CAST(julianday(?) - julianday(?) AS INTEGER), ? FROM slots AS s
         WHERE id = ? AND NOT EXISTS (SELECT 1 FROM slots AS c WHERE c.copy_of = COALESCE(s.copy_of, s.id) AND c.id != s.id AND c.copied = 0 AND c.done = 0)`,
        newId(),
        today,
        originOf(m),
        today,
        next,
        next,
        m.id,
      );
      await db.runAsync('UPDATE slots SET copied = 1 WHERE id = ?', m.id);
    }
    return r.changes + missed.length;
  });
}

// ——— Catégories ———

export async function addCategory(db: SQLiteDatabase, name: string, color: string) {
  const id = newId();
  const n = name.trim();
  if (!n) throw new Error('Nom attendu.');
  await db.runAsync(
    'INSERT INTO categories (id, name, color, position) VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM categories))',
    id,
    n.slice(0, CATEGORY_NAME_MAX),
    color,
  );
  return id;
}

export async function updateCategory(db: SQLiteDatabase, id: string, name: string, color: string) {
  const n = name.trim();
  if (!n) throw new Error('Nom attendu.');
  await db.runAsync("UPDATE categories SET name = ?, color = ?, updated_at = datetime('now') WHERE id = ?", n.slice(0, CATEGORY_NAME_MAX), color, id);
}

/** Archive une catégorie : elle n'est plus proposée ; les blocs qui l'ont la gardent (couleur toujours affichée). */
export async function archiveCategory(db: SQLiteDatabase, id: string) {
  await db.runAsync("UPDATE categories SET archived = 1, updated_at = datetime('now') WHERE id = ?", id);
}

/**
 * Efface ce qui a été noté pour un bloc Séance (séries, durée, ressenti, note) et le décoche : la séance ne compte
 * plus nulle part (Analyse, Historique). Le bloc lui-même reste ; le retirer ensuite si besoin (S5).
 */
export async function deleteSessionRecords(db: SQLiteDatabase, slotId: string) {
  await inTransaction(db, async () => {
    await db.runAsync('DELETE FROM measures WHERE slot_id = ?', slotId);
    await db.runAsync('DELETE FROM workouts WHERE slot_id = ?', slotId);
    await db.runAsync("UPDATE slots SET done = 0, updated_at = datetime('now') WHERE id = ?", slotId);
  });
}

/**
 * Supprime un bloc ; ses mesures restent, détachées du bloc. Celles d'une séance finie lui restent liées (lot 65b2) : elle
 * est encore dans l'Historique, où elle se relit, et l'Analyse ne lit ses séries que par ce lien.
 */
export async function deleteSlot(db: SQLiteDatabase, slotId: string) {
  await inTransaction(db, async () => {
    await db.runAsync('UPDATE measures SET slot_id = NULL WHERE slot_id = ? AND NOT EXISTS (SELECT 1 FROM workouts w WHERE w.slot_id = measures.slot_id AND w.duration_sec IS NOT NULL)', slotId);
    await db.runAsync('DELETE FROM slots WHERE id = ?', slotId);
  });
}

export async function saveJournal(
  db: SQLiteDatabase,
  date: DayKey,
  entry: { mood: Mood | null; energy: Energy | null; text: string },
) {
  await db.runAsync(
    `INSERT INTO journal_entries (date, mood, energy, text) VALUES (?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET mood = excluded.mood, energy = excluded.energy, text = excluded.text, updated_at = datetime('now')`,
    date,
    entry.mood,
    entry.energy,
    entry.text,
  );
}

export async function addHabit(db: SQLiteDatabase, name: string, perWeek: number) {
  const id = newId();
  await db.runAsync('INSERT INTO habits (id, name, per_week) VALUES (?, ?, ?)', id, name, perWeek);
  return id;
}

// ——— Habitudes ———

/**
 * Écrit la fiche d'une habitude (lot 56b) : nouvelle, modifiée, ou arrêtée et reprise (`plan.base`). `stopId` : celle à
 * arrêter pour lui faire une place, d'un seul tenant. Renvoie son identifiant.
 */
export async function saveHabit(db: SQLiteDatabase, plan: Pick<HabitPlan, 'fields' | 'base'>, today: DayKey, stopId?: string | null) {
  let id = '';
  await inTransaction(db, async () => {
    id = await writeHabit(db, plan, today, stopId);
  });
  return id;
}

/** Le même, à appeler dans une transaction. */
export async function writeHabit(db: SQLiteDatabase, plan: Pick<HabitPlan, 'fields' | 'base'>, today: DayKey, stopId?: string | null) {
  const { name, perWeek, after, ramp, pathFrom, anchored } = plan.fields;
  if (stopId) await archiveHabit(db, stopId, today);
  const id = plan.base?.id ?? (await addHabit(db, name, perWeek));
  // Reprise : l'arrêt finit la veille ; arrêtée et reprise le même jour, il n'y a pas eu d'arrêt.
  const pauses = (await pausesOf(db, id)).map((p) => ({ from: p.from, to: p.to ?? addDays(today, -1) })).filter((p) => p.to >= p.from);
  await db.runAsync(
    "UPDATE habits SET name = ?, per_week = ?, after_what = ?, ramp_from = ?, ramp_to = ?, unit = ?, path_from = ?, anchored = ?, pauses = ?, archived = 0, updated_at = datetime('now') WHERE id = ?",
    name,
    perWeek,
    after,
    ramp?.from ?? null,
    ramp?.to ?? null,
    ramp?.unit ?? '',
    pathFrom,
    anchored ? 1 : 0,
    pauses.length ? JSON.stringify(pauses) : '',
    id,
  );
  return id;
}

const pausesOf = async (db: SQLiteDatabase, id: string) => parsePauses((await db.getFirstAsync<{ pauses: string }>('SELECT pauses FROM habits WHERE id = ?', id))?.pauses ?? '');

/** Arrête une habitude : elle disparaît des écrans, son historique reste ; dès aujourd'hui, ses jours ne sont plus « pas notés ». */
export async function archiveHabit(db: SQLiteDatabase, id: string, today: DayKey) {
  const pauses = [...(await pausesOf(db, id)).filter((p) => p.to), { from: today, to: null }];
  await db.runAsync("UPDATE habits SET archived = 1, pauses = ?, updated_at = datetime('now') WHERE id = ?", JSON.stringify(pauses), id);
  // L'activité créée par le plan d'un objectif s'arrête avec elle (lot 62e2) ; une activité que l'utilisateur a planifiée reste.
  const mine = `${habitRulePrefix(id)}%`;
  await db.runAsync("DELETE FROM slots WHERE rule_id LIKE ? AND date >= ? AND done = 0 AND note = ''", mine, today);
  await db.runAsync("UPDATE recurring_rules SET until_date = ?, updated_at = datetime('now') WHERE id LIKE ? AND (until_date IS NULL OR until_date >= ?)", addDays(today, -1), mine, today);
}

// ——— Tâches répétées ———

/** Supprime les occurrences futures non faites et sans description, pour qu'elles soient recréées ou abandonnées. */
async function clearFutureOccurrences(db: SQLiteDatabase, ruleId: string, fromDay: DayKey) {
  await db.runAsync("DELETE FROM slots WHERE rule_id = ? AND date >= ? AND done = 0 AND note = ''", ruleId, fromDay);
}

/**
 * Modifie une tâche répétée à partir d'aujourd'hui ; le passé reste tel quel.
 * Type, sans heure, rappel, « lié au travail » et programme ne changent que s'ils sont fournis.
 */
export async function updateRule(db: SQLiteDatabase, id: string, r: Omit<RecurringRule, 'id' | 'from' | 'until'>, today: DayKey) {
  await inTransaction(db, () => writeRule(db, id, r, today));
}

/** Le même, à appeler dans une transaction. */
export async function writeRule(db: SQLiteDatabase, id: string, r: Omit<RecurringRule, 'id' | 'from' | 'until'>, today: DayKey) {
  const has = (k: keyof typeof r) => Object.prototype.hasOwnProperty.call(r, k);
  const rem = reminder(r.reminderMin);
  await clearFutureOccurrences(db, id, today);
  await db.runAsync(
    `UPDATE recurring_rules SET title = ?, start_time = ?, end_time = ?, habit_id = ?, type = ?, days = ?,
       kind = COALESCE(?, kind), untimed = COALESCE(?, untimed), work = COALESCE(?, work),
       reminder_min = CASE WHEN ? THEN ? ELSE reminder_min END, measure_ids = COALESCE(?, measure_ids),
       program_id = CASE WHEN ? THEN ? ELSE program_id END,
       category_id = CASE WHEN ? THEN ? ELSE category_id END,
       practice = CASE WHEN ? THEN ? ELSE practice END, note = COALESCE(?, note),
       updated_at = datetime('now') WHERE id = ?`,
    r.title,
    ...times(r),
    r.habitId,
    r.type,
    JSON.stringify(r.days),
    r.kind ?? null,
    r.untimed == null ? null : r.untimed ? 1 : 0,
    r.work == null ? null : r.work ? 1 : 0,
    has('reminderMin') ? 1 : 0,
    rem,
    r.measureIds ? ids(r.measureIds) : null,
    has('programId') ? 1 : 0,
    r.programId ?? null,
    has('categoryId') ? 1 : 0,
    r.categoryId ?? null,
    has('practice') ? 1 : 0,
    r.practice ?? null,
    r.note ?? null,
    id,
  );
}

/**
 * Retire un bloc « juste aujourd'hui » (glisser vers la gauche). Un bloc répété reste en base, marqué retiré, pour que
 * la répétition ne le recrée pas ; une séance du programme supprimée le jour même aussi, pour pouvoir la remettre à sa
 * place (`putBack`, lot 65a) ; un autre bloc unique est supprimé.
 */
export async function skipSlot(db: SQLiteDatabase, slot: { id: string; ruleId: string | null }, today: DayKey = toKey(new Date())) {
  const skip = "UPDATE slots SET skipped = 1, updated_at = datetime('now') WHERE id = ?";
  if (slot.ruleId) return void (await db.runAsync(skip, slot.id));
  const kept = await db.runAsync(`${skip} AND kind = 'seance' AND plan_id IS NOT NULL AND routine_step IS NULL AND date = ?`, slot.id, today);
  if (!kept.changes) await deleteSlot(db, slot.id);
}

/** « Remettre Pull A » : la séance supprimée revient telle quelle ; cochée mais sans plus rien de noté, elle est à refaire. */
export const putBack = (db: SQLiteDatabase, slotId: string) =>
  db.runAsync("UPDATE slots SET skipped = 0, done = CASE WHEN id IN (SELECT slot_id FROM workouts) THEN done ELSE 0 END, updated_at = datetime('now') WHERE id = ?", slotId);

/**
 * « Ne plus répéter » : la répétition s'arrête à partir de ce jour (les blocs à venir non faits
 * et sans description disparaissent), et ce bloc-ci est retiré. Tout passe ou rien ne change.
 */
export async function stopRepeating(db: SQLiteDatabase, slot: { id: string; ruleId: string | null; date: DayKey }) {
  const ruleId = slot.ruleId;
  if (!ruleId) return deleteSlot(db, slot.id);
  await inTransaction(db, async () => {
    await clearFutureOccurrences(db, ruleId, slot.date);
    await db.runAsync("UPDATE recurring_rules SET until_date = ?, updated_at = datetime('now') WHERE id = ?", addDays(slot.date, -1), ruleId);
    await db.runAsync("UPDATE slots SET skipped = 1, updated_at = datetime('now') WHERE id = ?", slot.id);
  });
}

/** Arrête une tâche répétée à partir d'aujourd'hui ; l'historique reste. */
export async function stopRule(db: SQLiteDatabase, id: string, today: DayKey) {
  await inTransaction(db, async () => {
    await clearFutureOccurrences(db, id, today);
    await db.runAsync("UPDATE recurring_rules SET until_date = ?, updated_at = datetime('now') WHERE id = ?", addDays(today, -1), id);
  });
}

// ——— Objectifs (lot 62a) ———

/** Crée l'objectif, ou modifie `id` ; ses étapes et ses chiffres notés restent. Renvoie son identifiant. */
export async function saveGoal(db: SQLiteDatabase, g: Pick<Goal, 'title' | 'area' | 'target' | 'start' | 'unit' | 'due' | 'typeId'>, today: DayKey, id?: string): Promise<string> {
  const values = [g.title, g.area, g.target, g.start, g.unit, g.due, g.typeId];
  if (id) {
    await db.runAsync("UPDATE star_goals SET title = ?, area = ?, target = ?, start = ?, unit = ?, due = ?, type_id = ?, updated_at = datetime('now') WHERE id = ?", ...values, id);
    return id;
  }
  const created = newId();
  await db.runAsync('INSERT INTO star_goals (id, title, area, target, start, unit, due, type_id, created_on) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', created, ...values, today);
  return created;
}

/** Retire un objectif (rien n'est effacé), ou le remet (« Annuler ») ; ce que son plan a mis dans le planning suit (lot 62e1). */
export async function setGoalRemoved(db: SQLiteDatabase, id: string, removed: boolean, today: DayKey = toKey(new Date())) {
  await inTransaction(db, async () => {
    await db.runAsync("UPDATE star_goals SET archived = ?, updated_at = datetime('now') WHERE id = ?", removed ? 1 : 0, id);
    await planFollowsGoal(db, id, removed, today);
  });
}

export async function addGoalStep(db: SQLiteDatabase, goalId: string, title: string): Promise<string> {
  const id = newId();
  await db.runAsync('INSERT INTO goal_steps (id, goal_id, title) VALUES (?, ?, ?)', id, goalId, title);
  return id;
}

/** Coche une étape à la date `day`, ou la décoche (null). */
export async function setGoalStepDone(db: SQLiteDatabase, id: string, day: DayKey | null) {
  await db.runAsync('UPDATE goal_steps SET done_on = ? WHERE id = ?', day, id);
  await slotFollowsStep(db, id, day);
}

export async function addGoalAmount(db: SQLiteDatabase, goalId: string, date: DayKey, amount: number): Promise<string> {
  const id = newId();
  await db.runAsync('INSERT INTO goal_amounts (id, goal_id, date, amount) VALUES (?, ?, ?, ?)', id, goalId, date, amount);
  return id;
}

/** Retire des étapes ou des chiffres notés par erreur, en modifiant l'objectif. */
export async function deleteGoalParts(db: SQLiteDatabase, ids: string[]) {
  await inTransaction(db, async () => {
    for (const id of ids) {
      await dropStepSlot(db, id);
      await db.runAsync('DELETE FROM goal_steps WHERE id = ?', id);
      await db.runAsync('DELETE FROM goal_amounts WHERE id = ?', id);
    }
  });
}

// ——— Revue de la semaine ———

export async function saveReview(db: SQLiteDatabase, weekStart: DayKey, r: { good: string; hard: string; change: string }) {
  await db.runAsync(
    `INSERT INTO weekly_reviews (week_start, good, hard, change) VALUES (?, ?, ?, ?)
     ON CONFLICT(week_start) DO UPDATE SET good = excluded.good, hard = excluded.hard, change = excluded.change, updated_at = datetime('now')`,
    weekStart,
    r.good,
    r.hard,
    r.change,
  );
}

// ——— Sommeil ———

export async function saveSleep(
  db: SQLiteDatabase,
  n: { date: DayKey; bed: string; wake: string; quality: number | null; awakenings: number | null },
) {
  await db.runAsync(
    `INSERT INTO sleep_entries (date, bed_time, wake_time, quality, awakenings) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET bed_time = excluded.bed_time, wake_time = excluded.wake_time, quality = excluded.quality,
       awakenings = excluded.awakenings, updated_at = datetime('now')`,
    n.date,
    n.bed,
    n.wake,
    n.quality,
    n.awakenings,
  );
}

export async function deleteSleep(db: SQLiteDatabase, date: DayKey) {
  await db.runAsync('DELETE FROM sleep_entries WHERE date = ?', date);
}

// ——— Matin ———

export interface MorningPatch {
  mood?: Mood | null;
  energy?: Energy | null;
  /** « Ma priorité du jour » */
  note?: string;
  /** Réponses à modifier (les autres restent) ; un texte vide efface la réponse */
  answers?: Record<string, string>;
  priorityKept?: PriorityKept | null;
  /** Bloc épinglé comme priorité du jour (null : aucun) */
  prioritySlot?: string | null;
}

/**
 * Enregistre l'entrée du matin : seuls les champs fournis changent (humeur, priorité, une réponse…),
 * pour qu'un champ enregistré n'écrase pas la saisie d'un autre.
 */
export function saveMorning(db: SQLiteDatabase, date: DayKey, patch: MorningPatch): Promise<void> {
  const run = async () => {
    const row = await db.getFirstAsync<{ mood: number | null; energy: number | null; note: string; answers: string; priority_kept: number | null; priority_slot: string | null }>(
      'SELECT mood, energy, note, answers, priority_kept, priority_slot FROM morning_entries WHERE date = ?',
      date,
    );
    const answers = parseAnswers(row?.answers);
    for (const [id, text] of Object.entries(patch.answers ?? {})) {
      if (text) answers[id] = text;
      else delete answers[id];
    }
    const has = <K extends keyof MorningPatch>(k: K) => Object.prototype.hasOwnProperty.call(patch, k);
    await db.runAsync(
      `INSERT INTO morning_entries (date, mood, energy, note, answers, priority_kept, priority_slot) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(date) DO UPDATE SET mood = excluded.mood, energy = excluded.energy, note = excluded.note,
         answers = excluded.answers, priority_kept = excluded.priority_kept, priority_slot = excluded.priority_slot, updated_at = datetime('now')`,
      date,
      has('mood') ? (patch.mood ?? null) : (row?.mood ?? null),
      has('energy') ? (patch.energy ?? null) : (row?.energy ?? null),
      has('note') ? (patch.note ?? '') : (row?.note ?? ''),
      JSON.stringify(answers),
      has('priorityKept') ? (patch.priorityKept ?? null) : (row?.priority_kept ?? null),
      has('prioritySlot') ? (patch.prioritySlot ?? null) : (row?.priority_slot ?? null),
    );
  };
  // File commune : deux champs enregistrés en même temps ne s'écrasent pas.
  return serial(run);
}

/** Valide (ou dé-valide) le planning du jour. Plus proposé dans l'appli depuis le lot 43 : sert aux tests et aux données de test, les validations déjà enregistrées restent. */
export async function setPlanValidated(db: SQLiteDatabase, date: DayKey, on: boolean) {
  if (on) await db.runAsync("INSERT OR REPLACE INTO day_plans (date, validated_at) VALUES (?, datetime('now', 'localtime'))", date);
  else await db.runAsync('DELETE FROM day_plans WHERE date = ?', date);
}

// ——— Notes rapides ———

export async function addNote(db: SQLiteDatabase, date: DayKey, time: string, text: string) {
  await db.runAsync('INSERT INTO day_notes (id, date, time, text) VALUES (?, ?, ?, ?)', newId(), date, time, text);
}

export async function updateNote(db: SQLiteDatabase, id: string, text: string) {
  await db.runAsync('UPDATE day_notes SET text = ? WHERE id = ?', text, id);
}

export async function deleteNote(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM day_notes WHERE id = ?', id);
}

// ——— Bloc-notes (lot 23) ———

/** Longueur maximale du texte d'une note du bloc-notes (brouillons longs compris). */
export const NOTEPAD_MAX = 20000;

/** Nouvelle note du bloc-notes ; renvoie son identifiant. */
export async function addNotepadNote(
  db: SQLiteDatabase,
  note: { title?: string; body?: string; icon?: string | null; pinned?: boolean },
  now: Date = new Date(),
): Promise<string> {
  const id = newId();
  const at = noteStampOf(now);
  await db.runAsync(
    'INSERT INTO notepad_notes (id, icon, title, body, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id,
    note.icon ?? null,
    (note.title ?? '').slice(0, 200),
    (note.body ?? '').slice(0, NOTEPAD_MAX),
    note.pinned ? 1 : 0,
    at,
    at,
  );
  return id;
}

/** Modifie le titre, le texte ou l'icône d'une note : elle passe en tête des récentes (date de modification). */
export async function updateNotepadNote(
  db: SQLiteDatabase,
  id: string,
  patch: { title?: string; body?: string; icon?: string | null },
  now: Date = new Date(),
) {
  const sets: string[] = [];
  const args: (string | null)[] = [];
  const set = (col: string, v: string | null) => {
    sets.push(`${col} = ?`);
    args.push(v);
  };
  if (patch.title !== undefined) set('title', patch.title.slice(0, 200));
  if (patch.body !== undefined) set('body', patch.body.slice(0, NOTEPAD_MAX));
  if (patch.icon !== undefined) set('icon', patch.icon);
  if (!sets.length) return;
  await db.runAsync(`UPDATE notepad_notes SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, ...args, noteStampOf(now), id);
}

/** Épingle ou désépingle une note (ce n'est pas une modification : sa date ne change pas). */
export async function setNotepadPinned(db: SQLiteDatabase, id: string, on: boolean) {
  await db.runAsync('UPDATE notepad_notes SET pinned = ? WHERE id = ?', on ? 1 : 0, id);
}

export async function deleteNotepadNote(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM notepad_notes WHERE id = ?', id);
}

// ——— Jours off et vacances ———

/**
 * Marque ces dates comme jour off ou de vacances (kind = null : jour normal).
 * Les blocs déjà créés par une règle liée au travail, pas faits, sans description
 * et sans mesure, sont retirés de ces jours ; ils reviennent si le jour redevient normal.
 */
export async function setDaysOff(db: SQLiteDatabase, dates: DayKey[], kind: DayOffKind | null) {
  if (!dates.length) return;
  await inTransaction(db, async () => {
    for (const date of dates) {
      if (!kind) {
        await db.runAsync('DELETE FROM days_off WHERE date = ?', date);
        continue;
      }
      await db.runAsync(
        'INSERT INTO days_off (date, kind) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET kind = excluded.kind',
        date,
        kind,
      );
      await db.runAsync(
        `DELETE FROM slots WHERE date = ? AND done = 0 AND note = ''
           AND rule_id IN (SELECT id FROM recurring_rules WHERE work = 1)
           AND id NOT IN (SELECT slot_id FROM measures WHERE slot_id IS NOT NULL)`,
        date,
      );
    }
  });
}

// ——— Mesures ———

const finite = (v: number) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('Valeur de mesure invalide.');
  return v;
};

export async function addMeasureType(db: SQLiteDatabase, t: { name: string; unit: string; kind: MeasureKind }) {
  const id = newId();
  await db.runAsync('INSERT INTO measure_types (id, name, unit, kind) VALUES (?, ?, ?, ?)', id, t.name, t.unit, t.kind);
  return id;
}

/** Renomme un type de mesure ou change son unité ; le genre ne change pas (les valeurs passées en dépendent). */
export async function updateMeasureType(db: SQLiteDatabase, id: string, t: { name: string; unit: string }) {
  await db.runAsync("UPDATE measure_types SET name = ?, unit = ?, updated_at = datetime('now') WHERE id = ?", t.name, t.unit, id);
}

/** Archive un type de mesure : il n'est plus proposé, son historique reste. */
export async function archiveMeasureType(db: SQLiteDatabase, id: string) {
  await db.runAsync("UPDATE measure_types SET archived = 1, updated_at = datetime('now') WHERE id = ?", id);
}

export interface MeasureInput {
  date: DayKey;
  typeId: string;
  value: number;
  time: string;
  slotId?: string | null;
  /** Sport : charge (kg) et temps (secondes) d'une série */
  load?: number | null;
  seconds?: number | null;
}

/** Valeur facultative : nombre fini positif ou nul, sinon rien. */
const optional = (v: number | null | undefined) => (v == null ? null : Math.max(0, finite(v)));

/** Enregistre plusieurs mesures d'un coup (une séance, par exemple) : toutes ou aucune. */
export async function addMeasures(db: SQLiteDatabase, list: MeasureInput[]): Promise<string[]> {
  const rows = list.map((m) => ({ ...m, id: newId(), value: finite(m.value), load: optional(m.load), seconds: m.seconds == null ? null : Math.round(optional(m.seconds)!) }));
  if (!rows.length) return [];
  await inTransaction(db, async () => {
    for (const m of rows)
      await db.runAsync(
        'INSERT INTO measures (id, date, type_id, value, time, slot_id, load, seconds) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        m.id,
        m.date,
        m.typeId,
        m.value,
        m.time,
        m.slotId ?? null,
        m.load || null,
        m.seconds || null,
      );
  });
  return rows.map((m) => m.id);
}

export async function addMeasure(db: SQLiteDatabase, m: MeasureInput): Promise<string> {
  return (await addMeasures(db, [m]))[0];
}

export async function updateMeasure(db: SQLiteDatabase, id: string, m: { value: number; time: string }) {
  await db.runAsync('UPDATE measures SET value = ?, time = ? WHERE id = ?', finite(m.value), m.time, id);
}

export async function deleteMeasure(db: SQLiteDatabase, id: string) {
  await db.runAsync('DELETE FROM measures WHERE id = ?', id);
}

// ——— Modèles de séance ———

export type ExerciseInput = Pick<ExerciseValue, 'name' | 'kind' | 'sets' | 'target' | 'restSec'> & Partial<Pick<ExerciseValue, 'setsByHand' | 'load' | 'loadSet' | 'note' | 'intervals' | 'type'>>;

const whole = (v: number, min: number, what: string) => {
  if (!Number.isInteger(v) || v < min) throw new Error(`${what} invalide.`);
  return v;
};

/** Genre et unité du type de mesure où un exercice note ses séries. */
const measureOf = (kind: ExerciseKind): { kind: MeasureKind; unit: string } =>
  kind === 'reps' ? { kind: 'nombre', unit: 'répétitions' } : kind === 'distance' ? { kind: 'nombre', unit: 'm' } : { kind: 'duree', unit: '' };

function checkExercises(list: ExerciseInput[]) {
  const out = list.map((e) => {
    if (!EXERCISE_KINDS.includes(e.kind)) throw new Error("Type d'exercice invalide.");
    const intervals = e.kind === 'intervalles' ? parsePlan(e.intervals) : null;
    if (e.kind === 'intervalles' && !intervals) throw new Error("Séquence d'intervalles invalide.");
    return {
      name: e.name.trim(),
      kind: e.kind,
      sets: e.kind === 'intervalles' ? 1 : whole(e.sets, 1, 'Nombre de séries'),
      setsByHand: e.kind === 'intervalles' || e.setsByHand == null ? null : whole(e.setsByHand, 1, 'Nombre de séries'),
      target: intervals ? planTotalSec(intervals) : whole(e.target, 1, 'Objectif'),
      restSec: e.kind === 'intervalles' ? 0 : whole(e.restSec, 0, 'Temps de repos'),
      load: e.kind === 'reps' && e.load ? optional(e.load) : null,
      loadSet: e.kind === 'reps' ? (e.loadSet ?? null) : null,
      note: (e.note ?? '').trim().slice(0, NOTE_MAX),
      intervals,
      type: e.type && EXERCISE_TYPES.includes(e.type) ? e.type : null,
    };
  });
  if (out.some((e) => !e.name)) throw new Error("Nom d'exercice attendu.");
  return out;
}

type TypeRow = { id: string; name: string; unit: string; kind: MeasureKind; archived: number; merged_into: string | null };

/**
 * Type de mesure d'un exercice, repris s'il existe (lot 15c) : même genre, et nom de même clé (« Pull-ups » =
 * « Pull ups » : accents, majuscules, espaces et tirets ignorés). Un exercice fusionné mène à celui qui l'a repris
 * (`merged`). Un type archivé à la main n'est pas repris.
 */
function findExerciseType(types: TypeRow[], name: string, m: { kind: MeasureKind; unit: string }): { type: TypeRow; merged: boolean } | null {
  const key = exerciseKey(name);
  const same = (t: TypeRow) => t.kind === m.kind && (t.unit === 'm') === (m.unit === 'm');
  const byId = new Map(types.map((t) => [t.id, t]));
  const resolve = (t: TypeRow) => {
    let cur: TypeRow | undefined = t;
    for (let n = 0; cur?.merged_into && n < 20; n++) cur = byId.get(cur.merged_into);
    return cur && !cur.archived && same(cur) ? cur : null;
  };
  const candidates = types.filter((t) => same(t) && exerciseKey(t.name) === key);
  const live = candidates.find((t) => !t.archived);
  if (live) return { type: live, merged: false };
  for (const t of candidates) {
    const r = t.merged_into ? resolve(t) : null;
    if (r) return { type: r, merged: true };
  }
  return null;
}

/**
 * Écrit un modèle et remplace sa liste d'exercices, dans l'ordre donné. À appeler dans une transaction.
 * Chaque exercice note ses séries dans un type de mesure du même nom et du même genre (répétitions,
 * durée, distance en mètres), repris s'il existe déjà, créé sinon : l'historique d'un exercice reste
 * groupé d'une séance à l'autre, copies « juste aujourd'hui » et programmes importés compris.
 * Un exercice déjà dans le modèle garde son identifiant : une fusion annulée plus tard le retrouve (lot 31b).
 * `forSlot` : la liste d'une seule séance ; une charge réglée à la main l'est pour elle, sinon pour la prochaine (lot 57b).
 * Un nombre de séries réglé en semaine allégée n'existe que là (lot 57f).
 */
async function writeProgram(
  db: SQLiteDatabase,
  p: { id: string; isNew: boolean; name: string; exercises: ReturnType<typeof checkExercises>; sourceId?: string | null; planId?: string | null; forSlot?: boolean },
) {
  const stamp = `${toKey(new Date())} ${nowHM()}`;
  const loadMark = (at: string | null) => (at === LOAD_TOUCHED || (at === 'seance' && !p.forSlot) ? (p.forSlot ? 'seance' : stamp) : at);
  if (p.isNew) await db.runAsync('INSERT INTO programs (id, name, source_id, plan_id) VALUES (?, ?, ?, ?)', p.id, p.name, p.sourceId ?? null, p.planId ?? null);
  else await db.runAsync("UPDATE programs SET name = ?, updated_at = datetime('now') WHERE id = ?", p.name, p.id);
  type OldRow = { id: string; kind: string; sets: number; target: number; rest_sec: number; measure_type_id: string | null; load: number | null; note: string };
  let old = await db.getAllAsync<OldRow>('SELECT id, kind, sets, target, rest_sec, measure_type_id, load, note FROM program_exercises WHERE program_id = ? ORDER BY position, rowid', p.id);
  await db.runAsync('DELETE FROM program_exercises WHERE program_id = ?', p.id);
  const types = await db.getAllAsync<TypeRow>('SELECT id, name, unit, kind, archived, merged_into FROM measure_types ORDER BY created_at, rowid');
  const list: { e: (typeof p.exercises)[number]; typeId: string; id?: string }[] = [];
  for (const raw of p.exercises) {
    const m = measureOf(raw.kind);
    const found = findExerciseType(types, raw.name, m);
    let typeId = found?.type.id;
    if (!typeId) {
      typeId = newId();
      await db.runAsync('INSERT INTO measure_types (id, name, unit, kind) VALUES (?, ?, ?, ?)', typeId, raw.name, m.unit, m.kind);
      types.push({ id: typeId, name: raw.name, unit: m.unit, kind: m.kind, archived: 0, merged_into: null });
    }
    if (raw.type) await db.runAsync('UPDATE measure_types SET exercise_type = ? WHERE id = ?', raw.type, typeId);
    // Nom d'un exercice fusionné (lot 15c) : l'exercice prend le nom de celui qui l'a repris.
    list.push({ e: found?.merged ? { ...raw, name: found.type.name } : raw, typeId });
  }
  // Même exercice deux fois dans le modèle : on retrouve d'abord ceux qui n'ont pas changé.
  const same = (o: OldRow, { e }: (typeof list)[number]) => o.kind === e.kind && o.sets === e.sets && o.target === e.target && o.rest_sec === e.restSec && o.load === e.load && o.note === e.note;
  for (const exact of [true, false])
    for (const x of list) {
      if (x.id) continue;
      x.id = old.find((o) => o.measure_type_id === x.typeId && (!exact || same(o, x)))?.id;
      old = old.filter((o) => o.id !== x.id);
    }
  for (const [i, { e, typeId, id }] of list.entries())
    await db.runAsync(
      'INSERT INTO program_exercises (id, program_id, position, name, kind, sets, sets_by_hand, target, rest_sec, measure_type_id, load, load_set, note, intervals) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id ?? newId(),
      p.id,
      i,
      e.name,
      e.kind,
      e.sets,
      p.forSlot ? e.setsByHand : null,
      e.target,
      e.restSec,
      typeId,
      e.load,
      loadMark(e.loadSet),
      e.note,
      e.intervals ? JSON.stringify(e.intervals) : null,
    );
}

/** Crée (id absent) ou modifie un modèle de séance. Tout passe ou rien ne change. Renvoie l'id du modèle. */
export async function saveProgram(db: SQLiteDatabase, p: { id?: string; name: string; exercises: ExerciseInput[] }): Promise<string> {
  const name = p.name.trim();
  if (!name) throw new Error('Nom de la séance attendu.');
  const exercises = checkExercises(p.exercises);
  const id = p.id ?? newId();
  await inTransaction(db, () => writeProgram(db, { id, isNew: !p.id, name, exercises }));
  return id;
}

/**
 * « Juste aujourd'hui » : la séance de ce bloc seulement est modifiée. Le bloc reçoit une copie cachée du
 * modèle (source_id = modèle d'origine), réécrite si elle existe déjà ; le modèle et les autres blocs ne
 * changent pas. Renvoie l'id de la copie. Une séance libre (lot P3b) est modifiée de même. Si un autre bloc utilise la
 * même copie (bloc dupliqué), celui-ci reçoit la sienne : l'autre séance, peut-être déjà faite, ne change pas.
 */
export async function saveProgramForSlot(db: SQLiteDatabase, slotId: string, p: { name: string; exercises: ExerciseInput[] }): Promise<string> {
  const name = p.name.trim();
  if (!name) throw new Error('Nom de la séance attendu.');
  const exercises = checkExercises(p.exercises);
  let id = '';
  await inTransaction(db, async () => {
    id = await writeForSlot(db, slotId, name, exercises);
  });
  return id;
}

/** Dans une transaction : la liste de cette séance seulement (`saveProgramForSlot`). */
async function writeForSlot(db: SQLiteDatabase, slotId: string, name: string, exercises: ReturnType<typeof checkExercises>): Promise<string> {
  const cur = await db.getFirstAsync<{ id: string; source_id: string | null; plan_id: string | null }>(
    'SELECT p.id, p.source_id, p.plan_id FROM slots s JOIN programs p ON p.id = s.program_id WHERE s.id = ?',
    slotId,
  );
  if (!cur) throw new Error('Bloc sans séance choisie.');
  const shared = cur.source_id && (await db.getFirstAsync('SELECT 1 FROM slots WHERE program_id = ? AND id <> ?', cur.id, slotId));
  if (cur.source_id && !shared) {
    await writeProgram(db, { id: cur.id, isNew: false, name, exercises, forSlot: true });
    return cur.id;
  }
  const id = newId();
  const sourceId = cur.source_id === cur.id ? id : (cur.source_id ?? cur.id);
  await writeProgram(db, { id, isNew: true, name, exercises, sourceId, planId: cur.plan_id, forSlot: true });
  await db.runAsync("UPDATE slots SET program_id = ?, updated_at = datetime('now') WHERE id = ?", id, slotId);
  return id;
}

/**
 * « Toutes les Pull A à venir » (lot 57a) : la liste de cette séance devient celle de toutes les séances qui suivent le
 * même modèle, sans toucher aux passées, faites ou commencées (`freezePastSessions`), ni à celles réglées à part ou aux
 * variantes. Réglée à part elle-même, la séance revient avec les autres. Tout ou rien.
 */
export async function saveProgramForComing(db: SQLiteDatabase, slotId: string, today: DayKey, list: ExerciseInput[]) {
  const exercises = checkExercises(list);
  if (!exercises.length) throw new Error('Au moins un exercice attendu.');
  await inTransaction(db, () => writeForComing(db, slotId, today, exercises));
}

/**
 * Dans une transaction : la liste de toutes les séances à venir du même modèle (`saveProgramForComing`). Depuis une
 * semaine allégée (lot 57f), le nombre de séries du modèle ne change jamais ; celles que cette séance a en propre restent
 * à elle, dans sa copie.
 */
async function writeForComing(db: SQLiteDatabase, slotId: string, today: DayKey, exercises: ReturnType<typeof checkExercises>) {
  const model = await db.getFirstAsync<{ id: string; name: string; sourceId: string | null; deload: number }>(
    'SELECT m.id, m.name, m.source_id AS sourceId, s.deload FROM slots s JOIN programs p ON p.id = s.program_id JOIN programs m ON m.id = COALESCE(p.source_id, p.id) WHERE s.id = ?',
    slotId,
  );
  if (!model) throw new Error('Bloc sans séance choisie.');
  await freezePastSessions(db, model.id, today, slotId);
  let own = exercises;
  if (isDeloadSession({ deload: model.deload === 1 }, model)) {
    const before = await db.getAllAsync<{ name: string; kind: string; sets: number }>('SELECT name, kind, sets FROM program_exercises WHERE program_id = ? ORDER BY position, rowid', model.id);
    own = exercises.map((e) => {
      const i = before.findIndex((x) => x.kind === e.kind && exerciseKey(x.name) === exerciseKey(e.name));
      const sets = i < 0 ? e.sets : before.splice(i, 1)[0].sets;
      const day = daySets(e, true);
      return { ...e, sets, setsByHand: day === daySets({ sets }, true) ? null : day };
    });
  }
  await writeProgram(db, { id: model.id, isNew: false, name: model.name, exercises: own });
  if (own.some((e) => e.setsByHand)) return void (await writeForSlot(db, slotId, model.name, own));
  await db.runAsync("UPDATE slots SET program_id = ?, updated_at = datetime('now') WHERE id = ?", model.id, slotId);
}

/** Séance allégée remise exactement comme son modèle : elle le suit de nouveau, « Toutes » compris (lot 57f). */
async function rejoinModel(db: SQLiteDatabase, slotId: string, copyId: string) {
  const cols = 'position, name, kind, sets, sets_by_hand, target, rest_sec, measure_type_id, load, load_set, note, intervals';
  const list = (id: string) => db.getAllAsync(`SELECT ${cols} FROM program_exercises WHERE program_id = ? ORDER BY position, rowid`, id);
  const slot = await db.getFirstAsync<{ source: string }>('SELECT p.source_id AS source FROM slots s JOIN programs p ON p.id = s.program_id WHERE s.id = ? AND s.deload = 1 AND p.source_id <> p.id', slotId);
  if (slot && JSON.stringify(await list(copyId)) === JSON.stringify(await list(slot.source)))
    await db.runAsync("UPDATE slots SET program_id = ?, updated_at = datetime('now') WHERE id = ?", slot.source, slotId);
}

/** Réglages d'une séance du programme (lot 57b) ; rien d'autre que ce qui est donné ne change. */
export interface PlanSessionEdit {
  /** Nouvelle liste d'exercices, pour cette séance ou (`all`) pour toutes les séances à venir du même modèle */
  exercises?: { name: string; list: ExerciseInput[]; all: boolean };
  /** Nouvelles heures (`comingTimes`), de cette séance ou de plusieurs */
  times?: SlotTime[];
  /** Nouveau jour, pour cette séance seulement */
  date?: DayKey;
}

/**
 * « Enregistrer » d'une séance du programme : exercices, heure et jour, tout ou rien. Une autre séance cochée ou commencée
 * entre-temps garde son heure ; si c'est celle-ci, rien n'est écrit. Une séance qui prend une heure reçoit le rappel de
 * l'import (15 min) si elle n'en avait pas ; sans heure, elle n'a plus de rappel. Déplacée, elle suit la semaine où elle arrive (allégée ou non).
 */
export async function savePlanSessionEdit(db: SQLiteDatabase, slotId: string, today: DayKey, e: PlanSessionEdit) {
  const exercises = e.exercises && checkExercises(e.exercises.list);
  if (exercises && !exercises.length) throw new Error('Au moins un exercice attendu.');
  if (e.date && e.date < today) throw new Error('Jour passé.');
  const free = `plan_id IS NOT NULL AND done = 0
     AND id NOT IN (SELECT slot_id FROM measures WHERE slot_id IS NOT NULL) AND id NOT IN (SELECT slot_id FROM workouts)`;
  const started = () => new Error('Séance déjà faite ou commencée.');
  await inTransaction(db, async () => {
    for (const s of e.times ?? []) {
      const r = await db.runAsync(
        `UPDATE slots SET start_time = ?, end_time = ?, untimed = ?,
           reminder_min = CASE WHEN ? = 1 THEN NULL ELSE COALESCE(reminder_min, 15) END, updated_at = datetime('now')
         WHERE id = ? AND (date >= ? OR id = ?) AND ${free}`,
        s.start,
        s.end,
        s.untimed ? 1 : 0,
        s.untimed ? 1 : 0,
        s.id,
        today,
        slotId,
      );
      if (!r.changes && s.id === slotId) throw started();
    }
    if (e.date) {
      const r = await db.runAsync(`UPDATE slots SET date = ?, updated_at = datetime('now') WHERE id = ? AND ${free}`, e.date, slotId);
      if (!r.changes) throw started();
      const plan = await db.getFirstAsync<{ plan_id: string }>('SELECT plan_id FROM slots WHERE id = ?', slotId);
      if (plan) await refreshDeload(db, plan.plan_id);
    }
    if (e.exercises && exercises) {
      if (e.exercises.all) await writeForComing(db, slotId, today, exercises);
      else await rejoinModel(db, slotId, await writeForSlot(db, slotId, e.exercises.name.trim(), exercises));
    }
  });
}

/**
 * Renomme un exercice (lot 57e1), partout où il est prévu ; ses séries le suivent, elles sont notées sur lui. Son type
 * deviné d'après l'ancien nom est gardé : renommer ne le range pas ailleurs. Un nom déjà pris est refusé, l'écran propose
 * de réunir les deux.
 */
export async function renameExercise(db: SQLiteDatabase, id: string, raw: string) {
  await inTransaction(db, async () => {
    const rows = await db.getAllAsync<TypeRow & { exercise_type: string | null }>('SELECT id, name, unit, kind, archived, merged_into, exercise_type FROM measure_types');
    const own = rows.find((r) => r.id === id);
    if (!own) throw new Error('Exercice introuvable.');
    const next = renameExerciseTo(rows.map((r) => ({ id: r.id, name: r.name, unit: r.unit, kind: r.kind, archived: !!r.archived })), id, raw);
    if (!next) return;
    if (next.taken) throw new Error('Ce nom est déjà pris.');
    const type = own.exercise_type ?? guessExerciseType(own.name, own.unit);
    await db.runAsync("UPDATE measure_types SET name = ?, exercise_type = ?, updated_at = datetime('now') WHERE id = ?", next.name, type, id);
    await db.runAsync('UPDATE program_exercises SET name = ? WHERE measure_type_id = ?', next.name, id);
  });
}

/** Type d'un exercice (lot P3b), choisi dans Mes exercices. */
export async function setExerciseType(db: SQLiteDatabase, id: string, type: ExerciseType) {
  if (!EXERCISE_TYPES.includes(type)) throw new Error("Type d'exercice inconnu.");
  await db.runAsync("UPDATE measure_types SET exercise_type = ?, updated_at = datetime('now') WHERE id = ?", type, id);
}

/** Retex d'un exercice (lot 58c) : le nouveau remplace l'ancien ; vide, il est supprimé. */
export async function setRetex(db: SQLiteDatabase, typeId: string, text: string) {
  const r = await db.runAsync("UPDATE measure_types SET retex = ?, updated_at = datetime('now') WHERE id = ?", cleanRetex(text), typeId);
  if (!r.changes) throw new Error('Exercice introuvable.');
}

/**
 * Séance libre (lot P3b) : exercices composés avec les tuiles, sans modèle. Rangée comme un programme caché dont
 * l'origine est lui-même (`isFreeSession`). À lier ensuite à son bloc ; renvoie son id.
 */
export async function createFreeSession(db: SQLiteDatabase, list: ExerciseInput[]): Promise<string> {
  const exercises = checkExercises(list);
  if (!exercises.length) throw new Error('Au moins un exercice attendu.');
  const id = newId();
  await inTransaction(db, () => writeProgram(db, { id, isNew: true, name: FREE_SESSION, exercises, sourceId: id }));
  return id;
}

/** « La garder pour la refaire » : la séance libre devient un modèle de ce nom (listé, son historique avec lui). */
export async function keepFreeSession(db: SQLiteDatabase, programId: string, rawName: string) {
  const name = rawName.trim();
  if (!name) throw new Error('Nom de la séance attendu.');
  await inTransaction(db, async () => {
    const r = await db.runAsync("UPDATE programs SET name = ?, source_id = NULL, updated_at = datetime('now') WHERE id = ? AND source_id = id", name, programId);
    if (!r.changes) throw new Error('Séance libre introuvable.');
    // La séance prend le nom du modèle (sauf titre écrit à la main) ; faite en semaine deload, elle garde toutes ses séries.
    await db.runAsync("UPDATE slots SET title = CASE WHEN title = ? THEN ? ELSE title END, deload = 0, updated_at = datetime('now') WHERE program_id = ?", FREE_SESSION, name, programId);
  });
}

/**
 * Crée (`id` absent) ou change une séance hors programme (lot 57e2). Les séances passées, faites ou commencées gardent
 * la leur ; à venir, leur titre suit le nouveau nom, sauf s'il a été écrit à la main. Renvoie son identifiant.
 */
export async function saveOwnSession(db: SQLiteDatabase, p: { id?: string; name: string; exercises: ExerciseInput[] }, today: DayKey): Promise<string> {
  if (!p.id) return saveProgram(db, p);
  const { id } = p;
  const name = p.name.trim();
  if (!name) throw new Error('Nom de séance attendu.');
  const exercises = checkExercises(p.exercises);
  if (!exercises.length) throw new Error('Au moins un exercice attendu.');
  await inTransaction(db, async () => {
    const old = await db.getFirstAsync<{ name: string }>('SELECT name FROM programs WHERE id = ?', id);
    if (!old) throw new Error('Séance introuvable.');
    await freezePastSessions(db, id, today, '');
    await writeProgram(db, { id, isNew: false, name, exercises });
    if (name === old.name) return;
    for (const table of ['slots', 'recurring_rules']) await db.runAsync(`UPDATE ${table} SET title = ? WHERE program_id = ? AND title = ?`, name, id, old.name);
  });
  return id;
}

/** « Ne plus proposer » une séance, ou la proposer de nouveau (`on` faux) ; les blocs liés et les mesures restent. */
export async function archiveProgram(db: SQLiteDatabase, id: string, on = true) {
  await db.runAsync("UPDATE programs SET archived = ?, updated_at = datetime('now') WHERE id = ?", on ? 1 : 0, id);
}

// ——— Séance réalisée ———

/**
 * Prévu de la séance d'un bloc tel qu'il est maintenant (copie « juste aujourd'hui » et semaine deload comprises), en
 * JSON, à garder avec la séance (lot 33). `asOf` : null si le modèle a été modifié après ce jour (prévu d'alors perdu).
 */
async function plannedOf(db: SQLiteDatabase, slotId: string, asOf?: DayKey): Promise<string | null> {
  const p = await db.getFirstAsync<{ id: string; name: string; sourceId: string | null; deload: number; changed: string }>(
    "SELECT p.id, p.name, p.source_id AS sourceId, s.deload, date(p.updated_at, 'localtime') AS changed FROM slots s JOIN programs p ON p.id = s.program_id WHERE s.id = ?",
    slotId,
  );
  if (!p || (asOf && p.changed > asOf)) return null;
  const light = isDeloadSession({ deload: p.deload === 1 }, p);
  const list = await db.getAllAsync<PlannedExercise & { setsByHand: number | null }>(
    'SELECT measure_type_id AS typeId, kind, sets, sets_by_hand AS setsByHand, target, load FROM program_exercises WHERE program_id = ? AND measure_type_id IS NOT NULL ORDER BY position, rowid',
    p.id,
  );
  return JSON.stringify(list.map(({ setsByHand, ...e }): PlannedExercise => ({ ...e, sets: daySets({ sets: e.sets, setsByHand }, light) })));
}

/** Note le début de la séance d'un bloc (première série validée) ; sans effet si elle est déjà commencée. */
export async function startWorkout(db: SQLiteDatabase, slot: { id: string; date: DayKey; programId?: string | null }, nowMs: number) {
  const r = await db.runAsync(
    'INSERT OR IGNORE INTO workouts (id, slot_id, date, program_id, plan_id, started_ms) SELECT ?, ?, ?, ?, (SELECT plan_id FROM slots WHERE id = ?), ?',
    newId(),
    slot.id,
    slot.date,
    slot.programId ?? null,
    slot.id,
    Math.round(finite(nowMs)),
  );
  // Séance qui commence : son prévu est gardé tout de suite, même si elle n'est jamais finie.
  if (r.changes) await db.runAsync('UPDATE workouts SET planned = ? WHERE slot_id = ?', await plannedOf(db, slot.id), slot.id);
}

/**
 * Fin de séance : durée depuis le début noté, et prévu mis à jour (séance modifiée en cours de route).
 * Lot 36a : une durée déjà enregistrée ne change plus (« Pas fait » puis « Reprendre la séance » bien plus tard) ;
 * une séance saisie à la main (`started_ms` = 0) n'a pas de début, donc pas de durée calculée ; et la fin est la
 * dernière série notée, si l'écran n'est rouvert que plus tard.
 */
export async function finishWorkout(db: SQLiteDatabase, slotId: string, nowMs: number) {
  await db.runAsync(
    `UPDATE workouts SET duration_sec = CASE WHEN duration_sec IS NOT NULL OR started_ms <= 0 THEN duration_sec
       ELSE MAX(0, CAST((MIN(?, COALESCE((SELECT MAX(CAST(strftime('%s', m.created_at) AS INTEGER) * 1000) FROM measures m
         WHERE m.slot_id = workouts.slot_id AND CAST(strftime('%s', m.created_at) AS INTEGER) * 1000 > workouts.started_ms), ?)) - started_ms) / 1000 AS INTEGER)) END,
       planned = COALESCE(?, planned) WHERE slot_id = ?`,
    Math.round(finite(nowMs)),
    Math.round(finite(nowMs)),
    await plannedOf(db, slotId),
    slotId,
  );
}

/**
 * Séance finie avant la fin puis reprise (lot 58b) : elle reste faite, sa durée s'allonge du temps passé depuis `sinceMs`
 * (la reprise ou la série d'avant), et son prévu est relu. Sans effet tant que la séance n'a pas de durée.
 */
export async function extendWorkout(db: SQLiteDatabase, slotId: string, sinceMs: number, nowMs = Date.now()) {
  await db.runAsync(
    'UPDATE workouts SET duration_sec = duration_sec + ?, planned = COALESCE(?, planned) WHERE slot_id = ? AND duration_sec IS NOT NULL',
    Math.max(0, Math.round((finite(nowMs) - finite(sinceMs)) / 1000)),
    await plannedOf(db, slotId),
    slotId,
  );
}

/**
 * Repos en cours entre deux séries, gardé dans la séance (survit à l'écran quitté et à l'appli fermée) ;
 * null l'efface (repos passé, terminé ou séance finie).
 */
export async function setWorkoutRest(db: SQLiteDatabase, slotId: string, rest: { endAt: number; totalMs: number } | null) {
  await db.runAsync(
    'UPDATE workouts SET rest_end_ms = ?, rest_total_ms = ? WHERE slot_id = ?',
    rest ? Math.round(finite(rest.endAt)) : null,
    rest ? Math.max(0, Math.round(finite(rest.totalMs))) : null,
    slotId,
  );
}

/**
 * « Annuler la série » (lot 26) : retire la dernière série notée de cet exercice dans la séance et arrête le repos.
 * Plus aucune série notée : la séance redevient « prévue » (ligne de séance retirée : ni durée, ni trace dans
 * l'Analyse ou l'Historique). Rend le réalisé retiré, pour le remettre à l'écran ; null si rien à retirer.
 */
export async function undoLastSet(db: SQLiteDatabase, slotId: string, typeId: string): Promise<{ value: number; load: number | null; seconds: number | null } | null> {
  let undone: { value: number; load: number | null; seconds: number | null } | null = null;
  await inTransaction(db, async () => {
    const last = await db.getFirstAsync<{ id: string; value: number; load: number | null; seconds: number | null }>(
      'SELECT id, value, load, seconds FROM measures WHERE slot_id = ? AND type_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
      slotId,
      typeId,
    );
    if (!last) return;
    await db.runAsync('DELETE FROM measures WHERE id = ?', last.id);
    if (await db.getFirstAsync('SELECT 1 FROM measures WHERE slot_id = ?', slotId)) await db.runAsync('UPDATE workouts SET rest_end_ms = NULL, rest_total_ms = NULL WHERE slot_id = ?', slotId);
    else await db.runAsync('DELETE FROM workouts WHERE slot_id = ?', slotId);
    undone = { value: last.value, load: last.load, seconds: last.seconds };
  });
  return undone;
}

/** Dernière série notée de cet exercice dans la séance, celle que `undoLastSet` retirerait (lot 58a) ; null sinon. */
export async function lastNotedSet(db: SQLiteDatabase, slotId: string, typeId: string): Promise<{ id: string; value: number; load: number | null; seconds: number | null } | null> {
  return db.getFirstAsync('SELECT id, value, load, seconds FROM measures WHERE slot_id = ? AND type_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', slotId, typeId);
}

/** Corrige une série déjà notée (lot 58a) : son heure, son rang et le repos en cours ne changent pas. */
export async function correctSet(db: SQLiteDatabase, id: string, v: { value: number; load: number | null; seconds: number | null }) {
  await db.runAsync('UPDATE measures SET value = ?, load = ?, seconds = ? WHERE id = ?', Math.max(0, finite(v.value)), optional(v.load) || null, v.seconds == null ? null : Math.round(optional(v.seconds)!) || null, id);
}

/** Ressenti de l'effort (1 à 10), ou null pour l'effacer. */
export async function setWorkoutRpe(db: SQLiteDatabase, slotId: string, rpe: number | null) {
  if (rpe != null && (!Number.isInteger(rpe) || rpe < 1 || rpe > 10)) throw new Error('Ressenti invalide (1 à 10).');
  await db.runAsync('UPDATE workouts SET rpe = ? WHERE slot_id = ?', rpe, slotId);
}

/** Note de séance (écran de fin) : '' l'efface ; jamais plus de 500 caractères. */
export const WORKOUT_NOTE_MAX = 500;
export async function setWorkoutNote(db: SQLiteDatabase, slotId: string, note: string) {
  await db.runAsync('UPDATE workouts SET note = ? WHERE slot_id = ?', note.trim().slice(0, WORKOUT_NOTE_MAX), slotId);
}

/**
 * « Modifier » une séance faite (S2b) : séries corrigées, ajoutées ou retirées (seulement les exercices du modèle,
 * `typeIds`), durée, ressenti et note. Tout ou rien. Une séance cochée sans avoir été chronométrée reçoit sa ligne
 * de séance (comptée dans l'Analyse avec la durée saisie).
 */
export async function saveWorkoutEdit(
  db: SQLiteDatabase,
  slot: { id: string; date: DayKey; start: string; programId?: string | null },
  typeIds: string[],
  edit: WorkoutEdit,
) {
  const kept = edit.sets.filter((x) => x.id).map((x) => x.id!);
  await inTransaction(db, async () => {
    const existing = await db.getAllAsync<{ id: string; type_id: string; time: string }>('SELECT id, type_id, time FROM measures WHERE slot_id = ? ORDER BY created_at, rowid', slot.id);
    // Une série ajoutée se range après les autres : elle prend l'heure de la dernière notée.
    const time = existing.at(-1)?.time ?? (/^\d\d:\d\d$/.test(slot.start) ? slot.start : '12:00');
    for (const m of existing) if (typeIds.includes(m.type_id) && !kept.includes(m.id)) await db.runAsync('DELETE FROM measures WHERE id = ?', m.id);
    for (const x of edit.sets) {
      if (x.id) await db.runAsync('UPDATE measures SET value = ?, load = ?, seconds = ? WHERE id = ? AND slot_id = ?', finite(x.value), x.load || null, x.seconds || null, x.id, slot.id);
      else
        await db.runAsync(
          'INSERT INTO measures (id, date, type_id, value, time, slot_id, load, seconds) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          newId(),
          slot.date,
          x.typeId,
          finite(x.value),
          time,
          slot.id,
          x.load || null,
          x.seconds || null,
        );
    }
    const note = edit.note.trim().slice(0, WORKOUT_NOTE_MAX);
    const w = await db.getFirstAsync<{ id: string }>('SELECT id FROM workouts WHERE slot_id = ?', slot.id);
    if (w) await db.runAsync('UPDATE workouts SET duration_sec = ?, rpe = ?, note = ? WHERE id = ?', edit.durationSec, edit.rpe, note, w.id);
    else
      await db.runAsync(
        'INSERT INTO workouts (id, slot_id, date, program_id, plan_id, started_ms, duration_sec, rpe, note, planned) SELECT ?, ?, ?, ?, (SELECT plan_id FROM slots WHERE id = ?), 0, ?, ?, ?, ?',
        newId(),
        slot.id,
        slot.date,
        slot.programId ?? null,
        slot.id,
        edit.durationSec,
        edit.rpe,
        note,
        await plannedOf(db, slot.id, slot.date),
      );
    await db.runAsync("UPDATE slots SET done = 1, updated_at = datetime('now') WHERE id = ?", slot.id);
  });
}

// ——— Programmes importés ———

/** Ajoute une séance d'un programme : bloc Séance, catégorie Sport, rappel 15 min avant si elle a une heure. */
async function insertPlanSlot(
  db: SQLiteDatabase,
  s: { date: DayKey; start: string; end: string; untimed: boolean; title: string; programId: string; planId: string },
) {
  await db.runAsync(
    `INSERT INTO slots (id, date, start_time, end_time, title, habit_id, rule_id, done, kind, untimed, reminder_min, program_id, category_id, plan_id)
     VALUES (?, ?, ?, ?, ?, NULL, NULL, 0, 'seance', ?, ?, ?, (SELECT id FROM categories WHERE id = 'cat-sport' AND archived = 0), ?)`,
    newId(),
    s.date,
    s.start,
    s.end,
    s.title,
    s.untimed ? 1 : 0,
    s.untimed ? null : 15,
    s.programId,
    s.planId,
  );
}

/**
 * Importe un programme : ses modèles de séance, puis un bloc Séance (catégorie Sport, rappel 15 min si
 * l'heure est donnée) par séance, aux dates calculées depuis le lundi de la semaine 1. Tout ou rien.
 */
export async function importPlan(db: SQLiteDatabase, p: ImportedProgram, start: DayKey): Promise<string> {
  const planId = newId();
  const monday = mondayOf(start);
  const models = p.models.map((m) => ({ key: m.key, id: newId(), name: m.name.trim(), exercises: checkExercises(m.exercises) }));
  const sessions = datedSessions(p, monday);
  if (sessions.some((s) => !models.some((m) => m.key === s.model))) throw new Error('Séance datée sans ses exercices.');
  await inTransaction(db, async () => {
    await db.runAsync('INSERT INTO program_plans (id, name, weeks, start_date) VALUES (?, ?, ?, ?)', planId, p.name.trim(), p.weeks, monday);
    for (const m of models) await writeProgram(db, { id: m.id, isNew: true, name: m.name, exercises: m.exercises, planId });
    for (const s of sessions) {
      const m = models.find((x) => x.key === s.model)!;
      await insertPlanSlot(db, { ...s, untimed: !s.time, title: m.name, programId: m.id, planId });
    }
    // P3a : un modèle « Push A deload » du fichier devient Push A, sa semaine en deload (pas de modèle en double).
    await foldDeloadModels(db, monday, planId);
    if (p.deloadWeeks?.length) await writeDeloadWeeks(db, planId, (weeks) => [...weeks, ...p.deloadWeeks!]);
  });
  return planId;
}

/**
 * P3a : ajoute une séance au programme, ou change le modèle, le jour ou l'heure d'une séance à venir. Refusé si elle
 * a été cochée ou commencée entre-temps. Elle suit la semaine où elle tombe (deload ou non). Rappel : comme `savePlanSessionEdit`.
 */
export async function savePlanSession(db: SQLiteDatabase, planId: string, today: DayKey, s: PlanSessionInput) {
  if (s.date < today) throw new Error('Jour passé.');
  await inTransaction(db, async () => {
    if (!s.id) {
      if (!s.model) throw new Error('Séance à choisir.');
      await insertPlanSlot(db, { ...s, title: s.model.name.trim(), programId: s.model.id, planId });
    } else {
      const r = await db.runAsync(
        `UPDATE slots SET date = ?, start_time = ?, end_time = ?, untimed = ?,
           reminder_min = CASE WHEN ? = 1 THEN NULL ELSE COALESCE(reminder_min, 15) END,
           program_id = COALESCE(?, program_id), title = COALESCE(?, title), updated_at = datetime('now')
         WHERE id = ? AND plan_id = ? AND date >= ? AND done = 0
           AND id NOT IN (SELECT slot_id FROM measures WHERE slot_id IS NOT NULL)
           AND id NOT IN (SELECT slot_id FROM workouts)`,
        s.date,
        s.start,
        s.end,
        s.untimed ? 1 : 0,
        s.untimed ? 1 : 0,
        s.model?.id ?? null,
        s.model?.name.trim() ?? null,
        s.id,
        planId,
        today,
      );
      if (!r.changes) throw new Error('Séance déjà faite ou commencée.');
    }
    await refreshDeload(db, planId);
  });
}

/** « + » sur un jour d'un programme lancé (lot 57c) : une séance composée sur place, pour ce jour seulement. Tout ou rien. */
export async function addNewPlanSession(
  db: SQLiteDatabase,
  planId: string,
  today: DayKey,
  s: { date: DayKey; start: string; end: string; untimed: boolean; name: string; exercises: ExerciseInput[] },
) {
  if (s.date < today) throw new Error('Jour passé.');
  const [name, exercises] = [s.name.trim(), checkExercises(s.exercises)];
  if (!name || !exercises.length) throw new Error('Nom et au moins un exercice attendus.');
  const id = newId();
  await inTransaction(db, async () => {
    await writeProgram(db, { id, isNew: true, name, exercises, planId });
    await insertPlanSlot(db, { date: s.date, start: s.start, end: s.end, untimed: s.untimed, title: name, programId: id, planId });
    await refreshDeload(db, planId);
  });
}

/** P3a : interrupteur « Semaine deload ». Les séances faites ou commencées de la semaine ne changent pas. */
export async function setPlanDeload(db: SQLiteDatabase, planId: string, week: number, on: boolean) {
  if (!Number.isInteger(week) || week < 1) throw new Error('Semaine invalide.');
  await inTransaction(db, () => writeDeloadWeeks(db, planId, (weeks) => (on ? [...weeks, week] : weeks.filter((w) => w !== week))));
}

/**
 * Retire un programme : ses blocs à venir (à partir d'aujourd'hui) qui ne sont ni cochés ni commencés
 * sont supprimés ; les séances faites, leurs mesures et ses modèles (archivés) restent pour l'historique.
 * Renvoie le nombre de blocs supprimés.
 */
export async function removePlan(db: SQLiteDatabase, planId: string, today: DayKey): Promise<number> {
  let removed = 0;
  await inTransaction(db, async () => {
    const r = await db.runAsync(
      `DELETE FROM slots WHERE plan_id = ? AND date >= ? AND done = 0
         AND id NOT IN (SELECT slot_id FROM measures WHERE slot_id IS NOT NULL)
         AND id NOT IN (SELECT slot_id FROM workouts)`,
      planId,
      today,
    );
    removed = r.changes;
    await db.runAsync('UPDATE program_plans SET removed = 1 WHERE id = ?', planId);
    await db.runAsync("UPDATE programs SET archived = 1, updated_at = datetime('now') WHERE plan_id = ?", planId);
  });
  return removed;
}

/**
 * P2b : réimport d'un tableau (calculé par `planReimport`). Modèles créés ou réécrits, séances à venir non commencées
 * du programme supprimées (même règle que « Retirer ce programme »), puis séances du tableau ajoutées (rappel 15 min
 * si l'heure est donnée, comme à l'import). Les séances faites ou commencées restent. Tout ou rien ; renvoie le nombre
 * de séances ajoutées.
 */
export async function replacePlanSessions(db: SQLiteDatabase, planId: string, today: DayKey, r: Reimport): Promise<number> {
  const models = r.models.map((m) => ({ ...m, id: m.id ?? newId(), isNew: !m.id, exercises: checkExercises(m.exercises) }));
  if (r.sessions.some((s) => !models[s.model])) throw new Error('Séance datée sans ses exercices.');
  await inTransaction(db, async () => {
    for (const m of models) if (m.changed) await writeProgram(db, { id: m.id, isNew: m.isNew, name: m.name.trim(), exercises: m.exercises, planId });
    await db.runAsync(
      `DELETE FROM slots WHERE plan_id = ? AND date >= ? AND done = 0
         AND id NOT IN (SELECT slot_id FROM measures WHERE slot_id IS NOT NULL)
         AND id NOT IN (SELECT slot_id FROM workouts)`,
      planId,
      today,
    );
    for (const s of r.sessions) {
      const m = models[s.model];
      await insertPlanSlot(db, { ...s, title: m.name.trim(), programId: m.id, planId });
    }
    // P3b : types changés dans la colonne Type, y compris ceux d'exercices dont le modèle ne change pas.
    const types = r.types.length ? await db.getAllAsync<TypeRow>('SELECT id, name, unit, kind, archived, merged_into FROM measure_types ORDER BY created_at, rowid') : [];
    for (const t of r.types) {
      const found = findExerciseType(types, t.name, measureOf(t.kind));
      if (found) await db.runAsync('UPDATE measure_types SET exercise_type = ? WHERE id = ?', t.type, found.type.id);
    }
    await db.runAsync('UPDATE program_plans SET weeks = MAX(weeks, ?) WHERE id = ?', r.weeks, planId);
    await refreshDeload(db, planId);
    await foldDeloadModels(db, today, planId);
  });
  return r.sessions.length;
}

/**
 * Durée faite d'une étape de routine (méditation) ou d'une tuile « Lancer » de l'onglet Séances : enregistrée
 * comme mesure de durée, dans un type du même nom (repris ou créé), et l'habitude liée cochée s'il y en a une.
 * Tout ou rien.
 */
export async function saveTimedStep(
  db: SQLiteDatabase,
  s: { date: DayKey; time: string; habitId: string | null; name: string; seconds: number; slotId?: string | null; routineStep?: string | null },
) {
  const seconds = finite(s.seconds);
  await inTransaction(db, async () => {
    // Lot 18 : pratique lancée depuis un bloc d'Aujourd'hui → le bloc est coché (la pratique reste « hors séance »).
    if (s.slotId) await db.runAsync("UPDATE slots SET done = 1, updated_at = datetime('now') WHERE id = ?", s.slotId);
    // Lot 44a : pratique lancée depuis la routine du matin → l'étape est faite.
    if (s.routineStep) await db.runAsync('INSERT OR IGNORE INTO routine_checks (date, step_id) VALUES (?, ?)', s.date, s.routineStep);
    if (seconds > 0) {
      const found = await db.getFirstAsync<{ id: string }>(
        "SELECT id FROM measure_types WHERE archived = 0 AND kind = 'duree' AND lower(name) = lower(?) ORDER BY created_at, rowid LIMIT 1",
        s.name,
      );
      const typeId = found?.id ?? newId();
      if (!found) await db.runAsync("INSERT INTO measure_types (id, name, unit, kind) VALUES (?, ?, '', 'duree')", typeId, s.name);
      await db.runAsync('INSERT INTO measures (id, date, type_id, value, time, slot_id) VALUES (?, ?, ?, ?, ?, NULL)', newId(), s.date, typeId, Math.round(seconds), s.time);
    }
    // Tuile « Lancer » sans habitude liée (S3) : la pratique est enregistrée, rien n'est coché.
    if (!s.habitId) return;
    await markHabit(db, s.date, s.habitId, 'fait', s.time);
  });
}

// ——— Routine du matin (lot 44a) ———

/** Garde la routine telle qu'elle est ce jour-là ; sans étape, le jour n'a pas de routine. */
export async function saveRoutineDay(db: SQLiteDatabase, date: DayKey, steps: RoutineDayStep[]) {
  if (!steps.length) return void (await db.runAsync('DELETE FROM routine_days WHERE date = ?', date));
  await db.runAsync('INSERT INTO routine_days (date, steps) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET steps = excluded.steps', date, JSON.stringify(steps));
}

/** À appeler dans une transaction : bloc Séance de l'étape ce jour-là, repris s'il existe (séance quittée en route), sinon créé. */
async function routineSlot(db: SQLiteDatabase, date: DayKey, step: { key: string; label: string; programId: string; habitId?: string }): Promise<string> {
  const found = await db.getFirstAsync<{ id: string }>('SELECT id FROM slots WHERE date = ? AND routine_step = ? AND skipped = 0', date, step.key);
  if (found) {
    if (step.habitId) await db.runAsync("UPDATE slots SET habit_id = ?, updated_at = datetime('now') WHERE id = ?", step.habitId, found.id);
    return found.id;
  }
  const id = newId();
  await db.runAsync(
    "INSERT INTO slots (id, date, start_time, end_time, title, kind, untimed, program_id, routine_step, habit_id) VALUES (?, ?, '', '', ?, 'seance', 1, ?, ?, ?)",
    id,
    date,
    step.label,
    step.programId,
    step.key,
    step.habitId ?? null,
  );
  return id;
}

/** Blocs faits avant de régler la routine (`doneBeforeRoutine`) : rattachés à leur étape, qui compte comme faite. */
export async function attachDoneBlocks(db: SQLiteDatabase, date: DayKey, list: { slotId: string; step: Pick<MorningItem, 'key' | 'kind'> }[]) {
  await inTransaction(db, async () => {
    for (const { slotId, step } of list) {
      await db.runAsync("UPDATE slots SET routine_step = ?, updated_at = datetime('now') WHERE id = ?", step.key, slotId);
      if (step.kind === 'practice') await db.runAsync('INSERT OR IGNORE INTO routine_checks (date, step_id) VALUES (?, ?)', date, step.key);
    }
  });
}

/**
 * « Modifier » une séance de la routine (lot 57e1) : la liste change pour toutes les fois suivantes, blocs de la même
 * séance compris. Une séance passée, faite ou commencée garde la sienne (`freezePastSessions`) ; celle de ce matin, pas
 * encore commencée, prend la nouvelle même si elle avait été réglée à part.
 */
export async function saveRoutineProgram(db: SQLiteDatabase, programId: string, step: string, today: DayKey, list: ExerciseInput[]) {
  const exercises = checkExercises(list);
  if (!exercises.length) throw new Error('Au moins un exercice attendu.');
  await inTransaction(db, async () => {
    const model = await db.getFirstAsync<{ name: string }>('SELECT name FROM programs WHERE id = ?', programId);
    if (!model) throw new Error('Séance introuvable.');
    await freezePastSessions(db, programId, today, '');
    await writeProgram(db, { id: programId, isNew: false, name: model.name, exercises });
    await db.runAsync(
      `UPDATE slots SET program_id = ?, updated_at = datetime('now') WHERE date = ? AND routine_step = ? AND done = 0
         AND id NOT IN (SELECT slot_id FROM measures WHERE slot_id IS NOT NULL) AND id NOT IN (SELECT slot_id FROM workouts)`,
      programId,
      today,
      step,
    );
  });
}

/** Ouvre la séance d'une étape : renvoie son bloc, hors des listes du jour (`routineStep`). */
export async function openRoutineSession(db: SQLiteDatabase, date: DayKey, step: { key: string; label: string; programId: string; habitId?: string }): Promise<string> {
  let id = '';
  await inTransaction(db, async () => {
    id = await routineSlot(db, date, step);
  });
  return id;
}

/** « Fait » / « Pas fait » à la main (appui long). Le check-in n'a pas de coche : il est fait quand il est noté. */
export async function setRoutineStepDone(db: SQLiteDatabase, date: DayKey, step: Pick<MorningItem, 'key' | 'kind' | 'label' | 'habitId' | 'programId'>, on: boolean) {
  if (step.kind === 'habit' && step.habitId) return setHabitChecked(db, date, step.habitId, on);
  if (step.kind === 'practice') {
    if (on) await db.runAsync('INSERT OR IGNORE INTO routine_checks (date, step_id) VALUES (?, ?)', date, step.key);
    else await db.runAsync('DELETE FROM routine_checks WHERE date = ? AND step_id = ?', date, step.key);
  }
  if (step.kind !== 'session') return;
  await inTransaction(db, async () => {
    // Un jour passé ne connaît plus que l'étape : son modèle est dans l'identifiant.
    if (on) await routineSlot(db, date, { key: step.key, label: step.label, programId: step.programId ?? step.key.slice('session-'.length), habitId: step.habitId });
    await db.runAsync("UPDATE slots SET done = ?, updated_at = datetime('now') WHERE date = ? AND routine_step = ?", on ? 1 : 0, date, step.key);
  });
  if (step.habitId) await setHabitChecked(db, date, step.habitId, on);
}
