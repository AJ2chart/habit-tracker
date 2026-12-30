import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { longDay } from '@/components/day/day-detail';
import { SPOKEN } from '@/components/habits/week-grid';
import { LineIcon } from '@/components/line-icon';
import { useTheme } from '@/hooks/use-theme';
import { goalLead, type GoalHabitLine, type GoalView } from '@/logic';

/** Page d'un objectif : l'habitude qui y mène, sa tenue et ses 7 derniers jours (lot 62e2). La toucher l'ouvre. */
export function HabitLine({ line, onPress }: { line: GoalHabitLine; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${line.label} : ${line.held}. Voir l’habitude`} style={({ pressed }) => [styles.habit, pressed && styles.pressed]}>
      <View style={styles.row}>
        <View style={styles.name}>
          <Text style={[styles.text, styles.shrink, { color: c.text }]}>{line.label}</Text>
          <LineIcon name="droite" size={14} color={c.text} />
        </View>
        <Text style={[styles.text, { color: line.bad ? c.miss : c.textSecondary }]}>{line.held}</Text>
      </View>
      <View style={styles.week}>
        {line.week.map((d) => (
          <View key={d.day} accessible accessibilityLabel={`${longDay(d.day)} : ${SPOKEN[d.mark]}`} style={styles.day}>
            {d.mark === 'fait' ? <LineIcon name="coche" size={20} color={c.text} /> : d.mark === 'echec' ? <LineIcon name="croix" size={20} color={c.miss} /> : <View style={d.mark === 'vide' ? styles.ring : [styles.before, { backgroundColor: c.off }]} />}
          </View>
        ))}
      </View>
    </Pressable>
  );
}

/** Page d'une habitude : l'objectif où elle mène, avec son étoile. */
export function GoalLeadLine({ view, onPress }: { view: GoalView; onPress: () => void }) {
  const c = useTheme();
  const { label, value } = goalLead(view);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label} : ${value}. Voir l’objectif`} style={({ pressed }) => [styles.lead, pressed && styles.pressed]}>
      <Image source={require('@/assets/images/ciel/etoile-eclat.png')} tintColor={view.done ? c.accent : view.trouble ? c.miss : c.text} style={styles.star} />
      <Text style={[styles.text, styles.flex, { color: c.text }]}>{label}</Text>
      <Text style={[styles.text, { color: c.textSecondary }]}>{value}</Text>
      <LineIcon name="droite" size={14} color={c.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  flex: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  text: { fontSize: 16, lineHeight: 21 },
  habit: { paddingTop: 10, paddingBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  name: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 },
  week: { flexDirection: 'row', alignItems: 'center', minHeight: 36, marginHorizontal: -10 },
  day: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  ring: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: '#6B6860' },
  before: { width: 4, height: 4, borderRadius: 2 },
  lead: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, marginBottom: 8 },
  star: { width: 22, height: 22 },
});
