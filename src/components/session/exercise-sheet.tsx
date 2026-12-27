import { StyleSheet, Text, View } from 'react-native';

import { Button, Chip, Field, Muted, Row, Sheet, TextButton } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  DEFAULT_TARGET,
  EXERCISE_TYPES,
  INTERVAL_PRESETS,
  LOAD_TOUCHED,
  NEW_INTERVALS,
  NOTE_MAX,
  planToDraft,
  typeLabel,
  type ExerciseDraft,
  type ExerciseKind,
  type ExerciseType,
  type IntervalDraft,
} from '@/logic';

const MODES: { kind: ExerciseKind; label: string }[] = [
  { kind: 'reps', label: 'Charge × reps' },
  { kind: 'duree', label: 'Durée' },
  { kind: 'distance', label: 'Distance' },
  { kind: 'intervalles', label: 'Intervalles' },
];

/** Feuille d'un exercice du modèle : tous ses champs, et l'éditeur de séquence en mode intervalles. */
export function ExerciseSheet({
  index,
  draft,
  type,
  warning,
  onChange,
  onClose,
  onDuplicate,
  onDelete,
  error,
}: {
  index: number | null;
  draft: ExerciseDraft | null;
  /** Type montré : choisi ici, sinon celui de l'exercice du même nom, sinon deviné (lot P3b) */
  type: ExerciseType | null;
  /** Nom d'un exercice fusionné : ce qui va se passer (lot 31b) */
  warning?: string | null;
  onChange: (d: ExerciseDraft) => void;
  onClose: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  /** Erreur d'enregistrement qui concerne cet exercice (la feuille la recouvrirait sinon) */
  error?: string;
}) {
  const c = useTheme();
  const n = (index ?? 0) + 1;
  const e = draft;
  const set = (patch: Partial<ExerciseDraft>) => e && onChange({ ...e, ...patch });
  return (
    <Sheet visible={index != null && !!e} onClose={onClose} title={`Exercice ${n}`}>
      {e ? (
        <>
          <Field
            label="NOM"
            accessibilityLabel={`Nom de l’exercice ${n}`}
            value={e.name}
            onChangeText={(name) => set({ name })}
            placeholder="Pompes"
            maxLength={60}
          />
          {warning ? <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">{warning}</Text> : null}
          <View style={styles.typeBox}>
            <Text style={[styles.label, { color: c.textSecondary }]}>TYPE</Text>
            <TypeChips value={type} onPick={(t) => set({ type: t })} />
          </View>
          <View style={styles.modes}>
            {MODES.map((m) => (
              <Chip
                key={m.kind}
                label={m.label}
                accessibilityLabel={`Mode ${m.label}`}
                selected={e.kind === m.kind}
                onPress={() => set({ kind: m.kind, target: e.kind === m.kind ? e.target : DEFAULT_TARGET[m.kind] })}
                style={styles.mode}
              />
            ))}
          </View>

          {e.kind === 'intervalles' ? (
            <IntervalEditor
              of={`de l’exercice ${n}`}
              value={e.intervals}
              onChange={(intervals) => set({ intervals })}
              onPreset={(name, intervals) => set({ intervals, name: e.name.trim() ? e.name : name })}
            />
          ) : (
            <>
              <Row>
                <View style={styles.flex}>
                  <Field label="SÉRIES" accessibilityLabel={`Séries de l’exercice ${n}`} value={e.sets} onChangeText={(sets) => set({ sets })} keyboardType="number-pad" maxLength={2} style={styles.num} />
                </View>
                <View style={styles.wide}>
                  <Field
                    label={e.kind === 'duree' ? 'DURÉE / SÉRIE' : e.kind === 'distance' ? 'DISTANCE (KM)' : 'RÉPÉTITIONS'}
                    accessibilityLabel={e.kind === 'duree' ? `Durée par série de l’exercice ${n}` : e.kind === 'distance' ? `Distance en km de l’exercice ${n}` : `Répétitions de l’exercice ${n}`}
                    value={e.target}
                    onChangeText={(target) => set({ target })}
                    keyboardType={e.kind === 'reps' ? 'number-pad' : e.kind === 'distance' ? 'decimal-pad' : 'default'}
                    placeholder={e.kind === 'duree' ? '0:45' : e.kind === 'distance' ? '5' : '12'}
                    maxLength={8}
                    style={styles.num}
                  />
                </View>
              </Row>
              <Row>
                {e.kind === 'reps' ? (
                  <View style={styles.wide}>
                    <Field label="CHARGE (KG)" accessibilityLabel={`Charge en kg de l’exercice ${n}`} value={e.load} onChangeText={(load) => set({ load, loadSet: LOAD_TOUCHED })} keyboardType="decimal-pad" placeholder="sans" maxLength={6} style={styles.num} />
                  </View>
                ) : null}
                <View style={styles.wide}>
                  <Field label="REPOS ENTRE SÉRIES" accessibilityLabel={`Repos de l’exercice ${n}`} value={e.rest} onChangeText={(rest) => set({ rest })} placeholder="1:30" maxLength={8} style={styles.num} />
                </View>
              </Row>
            </>
          )}
          <Field
            label="NOTE"
            accessibilityLabel={`Note de l’exercice ${n}`}
            value={e.note}
            onChangeText={(note) => set({ note })}
            placeholder="Consigne, réglage de la machine…"
            maxLength={NOTE_MAX}
            multiline
          />
          <Muted>Durées : 1:30, 90 ou 1 min 30. Distance en km : 5 ou 0,4.</Muted>
          {error ? <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">{error}</Text> : null}
          <Row>
            <Button label="Dupliquer" variant="ghost" onPress={onDuplicate} style={styles.flex} />
            <Button label="Supprimer" variant="ghost" onPress={onDelete} style={styles.flex} />
          </Row>
          <Button label="OK" onPress={onClose} />
        </>
      ) : null}
    </Sheet>
  );
}

/** Choix du type d'un exercice (Push, Pull, Legs, Gainage, Cardio) : un seul. */
export function TypeChips({ value, onPick }: { value: ExerciseType | null; onPick: (t: ExerciseType) => void }) {
  return (
    <View style={styles.types}>
      {EXERCISE_TYPES.map((t) => (
        <Chip key={t} label={typeLabel(t)} accessibilityLabel={`Type de l’exercice : ${typeLabel(t)}`} selected={value === t} onPress={() => onPick(t)} style={styles.type} />
      ))}
    </View>
  );
}

/** Séquence d'intervalles : préréglages, échauffement, groupes répétés, retour au calme, son. */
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
  const setGroup = (gi: number, patch: Partial<IntervalDraft['groups'][number]>) =>
    onChange({ ...value, groups: value.groups.map((g, j) => (j === gi ? { ...g, ...patch } : g)) });
  return (
    <View style={styles.intervals}>
      <Text style={[styles.label, { color: c.textSecondary }]}>PRÉRÉGLAGES</Text>
      <View style={styles.modes}>
        {INTERVAL_PRESETS.map((p) => (
          <Chip key={p.id} label={p.name} onPress={() => onPreset(p.name, planToDraft(p.plan))} style={styles.mode} />
        ))}
      </View>
      <Field label="ÉCHAUFFEMENT (FACULTATIF)" accessibilityLabel={`Échauffement ${of}`} value={value.warmup} onChangeText={(warmup) => onChange({ ...value, warmup })} placeholder="5:00" maxLength={8} style={styles.num} />
      {value.groups.map((g, gi) => (
        <View key={gi} style={[styles.group, { borderColor: c.line }]}>
          <Row>
            <Text style={[styles.groupTitle, { color: c.text }]}>{`Groupe ${gi + 1}`}</Text>
            <View style={styles.flex} />
            {value.groups.length > 1 ? (
              <TextButton label="Retirer" accessibilityLabel={`Retirer le groupe ${gi + 1}`} onPress={() => onChange({ ...value, groups: value.groups.filter((_, j) => j !== gi) })} />
            ) : null}
          </Row>
          <Field label="RÉPÉTER (FOIS)" accessibilityLabel={`Répétitions du groupe ${gi + 1}`} value={g.repeat} onChangeText={(repeat) => setGroup(gi, { repeat })} keyboardType="number-pad" maxLength={2} style={styles.num} />
          {g.steps.map((st, si) => (
            <Row key={si} style={styles.step}>
              <View style={styles.wide}>
                <Field
                  label={`INTERVALLE ${si + 1}`}
                  accessibilityLabel={`Nom de l’intervalle ${si + 1} du groupe ${gi + 1}`}
                  value={st.name}
                  onChangeText={(name) => setGroup(gi, { steps: g.steps.map((x, j) => (j === si ? { ...x, name } : x)) })}
                  placeholder="Effort"
                  maxLength={40}
                />
              </View>
              <View style={styles.flex}>
                <Field
                  label="DURÉE"
                  accessibilityLabel={`Durée de l’intervalle ${si + 1} du groupe ${gi + 1}`}
                  value={st.dur}
                  onChangeText={(dur) => setGroup(gi, { steps: g.steps.map((x, j) => (j === si ? { ...x, dur } : x)) })}
                  placeholder="0:30"
                  maxLength={8}
                  style={styles.num}
                />
              </View>
              {g.steps.length > 1 ? (
                <View style={styles.remove}>
                  <TextButton label="✕" accessibilityLabel={`Retirer l’intervalle ${si + 1} du groupe ${gi + 1}`} onPress={() => setGroup(gi, { steps: g.steps.filter((_, j) => j !== si) })} />
                </View>
              ) : null}
            </Row>
          ))}
          <TextButton label="+ Intervalle" accessibilityLabel={`Ajouter un intervalle au groupe ${gi + 1}`} onPress={() => setGroup(gi, { steps: [...g.steps, { name: '', dur: '0:30' }] })} />
        </View>
      ))}
      <Button label="+ Groupe" variant="small" onPress={() => onChange({ ...value, groups: [...value.groups, NEW_INTERVALS.groups[0]] })} />
      <Field label="RETOUR AU CALME (FACULTATIF)" accessibilityLabel={`Retour au calme ${of}`} value={value.cooldown} onChangeText={(cooldown) => onChange({ ...value, cooldown })} placeholder="5:00" maxLength={8} style={styles.num} />
      <Row>
        <Chip label="Son : bip" selected={value.sound === 'bip'} onPress={() => onChange({ ...value, sound: 'bip' })} style={styles.flex} />
        <Chip label="Son : gong" selected={value.sound === 'gong'} onPress={() => onChange({ ...value, sound: 'gong' })} style={styles.flex} />
      </Row>
    </View>
  );
}

const styles = StyleSheet.create({
  error: { fontSize: 14, lineHeight: 20 },
  flex: { flex: 1 },
  wide: { flex: 1.4 },
  num: { fontFamily: Display.medium, fontVariant: ['tabular-nums'] },
  modes: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  typeBox: { gap: 4 },
  types: { flexDirection: 'row', gap: 6 },
  type: { flex: 1, minWidth: 0 },
  mode: { flexBasis: '45%', flexGrow: 1 },
  intervals: { gap: Spacing.three },
  label: { fontSize: 13 },
  group: { borderWidth: 1, borderRadius: 14, padding: Spacing.three, gap: Spacing.two },
  groupTitle: { fontWeight: '500', fontSize: 15 },
  step: { alignItems: 'flex-end' },
  remove: { paddingBottom: 12 },
});
