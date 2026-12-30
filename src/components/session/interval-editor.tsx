import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { INTERVAL_PRESETS, NEW_INTERVALS, planToDraft, type IntervalDraft } from '@/logic';

type Step = IntervalDraft['groups'][number]['steps'][number];

/**
 * Séquence d'intervalles : préréglages, échauffement, groupes d'étapes, retour au calme, son. Mêmes lignes que les
 * autres réglages d'un exercice, sans boîte (lot 57e2) : le nom à gauche, la valeur à toucher à droite.
 */
export function IntervalEditor({
  of,
  value,
  onChange,
  onPreset,
}: {
  /** Complément des noms lus (« de l’exercice 2 », « du préréglage ») */
  of: string;
  value: IntervalDraft;
  onChange: (v: IntervalDraft) => void;
  onPreset: (name: string, v: IntervalDraft) => void;
}) {
  const c = useTheme();
  const setGroup = (gi: number, patch: Partial<IntervalDraft['groups'][number]>) => onChange({ ...value, groups: value.groups.map((g, j) => (j === gi ? { ...g, ...patch } : g)) });
  const setStep = (gi: number, si: number, patch: Partial<Step>) => setGroup(gi, { steps: value.groups[gi].steps.map((x, j) => (j === si ? { ...x, ...patch } : x)) });
  const input = (label: string, text: string, set: (t: string) => void, placeholder: string, more?: { count?: boolean }) => (
    <TextInput
      value={text}
      onChangeText={set}
      placeholder={placeholder}
      placeholderTextColor={c.textSecondary}
      accessibilityLabel={label}
      keyboardType={more?.count ? 'number-pad' : 'default'}
      maxLength={more?.count ? 2 : 8}
      selectTextOnFocus
      style={[styles.value, { color: c.text }]}
    />
  );
  const line = (label: string, field: ReactNode) => (
    <View style={styles.line}>
      <Text style={[styles.label, { color: c.textSecondary }]}>{label}</Text>
      {field}
    </View>
  );
  const add = (label: string, spoken: string, onPress: () => void) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={spoken} style={({ pressed }) => [styles.add, pressed && { opacity: 0.6 }]}>
      <LineIcon name="plus" size={20} color={c.textSecondary} />
      <Text style={[styles.addText, { color: c.textSecondary }]}>{label}</Text>
    </Pressable>
  );
  const remove = (spoken: string, onPress: () => void) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={spoken} style={({ pressed }) => [styles.remove, pressed && { opacity: 0.6 }]}>
      <LineIcon name="moins" size={20} color={c.textSecondary} />
    </Pressable>
  );
  const several = value.groups.length > 1;
  return (
    <View>
      <Text style={[styles.head, { color: c.text }]}>Partir d’une séquence prête</Text>
      {INTERVAL_PRESETS.map((p) => (
        <Pressable key={p.id} onPress={() => onPreset(p.name, planToDraft(p.plan))} accessibilityRole="button" accessibilityLabel={p.name} style={({ pressed }) => [styles.preset, pressed && { opacity: 0.6 }]}>
          <Text style={[styles.label, { color: c.textSecondary }]}>{p.name}</Text>
        </Pressable>
      ))}
      <Text style={[styles.head, { color: c.text }]}>Ou règle la tienne</Text>
      {line('Échauffement', input(`Échauffement ${of}`, value.warmup, (warmup) => onChange({ ...value, warmup }), 'aucun'))}
      {value.groups.map((g, gi) => (
        <View key={gi} style={several && styles.group}>
          {several ? (
            <View style={styles.line}>
              <Text style={[styles.label, styles.strong, { color: c.text }]}>{`Groupe ${gi + 1}`}</Text>
              {remove(`Retirer le groupe ${gi + 1}`, () => onChange({ ...value, groups: value.groups.filter((_, j) => j !== gi) }))}
            </View>
          ) : null}
          {line('Nombre de fois', input(`Répétitions du groupe ${gi + 1}`, g.repeat, (repeat) => setGroup(gi, { repeat }), '1', { count: true }))}
          {g.steps.map((st, si) => (
            <View key={si} style={styles.line}>
              <TextInput
                value={st.name}
                onChangeText={(name) => setStep(gi, si, { name })}
                placeholder="Nom de l’étape"
                placeholderTextColor={c.textSecondary}
                accessibilityLabel={`Nom de l’intervalle ${si + 1} du groupe ${gi + 1}`}
                maxLength={40}
                style={[styles.name, { color: c.text }]}
              />
              {input(`Durée de l’intervalle ${si + 1} du groupe ${gi + 1}`, st.dur, (dur) => setStep(gi, si, { dur }), '0:30')}
              {g.steps.length > 1 ? remove(`Retirer l’intervalle ${si + 1} du groupe ${gi + 1}`, () => setGroup(gi, { steps: g.steps.filter((_, j) => j !== si) })) : null}
            </View>
          ))}
          {add('Ajouter une étape', `Ajouter un intervalle au groupe ${gi + 1}`, () => setGroup(gi, { steps: [...g.steps, { name: '', dur: '0:30' }] }))}
        </View>
      ))}
      {add('Ajouter un groupe', 'Ajouter un groupe', () => onChange({ ...value, groups: [...value.groups, NEW_INTERVALS.groups[0]] }))}
      {line('Retour au calme', input(`Retour au calme ${of}`, value.cooldown, (cooldown) => onChange({ ...value, cooldown }), 'aucun'))}
      {line(
        'Son',
        <View style={styles.sounds}>
          {(['bip', 'gong'] as const).map((x) => {
            const on = value.sound === x;
            return (
              <Pressable key={x} onPress={() => onChange({ ...value, sound: x })} accessibilityRole="tab" accessibilityLabel={`Son : ${x}`} accessibilityState={{ selected: on }} aria-selected={on} style={[styles.sound, { borderBottomColor: on ? c.text : 'transparent' }]}>
                <Text style={[styles.addText, { color: on ? c.text : c.textSecondary }]}>{x === 'bip' ? 'Bip' : 'Gong'}</Text>
              </Pressable>
            );
          })}
        </View>,
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { fontSize: 15, lineHeight: 21, marginTop: 14, marginBottom: 2 },
  preset: { minHeight: 44, flexDirection: 'row', alignItems: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  label: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 22 },
  strong: { fontWeight: '500' },
  name: { flex: 1, minWidth: 0, height: 44, padding: 0, fontSize: 16, outlineStyle: 'solid', outlineWidth: 0 },
  value: { width: 76, height: 44, padding: 0, textAlign: 'right', fontFamily: Display.medium, fontSize: 18, fontVariant: ['tabular-nums'], outlineStyle: 'solid', outlineWidth: 0 },
  remove: { width: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  addText: { fontSize: 16, lineHeight: 22 },
  group: { marginTop: 12 },
  sounds: { flexDirection: 'row', gap: 18 },
  sound: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2 },
});
