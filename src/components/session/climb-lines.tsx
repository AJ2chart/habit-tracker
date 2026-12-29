import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LineIcon, type LineIconName } from '@/components/line-icon';
import { Button } from '@/components/ui';
import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { doneExercises, doneLength, exerciseSummary, failNotes, opensSession, pairColumns, pairSummary, sessionProgram, setsDoneForSlot, slotNote, TILE_IDS, TILE_NAMES, defaultPreset, presetHint, withNextLoads, workoutNote, type ClimbSession, type Data, type TileId, type TileSettings } from '@/logic';

/** Une ligne sous le ciel (lot 48a) : icône, nom, précision dessous, valeur à droite. Sans `onPress`, simple information. */
export function ClimbLine({
  icon,
  label,
  hint,
  value,
  bad,
  tight,
  arrow,
  lines = 3,
  onPress,
  onLongPress,
  accessibilityLabel,
  accessibilityHint,
}: {
  icon: LineIconName;
  label: string;
  hint?: string;
  value?: string;
  /** Icône en rouge clair */
  bad?: boolean;
  /** Séance du jour ratée ou arrêtée en route : lignes plus serrées, pour que tout tienne sur l'écran */
  tight?: boolean;
  /** Petite flèche grise à droite : la ligne ouvre un autre écran (séance du jour faite, lot 65b4) */
  arrow?: boolean;
  /** Nombre de lignes du nom avant « … » */
  lines?: number;
  onPress?: () => void;
  onLongPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  const c = useTheme();
  const content = (
    <>
      <LineIcon name={icon} size={20} color={bad ? c.miss : c.textSecondary} />
      <View style={styles.texts}>
        <Text style={[styles.label, { color: c.text }]} numberOfLines={lines}>
          {label}
        </Text>
        {hint ? (
          <Text style={[styles.hint, { color: c.textSecondary }]} numberOfLines={2}>
            {hint}
          </Text>
        ) : null}
      </View>
      {value ? (
        <Text style={[styles.value, { color: c.textSecondary }]} numberOfLines={3}>
          {value}
        </Text>
      ) : null}
      {arrow ? <LineIcon name="droite" size={18} color={c.textSecondary} /> : null}
    </>
  );
  return onPress ? (
    <Pressable onPress={onPress} onLongPress={onLongPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? [label, hint, value].filter(Boolean).join(', ')} accessibilityHint={accessibilityHint} style={({ pressed }) => [styles.line, tight && styles.tight, pressed && styles.pressed]}>
      {content}
    </Pressable>
  ) : (
    <View style={[styles.line, tight && styles.tight]}>{content}</View>
  );
}

const TILE_ICONS: Record<TileId, LineIconName> = { stretching: 'etirements', meditation: 'meditation', fractionne: 'chrono' };

/** Stretching, Méditation, Fractionné en icônes : toucher lance le préréglage par défaut, appui long ouvre le panneau. */
export function LaunchIcons({ tiles, tight, onLaunch, onPanel }: { tiles: Record<TileId, TileSettings>; tight?: boolean; onLaunch: (id: TileId) => void; onPanel: (id: TileId) => void }) {
  const c = useTheme();
  return (
    <View style={[styles.launch, tight && styles.launchRow]}>
      {TILE_IDS.map((id) => (
        <Pressable
          key={id}
          accessibilityRole="button"
          accessibilityLabel={`Lancer ${TILE_NAMES[id]}, ${presetHint(defaultPreset(tiles[id]))}`}
          accessibilityHint="Appui long : choisir un préréglage"
          onPress={() => onLaunch(id)}
          onLongPress={() => onPanel(id)}
          delayLongPress={450}
          style={({ pressed }) => [styles.launchItem, tight && styles.launchTight, pressed && styles.pressed]}>
          <LineIcon name={TILE_ICONS[id]} size={23} color={c.text} />
          <Text style={[styles.launchText, { color: c.textSecondary }]} numberOfLines={1}>
            {TILE_NAMES[id]}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Les exercices, deux par rangée (lot 65b3), le résumé sous le nom : cinq tiennent en trois rangées. Seul sur la sienne, il la prend entière. */
function ExercisePairs({ list }: { list: { name: string; summary: string }[] }) {
  const c = useTheme();
  const flex = pairColumns(list);
  const rows = list.flatMap((_, i) => (i % 2 ? [] : [list.slice(i, i + 2)]));
  return rows.map((row, i) => (
    <View key={i} style={styles.pair}>
      {row.map((e, k) => (
        <View key={k} style={[styles.texts, { flex: flex[k] }]}>
          <Text style={[styles.exercise, { color: c.text }]} numberOfLines={3}>
            {e.name}
          </Text>
          <Text style={[styles.hint, { color: c.textSecondary }]}>{pairSummary(e.summary)}</Text>
        </View>
      ))}
    </View>
  ));
}

/** Séance choisie sur le sentier : ce qui a été fait ou est prévu ; un échec : sa cause et la note du soir. */
export function ClimbDetail({
  data,
  session,
  onEdit,
  onResume,
  onView,
  onDoNow,
  onMove,
  onRemove,
}: {
  data: Data;
  session: ClimbSession;
  /** Séance faite : la relire et la corriger */
  onEdit: () => void;
  /** Finie avant la fin, aujourd'hui (lot 58b) */
  onResume?: () => void;
  onView: () => void;
  onDoNow: () => void;
  onMove: () => void;
  /** Séance ratée en trop : « Supprimer » */
  onRemove?: () => void;
}) {
  const c = useTheme();
  const { slot, state } = session;
  const program = sessionProgram(data, slot);
  const lines: ReactNode[] = [];
  const buttons: ReactNode[] = [];
  const ghost = (label: string, onPress: () => void, spoken?: string) => <Button key={label} label={label} accessibilityLabel={spoken} variant="ghost" onPress={onPress} style={state === 'faite' ? styles.short : styles.half} />;
  const note = slotNote(data, slot);
  if (state === 'echec') {
    const { causes, decision } = failNotes(data, slot);
    lines.push(<ClimbLine key="cause" icon="croix" bad label="Cause" value={causes ?? 'pas notée'} />);
    lines.push(<ClimbLine key="decision" icon="drapeau" label="Ta décision" value={decision ?? 'pas notée'} />);
    // Commencée puis laissée (lot 41) : elle se rouvre sans changer de jour, pour la finir ou l'annuler.
    if (program && setsDoneForSlot(program, data.measures[slot.date] ?? [], slot.id) > 0) buttons.push(ghost('Voir la séance', onView));
    buttons.push(ghost('Faire maintenant', onDoNow), ghost('Déplacer', onMove));
  } else {
    const list = state === 'faite' ? doneExercises(data, slot) : (program ? withNextLoads(data, slot, program).exercises : []).map((e) => ({ name: e.name, summary: exerciseSummary(e) }));
    if (list.length) lines.push(<ExercisePairs key="exercices" list={list} />);
    if (state === 'faite' && opensSession(slot)) {
      if (onResume) buttons.push(ghost('Reprendre', onResume, `Reprendre ${slot.title}`));
      buttons.push(ghost('Modifier', onEdit, `Modifier la séance faite ${slot.title}`));
    } else if (opensSession(slot)) buttons.push(ghost('Voir la séance', onView));
    else buttons.push(ghost('Modifier le bloc', onMove));
  }
  if (note) lines.push(<ClimbLine key="bloc" icon="crayon" label={note} />);
  if (state === 'faite') {
    // Durée, note et boutons en haut : jamais coupés au bord de l'écran, quel que soit le nombre d'exercices. La note suit le
    // ressenti, en gris : sous les exercices, elle passait pour l'un d'eux (lot 65b3).
    const length = doneLength(data, slot);
    const said = workoutNote(data, slot);
    const words = said ? (
      <Pressable onPress={onEdit} accessibilityRole="button" accessibilityLabel={`Note de séance : ${said}`} style={({ pressed }) => [onResume ? styles.noteBelow : styles.note, pressed && styles.pressed]}>
        {length && !onResume ? <Text style={[styles.exercise, { color: c.text }]}>{length}</Text> : null}
        <Text style={[styles.hint, { color: c.textSecondary }]} numberOfLines={2}>
          {`Note\u00a0: ${said}`}
        </Text>
      </Pressable>
    ) : null;
    return (
      <>
        <View style={styles.head}>
          {words && !onResume ? words : length ? <Text style={[styles.length, { color: c.text }]}>{length}</Text> : null}
          <View style={[styles.actions, !length && (!words || !!onResume) && styles.half]}>{buttons}</View>
        </View>
        {onResume ? words : null}
        <View style={styles.done}>{lines}</View>
      </>
    );
  }
  return (
    <>
      {/* À venir : le bouton d'abord, sinon une longue liste d'exercices le pousse hors de l'écran (lot 61). */}
      {state === 'avenir' ? <View style={styles.buttonsFirst}>{buttons}</View> : null}
      {lines}
      {state === 'avenir' ? null : <View style={styles.buttons}>{buttons}</View>}
      {state === 'echec' && onRemove ? (
        <Pressable onPress={onRemove} accessibilityRole="button" accessibilityLabel={`Supprimer ${slot.title}`} style={({ pressed }) => [styles.remove, pressed && styles.pressed]}>
          <Text style={[styles.label, { color: c.miss }]}>Supprimer</Text>
        </Pressable>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50, paddingVertical: 4 },
  tight: { minHeight: 44, paddingVertical: 2 },
  texts: { flex: 1, minWidth: 0 },
  label: { fontSize: 16, lineHeight: 21 },
  hint: { fontSize: 14, lineHeight: 19 },
  value: { fontFamily: Display.regular, fontSize: 15, lineHeight: 20, maxWidth: '50%', textAlign: 'right' },
  launch: { flexDirection: 'row', paddingTop: 4 },
  launchRow: { paddingTop: 0 },
  launchItem: { flex: 1, minWidth: 0, minHeight: 62, alignItems: 'center', justifyContent: 'center', gap: 6 },
  launchTight: { minHeight: 46, gap: 3 },
  launchText: { fontSize: 14, lineHeight: 18 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 8 },
  buttonsFirst: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 4, paddingBottom: 8 },
  half: { flexGrow: 1 },
  // Sans `flexGrow` : Android donnerait à « Modifier » toute la ligne, ce que le web ne montre pas (lot 65b4).
  short: { paddingHorizontal: 16 },
  // Petit écran et deux boutons : ils passent sous la durée.
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, minHeight: 44, paddingTop: 4, paddingBottom: 4 },
  length: { flexGrow: 1, flexShrink: 1, flexBasis: 88, fontSize: 16, lineHeight: 20 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  note: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minHeight: 44, justifyContent: 'center', gap: 2 },
  noteBelow: { minHeight: 44, justifyContent: 'center' },
  // Les exercices respirent : la place vient de la note, montée à côté de « Modifier ».
  done: { paddingTop: 4, paddingBottom: 8, gap: 6 },
  pair: { flexDirection: 'row', gap: 16, paddingVertical: 2 },
  exercise: { fontSize: 16, lineHeight: 20 },
  remove: { minHeight: 44, alignSelf: 'center', paddingHorizontal: 16, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
