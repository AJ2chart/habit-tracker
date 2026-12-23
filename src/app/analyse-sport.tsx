import { useLocalSearchParams } from 'expo-router';

import { SportCard } from '@/components/analysis/analysis-cards';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { parsePeriod, periodStart, sportStats, PERIOD_TITLES } from '@/logic';

/** Analyse › Sport (lot 30) : ouvert par la tuile de l'accueil, sur la même période (`periode`). */
export default function AnalyseSportScreen() {
  const { data, today } = useAppData();
  const period = parsePeriod(useLocalSearchParams<{ periode?: string }>().periode);
  return (
    <Screen title="Sport" subtitle={data ? PERIOD_TITLES[period] : 'Chargement…'} back="/analyse">
      {data ? <SportCard stats={sportStats(data, periodStart(data, period, today), today)} period={period} /> : null}
    </Screen>
  );
}
