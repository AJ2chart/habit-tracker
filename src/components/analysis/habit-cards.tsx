import { StyleSheet, Text, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { plural, type CauseLine, type HabitStats } from '@/logic';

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

/** Une cause : son nombre d'échecs, celui de la période d'avant, une barre. */
export function CauseItem({ cause, max }: { cause: CauseLine; max: number }) {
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
    </View>
  );
}

const styles = StyleSheet.create({
  facts: { fontSize: 13, fontVariant: ['tabular-nums'] },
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
});
