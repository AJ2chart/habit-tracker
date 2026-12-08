import { StyleSheet, Text, View } from 'react-native';

import { Card, Muted } from '@/components/ui';
import { MoodLabels, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { computeDayShift, dayShiftReadiness, priorityStats, type Data } from '@/logic';

/** Matin → soir : comment la forme (énergie) évolue dans la journée, et ce qui accompagne les baisses. */
export function DayShiftCard({ data, today }: { data: Data; today: string }) {
  const c = useTheme();
  const shift = computeDayShift(data, today);
  if (!shift) {
    const n = dayShiftReadiness(data, today);
    // Rien à montrer tant que le matin et le soir ne sont pas notés.
    if (!Object.keys(data.morning).length) return null;
    return (
      <Card title="Matin → soir">
        <Muted>{`Note ton énergie le matin et le soir pour voir comment tes journées la font évoluer. Il faut 5 jours notés les deux fois ; pour l'instant : ${n}.`}</Muted>
      </Card>
    );
  }
  const total = shift.days;
  const seg = (n: number, color: string) => (n ? <View style={{ flex: n, backgroundColor: color }} /> : null);
  const avg = shift.average;
  const trend =
    Math.abs(avg) < 0.25
      ? 'En moyenne, ta forme reste stable entre le matin et le soir.'
      : avg < 0
        ? "En moyenne, ta forme baisse au fil de la journée."
        : "En moyenne, ta forme monte au fil de la journée.";
  return (
    <Card title="Matin → soir">
      <Muted>{`${total} jours notés matin et soir · ${trend}`}</Muted>
      <View style={[styles.split, { backgroundColor: c.backgroundSelected }]}>
        {seg(shift.drops, c.warn)}
        {seg(shift.stable, c.textSecondary)}
        {seg(shift.rises, '#2C7A68')}
      </View>
      <Text style={[styles.compareNums, { color: c.textSecondary }]}>
        <Text style={{ color: c.warn }}>{`${shift.drops} en baisse`}</Text>
        {`  ·  ${shift.stable} stables  ·  `}
        <Text style={{ color: '#2C7A68' }}>{`${shift.rises} en hausse`}</Text>
      </Text>
      {shift.causes.length ? (
        <>
          <Muted>Ce qui accompagne les journées en baisse (causes probables, pas certaines)</Muted>
          {shift.causes.map((cause, i) => (
            <View key={i} style={styles.tip}>
              <Text style={[styles.tipNum, { color: c.warn }]}>•</Text>
              <Text style={[styles.tipText, { color: c.text }]}>{cause.text}</Text>
            </View>
          ))}
        </>
      ) : shift.drops >= 2 ? (
        <Muted>Pas de point commun net entre les journées en baisse pour l’instant. Des #étiquettes dans la note du soir aideront à les repérer.</Muted>
      ) : null}
    </Card>
  );
}

/** Priorités du matin tenues ou non (bilan noté le soir), et l'humeur du soir selon le cas. */
export function PriorityCard({ data, today }: { data: Data; today: string }) {
  const c = useTheme();
  const s = priorityStats(data, today);
  if (!s.answered) {
    // Rien tant qu'aucune priorité n'est choisie ; ensuite, une explication.
    if (!s.set) return null;
    return (
      <Card title="Priorité du jour">
        <Muted>Le soir, dis si ta priorité du matin a été tenue pour suivre ton taux de réussite ici.</Muted>
      </Card>
    );
  }
  const seg = (n: number, color: string) => (n ? <View style={{ flex: n, backgroundColor: color }} /> : null);
  const moodName = (m: number) => MoodLabels[Math.round(m)].toLowerCase();
  return (
    <Card title="Priorité du jour">
      <Muted>{`30 derniers jours · ${s.rate} % de priorités tenues · ${s.answered} bilan${s.answered > 1 ? 's' : ''} sur ${s.set} priorité${s.set > 1 ? 's' : ''} choisie${s.set > 1 ? 's' : ''}`}</Muted>
      <View style={[styles.split, { backgroundColor: c.backgroundSelected }]}>
        {seg(s.kept, '#2C7A68')}
        {seg(s.partial, c.textSecondary)}
        {seg(s.missed, c.warn)}
      </View>
      <Text style={[styles.compareNums, { color: c.textSecondary }]}>
        <Text style={{ color: '#2C7A68' }}>{`${s.kept} tenue${s.kept > 1 ? 's' : ''}`}</Text>
        {`  ·  ${s.partial} en partie  ·  `}
        <Text style={{ color: c.warn }}>{`${s.missed} non tenue${s.missed > 1 ? 's' : ''}`}</Text>
      </Text>
      {s.mood ? (
        <Muted>
          {Math.abs(s.mood.kept - s.mood.missed) < 0.25
            ? `L’humeur du soir est la même, que la priorité soit tenue ou non (${moodName(s.mood.kept)} en moyenne).`
            : `Humeur du soir en moyenne : ${moodName(s.mood.kept)} quand la priorité est tenue, ${moodName(s.mood.missed)} quand elle ne l’est pas.`}
        </Muted>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  tip: { flexDirection: 'row', gap: Spacing.two },
  tipNum: { fontSize: 15, fontWeight: '700', width: 16 },
  tipText: { flex: 1, fontSize: 15, lineHeight: 21 },
  split: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden' },
  compareNums: { fontSize: 13, fontVariant: ['tabular-nums'] },
});
