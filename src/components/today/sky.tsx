import { useEffect, type ReactNode } from 'react';
import { Image, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Display, Gradients, MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { SkyState } from '@/logic';

/** Hauteur du ciel sous la barre d'état du téléphone. */
export const SKY_HEIGHT = 326;
/** Bas des collines, tout noir, retiré sous Aujourd'hui (lot 51) : la première ligne se rapproche, à la même place avec ou sans bouton. */
const CUT = 36;
/** Espace de la maquette : 400 de large, 392 de haut, posé sur le bas du ciel. */
const BASE_W = 400;
const BASE_H = 392;
const HILLS_TOP = 252;
const SUN = 92;
const HALO = 300;
/** Bas de l'en-tête (6 + 44) et marge au-dessus du titre ; puis petite ligne (20) et titre sur deux lignes (68). */
const TITLE_TOP = 54;
const TITLE_H = 88;
/**
 * Étoiles : place en largeur (sur 400), distance sous le plus long des titres (px), rayon. La date, les boutons du haut et
 * le titre changent chaque jour : aucune étoile à leur hauteur (lot 51b). Le milieu est à la lune.
 */
const STARS: [number, number, number][] = [
  [26, 18, 1],
  [62, 34, 1.2],
  [98, 9, 0.9],
  [134, 26, 0.8],
  [270, 11, 1],
  [302, 36, 1.2],
  [340, 19, 1],
  [376, 7, 1.3],
];

/** Suit `to` en douceur ; aussitôt si Android demande de réduire les animations (réglage suivi par `withTiming`). */
export function useEased(to: number, duration = 900): SharedValue<number> {
  const v = useSharedValue(to);
  useEffect(() => {
    v.set(withTiming(to, { duration, easing: Easing.out(Easing.cubic) }));
  }, [to, duration, v]);
  return v;
}

export function Fade({ value, duration, children, image }: { value: number; duration?: number; children?: ReactNode; image?: string }) {
  const v = useEased(value, duration);
  const style = useAnimatedStyle(() => ({ opacity: v.get() }));
  return <Animated.View style={[StyleSheet.absoluteFill, image ? { backgroundImage: image } : null, style]}>{children}</Animated.View>;
}

/**
 * Ciel d'Aujourd'hui (lot 44b) : dégradés, soleil ou lune, collines en image, puis l'en-tête (`bar`), l'action du
 * moment en grand et le bouton en bas. Tout ce qui bouge n'est que déplacement ou transparence (aucun calcul de mise
 * en page pendant l'animation), pour rester fluide sur le téléphone.
 */
export function Sky({ state, bar, children, button }: { state: SkyState; bar: ReactNode; children: ReactNode; button?: ReactNode }) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const height = SKY_HEIGHT + top;
  const k = Math.min(width / BASE_W, 1.1);
  const starsTop = top + TITLE_TOP + TITLE_H * Math.max(1, fontScale);
  const x = useEased(state.side);
  const y = useEased(state.y);
  const disc = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() * (width / 2 - 22 * k) }, { translateY: height - (BASE_H - y.get()) * k }],
  }));
  return (
    <View style={[styles.sky, { height: height - CUT, backgroundColor: c.background }]}>
      {/* Décor : muet pour un lecteur d'écran ; il dépasse exprès du cadre (soleil au bord), le contrôle visuel l'ignore. */}
      <View {...{ dataSet: { decor: 'ciel' } }} style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[StyleSheet.absoluteFill, { backgroundImage: Gradients.skyDawn }]} />
        <Fade value={state.glow} image={Gradients.skyGlow} />
        <Fade value={state.light} image={Gradients.skyDay} />
        <Fade value={state.night} image={Gradients.skyNight} />
        <Fade value={state.stars}>
          {STARS.map(([sx, sy, r]) => (
            <View key={sx} style={[styles.star, { left: (sx / BASE_W) * width - r, top: starsTop + sy - r, width: r * 2, height: r * 2, borderRadius: r }]} />
          ))}
        </Fade>
        <Animated.View style={[styles.disc, { left: width / 2 }, disc]}>
          <Fade value={state.moon ? 0.12 : 1}>
            <Image source={require('@/assets/images/ciel/halo.png')} style={{ position: 'absolute', width: HALO * k, height: HALO * k, left: (-HALO * k) / 2, top: (-HALO * k) / 2 }} />
          </Fade>
          <Fade value={state.moon ? 0 : 1}>
            <View style={{ position: 'absolute', width: SUN * k, height: SUN * k, left: (-SUN * k) / 2, top: (-SUN * k) / 2, borderRadius: SUN * k, backgroundColor: c.accent }} />
          </Fade>
          <Fade value={state.moon ? 1 : 0}>
            <Image source={require('@/assets/images/ciel/lune.png')} style={{ position: 'absolute', width: SUN * k, height: SUN * k, left: (-SUN * k) / 2, top: (-SUN * k) / 2 }} />
          </Fade>
        </Animated.View>
        <Image source={require('@/assets/images/ciel/collines.png')} resizeMode="stretch" style={{ position: 'absolute', left: 0, bottom: -CUT, width, height: (BASE_H - HILLS_TOP) * k }} />
      </View>
      <View style={[styles.content, { paddingTop: top }]}>
        {bar}
        <View style={styles.now}>{children}</View>
        {button ? <View style={styles.button}>{button}</View> : null}
      </View>
    </View>
  );
}

/** Bandeau de la fiche d'un bloc (lot 55a) : les couleurs du ciel du moment et les collines, sans soleil, lune ni étoiles. */
export function SkyBand({ state }: { state: SkyState }) {
  const layer = (image: string, opacity: number) => <View style={[StyleSheet.absoluteFill, { backgroundImage: image, opacity }]} />;
  return (
    <View {...{ dataSet: { decor: 'ciel' } }} style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {layer(Gradients.skyDawn, 1)}
      {layer(Gradients.skyGlow, state.glow)}
      {layer(Gradients.skyDay, state.light)}
      {layer(Gradients.skyNight, state.night)}
      <Image source={require('@/assets/images/ciel/collines.png')} resizeMode="stretch" style={styles.bandHills} />
      {/* Le bas des collines n'est pas tout à fait le noir de l'appli : fondu, sinon une ligne se voit. */}
      <View style={styles.bandFade} />
    </View>
  );
}

/** Titre du ciel : plus petit quand il est long, pour tenir sur deux lignes au-dessus du soleil. */
export function SkyTitle({ sub, title }: { sub: string; title: string }) {
  const c = useTheme();
  const long = title.length > 15;
  return (
    <>
      <Text style={styles.sub} numberOfLines={1}>
        {sub}
      </Text>
      <Text style={[styles.title, long && styles.titleLong, { color: c.text }]} numberOfLines={long ? 2 : 1} accessibilityRole="header">
        {title}
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  sky: { width: '100%' },
  clip: { overflow: 'hidden' },
  bandHills: { position: 'absolute', left: 0, bottom: -22, width: '100%', height: 98 },
  bandFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 24, backgroundImage: 'linear-gradient(180deg, rgba(11,11,12,0) 0%, #0B0B0C 80%)' },
  star: { position: 'absolute', backgroundColor: '#F4F2EC' },
  disc: { position: 'absolute', top: 0, width: 0, height: 0 },
  content: { flex: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 24 },
  now: { marginTop: 4 },
  sub: { fontSize: 15, lineHeight: 20, color: '#D5D1C7' },
  title: { fontFamily: Display.medium, fontSize: 40, lineHeight: 52, marginTop: -3, letterSpacing: -0.8 },
  titleLong: { fontSize: 26, lineHeight: 34, marginTop: 0, letterSpacing: -0.3 },
  button: { position: 'absolute', left: 24, right: 24, bottom: 8 },
});
