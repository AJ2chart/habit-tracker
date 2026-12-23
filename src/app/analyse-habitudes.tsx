import { useLocalSearchParams } from 'expo-router';

import { HabitListCard } from '@/components/analysis/habit-cards';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { allHabitStats, parsePeriod, PERIOD_TITLES } from '@/logic';

/** Analyse › Habitudes (lot 34) : une ligne par habitude suivie, sur la période reçue de l'accueil (`periode`). */
export default function AnalyseHabitudesScreen() {
  const { data, today } = useAppData();
  const period = parsePeriod(useLocalSearchParams<{ periode?: string }>().periode);
  return (
    <Screen title="Habitudes" subtitle={data ? PERIOD_TITLES[period] : 'Chargement…'} back="/analyse">
      {data ? <HabitListCard stats={allHabitStats(data, period, today)} period={period} /> : null}
    </Screen>
  );
}
