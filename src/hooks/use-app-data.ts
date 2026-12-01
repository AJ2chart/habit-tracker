import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';

import { loadData } from '@/db/repo';
import { loadSettings } from '@/db/settings';
import { autoOpenWindows, isRoutineDone, nowHM, parseMorningSettings, parseReminderSettings, routineDay, toKey, type Data, type RoutinePeriod } from '@/logic';
import { setRoutineDone, setWindows } from '@/native/auto-open';
import { syncReminders } from '@/notifications/reminders';

/**
 * Ouverture automatique : envoie au module natif les horaires et l'état des routines.
 * Fait ici, à chaque rechargement, parce qu'une routine se termine par n'importe quelle action
 * (dernière case cochée, nuit notée, humeur…) et peut redevenir « à faire » (case décochée).
 */
function syncAutoOpen(data: Data, settings: Record<string, string>) {
  const windows = autoOpenWindows(settings);
  setWindows(windows);
  const today = toKey(new Date());
  const morning = parseMorningSettings(settings);
  for (const p of Object.keys(windows) as RoutinePeriod[]) {
    const day = routineDay(windows[p], today, nowHM());
    setRoutineDone(p, day, isRoutineDone(data, day, p, morning));
  }
}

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
    const fresh = await loadData(db);
    setData(fresh);
    // Rappels du matin et du soir : reprogrammés selon l'état des journées (sans bloquer l'affichage).
    // Ouverture automatique : état des routines transmis au module natif.
    void loadSettings(db).then((s) => {
      syncAutoOpen(fresh, s);
      return syncReminders(fresh, parseReminderSettings(s), parseMorningSettings(s));
    });
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { db, data, today, reload };
}
