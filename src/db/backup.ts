import type { SQLiteDatabase } from 'expo-sqlite';

import { toKey } from '@/logic';

import { foldDeloadModels } from './deload';
import { joinPlan } from './plan-join';
import { DEFAULT_CAUSES, KINDS_TO_TASKS, RENAMED_AREAS, STOPPED_SINCE } from './schema';
import { inTransaction } from './serial';
import { saveSettings } from './settings';

/** Tables sauvegardées, dans l'ordre de restauration. */
export const BACKUP_TABLES = [
  'habits',
  'habit_checks',
  'habit_fails',
  'session_fails',
  'causes',
  'fail_causes',
  'recurring_rules',
  'slots',
  'journal_entries',
  'goals',
  'star_goals',
  'goal_steps',
  'goal_amounts',
  'weekly_reviews',
  'week_tasks',
  'sleep_entries',
  'morning_entries',
  'day_plans',
  'day_notes',
  'days_off',
  'measure_types',
  'measures',
  'programs',
  'program_exercises',
  'categories',
  'program_plans',
  'workouts',
  'notepad_notes',
  'routine_checks',
  'routine_days',
  'settings',
] as const;

export interface Dump {
  app: 'habit-tracker';
  schemaVersion: number;
  exportedAt: string;
  tables: Record<string, Record<string, unknown>[]>;
}

async function tableExists(db: SQLiteDatabase, t: string) {
  return !!(await db.getFirstAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", t));
}

/** Copie complète des données, prête à être chiffrée. */
export async function dumpDatabase(db: SQLiteDatabase): Promise<Dump> {
  const v = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const tables: Dump['tables'] = {};
  for (const t of BACKUP_TABLES) {
    if (!(await tableExists(db, t))) continue;
    tables[t] = await db.getAllAsync<Record<string, unknown>>(`SELECT * FROM ${t}`);
  }
  return { app: 'habit-tracker', schemaVersion: v?.user_version ?? 0, exportedAt: new Date().toISOString(), tables };
}

export function summarize(dump: Dump) {
  const n = (t: string) => dump.tables[t]?.length ?? 0;
  return { days: n('journal_entries'), habits: n('habits'), slots: n('slots'), goals: (dump.tables.star_goals ?? []).filter((g) => !g.archived).length };
}

/**
 * Remplace toutes les données par celles de la sauvegarde, en une seule transaction :
 * en cas d'erreur, rien n'est modifié. Seules les colonnes connues de la base actuelle
 * sont reprises, pour accepter les sauvegardes d'une version plus ancienne.
 */
export async function restoreDatabase(db: SQLiteDatabase, dump: Dump) {
  if (dump?.app !== 'habit-tracker' || typeof dump.tables !== 'object') throw new Error('Contenu de sauvegarde invalide.');
  const current = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if (dump.schemaVersion > (current?.user_version ?? 0))
    throw new Error("Cette sauvegarde vient d'une version plus récente de l'appli. Mets l'appli à jour avant de la restaurer.");

  await inTransaction(db, async () => {
    for (const t of BACKUP_TABLES) {
      const cols = (await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${t})`)).map((c) => c.name);
      if (!cols.length) continue; // table absente de cette base
      // Sauvegarde d'avant la v11 : sans catégories, celles de départ restent (sinon les blocs perdraient leurs couleurs).
      if (t === 'categories' && !dump.tables[t]) continue;
      await db.runAsync(`DELETE FROM ${t}`);
      for (const row of dump.tables[t] ?? []) {
        const keys = Object.keys(row).filter((k) => cols.includes(k));
        if (!keys.length) continue;
        await db.runAsync(
          `INSERT INTO ${t} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
          ...keys.map((k) => row[k] as string | number | null),
        );
      }
    }
    // Sauvegarde d'avant le lot 15 : blocs TSSR et Routine passés en Tâche, comme à la migration v14
    // (une base plus ancienne les rangera elle-même en passant à la v14).
    if ((current?.user_version ?? 0) >= 14) await db.execAsync(KINDS_TO_TASKS);
    // Sauvegarde d'avant le lot 45a2 : sans causes, celles de départ reviennent.
    if (!dump.tables.causes && (current?.user_version ?? 0) >= 25) await db.execAsync(DEFAULT_CAUSES);
    // Sauvegarde d'avant le lot P3a : modèles « deload » en double rangés, comme à la migration v19.
    if (dump.schemaVersion < 19 && (current?.user_version ?? 0) >= 19) await foldDeloadModels(db, toKey(new Date()));
    // Sauvegarde d'avant le lot 56b : jour d'arrêt des habitudes arrêtées, comme à la migration v28.
    if (dump.schemaVersion < 28 && (current?.user_version ?? 0) >= 28) await db.execAsync(STOPPED_SINCE);
    // Sauvegarde d'avant le lot 62b bis : composantes d'objectifs renommées, comme à la migration v32.
    if (dump.schemaVersion < 32 && (current?.user_version ?? 0) >= 32) await db.execAsync(RENAMED_AREAS);
    // Sauvegarde d'avant le lot 65a : séances ajoutées à la main rendues à leur programme, comme à la migration v34.
    if (dump.schemaVersion < 34 && (current?.user_version ?? 0) >= 34) await joinPlan(db);
  });
}

/** Restauration demandée par l'utilisateur : la sauvegarde restaurée devient la dernière connue (elle ne contient pas sa propre date). */
export async function restoreBackup(db: SQLiteDatabase, dump: Dump) {
  await restoreDatabase(db, dump);
  if (!Number.isNaN(Date.parse(dump.exportedAt))) await saveSettings(db, { last_backup: dump.exportedAt });
}
