import { useLocalSearchParams } from 'expo-router';

import { ExerciseCurveCard, PlannedDoneCard } from '@/components/analysis/exercise-cards';
import { Card, Muted, Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { exerciseDetail, parsePeriod, periodStart, PERIOD_TITLES } from '@/logic';

/** Analyse › Sport › un exercice (lot 33) : record, courbe par séance, prévu et fait, sur la période de l'écran Sport. */
export default function AnalyseExerciceScreen() {
  const { data, today } = useAppData();
  const { exercice, periode } = useLocalSearchParams<{ exercice?: string; periode?: string }>();
  const period = parsePeriod(periode);
  const detail = data && exercice ? exerciseDetail(data, exercice, periodStart(data, period, today), today) : null;
  return (
    <Screen title="Exercice" subtitle={data ? PERIOD_TITLES[period] : 'Chargement…'} back="/analyse-sport">
      {detail ? <ExerciseCurveCard detail={detail} today={today} /> : null}
      {detail?.sessions.length ? <PlannedDoneCard detail={detail} today={today} /> : null}
      {data && !detail ? (
        <Card>
          <Muted>Cet exercice n’a pas encore de séance finie.</Muted>
        </Card>
      ) : null}
    </Screen>
  );
}
