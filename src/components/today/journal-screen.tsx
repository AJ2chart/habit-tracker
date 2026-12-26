import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button } from '@/components/ui';
import { Display, MoodColors, MoodLabels, Radius } from '@/constants/theme';
import { useAutoGrow } from '@/hooks/use-auto-grow';
import { useAutosaveText } from '@/hooks/use-autosave-text';
import { useTheme } from '@/hooks/use-theme';
import { eveningPrompt, nextHabitState, type Energy, type EveningHabit, type HabitState, type Mood } from '@/logic';

import { Box } from './habit-box';
import { SkyScreen } from './sky-screen';

type Entry = { mood: Mood | null; energy: Energy | null; text: string };

/** Humeur en cinq ronds colorés ; toucher le rond choisi le retire. */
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
            <View style={[styles.moodDot, { backgroundColor: MoodColors[i] }, on && { outlineWidth: 2, outlineStyle: 'solid', outlineColor: c.text, outlineOffset: 3 }]} />
            <Text numberOfLines={1} style={[styles.moodText, { color: on ? c.text : c.textSecondary }]}>
              {l}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const STATE_LABEL = { fait: 'fait', echec: 'échec' } as const;

/** Une habitude : un appui passe à l'état suivant (fait, échec, pas noté). La croix n'a pas de texte. */
function HabitRow({ item, state, onPress }: { item: EveningHabit; state: HabitState; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: state === 'echec' ? 'mixed' : state === 'fait' }}
      aria-checked={state === 'echec' ? 'mixed' : state === 'fait'}
      accessibilityLabel={`${item.habit.name}, ${state ? STATE_LABEL[state] : 'pas noté'}`}
      accessibilityHint="Appui : fait, échec, puis pas noté"
      style={({ pressed }) => [styles.habit, pressed && { opacity: 0.6 }]}>
      <Box state={state} />
      <Text style={[styles.habitName, { color: state === 'echec' ? c.textSecondary : c.text }]}>{item.habit.name}</Text>
      {/* L'heure vient de l'appli : elle disparaît dès que l'habitude est touchée à la main. */}
      {state === 'fait' && item.time ? <Text style={[styles.habitTime, { color: c.textSecondary }]}>{`faite à ${item.time}`}</Text> : null}
    </Pressable>
  );
}

/** Trois lignes de question ; au-delà d'environ 7 lignes écrites, le champ défile et reste entier au-dessus du clavier. */
const INPUT_MIN = 92;
const INPUT_MAX = 170;

/**
 * Journal du soir en plein écran (lot 45a1) : humeur, habitudes du jour à trois états, note toujours visible,
 * « Enregistrer » en bas. Seule l'humeur est obligatoire. La note s'enregistre au fil de la frappe et une habitude dès
 * qu'on la touche ; l'humeur, par « Enregistrer ». L'énergie d'un soir déjà notée est gardée telle quelle.
 * Monté à l'ouverture, pour un seul jour.
 */
export function JournalScreen({
  day,
  sub,
  entry,
  habits,
  onHabit,
  onSave,
  onClose,
}: {
  day: string;
  sub: string;
  entry: Entry | undefined;
  habits: EveningHabit[];
  onHabit: (id: string, state: HabitState) => void;
  onSave: (e: Entry) => void;
  onClose: () => void;
}) {
  const c = useTheme();
  const savedMood = entry?.mood ?? null;
  const energy = entry?.energy ?? null;
  const [mood, setMood] = useState<Mood | null>(savedMood);
  /** Habitudes touchées ici : affichées tout de suite, sans attendre la relecture (deux appuis rapides = échec). */
  const [marks, setMarks] = useState<Record<string, HabitState>>({});
  const stateOf = (h: EveningHabit) => (h.habit.id in marks ? marks[h.habit.id] : h.state);
  const note = useAutosaveText(day, entry?.text ?? '', (t) => onSave({ mood: savedMood, energy, text: t }));
  const input = useAutoGrow(note.text, INPUT_MIN, INPUT_MAX);
  const mark = (h: EveningHabit) => {
    const next = nextHabitState(stateOf(h));
    setMarks({ ...marks, [h.habit.id]: next });
    onHabit(h.habit.id, next);
  };
  const failed = habits.filter((h) => stateOf(h) === 'echec').map((h) => h.habit.name);

  return (
    <SkyScreen
      visible
      night
      title="Journal"
      sub={sub}
      quitLabel="Quitter le journal"
      onClose={onClose}
      footer={
        <Button
          label="Enregistrer"
          accessibilityLabel="Enregistrer ce soir"
          // Gris plus clair que d'habitude : le bas du ciel de nuit a la couleur d'un bouton désactivé.
          style={mood == null ? { ...styles.save, backgroundColor: c.faint } : styles.save}
          disabled={mood == null}
          onPress={() => {
            note.cancel();
            onSave({ mood, energy, text: note.text });
            onClose();
          }}
        />
      }>
      <MoodChoice value={mood} onChange={setMood} />
      {habits.length ? (
        <View style={styles.habits}>
          <Text style={[styles.kicker, { color: c.textSecondary }]}>Habitudes du jour</Text>
          {habits.map((h) => (
            <HabitRow key={h.habit.id} item={h} state={stateOf(h)} onPress={() => mark(h)} />
          ))}
        </View>
      ) : null}
      <TextInput
        ref={input}
        value={note.text}
        onChangeText={note.change}
        onBlur={note.blur}
        multiline
        placeholder={eveningPrompt(mood, failed)}
        placeholderTextColor={c.textSecondary}
        accessibilityLabel="Ce soir : note"
        style={[styles.input, { color: c.text, backgroundColor: c.background, borderColor: c.textSecondary }]}
      />
    </SkyScreen>
  );
}

const styles = StyleSheet.create({
  save: { minHeight: 52, borderRadius: Radius.big },
  mood: { flexDirection: 'row' },
  moodItem: { flex: 1, minWidth: 0, alignItems: 'center', gap: 8, minHeight: 64, paddingTop: 5 },
  moodDot: { width: 34, height: 34, borderRadius: 17 },
  moodText: { fontSize: 13 },
  habits: { paddingTop: 16 },
  kicker: { fontSize: 15, lineHeight: 20, paddingBottom: 4 },
  habit: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 4 },
  habitName: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 21 },
  habitTime: { fontFamily: Display.regular, fontSize: 14 },
  input: { minHeight: INPUT_MIN, maxHeight: INPUT_MAX, marginTop: 16, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, lineHeight: 22, textAlignVertical: 'top' },
});
