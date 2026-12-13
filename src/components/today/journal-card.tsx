import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Card, Row, TextButton } from '@/components/ui';
import { MoodColors, MoodLabels, Radius, Spacing } from '@/constants/theme';
import { useAutoGrow } from '@/hooks/use-auto-grow';
import { useAutosaveText } from '@/hooks/use-autosave-text';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { planBalanceLabel, type Energy, type Mood } from '@/logic';

type Entry = { mood: Mood | null; energy: Energy | null; text: string };

/** Humeur en cinq cartes colorées (maquette du lot 9) ; toucher la carte choisie la retire. */
function MoodChoice({ value, onChange }: { value: Mood | null; onChange: (v: Mood | null) => void }) {
  const c = useTheme();
  return (
    <View style={styles.mood}>
      {MoodLabels.map((l, i) => {
        const on = value === i;
        return (
          <Pressable
            key={l}
            onPress={() => onChange(on ? null : (i as Mood))}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            accessibilityLabel={`Humeur ${l.toLowerCase()}`}
            style={({ pressed }) => [
              styles.moodCard,
              { borderColor: on ? c.accent : c.line, backgroundColor: on ? c.backgroundSelected : 'transparent' },
              pressed && { opacity: 0.6 },
            ]}>
            <View style={[styles.dot, { backgroundColor: MoodColors[i] }]} />
            <Text numberOfLines={1} style={[styles.moodText, { color: on ? c.accent : c.textSecondary }, on && styles.moodOn]}>
              {l}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const INPUT_MIN = 48;
/** Environ 12 lignes ; au-delà, le champ défile (le clavier garde la ligne tapée visible). */
const INPUT_MAX = 280;

/** Champ de texte multiligne qui grandit avec le texte. */
function NoteInput({ value, onChangeText, onBlur, autoFocus }: { value: string; onChangeText: (t: string) => void; onBlur: () => void; autoFocus?: boolean }) {
  const c = useTheme();
  const ref = useAutoGrow(value, INPUT_MIN, INPUT_MAX);
  return (
    <TextInput
      ref={ref}
      value={value}
      onChangeText={onChangeText}
      onBlur={onBlur}
      autoFocus={autoFocus}
      multiline
      placeholder="Une note sur ta journée…"
      placeholderTextColor={c.textSecondary}
      accessibilityLabel="Ce soir : note"
      style={[styles.input, { color: c.text, backgroundColor: c.background, borderColor: c.line }]}
    />
  );
}

/**
 * « Ce soir » (lot 9) : humeur en cinq choix, bilan des blocs du planning (calculé, jamais enregistré),
 * note repliée derrière « + Une note ». L'humeur est enregistrée par « Enregistrer » ; la note s'enregistre
 * aussi au fil de la frappe pour qu'aucun texte ne se perde. L'énergie d'un soir déjà notée est gardée telle quelle.
 * Une ligne de résumé une fois rempli (toucher pour modifier).
 */
export function EveningCard({
  day,
  entry,
  balance,
  onSave,
}: {
  day: string;
  entry: Entry | undefined;
  /** Blocs du planning faits / prévus ce jour-là */
  balance: { done: number; total: number };
  onSave: (e: Entry) => void;
}) {
  const c = useTheme();
  const savedMood = entry?.mood ?? null;
  const energy = entry?.energy ?? null;
  const filled = savedMood != null || !!entry?.text.trim();
  const [editing, setEditing] = useState(!filled);
  const [mood, setMood] = useState<Mood | null>(savedMood);
  const [noteOpen, setNoteOpen] = useState(!!entry?.text);
  const note = useAutosaveText(day, entry?.text ?? '', (t) => onSave({ mood: savedMood, energy, text: t }));

  useOnChange(day, () => {
    setEditing(!filled);
    setMood(savedMood);
    setNoteOpen(!!entry?.text);
  });

  const balanceText = planBalanceLabel(balance);

  if (filled && !editing) {
    const details = [balance.total ? `${balance.done}/${balance.total} blocs faits` : '', entry?.text.trim() ?? ''].filter(Boolean);
    return (
      <Pressable onPress={() => setEditing(true)} accessibilityRole="button" accessibilityLabel="Modifier : ce soir">
        <Card>
          <View style={styles.summary}>
            <Text style={[styles.label, { color: c.textSecondary }]}>Ce soir</Text>
            {savedMood != null ? (
              <>
                <View style={[styles.dot, { backgroundColor: MoodColors[savedMood], alignSelf: 'center' }]} />
                <Text style={[styles.summaryText, { color: c.text }]}>{MoodLabels[savedMood]}</Text>
              </>
            ) : null}
            {details.length ? (
              <Text numberOfLines={1} style={[styles.summaryText, { color: c.textSecondary, flex: 1 }]}>
                {`${savedMood != null ? '· ' : ''}${details.join(' · ')}`}
              </Text>
            ) : null}
          </View>
        </Card>
      </Pressable>
    );
  }

  return (
    <Card title="Ce soir">
      <Text style={[styles.label, { color: c.textSecondary }]}>Humeur</Text>
      <MoodChoice value={mood} onChange={setMood} />
      <Text style={[styles.label, { color: c.textSecondary }]}>Tâches du planning</Text>
      <View style={[styles.balance, { borderColor: c.line }]}>
        <Text style={[styles.balanceText, { color: c.text }]}>{balanceText}</Text>
        <Text style={[styles.label, { color: c.textSecondary }]}>calculé</Text>
      </View>
      {noteOpen ? (
        <NoteInput value={note.text} onChangeText={note.change} onBlur={note.blur} autoFocus={!entry?.text} />
      ) : (
        <View style={{ alignItems: 'flex-start' }}>
          <TextButton label="+ Une note" accessibilityLabel="Ajouter une note du soir" onPress={() => setNoteOpen(true)} />
        </View>
      )}
      <Button
        label="Enregistrer"
        accessibilityLabel="Enregistrer ce soir"
        disabled={mood == null && !note.text.trim()}
        onPress={() => {
          note.cancel();
          onSave({ mood, energy, text: note.text });
          setEditing(false);
        }}
      />
      {filled ? (
        <Row style={{ justifyContent: 'flex-end' }}>
          <TextButton
            label="Annuler"
            accessibilityLabel="Annuler : ce soir"
            onPress={() => {
              setMood(savedMood);
              setEditing(false);
            }}
          />
        </Row>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  summaryText: { fontSize: 15 },
  label: { fontSize: 13 },
  // 5 cartes sur une ligne, comme l'énergie du matin : « Difficile » tient sur un écran de 320 px.
  mood: { flexDirection: 'row', gap: 4 },
  moodCard: { flex: 1, minWidth: 0, alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 0, borderWidth: 1, borderRadius: 12 },
  moodText: { fontSize: 11, letterSpacing: -0.4 },
  moodOn: { fontWeight: '600' },
  dot: { width: 12, height: 12, borderRadius: 6 },
  balance: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: Spacing.two, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 10 },
  balanceText: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  input: { minHeight: INPUT_MIN, maxHeight: INPUT_MAX, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, textAlignVertical: 'top' },
});
