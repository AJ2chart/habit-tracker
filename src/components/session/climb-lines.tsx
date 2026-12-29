import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LineIcon, type LineIconName } from '@/components/line-icon';
import { Button } from '@/components/ui';
import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { doneExercises, doneLength, exerciseSummary, failNotes, opensSession, sessionProgram, setsDoneForSlot, slotNote, TILE_IDS, TILE_NAMES, defaultPreset, presetHint, withNextLoads, type ClimbSession, type Data, type TileId, type TileSettings } from '@/logic';

/** Une ligne sous le ciel (lot 48a) : icône, nom, précision dessous, valeur à droite. Sans `onPress`, simple information. */
export function ClimbLine({
  icon,
  label,
  hint,
  value,
  bad,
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
        <Text style={[styles.label, { color: c.text }]} numberOfLines={3}>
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
    </>
  );
  return onPress ? (
    <Pressable onPress={onPress} onLongPress={onLongPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? [label, hint, value].filter(Boolean).join(', ')} accessibilityHint={accessibilityHint} style={({ pressed }) => [styles.line, pressed && styles.pressed]}>
      {content}
    </Pressable>
  ) : (
    <View style={styles.line}>{content}</View>
  );
}

const TILE_ICONS: Record<TileId, LineIconName> = { stretching: 'etirements', meditation: 'meditation', fractionne: 'chrono' };

/** Stretching, Méditation, Fractionné en icônes : toucher lance le préréglage par défaut, appui long ouvre le panneau. */
export function LaunchIcons({ tiles, onLaunch, onPanel }: { tiles: Record<TileId, TileSettings>; onLaunch: (id: TileId) => void; onPanel: (id: TileId) => void }) {
  const c = useTheme();
  return (
    <View style={styles.launch}>
      {TILE_IDS.map((id) => (
        <Pressable
          key={id}
          accessibilityRole="button"
          accessibilityLabel={`Lancer ${TILE_NAMES[id]}, ${presetHint(defaultPreset(tiles[id]))}`}
          accessibilityHint="Appui long : choisir un préréglage"
          onPress={() => onLaunch(id)}
          onLongPress={() => onPanel(id)}
          delayLongPress={450}
          style={({ pressed }) => [styles.launchItem, pressed && styles.pressed]}>
          <LineIcon name={TILE_ICONS[id]} size={23} color={c.text} />
          <Text style={[styles.launchText, { color: c.textSecondary }]} numberOfLines={1}>
            {TILE_NAMES[id]}
          </Text>
        </Pressable>
      ))}
    </View>
  );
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
  /** Absent : le bloc a été retiré du planning */
  onEdit?: () => void;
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
  const ghost = (label: string, onPress: () => void, spoken?: string) => <Button key={label} label={label} accessibilityLabel={spoken} variant="ghost" onPress={onPress} style={styles.half} />;
  const note = slotNote(data, slot);
  if (state === 'echec') {
    const { causes, decision } = failNotes(data, slot);
    lines.push(<ClimbLine key="cause" icon="croix" bad label="Cause" value={causes ?? 'pas notée'} />);
    lines.push(<ClimbLine key="decision" icon="drapeau" label="Ta décision" value={decision ?? 'pas notée'} />);
    // Commencée puis laissée (lot 41) : elle se rouvre sans changer de jour, pour la finir ou l'annuler.
    if (program && setsDoneForSlot(program, data.measures[slot.date] ?? [], slot.id) > 0) buttons.push(ghost('Voir la séance', onView));
    buttons.push(ghost('Faire maintenant', onDoNow), ghost('Déplacer', onMove));
  } else {
    const length = state === 'faite' ? doneLength(data, slot) : '';
    if (length) lines.push(<ClimbLine key="duree" icon="chrono" label={length} />);
    const list = state === 'faite' ? doneExercises(data, slot) : (program ? withNextLoads(data, slot, program).exercises : []).map((e) => ({ name: e.name, summary: exerciseSummary(e) }));
    lines.push(...list.map((l, i) => <ClimbLine key={i} icon="haltere" label={l.name} {...(state === 'faite' && l.summary !== '—' ? { hint: l.summary } : { value: l.summary })} />));
    const next = state === 'faite' ? data.workouts.find((w) => w.slotId === slot.id)?.note : '';
    if (next) lines.push(<ClimbLine key="note" icon="crayon" label="Note de séance" value={next} />);
    if (state === 'faite' && opensSession(slot)) {
      if (onResume) buttons.push(ghost('Reprendre', onResume, `Reprendre ${slot.title}`));
      if (onEdit) buttons.push(ghost('Modifier', onEdit, `Modifier la séance faite ${slot.title}`));
    } else if (opensSession(slot)) buttons.push(ghost('Voir la séance', onView));
    else if (onEdit) buttons.push(ghost('Modifier le bloc', onMove));
  }
  if (note) lines.push(<ClimbLine key="bloc" icon="crayon" label={note} />);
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
  texts: { flex: 1, minWidth: 0 },
  label: { fontSize: 16, lineHeight: 21 },
  hint: { fontSize: 14, lineHeight: 19 },
  value: { fontFamily: Display.regular, fontSize: 15, lineHeight: 20, maxWidth: '50%', textAlign: 'right' },
  launch: { flexDirection: 'row', paddingTop: 4 },
  launchItem: { flex: 1, minWidth: 0, minHeight: 62, alignItems: 'center', justifyContent: 'center', gap: 6 },
  launchText: { fontSize: 14, lineHeight: 18 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 8 },
  buttonsFirst: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 4, paddingBottom: 8 },
  half: { flexGrow: 1 },
  remove: { minHeight: 44, alignSelf: 'center', paddingHorizontal: 16, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
