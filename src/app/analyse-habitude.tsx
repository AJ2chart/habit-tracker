import { useLocalSearchParams } from 'expo-router';

import { HabitHeldCard, HabitMoodCard, HabitWeeksCard, RoutineNightCard, RoutineSkippedCard } from '@/components/analysis/habit-cards';
import { Card, Muted, Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { habitStats, parsePeriod, PERIOD_TITLES, ROUTINE_ID, routineStats } from '@/logic';

/** Analyse › Habitudes › une habitude (lot 34) : jours tenus, semaines face à l'objectif, humeur du soir avec et sans. */
export default function AnalyseHabitudeScreen() {
  const { data, today } = useAppData();
  const { habitude, periode } = useLocalSearchParams<{ habitude?: string; periode?: string }>();
  const period = parsePeriod(periode);
  const habit = data?.habits.find((h) => h.id === habitude && !h.archived);
  /** Lot 44a : la routine du matin, avec deux cartes de plus. */
  const routine = data && habitude === ROUTINE_ID ? routineStats(data, period, today) : null;
  const stats = routine ? routine.stats : data && habit ? habitStats(data, habit, period, today) : null;
  return (
    <Screen title={routine ? 'Routine' : 'Habitude'} subtitle={data ? PERIOD_TITLES[period] : 'Chargement…'} back="/analyse-habitudes">
      {stats ? (
        <>
          <HabitHeldCard stats={stats} />
          <HabitWeeksCard stats={stats} />
          <HabitMoodCard stats={stats} />
          {routine ? (
            <>
              <RoutineSkippedCard routine={routine} />
              <RoutineNightCard routine={routine} />
            </>
          ) : null}
        </>
      ) : data ? (
        <Card>
          <Muted>Cette habitude n’est plus suivie.</Muted>
        </Card>
      ) : null}
    </Screen>
  );
}
