import { useState } from 'react';
import { Image, StyleSheet, Text, useWindowDimensions, View, type ImageSourcePropType } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BarButton } from '@/components/session/plan-page';
import { Display, Gradients, MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Pose } from '@/logic';

/** Décor de la maquette (docs/maquettes/lot-58-seance.html) : 393 × 372, sol à 304, un peu coupé en bas. */
const BASE_W = 393;
const BASE_H = 372;
const GROUND = 304;
const CUT = 26;
/** Cadres des images, repris de `scripts/images-seance.mjs`. */
const DECOR = { left: -460, top: 180, width: 853, height: 192 };
const POSE = { left: 30, top: 180, width: 160, height: 128 };
const POSE_WIN = { ...POSE, width: 190 };
const POSE_RIGHT = { ...POSE, left: 206 };
const HALO = 300;
const GLOW = 340;
const SUN = 80;
/** Clavier ouvert : ciel bas, bonhomme plus petit, rangé à droite. */
const LOW = 208;
const LOW_SCALE = 0.6;
const LOW_SHIFT = 30;
/** Petit écran, clavier ouvert (retex) : le chrono se réduit pour rester entier. */
const SMALL_SCREEN = 700;
const SKY_TEXT = '#D5D1C7';

/** « win » : bras levés, à la fin d'une séance complète ; aucun exercice n'y mène. */
type SkyPose = Pose | 'win';
/** Poses au portique, à droite ; les autres se font à gauche. */
const AT_RACK: SkyPose[] = ['pull', 'ring', 'squat'];
const IMAGES: Record<SkyPose, ImageSourcePropType> = {
  couche: require('@/assets/images/ciel/pose-couche.png'),
  press: require('@/assets/images/ciel/pose-press.png'),
  halt: require('@/assets/images/ciel/pose-halt.png'),
  curl: require('@/assets/images/ciel/pose-curl.png'),
  pull: require('@/assets/images/ciel/pose-pull.png'),
  ring: require('@/assets/images/ciel/pose-ring.png'),
  squat: require('@/assets/images/ciel/pose-squat.png'),
  row: require('@/assets/images/ciel/pose-row.png'),
  pompe: require('@/assets/images/ciel/pose-pompe.png'),
  gainage: require('@/assets/images/ciel/pose-gainage.png'),
  course: require('@/assets/images/ciel/pose-course.png'),
  pulley: require('@/assets/images/ciel/pose-pulley.png'),
  rameur: require('@/assets/images/ciel/pose-rameur.png'),
  lombaire: require('@/assets/images/ciel/pose-lombaire.png'),
  sit: require('@/assets/images/ciel/pose-sit.png'),
  win: require('@/assets/images/ciel/pose-win.png'),
};

/** Hauteur du ciel sans clavier, barre d'état comprise, pour un écran haut de `room`. */
export const liveSkyHeight = (room: number, top: number) => Math.min(372, Math.max(290, room * 0.42)) + top;
/** En dessous, le nom de l'exercice ne tiendrait plus. */
export const LIVE_SKY_MIN = 136;

/**
 * Ciel de la séance en cours (lot 58a) : le bonhomme fait l'exercice, ou se repose pendant que le soleil monte. Aucune
 * animation : il change de pose avec l'état, et le soleil suit le chrono. `height` : hauteur, suivie pendant que le clavier
 * s'ouvre ; `rise` : montée du soleil au repos (0 à 1), null pendant une série ; `share` : part de la séance déjà faite.
 */
export function LiveSky({
  height,
  full,
  name,
  pose,
  share,
  rise,
  sun,
  sub,
  title,
  clock,
  typing,
  onBack,
  onMenu,
}: {
  height: SharedValue<number>;
  /** Hauteur sans clavier */
  full: number;
  name: string;
  pose: SkyPose;
  share: number;
  rise: number | null;
  /** Séance finie (lot 58d) : hauteur du soleil dans le décor ; plus bas si un long titre prend sa place */
  sun?: number;
  sub: string;
  title: string;
  /** Le titre est le chrono du repos : en plus grand, lu en entier */
  clock?: string;
  typing: boolean;
  onBack: () => void;
  /** Absent pendant l'écriture d'un retex : le menu mène à d'autres écrans */
  onMenu?: () => void;
}) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  const { width, height: screen } = useWindowDimensions();
  const k = Math.min(width, 440) / BASE_W;
  const rack = AT_RACK.includes(pose);
  // Clavier ouvert : une pose faite à gauche glisse à droite, hors du nom de l'exercice (le portique sort de l'écran).
  const aside = rack ? 0 : (POSE_RIGHT.left - POSE.left) * LOW_SCALE * k;
  const box = useAnimatedStyle(() => ({ height: height.get() }));
  const scene = useAnimatedStyle(() => {
    const low = interpolate(height.get(), [LOW + top, full], [1, 0], 'clamp');
    return { transform: [{ translateX: low * aside }, { translateY: low * LOW_SHIFT }, { scale: 1 - low * (1 - LOW_SCALE) }] };
  });
  const place = (b: typeof POSE) => ({ position: 'absolute' as const, left: b.left * k, top: b.top * k, width: b.width * k, height: b.height * k });
  const round = (x: number, y: number, size: number) => ({ position: 'absolute' as const, left: (x - size / 2) * k, top: (y - size / 2) * k, width: size * k, height: size * k });
  const [textEnd, setTextEnd] = useState(0);
  const sceneTop = full - (BASE_H - CUT) * k;
  const sunY = sun == null ? 322 - 60 * share - 50 * (rise ?? 0) : Math.max(sun, (textEnd + 6 - sceneTop) / k + SUN / 2);
  const size = title.length > 44 ? 21 : title.length > 24 ? 26 : Math.min(36, width * 0.092);
  const small = Math.min(size, 23);
  return (
    <Animated.View style={[styles.sky, { backgroundColor: c.background, backgroundImage: Gradients.skySession[pose === 'win' ? 3 : Math.min(2, Math.floor(share * 3))] }, box]}>
      <View {...{ dataSet: { decor: 'ciel' } }} style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Animated.View style={[styles.scene, { width: BASE_W * k, height: BASE_H * k, bottom: -CUT * k }, scene]}>
          {rise == null && sun == null ? (
            <Image source={require('@/assets/images/ciel/halo.png')} style={round(rack ? 286 : 112, GROUND - 74, GLOW)} />
          ) : (
            <>
              <Image source={require('@/assets/images/ciel/halo.png')} style={round(186, sunY, HALO)} />
              <View style={[round(186, sunY, SUN), { borderRadius: SUN, backgroundColor: c.accent }]} />
            </>
          )}
          <Image source={require('@/assets/images/ciel/seance-decor.png')} fadeDuration={0} style={place(DECOR)} />
          <Image source={IMAGES[pose]} fadeDuration={0} style={place(rack ? POSE_RIGHT : pose === 'win' ? POSE_WIN : POSE)} {...{ dataSet: { pose } }} />
        </Animated.View>
        <View style={[styles.foot, { backgroundColor: c.background }]} />
      </View>
      <View onLayout={(e) => typing || setTextEnd(e.nativeEvent.layout.height)} style={[styles.content, { paddingTop: top + 6 }]}>
        <View style={styles.bar}>
          <BarButton icon="retour" label="Retour" onPress={onBack} />
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          {onMenu ? <BarButton icon="menu" label="Options de la séance" onPress={onMenu} /> : null}
        </View>
        <Text style={styles.sub} numberOfLines={1}>
          {sub}
        </Text>
        {clock ? (
          <Text style={[styles.clock, typing && screen < SMALL_SCREEN && styles.clockSmall, { color: c.text }]} maxFontSizeMultiplier={1.1} accessibilityRole="timer" accessibilityLabel={title}>
            {clock}
          </Text>
        ) : (
          <Text style={[styles.title, { color: c.text, fontSize: typing ? small : size, lineHeight: (typing ? small : size) * 1.2 }, typing && styles.aside]} numberOfLines={2} accessibilityRole="header">
            {title}
          </Text>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sky: { overflow: 'hidden' },
  clip: { overflow: 'hidden' },
  scene: { position: 'absolute', right: 0, transformOrigin: '100% 81.7%' },
  // Le sol finit exactement dans le noir de l'écran.
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2 },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 24 },
  bar: { flexDirection: 'row', alignItems: 'center', height: 48, marginHorizontal: -14 },
  name: { flex: 1, minWidth: 0, fontSize: 16, color: SKY_TEXT },
  sub: { fontSize: 15, lineHeight: 20, color: SKY_TEXT },
  title: { fontFamily: Display.medium, letterSpacing: -0.6, marginTop: 2 },
  // Le bonhomme est à droite : le nom lui laisse la place.
  aside: { maxWidth: '58%' },
  clock: { fontFamily: Display.medium, fontSize: 80, lineHeight: 84, letterSpacing: -3, marginLeft: -3, fontVariant: ['tabular-nums'] },
  clockSmall: { fontSize: 56, lineHeight: 60, letterSpacing: -2, marginLeft: -2 },
});
