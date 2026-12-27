import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { Muted, Sheet } from '@/components/ui';
import { Display, Gradients, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { exerciseSummary, sessionProgress, type Exercise, type ExerciseProgress, type Program } from '@/logic';

const SOFT = '#D5D1C7';

/** Un exercice de la séance en cours : son numéro (✓ une fois fini), son nom, puis le prévu ou « reste 3 ». Avec `onPress`, le toucher y passe. */
function ExerciseRow({ exercise: e, rank, progress, oneLine, onPress }: { exercise: Exercise; rank: number; progress: ExerciseProgress; oneLine?: boolean; onPress?: () => void }) {
  const c = useTheme();
  const { done, state } = progress;
  const on = state === 'en cours';
  const color = on ? c.accent : c.textSecondary;
  const end = state === 'fait' ? '' : e.kind === 'intervalles' ? 'intervalles' : on ? `${done} sur ${e.sets}` : done ? `reste ${e.sets - done}` : exerciseSummary(e);
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessible={state === 'fait' || on || !!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `Passer à ${e.name}, ${end}` : `${e.name}, ${state === 'fait' ? 'fait' : on ? `en cours, ${end}` : end}`}
      style={({ pressed }) => [styles.row, on && styles.on, pressed && styles.pressed]}>
      {state === 'fait' ? (
        <View style={styles.num}>
          <LineIcon name="coche" size={18} color={color} />
        </View>
      ) : (
        <Text style={[styles.num, styles.numText, { color }]}>{rank}</Text>
      )}
      <Text style={[styles.name, { color: on ? c.accent : state === 'fait' ? c.textSecondary : SOFT }]} numberOfLines={oneLine ? 1 : 2}>
        {e.name}
      </Text>
      {end ? (
        <Text style={[styles.end, { color }]} numberOfLines={1}>
          {end}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** « À venir », pendant le repos ; `ranks` : exercices montrés. Sans `onPick`, les lignes ne se touchent pas (un aperçu à déplier). */
export function UpcomingRows({ program, counts, ranks, oneLine, onPick }: { program: Program; counts: number[]; ranks: number[]; oneLine: boolean; onPick?: (rank: number) => void }) {
  const progress = sessionProgress(program, counts, null);
  return ranks.map((i) => <ExerciseRow key={program.exercises[i].id} exercise={program.exercises[i]} rank={i + 1} progress={progress[i]} oneLine={oneLine} onPress={onPick ? () => onPick(i) : undefined} />);
}

/** « Tu fais quoi ? » (lot 58b) : la machine est prise, on passe à un autre exercice d'un toucher. */
export function ExerciseSwitch({ visible, program, counts, current, onPick, onClose }: { visible: boolean; program: Program; counts: number[]; current: number; onPick: (rank: number) => void; onClose: () => void }) {
  const progress = sessionProgress(program, counts, current);
  const others = progress.some((p) => p.state === 'à venir');
  return (
    <Sheet visible={visible} onClose={onClose} title={others ? 'Tu fais quoi ?' : 'Dernier exercice'} light>
      <View>
        {others ? <Muted style={styles.note}>Ce que tu laisses reste à finir.</Muted> : null}
        {program.exercises.map((e, i) => (
          <ExerciseRow key={e.id} exercise={e} rank={i + 1} progress={progress[i]} onPress={progress[i].state === 'à venir' ? () => onPick(i) : undefined} />
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 46, gap: 8 },
  // L'exercice en cours est éclairé comme l'activité du moment dans Aujourd'hui, jusqu'aux bords de la feuille.
  on: { marginHorizontal: -Spacing.four, paddingHorizontal: Spacing.four, backgroundImage: Gradients.now },
  num: { width: 22 },
  numText: { fontFamily: Display.regular, fontSize: 15 },
  name: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 21 },
  end: { flexShrink: 0, maxWidth: '50%', fontFamily: Display.regular, fontSize: 15 },
  note: { marginBottom: 6 },
  pressed: { opacity: 0.6 },
});
