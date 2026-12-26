import { StyleSheet } from 'react-native';

import { LineIcon, type LineIconName } from '@/components/line-icon';
import type { ActivityIcon } from '@/logic';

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
  // Ni nom ni catégorie reconnus (lot 51b) : un rond vide, qui devient la coche une fois fait.
  tache: 'rond',
  rdv: 'calendrier',
};

/** Icône d'une activité ou d'une étape. */
export const Glyph = ({ icon, color, size }: { icon: ActivityIcon; color: string; size?: number }) => <LineIcon name={ICONS[icon]} color={color} size={size} />;

/** Ligne d'une activité ou d'une tâche (lot 51b) : icône ou case, titre, valeur à droite, aux mêmes places et aux mêmes tailles. */
export const rowStyles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44 },
  icon: { width: 24, alignItems: 'center' },
  title: { fontSize: 16, lineHeight: 21 },
  value: { fontSize: 15 },
});
