import { useLocalSearchParams } from 'expo-router';

import { HabitHeldCard, HabitMoodCard, HabitWeeksCard } from '@/components/analysis/habit-cards';
import { Card, Muted, Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { habitStats, parsePeriod, PERIOD_TITLES } from '@/logic';

/** Analyse › Habitudes › une habitude (lot 34) : jours tenus, semaines face à l'objectif, humeur du soir avec et sans. */
export default function AnalyseHabitudeScreen() {
  const { data, today } = useAppData();
  const { habitude, periode } = useLocalSearchParams<{ habitude?: string; periode?: string }>();
  const period = parsePeriod(periode);
  const habit = data?.habits.find((h) => h.id === habitude && !h.archived);
  const stats = data && habit ? habitStats(data, habit, period, today) : null;
  return (
    <Screen title="Habitude" subtitle={data ? PERIOD_TITLES[period] : 'Chargement…'} back="/analyse-habitudes">
      {stats ? (
        <>
          <HabitHeldCard stats={stats} />
          <HabitWeeksCard stats={stats} />
          <HabitMoodCard stats={stats} />
        </>
      ) : data ? (
        <Card>
          <Muted>Cette habitude n’est plus suivie.</Muted>
        </Card>
      ) : null}
    </Screen>
  );
}
