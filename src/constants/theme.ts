/**
 * Thème « électrique » (3 déc. 2026) : un seul thème, sombre. Fond noir chrome avec un reflet
 * métallique en haut, cartes façon métal brossé, accent jaune (texte foncé posé dessus).
 * Les clés text / background / backgroundElement / backgroundSelected / textSecondary
 * sont aussi utilisées par les composants du modèle Expo.
 */

import '@/global.css';

import { Platform } from 'react-native';

const Electric = {
  text: '#F2F3F5',
  textSecondary: '#A6A9B0',
  /** Éteint (jour pas suivi, habitude pas encore commencée) : contraste de 4,8 sur le noir */
  off: '#7B7E85',
  background: '#0B0B0C',
  backgroundElement: '#1C1D20',
  backgroundSelected: '#2A2B2F',
  line: 'rgba(255,255,255,0.09)',
  accent: '#FFD23F',
  onAccent: '#0B0B0C',
  /** Anciennement le bleu des objectifs et du temps : l'accent jaune le remplace. */
  goal: '#FFD23F',
  goalSoft: '#3A3312',
  warn: '#E07A63',
  /** Rouge léger des textes (« Arrêter », « Retirer ») : plus clair que `warn`, lisible en petit */
  miss: '#FF8A75',
  /** Pointillés et traits discrets (arc de la journée) */
  faint: '#3D4045',
  cardBorder: 'rgba(255,255,255,0.06)',
  /** Fine ligne claire en haut des cartes (reflet) */
  cardHighlight: 'rgba(255,255,255,0.08)',
  /** Panneau qui monte du bas (maquettes 57 et 58) */
  panel: '#141416',
  panelLine: '#2C2B29',
} as const;

/** Même palette sous les deux noms : l'appli ne suit plus le thème clair ou sombre du téléphone. */
export const Colors = { light: Electric, dark: Electric } as const;

/** Dégradés (pris en charge par React Native 0.88 et par le web, sans bibliothèque en plus). */
export const Gradients = {
  /** Reflet métallique en haut de l'écran */
  screen: 'linear-gradient(180deg, #2C2D31 0%, #141518 28%, #0B0B0C 55%)',
  /** Ciel d'Aujourd'hui (lot 44b) : nuit de l'aube, lueur, plein jour, nuit du soir */
  skyDawn: 'linear-gradient(180deg, #0B0B0C 0%, #17140F 55%, #3A2A14 82%)',
  skyGlow: 'linear-gradient(180deg, #121110 0%, #33240F 45%, #A5641B 82%)',
  skyDay: 'linear-gradient(180deg, #211A10 0%, #5E3F14 40%, #E39A2B 82%)',
  skyNight: 'linear-gradient(180deg, #0B0B0C 0%, #15161B 60%, #2A2B33 82%)',
  /** Ciel de la montagne du programme (lot 48a) */
  skyClimb: 'linear-gradient(180deg, #121110 0%, #33240F 42%, #C97F22 74%)',
  /** Programme fini (lot 48c) : le jour est levé */
  skyClimbDay: 'linear-gradient(180deg, #2A1E0F 0%, #7A4F16 40%, #F0AE3A 72%)',
  /** Écran Habitudes (lot 56a) : la semaine, et le plein jour au bout du chemin ; puis la fin de nuit, à 0 jour */
  skyHabits: 'linear-gradient(180deg, #211A10 0%, #5E3F14 50%, #E39A2B 76%)',
  skyPath: 'linear-gradient(180deg, #0B0B0C 0%, #1A140E 50%, #603A14 76%)',
  /** Séance en cours (lot 58a) : le ciel s'éclaire à chaque tiers de la séance ; en dernier, le jour levé d'une séance complète */
  skySession: [
    'linear-gradient(180deg, #0E0D0D 0%, #2A1D0E 45%, #8A5418 84%)',
    'linear-gradient(180deg, #121110 0%, #33240F 42%, #B06C1D 84%)',
    'linear-gradient(180deg, #161310 0%, #432E11 42%, #C97F22 84%)',
    'linear-gradient(180deg, #211A10 0%, #5E3F14 42%, #E39A2B 84%)',
  ],
  /** Écran Objectifs (lot 62a) : nuit claire, une lueur à l'horizon */
  skyStars: 'linear-gradient(180deg, #090C11 0%, #121E2A 42%, #2B3438 67%, #8A5A22 86%)',
  /** Lumière rasante sous l'activité du moment (lot 44f) : jaune à 16 % à gauche, transparent à droite */
  now: 'linear-gradient(90deg, rgba(255,210,63,0.16) 0%, rgba(255,210,63,0.04) 60%, rgba(255,210,63,0) 100%)',
  /** Carte façon métal brossé */
  card: 'linear-gradient(180deg, #1F2023 0%, #18191C 100%)',
} as const;

/** Space Grotesk : titres et tous les chiffres (heures, durées, minuteurs). Le reste : police du système. */
export const Display = {
  regular: 'SpaceGrotesk_400Regular',
  medium: 'SpaceGrotesk_500Medium',
  semibold: 'SpaceGrotesk_600SemiBold',
  bold: 'SpaceGrotesk_700Bold',
} as const;

/** Couleurs d'humeur, de Difficile (0) à Super (4) : identiques en clair et en sombre. */
// Humeur et énergie de 1 à 5 (lot 5) : rouge → vert.
export const MoodColors = ['#E5484D', '#F2884B', '#D9C25B', '#8FCB5A', '#3DBE6E'] as const;
/** Mêmes couleurs pour un texte : le rouge est plus clair (`miss`), l'autre se lit mal sur une carte (contraste 4,2 pour 4,5 visés, lot 40). */
export const MoodTextColors = [Electric.miss, ...MoodColors.slice(1)] as const;
/** Retard d'une tâche (lot 53, `lateTone`) : du plus pâle, 1 ou 2 jours, au plus vif, une semaine. */
export const LateColors = ['#E9B9AC', Electric.miss, '#FF5238'] as const;
export const MoodLabels = ['Difficile', 'Bof', 'Correct', 'Bien', 'Super'] as const;
export const EnergyLabels = ['Vide', 'Basse', 'Moyenne', 'Bonne', 'Pleine'] as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

/** `control` : champs et tous les boutons avec du texte (lot 40) ; `big` : gros boutons de séance (56 px). */
export const Radius = { card: 20, control: 12, big: 16 } as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
