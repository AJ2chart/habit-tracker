import { StyleSheet, Text, View } from 'react-native';

import { Muted } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { missingLine, plural, type Comparison } from '@/logic';

export const fr1 = (n: number) => n.toFixed(1).replace('.', ',');

/** Ligne pointillée d'un graphique, à `bottom` du bas. Dessinée trait par trait : Android ne sait pas pointiller un seul bord. */
export function DashedLine({ bottom, testID }: { bottom: number; testID: string }) {
  const c = useTheme();
  return (
    <View testID={testID} pointerEvents="none" style={[styles.dashed, { bottom }]}>
      {Array.from({ length: 32 }, (_, i) => (
        <View key={i} style={[styles.dash, { backgroundColor: c.text }]} />
      ))}
    </View>
  );
}

/** Un nom à gauche, sa valeur à droite. */
export function ValueLine({ label, value }: { label: string; value: string }) {
  const c = useTheme();
  return (
    <View style={styles.line}>
      <Text style={[styles.label, { color: c.text }]}>{label}</Text>
      <Text style={[styles.value, { color: c.text }]}>{value}</Text>
    </View>
  );
}

/** Deux groupes de jours comparés, ou la phrase qui dit ce qui manque (aucun chiffre moyen dans ce cas). */
export function CompareBlock<T>({ title, data, labels, unit, sides, format }: {
  title: string;
  data: Comparison<T>;
  labels: [string, string];
  /** Ce qui se compte dans la phrase « il manque… » : « soir », suivi de `sides` (« après une nuit de moins de 6 h ») */
  unit: string;
  sides: [string, string];
  format: (value: T) => string;
}) {
  const c = useTheme();
  return (
    <View style={styles.block}>
      <Text style={[styles.kicker, { color: c.textSecondary }]}>{title}</Text>
      {data.ready ? (
        <>
          <ValueLine label={`${labels[0]} (${plural(data.a.days, 'jour')})`} value={format(data.a.value)} />
          <ValueLine label={`${labels[1]} (${plural(data.b.days, 'jour')})`} value={format(data.b.value)} />
        </>
      ) : (
        <Muted>{missingLine(data.missing, unit, sides)}</Muted>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  dashed: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between' },
  dash: { width: 4, height: 1 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: Spacing.two },
  label: { flex: 1, minWidth: 0, fontSize: 14 },
  value: { fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] },
  block: { gap: Spacing.one },
  kicker: { fontSize: 11, fontWeight: '500', letterSpacing: 1.4 },
});
