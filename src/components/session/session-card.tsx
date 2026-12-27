import { StyleSheet, Text, View } from 'react-native';

import { Button, Card, Muted } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { doneExercises, doneLength, doneTitle, fromKey, opensSession, slotNote, type Data, type Slot } from '@/logic';

/** « LUN. 8 » */
const dayTag = (k: string) => fromKey(k).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }).toUpperCase();

/** Carte d'une séance faite, ouverte depuis l'Historique : durée, séries, notes ; « Modifier » (S2b) si `onEdit` est donné. */
export function SessionCard({ data, slot, today, onEdit }: { data: Data; slot: Slot; today: string; onEdit?: () => void }) {
  const c = useTheme();
  const note = slotNote(data, slot);
  /** Note laissée en fin de séance */
  const nextNote = data.workouts.find((w) => w.slotId === slot.id)?.note ?? '';
  const kicker = [slot.date === today ? "AUJOURD'HUI" : dayTag(slot.date), slot.untimed || !slot.start ? '' : slot.start, 'FAITE'].filter(Boolean).join(' · ');
  const length = doneLength(data, slot);
  const lines = doneExercises(data, slot);

  return (
    <Card>
      <Text style={[styles.kicker, { color: c.textSecondary }]}>{kicker}</Text>
      <Text style={[styles.title, { color: c.text }]} numberOfLines={2}>
        {doneTitle(data, slot)}
      </Text>
      {length ? <Text style={[styles.length, { color: c.text }]}>{length}</Text> : null}
      {lines.length ? (
        <View style={styles.lines}>
          {lines.map((l, i) => (
            <View key={i} style={[styles.line, { borderTopColor: c.line }]}>
              <Text style={[styles.lineName, { color: c.text }]} numberOfLines={2}>
                {l.name}
              </Text>
              <Text style={[styles.lineValue, { color: c.textSecondary }]} numberOfLines={2}>
                {l.summary}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {nextNote ? (
        <Text style={[styles.nextNote, { color: c.text }]}>
          <Text style={{ color: c.textSecondary }}>Pour la prochaine fois : </Text>
          {nextNote}
        </Text>
      ) : null}
      {note ? <Muted style={styles.note}>{note}</Muted> : null}
      {opensSession(slot) && onEdit ? (
        <Button label="Modifier" accessibilityLabel={`Modifier la séance faite ${slot.title}`} variant="ghost" onPress={onEdit} style={styles.action} />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  nextNote: { fontSize: 14, lineHeight: 20, marginTop: Spacing.two },
  kicker: { fontSize: 12, fontWeight: '500', letterSpacing: 1 },
  title: { fontSize: 24, fontWeight: '500', marginTop: 4 },
  length: { fontSize: 16, fontWeight: '600', marginTop: 2 },
  lines: { marginTop: Spacing.two },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.three, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  lineName: { fontSize: 15, flexShrink: 1 },
  lineValue: { fontSize: 15, flexShrink: 1, textAlign: 'right' },
  note: { marginTop: Spacing.two, fontStyle: 'italic' },
  action: { marginTop: Spacing.three },
});
