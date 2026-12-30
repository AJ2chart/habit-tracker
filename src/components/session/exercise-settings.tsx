import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { IntervalEditor } from '@/components/session/interval-editor';
import { Unfold } from '@/components/ui';
import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fieldText, NOTE_MAX, plural, setDraftKind, stepField, typeField, type DraftField, type ExerciseDraft, type ExerciseKind } from '@/logic';

const KINDS: { kind: ExerciseKind; label: string }[] = [
  { kind: 'reps', label: 'Reps' },
  { kind: 'duree', label: 'Durée' },
  { kind: 'distance', label: 'Distance' },
  { kind: 'intervalles', label: 'Intervalles' },
];
const TARGET: Record<ExerciseKind, string> = { reps: 'Répétitions', duree: 'Durée', distance: 'Distance (km)', intervalles: '' };

/** Réglages d'un exercice, dépliés sous sa ligne (lot 57a) : la dernière fois, puis chaque nombre avec − et +, ou au clavier. */
export function ExerciseSettings({ draft: d, origin, last, fresh, flush, onChange, onRemove }: { draft: ExerciseDraft; /** « Réglé dans ton programme », si la charge n'est pas celle de la dernière fois */ origin?: string; last: string; /** Créé à l'instant : on choisit comment il se compte */ fresh?: boolean; /** Sans poignée au-dessus : aligné sur le nom */ flush?: boolean; onChange: (d: ExerciseDraft) => void; onRemove: () => void }) {
  const c = useTheme();
  const step = (field: DraftField, label: string) => <Stepper key={`${field}${d.kind}`} draft={d} field={field} label={label} onChange={onChange} />;
  return (
    <Unfold style={flush ? styles.flush : styles.box}>
      {fresh ? <TextTabs label="Se compte en" spread items={KINDS.map((k) => ({ key: k.kind, label: k.label }))} value={d.kind} onPick={(k) => onChange(setDraftKind(d, k))} /> : null}
      {origin ? <Text style={[styles.last, styles.origin, { color: c.text }]}>{origin}</Text> : null}
      {last ? <Text style={[styles.last, { color: c.textSecondary }]}>{`Dernière fois : ${last}`}</Text> : null}
      {d.week?.light && d.kind !== 'intervalles' ? <Text style={[styles.last, { color: c.textSecondary }]}>{`Semaine normale : ${plural(d.week.normal, 'série')}`}</Text> : null}
      {d.kind === 'intervalles' ? (
        <IntervalEditor of={`de ${d.name}`} value={d.intervals} onChange={(intervals) => onChange({ ...d, intervals })} onPreset={(_, intervals) => onChange({ ...d, intervals })} />
      ) : (
        <>
          {step('sets', 'Séries')}
          {step('target', TARGET[d.kind])}
          {d.kind === 'reps' ? step('load', 'Charge (kg)') : null}
          {step('rest', 'Repos')}
        </>
      )}
      <TextInput
        value={d.note}
        onChangeText={(note) => onChange({ ...d, note })}
        placeholder="Ajouter une note"
        placeholderTextColor={c.textSecondary}
        accessibilityLabel={`Note pour ${d.name}`}
        maxLength={NOTE_MAX}
        multiline
        style={[styles.note, { color: c.text }]}
      />
      <Pressable onPress={onRemove} accessibilityRole="button" style={({ pressed }) => [styles.remove, pressed && { opacity: 0.6 }]}>
        <Text style={[styles.removeText, { color: c.miss }]}>Retirer l’exercice</Text>
      </Pressable>
    </Unfold>
  );
}

function Stepper({ draft, field, label, onChange }: { draft: ExerciseDraft; field: DraftField; label: string; onChange: (d: ExerciseDraft) => void }) {
  const c = useTheme();
  /** Texte en train d'être tapé ; null : la valeur retenue. Une saisie impossible s'efface en quittant le champ. */
  const [text, setText] = useState<string | null>(null);
  const press = (dir: 1 | -1) => {
    setText(null);
    onChange(stepField(draft, field, dir));
  };
  const button = (dir: 1 | -1) => (
    <Pressable onPress={() => press(dir)} accessibilityRole="button" accessibilityLabel={`${label} ${dir > 0 ? 'plus' : 'moins'}`} style={({ pressed }) => [styles.step, pressed && { opacity: 0.5 }]}>
      <LineIcon name={dir > 0 ? 'plus' : 'moins'} size={20} color={c.textSecondary} />
    </Pressable>
  );
  const clock = field === 'rest' || (field === 'target' && draft.kind === 'duree');
  return (
    <View style={styles.line}>
      <Text style={[styles.label, { color: c.textSecondary }]}>{label}</Text>
      {button(-1)}
      <TextInput
        value={text ?? fieldText(draft, field)}
        onChangeText={(t) => {
          setText(t);
          const next = typeField(draft, field, t);
          if (next) onChange(next);
        }}
        onBlur={() => setText(null)}
        selectTextOnFocus
        keyboardType={clock ? 'numbers-and-punctuation' : field === 'load' || draft.kind === 'distance' ? 'decimal-pad' : 'number-pad'}
        returnKeyType="done"
        maxLength={7}
        accessibilityLabel={label}
        style={[styles.value, { color: c.text }]}
      />
      {button(1)}
    </View>
  );
}

/** Choix en texte, le retenu souligné de blanc : façon de compter, type d'exercice. */
export function TextTabs<K extends string>({ label, items, value, onPick, spread }: { label: string; items: { key: K; label: string }[]; value: K; onPick: (k: K) => void; /** Occupe toute la largeur */ spread?: boolean }) {
  const c = useTheme();
  return (
    <View accessibilityLabel={label} style={[styles.tabs, spread && styles.spread]}>
      {items.map((x) => {
        const on = x.key === value;
        return (
          <Pressable key={x.key} onPress={() => onPick(x.key)} accessibilityRole="tab" accessibilityState={{ selected: on }} aria-selected={on} accessibilityLabel={x.label} style={[styles.tab, { borderBottomColor: on ? c.text : 'transparent' }]}>
            <Text style={[styles.tabText, { color: on ? c.text : c.textSecondary }]}>{x.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { paddingLeft: 34, paddingBottom: 18 },
  flush: { paddingBottom: 18 },
  last: { fontSize: 14, lineHeight: 20, marginBottom: 4 },
  origin: { marginBottom: 0 },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  label: { flex: 1, minWidth: 0, fontSize: 16 },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  value: { width: 66, height: 44, padding: 0, textAlign: 'center', fontFamily: Display.medium, fontSize: 20, fontVariant: ['tabular-nums'], outlineStyle: 'solid', outlineWidth: 0 },
  note: { outlineStyle: 'solid', outlineWidth: 0, minHeight: 48, paddingHorizontal: 0, paddingVertical: 12, fontSize: 16, lineHeight: 22 },
  remove: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  removeText: { fontSize: 15 },
  tabs: { flexDirection: 'row', gap: 22, marginBottom: 8 },
  spread: { justifyContent: 'space-between', gap: 4, marginTop: 10 },
  tab: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2 },
  tabText: { fontSize: 15 },
});
