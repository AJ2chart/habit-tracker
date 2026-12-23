import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { CommonPointsCard, GlanceCard, HardDaysCard } from '@/components/analysis/analysis-cards';
import { DayDetailSheet, useQuestionLabels } from '@/components/day/day-detail';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { commonPoints, glance, hardDays, parsePeriod, periodStart, PERIOD_TITLES } from '@/logic';

/** Analyse › Humeur (lots 30 et 31) : points communs et jours difficiles de la période reçue de l'accueil (`periode`), puis les 30 derniers jours. */
export default function AnalyseHumeurScreen() {
  const { db, data, today } = useAppData();
  const questions = useQuestionLabels(db, data);
  const period = parsePeriod(useLocalSearchParams<{ periode?: string }>().periode);
  const [detail, setDetail] = useState<string | null>(null);
  if (!data) return <Screen title="Humeur" subtitle="Chargement…" back="/analyse" />;
  const hard = hardDays(data, periodStart(data, period, today), today, today);
  const common = commonPoints(hard);
  return (
    <Screen title="Humeur" subtitle={PERIOD_TITLES[period]} back="/analyse">
      {common ? <CommonPointsCard points={common} /> : null}
      <HardDaysCard days={hard} onOpen={setDetail} />
      <GlanceCard points={glance(data, today)} onOpen={setDetail} />
      <DayDetailSheet data={data} day={detail} questions={questions} onClose={() => setDetail(null)} />
    </Screen>
  );
}
