import { useLocalSearchParams } from 'expo-router';

import { SportCard } from '@/components/analysis/analysis-cards';
import { SportEffectsCard } from '@/components/analysis/sleep-cards';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { parsePeriod, periodStart, sportEffects, sportStats, PERIOD_TITLES } from '@/logic';

/** Analyse › Sport (lot 30) : ouvert par la tuile de l'accueil, sur la même période (`periode`) ; en bas, l'effet sur le reste (lot 35). */
export default function AnalyseSportScreen() {
  const { data, today } = useAppData();
  const period = parsePeriod(useLocalSearchParams<{ periode?: string }>().periode);
  const from = data ? periodStart(data, period, today) : today;
  return (
    <Screen title="Sport" subtitle={data ? PERIOD_TITLES[period] : 'Chargement…'} back="/analyse">
      {data ? (
        <>
          <SportCard stats={sportStats(data, from, today)} period={period} />
          <SportEffectsCard effects={sportEffects(data, from, today)} />
        </>
      ) : null}
    </Screen>
  );
}
