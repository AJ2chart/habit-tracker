import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { TimeRow } from '@/components/time-field';
import { Display, MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDayShort, pagesText, READ_NOW, type ReadingPlan } from '@/logic';

const STAIRS = 124;
/** Pied de l'escalier : zéro page. */
const FLOOR = 82;
const RISE = 54;
const LINE = 2.5;
/** Bord gauche de chaque marche, en part de la largeur, selon leur nombre. */
const LEFT: Record<number, number[]> = { 1: [0], 2: [0, 0.42], 3: [0, 0.25, 0.5] };

/** Les paliers et leurs dates, avec le temps que chacun demande : le prix se lit avant de s'engager. */
function Stairs({ steps }: { steps: ReadingPlan['steps'] }) {
  const c = useTheme();
  const { width } = useWindowDimensions();
  const w = Math.min(width, MaxContentWidth) - 48;
  const most = steps[steps.length - 1].pages;
  const yOf = (pages: number) => FLOOR - (pages / most) * RISE;
  const line = { position: 'absolute' as const, backgroundColor: c.text };
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={steps.map((s) => `${pagesText(s.pages)}, ${s.minutes} min, dès le ${formatDayShort(s.from)}`).join('. ')} style={styles.stairs} testID="escalier">
      {steps.map((s, i) => {
        const x = LEFT[steps.length][i] * w;
        const end = i + 1 < steps.length ? LEFT[steps.length][i + 1] * w : w;
        const y = yOf(s.pages);
        const left = x + (i ? 8 : 0);
        return (
          <View key={s.from} style={StyleSheet.absoluteFill}>
            <View style={[line, { left: x, top: y, width: end - x, height: LINE }]} />
            {i ? <View style={[line, { left: x, top: y, width: LINE, height: yOf(steps[i - 1].pages) - y + LINE }]} /> : null}
            <Text style={[styles.pages, { left, top: y - 25, color: c.text }]}>{i === steps.length - 1 ? `${s.pages} pages par jour` : s.pages}</Text>
            <Text style={[styles.under, { left, top: FLOOR + 4, color: c.textSecondary }]}>{formatDayShort(s.from)}</Text>
            <Text style={[styles.under, { left, top: FLOOR + 22, color: c.text }]}>{`${s.minutes} min`}</Text>
          </View>
        );
      })}
    </View>
  );
}

/** « Tu lis combien, en ce moment ? » (lot 62e2) : trois réponses, puis l'escalier et l'heure ; `hour` null : elle garde ses heures. */
export function ReadingAnswer({ level, onLevel, plan, hour, onHour }: { level: number | null; onLevel: (i: number) => void; plan: ReadingPlan | null; hour: string | null; onHour: (v: string) => void }) {
  const c = useTheme();
  // Les trois réponses tiennent sur une ligne, même en 360 px.
  const small = useWindowDimensions().width < 400;
  const daily = plan ? `${plan.title}, tous les jours` : '';
  return (
    <>
      <View accessibilityRole="radiogroup" style={styles.levels}>
        {READ_NOW.map((x, i) => {
          const on = i === level;
          return (
            <Pressable key={x.label} onPress={() => onLevel(i)} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} style={({ pressed }) => [styles.level, pressed && styles.pressed]}>
              <Text style={[styles.levelText, small && styles.levelSmall, { color: on ? c.text : c.textSecondary, borderBottomColor: on ? c.text : 'transparent' }]}>{x.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {plan?.tooMuch ? (
        <Text accessibilityLiveRegion="polite" style={[styles.says, { color: c.miss }]}>
          {plan.tooMuch}
        </Text>
      ) : plan ? (
        <>
          {plan.steps.length > 1 ? <Stairs steps={plan.steps} /> : <Text style={[styles.says, { color: c.text }]}>{`${pagesText(plan.steps[0].pages)} par jour suffisent, environ ${plan.minutes}\u00a0min.`}</Text>}
          <Text accessibilityLiveRegion="polite" style={[styles.note, small && styles.noteSmall, { color: c.textSecondary }]}>
            {plan.says}
          </Text>
          {hour == null ? <Text style={[styles.says, { color: c.text }]}>{`${daily}, à tes heures habituelles.`}</Text> : <TimeRow label={daily} value={hour} onChange={onHour} />}
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  levels: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20 },
  level: { minHeight: 48, justifyContent: 'center' },
  levelText: { fontSize: 16, borderBottomWidth: 2, paddingBottom: 3 },
  noteSmall: { fontSize: 14, lineHeight: 20 },
  levelSmall: { fontSize: 14 },
  stairs: { height: STAIRS, marginTop: 6 },
  pages: { position: 'absolute', fontFamily: Display.medium, fontSize: 17, lineHeight: 22 },
  under: { position: 'absolute', fontSize: 14, lineHeight: 18 },
  says: { fontSize: 16, lineHeight: 23, marginTop: 14 },
  note: { fontSize: 15, lineHeight: 21, marginTop: 12, marginBottom: 6 },
});
