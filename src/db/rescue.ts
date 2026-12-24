/**
 * Écran de secours (lot 36a) : partie sans dépendance au téléphone, vérifiée par `tests/db.test.ts`.
 * Règle : l'ancienne base n'est jamais effacée ni remplacée, seulement renommée.
 */

/** Pourquoi la base ne s'ouvre pas : clé disparue du téléphone, fichier illisible, ou autre (peut-être passager). */
export type OpenFailure = 'cle' | 'fichier' | 'autre';

export class KeyLostError extends Error {
  constructor() {
    super('Clé de la base introuvable.');
    this.name = 'KeyLostError';
  }
}

export function openFailure(e: unknown): OpenFailure {
  if (e instanceof KeyLostError) return 'cle';
  return /not a database|malformed/i.test(e instanceof Error ? e.message : String(e)) ? 'fichier' : 'autre';
}

/**
 * Clé de la base. Absente, elle n'est créée que pour une base neuve (fichier vide) : une nouvelle clé n'ouvrirait
 * jamais une base existante et masquerait la vraie cause.
 */
export async function databaseKey(store: { get(): Promise<string | null>; set(key: string): Promise<void> }, fileSize: number, create: () => string): Promise<string> {
  const existing = await store.get();
  if (existing) return existing;
  if (fileSize > 0) throw new KeyLostError();
  const key = create();
  await store.set(key);
  return key;
}

export interface BaseFiles {
  exists(name: string): boolean;
  move(from: string, to: string): Promise<void>;
}

/** Fichiers d'une base SQLite : le fichier lui-même et ses deux compagnons (dernières écritures). */
const PARTS = ['-wal', '-shm', ''];

/**
 * Met `main` de côté (« …-de-cote-20261224-101500.db ») et installe `fresh` à sa place. Tout ou rien : si un
 * renommage échoue, les précédents sont défaits. Renvoie le nom de l'ancienne base mise de côté.
 */
export async function swapBase(files: BaseFiles, main: string, fresh: string, now: Date): Promise<string> {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  const base = `${main.replace(/\.db$/, '')}-de-cote-${stamp}`;
  let aside = `${base}.db`;
  for (let i = 2; PARTS.some((x) => files.exists(aside + x)); i++) aside = `${base}-${i}.db`;

  const done: [string, string][] = [];
  try {
    for (const [from, to] of [[main, aside], [fresh, main]])
      for (const part of PARTS) {
        if (!files.exists(from + part)) continue;
        await files.move(from + part, to + part);
        done.push([from + part, to + part]);
      }
  } catch (e) {
    for (const [from, to] of done.reverse()) await files.move(to, from);
    throw e;
  }
  return aside;
}
