import { useLocalSearchParams } from 'expo-router';

import { HabitCausesCard, HabitHeldCard, HabitMoodCard, HabitWeeksCard, RoutineNightCard, RoutineSkippedCard } from '@/components/analysis/habit-cards';
import { Card, Muted, Screen } from '@/components/ui';
import { settleCause } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { habitCauses, habitStats, parsePeriod, PERIOD_TITLES, ROUTINE_ID, routineStats } from '@/logic';

/** Analyse › Habitudes › une habitude (lot 34) : jours faits, échecs et leurs causes (lot 45b2), semaines face à l'objectif, humeur du soir. */
export default function AnalyseHabitudeScreen() {
  const { db, data, today } = useAppData();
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
          {data && habit && !routine ? <HabitCausesCard causes={habitCauses(data, habit, period, today)} onSettle={(id) => void settleCause(db, id, today)} /> : null}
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
