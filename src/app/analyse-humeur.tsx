import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { GlanceCard, HardDaysCard } from '@/components/analysis/analysis-cards';
import { DayDetailSheet, useQuestionLabels } from '@/components/day/day-detail';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { glance, hardDays, parsePeriod, periodStart, PERIOD_TITLES } from '@/logic';

/** Analyse › Humeur (lot 30) : jours difficiles de la période reçue de l'accueil (`periode`), puis les 30 derniers jours. */
export default function AnalyseHumeurScreen() {
  const { db, data, today } = useAppData();
  const questions = useQuestionLabels(db, data);
  const period = parsePeriod(useLocalSearchParams<{ periode?: string }>().periode);
  const [detail, setDetail] = useState<string | null>(null);
  if (!data) return <Screen title="Humeur" subtitle="Chargement…" back="/analyse" />;
  return (
    <Screen title="Humeur" subtitle={PERIOD_TITLES[period]} back="/analyse">
      <HardDaysCard days={hardDays(data, periodStart(data, period, today), today, today)} onOpen={setDetail} />
      <GlanceCard points={glance(data, today)} onOpen={setDetail} />
      <DayDetailSheet data={data} day={detail} questions={questions} onClose={() => setDetail(null)} />
    </Screen>
  );
}
