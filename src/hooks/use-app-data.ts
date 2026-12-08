import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';

import { timed } from '@/db/perf';
import { loadData } from '@/db/repo';
import { loadSettings } from '@/db/settings';
import { parseMorningSettings, parseReminderSettings } from '@/logic';
import { syncReminders } from '@/notifications/reminders';
import { syncWidgets } from '@/widgets/sync';
import { toKey, type Data } from '@/logic';

/**
 * Données de l'appli, rechargées à chaque fois que l'écran reprend le focus.
 * `today` est recalculé au même moment, pour suivre le passage à minuit.
 */
export function useAppData() {
  const db = useSQLiteContext();
  const [data, setData] = useState<Data | null>(null);
  const [today, setToday] = useState(() => toKey(new Date()));

  const reload = useCallback(async () => {
    setToday(toKey(new Date()));
    const fresh = await timed('loadData', () => loadData(db));
    setData(fresh);
    // Widgets Android : copie des blocs des 7 prochains jours et de la charge de Volt (rien d'autre).
    syncWidgets(fresh);
    // Rappels du matin et du soir : reprogrammés selon l'état des journées (sans bloquer l'affichage).
    void loadSettings(db).then((s) => syncReminders(fresh, parseReminderSettings(s), parseMorningSettings(s)));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { db, data, today, reload };
}
