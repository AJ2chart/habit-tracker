import type { SQLiteDatabase } from 'expo-sqlite';

import {
  addDays,
  isChecked,
  plannedOccurrences,
  parseAnswers,
  type BlockFields,
  type Data,
  type DayKey,
  type DayOffKind,
  type Energy,
  type Goal,
  type ExerciseKind,
  type MeasureKind,
  type Mood,
  type PriorityKept,
  type RecurringRule,
  type Slot,
  CATEGORY_NAME_MAX,
} from '@/logic';

import { newId } from './repo';
import { inTransaction, serial } from './serial';

/** Coche ou décoche une habitude ce jour-là ; les créneaux liés suivent. */
export async function setHabitChecked(db: SQLiteDatabase, date: DayKey, habitId: string, on: boolean) {
  await inTransaction(db, async () => {
    if (on) await db.runAsync('INSERT OR IGNORE INTO habit_checks (habit_id, date) VALUES (?, ?)', habitId, date);
    else await db.runAsync('DELETE FROM habit_checks WHERE habit_id = ? AND date = ?', habitId, date);
    await db.runAsync(
      "UPDATE slots SET done = ?, updated_at = datetime('now') WHERE date = ? AND habit_id = ?",
      on ? 1 : 0,
      date,
      habitId,
    );
  });
}

/** Coche ou décoche un créneau ; s'il est lié à une habitude, l'habitude suit. */
export async function setSlotDone(
  db: SQLiteDatabase,
  slot: { id: string; date: DayKey; habitId: string | null },
  done: boolean,
) {
  if (slot.habitId) return setHabitChecked(db, slot.date, slot.habitId, done);
  await db.runAsync("UPDATE slots SET done = ?, updated_at = datetime('now') WHERE id = ?", done ? 1 : 0, slot.id);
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
) {
  const done = s.habitId ? isChecked(data, s.date, s.habitId) : false;
  const id = newId();
  await db.runAsync(
    'INSERT INTO slots (id, date, start_time, end_time, title, habit_id, rule_id, done, kind, untimed, reminder_min, measure_ids, program_id, category_id, note) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)',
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
    s.note ?? '',
  );
  return id;
}

export async function addRule(db: SQLiteDatabase, r: Omit<RecurringRule, 'id'>) {
  const id = newId();
  await db.runAsync(
    'INSERT INTO recurring_rules (id, title, start_time, end_time, habit_id, type, days, from_date, until_date, kind, untimed, reminder_min, work, measure_ids, program_id, category_id, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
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
    r.note ?? '',
  );
  return id;
}

/** Crée les occurrences des tâches répétées qui manquent pour ce jour. Renvoie le nombre créé. */
export async function ensureOccurrences(db: SQLiteDatabase, data: Data, day: DayKey): Promise<number> {
  const missing = plannedOccurrences(data, day, newId);
  if (!missing.length) return 0;
  await inTransaction(db, async () => {
    for (const s of missing)
      await db.runAsync(
        'INSERT INTO slots (id, date, start_time, end_time, title, habit_id, rule_id, done, kind, untimed, reminder_min, measure_ids, program_id, category_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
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
      );
  });
  return missing.length;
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
) {
  const has = (k: keyof typeof patch) => Object.prototype.hasOwnProperty.call(patch, k);
  if (patch.untimed === false && (!patch.start || !patch.end)) throw new Error('Heure de début et de fin attendues.');
  if (patch.title != null && !patch.title.trim()) throw new Error('Titre attendu.');
  const [start, end] = patch.untimed ? ['', ''] : [patch.start ?? null, patch.end ?? null];
  const rem = has('reminderMin') ? reminder(patch.reminderMin) : null;
  await inTransaction(db, async () => {
    if (patch.date) {
      const cur = await db.getFirstAsync<{ date: string; rule_id: string | null; title: string }>('SELECT date, rule_id, title FROM slots WHERE id = ?', id);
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
    }
    await db.runAsync(
      `UPDATE slots SET kind = COALESCE(?, kind), untimed = COALESCE(?, untimed),
         start_time = CASE WHEN ? THEN ? ELSE start_time END, end_time = CASE WHEN ? THEN ? ELSE end_time END,
         reminder_min = CASE WHEN ? THEN ? ELSE reminder_min END, measure_ids = COALESCE(?, measure_ids),
         program_id = CASE WHEN ? THEN ? ELSE program_id END,
         category_id = CASE WHEN ? THEN ? ELSE category_id END,
         habit_id = CASE WHEN ? THEN ? ELSE habit_id END,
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
      has('habitId') ? 1 : 0,
      patch.habitId ?? null,
      patch.title?.trim() ?? null,
      patch.date ?? null,
      patch.note ?? null,
      id,
    );
  });
}

/** Copie d'un bloc le même jour (bloc ponctuel, pas coché, sans report). Renvoie l'identifiant de la copie. */
export async function duplicateSlot(db: SQLiteDatabase, slot: Slot, data: Data, ruleNote = '') {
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
      note: slot.note || ruleNote,
    },
    data,
  );
}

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
 * sont concernées. Renvoie le nombre de tâches reportées.
 */
export async function carryOverTasks(db: SQLiteDatabase, today: DayKey): Promise<number> {
  return serial(async () => {
    const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'carry_from'");
    if (!row) {
      await db.runAsync("INSERT OR IGNORE INTO settings (key, value) VALUES ('carry_from', ?)", today);
      return 0;
    }
    const r = await db.runAsync(
      `UPDATE slots SET carried = carried + CAST(julianday(?) - julianday(date) AS INTEGER), date = ?, updated_at = datetime('now')
       WHERE date < ? AND date >= ? AND untimed = 1 AND rule_id IS NULL AND habit_id IS NULL AND done = 0 AND skipped = 0 AND kind = 'tache'`,
      today,
      today,
      today,
      row.value,
    );
    return r.changes;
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

/** Supprime un bloc ; ses mesures restent (détachées du bloc). */
export async function deleteSlot(db: SQLiteDatabase, slotId: string) {
  await inTransaction(db, async () => {
    await db.runAsync('UPDATE measures SET slot_id = NULL WHERE slot_id = ?', slotId);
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
  await db.runAsync('INSERT INTO habits (id, name, per_week) VALUES (?, ?, ?)', newId(), name, perWeek);
}

// ——— Habitudes ———

export async function updateHabit(db: SQLiteDatabase, id: string, name: string, perWeek: number) {
  await db.runAsync("UPDATE habits SET name = ?, per_week = ?, updated_at = datetime('now') WHERE id = ?", name, perWeek, id);
}

/** Archive une habitude : elle disparaît des écrans, son historique reste. */
export async function archiveHabit(db: SQLiteDatabase, id: string) {
  await db.runAsync("UPDATE habits SET archived = 1, updated_at = datetime('now') WHERE id = ?", id);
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
  const has = (k: keyof typeof r) => Object.prototype.hasOwnProperty.call(r, k);
  const rem = reminder(r.reminderMin);
  await inTransaction(db, async () => {
    await clearFutureOccurrences(db, id, today);
    await db.runAsync(
      `UPDATE recurring_rules SET title = ?, start_time = ?, end_time = ?, habit_id = ?, type = ?, days = ?,
         kind = COALESCE(?, kind), untimed = COALESCE(?, untimed), work = COALESCE(?, work),
         reminder_min = CASE WHEN ? THEN ? ELSE reminder_min END, measure_ids = COALESCE(?, measure_ids),
         program_id = CASE WHEN ? THEN ? ELSE program_id END,
         category_id = CASE WHEN ? THEN ? ELSE category_id END, note = COALESCE(?, note),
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
      r.note ?? null,
      id,
    );
  });
}

/**
 * Retire un bloc « juste aujourd'hui » (glisser vers la gauche). Un bloc répété reste en base,
 * marqué retiré, pour que la répétition ne le recrée pas ; un bloc unique est supprimé.
 */
export async function skipSlot(db: SQLiteDatabase, slot: { id: string; ruleId: string | null }) {
  if (!slot.ruleId) return deleteSlot(db, slot.id);
  await db.runAsync("UPDATE slots SET skipped = 1, updated_at = datetime('now') WHERE id = ?", slot.id);
}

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

// ——— Objectifs ———

export async function addGoal(db: SQLiteDatabase, g: Omit<Goal, 'id'>) {
  await db.runAsync(
    'INSERT INTO goals (id, level, parent_id, title, kind, habit_id, current, target, unit, step, period_start, end_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    newId(),
    g.level,
    g.parentId,
    g.title,
    g.kind,
    g.kind === 'habit' ? g.habitId ?? null : null,
    g.current ?? 0,
    g.target,
    g.unit ?? '',
    g.step ?? 1,
    g.periodStart,
    g.kind === 'habit' ? g.endDate ?? null : null,
  );
}

export async function updateGoal(
  db: SQLiteDatabase,
  id: string,
  g: { title: string; target: number; current?: number; unit?: string; step?: number; parentId: string | null },
) {
  await db.runAsync(
    "UPDATE goals SET title = ?, target = ?, current = COALESCE(?, current), unit = COALESCE(?, unit), step = COALESCE(?, step), parent_id = ?, updated_at = datetime('now') WHERE id = ?",
    g.title,
    g.target,
    g.current ?? null,
    g.unit ?? null,
    g.step ?? null,
    g.parentId,
    id,
  );
}

/** Ajoute le pas de l'objectif manuel, sans dépasser la cible. */
export async function incrementGoal(db: SQLiteDatabase, id: string) {
  await db.runAsync("UPDATE goals SET current = MIN(target, current + step), updated_at = datetime('now') WHERE id = ?", id);
}

/** Archive un objectif et détache ses sous-objectifs. */
export async function archiveGoal(db: SQLiteDatabase, id: string) {
  await inTransaction(db, async () => {
    await db.runAsync("UPDATE goals SET archived = 1, updated_at = datetime('now') WHERE id = ?", id);
    await db.runAsync("UPDATE goals SET parent_id = NULL, updated_at = datetime('now') WHERE parent_id = ?", id);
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

/** Valide (ou dé-valide) le planning du jour. */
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
}

/** Enregistre plusieurs mesures d'un coup (une séance, par exemple) : toutes ou aucune. */
export async function addMeasures(db: SQLiteDatabase, list: MeasureInput[]): Promise<string[]> {
  const rows = list.map((m) => ({ ...m, id: newId(), value: finite(m.value) }));
  if (!rows.length) return [];
  await inTransaction(db, async () => {
    for (const m of rows)
      await db.runAsync(
        'INSERT INTO measures (id, date, type_id, value, time, slot_id) VALUES (?, ?, ?, ?, ?, ?)',
        m.id,
        m.date,
        m.typeId,
        m.value,
        m.time,
        m.slotId ?? null,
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

// ——— Programmes de séance ———

export interface ExerciseInput {
  name: string;
  kind: ExerciseKind;
  sets: number;
  target: number;
  restSec: number;
}

const whole = (v: number, min: number, what: string) => {
  if (!Number.isInteger(v) || v < min) throw new Error(`${what} invalide.`);
  return v;
};

/**
 * Crée (id absent) ou modifie un programme et remplace sa liste d'exercices, dans l'ordre donné.
 * Chaque exercice note ses séries dans un type de mesure du même nom (répétitions, ou durée),
 * repris s'il existe déjà, créé sinon : l'historique d'un exercice reste groupé d'une séance à l'autre.
 * Tout passe ou rien ne change. Renvoie l'id du programme.
 */
export async function saveProgram(db: SQLiteDatabase, p: { id?: string; name: string; exercises: ExerciseInput[] }): Promise<string> {
  const name = p.name.trim();
  if (!name) throw new Error('Nom du programme attendu.');
  const list = p.exercises.map((e) => ({
    name: e.name.trim(),
    kind: e.kind,
    sets: whole(e.sets, 1, 'Nombre de séries'),
    target: whole(e.target, 1, 'Objectif'),
    restSec: whole(e.restSec, 0, 'Temps de repos'),
  }));
  if (list.some((e) => !e.name)) throw new Error("Nom d'exercice attendu.");
  if (list.some((e) => e.kind !== 'reps' && e.kind !== 'duree')) throw new Error("Type d'exercice invalide.");
  const id = p.id ?? newId();
  await inTransaction(db, async () => {
    if (p.id) await db.runAsync("UPDATE programs SET name = ?, updated_at = datetime('now') WHERE id = ?", name, id);
    else await db.runAsync('INSERT INTO programs (id, name) VALUES (?, ?)', id, name);
    await db.runAsync('DELETE FROM program_exercises WHERE program_id = ?', id);
    for (const [i, e] of list.entries()) {
      const kind: MeasureKind = e.kind === 'reps' ? 'nombre' : 'duree';
      const found = await db.getFirstAsync<{ id: string }>(
        'SELECT id FROM measure_types WHERE archived = 0 AND kind = ? AND lower(name) = lower(?) ORDER BY created_at, rowid LIMIT 1',
        kind,
        e.name,
      );
      let typeId = found?.id;
      if (!typeId) {
        typeId = newId();
        await db.runAsync('INSERT INTO measure_types (id, name, unit, kind) VALUES (?, ?, ?, ?)', typeId, e.name, e.kind === 'reps' ? 'répétitions' : '', kind);
      }
      await db.runAsync(
        'INSERT INTO program_exercises (id, program_id, position, name, kind, sets, target, rest_sec, measure_type_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        newId(),
        id,
        i,
        e.name,
        e.kind,
        e.sets,
        e.target,
        e.restSec,
        typeId,
      );
    }
  });
  return id;
}

/** Archive un programme : il n'est plus proposé ; les blocs liés et les mesures restent. */
export async function archiveProgram(db: SQLiteDatabase, id: string) {
  await db.runAsync("UPDATE programs SET archived = 1, updated_at = datetime('now') WHERE id = ?", id);
}

/**
 * Durée faite d'une étape de routine (méditation) : enregistrée comme mesure de durée, dans un type
 * du même nom que l'étape (repris ou créé), et l'habitude de l'étape est cochée. Tout ou rien.
 */
export async function saveTimedStep(
  db: SQLiteDatabase,
  s: { date: DayKey; time: string; habitId: string; name: string; seconds: number },
) {
  const seconds = finite(s.seconds);
  await inTransaction(db, async () => {
    if (seconds > 0) {
      const found = await db.getFirstAsync<{ id: string }>(
        "SELECT id FROM measure_types WHERE archived = 0 AND kind = 'duree' AND lower(name) = lower(?) ORDER BY created_at, rowid LIMIT 1",
        s.name,
      );
      const typeId = found?.id ?? newId();
      if (!found) await db.runAsync("INSERT INTO measure_types (id, name, unit, kind) VALUES (?, ?, '', 'duree')", typeId, s.name);
      await db.runAsync('INSERT INTO measures (id, date, type_id, value, time, slot_id) VALUES (?, ?, ?, ?, ?, NULL)', newId(), s.date, typeId, Math.round(seconds), s.time);
    }
    await db.runAsync('INSERT OR IGNORE INTO habit_checks (habit_id, date) VALUES (?, ?)', s.habitId, s.date);
    await db.runAsync("UPDATE slots SET done = 1, updated_at = datetime('now') WHERE date = ? AND habit_id = ?", s.date, s.habitId);
  });
}
