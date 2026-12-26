import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { CommonPointsCard, FactorsCard, GlanceCard, HardDaysCard } from '@/components/analysis/analysis-cards';
import { DayDetailSheet, useQuestionLabels } from '@/components/day/day-detail';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { commonPoints, glance, hardDays, moodFactors, parsePeriod, periodStart, PERIOD_TITLES } from '@/logic';

/** Analyse › Humeur (lots 30, 31 et 49) : tous les écarts, points communs et jours difficiles de la période reçue de l'accueil (`periode`), puis les 30 derniers jours. */
export default function AnalyseHumeurScreen() {
  const { db, data, today } = useAppData();
  const questions = useQuestionLabels(db, data);
  const period = parsePeriod(useLocalSearchParams<{ periode?: string }>().periode);
  const [detail, setDetail] = useState<string | null>(null);
  if (!data) return <Screen title="Humeur" subtitle="Chargement…" back="/analyse" />;
  const from = periodStart(data, period, today);
  const hard = hardDays(data, from, today, today);
  const common = commonPoints(hard);
  return (
    <Screen title="Humeur" subtitle={PERIOD_TITLES[period]} back="/analyse">
      <FactorsCard factors={moodFactors(data, from, today)} moodOf={(k) => data.journal[k]?.mood ?? null} onOpen={setDetail} />
      {common ? <CommonPointsCard points={common} /> : null}
      <HardDaysCard days={hard} onOpen={setDetail} />
      <GlanceCard points={glance(data, today)} onOpen={setDetail} />
      <DayDetailSheet data={data} day={detail} questions={questions} onClose={() => setDetail(null)} />
    </Screen>
  );
}
