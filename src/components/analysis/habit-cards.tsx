import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card, Muted } from '@/components/ui';
import { MoodColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { FACTOR_MIN_DAYS, formatDayShort, habitTrend, MOOD_MIN_WITHOUT, plural, type HabitStats, type HabitTrend, type HabitWeek, type Period } from '@/logic';

/** Hauteur d'un jour dans les barres : 7 jours = toute la hauteur. */
const DAY_H = 16;
const MINI_DAY_H = 4;
/** Colonnes au moins (vides à gauche) : une habitude toute récente n'a pas une barre large comme l'écran. */
const MIN_COLUMNS = 5;

const fr1 = (n: number) => n.toFixed(1).replace('.', ',');

function useTrendColor() {
  const c = useTheme();
  return (t: HabitTrend) => (t === 'en hausse' ? MoodColors[4] : t === 'en baisse' ? MoodColors[0] : c.textSecondary);
}

/** Barre d'une semaine : jaune si l'objectif est atteint, grise sinon. */
function Bar({ week, dayHeight }: { week: HabitWeek; dayHeight: number }) {
  const c = useTheme();
  return (
    <View
      style={{
        width: '100%',
        height: Math.max(2, week.count * dayHeight),
        borderRadius: 2,
        backgroundColor: week.reached ? c.accent : c.textSecondary,
        opacity: week.reached ? 1 : 0.5,
      }}
    />
  );
}

/** Une ligne par habitude : nom, jours tenus et tendance, petites barres par semaine ; toucher ouvre le détail. */
export function HabitListCard({ stats, period }: { stats: HabitStats[]; period: Period }) {
  const c = useTheme();
  const trendColor = useTrendColor();
  if (!stats.length)
    return (
      <Card>
        <Muted>Aucune habitude suivie pour l’instant : ajoute-en une avec le « + » des habitudes, dans Aujourd’hui.</Muted>
      </Card>
    );
  return (
    <Card>
      {stats.map((s, i) => {
        const trend = habitTrend(s);
        const days = plural(s.held, 'jour');
        return (
          <Pressable
            key={s.habit.id}
            onPress={() => router.push({ pathname: '/analyse-habitude', params: { habitude: s.habit.id, periode: period } })}
            accessibilityRole="button"
            accessibilityLabel={`${s.habit.name} : ${days}${trend ? `, ${trend}` : ''}. Voir le détail`}
            style={({ pressed }) => [styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line, paddingTop: Spacing.two }, pressed && { opacity: 0.6 }]}>
            <View style={styles.rowText}>
              <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
                {s.habit.name}
              </Text>
              <Text style={[styles.facts, { color: c.textSecondary }]}>
                {days}
                {trend ? ' · ' : ''}
                {trend ? <Text style={{ color: trendColor(trend) }}>{trend}</Text> : null}
              </Text>
            </View>
            <View style={styles.mini}>
              {s.weeks.map((w) => (
                <View key={w.week} style={styles.miniCol}>
                  <Bar week={w} dayHeight={MINI_DAY_H} />
                </View>
              ))}
            </View>
            <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
          </Pressable>
        );
      })}
    </Card>
  );
}

/** Jours tenus sur la période, et la tendance en clair. */
export function HabitHeldCard({ stats }: { stats: HabitStats }) {
  const c = useTheme();
  const trendColor = useTrendColor();
  const trend = habitTrend(stats);
  return (
    <Card title={stats.habit.name}>
      <View style={styles.held}>
        <Text style={[styles.big, { color: c.text }]}>{String(stats.held)}</Text>
        <Text style={[styles.heldText, { color: c.text }]}>{`${stats.held > 1 ? 'jours tenus' : 'jour tenu'} sur ${stats.total}`}</Text>
      </View>
      {trend ? (
        <>
          <Text style={[styles.trend, { color: trendColor(trend) }]}>{trend.charAt(0).toUpperCase() + trend.slice(1)}</Text>
          <Muted>Les 2 dernières semaines complètes, comparées à celles d’avant dans la période.</Muted>
        </>
      ) : (
        <Muted>La tendance apparaît après 3 semaines complètes.</Muted>
      )}
    </Card>
  );
}

/** Une barre par semaine avec son nombre, ligne pointillée à l'objectif hebdomadaire. */
export function HabitWeeksCard({ stats }: { stats: HabitStats }) {
  const c = useTheme();
  const { weeks, habit } = stats;
  const empty = Math.max(0, MIN_COLUMNS - weeks.length);
  return (
    <Card title="Par semaine">
      <View>
        <View style={styles.bars}>
          {Array.from({ length: empty }, (_, i) => (
            <View key={`vide${i}`} style={styles.col} />
          ))}
          {weeks.map((w) => (
            <View
              key={w.week}
              accessible
              accessibilityLabel={`Semaine du ${formatDayShort(w.week)}${w.current ? ', en cours' : ''} : ${plural(w.count, 'jour')} sur ${habit.perWeek}`}
              style={styles.col}>
              <Text style={[styles.count, { color: c.text }]}>{String(w.count)}</Text>
              <Bar week={w} dayHeight={DAY_H} />
            </View>
          ))}
        </View>
        {/* Pointillés dessinés un à un : Android ne sait pas pointiller un seul bord. */}
        <View testID="objectif" pointerEvents="none" style={[styles.goal, { bottom: habit.perWeek * DAY_H }]}>
          {Array.from({ length: 32 }, (_, i) => (
            <View key={i} style={[styles.dash, { backgroundColor: c.text }]} />
          ))}
        </View>
      </View>
      <View style={styles.between}>
        <Muted>{empty ? '' : `Sem. du ${formatDayShort(weeks[0].week)}`}</Muted>
        <Muted>en cours</Muted>
      </View>
      <Muted>{`Pointillés : ton objectif actuel, ${plural(habit.perWeek, 'jour')} par semaine. En jaune, les semaines où il est atteint.`}</Muted>
    </Card>
  );
}

/** Humeur du soir moyenne les jours avec et les jours sans l'habitude. */
export function HabitMoodCard({ stats }: { stats: HabitStats }) {
  const c = useTheme();
  const m = stats.mood;
  const line = (label: string, avg: number, days: number) => (
    <View style={styles.between}>
      <Text style={[styles.moodLabel, { color: c.text }]}>{`${label} (${plural(days, 'jour')})`}</Text>
      <Text style={[styles.moodValue, { color: c.text }]}>{`${fr1(avg)}/5`}</Text>
    </View>
  );
  return (
    <Card title="Humeur du soir">
      {m ? (
        <>
          {line('Jours avec', m.withAvg, m.withDays)}
          {line('Jours sans', m.withoutAvg, m.withoutDays)}
          <Muted>Un lien, pas forcément une cause.</Muted>
        </>
      ) : (
        <Muted>{`Pas encore assez de soirs notés pour comparer\u00a0: il en faut ${FACTOR_MIN_DAYS} avec l’habitude et ${MOOD_MIN_WITHOUT} sans.`}</Muted>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 48 },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
  facts: { fontSize: 13, fontVariant: ['tabular-nums'] },
  mini: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 7 * MINI_DAY_H },
  miniCol: { width: 6 },
  chevron: { fontSize: 18, lineHeight: 20 },
  held: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two },
  big: { fontSize: 32, fontWeight: '600', fontVariant: ['tabular-nums'] },
  heldText: { fontSize: 15, fontWeight: '500' },
  trend: { fontSize: 15, fontWeight: '600' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 7 * DAY_H + 18 },
  col: { flex: 1, minWidth: 0, alignItems: 'center' },
  count: { fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  goal: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between' },
  dash: { width: 4, height: 1 },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: Spacing.two },
  moodLabel: { flex: 1, minWidth: 0, fontSize: 14 },
  moodValue: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
