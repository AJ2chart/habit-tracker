import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Field, Muted, Sheet } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { WORKOUT_NOTE_MAX } from '@/db/actions';
import { useTheme } from '@/hooks/use-theme';
import { checkWorkoutEdit, draftChanged, newSetDraft, sessionProgram, workoutEditDraft, type Data, type SetDraft, type Slot, type WorkoutEdit } from '@/logic';

const UNIT = { reps: 'rép.', duree: 'durée', intervalles: 'durée', distance: 'km' } as const;

/**
 * « Modifier » une séance faite (S2b) : chaque série notée se corrige (valeur, charge, temps pour la distance),
 * s'ajoute ou se retire ; durée de la séance, ressenti et note. Ajouter ou retirer un exercice reste dans
 * « Modifier les exercices ». Dans une `Sheet` : le champ touché reste au-dessus du clavier.
 */
export function EditSessionSheet({
  slot,
  data,
  onClose,
  onSave,
}: {
  slot: Slot;
  data: Data;
  onClose: () => void;
  onSave: (edit: WorkoutEdit, typeIds: string[]) => Promise<void>;
}) {
  const c = useTheme();
  const [draft, setDraft] = useState(() => workoutEditDraft(data, slot));
  /** Séance telle qu'ouverte : retour ou voile sur une saisie modifiée demandent confirmation (lot 25). */
  const [start] = useState(draft);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const program = sessionProgram(data, slot);

  const setSet = (g: number, i: number, patch: Partial<SetDraft>) =>
    setDraft({ ...draft, groups: draft.groups.map((x, gi) => (gi === g ? { ...x, sets: x.sets.map((s, si) => (si === i ? { ...s, ...patch } : s)) } : x)) });
  const removeSet = (g: number, i: number) => setDraft({ ...draft, groups: draft.groups.map((x, gi) => (gi === g ? { ...x, sets: x.sets.filter((_, si) => si !== i) } : x)) });
  const addSet = (g: number) =>
    setDraft({
      ...draft,
      groups: draft.groups.map((x, gi) => {
        if (gi !== g) return x;
        const e = program?.exercises.find((ex) => ex.id === x.exerciseId);
        return { ...x, sets: [...x.sets, newSetDraft(e ?? { kind: x.kind, target: 1 }, x.sets[x.sets.length - 1])] };
      }),
    });

  const save = async () => {
    const r = checkWorkoutEdit(draft);
    if (!r.ok) return setError(r.error);
    setBusy(true);
    try {
      await onSave(r.value, draft.groups.map((g) => g.typeId));
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const input = (label: string, value: string, onChange: (t: string) => void, width: number, placeholder?: string) => (
    <TextInput
      accessibilityLabel={label}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={c.textSecondary}
      keyboardType="numbers-and-punctuation"
      selectTextOnFocus
      style={[styles.input, { width, color: c.text, borderColor: c.line }]}
    />
  );

  return (
    <Sheet visible onClose={onClose} dirty={draftChanged(start, draft)} title="Modifier la séance">
      <Text style={[styles.title, { color: c.text }]} numberOfLines={2}>
        {slot.title}
      </Text>
      {draft.groups.map((g, gi) => (
        <View key={g.exerciseId} style={[styles.group, { borderTopColor: c.line }]}>
          <Text style={[styles.exercise, { color: c.text }]}>{g.name}</Text>
          {g.sets.length ? null : <Muted>Aucune série notée.</Muted>}
          {g.sets.map((s, i) => (
            <View key={s.id ?? `new-${i}`} style={styles.setRow}>
              <Text style={[styles.setNum, { color: c.textSecondary }]}>{i + 1}</Text>
              {input(`${g.name}, série ${i + 1} : ${g.kind === 'reps' ? 'répétitions' : g.kind === 'distance' ? 'distance en km' : 'durée'}`, s.value, (t) => setSet(gi, i, { value: t }), 68)}
              <Text style={[styles.unit, { color: c.textSecondary }]}>{UNIT[g.kind]}</Text>
              {g.kind === 'reps' ? (
                <>
                  {input(`${g.name}, série ${i + 1} : charge en kg`, s.load, (t) => setSet(gi, i, { load: t }), 68, '—')}
                  <Text style={[styles.unit, { color: c.textSecondary }]}>kg</Text>
                </>
              ) : g.kind === 'distance' ? (
                <>
                  {input(`${g.name}, série ${i + 1} : temps`, s.time, (t) => setSet(gi, i, { time: t }), 76, '27:18')}
                  <Text style={[styles.unit, { color: c.textSecondary }]}>temps</Text>
                </>
              ) : null}
              <View style={styles.spacer} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Retirer la série ${i + 1} de ${g.name}`}
                onPress={() => removeSet(gi, i)}
                hitSlop={8}
                style={({ pressed }) => [styles.remove, { borderColor: c.line }, pressed && { opacity: 0.6 }]}>
                <Text style={[styles.removeGlyph, { color: c.textSecondary }]}>×</Text>
              </Pressable>
            </View>
          ))}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Ajouter une série à ${g.name}`}
            onPress={() => addSet(gi)}
            hitSlop={6}
            style={({ pressed }) => [styles.add, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.addText, { color: c.goal }]}>+ Ajouter une série</Text>
          </Pressable>
        </View>
      ))}

      <Field
        label="Durée de la séance (min ou min:s)"
        accessibilityLabel="Durée de la séance"
        value={draft.duration}
        onChangeText={(t) => setDraft({ ...draft, duration: t })}
        keyboardType="numbers-and-punctuation"
        placeholder="54 ou 54:12"
      />
      <Text style={[styles.kicker, { color: c.textSecondary }]}>RESSENTI (FACULTATIF)</Text>
      <View style={styles.rpe}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <Pressable
            key={n}
            onPress={() => setDraft({ ...draft, rpe: draft.rpe === n ? null : n })}
            accessibilityRole="button"
            accessibilityLabel={`Ressenti ${n} sur 10`}
            accessibilityState={{ selected: draft.rpe === n }}
            aria-selected={draft.rpe === n}
            style={({ pressed }) => [
              styles.rpeDot,
              { borderColor: draft.rpe === n ? c.accent : c.line, backgroundColor: draft.rpe === n ? c.accent : 'transparent' },
              pressed && { opacity: 0.6 },
            ]}>
            <Text style={{ color: draft.rpe === n ? c.onAccent : c.text, fontSize: 14, fontWeight: '600' }}>{n}</Text>
          </Pressable>
        ))}
      </View>
      <Field
        label="Pour la prochaine fois"
        accessibilityLabel="Note pour la prochaine fois"
        value={draft.note}
        onChangeText={(t) => setDraft({ ...draft, note: t })}
        multiline
        maxLength={WORKOUT_NOTE_MAX}
        style={styles.note}
      />
      {error ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: c.warn }]}>
          {error}
        </Text>
      ) : null}
      <Button label="Enregistrer" accessibilityLabel="Enregistrer les corrections" onPress={() => void save()} disabled={busy} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: '500' },
  group: { gap: Spacing.one, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.two },
  exercise: { fontSize: 16, fontWeight: '600' },
  setRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  setNum: { width: 18, fontSize: 14, textAlign: 'right' },
  input: { minHeight: 44, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 8, fontSize: 15, textAlign: 'center' },
  unit: { fontSize: 12, flexShrink: 1 },
  spacer: { flex: 1 },
  remove: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  removeGlyph: { fontSize: 18 },
  add: { minHeight: 40, justifyContent: 'center' },
  addText: { fontSize: 14, fontWeight: '600' },
  kicker: { fontSize: 12, fontWeight: '500', letterSpacing: 1 },
  rpe: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rpeDot: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  note: { minHeight: 72, textAlignVertical: 'top' },
  error: { fontSize: 14 },
});
