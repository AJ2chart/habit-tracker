import { deleteDatabaseAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { restoreBackup, type Dump } from './backup';
import { unlockDatabase } from './encryption';
import { installBase } from './files';
import { migrate } from './schema';

const MAIN = 'habit-tracker.db';
/** Base en construction pendant une restauration de secours : jamais les données de l'utilisateur. */
const FRESH = 'habit-tracker-restauration.db';

/** Nom de la base ouverte (toujours MAIN sur le téléphone). */
let name = MAIN;
/** Une seule ouverture à la fois, gardée si l'écran est recréé ; oubliée après un échec, pour pouvoir réessayer. */
let opening: Promise<SQLiteDatabase> | null = null;

/** Contrôle visuel (version web seulement) : `?panne=…` simule une base qui ne s'ouvre pas, `?seed=…` charge des données de test. */
async function forTests(db: SQLiteDatabase) {
  if (process.env.EXPO_OS !== 'web' || typeof location === 'undefined' || name !== MAIN) return;
  const params = new URLSearchParams(location.search);
  const [panne, seed] = [params.get('panne'), params.get('seed')];
  if (panne) (await import('./test-seed')).failForTests(panne);
  if (seed) await (await import('./test-seed')).seedForTests(db, seed);
}

/** Ouvre une base : déverrouillage (chiffrement), mise à jour du schéma, puis `then`. Refermée si quelque chose échoue. */
async function openBase(file: string, then: (db: SQLiteDatabase) => Promise<void>) {
  const db = await openDatabaseAsync(file);
  try {
    await unlockDatabase(db, file);
    await migrate(db);
    await then(db);
    return db;
  } catch (e) {
    await db.closeAsync().catch(() => {});
    throw e;
  }
}

/** Base de l'appli, prête à l'emploi. */
export function openAppDatabase(): Promise<SQLiteDatabase> {
  if (!opening) {
    const p = openBase(name, forTests);
    opening = p;
    p.catch(() => {
      if (opening === p) opening = null;
    });
  }
  return opening;
}

/** Base ouverte mais illisible (fichier abîmé plus loin) : refermée, pour réessayer ou restaurer. */
export async function closeAppDatabase() {
  const p = opening;
  opening = null;
  await p?.then((db) => db.closeAsync()).catch(() => {});
}

/**
 * Écran de secours › « Restaurer une sauvegarde ». La sauvegarde est d'abord remise en entier dans une base neuve ;
 * l'ancienne n'est mise de côté (renommée) qu'ensuite. Un échec ne touche donc pas aux données en place.
 */
export async function restoreIntoNewBase(dump: Dump): Promise<SQLiteDatabase> {
  await deleteDatabaseAsync(FRESH).catch(() => {}); // reste d'un essai interrompu
  const db = await openBase(FRESH, (d) => restoreBackup(d, dump));
  await db.closeAsync();
  name = await installBase(MAIN, FRESH);
  return openAppDatabase();
}
