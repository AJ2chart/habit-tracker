import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card } from '@/components/ui';
import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { EVENING_TIME, opensSession, slotTimeLabel, type VoltNext, type VoltState } from '@/logic';

/**
 * Volt : petite batterie avec des yeux ; sa charge suit la routine du matin, puis la journée.
 * `height` : hauteur du corps (sans la borne) ; tout le reste suit la même échelle.
 */
export function Battery({ percent, height = 90 }: { percent: number; height?: number }) {
  const c = useTheme();
  const k = height / 90;
  const width = 64 * k;
  // Les yeux sont à 38 % du haut : dans le jaune dès que la charge les recouvre.
  const eyes = percent >= 62 ? c.onAccent : c.text;
  const border = Math.max(2, 3 * k);
  return (
    <View style={{ width, alignItems: 'center' }} accessible={false}>
      <View style={{ width: 22 * k, height: Math.max(3, 6 * k), borderTopLeftRadius: 3 * k, borderTopRightRadius: 3 * k, backgroundColor: c.text }} />
      <View style={[styles.body, { width, height, borderWidth: border, borderRadius: 14 * k, borderColor: c.text }]}>
        <View style={[styles.fill, { height: `${Math.max(0, Math.min(100, percent))}%`, backgroundColor: c.accent }]} />
        <View style={[styles.eyes, { gap: 14 * k }]}>
          <View style={{ width: Math.max(3, 8 * k), height: Math.max(4, 10 * k), borderRadius: 4 * k, backgroundColor: eyes }} />
          <View style={{ width: Math.max(3, 8 * k), height: Math.max(4, 10 * k), borderRadius: 4 * k, backgroundColor: eyes }} />
        </View>
        <Text style={[styles.spark, { bottom: 6 * k, fontSize: Math.max(9, 16 * k), lineHeight: Math.max(11, 18 * k), color: percent >= 20 ? c.onAccent : c.accent }]}>ϟ</Text>
      </View>
    </View>
  );
}

const GO_LABEL: Record<VoltNext['kind'], string> = { step: 'Go', slot: 'Fait', journal: 'Écrire maintenant', add: 'Ajouter' };

/** Ligne au-dessus du nom : « EN COURS · 09:00–10:00 », « ENSUITE · … », « CE SOIR · 21:00 »… */
function kickerOf(next: VoltNext | null, now: string): string {
  if (!next) return 'VOLT';
  if (next.kind === 'journal') return `CE SOIR · ${EVENING_TIME}`;
  if (next.kind !== 'slot') return 'VOLT';
  const s = next.slot;
  if (s.untimed) return 'DANS LA JOURNÉE';
  return `${s.start <= now && now < s.end ? 'EN COURS' : 'ENSUITE'} · ${slotTimeLabel(s)}`;
}

/**
 * Carte Volt compacte : la mascotte, le bloc en cours (ou le prochain) avec ses horaires, la charge
 * de la journée (blocs et habitudes) et un seul bouton. À partir de 21:00, le journal du soir.
 */
export function VoltCard({ volt, now, onGo }: { volt: VoltState; now: string; onGo: (next: VoltNext) => void }) {
  const c = useTheme();
  const next = volt.next;
  // Un bloc Séance avec programme s'ouvre en écran Séance : « Go » plutôt que « Fait ».
  const go = next ? (next.kind === 'slot' && opensSession(next.slot) ? 'Go' : GO_LABEL[next.kind]) : '';
  // Un bloc ou le journal : son nom ; sinon le message de Volt (« Rien de prévu », « Journée chargée à bloc »).
  const named = next?.kind === 'slot' || next?.kind === 'journal';
  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <Battery percent={volt.percent} height={40} />
        <View style={styles.main}>
          <View style={styles.top}>
            <Text style={[styles.kicker, { color: c.textSecondary }]} numberOfLines={1}>
              {kickerOf(next, now)}
            </Text>
            <Text style={[styles.percent, { color: c.accent }]} accessibilityLabel={`Charge ${volt.percent} %`}>{`${volt.percent} %`}</Text>
          </View>
          <Text style={[named ? styles.name : styles.message, { color: c.text }]} numberOfLines={2}>
            {named ? next!.label : volt.message}
          </Text>
        </View>
        {next ? (
          <Pressable
            onPress={() => onGo(next)}
            accessibilityRole="button"
            accessibilityLabel={`${go} : ${next.label}`}
            style={({ pressed }) => [styles.go, next.kind === 'journal' && styles.goWide, { backgroundColor: c.accent }, pressed && { opacity: 0.7 }]}>
            <Text style={[styles.goText, { color: c.onAccent }]} numberOfLines={2}>
              {go}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: 10, paddingHorizontal: 12 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  body: { overflow: 'hidden', justifyContent: 'flex-end' },
  fill: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  eyes: { position: 'absolute', top: '30%', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center' },
  spark: { position: 'absolute', alignSelf: 'center', fontWeight: '700' },
  main: { flex: 1, gap: 2 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  kicker: { flexShrink: 1, fontSize: 11, fontWeight: '500', letterSpacing: 1 },
  percent: { fontFamily: Display.semibold, fontSize: 17, fontVariant: ['tabular-nums'] },
  name: { fontFamily: Display.semibold, fontSize: 16, lineHeight: 20 },
  message: { fontSize: 14, lineHeight: 19 },
  go: { minHeight: 44, minWidth: 64, paddingHorizontal: 16, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  goWide: { maxWidth: 120, paddingHorizontal: 12 },
  goText: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
});
