import { useEffect, useRef } from 'react';
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, Vibration, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { Fade, useEased } from '@/components/today/sky';
import { Button } from '@/components/ui';
import { Display, Gradients, MaxContentWidth, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { CLIMB_H, CLIMB_W, climbDots, climbLabels, climbNearest, climbPoint, type Climb, type ClimbState } from '@/logic';

const SUN = 26;
const HALO = 88;
const DOT = 8;
const RING = 16;
/** Couleur de la montagne : fond des points à venir. */
const ROCK = '#1D1812';
/** Haut de la zone où glisser le doigt, et distance au-dessus du sentier où un toucher ne compte plus. */
const ZONE_TOP = 104;
const ZONE_BOTTOM = 312;
const ABOVE = 40;
/** Le soleil suit le doigt vite, et monte lentement quand une séance est faite. */
const FOLLOW_MS = 160;
const CLIMB_MS = 900;
const TINT_MS = 350;
const NOTCH_MS = 10;

/** Soleil jaune (faite, ou séance en cours), rouge clair (échec) ou contour (à venir). Posé dans le décor, muet. */
function Sun({ x, y, look, follow }: { x: number; y: number; look: ClimbState; follow: boolean }) {
  const c = useTheme();
  const ms = follow ? FOLLOW_MS : CLIMB_MS;
  const [sx, sy] = [useEased(x, ms), useEased(y, ms)];
  const move = useAnimatedStyle(() => ({ transform: [{ translateX: sx.get() }, { translateY: sy.get() }] }));
  const halo = (tint?: string) => <Image source={require('@/assets/images/ciel/halo.png')} tintColor={tint} style={styles.halo} />;
  return (
    <Animated.View style={[styles.sun, move]}>
      <Fade value={look === 'faite' ? 1 : look === 'avenir' ? 0.35 : 0} duration={TINT_MS}>{halo()}</Fade>
      <Fade value={look === 'echec' ? 1 : 0} duration={TINT_MS}>{halo(c.miss)}</Fade>
      <View style={[styles.disc, { backgroundColor: ROCK, borderColor: '#F4F2EC', borderWidth: 2 }]} />
      <Fade value={look === 'faite' ? 1 : 0} duration={TINT_MS}>
        <View style={[styles.disc, { backgroundColor: c.accent }]} />
      </Fade>
      <Fade value={look === 'echec' ? 1 : 0} duration={TINT_MS}>
        <View style={[styles.disc, { backgroundColor: c.miss }]} />
      </Fade>
    </Animated.View>
  );
}

/** Points et noms des semaines : à part, pour ne pas être redessinés pendant que le doigt glisse. */
function Trail({ climb, width, same }: { climb: Climb; width: number; same: string | null }) {
  const c = useTheme();
  const kx = width / CLIMB_W;
  return (
    <>
      {climbLabels(climb).map((l) => (
        <Text key={l.week} style={[styles.week, { left: l.x * kx - 4, top: l.y + 14, color: l.now ? c.text : '#B0ADA6' }]}>
          {`S${l.week}`}
        </Text>
      ))}
      {climbDots(climb, same).map((d) => {
        const on = !!same && d.index != null && climb.sessions[d.index].type === same;
        return (
          <Animated.View
            key={d.key}
            style={[
              styles.dot,
              { left: d.x * kx - DOT / 2, top: d.y - DOT / 2 },
              d.state === 'avenir' ? { backgroundColor: ROCK, borderWidth: 1.5, borderColor: '#8A857A' } : { backgroundColor: d.state === 'echec' ? c.miss : c.accent },
              { opacity: same && !on ? 0.4 : 1, transform: [{ scale: on ? 1.5 : 1 }], transitionProperty: ['opacity', 'transform'], transitionDuration: 450 },
            ]}
          />
        );
      })}
    </>
  );
}

/**
 * Ciel de l'onglet Séances (lot 48a) : le programme en montagne, un point par séance du début au drapeau. Glisser le
 * doigt sous le sentier (ou toucher) porte le soleil de séance en séance ; rien d'autre que lui et le titre ne change
 * pendant le geste. `index` : séance choisie, null = le soleil est à sa place.
 */
export function ClimbSky({
  climb,
  index,
  onPick,
  follow,
  onFollow,
  title,
  sub,
  same,
  onSame,
  button,
}: {
  climb: Climb;
  index: number | null;
  onPick: (i: number | null) => void;
  /** Le doigt glisse en ce moment */
  follow: boolean;
  onFollow: (on: boolean) => void;
  title: string;
  sub: string;
  /** Type de séance mis en avant (« les autres Pull A ») */
  same: string | null;
  /** Absent : la séance montrée est la seule de son type */
  onSame?: () => void;
  button: { label: string; accessibilityLabel?: string; onPress: () => void; back?: boolean } | null;
}) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const n = climb.sessions.length;
  const kx = width / CLIMB_W;
  const shown = index ?? climb.current;
  const at = climbPoint(shown, n);
  const home = climbPoint(climb.current, n);
  const go = (i: number) => {
    if (i !== shown) onPick(i === climb.current ? null : i);
  };
  // Une vibration par cran affiché, pas par mouvement du doigt : plusieurs arrivent avant que l'écran soit redessiné.
  // « Revenir à aujourd'hui » (soleil remis à sa place sans le doigt) ne vibre pas.
  const felt = useRef(index);
  useEffect(() => {
    if (felt.current === index) return;
    felt.current = index;
    if (index != null || follow) Vibration.vibrate(NOTCH_MS);
  }, [index, follow]);
  /** Au-dessus du sentier (le titre, le ciel) : un geste commencé là ne compte pas. */
  const above = (x: number, y: number) => y + ZONE_TOP < climbPoint(climbNearest(x / kx, n), n).y - ABOVE;
  const counts = (e: { x: number; y: number; translationX: number; translationY: number }) => !above(e.x - e.translationX, e.y - e.translationY);
  // De côté : le soleil suit le doigt ; de haut en bas : la page défile. Exclusive : relâcher un glisser n'est pas un toucher.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-6, 6])
    .failOffsetY([-14, 14])
    .onStart((e) => onFollow(counts(e)))
    .onUpdate((e) => {
      if (counts(e)) go(climbNearest(e.x / kx, n));
    })
    .onFinalize(() => onFollow(false));
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => {
      if (!above(e.x, e.y)) go(climbNearest(e.x / kx, n));
    });
  const step = (by: number) => go(Math.min(n - 1, Math.max(0, shown + by)));
  const count = `séance ${Math.min(shown + 1, n)} sur ${n}`;
  const long = title.length > 15;

  return (
    <View style={{ height: CLIMB_H + top, backgroundColor: c.background, backgroundImage: Gradients.skyClimb }}>
      <View {...{ dataSet: { decor: 'ciel' } }} style={[styles.scene, { width }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Image source={require('@/assets/images/ciel/montagne.png')} resizeMode="stretch" style={{ width, height: CLIMB_H }} />
      </View>
      <View style={[styles.scene, { width }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Trail climb={climb} width={width} same={same} />
      </View>
      <View {...{ dataSet: { decor: 'ciel' } }} style={[styles.scene, { width }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {index != null ? <View style={[styles.ring, { left: home.x * kx - RING / 2, top: home.y - RING / 2, borderColor: c.accent }]} /> : null}
        <Sun x={at.x * kx} y={at.y} look={index == null ? 'faite' : climb.sessions[index].state} follow={follow} />
      </View>
      <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`Ton programme : ${count}, ${title}, ${sub}`}
          accessibilityHint="Glisse sous le sentier pour voir une autre séance"
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
          style={[styles.zone, { top: top + ZONE_TOP }]}
        />
      </GestureDetector>
      <View style={[styles.content, { paddingTop: top }]} pointerEvents="box-none">
        <View style={styles.bar} pointerEvents="none">
          <Text style={styles.barText}>Séances</Text>
          <Text style={[styles.barText, styles.num]}>{count}</Text>
        </View>
        <Text style={styles.sub} numberOfLines={2}>
          {sub}
        </Text>
        <View style={styles.titleRow} pointerEvents="box-none">
          <Text style={[styles.title, long && styles.titleLong, title.length > 24 && styles.titleLonger, { color: c.text }]} numberOfLines={long ? 2 : 1} accessibilityRole="header">
            {title}
          </Text>
          {onSame ? (
            <Pressable onPress={onSame} accessibilityRole="button" accessibilityState={{ selected: !!same }} accessibilityLabel={`Montrer les autres ${title}`} style={({ pressed }) => [styles.same, pressed && styles.pressed]}>
              <LineIcon name="points" size={21} color={same ? c.accent : '#D5D1C7'} />
            </Pressable>
          ) : null}
        </View>
      </View>
      {button ? (
        <View style={styles.button} pointerEvents="box-none">
          <View style={styles.buttonIn} pointerEvents="box-none">
          {button.back ? (
            <Pressable onPress={button.onPress} accessibilityRole="button" style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
              <Text style={[styles.backText, { color: c.text }]}>{button.label}</Text>
            </Pressable>
          ) : (
            <Button label={button.label} accessibilityLabel={button.accessibilityLabel} onPress={button.onPress} style={styles.go} />
          )}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { position: 'absolute', left: 0, bottom: 0, height: CLIMB_H },
  sun: { position: 'absolute', left: 0, top: 0, width: 0, height: 0 },
  disc: { position: 'absolute', left: -SUN / 2, top: -SUN / 2, width: SUN, height: SUN, borderRadius: SUN / 2 },
  halo: { position: 'absolute', left: -HALO / 2, top: -HALO / 2, width: HALO, height: HALO },
  dot: { position: 'absolute', width: DOT, height: DOT, borderRadius: DOT / 2 },
  ring: { position: 'absolute', width: RING, height: RING, borderRadius: RING / 2, borderWidth: 2, backgroundColor: ROCK },
  week: { position: 'absolute', fontFamily: Display.regular, fontSize: 13, lineHeight: 17 },
  zone: { position: 'absolute', left: 0, right: 0, height: ZONE_BOTTOM - ZONE_TOP },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 24 },
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44, marginTop: 14 },
  barText: { fontSize: 16, color: '#D5D1C7' },
  num: { fontVariant: ['tabular-nums'] },
  sub: { fontSize: 15, lineHeight: 20, color: '#D5D1C7', marginTop: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '82%' },
  title: { flexShrink: 1, fontFamily: Display.medium, fontSize: 40, lineHeight: 52, marginTop: -3, letterSpacing: -0.8 },
  titleLong: { fontSize: 26, lineHeight: 34, marginTop: 0, letterSpacing: -0.3 },
  titleLonger: { fontSize: 22, lineHeight: 29 },
  same: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  button: { position: 'absolute', left: 0, right: 0, bottom: 16 },
  buttonIn: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 24 },
  go: { minHeight: 52, borderRadius: Radius.big },
  back: { minHeight: 52, borderRadius: Radius.big, backgroundColor: '#45464C', alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 17, fontWeight: '600' },
  pressed: { opacity: 0.6 },
});
