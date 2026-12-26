import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, Vibration, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { Relief, RELIEF_COLUMNS } from '@/components/relief';
import { Fade, useEased } from '@/components/today/sky';
import { Button } from '@/components/ui';
import { Display, Gradients, MaxContentWidth, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { CLIMB_H, CLIMB_W, climbDots, climbLabels, nearestSpot, RELIEF_DAYS, type Climb, type ClimbState, type Point, type SessionRelief } from '@/logic';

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

/** Un point du sentier ; `on` : du type mis en avant, `faded` : les autres. */
function Dot({ x, y, state, on, faded }: { x: number; y: number; state: ClimbState; on: boolean; faded: boolean }) {
  const c = useTheme();
  return (
    <Animated.View
      style={[
        styles.dot,
        { left: x - DOT / 2, top: y - DOT / 2 },
        state === 'avenir' ? { backgroundColor: ROCK, borderWidth: 1.5, borderColor: '#8A857A' } : { backgroundColor: state === 'echec' ? c.miss : c.accent },
        { opacity: faded ? 0.4 : 1, transform: [{ scale: on ? 1.5 : 1 }], transitionProperty: ['opacity', 'transform'], transitionDuration: 450 },
      ]}
    />
  );
}

/** Montagne du programme : son image, ses points et les noms des semaines. */
export function ClimbScene({ climb, width, same }: { climb: Climb; width: number; same: string | null }) {
  const c = useTheme();
  const kx = width / CLIMB_W;
  return (
    <>
      <View {...{ dataSet: { decor: 'ciel' } }}>
        <Image source={require('@/assets/images/ciel/montagne.png')} resizeMode="stretch" style={{ width, height: CLIMB_H }} />
      </View>
      {climbLabels(climb).map((l) => (
        <Text key={l.week} style={[styles.week, { left: l.x * kx - 4, top: l.y + 14, color: l.now ? c.text : '#B0ADA6' }]}>
          {`S${l.week}`}
        </Text>
      ))}
      {climbDots(climb, same).map((d) => {
        const on = !!same && d.index != null && climb.sessions[d.index].type === same;
        return <Dot key={d.key} x={d.x * kx} y={d.y} state={d.state} on={on} faded={!!same && !on} />;
      })}
    </>
  );
}

/** Sans programme (lot 48b) : les 30 derniers jours en relief, un point par séance faite. */
export function ReliefScene({ relief, width, same }: { relief: SessionRelief; width: number; same: string | null }) {
  const kx = width / CLIMB_W;
  const heights = useMemo(() => Array.from({ length: RELIEF_COLUMNS + 1 }, (_, i) => CLIMB_H - relief.ground((i / RELIEF_COLUMNS) * CLIMB_W)), [relief]);
  return (
    <>
      <View {...{ dataSet: { decor: 'ciel' } }} style={[StyleSheet.absoluteFill, styles.clip]}>
        <Relief heights={heights} width={width} fill={ROCK} line="#6B6354" lineWidth={1.5} />
        <View style={[styles.foot, { backgroundImage: 'linear-gradient(180deg, rgba(11,11,12,0) 0%, #0B0B0C 100%)' }]} />
      </View>
      <Text style={[styles.week, styles.since]}>{`il y a ${RELIEF_DAYS} jours`}</Text>
      <Text style={[styles.week, styles.now]}>aujourd’hui</Text>
      {relief.sessions.map((s, i) => (
        <Dot key={s.slot.id} x={relief.spots[i].x * kx} y={relief.spots[i].y} state={s.state} on={s.type === same} faded={!!same && s.type !== same} />
      ))}
    </>
  );
}

/**
 * Ciel de l'onglet Séances : le programme en montagne (lot 48a), ou les 30 derniers jours en relief (lot 48b). Glisser
 * le doigt sous le sentier (ou toucher) porte le soleil de séance en séance ; rien d'autre que lui et le titre ne change
 * pendant le geste. `index` : place choisie, null = le soleil est à la sienne.
 */
export function ClimbSky({
  scene,
  spots,
  home,
  current,
  state,
  count,
  label,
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
  /** Décor et points, dessinés à part pour ne pas l'être à chaque cran */
  scene: ReactNode;
  /** Places où le doigt peut porter le soleil */
  spots: Point[];
  /** Place du soleil quand rien n'est choisi, et son rang */
  home: Point;
  current: number;
  /** État de la séance choisie */
  state: ClimbState;
  /** En haut à droite : « séance 15 sur 24 » */
  count: string;
  /** Début du nom lu par le lecteur d'écran */
  label: string;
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
  const kx = width / CLIMB_W;
  const shown = index ?? current;
  const at = index == null ? home : spots[index];
  const go = (i: number) => {
    if (i !== shown) onPick(i === current ? null : i);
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
  const above = (x: number, y: number) => y + ZONE_TOP < spots[nearestSpot(x / kx, spots)].y - ABOVE;
  const counts = (e: { x: number; y: number; translationX: number; translationY: number }) => !above(e.x - e.translationX, e.y - e.translationY);
  // De côté : le soleil suit le doigt ; de haut en bas : la page défile. Exclusive : relâcher un glisser n'est pas un toucher.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-6, 6])
    .failOffsetY([-14, 14])
    .onStart((e) => onFollow(counts(e)))
    .onUpdate((e) => {
      if (counts(e)) go(nearestSpot(e.x / kx, spots));
    })
    .onFinalize(() => onFollow(false));
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => {
      if (!above(e.x, e.y)) go(nearestSpot(e.x / kx, spots));
    });
  const step = (by: number) => go(Math.min(spots.length - 1, Math.max(0, shown + by)));
  const long = title.length > 13;

  return (
    <View style={{ height: CLIMB_H + top, backgroundColor: c.background, backgroundImage: Gradients.skyClimb }}>
      <View style={[styles.scene, { width }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {scene}
      </View>
      <View {...{ dataSet: { decor: 'ciel' } }} style={[styles.scene, { width }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {index != null ? <View style={[styles.ring, { left: home.x * kx - RING / 2, top: home.y - RING / 2, borderColor: c.accent }]} /> : null}
        <Sun x={at.x * kx} y={at.y} look={index == null ? 'faite' : state} follow={follow} />
      </View>
      <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
        <View
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={`${label} : ${count}, ${title}, ${sub}`}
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
  clip: { overflow: 'hidden' },
  scene: { position: 'absolute', left: 0, bottom: 0, height: CLIMB_H, overflow: 'hidden' },
  sun: { position: 'absolute', left: 0, top: 0, width: 0, height: 0 },
  disc: { position: 'absolute', left: -SUN / 2, top: -SUN / 2, width: SUN, height: SUN, borderRadius: SUN / 2 },
  halo: { position: 'absolute', left: -HALO / 2, top: -HALO / 2, width: HALO, height: HALO },
  dot: { position: 'absolute', width: DOT, height: DOT, borderRadius: DOT / 2 },
  ring: { position: 'absolute', width: RING, height: RING, borderRadius: RING / 2, borderWidth: 2, backgroundColor: ROCK },
  since: { left: 14, top: 281, color: '#B0ADA6' },
  now: { right: 14, top: 281, color: '#B0ADA6' },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 72 },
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
