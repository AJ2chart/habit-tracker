import { StyleSheet, Text, View } from 'react-native';

import { Button, Card, Muted } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  blockMinutes,
  doneExercises,
  doneLength,
  exerciseSummary,
  formatDuration,
  fromKey,
  opensSession,
  sessionDone,
  sessionMeta,
  sessionProgram,
  setsDoneForSlot,
  slotNote,
  type Data,
  type Slot,
} from '@/logic';

/** « LUN. 8 » */
export const dayTag = (k: string) => fromKey(k).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }).toUpperCase();

/**
 * Carte d'une séance (onglet Séances, Historique) : faite (détail des séries), du jour (Commencer), à venir
 * (Voir la séance), manquée (Faire maintenant, Déplacer). Les boutons absents si leur action n'est pas donnée.
 */
export function SessionCard({
  data,
  slot,
  today,
  onStart,
  onView,
  onDoNow,
  onMove,
}: {
  data: Data;
  slot: Slot;
  today: string;
  onStart?: () => void;
  onView?: () => void;
  onDoNow?: () => void;
  onMove?: () => void;
}) {
  const c = useTheme();
  const isDone = sessionDone(data, slot);
  const isToday = slot.date === today;
  const missed = !isDone && slot.date < today;
  const program = sessionProgram(data, slot);
  const note = slotNote(data, slot);

  const kicker = [isToday ? "AUJOURD'HUI" : dayTag(slot.date), slot.untimed || !slot.start ? '' : slot.start, isDone ? 'FAITE' : ''].filter(Boolean).join(' · ');
  const length = isDone
    ? doneLength(data, slot)
    : slot.untimed || !slot.start || !slot.end
      ? ''
      : formatDuration(blockMinutes(slot.start, slot.end));
  /** Faite : ce qui a été fait ; à venir ou manquée (autre jour) : ce qui est prévu. Aujourd'hui pas faite : le résumé suffit. */
  const lines = isDone
    ? doneExercises(data, slot)
    : !isToday && program
      ? program.exercises.map((e) => ({ name: e.name, summary: exerciseSummary(e) }))
      : [];
  const started = !!program && setsDoneForSlot(program, data.measures[slot.date] ?? [], slot.id) > 0;

  return (
    <Card>
      <View style={styles.kickerRow}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>{kicker}</Text>
        {missed ? <Text style={[styles.kicker, { color: c.warn }]}>MANQUÉE</Text> : null}
      </View>
      <Text style={[styles.title, { color: c.text }]} numberOfLines={2}>
        {slot.title}
      </Text>
      {length ? <Text style={[styles.length, { color: c.text }]}>{length}</Text> : null}
      {!isDone && program ? <Muted>{sessionMeta(data, slot)}</Muted> : null}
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
      {note ? <Muted style={styles.note}>{note}</Muted> : null}

      {isToday && !isDone && opensSession(slot) && onStart ? (
        <Button label={started ? 'Reprendre' : 'Commencer'} onPress={onStart} style={styles.action} />
      ) : missed && onDoNow && onMove ? (
        <View style={styles.actionsRow}>
          <Button label="Faire maintenant" variant="ghost" onPress={onDoNow} />
          <Button label="Déplacer" variant="ghost" onPress={onMove} />
        </View>
      ) : !isDone && opensSession(slot) && onView ? (
        <Button label="Voir la séance" variant="ghost" onPress={onView} style={styles.action} />
      ) : !opensSession(slot) && onMove ? (
        <Button label="Modifier le bloc" variant="ghost" onPress={onMove} style={styles.action} />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  kickerRow: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  kicker: { fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  title: { fontSize: 24, fontWeight: '700', marginTop: 4 },
  length: { fontSize: 16, fontWeight: '600', marginTop: 2 },
  lines: { marginTop: Spacing.two },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.three, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  lineName: { fontSize: 15, flexShrink: 1 },
  lineValue: { fontSize: 15, flexShrink: 1, textAlign: 'right' },
  note: { marginTop: Spacing.two, fontStyle: 'italic' },
  action: { marginTop: Spacing.three },
  actionsRow: { gap: Spacing.two, marginTop: Spacing.three },
});
