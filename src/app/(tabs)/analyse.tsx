import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FactorsCard } from '@/components/analysis/analysis-cards';
import { SummaryTile } from '@/components/analysis/summary-tile';
import { DayDetailSheet, useQuestionLabels } from '@/components/day/day-detail';
import { Chip, Row, Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { allHabitStats, habitTile, hardDays, moodDays, moodFactors, moodTile, periodStart, plural, sleepStats, sleepTile, sportStats, sportTile, PERIOD_LABELS, RELIABLE_DAYS, type Period } from '@/logic';

const PERIODS: Period[] = ['30', '90', 'all'];

/** Onglet Analyse (lot 30) : ce qui pèse sur les journées, puis une tuile par composante (Sport, Humeur, Habitudes, Sommeil). */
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
    <Screen title="Analyse" subtitle="Tes bons et tes mauvais jours, en chiffres">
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
      {/* Une tuile par composante ; chacune ouvre son écran sur la même période. */}
      <Row style={styles.tiles}>
        <SummaryTile icon="exercise" name="Sport" tile={sportTile(sportStats(data, from, today), period)} href={{ pathname: '/analyse-sport', params: { periode: period } }} />
        <SummaryTile icon="mood" name="Humeur" tile={moodTile(hardDays(data, from, today, today), today)} href={{ pathname: '/analyse-humeur', params: { periode: period } }} />
      </Row>
      <Row style={styles.tiles}>
        <SummaryTile icon="check_circle" name="Habitudes" tile={habitTile(allHabitStats(data, period, today))} href={{ pathname: '/analyse-habitudes', params: { periode: period } }} />
        <SummaryTile icon="bedtime" name="Sommeil" tile={sleepTile(sleepStats(data, period, today))} href={{ pathname: '/analyse-sommeil', params: { periode: period } }} />
      </Row>

      <DayDetailSheet data={data} day={detail} questions={questions} onClose={() => setDetail(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  tiles: { alignItems: 'stretch' },
  banner: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, gap: 2 },
  bannerText: { fontSize: 14, fontWeight: '600' },
  bannerSub: { fontSize: 13 },
});
