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
  type MeasureKind,
  type Mood,
  type PriorityKept,
  type RecurringRule,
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
  s: { date: DayKey; start: string; end: string; title: string; habitId: string | null } & BlockFields,
  data: Data,
) {
  const done = s.habitId ? isChecked(data, s.date, s.habitId) : false;
  const id = newId();
  await db.runAsync(
    'INSERT INTO slots (id, date, start_time, end_time, title, habit_id, rule_id, done, kind, untimed, reminder_min, measure_ids) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)',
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
  );
  return id;
}

export async function addRule(db: SQLiteDatabase, r: Omit<RecurringRule, 'id'>) {
  const id = newId();
  await db.runAsync(
    'INSERT INTO recurring_rules (id, title, start_time, end_time, habit_id, type, days, from_date, until_date, kind, untimed, reminder_min, work, measure_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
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
        'INSERT INTO slots (id, date, start_time, end_time, title, habit_id, rule_id, done, kind, untimed, reminder_min, measure_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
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
      );
  });
  return missing.length;
}

export async function saveSlotNote(db: SQLiteDatabase, slotId: string, note: string) {
  await db.runAsync("UPDATE slots SET note = ?, updated_at = datetime('now') WHERE id = ?", note, slotId);
}

/**
 * Modifie le type, l'heure ou le rappel d'un bloc : seuls les champs fournis changent.
 * Passer untimed: true vide les heures ; untimed: false demande start et end.
 */
export async function updateSlotBlock(
  db: SQLiteDatabase,
  id: string,
  patch: BlockFields & { start?: string; end?: string },
) {
  const has = (k: keyof typeof patch) => Object.prototype.hasOwnProperty.call(patch, k);
  if (patch.untimed === false && (!patch.start || !patch.end)) throw new Error('Heure de début et de fin attendues.');
  const [start, end] = patch.untimed ? ['', ''] : [patch.start ?? null, patch.end ?? null];
  await db.runAsync(
    `UPDATE slots SET kind = COALESCE(?, kind), untimed = COALESCE(?, untimed),
       start_time = CASE WHEN ? THEN ? ELSE start_time END, end_time = CASE WHEN ? THEN ? ELSE end_time END,
       reminder_min = CASE WHEN ? THEN ? ELSE reminder_min END, measure_ids = COALESCE(?, measure_ids),
       updated_at = datetime('now') WHERE id = ?`,
    patch.kind ?? null,
    patch.untimed == null ? null : patch.untimed ? 1 : 0,
    start != null ? 1 : 0,
    start,
    end != null ? 1 : 0,
    end,
    has('reminderMin') ? 1 : 0,
    reminder(patch.reminderMin),
    patch.measureIds ? ids(patch.measureIds) : null,
    id,
  );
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
 * Type, sans heure, rappel et « lié au travail » ne changent que s'ils sont fournis.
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
}

/**
 * Enregistre l'entrée du matin : seuls les champs fournis changent (humeur, priorité, une réponse…),
 * pour qu'un champ enregistré n'écrase pas la saisie d'un autre.
 */
export function saveMorning(db: SQLiteDatabase, date: DayKey, patch: MorningPatch): Promise<void> {
  const run = async () => {
    const row = await db.getFirstAsync<{ mood: number | null; energy: number | null; note: string; answers: string; priority_kept: number | null }>(
      'SELECT mood, energy, note, answers, priority_kept FROM morning_entries WHERE date = ?',
      date,
    );
    const answers = parseAnswers(row?.answers);
    for (const [id, text] of Object.entries(patch.answers ?? {})) {
      if (text) answers[id] = text;
      else delete answers[id];
    }
    const has = <K extends keyof MorningPatch>(k: K) => Object.prototype.hasOwnProperty.call(patch, k);
    await db.runAsync(
      `INSERT INTO morning_entries (date, mood, energy, note, answers, priority_kept) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(date) DO UPDATE SET mood = excluded.mood, energy = excluded.energy, note = excluded.note,
         answers = excluded.answers, priority_kept = excluded.priority_kept, updated_at = datetime('now')`,
      date,
      has('mood') ? (patch.mood ?? null) : (row?.mood ?? null),
      has('energy') ? (patch.energy ?? null) : (row?.energy ?? null),
      has('note') ? (patch.note ?? '') : (row?.note ?? ''),
      JSON.stringify(answers),
      has('priorityKept') ? (patch.priorityKept ?? null) : (row?.priority_kept ?? null),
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
