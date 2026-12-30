import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { CHART_H, Curve } from '@/components/analysis/analysis-cards';
import { Card, Muted, TextButton } from '@/components/ui';
import { MoodColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDayShort, type DayKey, type ExerciseDetail } from '@/logic';

/** Séances listées d'un coup (les suivantes avec « Afficher plus »). */
const PAGE = 10;

const METRIC_HELP: Record<ExerciseDetail['metric'], string> = {
  Volume: 'Répétitions × charge, toutes séries comprises.',
  Répétitions: 'Total des répétitions de la séance.',
  Durée: 'Durée totale de la séance pour cet exercice.',
  Distance: 'Distance totale de la séance.',
};

/** Jour avec son année si ce n'est pas celle d'aujourd'hui : « 22 déc. », « 22 déc. 2025 ». */
const dayWithYear = (k: DayKey, today: DayKey) => `${formatDayShort(k)}${k.slice(0, 4) === today.slice(0, 4) ? '' : ` ${k.slice(0, 4)}`}`;

/** Record et courbe par séance d'un exercice (lot 33). */
export function ExerciseCurveCard({ detail, today }: { detail: ExerciseDetail; today: DayKey }) {
  const c = useTheme();
  const [width, setWidth] = useState(0);
  const { sessions } = detail;
  const values = sessions.map((s) => s.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const low = sessions.find((s) => s.value === min);
  const high = sessions.find((s) => s.value === max);
  return (
    <Card title={detail.name}>
      <View>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>RECORD</Text>
        <Text style={[styles.record, { color: c.text }]}>{detail.record.text}</Text>
        <Muted>{`le ${dayWithYear(detail.record.date, today)}, toutes périodes confondues`}</Muted>
      </View>
      {sessions.length ? (
        <>
          <View>
            <Text style={[styles.kicker, { color: c.textSecondary }]}>{`${detail.metric.toUpperCase()} PAR SÉANCE`}</Text>
            <Muted>{METRIC_HELP[detail.metric]}</Muted>
          </View>
          {sessions.length > 1 && low && high ? (
            <View
              accessible
              accessibilityLabel={`${detail.metric} par séance : ${sessions[0].valueText} au début, ${sessions[sessions.length - 1].valueText} à la fin, entre ${low.valueText} et ${high.valueText}`}
              style={styles.chart}>
              <Text style={[styles.axis, { color: c.textSecondary }]}>{high.valueText}</Text>
              <View style={{ height: CHART_H }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
                {[0, 1].map((g) => (
                  <View key={g} style={[styles.grid, { top: g * CHART_H, backgroundColor: c.line }]} />
                ))}
                {width ? <Curve values={values.map((v) => (max > min ? (v - min) / (max - min) : 0.5))} width={width} color={MoodColors[4]} /> : null}
              </View>
              {min < max ? <Text style={[styles.axis, { color: c.textSecondary }]}>{low.valueText}</Text> : null}
              <View style={styles.between}>
                <Text style={[styles.axis, { color: c.textSecondary }]}>{dayWithYear(sessions[0].date, today)}</Text>
                <Text style={[styles.axis, { color: c.textSecondary }]}>{dayWithYear(sessions[sessions.length - 1].date, today)}</Text>
              </View>
            </View>
          ) : (
            <Muted>La courbe apparaît à partir de 2 séances.</Muted>
          )}
        </>
      ) : (
        <Muted>Aucune séance finie avec cet exercice sur la période.</Muted>
      )}
    </Card>
  );
}

/** Prévu et fait, la séance la plus récente d'abord. */
export function PlannedDoneCard({ detail, today }: { detail: ExerciseDetail; today: DayKey }) {
  const c = useTheme();
  const [shown, setShown] = useState(PAGE);
  const list = [...detail.sessions].reverse();
  return (
    <Card title="Prévu et fait">
      {detail.unknownPlan ? <Muted>Prévu inconnu pour certaines séances (faites avant cette mise à jour, ou notées après un changement de la séance) : seul le fait est montré.</Muted> : null}
      {list.slice(0, shown).map((s) => (
        <View key={s.id} style={[styles.session, { borderTopColor: c.line }]}>
          <View style={styles.between}>
            <Text style={[styles.date, { color: c.text }]}>{dayWithYear(s.date, today)}</Text>
            <Text style={[styles.value, { color: c.textSecondary }]}>{s.valueText}</Text>
          </View>
          {s.planned ? <Text style={[styles.line, { color: c.textSecondary }]}>{`Prévu : ${s.planned}`}</Text> : null}
          <Text style={[styles.line, { color: c.text }]}>{`Fait : ${s.done}`}</Text>
        </View>
      ))}
      {list.length > shown ? <TextButton label={`Afficher plus (${list.length - shown})`} onPress={() => setShown(shown + PAGE)} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  kicker: { fontSize: 11, fontWeight: '500', letterSpacing: 1.4 },
  record: { fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
  chart: { gap: 6 },
  axis: { fontSize: 12, fontVariant: ['tabular-nums'] },
  grid: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth },
  between: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  session: { gap: 2, paddingTop: Spacing.two, borderTopWidth: StyleSheet.hairlineWidth },
  date: { fontSize: 14, fontWeight: '600' },
  value: { fontSize: 13, fontVariant: ['tabular-nums'] },
  line: { fontSize: 14, fontVariant: ['tabular-nums'] },
});
