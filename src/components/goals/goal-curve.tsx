import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { CHART_HEIGHT, goalChart, type ChartLabel, type Data, type DayKey, type GoalView, type Spot } from '@/logic';

const DOT = 8;
const LABEL = 48;
const PLAN = '#7B7E85';

/** Un trait de `a` à `b`, un peu plus long : deux traits qui se suivent se touchent.
 * Placé par `transform` : `left` et `top` sont arrondis au pixel, et une courbe douce montre alors des crans. */
function Line({ a, b, size, color }: { a: Spot; b: Spot; size: number; color: string }) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) + 1;
  return <View style={{ position: 'absolute', left: 0, top: 0, width: length, height: size, backgroundColor: color, transform: [{ translateX: (a[0] + b[0] - length) / 2 }, { translateY: (a[1] + b[1] - size) / 2 }, { rotate: `${Math.atan2(b[1] - a[1], b[0] - a[0])}rad` }] }} />;
}

/** Tirets de `a` à `b` : 4 px, un vide de 5. */
function Dashes({ a, b, color }: { a: Spot; b: Spot; color: string }) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const at = (d: number): Spot => [a[0] + ((b[0] - a[0]) * d) / length, a[1] + ((b[1] - a[1]) * d) / length];
  return Array.from({ length: Math.max(0, Math.floor((length - 8) / 9)) }, (_, i) => <Line key={i} a={at(8 + i * 9)} b={at(12 + i * 9)} size={2} color={color} />);
}

/** Ce qui est fait et la ligne d'arrivée ; avec une date, le chemin prévu et l'arrivée au rythme du moment (lot 62d2). */
export function GoalCurve({ data, view, today }: { data: Data; view: GoalView; today: DayKey }) {
  const c = useTheme();
  const { width } = useWindowDimensions();
  const w = Math.min(width, MaxContentWidth) - 48;
  const { done, path, ahead, finish, aim, months, spoken } = goalChart(data, view, today, w);
  const color = view.done ? c.accent : view.trouble === 'arret' ? c.miss : c.text;
  const next = view.trouble === 'rythme' ? c.miss : c.text;
  const label = (l: ChartLabel, tint: string = c.textSecondary) => {
    const place = l.align === 'right' ? { right: w - l.x } : l.align === 'left' ? { left: l.x } : { left: l.x - LABEL / 2, width: LABEL, textAlign: 'center' as const };
    return (
      <Text key={`${l.text}-${l.x}`} style={[styles.text, { top: l.y, color: tint }, place]}>
        {l.text}
      </Text>
    );
  };
  return (
    <View testID="courbe" accessible accessibilityRole="image" accessibilityLabel={spoken} style={styles.box}>
      <View style={[styles.finish, { top: finish }]}>
        {Array.from({ length: Math.floor(w / 7) }, (_, i) => (
          <View key={i} style={styles.dash} />
        ))}
      </View>
      {path.slice(1).map((p, i) => (
        <Line key={i} a={path[i]} b={p} size={1.5} color={PLAN} />
      ))}
      {label(aim)}
      {ahead ? (
        <>
          <Dashes a={done.at(-1)!} b={ahead.to} color={next} />
          <View style={[styles.dot, styles.end, { left: ahead.to[0] - DOT / 2, top: ahead.to[1] - DOT / 2, borderColor: next, backgroundColor: c.background }]} />
          {ahead.label ? label(ahead.label, next) : null}
        </>
      ) : null}
      {done.slice(1).map((p, i) => (
        <Line key={i} a={done[i]} b={p} size={2.5} color={color} />
      ))}
      {done.map(([x, y]) => (
        <View key={x} style={[styles.dot, { left: x - DOT / 2, top: y - DOT / 2, backgroundColor: color }]} />
      ))}
      {months.map((m) => label(m))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { height: CHART_HEIGHT, marginTop: 8 },
  finish: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between' },
  dash: { width: 2, height: 1, backgroundColor: '#8d897f' },
  dot: { position: 'absolute', width: DOT, height: DOT, borderRadius: DOT / 2 },
  end: { borderWidth: 2 },
  text: { position: 'absolute', fontSize: 13, lineHeight: 18 },
});
