import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Panel } from '@/components/action-panel';
import { joinNote, plural, type ExerciseItem, type ExerciseTile } from '@/logic';

/** Un exercice et ses derniers réglages (lot 57e1) ; `note` sous le nom : « Type à choisir », « Sans doute le même ». */
export function ExerciseRow({ name, summary, note, onPress, label }: { name: string; summary?: string; note?: string; onPress: () => void; label?: string }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label ?? [name, summary, note].filter(Boolean).join(', ')} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <View style={styles.texts}>
        <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
          {name}
        </Text>
        {note ? <Text style={[styles.note, { color: c.textSecondary }]}>{note}</Text> : null}
      </View>
      {summary ? (
        <Text style={[styles.summary, { color: c.textSecondary }]} numberOfLines={2}>
          {summary}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Mot sous un exercice que son nom ne permet pas de ranger. */
export const tileNote = (t: ExerciseTile) => (t.type ? undefined : 'Type à choisir');

/** « Tu gardes quel nom ? » : réunir deux exercices, annulable ensuite. `onKeep` reçoit celui qui reste, puis l'autre. */
export function joinPanel(a: ExerciseItem, b: ExerciseItem, onKeep: (keep: ExerciseItem, drop: ExerciseItem) => void): Panel {
  const action = (keep: ExerciseItem, drop: ExerciseItem) => ({
    label: keep.type.name,
    spoken: `Garder ${keep.type.name}`,
    hint: keep.sets ? plural(keep.sets, 'série') : 'aucune série',
    onPress: () => onKeep(keep, drop),
  });
  return { title: 'Tu gardes quel nom\u00a0?', note: joinNote(a.sets + b.sets), actions: [action(a, b), action(b, a)] };
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 6 },
  texts: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 22 },
  note: { fontSize: 14, lineHeight: 19 },
  summary: { flexShrink: 0, maxWidth: '50%', textAlign: 'right', fontFamily: Display.medium, fontSize: 15, lineHeight: 20 },
});
