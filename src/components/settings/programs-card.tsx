import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Chip, Field, Muted, Row, Sheet, TextButton } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  checkProgramDraft,
  exerciseSummary,
  formatSeconds,
  NEW_EXERCISE,
  programSummary,
  programToDraft,
  type ExerciseDraft,
  type ExerciseKind,
  type Program,
  type ProgramDraft,
} from '@/logic';

type Saved = { name: string; exercises: { name: string; kind: ExerciseKind; sets: number; target: number; restSec: number }[] };

/** Programmes de séance : liste, création et modification (Réglages). */
export function ProgramsCard({
  programs,
  onSave,
  onArchive,
}: {
  programs: Program[];
  onSave: (id: string | undefined, p: Saved) => Promise<void>;
  onArchive: (id: string) => Promise<void>;
}) {
  const c = useTheme();
  const [editing, setEditing] = useState<Program | 'new' | null>(null);
  const active = programs.filter((p) => !p.archived);
  return (
    <Card title="Programmes de séance">
      <Muted>Un programme se lie à un bloc Séance : l’écran Séance enchaîne ses séries et ses repos.</Muted>
      {active.map((p) => (
        <Pressable
          key={p.id}
          onPress={() => setEditing(p)}
          accessibilityRole="button"
          accessibilityLabel={`Modifier le programme ${p.name}`}
          style={({ pressed }) => [styles.item, { borderTopColor: c.line }, pressed && { opacity: 0.6 }]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.itemName, { color: c.text }]}>{p.name}</Text>
            <Text style={[styles.itemMeta, { color: c.textSecondary }]} numberOfLines={2}>
              {p.exercises.map((e) => `${e.name} ${exerciseSummary(e)}`).join(' · ') || programSummary(p)}
            </Text>
          </View>
          <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
        </Pressable>
      ))}
      <Button label="+ Nouveau programme" variant="small" onPress={() => setEditing('new')} />
      <ProgramSheet
        program={editing}
        onClose={() => setEditing(null)}
        onSave={async (p) => {
          await onSave(editing && editing !== 'new' ? editing.id : undefined, p);
          setEditing(null);
        }}
        onArchive={async () => {
          if (editing && editing !== 'new') await onArchive(editing.id);
          setEditing(null);
        }}
      />
    </Card>
  );
}

const EMPTY: ProgramDraft = { name: '', exercises: [{ ...NEW_EXERCISE }] };

function ProgramSheet({
  program,
  onClose,
  onSave,
  onArchive,
}: {
  program: Program | 'new' | null;
  onClose: () => void;
  onSave: (p: Saved) => Promise<void>;
  onArchive: () => Promise<void>;
}) {
  const c = useTheme();
  const [draft, setDraft] = useState<ProgramDraft>(EMPTY);
  const [error, setError] = useState('');
  const [confirmArchive, setConfirmArchive] = useState(false);
  useOnChange(program, () => {
    setDraft(program && program !== 'new' ? programToDraft(program) : { ...EMPTY, exercises: [{ ...NEW_EXERCISE }] });
    setError('');
    setConfirmArchive(false);
  });

  const setEx = (i: number, patch: Partial<ExerciseDraft>) =>
    setDraft({ ...draft, exercises: draft.exercises.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const move = (i: number, d: -1 | 1) => {
    const list = [...draft.exercises];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    setDraft({ ...draft, exercises: list });
  };

  const save = async () => {
    const r = checkProgramDraft(draft);
    if (!r.ok) return setError(r.error);
    setError('');
    await onSave(r.value);
  };

  return (
    <Sheet visible={program != null} onClose={onClose} title={program === 'new' ? 'Nouveau programme' : 'Modifier le programme'}>
      <Field
        label="NOM DU PROGRAMME"
        accessibilityLabel="Nom du programme"
        value={draft.name}
        onChangeText={(name) => setDraft({ ...draft, name })}
        placeholder="Haut du corps"
        maxLength={60}
      />
      {draft.exercises.map((e, i) => {
        const n = i + 1;
        return (
          <View key={i} style={[styles.exercise, { borderTopColor: c.line }]}>
            <Field
              label={`EXERCICE ${n}`}
              accessibilityLabel={`Nom de l’exercice ${n}`}
              value={e.name}
              onChangeText={(name) => setEx(i, { name })}
              placeholder={i ? 'Gainage' : 'Pompes'}
              maxLength={60}
            />
            <Row>
              <Chip
                label="Répétitions"
                accessibilityLabel={`Exercice ${n} en répétitions`}
                selected={e.kind === 'reps'}
                onPress={() => setEx(i, { kind: 'reps', target: e.kind === 'reps' ? e.target : '10' })}
                style={{ flex: 1 }}
              />
              <Chip
                label="Durée"
                accessibilityLabel={`Exercice ${n} en durée`}
                selected={e.kind === 'duree'}
                onPress={() => setEx(i, { kind: 'duree', target: e.kind === 'duree' ? e.target : '0:45' })}
                style={{ flex: 1 }}
              />
            </Row>
            <Row>
              <View style={{ flex: 1 }}>
                <Field
                  label="SÉRIES"
                  accessibilityLabel={`Séries de l’exercice ${n}`}
                  value={e.sets}
                  onChangeText={(sets) => setEx(i, { sets })}
                  keyboardType="number-pad"
                  maxLength={2}
                  style={styles.num}
                />
              </View>
              <View style={{ flex: 1.3 }}>
                <Field
                  label={e.kind === 'duree' ? 'DURÉE / SÉRIE' : 'RÉPÉTITIONS'}
                  accessibilityLabel={e.kind === 'duree' ? `Durée par série de l’exercice ${n}` : `Répétitions de l’exercice ${n}`}
                  value={e.target}
                  onChangeText={(target) => setEx(i, { target })}
                  keyboardType={e.kind === 'duree' ? 'default' : 'number-pad'}
                  placeholder={e.kind === 'duree' ? '0:45' : '15'}
                  maxLength={8}
                  style={styles.num}
                />
              </View>
              <View style={{ flex: 1.3 }}>
                <Field
                  label="REPOS"
                  accessibilityLabel={`Repos de l’exercice ${n}`}
                  value={e.rest}
                  onChangeText={(rest) => setEx(i, { rest })}
                  placeholder="1:30"
                  maxLength={8}
                  style={styles.num}
                />
              </View>
            </Row>
            <View style={styles.tools}>
              {i > 0 ? <TextButton label="↑ Monter" accessibilityLabel={`Monter l’exercice ${n}`} onPress={() => move(i, -1)} /> : null}
              {i < draft.exercises.length - 1 ? <TextButton label="↓ Descendre" accessibilityLabel={`Descendre l’exercice ${n}`} onPress={() => move(i, 1)} /> : null}
              <View style={{ flex: 1 }} />
              <TextButton
                label="Retirer"
                accessibilityLabel={`Retirer l’exercice ${n}`}
                onPress={() => setDraft({ ...draft, exercises: draft.exercises.filter((_, j) => j !== i) })}
              />
            </View>
          </View>
        );
      })}
      <Button label="+ Ajouter un exercice" variant="ghost" onPress={() => setDraft({ ...draft, exercises: [...draft.exercises, { ...NEW_EXERCISE }] })} />
      <Muted>{`Durées : 1:30, 90 ou 1 min 30. Repos par défaut : ${formatSeconds(90)}.`}</Muted>
      {error ? <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">{error}</Text> : null}
      <Button label="Enregistrer le programme" onPress={() => void save()} style={styles.big} />
      {program && program !== 'new' ? (
        confirmArchive ? (
          <View style={{ gap: Spacing.one }}>
            <Muted>Il ne sera plus proposé. Les séances déjà notées restent dans l’historique.</Muted>
            <Row>
              <Button label="Annuler" variant="ghost" onPress={() => setConfirmArchive(false)} style={{ flex: 1 }} />
              <Button label="Archiver" onPress={() => void onArchive()} style={{ flex: 1 }} />
            </Row>
          </View>
        ) : (
          <Button label="Archiver le programme" variant="ghost" onPress={() => setConfirmArchive(true)} />
        )
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  item: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: Spacing.one },
  itemName: { fontSize: 16, fontWeight: '600' },
  itemMeta: { fontSize: 13, fontFamily: Display.regular },
  chevron: { fontSize: 22 },
  exercise: { gap: Spacing.two, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.three },
  num: { fontFamily: Display.medium, fontVariant: ['tabular-nums'] },
  tools: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 32 },
  error: { fontSize: 14, lineHeight: 20 },
  big: { minHeight: 56 },
});
