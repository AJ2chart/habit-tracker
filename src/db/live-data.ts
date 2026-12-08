import type { SQLiteDatabase } from 'expo-sqlite';

import { tablesWritten, toKey, type Data, type DayKey } from '@/logic';

import { timed } from './perf';
import { loadChanged } from './repo';
import { serial } from './serial';

/**
 * Données partagées de l'appli (chantier « fluidité ») : chargées une fois, gardées pour tous les écrans,
 * et relues seulement quand il le faut, au lieu de tout relire à chaque changement d'onglet.
 *
 * - Toute écriture passe par `store.db`, qui note les tables modifiées (une requête qui ne change rien ne
 *   compte pas) ; la relecture part une fois l'écriture finie (après la transaction s'il y en a une).
 * - Seules les parties des données dont une table a changé sont relues (`loadChanged`), le reste est gardé.
 * - `refresh()` relit tout de suite (et regroupe avec une relecture déjà demandée) ; `refresh(true)` relit tout.
 *   `checkDay()` : si la date a changé (minuit, retour sur l'appli), `today` avance (changement `jour`, rien à relire).
 * - `afterLoad` reçoit les tables changées depuis la relecture précédente (`*` : tout, au premier chargement).
 */
export type DataState = { data: Data | null; today: DayKey };

export type DataStore = {
  db: SQLiteDatabase;
  get(): DataState;
  subscribe(listener: () => void): () => void;
  refresh(all?: boolean): Promise<void>;
  /** Pour les écrans (`.then(reload)`) : relit ce qui a changé, sans argument. */
  reload(): Promise<void>;
  checkDay(): Promise<void>;
};

type Options = {
  load?: (db: SQLiteDatabase, prev: Data | null, changed: Set<string>) => Promise<Data>;
  afterLoad?: (data: Data, changed: Set<string>) => void;
  now?: () => Date;
};

export function createDataStore(raw: SQLiteDatabase, opts: Options = {}): DataStore {
  const load = opts.load ?? loadChanged;
  const now = opts.now ?? (() => new Date());
  let state: DataState = { data: null, today: toKey(now()) };
  const listeners = new Set<() => void>();
  let pending = new Set<string>(['*']);
  let depth = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let queued: Promise<void> | null = null;
  let chain: Promise<void> = Promise.resolve();

  const note = (sql: string) => {
    for (const t of tablesWritten(sql)) pending.add(t);
  };
  const schedule = () => {
    if (depth > 0 || !pending.size || timer) return;
    timer = setTimeout(() => {
      timer = null;
      void refresh();
    }, 0);
  };

  function refresh(all = false): Promise<void> {
    if (all) pending.add('*');
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    // Une relecture pas encore commencée verra aussi les derniers changements : on la partage.
    if (queued) return queued;
    const run = chain.then(async () => {
      queued = null;
      const changed = pending;
      pending = new Set();
      // Dans la file commune : jamais lue au milieu d'une transaction en cours.
      const data = await serial(() => timed(changed.has('*') ? 'loadData' : 'loadChanged', () => load(db, state.data, changed)));
      state = { data, today: toKey(now()) };
      for (const l of listeners) l();
      opts.afterLoad?.(data, changed);
    });
    queued = run;
    chain = run.catch(() => undefined);
    return run;
  }

  // Même base, mais chaque écriture note ses tables. Les autres méthodes sont celles de la base, telles quelles.
  const db = new Proxy(raw, {
    get(target, prop) {
      if (prop === 'runAsync')
        return async (sql: string, ...params: unknown[]) => {
          const r = await target.runAsync(sql, ...(params as never[]));
          if (r.changes > 0) note(sql);
          schedule();
          return r;
        };
      if (prop === 'execAsync')
        return async (sql: string) => {
          await target.execAsync(sql);
          note(sql);
          schedule();
        };
      if (prop === 'withTransactionAsync')
        return async (fn: () => Promise<void>) => {
          depth++;
          try {
            await target.withTransactionAsync(fn);
          } finally {
            // Transaction annulée : ses tables restent notées, au pire une relecture de trop.
            depth--;
            schedule();
          }
        };
      const v = Reflect.get(target, prop, target) as unknown;
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
    },
  }) as SQLiteDatabase;

  return {
    db,
    get: () => state,
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    refresh,
    reload: () => refresh(),
    async checkDay() {
      if (toKey(now()) === state.today) return;
      pending.add('jour');
      await refresh();
    },
  };
}
