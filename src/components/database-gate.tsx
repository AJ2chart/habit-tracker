import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { RescueScreen } from '@/components/rescue-screen';
import { Colors } from '@/constants/theme';
import type { Dump } from '@/db/backup';
import { closeAppDatabase, openAppDatabase, restoreIntoNewBase } from '@/db/open';
import { openFailure, type OpenFailure } from '@/db/rescue';
import { DatabaseContext } from '@/hooks/use-database';

export function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.dark.background }}>
      <ActivityIndicator />
    </View>
  );
}

/** Ouvre la base, puis affiche l'appli. Si elle ne s'ouvre pas : écran de secours (lot 36a), jamais un écran vide. */
export function DatabaseGate({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<SQLiteDatabase | null>(null);
  const [failure, setFailure] = useState<OpenFailure | null>(null);

  const open = useCallback(
    () =>
      openAppDatabase().then(
        (d) => {
          setDb(d);
          setFailure(null);
        },
        (e) => setFailure(openFailure(e)),
      ),
    [],
  );
  useEffect(() => void open(), [open]);

  const fail = useCallback((e: unknown) => {
    void closeAppDatabase().then(() => {
      setDb(null);
      setFailure(openFailure(e));
    });
  }, []);
  const value = useMemo(() => (db ? { db, fail } : null), [db, fail]);

  const restore = async (dump: Dump) => {
    const d = await restoreIntoNewBase(dump);
    setDb(d);
    setFailure(null);
  };

  if (value) return <DatabaseContext.Provider value={value}>{children}</DatabaseContext.Provider>;
  if (failure) return <RescueScreen failure={failure} onRetry={open} onRestore={restore} />;
  return <Loading />;
}
