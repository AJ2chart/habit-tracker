import type { SQLiteDatabase } from 'expo-sqlite';
import { createContext, useContext } from 'react';

/** Base ouverte par `DatabaseGate` ; `fail` : elle s'est révélée illisible au premier chargement (écran de secours). */
export const DatabaseContext = createContext<{ db: SQLiteDatabase; fail: (e: unknown) => void } | null>(null);

/** Base brute : réservée à `AppDataProvider`. Un écran utilise le `db` de `useAppData()`. */
export function useDatabase() {
  const v = useContext(DatabaseContext);
  if (!v) throw new Error('useDatabase hors de DatabaseGate');
  return v;
}
