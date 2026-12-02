import type { SQLiteDatabase } from 'expo-sqlite';
import { useEffect, useState } from 'react';

import { loadSettings } from '@/db/settings';

/** Réglages (table clé → valeur), relus à chaque rechargement des données. */
export function useSettings(db: SQLiteDatabase, data: unknown) {
  const [settings, setSettings] = useState<Record<string, string>>({});
  useEffect(() => {
    let alive = true;
    void loadSettings(db).then((s) => alive && setSettings(s));
    return () => {
      alive = false;
    };
  }, [db, data]);
  return settings;
}
