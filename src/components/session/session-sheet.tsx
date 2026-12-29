import { StyleSheet, Text, View } from 'react-native';

import { Button, Muted, Row, Sheet } from '@/components/ui';
import { Display, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  exerciseSummary,
  formatDayShort,
  formatSeconds,
  restLabel,
  isDeloadSession,
  lightLabel,
  isFreeSession,
  lastNotedExercise,
  sessionDrafts,
  sessionProgram,
  sessionProgress,
  partialLabel,
  sessionPosition,
  setsByExercise,
  sumSets,
  slotNote,
  slotTimeLabel,
  totalSets,
  type Data,
  type Program,
  type Slot,
} from '@/logic';

/**
 * Liste des exercices d'une séance, dans l'ordre : nom, prévu (« 4 × 10 à 40 kg »), repos et note.
 * `counts` : séries validées par exercice ; ceux qui sont faits sont cochés et grisés, `current` (celui en cours) est en jaune.
 */
function ExerciseList({ program, counts, current }: { program: Program; counts: number[]; current: number | null }) {
  const c = useTheme();
  const progress = sessionProgress(program, counts, current);
  return (
    <View style={styles.list}>
      {program.exercises.map((e, i) => {
        const p = progress[i];
        const isDone = p.state === 'fait';
        const isCurrent = p.state === 'en cours';
        const meta = [exerciseSummary(e), restLabel(e)].filter(Boolean).join(' · ');
        const sets = e.kind === 'intervalles' ? '' : isCurrent || (p.done > 0 && !isDone) ? `${p.done}/${e.sets} séries` : '';
        return (
          <View
            key={e.id}
            accessibilityLabel={`Exercice ${i + 1} : ${e.name}, ${meta}${isDone ? ', fait' : isCurrent ? ', en cours' : ''}`}
            style={[styles.item, { borderColor: isCurrent ? c.accent : c.line, backgroundColor: c.background }]}>
            <View style={[styles.badge, { backgroundColor: isDone ? c.accent : 'transparent', borderColor: isDone || isCurrent ? c.accent : c.faint }]}>
              <Text style={[styles.badgeText, { color: isDone ? c.onAccent : isCurrent ? c.accent : c.textSecondary }]}>{isDone ? '✓' : String(i + 1)}</Text>
            </View>
            <View style={styles.flex}>
              <Text style={[styles.name, { color: isDone ? c.textSecondary : c.text }]} numberOfLines={2}>
                {e.name}
              </Text>
              <Text style={[styles.meta, { color: c.textSecondary }]} numberOfLines={3}>
                {meta}
              </Text>
              {e.note ? (
                <Text style={[styles.note, { color: c.textSecondary }]} numberOfLines={4}>
                  {e.note}
                </Text>
              ) : null}
            </View>
            {sets ? <Text style={[styles.sets, { color: c.accent }]}>{sets}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

/**
 * Fiche d'un bloc Séance lié à un modèle (toucher le bloc dans le planning) : ce qu'il y a au programme
 * avant de se lancer. En tête : heure, modèle, programme importé et avancement ; puis les exercices ;
 * « Commencer la séance » (ou Reprendre / Voir) juste au-dessus ; en bas, « Modifier les exercices » et « Modifier le bloc ».
 */
export function SessionSheet({
  slot,
  data,
  onClose,
  onStart,
  onEditExercises,
  onEditBlock,
  onPlan,
  onDoNow,
}: {
  slot: Slot | null;
  data: Data;
  onClose: () => void;
  onStart: () => void;
  onEditExercises: () => void;
  onEditBlock: () => void;
  /** Séance sans heure (importée sans heure) : lui donner une heure, le même bloc descend dans la frise */
  onPlan?: () => void;
  /** Séance d'un jour passé pas faite : la passer à aujourd'hui et la commencer */
  onDoNow?: () => void;
}) {
  const c = useTheme();
  const program = slot ? sessionProgram(data, slot) : undefined;
  if (!slot || !program) return null;

  const total = totalSets(program);
  const measures = data.measures[slot.date] ?? [];
  const counts = setsByExercise(program, measures, slot.id);
  const done = sumSets(counts);
  const workout = data.workouts.find((w) => w.slotId === slot.id);
  const plan = program.planId ? data.imports.find((p) => p.id === program.planId && !p.removed) : undefined;
  const started = done > 0 && !slot.done;
  // Là où « Reprendre » mènera : l'exercice de la dernière série notée, s'il n'est pas fini.
  const last = started ? lastNotedExercise(program, measures, slot.id) : null;
  const current = started ? (sessionPosition(program, counts, last === null ? null : program.exercises[last])?.ex ?? null) : null;
  const partial = partialLabel(data, slot);
  const note = slotNote(data, slot);
  const label = slot.done ? 'Voir la séance' : started ? 'Reprendre la séance' : 'Commencer la séance';

  const status = slot.done
    ? [partial ? `Faite, ${partial}` : 'Faite ✓', workout?.durationSec ? formatSeconds(workout.durationSec) : '', workout?.rpe ? `ressenti ${workout.rpe}/10` : ''].filter(Boolean).join(' · ')
    : started
      ? `En cours · ${done}/${total} séries`
      : `${program.exercises.length} exercice${program.exercises.length > 1 ? 's' : ''} · ${total} série${total > 1 ? 's' : ''}`;

  return (
    <Sheet visible onClose={onClose} title="Séance">
      <View style={styles.head}>
        <Text style={[styles.title, { color: c.text }]} numberOfLines={2} accessibilityRole="header">
          {slot.title}
        </Text>
        <Row style={styles.whenRow}>
          <Text style={[styles.when, { color: c.textSecondary }]}>{`${formatDayShort(slot.date, true)} · ${slotTimeLabel(slot)}`}</Text>
          {slot.untimed && !slot.done && onPlan ? <Button label="Choisir l’heure" variant="small" onPress={onPlan} /> : null}
        </Row>
        <Muted>{isFreeSession(program) ? 'Séance libre, sans modèle' : plan ? `Modèle : ${program.name} · programme ${plan.name}` : `Modèle : ${program.name}`}</Muted>
        {isDeloadSession(slot, program) ? <Muted>{lightLabel(sessionDrafts(data.programs.find((p) => p.id === slot.programId)!, true))}</Muted> : null}
        {note ? (
          <Text style={[styles.blockNote, { color: c.text }]} numberOfLines={4}>
            {note}
          </Text>
        ) : null}
      </View>

      <View style={styles.statusRow}>
        <Text style={[styles.status, { color: slot.done ? c.accent : c.text }]}>{status}</Text>
        {total > 0 ? (
          <View style={[styles.bar, { backgroundColor: c.line }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[styles.barFill, { backgroundColor: c.accent, width: `${Math.round((Math.min(done, total) / total) * 100)}%` }]} />
          </View>
        ) : null}
      </View>

      {/* L'action principale reste visible sans faire défiler, même avec une longue liste d'exercices. */}
      {program.exercises.length ? <Button label={label} onPress={onStart} style={{ minHeight: 52 }} /> : null}
      {onDoNow && program.exercises.length ? <Button label="Faire maintenant" accessibilityLabel={`Faire maintenant ${slot.title}`} variant="ghost" onPress={onDoNow} /> : null}

      {program.exercises.length ? <ExerciseList program={program} counts={counts} current={current} /> : <Muted>Ce modèle n’a pas encore d’exercice.</Muted>}
      <Row>
        <Button label="Modifier les exercices" variant="ghost" onPress={onEditExercises} style={styles.flex} />
        <Button label="Modifier le bloc" variant="ghost" onPress={onEditBlock} style={styles.flex} />
      </Row>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  whenRow: { alignItems: 'center', flexWrap: 'wrap' },
  flex: { flex: 1 },
  head: { gap: 2 },
  title: { fontSize: 22, fontWeight: '500' },
  when: { fontSize: 14, fontFamily: Display.regular },
  blockNote: { fontSize: 14, lineHeight: 20, marginTop: Spacing.one },
  statusRow: { gap: Spacing.one },
  status: { fontSize: 15, fontFamily: Display.medium },
  bar: { height: 4, borderRadius: 2, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2 },
  list: { gap: Spacing.one },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two, borderWidth: 1, borderRadius: Radius.control, padding: Spacing.two },
  badge: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 13, fontFamily: Display.semibold },
  name: { fontSize: 16, fontWeight: '600' },
  meta: { fontSize: 13, fontFamily: Display.regular, marginTop: 1 },
  note: { fontSize: 13, fontStyle: 'italic', marginTop: 2 },
  sets: { fontSize: 13, fontFamily: Display.medium },
});
