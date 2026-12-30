import { StyleSheet, Text, View } from 'react-native';

import { IntervalEditor } from '@/components/session/interval-editor';
import { Button, Chip, Field, Muted, Row, Sheet } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  DEFAULT_TARGET,
  EXERCISE_TYPES,
  LOAD_TOUCHED,
  NOTE_MAX,
  typeLabel,
  type ExerciseDraft,
  type ExerciseKind,
  type ExerciseType,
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
  label: { fontSize: 13 },
});
