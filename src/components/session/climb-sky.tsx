import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, Vibration, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import type { Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { Relief, RELIEF_COLUMNS } from '@/components/relief';
import { Fade, useEased } from '@/components/today/sky';
import { BackButton, Button } from '@/components/ui';
import { Display, Gradients, MaxContentWidth, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { CLIMB_H, CLIMB_W, climbDots, climbFinished, climbLabels, climbPoint, nearestSpot, RELIEF_DAYS, type Climb, type ClimbState, type Point, type SessionRelief } from '@/logic';

const SUN = 26;
const HALO = 88;
const DOT = 8;
const RING = 16;
/** Couleur de la montagne : fond des points à venir. */
const ROCK = '#1D1812';
/** Haut de la zone où glisser le doigt, et distance au-dessus du sentier où un toucher ne compte plus. */
const ZONE_TOP = 104;
const ZONE_BOTTOM = 300;
const ABOVE = 40;
/** Bas de la montagne, tout noir, retiré sous le ciel (lot 48d) ; davantage un jour sans bouton jaune, et encore plus une fois la séance du jour faite (lot 65b3). */
const CUT = 24;
const CUTS = { bouton: CUT, repos: 52, faite: 88 };
/** Le soleil suit le doigt vite, et monte lentement quand une séance est faite. */
const FOLLOW_MS = 160;
const CLIMB_MS = 900;
const TINT_MS = 350;
const NOTCH_MS = 10;
/** Programme fini : le grand soleil se lève derrière le sommet, dans un ciel de plein jour (lot 48c). */
const BIG_SUN = 72;
const BIG_HALO = 240;
const BIG_RISE = 80;
const BIG_MS = 1400;
const DAY_MS = 1200;
const LIGHT = '#F4F2EC';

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
      <View style={[styles.disc, { backgroundColor: ROCK, borderColor: LIGHT, borderWidth: 2 }]} />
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

/** Soleil du bilan : caché sous la crête, il monte quand `up` passe à vrai. Toujours monté, pour que la levée se voie. */
function BigSun({ up, x, y }: { up: boolean; x: number; y: number }) {
  const c = useTheme();
  const rise = useEased(up ? 0 : BIG_RISE, BIG_MS);
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: rise.get() }] }));
  return (
    <Fade value={up ? 1 : 0} duration={500}>
      <Animated.View style={[styles.sun, { left: x, top: y }, move]}>
        <Image source={require('@/assets/images/ciel/halo.png')} style={styles.bigHalo} />
        <View style={[styles.bigDisc, { backgroundColor: c.accent }]} />
      </Animated.View>
    </Fade>
  );
}

/** Montagne du programme : son image, son drapeau, ses points et les noms des semaines. `risen` : le bilan est affiché. */
export function ClimbScene({ climb, width, same, risen }: { climb: Climb; width: number; same: string | null; risen: boolean }) {
  const c = useTheme();
  const kx = width / CLIMB_W;
  const n = climb.sessions.length;
  const top = climbPoint(n, n);
  const now = !climbFinished(climb);
  return (
    <>
      <View {...{ dataSet: { decor: 'ciel' } }} style={[StyleSheet.absoluteFill, styles.clip]}>
        <BigSun up={risen} x={top.x * kx} y={top.y - 4} />
        <Image source={require('@/assets/images/ciel/montagne.png')} resizeMode="stretch" style={{ width, height: CLIMB_H }} />
        <Animated.View style={[styles.mast, { left: top.x * kx - 1, top: top.y - 38, backgroundColor: risen ? ROCK : LIGHT, transitionProperty: 'backgroundColor', transitionDuration: 900 }]} />
        <Image source={require('@/assets/images/ciel/fanion.png')} style={[styles.flag, { left: top.x * kx, top: top.y - 40 }]} />
      </View>
      {climbLabels(climb).map((l) => (
        <Text key={l.week} style={[styles.week, { left: l.x * kx - 4, top: l.y + 14, color: l.now && now ? c.text : '#B0ADA6' }]}>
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
  rest,
  finished,
  back,
  name = 'Séances',
  state,
  count,
  label,
  index,
  onPick,
  follow,
  onFollow,
  title,
  onMenu,
  sub,
  same,
  onSame,
  button,
  room,
}: {
  /** Décor et points, dessinés à part pour ne pas l'être à chaque cran */
  scene: ReactNode;
  /** Places où le doigt peut porter le soleil */
  spots: Point[];
  /** Place du soleil quand rien n'est choisi, et son rang */
  home: Point;
  current: number;
  /** Jour de repos (lot 61) : la séance où est posé le soleil se choisit comme les autres */
  rest: boolean;
  /** Programme fini (lot 48c) : ciel de jour ; à sa place, le petit soleil laisse le grand derrière le sommet */
  finished: boolean;
  /** Écran ouvert par-dessus les onglets : bouton retour, et le nom de ce qu'il montre */
  back?: Href;
  name?: string;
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
  /** Appui long sur le titre : menu de la séance du jour, sans programme (lot 61) */
  onMenu?: () => void;
  sub: string;
  /** Type de séance mis en avant (« les autres Pull A ») */
  same: string | null;
  /** Absent : la séance montrée est la seule de son type */
  onSame?: () => void;
  button: { label: string; accessibilityLabel?: string; onPress: () => void; back?: boolean } | null;
  /** Le ciel se raccourcit selon la journée, jamais selon la séance choisie : la page ne bouge pas sous le doigt. */
  room: keyof typeof CUTS;
}) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const kx = width / CLIMB_W;
  const shown = index ?? current;
  const at = index == null ? home : spots[index];
  const go = (i: number) => {
    if (i !== index && (rest || i !== shown)) onPick(i === current && !rest ? null : i);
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
  const long = title.length > 12;
  const cut = CUTS[room];
  const heading = (
    <Text style={[styles.title, long && styles.titleLong, title.length > 24 && styles.titleLonger, { color: c.text }]} numberOfLines={long ? 2 : 1} accessibilityRole="header">
      {title}
    </Text>
  );

  return (
    <View style={{ height: CLIMB_H + top - cut, overflow: 'hidden', backgroundColor: c.background, backgroundImage: Gradients.skyClimb }}>
      <Fade value={finished ? 1 : 0} duration={DAY_MS} image={Gradients.skyClimbDay} />
      <View style={[styles.scene, { width, bottom: -cut }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {scene}
      </View>
      <View {...{ dataSet: { decor: 'ciel' } }} style={[styles.scene, { width, bottom: -cut }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {index != null && !finished ? <View style={[styles.ring, { left: home.x * kx - RING / 2, top: home.y - RING / 2, borderColor: c.accent }]} /> : null}
        <Fade value={finished && index == null ? 0 : 1} duration={300}>
          <Sun x={at.x * kx} y={at.y} look={state} follow={follow} />
        </Fade>
      </View>
      {room === 'faite' ? <View {...{ dataSet: { decor: 'ciel' } }} pointerEvents="none" style={[styles.fade, { backgroundImage: 'linear-gradient(180deg, rgba(11,11,12,0) 0%, #0B0B0C 100%)' }]} /> : null}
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
        <View style={styles.bar} pointerEvents={back ? 'box-none' : 'none'}>
          {back ? <BackButton fallback={back} /> : null}
          <Text style={[styles.barText, styles.name, finished && styles.day]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={[styles.barText, styles.num, finished && styles.day]}>{count}</Text>
        </View>
        <Text style={[styles.sub, finished && styles.day]} numberOfLines={2}>
          {sub}
        </Text>
        <View style={styles.titleRow} pointerEvents="box-none">
          {onMenu ? (
            <Pressable onLongPress={onMenu} accessibilityRole="button" accessibilityLabel={title} accessibilityHint="Appui long : déplacer, modifier, supprimer" style={({ pressed }) => [styles.titlePress, pressed && styles.pressed]}>
              {heading}
            </Pressable>
          ) : (
            heading
          )}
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
            <Pressable onPress={button.onPress} accessibilityRole="button" style={({ pressed }) => [styles.back, room === 'faite' && styles.backLow, pressed && styles.pressed]}>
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
  scene: { position: 'absolute', left: 0, height: CLIMB_H, overflow: 'hidden' },
  sun: { position: 'absolute', left: 0, top: 0, width: 0, height: 0 },
  disc: { position: 'absolute', left: -SUN / 2, top: -SUN / 2, width: SUN, height: SUN, borderRadius: SUN / 2 },
  halo: { position: 'absolute', left: -HALO / 2, top: -HALO / 2, width: HALO, height: HALO },
  bigDisc: { position: 'absolute', left: -BIG_SUN / 2, top: -BIG_SUN / 2, width: BIG_SUN, height: BIG_SUN, borderRadius: BIG_SUN / 2 },
  bigHalo: { position: 'absolute', left: -BIG_HALO / 2, top: -BIG_HALO / 2, width: BIG_HALO, height: BIG_HALO },
  mast: { position: 'absolute', width: 2, height: 39, borderRadius: 1 },
  flag: { position: 'absolute', width: 26, height: 22 },
  dot: { position: 'absolute', width: DOT, height: DOT, borderRadius: DOT / 2 },
  ring: { position: 'absolute', width: RING, height: RING, borderRadius: RING / 2, borderWidth: 2, backgroundColor: ROCK },
  since: { left: 14, top: 275, color: '#B0ADA6' },
  now: { right: 14, top: 275, color: '#B0ADA6' },
  foot: { position: 'absolute', left: 0, right: 0, bottom: CUT, height: 72 },
  // Coupée plus haut que son noir, la montagne s'y fond.
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 16 },
  week: { position: 'absolute', fontFamily: Display.regular, fontSize: 13, lineHeight: 17 },
  zone: { position: 'absolute', left: 0, right: 0, height: ZONE_BOTTOM - ZONE_TOP },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 24 },
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, minHeight: 44, marginTop: 14 },
  name: { flex: 1, minWidth: 0 },
  day: { color: LIGHT },
  barText: { fontSize: 16, color: '#D5D1C7' },
  num: { fontVariant: ['tabular-nums'] },
  sub: { fontSize: 15, lineHeight: 20, color: '#D5D1C7', marginTop: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '82%' },
  title: { flexShrink: 1, fontFamily: Display.medium, fontSize: 40, lineHeight: 52, marginTop: -3, letterSpacing: -0.8 },
  titlePress: { flexShrink: 1, minHeight: 44, justifyContent: 'center' },
  titleLong: { fontSize: 26, lineHeight: 34, marginTop: 0, letterSpacing: -0.3 },
  titleLonger: { fontSize: 22, lineHeight: 29 },
  same: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  button: { position: 'absolute', left: 0, right: 0, bottom: 4 },
  buttonIn: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 24 },
  go: { minHeight: 52, borderRadius: Radius.big },
  back: { minHeight: 44, alignSelf: 'center', paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  // Ciel raccourci : tout en bas, à l'écart des noms des semaines (lot 65b3).
  backLow: { justifyContent: 'flex-end' },
  backText: { fontSize: 16 },
  pressed: { opacity: 0.6 },
});
