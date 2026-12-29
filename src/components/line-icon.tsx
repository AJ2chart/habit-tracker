import { Image } from 'react-native';

/**
 * Icônes au trait de la maquette du lot 44 (collection Tabler Icons 3.31, licence MIT ; `type-…` : maquette du lot 57 ; étirements et méditation : `scripts/images-icones.mjs`), en images blanches teintées à
 * l'affichage : elles partent avec la mise à jour à distance, sans brique native.
 */
const IMAGES = {
  reveil: require('@/assets/images/icones/reveil.png'),
  respiration: require('@/assets/images/icones/respiration.png'),
  lune: require('@/assets/images/icones/lune.png'),
  lit: require('@/assets/images/icones/lit.png'),
  humeur: require('@/assets/images/icones/humeur.png'),
  habitudes: require('@/assets/images/icones/habitudes.png'),
  haltere: require('@/assets/images/icones/haltere.png'),
  meditation: require('@/assets/images/icones/meditation.png'),
  etirements: require('@/assets/images/icones/etirements.png'),
  chrono: require('@/assets/images/icones/chrono.png'),
  mallette: require('@/assets/images/icones/mallette.png'),
  ordinateur: require('@/assets/images/icones/ordinateur.png'),
  livre: require('@/assets/images/icones/livre.png'),
  tache: require('@/assets/images/icones/tache.png'),
  calendrier: require('@/assets/images/icones/calendrier.png'),
  coche: require('@/assets/images/icones/coche.png'),
  'pas-fait': require('@/assets/images/icones/pas-fait.png'),
  rond: require('@/assets/images/icones/rond.png'),
  croix: require('@/assets/images/icones/croix.png'),
  retour: require('@/assets/images/icones/retour.png'),
  gauche: require('@/assets/images/icones/gauche.png'),
  droite: require('@/assets/images/icones/droite.png'),
  haut: require('@/assets/images/icones/haut.png'),
  bas: require('@/assets/images/icones/bas.png'),
  plus: require('@/assets/images/icones/plus.png'),
  reglages: require('@/assets/images/icones/reglages.png'),
  crayon: require('@/assets/images/icones/crayon.png'),
  objectif: require('@/assets/images/icones/objectif.png'),
  points: require('@/assets/images/icones/points.png'),
  suite: require('@/assets/images/icones/suite.png'),
  arret: require('@/assets/images/icones/arret.png'),
  historique: require('@/assets/images/icones/historique.png'),
  refaire: require('@/assets/images/icones/refaire.png'),
  reunir: require('@/assets/images/icones/reunir.png'),
  separer: require('@/assets/images/icones/separer.png'),
  progres: require('@/assets/images/icones/progres.png'),
  moins: require('@/assets/images/icones/moins.png'),
  liste: require('@/assets/images/icones/liste.png'),
  drapeau: require('@/assets/images/icones/drapeau.png'),
  exporter: require('@/assets/images/icones/exporter.png'),
  importer: require('@/assets/images/icones/importer.png'),
  soleil: require('@/assets/images/icones/soleil.png'),
  poubelle: require('@/assets/images/icones/poubelle.png'),
  dossier: require('@/assets/images/icones/dossier.png'),
  'presse-papiers': require('@/assets/images/icones/presse-papiers.png'),
  'type-pull': require('@/assets/images/icones/type-pull.png'),
  'type-push': require('@/assets/images/icones/type-push.png'),
  'type-legs': require('@/assets/images/icones/type-legs.png'),
  'type-hybride': require('@/assets/images/icones/type-hybride.png'),
  'type-cardio': require('@/assets/images/icones/type-cardio.png'),
} as const;

export type LineIconName = keyof typeof IMAGES;

export function LineIcon({ name, size = 21, color }: { name: LineIconName; size?: number; color: string }) {
  return <Image source={IMAGES[name]} tintColor={color} style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />;
}
