import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, TextButton } from '@/components/ui';
import { MoodColors, MoodLabels, Radius } from '@/constants/theme';
import { useAutoGrow } from '@/hooks/use-auto-grow';
import { useAutosaveText } from '@/hooks/use-autosave-text';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { useTyping } from '@/hooks/use-typing';
import { type Energy, type Mood } from '@/logic';

type Entry = { mood: Mood | null; energy: Energy | null; text: string };

/** Humeur en cinq ronds colorés (maquette du lot 16) ; toucher le rond choisi le retire. */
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
            style={({ pressed }) => [styles.moodItem, pressed && { opacity: 0.6 }]}>
            <View style={[styles.moodDot, { backgroundColor: MoodColors[i], opacity: on || value == null ? 1 : 0.45 }, on && { outlineWidth: 1.5, outlineStyle: 'solid', outlineColor: c.text, outlineOffset: 2 }]} />
            <Text numberOfLines={1} style={[styles.moodText, { color: on ? c.text : c.textSecondary }]}>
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
  onTyping,
}: {
  day: string;
  entry: Entry | undefined;
  /** Blocs du planning faits / prévus ce jour-là */
  balance: { done: number; total: number };
  onSave: (e: Entry) => void;
  /** Saisie affichée ou non : elle porte alors le seul bouton jaune (« Enregistrer ») */
  onTyping?: (on: boolean) => void;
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

  useTyping(!filled || editing, onTyping);

  if (filled && !editing) {
    const details = [balance.total ? `Planning ${balance.done}/${balance.total}` : '', entry?.text.trim() ?? ''].filter(Boolean);
    return (
      <Pressable onPress={() => setEditing(true)} accessibilityRole="button" accessibilityLabel="Modifier : ce soir" style={styles.summaryBox}>
        <View style={styles.summary}>
          {savedMood != null ? (
            <>
              <View style={[styles.dot, { backgroundColor: MoodColors[savedMood], alignSelf: 'center' }]} />
              <Text style={[styles.summaryText, { color: c.text }]}>{MoodLabels[savedMood]}</Text>
            </>
          ) : null}
          {details.length ? (
            <Text numberOfLines={2} style={[styles.summaryText, { color: c.textSecondary, flex: 1 }]}>
              {`${savedMood != null ? '· ' : ''}${details.join(' · ')}`}
            </Text>
          ) : null}
          <Text style={[styles.label, { color: c.textSecondary }]}>Modifier</Text>
        </View>
      </Pressable>
    );
  }

  // Lot 16b : sous le rond Journal, sans cadre : question, 5 humeurs, « Planning 3/5 · + un mot », Enregistrer.
  // « Enregistrer » reste gris tant qu'aucune humeur n'est choisie (la note s'enregistre seule au fil de la frappe).
  return (
    <View style={styles.form}>
      <Text style={[styles.question, { color: c.text }]}>Comment s’est passée ta journée ?</Text>
      <MoodChoice value={mood} onChange={setMood} />
      {noteOpen ? <NoteInput value={note.text} onChangeText={note.change} onBlur={note.blur} autoFocus={!entry?.text} /> : null}
      <View style={styles.bottom}>
        <Text style={[styles.label, styles.flex, { color: c.textSecondary }]}>
          {balance.total ? `Planning ${balance.done}/${balance.total}` : 'Planning vide'}
          {noteOpen ? null : (
            <Text onPress={() => setNoteOpen(true)} accessibilityRole="button" accessibilityLabel="Ajouter une note du soir" style={{ color: c.text }}>
              {'  · + un mot'}
            </Text>
          )}
        </Text>
        {filled ? (
          <TextButton
            label="Annuler"
            accessibilityLabel="Annuler : ce soir"
            onPress={() => {
              setMood(savedMood);
              setEditing(false);
            }}
          />
        ) : null}
        <Button
          label="Enregistrer"
          accessibilityLabel="Enregistrer ce soir"
          style={styles.save}
          disabled={mood == null}
          onPress={() => {
            note.cancel();
            onSave({ mood, energy, text: note.text });
            setEditing(false);
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  form: { gap: 14 },
  question: { fontSize: 15 },
  save: { minHeight: 36, paddingVertical: 0, paddingHorizontal: 14, borderRadius: 10 },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  summaryBox: { minHeight: 44, justifyContent: 'center' },
  summary: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  summaryText: { fontSize: 15 },
  label: { fontSize: 13 },
  mood: { flexDirection: 'row' },
  moodItem: { flex: 1, minWidth: 0, alignItems: 'center', gap: 6, minHeight: 56 },
  moodDot: { width: 32, height: 32, borderRadius: 16 },
  moodText: { fontSize: 11.5 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  input: { minHeight: INPUT_MIN, maxHeight: INPUT_MAX, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, textAlignVertical: 'top' },
});
