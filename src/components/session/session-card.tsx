import { StyleSheet, Text, View } from 'react-native';

import { Button, Card, Muted } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  blockMinutes,
  doneExercises,
  doneLength,
  estimateLabel,
  exerciseSummary,
  formatDuration,
  fromKey,
  opensSession,
  previousNote,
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
 * (Voir la séance), manquée (Faire maintenant, Déplacer ; Voir la séance si elle est commencée). Les boutons absents si leur action n'est pas donnée.
 */
export function SessionCard({
  data,
  slot,
  today,
  onStart,
  onView,
  onDoNow,
  onMove,
  onEdit,
}: {
  data: Data;
  slot: Slot;
  today: string;
  onStart?: () => void;
  onView?: () => void;
  onDoNow?: () => void;
  onMove?: () => void;
  /** Séance faite : « Modifier » (S2b) */
  onEdit?: () => void;
}) {
  const c = useTheme();
  const isDone = sessionDone(data, slot);
  const isToday = slot.date === today;
  const missed = !isDone && slot.date < today;
  const program = sessionProgram(data, slot);
  const note = slotNote(data, slot);
  /** Faite : la note laissée en fin de séance ; sinon celle de la dernière séance du même modèle (S2). */
  const nextNote = isDone ? (data.workouts.find((w) => w.slotId === slot.id)?.note ?? '') : previousNote(data, slot);

  const kicker = [isToday ? "AUJOURD'HUI" : dayTag(slot.date), slot.untimed || !slot.start ? '' : slot.start, isDone ? 'FAITE' : ''].filter(Boolean).join(' · ');
  const length = isDone
    ? doneLength(data, slot)
    : program?.exercises.length
      ? estimateLabel(data, slot)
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
      {nextNote ? (
        <Text style={[styles.nextNote, { color: c.text }]}>
          <Text style={{ color: c.textSecondary }}>{isDone ? 'Pour la prochaine fois : ' : 'Note de la dernière fois : '}</Text>
          {nextNote}
        </Text>
      ) : null}
      {note ? <Muted style={styles.note}>{note}</Muted> : null}

      {isToday && !isDone && opensSession(slot) && onStart ? (
        <Button label={started ? 'Reprendre' : 'Commencer'} accessibilityLabel={`${started ? 'Reprendre' : 'Commencer'} ${slot.title}`} onPress={onStart} style={styles.action} />
      ) : missed && onDoNow && onMove ? (
        <View style={styles.actionsRow}>
          {/* Lot 41 : commencée puis laissée un jour passé, elle se rouvre sans changer de jour (pour l'annuler ou la finir). */}
          {started && onView ? <Button label="Voir la séance" variant="ghost" onPress={onView} /> : null}
          <Button label="Faire maintenant" variant="ghost" onPress={onDoNow} />
          <Button label="Déplacer" variant="ghost" onPress={onMove} />
        </View>
      ) : !isDone && opensSession(slot) && onView ? (
        <Button label="Voir la séance" variant="ghost" onPress={onView} style={styles.action} />
      ) : isDone && opensSession(slot) && onEdit ? (
        <Button label="Modifier" accessibilityLabel={`Modifier la séance faite ${slot.title}`} variant="ghost" onPress={onEdit} style={styles.action} />
      ) : !opensSession(slot) && onMove ? (
        <Button label="Modifier le bloc" variant="ghost" onPress={onMove} style={styles.action} />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  nextNote: { fontSize: 14, lineHeight: 20, marginTop: Spacing.two },
  kickerRow: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  kicker: { fontSize: 12, fontWeight: '500', letterSpacing: 1 },
  title: { fontSize: 24, fontWeight: '500', marginTop: 4 },
  length: { fontSize: 16, fontWeight: '600', marginTop: 2 },
  lines: { marginTop: Spacing.two },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.three, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  lineName: { fontSize: 15, flexShrink: 1 },
  lineValue: { fontSize: 15, flexShrink: 1, textAlign: 'right' },
  note: { marginTop: Spacing.two, fontStyle: 'italic' },
  action: { marginTop: Spacing.three },
  actionsRow: { gap: Spacing.two, marginTop: Spacing.three },
});
