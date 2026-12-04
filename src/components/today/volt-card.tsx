import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/ui';
import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { opensSession, type VoltNext, type VoltState } from '@/logic';

/** Volt : petite batterie avec des yeux ; sa charge suit la routine du matin, puis la journée. */
export function Battery({ percent }: { percent: number }) {
  const c = useTheme();
  // Les yeux sont à 38 % du haut : dans le jaune dès que la charge les recouvre.
  const eyes = percent >= 62 ? c.onAccent : c.text;
  return (
    <View style={styles.battery} accessible={false}>
      <View style={[styles.nub, { backgroundColor: c.text }]} />
      <View style={[styles.body, { borderColor: c.text }]}>
        <View style={[styles.fill, { height: `${Math.max(0, Math.min(100, percent))}%`, backgroundColor: c.accent }]} />
        <View style={styles.eyes}>
          <View style={[styles.eye, { backgroundColor: eyes }]} />
          <View style={[styles.eye, { backgroundColor: eyes }]} />
        </View>
        <Text style={[styles.spark, { color: percent >= 20 ? c.onAccent : c.accent }]}>ϟ</Text>
      </View>
    </View>
  );
}

const GO_LABEL: Record<VoltNext['kind'], string> = { step: 'Go', slot: 'Fait', add: 'Ajouter' };

export function VoltCard({ volt, onGo }: { volt: VoltState; onGo: (next: VoltNext) => void }) {
  const c = useTheme();
  const next = volt.next;
  // Un bloc Séance avec programme s'ouvre en écran Séance : « Go » plutôt que « Fait ».
  const go = next ? (next.kind === 'slot' && opensSession(next.slot) ? 'Go' : GO_LABEL[next.kind]) : '';
  return (
    <Card>
      <View style={styles.row}>
        <Battery percent={volt.percent} />
        <View style={styles.main}>
          <View style={styles.top}>
            <Text style={[styles.kicker, { color: c.textSecondary }]}>{volt.phase === 'routine' ? 'VOLT · ROUTINE' : 'VOLT · JOURNÉE'}</Text>
            <Text style={[styles.percent, { color: c.accent }]} accessibilityLabel={`Charge ${volt.percent} %`}>{`${volt.percent} %`}</Text>
          </View>
          <Text style={[styles.message, { color: c.text }]}>{volt.message}</Text>
        </View>
      </View>
      {next ? (
        <View style={[styles.next, { borderTopColor: c.line }]}>
          <Text style={[styles.nextLabel, { color: c.text }]} numberOfLines={2}>
            {next.label}
          </Text>
          <Pressable
            onPress={() => onGo(next)}
            accessibilityRole="button"
            accessibilityLabel={`${go} : ${next.label}`}
            style={({ pressed }) => [styles.go, { backgroundColor: c.accent }, pressed && { opacity: 0.7 }]}>
            <Text style={[styles.goText, { color: c.onAccent }]}>{go}</Text>
          </Pressable>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  battery: { width: 64, alignItems: 'center' },
  nub: { width: 22, height: 6, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  body: { width: 64, height: 90, borderWidth: 3, borderRadius: 14, overflow: 'hidden', justifyContent: 'flex-end' },
  fill: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  eyes: { position: 'absolute', top: '30%', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 14 },
  eye: { width: 8, height: 10, borderRadius: 4 },
  spark: { position: 'absolute', bottom: 6, alignSelf: 'center', fontSize: 16, fontWeight: '700' },
  main: { flex: 1, gap: 6 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  kicker: { fontSize: 11, fontWeight: '600', letterSpacing: 1.2 },
  percent: { fontFamily: Display.bold, fontSize: 22, fontVariant: ['tabular-nums'] },
  message: { fontSize: 14, lineHeight: 20 },
  next: { flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  nextLabel: { flex: 1, fontFamily: Display.semibold, fontSize: 17 },
  go: { minHeight: 44, minWidth: 72, paddingHorizontal: 20, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  goText: { fontSize: 15, fontWeight: '700' },
});
