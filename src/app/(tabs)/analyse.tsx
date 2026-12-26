import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ComponentLines } from '@/components/analysis/component-lines';
import { MoodSky } from '@/components/analysis/mood-sky';
import { Muted, Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { analysisLines, heaviest, moodDays, moodFactors, moodRelief, periodStart, plural, PERIOD_TITLES, RELIABLE_DAYS, type Period } from '@/logic';

const PERIODS: [Period, string][] = [
  ['30', '30 jours'],
  ['90', '90 jours'],
  ['all', 'Tout'],
];

/** Onglet Analyse (lot 49) : le relief de l'humeur et ce qui pèse le plus, la période, puis une ligne par composante. */
export default function AnalyseScreen() {
  const c = useTheme();
  const { data, today } = useAppData();
  const [period, setPeriod] = useState<Period>('30');
  /** Gardé tel quel quand une ligne s'ouvre : le relief n'est pas redessiné. */
  const sky = useMemo(() => {
    if (!data) return null;
    const from = periodStart(data, period, today);
    const noted = moodDays(data, from, today).length;
    return { noted, points: moodRelief(data, from, today), lines: analysisLines(data, period, today), ...heaviest(moodFactors(data, from, today), noted) };
  }, [data, period, today]);
  if (!sky) return <Screen title="Analyse" subtitle="Chargement…" />;

  return (
    <Screen
      hero={
        <MoodSky
          title={sky.title}
          line={sky.line}
          noted={plural(sky.noted, 'soir noté', 'soirs notés')}
          points={sky.points}
          period={PERIOD_TITLES[period].toLowerCase()}
          onOpen={() => router.push({ pathname: '/analyse-humeur', params: { periode: period } })}
        />
      }>
      <View>
        <View style={styles.periods}>
          {PERIODS.map(([p, label]) => (
            <Pressable key={p} onPress={() => setPeriod(p)} accessibilityRole="button" accessibilityState={{ selected: period === p }} accessibilityLabel={`Période : ${label}`} style={({ pressed }) => [styles.period, pressed && { opacity: 0.6 }]}>
              <View>
                <Text style={[styles.periodText, { color: period === p ? c.text : c.textSecondary }]}>{label}</Text>
                <View style={[styles.underline, period === p && { backgroundColor: c.accent }]} />
              </View>
            </Pressable>
          ))}
        </View>
        {sky.noted < RELIABLE_DAYS ? <Muted>Les tendances se fiabilisent après 3–4 semaines.</Muted> : null}
        <ComponentLines lines={sky.lines} period={period} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  periods: { flexDirection: 'row', gap: 28 },
  period: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-start' },
  periodText: { fontSize: 15, lineHeight: 20 },
  underline: { height: 2, marginTop: 3 },
});
