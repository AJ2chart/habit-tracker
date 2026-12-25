import { useLocalSearchParams } from 'expo-router';

import { HabitListCard } from '@/components/analysis/habit-cards';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { allHabitStats, parsePeriod, PERIOD_TITLES, routineStats } from '@/logic';

/** Analyse › Habitudes (lot 34) : une ligne par habitude suivie, sur la période reçue de l'accueil (`periode`). */
export default function AnalyseHabitudesScreen() {
  const { data, today } = useAppData();
  const period = parsePeriod(useLocalSearchParams<{ periode?: string }>().periode);
  /** Lot 44a : la routine du matin se suit comme une habitude, en tête de liste. */
  const routine = data ? routineStats(data, period, today) : null;
  return (
    <Screen title="Habitudes" subtitle={data ? PERIOD_TITLES[period] : 'Chargement…'} back="/analyse">
      {data ? <HabitListCard stats={[...(routine ? [routine.stats] : []), ...allHabitStats(data, period, today)]} period={period} /> : null}
    </Screen>
  );
}
