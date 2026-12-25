import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { ActivityIcon, Slot } from '@/logic';

/** Ce qu'on fait d'un bloc retiré : seulement ce jour-là, ou toute la répétition à partir de ce jour. */
export type RemoveMode = 'today' | 'stop';

/**
 * Icônes au trait, dessinées avec des vues (pas de bibliothèque d'icônes à code natif) ;
 * affinées au lot 16c.
 */
export function Glyph({ icon, color }: { icon: ActivityIcon; color: string }) {
  const b = { borderColor: color, borderWidth: 1.5 };
  const f = { backgroundColor: color };
  switch (icon) {
    case 'checkin': // soleil
      return (
        <View style={g.box}>
          <View style={[g.sun, b]} />
          <View style={[g.rayV, f, { top: 0 }]} />
          <View style={[g.rayV, f, { bottom: 0 }]} />
          <View style={[g.rayH, f, { left: 0 }]} />
          <View style={[g.rayH, f, { right: 0 }]} />
        </View>
      );
    case 'journal': // lune
      return (
        <View style={g.box}>
          <View style={[g.moon, { borderLeftColor: color, borderBottomColor: color }]} />
        </View>
      );
    case 'meditation':
      return (
        <View style={g.box}>
          <View style={[g.head, b]} />
          <View style={[g.legs, b]} />
        </View>
      );
    case 'stretching': // silhouette penchée
      return (
        <View style={g.box}>
          <View style={[g.head, b, { position: 'absolute', top: 1, right: 4 }]} />
          <View style={[g.limb, f, { width: 12, top: 9, left: 3, transform: [{ rotate: '-35deg' }] }]} />
          <View style={[g.limb, f, { width: 9, top: 14, left: 9, transform: [{ rotate: '55deg' }] }]} />
          <View style={[g.limb, f, { width: 7, top: 15, left: 1, transform: [{ rotate: '-60deg' }] }]} />
        </View>
      );
    case 'fractionne': // chronomètre
      return (
        <View style={g.box}>
          <View style={[g.nub, f]} />
          <View style={[g.clock, b]} />
          <View style={[g.hand, f]} />
        </View>
      );
    case 'seance':
      return (
        <View style={[g.box, g.dumbbell]}>
          <View style={[g.plate, f]} />
          <View style={[g.bar, f]} />
          <View style={[g.plate, f]} />
        </View>
      );
    case 'travail':
      return (
        <View style={g.box}>
          <View style={[g.handle, b]} />
          <View style={[g.case, b]} />
        </View>
      );
    case 'rdv':
      return (
        <View style={g.box}>
          <View style={[g.cal, b]}>
            <View style={[g.calBar, f]} />
          </View>
        </View>
      );
    case 'livre':
      return (
        <View style={[g.box, g.book]}>
          <View style={[g.page, b]} />
          <View style={[g.page, b]} />
        </View>
      );
    case 'ordinateur':
      return (
        <View style={g.box}>
          <View style={[g.screen, b]} />
          <View style={[g.foot, f]} />
        </View>
      );
    default:
      return (
        <View style={g.box}>
          <View style={[g.task, b]} />
        </View>
      );
  }
}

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

/** Appui long sur un bloc : Fait, Planifier, Retirer (ou, pour un bloc répété, juste aujourd'hui / ne plus répéter). */
export function SlotMenu({ slot, onClose, onToggle, onPlan, onRemove }: { slot: Slot; onClose: () => void; onToggle: () => void; onPlan: () => void; onRemove: (mode: RemoveMode) => void }) {
  const remove: [string, () => void][] = slot.ruleId
    ? [
        ['Juste aujourd’hui', () => onRemove('today')],
        ['Ne plus répéter', () => onRemove('stop')],
      ]
    : [['Retirer', () => onRemove('today')]];
  return <GhostMenu title={slot.title} onClose={onClose} actions={[[slot.done ? 'Pas fait' : 'Fait', onToggle], ['Planifier', onPlan], ...remove]} />;
}

const styles = StyleSheet.create({
  menu: { paddingTop: 10, gap: 6 },
  menuTitle: { fontSize: 12 },
  menuRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  ghost: { minHeight: 36, paddingHorizontal: 12, borderWidth: 1, borderRadius: Radius.control, justifyContent: 'center' },
  ghostText: { fontSize: 13 },
});

const g = StyleSheet.create({
  box: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  sun: { width: 9, height: 9, borderRadius: 5 },
  rayV: { position: 'absolute', width: 1.5, height: 3, left: 9.25 },
  rayH: { position: 'absolute', height: 1.5, width: 3, top: 9.25 },
  moon: { width: 15, height: 15, borderRadius: 8, borderLeftWidth: 2, borderBottomWidth: 2, borderTopColor: 'transparent', borderRightColor: 'transparent', borderTopWidth: 0, borderRightWidth: 0, transform: [{ rotate: '20deg' }] },
  head: { width: 5, height: 5, borderRadius: 3, marginBottom: 2 },
  legs: { width: 14, height: 6, borderTopLeftRadius: 7, borderTopRightRadius: 7, borderBottomWidth: 0 },
  clock: { width: 14, height: 14, borderRadius: 7, marginTop: 3 },
  hand: { position: 'absolute', width: 1.5, height: 5, top: 7, left: 9.25 },
  nub: { position: 'absolute', top: 0, width: 5, height: 2, borderRadius: 1 },
  limb: { position: 'absolute', height: 1.5, borderRadius: 1 },
  dumbbell: { flexDirection: 'row' },
  plate: { width: 3, height: 10, borderRadius: 1 },
  bar: { width: 10, height: 1.5 },
  handle: { width: 6, height: 3, borderBottomWidth: 0, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  case: { width: 17, height: 11, borderRadius: 2 },
  cal: { width: 15, height: 14, borderRadius: 2, overflow: 'hidden' },
  calBar: { height: 3 },
  book: { flexDirection: 'row', gap: 1 },
  page: { width: 7, height: 13, borderRadius: 1 },
  screen: { width: 16, height: 11, borderRadius: 1.5 },
  foot: { width: 10, height: 1.5, marginTop: 2 },
  task: { width: 13, height: 13, borderRadius: 3 },
});
