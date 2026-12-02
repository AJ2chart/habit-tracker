import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * File d'attente commune des écritures groupées : une seule à la fois sur la connexion.
 * Deux transactions ouvertes en même temps (deux touchers rapides, surtout sur un téléphone
 * lent) étaient refusées par SQLite (« transaction dans une transaction ») et les deux perdues.
 */
let queue: Promise<unknown> = Promise.resolve();

export function serial<T>(fn: () => Promise<T>): Promise<T> {
  const p = queue.then(fn, fn);
  queue = p.catch(() => undefined);
  return p;
}

/** Transaction passée dans la file commune. */
export const inTransaction = (db: SQLiteDatabase, fn: () => Promise<void>) => serial(() => db.withTransactionAsync(fn));
