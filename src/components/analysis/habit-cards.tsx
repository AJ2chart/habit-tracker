import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DashedLine, fr1, ValueLine } from '@/components/analysis/compare';
import { LineIcon } from '@/components/line-icon';
import { Button, Card, Muted } from '@/components/ui';
import { MoodTextColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { FACTOR_MIN_DAYS, formatDayShort, habitTrend, missingLine, MOOD_MIN_WITHOUT, plural, ROUTINE_ID, type CauseLine, type HabitCauses, type HabitStats, type HabitTrend, type HabitWeek, type Period, type RoutineStats } from '@/logic';

/** Hauteur d'un jour dans les barres : 7 jours = toute la hauteur. */
const DAY_H = 16;
const MINI_DAY_H = 4;
/** Colonnes au moins (vides à gauche) : une habitude toute récente n'a pas une barre large comme l'écran. */
const MIN_COLUMNS = 5;

function useTrendColor() {
  const c = useTheme();
  return (t: HabitTrend) => (t === 'en hausse' ? MoodTextColors[4] : t === 'en baisse' ? MoodTextColors[0] : c.textSecondary);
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
        <Muted>Aucune habitude suivie pour l’instant : ajoute-en une avec le « + » du journal du soir.</Muted>
      </Card>
    );
  return (
    <Card>
      <Muted>Une barre par semaine, en jaune quand l’objectif est atteint.</Muted>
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

/** Faits, échecs, pas notés (lot 45b2) : une barre partagée et les trois nombres. */
export function HabitDays({ stats }: { stats: HabitStats }) {
  const c = useTheme();
  const { held, failed } = stats;
  const unknown = stats.total - held - failed;
  const parts = [
    { key: 'faits', n: held, text: plural(held, 'fait'), bar: c.accent, color: c.text },
    { key: 'echecs', n: failed, text: plural(failed, 'échec'), bar: c.miss, color: failed ? c.miss : c.textSecondary },
    { key: 'pas-notes', n: unknown, text: plural(unknown, 'pas noté', 'pas notés'), bar: c.faint, color: c.textSecondary },
  ];
  return (
    <View style={styles.days}>
      <View style={styles.mix} testID="jours-notes">
        {parts.map((p) => (p.n ? <View key={p.key} style={[styles.mixPart, { flex: p.n, backgroundColor: p.bar }]} /> : null))}
      </View>
      <View style={styles.legend}>
        {parts.map((p) => (
          <Text key={p.key} style={[styles.legendText, { color: p.color }]}>
            {p.text}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** Jours de la période (une habitude) ou matins tenus (la routine), et la tendance en clair. */
export function HabitHeldCard({ stats }: { stats: HabitStats }) {
  const c = useTheme();
  const trendColor = useTrendColor();
  const trend = habitTrend(stats);
  return (
    <Card title={stats.habit.name}>
      {stats.habit.id === ROUTINE_ID ? (
        <View style={styles.held}>
          <Text style={[styles.big, { color: c.text }]}>{String(stats.held)}</Text>
          <Text style={[styles.heldText, { color: c.text }]}>{`${stats.held > 1 ? 'jours tenus' : 'jour tenu'} sur ${stats.total}`}</Text>
        </View>
      ) : (
        <HabitDays stats={stats} />
      )}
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

/** Une cause : son nombre d'échecs, celui de la période d'avant, une barre ; « Réglée ? » si elle a disparu (jamais sans `onSettle`). */
export function CauseItem({ cause, max, onSettle }: { cause: CauseLine; max: number; onSettle?: (id: string) => void }) {
  const c = useTheme();
  const before = cause.previous == null ? '' : `${cause.previous} avant`;
  return (
    <View style={styles.cause}>
      <View
        accessible
        accessibilityLabel={`Cause ${cause.name}${cause.settled ? ', réglée' : ''} : ${plural(cause.count, 'échec')}${before && `, ${before}`}`}
        style={{ gap: 4 }}>
        <View style={styles.causeLine}>
          <Text style={[styles.causeName, { color: cause.settled ? c.textSecondary : c.text }]}>{cause.name}</Text>
          <Text style={[styles.causeCount, { color: cause.settled ? c.textSecondary : c.text }]}>{String(cause.count)}</Text>
          {before ? <Text style={[styles.facts, { color: c.textSecondary }]}>{before}</Text> : null}
          {cause.settled ? <LineIcon name="coche" size={16} color={c.textSecondary} /> : null}
        </View>
        {cause.count && !cause.settled ? <View style={[styles.causeBar, { width: `${(cause.count / max) * 100}%`, backgroundColor: c.miss }]} /> : null}
      </View>
      {cause.askAfter && onSettle ? (
        <View style={styles.ask}>
          <Text style={[styles.askText, { color: c.textSecondary }]}>{`Plus notée depuis ${plural(cause.askAfter, 'jour')}.`}</Text>
          <Button label={'Réglée\u00a0?'} accessibilityLabel={`${cause.name} : réglée ?`} variant="ghost" onPress={() => onSettle(cause.id)} />
        </View>
      ) : null}
    </View>
  );
}

/** Causes des échecs sur la période (lot 45b2) ; les réglées restent en gris, dessous, pour voir une rechute. */
export function HabitCausesCard({ causes, onSettle }: { causes: HabitCauses; onSettle: (id: string) => void }) {
  const { lines, comparedOn } = causes;
  const max = Math.max(1, ...lines.filter((x) => !x.settled).map((x) => x.count));
  return (
    <Card title="Causes des échecs">
      {lines.length ? lines.map((x) => <CauseItem key={x.id} cause={x} max={max} onSettle={onSettle} />) : <Muted>Aucune cause notée. Choisis-en une dans le journal du soir, sous chaque échec.</Muted>}
      {lines.length && comparedOn ? <Muted>{`Comparaison avec la période d’avant à partir du ${formatDayShort(comparedOn)}`}</Muted> : null}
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
        <DashedLine bottom={habit.perWeek * DAY_H} testID="objectif" />
      </View>
      <View style={styles.between}>
        <Muted>{empty ? '' : `Sem. du ${formatDayShort(weeks[0].week)}`}</Muted>
        <Muted>en cours</Muted>
      </View>
      <Muted>{`Pointillés : ton objectif actuel, ${plural(habit.perWeek, 'jour')} par semaine. En jaune, les semaines où il est atteint.`}</Muted>
    </Card>
  );
}

/** Humeur du soir moyenne les jours faits et les jours d'échec noté ; un jour pas noté ne compte d'aucun côté. */
export function HabitMoodCard({ stats }: { stats: HabitStats }) {
  const m = stats.mood;
  const routine = stats.habit.id === ROUTINE_ID;
  return (
    <Card title="Humeur du soir">
      {m ? (
        <>
          <ValueLine label={`${routine ? 'Jours avec' : 'Faite'} (${plural(m.withDays, 'jour')})`} value={`${fr1(m.withAvg)}/5`} />
          <ValueLine label={`${routine ? 'Jours sans' : 'Échec'} (${plural(m.withoutDays, 'jour')})`} value={`${fr1(m.withoutAvg)}/5`} />
          <Muted>Un lien, pas forcément une cause.</Muted>
        </>
      ) : (
        <Muted>{`Pas encore assez de soirs notés pour comparer\u00a0: il en faut ${FACTOR_MIN_DAYS} avec ${routine ? 'la routine' : 'l’habitude faite'} et ${MOOD_MIN_WITHOUT} ${routine ? 'sans' : 'avec un échec noté'}.`}</Muted>
      )}
    </Card>
  );
}

/** Routine du matin (lot 44a) : l'étape la plus souvent sautée. Un constat, jamais une question. */
export function RoutineSkippedCard({ routine }: { routine: RoutineStats }) {
  const m = routine.mostSkipped;
  return (
    <Card title="Étape la plus souvent sautée">
      {m ? (
        <ValueLine label={m.label} value={`${m.skipped} fois sur ${m.days}`} />
      ) : (
        <Muted>{routine.known >= FACTOR_MIN_DAYS ? 'Aucune étape sautée sur la période.' : `Pas encore assez de matins\u00a0: il en faut ${FACTOR_MIN_DAYS}.`}</Muted>
      )}
    </Card>
  );
}

/** Routine tenue après une nuit de 6 h ou plus, et après une nuit plus courte. */
export function RoutineNightCard({ routine }: { routine: RoutineStats }) {
  const n = routine.byNight;
  return (
    <Card title="Après une nuit courte">
      {n.ready ? (
        <>
          <ValueLine label="Nuits de 6 h ou plus" value={`tenue ${n.a.value} fois sur ${n.a.days}`} />
          <ValueLine label="Moins de 6 h" value={`tenue ${n.b.value} fois sur ${n.b.days}`} />
          <Muted>Un lien, pas forcément une cause.</Muted>
        </>
      ) : (
        <Muted>{missingLine(n.missing, 'matin', ['après une nuit de 6 h ou plus', 'après une nuit de moins de 6 h'])}</Muted>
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
  days: { gap: 8 },
  mix: { flexDirection: 'row', gap: 3, height: 12 },
  mixPart: { minWidth: 4, borderRadius: 4 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: Spacing.two },
  legendText: { fontSize: 14, fontVariant: ['tabular-nums'] },
  cause: { gap: 4 },
  causeLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  causeName: { flex: 1, minWidth: 0, fontSize: 15 },
  causeCount: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  causeBar: { height: 8, borderRadius: 4 },
  ask: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  askText: { flex: 1, minWidth: 0, fontSize: 13 },
  trend: { fontSize: 15, fontWeight: '600' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 7 * DAY_H + 18 },
  col: { flex: 1, minWidth: 0, alignItems: 'center' },
  count: { fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: Spacing.two },
});
