import { Fragment } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { goalAmount, shortMonth, type GoalView } from '@/logic';

const HEIGHT = 164;
/** Hauteur de la ligne d'arrivée, et du zéro. */
const TOP = 32;
const FLOOR = 128;
/** Ligne d'arrivée en bas : son chiffre se lit dessous, au-dessus des mois. */
const FLOOR_DOWN = 112;
const DOT = 8;
const EDGE = 16;
const LABEL = 60;

/** Quatre derniers mois : un point par mois, et la ligne d'arrivée en pointillés. */
export function GoalCurve({ view }: { view: GoalView }) {
  const c = useTheme();
  const { width } = useWindowDimensions();
  const w = Math.min(width, MaxContentWidth) - 48;
  const unit = view.goal.unit;
  const values = view.months.flatMap((m) => (m.value == null ? [] : [m.value]));
  const start = view.goal.start ?? 0;
  const high = Math.max(view.total, view.current, start, ...values);
  // Depuis un départ, l'échelle va du départ à l'arrivée (82 à 75 kg) ; sinon elle part de zéro.
  const low = Math.min(view.total, view.current, start, ...values);
  const floor = view.down ? FLOOR_DOWN : FLOOR;
  const xOf = (i: number) => EDGE + (i * (w - EDGE * 2)) / (view.months.length - 1);
  const yOf = (n: number) => floor - (Math.max(0, n - low) / (high - low)) * (floor - TOP);
  const points = view.months.flatMap((m, i) => (m.value == null ? [] : [{ x: xOf(i), y: yOf(m.value), month: m.month }]));
  const color = view.done ? c.accent : view.trouble === 'arret' ? c.miss : c.text;
  // Le chiffre visé se lit là où la courbe ne passe pas : atteint ce mois-ci, à gauche ; atteint avant, sous la ligne.
  const last = view.months.at(-2)?.value;
  const before = last != null && (view.down ? last <= view.total : last >= view.total);
  // Au-dessus de la ligne ; un chiffre qui baisse l'atteint par le haut : tout s'inverse.
  const [clear, other] = view.down ? [6, -22] : [-22, 6];
  const aim = !view.done ? { right: 0, top: yOf(view.total) + clear } : before ? { right: 0, top: yOf(view.total) + other } : { left: 0, top: yOf(view.total) + clear };
  const spoken = view.months.map((m) => `${shortMonth(m.month)} : ${m.value == null ? 'rien' : goalAmount(m.value, unit)}`).join(', ');
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${spoken}. Objectif : ${goalAmount(view.total, unit)}`} style={styles.box}>
      <View style={[styles.finish, { top: yOf(view.total) }]}>
        {Array.from({ length: Math.floor(w / 7) }, (_, i) => (
          <View key={i} style={styles.dash} />
        ))}
      </View>
      <Text style={[styles.text, styles.aim, aim, { color: c.textSecondary }]}>{goalAmount(view.total, unit)}</Text>
      {points.map((p, i) => {
        const next = points[i + 1];
        const length = next ? Math.hypot(next.x - p.x, next.y - p.y) : 0;
        return (
          <Fragment key={p.month}>
            {next ? <View style={{ position: 'absolute', left: (p.x + next.x - length) / 2, top: (p.y + next.y) / 2 - 1.25, width: length, height: 2.5, backgroundColor: color, transform: [{ rotate: `${Math.atan2(next.y - p.y, next.x - p.x)}rad` }] }} /> : null}
            <View style={{ position: 'absolute', left: p.x - DOT / 2, top: p.y - DOT / 2, width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: color }} />
          </Fragment>
        );
      })}
      {view.months.map((m, i) => (
        <Text key={m.month} style={[styles.text, styles.month, { left: xOf(i) - LABEL / 2, color: c.textSecondary }]}>
          {shortMonth(m.month)}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { height: HEIGHT, marginTop: 8 },
  finish: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between' },
  dash: { width: 2, height: 1, backgroundColor: '#8d897f' },
  text: { fontSize: 13, lineHeight: 18 },
  aim: { position: 'absolute' },
  month: { position: 'absolute', bottom: 0, width: LABEL, textAlign: 'center' },
});
