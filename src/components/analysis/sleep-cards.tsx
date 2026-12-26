import { StyleSheet, Text, View } from 'react-native';

import { CompareBlock, DashedLine, fr1 } from '@/components/analysis/compare';
import { Card, Muted } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDayShort, formatDuration, plural, SHORT_NIGHT_MIN, type SleepStats, type SportEffects } from '@/logic';

const CHART_H = 120;
const LINK = 'Un lien, pas forcément une cause.';
const NIGHT_SIDES: [string, string] = ['après une nuit de 6 h ou plus', 'après une nuit de moins de 6 h'];

/** Durée moyenne, réveils, puis une barre par nuit (30 j) ou par semaine, face à la ligne des 6 h. */
export function SleepNightsCard({ stats }: { stats: SleepStats }) {
  const c = useTheme();
  const { bars, by } = stats;
  const perMin = CHART_H / Math.max(8 * 60, ...bars.map((b) => b.minutes ?? 0));
  // « 0,5 réveil », « 2 réveils » : arrondi d'abord, pour accorder le mot avec le nombre affiché.
  const rounded = stats.awakenings == null ? null : Math.round(stats.awakenings * 10) / 10;
  const awake = rounded == null ? 'Réveils non notés' : `${String(rounded).replace('.', ',')} ${rounded >= 2 ? 'réveils' : 'réveil'} par nuit`;
  return (
    <Card title="Tes nuits">
      <View style={styles.top}>
        <Text style={[styles.big, { color: c.text }]}>{formatDuration(stats.minutes)}</Text>
        <Text style={[styles.topText, { color: c.text }]}>en moyenne</Text>
      </View>
      <Muted>{`${awake} · ${plural(stats.nights, 'nuit notée', 'nuits notées')}`}</Muted>
      <View style={styles.chart}>
        {bars.map((b) => (
          <View
            key={b.day}
            accessible={b.minutes != null}
            accessibilityLabel={b.minutes == null ? undefined : `${by === 'nuit' ? 'Nuit, réveil le' : 'Semaine du'} ${formatDayShort(b.day)} : ${formatDuration(b.minutes)}`}
            style={styles.col}>
            {b.minutes == null ? null : (
              <View style={[styles.bar, { height: b.minutes * perMin }, b.minutes < SHORT_NIGHT_MIN ? { backgroundColor: c.warn } : { backgroundColor: c.textSecondary, opacity: 0.5 }]} />
            )}
          </View>
        ))}
        <DashedLine bottom={SHORT_NIGHT_MIN * perMin} testID="six-heures" />
      </View>
      <View style={styles.between}>
        <Muted>{`${by === 'nuit' ? '' : 'Sem. du '}${formatDayShort(bars[0].day)}`}</Muted>
        <Muted>{by === 'nuit' ? 'aujourd’hui' : 'en cours'}</Muted>
      </View>
      <Muted>{by === 'nuit' ? 'Pointillés : 6 h. En rouge, les nuits plus courtes.' : 'Moyenne de chaque semaine. Pointillés : 6 h. En rouge, les semaines en dessous.'}</Muted>
    </Card>
  );
}

/** Humeur du soir selon la durée de la nuit, puis selon les réveils. */
export function SleepMoodCard({ stats }: { stats: SleepStats }) {
  const outOf5 = (n: number) => `${fr1(n)}/5`;
  return (
    <Card title="Humeur du soir">
      <CompareBlock title="SELON LA DURÉE" data={stats.moodByLength} labels={['Nuit de 6 h ou plus', 'Nuit de moins de 6 h']} unit="soir" sides={NIGHT_SIDES} format={outOf5} />
      <CompareBlock title="SELON LES RÉVEILS" data={stats.moodByAwakenings} labels={['0 ou 1 réveil', '2 réveils ou plus']} unit="soir" sides={['après 0 ou 1 réveil', 'après 2 réveils ou plus']} format={outOf5} />
      {stats.moodByLength.ready || stats.moodByAwakenings.ready ? <Muted>{LINK}</Muted> : null}
    </Card>
  );
}

/** Écran Sport : la nuit et l'énergie après une séance, et les séances tenues selon la nuit d'avant. */
export function SportEffectsCard({ effects }: { effects: SportEffects }) {
  const labels: [string, string] = ['Séance la veille', 'Pas de séance la veille'];
  const sides: [string, string] = ['avec séance la veille', 'sans séance la veille'];
  return (
    <Card title="Séances, nuits et énergie">
      <CompareBlock title="NUIT SUIVANTE" data={effects.night} labels={labels} unit="nuit" sides={sides} format={(n) => formatDuration(Math.round(n))} />
      <CompareBlock title="ÉNERGIE DU LENDEMAIN MATIN" data={effects.energy} labels={labels} unit="matin" sides={sides} format={(n) => `${fr1(n)}/5`} />
      <CompareBlock
        title="SÉANCES FAITES SUR PRÉVUES"
        data={effects.sessions}
        labels={['Après 6 h ou plus', 'Après moins de 6 h']}
        unit="jour"
        sides={[`avec séance prévue ${NIGHT_SIDES[0]}`, `avec séance prévue ${NIGHT_SIDES[1]}`]}
        format={(s) => `${s.done} sur ${s.planned}`}
      />
      {effects.night.ready || effects.energy.ready || effects.sessions.ready ? <Muted>{LINK}</Muted> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two },
  big: { fontSize: 32, fontWeight: '600', fontVariant: ['tabular-nums'] },
  topText: { fontSize: 15, fontWeight: '500' },
  chart: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: CHART_H },
  col: { flex: 1, minWidth: 0 },
  bar: { borderRadius: 2 },
  between: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
});
