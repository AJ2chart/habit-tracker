import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LineIcon, type LineIconName } from '@/components/line-icon';
import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ActivityIcon, Slot } from '@/logic';

/** Ce qu'on fait d'un bloc retiré : seulement ce jour-là, ou toute la répétition à partir de ce jour. */
export type RemoveMode = 'today' | 'stop';

const ICONS: Record<ActivityIcon, LineIconName> = {
  checkin: 'reveil',
  respiration: 'respiration',
  journal: 'lune',
  seance: 'haltere',
  meditation: 'meditation',
  stretching: 'etirements',
  fractionne: 'chrono',
  travail: 'mallette',
  ordinateur: 'ordinateur',
  livre: 'livre',
  tache: 'tache',
  rdv: 'calendrier',
};

/** Icône d'une activité ou d'une étape. */
export const Glyph = ({ icon, color, size }: { icon: ActivityIcon; color: string; size?: number }) => <LineIcon name={ICONS[icon]} color={color} size={size} />;

/** Actions d'un appui long, sous la ligne touchée : boutons gris au trait (un seul jaune à l'écran), puis « Annuler ». */
export function GhostMenu({ title, actions, onClose }: { title: string; actions: [string, () => void][]; onClose: () => void }) {
  const c = useTheme();
  const act = (label: string, fn: () => void) => (
    <Pressable
      key={label}
      onPress={() => {
        onClose();
        fn();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${label} : ${title}`}
      style={({ pressed }) => [styles.ghost, { borderColor: 'rgba(255,255,255,0.14)' }, pressed && { opacity: 0.6 }]}>
      <Text style={[styles.ghostText, { color: label === 'Annuler' ? c.textSecondary : c.text }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.menu}>
      <Text style={[styles.menuTitle, { color: c.textSecondary }]} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.menuRow}>
        {actions.map(([l, fn]) => act(l, fn))}
        {act('Annuler', () => {})}
      </View>
    </View>
  );
}

/** Appui long sur un bloc : Fait, Modifier (lot 51 : l'appui simple coche), Retirer (ou, pour un bloc répété, juste aujourd'hui / ne plus répéter). */
export function SlotMenu({ slot, onClose, onToggle, onEdit, onRemove }: { slot: Slot; onClose: () => void; onToggle: () => void; onEdit: () => void; onRemove: (mode: RemoveMode) => void }) {
  const remove: [string, () => void][] = slot.ruleId
    ? [
        ['Juste aujourd’hui', () => onRemove('today')],
        ['Ne plus répéter', () => onRemove('stop')],
      ]
    : [['Retirer', () => onRemove('today')]];
  return <GhostMenu title={slot.title} onClose={onClose} actions={[[slot.done ? 'Pas fait' : 'Fait', onToggle], ['Modifier', onEdit], ...remove]} />;
}

const styles = StyleSheet.create({
  menu: { paddingTop: 10, gap: 6 },
  menuTitle: { fontSize: 12 },
  menuRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  ghost: { minHeight: 36, paddingHorizontal: 12, borderWidth: 1, borderRadius: Radius.control, justifyContent: 'center' },
  ghostText: { fontSize: 13 },
});
