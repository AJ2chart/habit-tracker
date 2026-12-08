import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FactorsCard, GlanceCard, HardDaysCard, SportCard } from '@/components/analysis/analysis-cards';
import { DayShiftCard, PriorityCard } from '@/components/analysis/compact-cards';
import { DayDetailSheet, useQuestionLabels } from '@/components/day/day-detail';
import { Chip, Row, Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { glance, hardDays, moodDays, moodFactors, periodStart, plural, sportStats, PERIOD_LABELS, RELIABLE_DAYS, type Period } from '@/logic';

const PERIODS: Period[] = ['30', '90', 'all'];

/** Onglet Analyse : qu'est-ce qui fait mes bons et mes mauvais jours ? */
export default function AnalyseScreen() {
  const c = useTheme();
  const { db, data, today } = useAppData();
  const questions = useQuestionLabels(db, data);
  const [period, setPeriod] = useState<Period>('30');
  const [detail, setDetail] = useState<string | null>(null);
  if (!data) return <Screen title="Analyse" subtitle="Chargement…" />;

  const from = periodStart(data, period, today);
  const noted = moodDays(data, from, today).length;

  return (
    <Screen title="Analyse" subtitle="Ce qui fait tes bons et tes mauvais jours">
      <Row>
        {PERIODS.map((p) => (
          <Chip key={p} label={PERIOD_LABELS[p]} selected={period === p} onPress={() => setPeriod(p)} accessibilityLabel={`Période : ${PERIOD_LABELS[p]}`} style={{ flex: 1 }} />
        ))}
      </Row>
      {noted < RELIABLE_DAYS ? (
        <View style={[styles.banner, { borderColor: c.accent, backgroundColor: c.goalSoft }]}>
          <Text style={[styles.bannerText, { color: c.text }]}>Les tendances se fiabilisent après 3–4 semaines</Text>
          <Text style={[styles.bannerSub, { color: c.textSecondary }]}>{`${plural(noted, 'jour')} avec une humeur du soir notée sur la période.`}</Text>
        </View>
      ) : null}

      <FactorsCard factors={moodFactors(data, from, today)} moodOf={(k) => data.journal[k]?.mood ?? null} onOpen={setDetail} />
      <HardDaysCard days={hardDays(data, from, today, today)} onOpen={setDetail} />
      <GlanceCard points={glance(data, today)} onOpen={setDetail} />
      <SportCard stats={sportStats(data, from, today)} />
      <DayShiftCard data={data} today={today} />
      <PriorityCard data={data} today={today} />

      <DayDetailSheet data={data} day={detail} questions={questions} onClose={() => setDetail(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  banner: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, gap: 2 },
  bannerText: { fontSize: 14, fontWeight: '600' },
  bannerSub: { fontSize: 13 },
});
