import { useIsFocused } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { syncStages } from '@/db/goal-habit';
import { syncGoalPlans } from '@/db/goal-plan';
import { createDataStore, type DataState, type DataStore } from '@/db/live-data';
import { loadSettings } from '@/db/settings';
import { useDatabase } from '@/hooks/use-database';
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
  const { db: raw, fail } = useDatabase();
  const [store] = useState(() => {
    const created = createDataStore(raw, {
      afterLoad(data, changed) {
        // Lot 62e1 : le montant du mois a pu changer, les tâches d'épargne à venir suivent. Raté, ce sera au prochain chargement.
        syncGoalPlans(created.db, data, created.get().today, changed).catch(() => undefined);
        // Lot 62e2 : après 22 jours faits, « Lire 5 pages » devient « Lire 10 pages » dans les blocs déjà créés.
        syncStages(created.db, data, created.get().today, changed).catch(() => undefined);
        // Rien qui les concerne (mesures, séances, objectifs…) : rappels et widgets restent tels quels.
        if (!affectsReminders(changed)) return;
        // Widgets Android : copie des blocs des 7 prochains jours et de la charge de Volt (rien d'autre).
        syncWidgets(data);
        // Rappels du matin et du soir : reprogrammés selon l'état des journées (sans bloquer l'affichage).
        void loadSettings(raw).then((s) => syncReminders(data, parseReminderSettings(s), parseMorningSettings(s)));
      },
    });
    return created;
  });

  useEffect(() => {
    // Premier chargement impossible (fichier abîmé plus loin que son début) : écran de secours.
    store.refresh().catch(fail);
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
  }, [store, fail]);

  return <Store.Provider value={store}>{children}</Store.Provider>;
}

/**
 * Données de l'appli pour un écran. `db` : la base, à utiliser pour toute écriture (elle signale ce qui a
 * changé, et les données sont relues pour tous les écrans). `reload` : relire tout de suite (rarement utile).
 * Un écran caché (onglet quitté, écran sous Réglages) garde les données qu'il affichait et ne se redessine
 * pas à chaque écriture : il prend les nouvelles dès qu'il redevient visible (chantier « fluidité »).
 */
export function useAppData() {
  const store = useContext(Store);
  if (!store) throw new Error('useAppData hors de AppDataProvider');
  const focused = useIsFocused();
  const shown = useRef<DataState | null>(null);
  const snapshot = useCallback(() => {
    if (focused || !shown.current) shown.current = store.get();
    return shown.current;
  }, [store, focused]);
  const { data, today } = useSyncExternalStore(store.subscribe, snapshot, snapshot);
  return { db: store.db, data, today, reload: store.reload };
}
