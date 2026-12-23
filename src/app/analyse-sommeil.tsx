import { useLocalSearchParams } from 'expo-router';

import { SleepMoodCard, SleepNightsCard } from '@/components/analysis/sleep-cards';
import { Card, Muted, Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { parsePeriod, PERIOD_TITLES, sleepStats } from '@/logic';

/** Analyse › Sommeil (lot 35) : les nuits de la période reçue de l'accueil (`periode`), et l'humeur du soir qui les suit. */
export default function AnalyseSommeilScreen() {
  const { data, today } = useAppData();
  const period = parsePeriod(useLocalSearchParams<{ periode?: string }>().periode);
  const stats = data ? sleepStats(data, period, today) : null;
  return (
    <Screen title="Sommeil" subtitle={data ? PERIOD_TITLES[period] : 'Chargement…'} back="/analyse">
      {stats ? (
        <>
          <SleepNightsCard stats={stats} />
          <SleepMoodCard stats={stats} />
        </>
      ) : data ? (
        <Card>
          <Muted>Aucune nuit notée sur la période : elle se note le matin, dans Aujourd’hui.</Muted>
        </Card>
      ) : null}
    </Screen>
  );
}
