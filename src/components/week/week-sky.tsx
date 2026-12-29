import type { ReactNode } from 'react';
import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { UNDO_BAR } from '@/components/undo-bar';
import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Hauteur de l'image quand la place ne manque pas, et la moindre : la barre et le titre tiennent encore. */
export const WEEK_SKY = 300;
export const WEEK_SKY_MIN = 140;
/** Dessin de la maquette (docs/maquettes/lot-63-semaine.html), posé sur le bas de l'image ; le bas se fond dans le noir. */
const BASE_W = 400;
const BASE_H = 308;
const FADE = 40;
/** Haut du soleil dans le dessin, et bas du titre sous la barre du téléphone (avec un peu d'air). */
const SUN_TOP = 168;
const TITLE_BOTTOM = 118;
/** Le marcheur, de lundi à dimanche : ses pieds dans le dessin, et sa taille (`scripts/images-semaine.mjs`). */
const PLACES = [
  [208.3, 291.7, 0.72],
  [194.4, 284.8, 0.65],
  [192.4, 278.5, 0.58],
  [202.9, 272.4, 0.51],
  [217.5, 266.4, 0.45],
  [224.4, 260.5, 0.39],
  [219.8, 254.6, 0.34],
];

/**
 * Paysage de la Semaine (lot 63a) : une vallée, un chemin qui monte vers le soleil et un marcheur. Aucune donnée, sauf le
 * jour : `walker` va de 0 (lundi, en bas) à 6 (dimanche, sur la crête), null pour une semaine à venir. Rien ne bouge.
 * `long` : le titre est un texte et passe au-dessus du soleil ; image courte, le paysage descend pour ne pas le toucher.
 * `note` : la ligne « Annuler », posée sur le bas de l'image pour ne cacher aucun jour.
 */
export function WeekSky({ height, walker, long, bar, title, note }: { height: number; walker: number | null; long: boolean; bar: ReactNode; title: ReactNode; note: ReactNode }) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const full = height + top;
  const k = Math.max(width / BASE_W, full / BASE_H);
  const left = (width - BASE_W * k) / 2;
  // Le marcheur de lundi est presque au bord : le paysage ne descend que de ce qu'il a sous les pieds.
  const lower = long ? Math.min(Math.max(0, TITLE_BOTTOM + top - (full - (BASE_H - SUN_TOP) * k)), (walker == null ? 60 : BASE_H - PLACES[walker][1]) * k) : 0;
  const place = walker == null ? null : PLACES[walker];
  // Le temps de la ligne « Annuler », un marcheur qu'elle couperait en deux disparaît.
  const at = place && note && (BASE_H - place[1]) * k < UNDO_BAR ? null : place;
  return (
    <View style={{ height: full, backgroundColor: c.background }}>
      <View {...{ dataSet: { decor: 'ciel' } }} style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Image source={require('@/assets/images/ciel/semaine-vallee.jpg')} style={{ position: 'absolute', left, bottom: -lower, width: BASE_W * k, height: BASE_H * k }} />
        {at ? (
          <Image
            source={require('@/assets/images/ciel/marcheur-dos.png')}
            style={{ position: 'absolute', left: left + (at[0] - 14 * at[2]) * k, bottom: (BASE_H - at[1] - 18 * at[2]) * k - lower, width: 30 * at[2] * k, height: 66 * at[2] * k }}
          />
        ) : null}
        <View style={[styles.fade, { height: FADE * k }]} />
      </View>
      <View style={[styles.content, { paddingTop: top }]}>
        {bar}
        {title}
      </View>
      {note ? <View style={[styles.note, { backgroundColor: c.background }]}>{note}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundImage: 'linear-gradient(180deg, rgba(11,11,12,0) 0%, #0B0B0C 100%)' },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 24 },
  note: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
