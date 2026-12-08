import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { createDataStore, type DataStore } from '@/db/live-data';
import { loadSettings } from '@/db/settings';
import { affectsReminders, parseMorningSettings, parseReminderSettings } from '@/logic';
import { syncReminders } from '@/notifications/reminders';
import { syncWidgets } from '@/widgets/sync';

/** Retour sur l'appli après au moins ce temps en arrière-plan : on relit tout (au cas où). */
export const LONG_PAUSE_MS = 30 * 60_000;

const Store = createContext<DataStore | null>(null);

/**
 * Données partagées par tous les écrans (posé une fois dans `src/app/_layout.tsx`) : un seul chargement au
 * démarrage, relu après chaque écriture, au passage de minuit et au retour sur l'appli après une longue pause.
 * Plus de relecture complète au simple changement d'onglet (chantier « fluidité »).
 */
export function AppDataProvider({ children }: { children: ReactNode }) {
  const raw = useSQLiteContext();
  const [store] = useState(() =>
    createDataStore(raw, {
      afterLoad(data, changed) {
        // Rien qui les concerne (mesures, séances, objectifs…) : rappels et widgets restent tels quels.
        if (!affectsReminders(changed)) return;
        // Widgets Android : copie des blocs des 7 prochains jours et de la charge de Volt (rien d'autre).
        syncWidgets(data);
        // Rappels du matin et du soir : reprogrammés selon l'état des journées (sans bloquer l'affichage).
        void loadSettings(raw).then((s) => syncReminders(data, parseReminderSettings(s), parseMorningSettings(s)));
      },
    }),
  );

  useEffect(() => {
    void store.refresh();
    // Passage de minuit appli ouverte : `today` change et les données du nouveau jour sont relues.
    let midnight: ReturnType<typeof setTimeout>;
    const arm = () => {
      const n = new Date();
      const next = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 1);
      midnight = setTimeout(() => {
        void store.checkDay();
        arm();
      }, next.getTime() - n.getTime());
    };
    arm();
    // Retour sur l'appli : nouvelle journée, ou longue pause (une écriture venue d'ailleurs reste possible).
    let leftAt: number | null = null;
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') {
        leftAt ??= Date.now();
        return;
      }
      const away = leftAt === null ? 0 : Date.now() - leftAt;
      leftAt = null;
      if (away >= LONG_PAUSE_MS) void store.refresh(true);
      else void store.checkDay();
      clearTimeout(midnight);
      arm();
    });
    return () => {
      clearTimeout(midnight);
      sub.remove();
    };
  }, [store]);

  return <Store.Provider value={store}>{children}</Store.Provider>;
}

/**
 * Données de l'appli pour un écran. `db` : la base, à utiliser pour toute écriture (elle signale ce qui a
 * changé, et les données sont relues pour tous les écrans). `reload` : relire tout de suite (rarement utile).
 */
export function useAppData() {
  const store = useContext(Store);
  if (!store) throw new Error('useAppData hors de AppDataProvider');
  const { data, today } = useSyncExternalStore(store.subscribe, store.get, store.get);
  return { db: store.db, data, today, reload: store.reload };
}
