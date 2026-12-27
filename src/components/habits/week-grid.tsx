import { Pressable, StyleSheet, Text, View } from 'react-native';

import { longDay } from '@/components/day/day-detail';
import { LineIcon } from '@/components/line-icon';
import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { type DayCount, type DayKey, type DayMark, type HabitTrack, type MarkedDay } from '@/logic';

export const DAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
export const SPOKEN: Record<DayMark, string> = { fait: 'fait', echec: 'échec', vide: 'pas noté', hors: 'pas suivi' };

/** La grille de l'onglet Semaine, une ligne par habitude suivie ; `dense` : lignes resserrées, à partir de 5 habitudes. */
export function WeekGrid({ tracks, weeks, counts, today, dense, onOpen }: { tracks: HabitTrack[]; weeks: MarkedDay[][]; counts: DayCount[]; today: DayKey; dense: boolean; onOpen: (t: HabitTrack) => void }) {
  const c = useTheme();
  return (
    <View>
      <View style={styles.row}>
        {weeks[0]?.map((d, i) => (
          <View key={d.day} style={styles.cell}>
            <Text style={[styles.letter, { color: d.day === today ? c.text : c.textSecondary }]}>{DAY_LETTERS[i]}</Text>
            <Text style={[styles.letter, { color: d.day === today ? c.text : c.textSecondary }]}>{String(Number(d.day.slice(8)))}</Text>
          </View>
        ))}
      </View>
      {tracks.map((t, i) => {
        const n = counts[i];
        if (!n.total) return null;
        return (
          <Pressable key={t.habit.id} onPress={() => onOpen(t)} accessibilityRole="button" accessibilityLabel={`${t.habit.name} : ${n.held} sur ${n.goal}. Voir l’habitude`} style={({ pressed }) => [dense ? styles.dense : styles.habit, pressed && { opacity: 0.6 }]}>
            <View style={styles.head}>
              <View style={styles.title}>
                <Text style={[styles.name, dense && styles.small, { color: c.text }]} numberOfLines={2}>
                  {t.habit.name}
                </Text>
                <LineIcon name="droite" size={14} color={c.text} />
              </View>
              <Text style={[styles.count, dense && styles.small, { color: c.textSecondary }]}>{`${n.held} sur ${n.goal}`}</Text>
            </View>
            <View style={[styles.row, { minHeight: dense ? 25 : 32 }]}>
              {weeks[i].map((d) => (
                <View key={d.day} accessible accessibilityLabel={`${longDay(d.day)} : ${SPOKEN[d.mark]}`} style={styles.cell}>
                  {d.mark === 'fait' ? <LineIcon name="coche" size={20} color={c.text} /> : d.mark === 'echec' ? <LineIcon name="croix" size={20} color={c.miss} /> : d.mark === 'vide' ? <View style={[styles.ring, dense && styles.ringSmall]} /> : null}
                </View>
              ))}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  letter: { fontSize: 14, lineHeight: 20 },
  habit: { paddingTop: 10 },
  dense: { paddingTop: 5 },
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, minHeight: 24 },
  title: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 },
  name: { flexShrink: 1, fontSize: 15, lineHeight: 21 },
  small: { fontSize: 14, lineHeight: 19 },
  count: { fontFamily: Display.medium, fontSize: 15, lineHeight: 21 },
  ring: { width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: '#6B6860' },
  ringSmall: { width: 16, height: 16, borderRadius: 8 },
});
