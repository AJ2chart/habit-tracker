import type { SQLiteDatabase } from 'expo-sqlite';

import { canMerge, type DayKey, type MeasureKind } from '@/logic';

import { newId } from './repo';
import { inTransaction } from './serial';

// Fusion d'exercices (lot 15c) et son annulation (lot 31b). La fusion note ce qu'elle déplace sur l'exercice qui
// disparaît (`measure_types.merge_log`, en JSON, donc dans la sauvegarde chiffrée comme le reste) ; l'annulation le relit.

type Row = { id: string; name: string; unit: string; kind: MeasureKind; archived: number; merged_into: string | null; exercise_type: string | null; retex: string; merge_log: string | null };

interface MergeLog {
  /** Exercice gardé au moment de la fusion (il a pu être fusionné à son tour depuis) */
  into: string;
  /** L'exercice gardé, sans type choisi, a pris celui de l'autre */
  typed: boolean;
  /** L'exercice gardé, sans retex, a pris celui de l'autre (lot 58c ; absent d'une fusion d'avant) */
  retexed?: boolean;
  /** Séries déplacées */
  measures: string[];
  /** Exercices des modèles déplacés, avec leur nom d'avant */
  exercises: { id: string; name: string }[];
  /** Mesures « à noter » d'avant, par bloc et par répétition */
  slots: { id: string; ids: string[] }[];
  recurring_rules: { id: string; ids: string[] }[];
  /** Exercices déjà fusionnés dans celui qui disparaît */
  aliases: string[];
  /** Blocs où l'un des deux était déjà noté : toute autre séance a été faite depuis la fusion */
  sessions: string[];
}

const SLOT_TABLES = ['slots', 'recurring_rules'] as const;
const getType = (db: SQLiteDatabase, id: string) => db.getFirstAsync<Row>('SELECT * FROM measure_types WHERE id = ?', id);
const setLog = (db: SQLiteDatabase, id: string, log: MergeLog | null) => db.runAsync('UPDATE measure_types SET merge_log = ? WHERE id = ?', log && JSON.stringify(log), id);
const replaced = (ids: string[], from: string, into: string) => [...new Set(ids.map((x) => (x === from ? into : x)))];
const sessionsOf = async (db: SQLiteDatabase, typeId: string) =>
  (await db.getAllAsync<{ slot_id: string }>('SELECT DISTINCT slot_id FROM measures WHERE type_id = ? AND slot_id IS NOT NULL', typeId)).map((r) => r.slot_id);

/**
 * Fusionne l'exercice `fromId` dans `intoId`, sans rien perdre : séries notées, exercices des modèles (qui prennent
 * le nom gardé), mesures « à noter » des blocs et des répétitions passent à `intoId` ; `fromId` est archivé avec
 * `merged_into`, pour que son nom, à l'import, mène à l'exercice gardé. Tout ou rien, et annulable (`undoMerge`).
 */
export async function mergeExercises(db: SQLiteDatabase, fromId: string, intoId: string) {
  await inTransaction(db, async () => {
    const from = await getType(db, fromId);
    const into = await getType(db, intoId);
    if (!from || !into || from.merged_into || into.merged_into || into.archived) throw new Error('Exercice introuvable.');
    if (!canMerge(from, into)) throw new Error('Ces deux exercices ne se notent pas de la même façon.');
    const aliases = await db.getAllAsync<Row>('SELECT * FROM measure_types WHERE merged_into = ?', fromId);
    const intoSessions = await sessionsOf(db, intoId);
    const log: MergeLog = {
      into: intoId,
      typed: !into.exercise_type && !!from.exercise_type,
      retexed: !into.retex && !!from.retex,
      measures: (await db.getAllAsync<{ id: string }>('SELECT id FROM measures WHERE type_id = ?', fromId)).map((r) => r.id),
      exercises: await db.getAllAsync<{ id: string; name: string }>('SELECT id, name FROM program_exercises WHERE measure_type_id = ?', fromId),
      slots: [],
      recurring_rules: [],
      aliases: aliases.map((r) => r.id),
      sessions: [...new Set([...(await sessionsOf(db, fromId)), ...intoSessions])],
    };
    // P3b : le type choisi pour l'exercice gardé reste ; sinon il reprend celui de l'autre.
    if (log.typed) await db.runAsync('UPDATE measure_types SET exercise_type = ? WHERE id = ?', from.exercise_type, intoId);
    // Lot 58c : même règle pour le retex. Celui qui n'est pas gardé reste sur l'exercice disparu, et revient avec lui.
    if (log.retexed) await db.runAsync('UPDATE measure_types SET retex = ? WHERE id = ?', from.retex, intoId);
    await db.runAsync('UPDATE measures SET type_id = ? WHERE type_id = ?', intoId, fromId);
    await db.runAsync('UPDATE program_exercises SET measure_type_id = ?, name = ? WHERE measure_type_id = ?', intoId, into.name, fromId);
    for (const table of SLOT_TABLES) {
      const rows = await db.getAllAsync<{ id: string; measure_ids: string }>(`SELECT id, measure_ids FROM ${table} WHERE measure_ids LIKE ?`, `%${fromId}%`);
      for (const r of rows) {
        const ids = JSON.parse(r.measure_ids) as string[];
        log[table].push({ id: r.id, ids });
        await db.runAsync(`UPDATE ${table} SET measure_ids = ? WHERE id = ?`, JSON.stringify(replaced(ids, fromId, intoId)), r.id);
      }
    }
    // Un nom déjà fusionné dans `fromId` mène désormais à `intoId` ; ses séances « d'avant » comptent aussi celles de `intoId`.
    for (const a of aliases)
      if (a.merge_log) {
        const old = JSON.parse(a.merge_log) as MergeLog;
        await setLog(db, a.id, { ...old, sessions: [...new Set([...old.sessions, ...intoSessions])] });
      }
    await db.runAsync("UPDATE measure_types SET merged_into = ?, updated_at = datetime('now') WHERE merged_into = ?", intoId, fromId);
    await db.runAsync("UPDATE measure_types SET archived = 1, merged_into = ?, merge_log = ?, updated_at = datetime('now') WHERE id = ?", intoId, JSON.stringify(log), fromId);
  });
}

/**
 * Annule la fusion de `id` : il revient avec son nom, ses séries et sa place dans les modèles, les blocs et les
 * répétitions. Ce qui a été noté ou ajouté depuis reste sur l'exercice gardé. Une fusion d'avant le lot 31b n'a pas
 * de trace : refusée. Tout ou rien.
 */
export async function undoMerge(db: SQLiteDatabase, id: string) {
  await inTransaction(db, async () => {
    const type = await getType(db, id);
    const kept = type?.merged_into ? await getType(db, type.merged_into) : null;
    if (!type?.merge_log || !kept) throw new Error('Cette fusion ne peut pas être annulée.');
    const log = JSON.parse(type.merge_log) as MergeLog;
    await keepSessionsSince(db, log, kept.id);

    for (const m of log.measures) await db.runAsync('UPDATE measures SET type_id = ? WHERE id = ? AND type_id = ?', id, m, kept.id);
    for (const e of log.exercises) await db.runAsync('UPDATE program_exercises SET measure_type_id = ?, name = ? WHERE id = ? AND measure_type_id = ?', id, e.name, e.id, kept.id);
    for (const table of SLOT_TABLES)
      for (const s of log[table]) {
        const row = await db.getFirstAsync<{ measure_ids: string }>(`SELECT measure_ids FROM ${table} WHERE id = ?`, s.id);
        if (!row) continue;
        const now = JSON.parse(row.measure_ids) as string[];
        // Liste d'avant, l'exercice gardé étant peut-être passé dans un autre depuis.
        const before = replaced(s.ids, log.into, kept.id);
        const untouched = JSON.stringify(replaced(before, id, kept.id)) === JSON.stringify(now);
        // Liste changée depuis : on y remet seulement cet exercice, à la place ou à côté de celui qui l'avait repris.
        const back = untouched ? before : now.flatMap((x) => (x !== kept.id ? [x] : before.includes(kept.id) ? [x, id] : [id]));
        await db.runAsync(`UPDATE ${table} SET measure_ids = ? WHERE id = ?`, JSON.stringify(back), s.id);
      }
    for (const a of log.aliases) await db.runAsync("UPDATE measure_types SET merged_into = ?, updated_at = datetime('now') WHERE id = ? AND merged_into = ?", id, a, kept.id);
    if (log.typed && log.into === kept.id && kept.exercise_type === type.exercise_type) await db.runAsync('UPDATE measure_types SET exercise_type = NULL WHERE id = ?', kept.id);
    if (log.retexed) await takeBackRetex(db, log.into, type.retex);
    await db.runAsync("UPDATE measure_types SET archived = 0, merged_into = NULL, merge_log = NULL, updated_at = datetime('now') WHERE id = ?", id);

    // Les autres fusions ne doivent plus reprendre ce qui vient de revenir ici.
    const [measures, exercises] = [new Set(log.measures), new Set(log.exercises.map((e) => e.id))];
    for (const t of await db.getAllAsync<Row>('SELECT * FROM measure_types WHERE merged_into = ? AND merge_log IS NOT NULL', kept.id)) {
      const other = JSON.parse(t.merge_log!) as MergeLog;
      await setLog(db, t.id, {
        ...other,
        measures: other.measures.filter((m) => !measures.has(m)),
        exercises: other.exercises.filter((e) => !exercises.has(e.id)),
        aliases: other.aliases.filter((a) => a !== id),
      });
    }
  });
}

/** Retex prêté par une fusion annulée : retiré de l'exercice gardé, et de ceux qui l'ont repris de lui depuis. Réécrit entre-temps, il reste. */
async function takeBackRetex(db: SQLiteDatabase, from: string, retex: string) {
  let id: string | null = from;
  while (id) {
    const t: Row | null = await getType(db, id);
    if (!t || t.retex !== retex) return;
    await db.runAsync("UPDATE measure_types SET retex = '' WHERE id = ?", id);
    const log: MergeLog | null = t.merge_log ? (JSON.parse(t.merge_log) as MergeLog) : null;
    id = log?.retexed ? log.into : null;
  }
}

/**
 * Copie cachée d'un modèle, comme « Juste aujourd'hui », aux dates du modèle : elle ne passe pas pour le dernier modèle
 * créé (tuiles), ni pour un modèle changé aujourd'hui (prévu d'une séance passée). `twins` : exercice du modèle → sa copie.
 */
async function copyModel(db: SQLiteDatabase, modelId: string): Promise<{ copy: string; twins: [string, string][] }> {
  const copy = newId();
  await db.runAsync(
    "INSERT INTO programs (id, name, source_id, plan_id, created_at, updated_at) SELECT ?, name, id, plan_id, datetime(created_at, '-1 second'), updated_at FROM programs WHERE id = ?",
    copy,
    modelId,
  );
  const twins: [string, string][] = [];
  for (const e of await db.getAllAsync<{ id: string }>('SELECT id FROM program_exercises WHERE program_id = ? ORDER BY position, rowid', modelId)) {
    const id = newId();
    twins.push([e.id, id]);
    await db.runAsync(
      `INSERT INTO program_exercises (id, program_id, position, name, kind, sets, sets_by_hand, target, rest_sec, measure_type_id, load, load_set, note, intervals)
       SELECT ?, ?, position, name, kind, sets, sets_by_hand, target, rest_sec, measure_type_id, load, load_set, note, intervals FROM program_exercises WHERE id = ?`,
      id,
      copy,
      e.id,
    );
  }
  return { copy, twins };
}

/**
 * Avant de changer un modèle pour les séances à venir (lot 57a) : chaque séance passée, faite ou commencée qui le lit
 * garde le contenu d'aujourd'hui dans sa propre copie, sinon l'historique changerait avec lui. `exceptSlot` : la séance
 * en train d'être changée. Une fusion d'exercices faite avant reste annulable (la copie est notée avec elle). À appeler
 * dans une transaction.
 */
export async function freezePastSessions(db: SQLiteDatabase, modelId: string, today: DayKey, exceptSlot: string) {
  const rows = await db.getAllAsync<{ id: string }>(
    `SELECT id FROM slots WHERE program_id = ? AND (date < ? OR done = 1
       OR id IN (SELECT slot_id FROM measures WHERE slot_id IS NOT NULL) OR id IN (SELECT slot_id FROM workouts))
     UNION SELECT slot_id AS id FROM workouts WHERE program_id = ?`,
    modelId,
    today,
    modelId,
  );
  const twins = new Map<string, string[]>();
  for (const { id } of rows) {
    if (id === exceptSlot) continue;
    const r = await copyModel(db, modelId);
    for (const [from, to] of r.twins) twins.set(from, [...(twins.get(from) ?? []), to]);
    await db.runAsync('UPDATE slots SET program_id = ? WHERE id = ? AND program_id = ?', r.copy, id, modelId);
    await db.runAsync('UPDATE workouts SET program_id = ? WHERE slot_id = ? AND program_id = ?', r.copy, id, modelId);
  }
  if (!twins.size) return;
  for (const t of await db.getAllAsync<Row>('SELECT * FROM measure_types WHERE merge_log IS NOT NULL')) {
    const log = JSON.parse(t.merge_log!) as MergeLog;
    const more = log.exercises.flatMap((e) => (twins.get(e.id) ?? []).map((id) => ({ id, name: e.name })));
    if (more.length) await setLog(db, t.id, { ...log, exercises: [...log.exercises, ...more] });
  }
}

/**
 * Séances notées depuis la fusion, sur l'exercice gardé : leur modèle va reprendre l'autre exercice, et leurs séries
 * ne s'afficheraient plus dans l'historique. Chacune garde une copie de sa séance telle qu'elle a été faite, comme
 * « Juste aujourd'hui ». Une copie ou une séance libre n'a pas de modèle à rendre : elle reste telle quelle.
 */
async function keepSessionsSince(db: SQLiteDatabase, log: MergeLog, keptId: string) {
  const before = new Set(log.sessions);
  const since = (await sessionsOf(db, keptId)).filter((s) => !before.has(s));
  const moved = new Set(log.exercises.map((e) => e.id));
  for (const slotId of since) {
    const p = await db.getFirstAsync<{ id: string; source_id: string | null }>('SELECT p.id, p.source_id FROM slots s JOIN programs p ON p.id = s.program_id WHERE s.id = ?', slotId);
    if (!p) continue;
    const list = (await db.getAllAsync<{ id: string }>('SELECT id FROM program_exercises WHERE program_id = ? AND measure_type_id = ?', p.id, keptId)).filter((e) => moved.has(e.id));
    if (!list.length) continue;
    if (p.source_id) {
      log.exercises = log.exercises.filter((e) => !list.some((x) => x.id === e.id));
      continue;
    }
    const { copy } = await copyModel(db, p.id);
    await db.runAsync("UPDATE slots SET program_id = ?, updated_at = datetime('now') WHERE id = ?", copy, slotId);
  }
}
