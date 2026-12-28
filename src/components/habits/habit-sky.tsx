import { router, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolateColor, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { Fade, useEased } from '@/components/today/sky';
import { Display, Gradients, MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ANCHOR_DAYS, labelAt, pathPoint, pathShare, pathTitle, plural, rampLabels, shortHabitName, stageAt, type DayCount, type HabitTrack } from '@/logic';

/** Hauteurs de la maquette (docs/maquettes/lot-56-habitudes.html) */
const HEIGHT = 350;
const HILLS = 112;
const SUN = 34;
/** Semaine : à 0 jour, seul le haut du soleil dépasse de la colline ; il monte ensuite de `SUN_RISE`. */
const SUN_LOW = 58;
const SUN_RISE = 84;
const SUN_HALO = 120;
/** Orange sombre près de l'horizon, puis de plus en plus jaune : jamais la couleur du ciel derrière lui. */
const SUN_STEPS = [0, 0.4, 0.6, 1];
const SUN_COLORS = ['#9A3C0A', '#B4490C', '#F2B32F', '#FFD23F'];
/** Cadre du chemin : 400 × 200, posé à 14 du bas du ciel. */
const PATH_W = 400;
const PATH_H = 200;
const PATH_BOTTOM = 14;
/** Place gardée au-dessus du chemin pour la lueur du soleil. */
const PATH_UP = 60;
const BIG_SUN = 50;
const HALO = 192;
/** Le randonneur s'arrête un peu avant le sommet, à côté du drapeau. */
const LAST_STEP = 0.93;
const STEP_MS = 900;
/** Distance du doigt sur la colline pour passer à l'habitude voisine. */
const SWIPE = 50;
const SKY_TEXT = '#D5D1C7';
/** Rouge des échecs, éclairci pour rester lisible sur le ciel. */
const SKY_MISS = '#FFA592';
const SLOPE = '#1D1812';

type Arrow = { label: string; onPress?: () => void };

/** Retour, « Habitudes », la période entre deux flèches, et « ··· » (`menu`) sur la page d'une habitude. */
function Bar({ back, period, before, after, menu }: { back: Href; period: string; before: Arrow; after: Arrow; menu?: { label: string; onPress: () => void } }) {
  const c = useTheme();
  const arrow = ({ label, onPress }: Arrow, icon: 'gauche' | 'droite') => (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !onPress }} style={({ pressed }) => [styles.hit, pressed && styles.pressed]}>
      <LineIcon name={icon} size={20} color={onPress ? SKY_TEXT : '#7C7568'} />
    </Pressable>
  );
  return (
    <View style={styles.bar}>
      <Pressable onPress={() => (router.canGoBack() ? router.back() : router.navigate(back))} accessibilityRole="button" accessibilityLabel="Retour" style={({ pressed }) => [styles.hit, pressed && styles.pressed]}>
        <LineIcon name="retour" size={20} color={SKY_TEXT} />
      </Pressable>
      <Text style={[styles.screen, { color: c.text }]}>Habitudes</Text>
      {arrow(before, 'gauche')}
      <Text style={styles.period}>{period}</Text>
      {arrow(after, 'droite')}
      {menu ? (
        <Pressable onPress={menu.onPress} accessibilityRole="button" accessibilityLabel={menu.label} style={({ pressed }) => [styles.hit, pressed && styles.pressed]}>
          <LineIcon name="suite" size={22} color={SKY_TEXT} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Une petite ligne, le nombre de jours en grand, puis ce qui manque. */
function Title({ sub, title, children }: { sub: string; title: string; children?: ReactNode }) {
  const c = useTheme();
  const { width } = useWindowDimensions();
  const size = Math.min(42, (width - 48) / (title.length * 0.56));
  return (
    <View style={styles.now} accessibilityLiveRegion="polite">
      <Text style={styles.sub} numberOfLines={2}>
        {sub}
      </Text>
      <Text style={[styles.title, { color: c.text, fontSize: size }]} accessibilityRole="header">
        {title}
      </Text>
      {children ? <Text style={styles.facts}>{children}</Text> : null}
    </View>
  );
}

/** « 3 échecs, 2 pas notés », ou « visé 4 par semaine » à la place des jours pas notés. */
function Missing({ count, perWeek }: { count: DayCount; perWeek: number }) {
  const rest = perWeek < 7 ? `visé ${perWeek} par semaine` : count.blank ? plural(count.blank, 'pas noté', 'pas notés') : '';
  return (
    <>
      {count.failed ? <Text style={{ color: SKY_MISS }}>{plural(count.failed, 'échec')}</Text> : null}
      {count.failed && rest ? ', ' : ''}
      {rest}
    </>
  );
}

const Muet = ({ children, style }: { children: ReactNode; style?: ViewStyle }) => (
  <View {...{ dataSet: { decor: 'ciel' } }} style={[StyleSheet.absoluteFill, styles.clip, style]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    {children}
  </View>
);

/** Les habitudes côte à côte ; une rangée trop longue glisse de côté, les noms ne se touchent jamais. */
function Columns({ children }: { children: ReactNode }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.columns} {...({ dataSet: { defile: 'lateral' } } as object)}>
      {children}
    </ScrollView>
  );
}

/**
 * Semaine : un soleil par habitude, d'autant plus haut que son objectif est tenu. `gap` : jours sans l'habitude `low`, si
 * une quotidienne n'est pas faite depuis 2 jours ; `labels` : noms avec palier et moment ; `anchored` : il reste des ancrées.
 */
export function HabitsWeekSky({ tracks, labels, counts, levels, low, gap, anchored, dense, onOpen, ...bar }: { tracks: HabitTrack[]; labels: string[]; counts: DayCount[]; levels: (number | null)[]; low: number; gap: number; anchored: boolean; dense: boolean; onOpen: (t: HabitTrack) => void; period: string; before: Arrow; after: Arrow }) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  const n = counts[low];
  const [centers, setCenters] = useState<Record<string, number>>({});
  return (
    <View style={{ height: HEIGHT + top, backgroundColor: c.background, backgroundImage: Gradients.skyHabits }}>
      <View style={styles.suns}>
        <Columns>
          {/* Les soleils se lèvent derrière les collines, les noms restent devant : d'où deux couches, à la même place. */}
          <Muet>
            {tracks.map((t, i) => (levels[i] == null || centers[t.habit.id] == null ? null : <SunUp key={t.habit.id} level={levels[i]} x={centers[t.habit.id]} />))}
            <Image source={require('@/assets/images/ciel/habitudes-fond.png')} resizeMode="stretch" style={styles.hills} />
            <Image source={require('@/assets/images/ciel/habitudes-avant.png')} resizeMode="stretch" style={styles.hills} />
          </Muet>
          {tracks.map((t, i) => (
            <Pressable
              key={t.habit.id}
              onPress={() => onOpen(t)}
              onLayout={({ nativeEvent: { layout } }) => setCenters((was) => ({ ...was, [t.habit.id]: layout.x + layout.width / 2 }))}
              accessibilityRole="button"
              accessibilityLabel={`${t.habit.name}. Ouvrir`}
              style={({ pressed }) => [styles.column, pressed && styles.pressed]}>
              <Text style={[styles.name, dense && styles.nameDense, { backgroundColor: c.background, color: levels[i] == null ? c.off : c.textSecondary }]}>{shortHabitName(t.habit.name)}</Text>
            </Pressable>
          ))}
        </Columns>
      </View>
      <View style={[styles.content, { paddingTop: top }]} pointerEvents="box-none">
        <Bar back="/analyse" {...bar} />
        {gap ? (
          <Title sub={labels[low]} title={`${gap} jours sans`}>
            Aujourd’hui, tu la fais.
          </Title>
        ) : n ? (
          <Title sub={`La moins faite\u00a0: ${labels[low]}`} title={`${plural(n.held, 'jour')} sur ${n.goal}`}>
            <Missing count={n} perWeek={tracks[low].habit.perWeek} />
          </Title>
        ) : (
          <Title sub={anchored ? 'Rien d’autre à suivre' : 'Rien à suivre pour l’instant'} title={anchored ? 'Toutes ancrées' : 'Aucune habitude'} />
        )}
      </View>
    </View>
  );
}

/** Un soleil, d'autant plus haut, jaune et lumineux que l'objectif est tenu. */
function SunUp({ level, x }: { level: number; x: number }) {
  const at = useEased(level);
  const move = useAnimatedStyle(() => ({ transform: [{ translateY: -at.get() * SUN_RISE }] }));
  const glow = useAnimatedStyle(() => ({ opacity: at.get() ** 2 }));
  const color = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(at.get(), SUN_STEPS, SUN_COLORS) }));
  return (
    <Animated.View style={[styles.sun, { left: x - SUN / 2 }, move]}>
      <Animated.Image source={require('@/assets/images/ciel/halo.png')} style={[styles.sunHalo, glow]} />
      <Animated.View style={[styles.disc, color]} />
    </Animated.View>
  );
}

/** Une habitude : le chemin de 66 jours faits jusqu'au drapeau. Le ciel s'éclaire et le soleil se lève en chemin. */
export function HabitPathSky({ tracks, index, done, count, month, onPick, ...bar }: { tracks: HabitTrack[]; index: number; done: number; count: DayCount; month: string; onPick: (i: number) => void; period: string; before: Arrow; after: Arrow; menu: { label: string; onPress: () => void } }) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { habit, anchored } = tracks[index];
  const share = pathShare(done);
  const swipe = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-12, 12])
    .failOffsetY([-14, 14])
    .onEnd((e) => {
      const to = index + (e.translationX < 0 ? 1 : -1);
      if (Math.abs(e.translationX) >= SWIPE && tracks[to]) onPick(to);
    });
  return (
    <View style={{ height: HEIGHT + top, backgroundColor: c.background, backgroundImage: Gradients.skyPath }}>
      <Fade value={share} image={Gradients.skyHabits} />
      <PathPicture done={done} anchored={anchored} steps={habit.ramp ? rampLabels(habit.ramp) : null} width={width} style={styles.scene} />
      <GestureDetector gesture={swipe}>
        <View style={styles.hill} accessible accessibilityRole="image" accessibilityLabel={pathSpoken(done)} />
      </GestureDetector>
      <View style={[styles.content, { paddingTop: top }]} pointerEvents="box-none">
        <Bar back="/analyse-habitudes" {...bar} />
        <Title sub={labelAt(habit, done)} title={pathTitle(done, anchored)}>
          {`${month}\u00a0: ${count.held} sur ${count.goal}`}
          {count.failed || count.blank || habit.perWeek < 7 ? ', ' : ''}
          <Missing count={count} perWeek={habit.perWeek} />
        </Title>
      </View>
      <View style={[styles.tabs, { backgroundColor: c.background }]}>
        <Columns>
          {tracks.map((t, i) => (
            <Pressable
              key={t.habit.id}
              onPress={() => onPick(i)}
              accessibilityRole="button"
              accessibilityState={{ selected: i === index }}
              aria-selected={i === index}
              accessibilityLabel={t.habit.name}
              style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
              <Text style={[styles.name, styles.tabText, { color: i === index ? c.text : c.textSecondary, borderBottomColor: i === index ? c.accent : 'transparent' }]}>{shortHabitName(t.habit.name)}</Text>
            </Pressable>
          ))}
        </Columns>
      </View>
    </View>
  );
}

const pathSpoken = (done: number) => `Chemin : ${plural(done, 'jour fait', 'jours faits')} sur ${ANCHOR_DAYS}`;

/** Le chemin : son décor, « ancrée » sous le drapeau tant qu'il est à atteindre, et les trois paliers, celui du moment en blanc. */
function PathPicture({ done, anchored, steps, width, bare, style }: { done: number; anchored: boolean; steps: string[] | null; width: number; bare?: boolean; style?: ViewStyle }) {
  const c = useTheme();
  const under = (share: number) => {
    const p = pathPoint(share);
    return { left: (p.x * width) / PATH_W, top: p.y + 13 };
  };
  const stage = stageAt(done);
  return (
    <View style={[{ width, height: PATH_H }, style]} pointerEvents="none">
      {/* Le décor monte plus haut que le chemin : la lueur du soleil se fond dans le ciel au lieu d'être coupée. */}
      <Muet style={styles.decor}>
        <PathScene share={pathShare(done)} anchored={anchored} width={width} bare={bare} />
        {steps?.map((_, i) => {
          const p = pathPoint(i / 3);
          // Aperçu : le point du moment remplace le repère qu'il touche, sinon les deux font une tache.
          if (bare && Math.abs(i / 3 - pathShare(done)) < 0.05) return null;
          return <View key={i} style={[styles.stage, { left: (p.x * width) / PATH_W - 4, top: PATH_UP + p.y - 4, backgroundColor: i <= stage ? c.accent : '#B0ADA6' }]} />;
        })}
      </Muet>
      {anchored ? null : <Text style={[styles.onSlope, under(1), styles.anchor]}>ancrée</Text>}
      {steps?.map((s, i) => (
        <Text key={i} numberOfLines={1} style={[styles.onSlope, under(i / 3), i === 0 && styles.stageFirst, { maxWidth: width / 3 - 26 }, i === stage && { color: c.text, fontWeight: '500' }]}>
          {s}
        </Text>
      ))}
    </View>
  );
}

/** Aperçu dans la fiche (lot 56b) : le même chemin sans décor, un point à la place du randonneur. */
export function PathPreview({ done, anchored, steps, width }: { done: number; anchored: boolean; steps: string[] | null; width: number }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={[pathSpoken(done), ...(steps ?? [])].join(', ')} style={[styles.preview, { width }]}>
      <PathPicture done={done} anchored={anchored} steps={steps} width={width} bare style={styles.previewPath} />
    </View>
  );
}

/** Collines, soleil derrière le sommet, chemin parcouru, drapeau et randonneur ; tout suit la même avancée. `bare` : l'aperçu de la fiche. */
function PathScene({ share, anchored, width, bare }: { share: number; anchored: boolean; width: number; bare?: boolean }) {
  const c = useTheme();
  const k = width / PATH_W;
  const at = useEased(share, STEP_MS);
  const top = pathPoint(1);
  const sun = useAnimatedStyle(() => ({ transform: [{ translateY: -at.get() * 52 }] }));
  // Le trait jaune entier, découvert jusqu'au randonneur : le cadre glisse, l'image reste en place.
  const cover = useAnimatedStyle(() => ({ transform: [{ translateX: pathPoint(at.get()).x * k - width }] }));
  const still = useAnimatedStyle(() => ({ transform: [{ translateX: width - pathPoint(at.get()).x * k }] }));
  const walk = useAnimatedStyle(() => {
    const p = pathPoint(Math.min(at.get(), LAST_STEP));
    return { transform: [{ translateX: p.x * k }, { translateY: p.y }] };
  });
  const size = { width, height: PATH_H };
  return (
    <View style={[styles.sceneIn, size]}>
      {bare ? null : (
        <>
          <Image source={require('@/assets/images/ciel/chemin-fond.png')} resizeMode="stretch" style={[styles.layer, size]} />
          <Animated.View style={[styles.point, { left: top.x * k - 14, top: top.y + 40 }, sun]}>
            <Image source={require('@/assets/images/ciel/halo.png')} style={styles.halo} />
            <View style={[styles.bigSun, { backgroundColor: c.accent }]} />
          </Animated.View>
        </>
      )}
      <Image source={require('@/assets/images/ciel/chemin-colline.png')} resizeMode="stretch" style={[styles.layer, size]} />
      <Animated.View style={[styles.layer, size, styles.clip, cover]}>
        <Animated.Image source={require('@/assets/images/ciel/chemin-fait.png')} resizeMode="stretch" style={[size, still]} />
      </Animated.View>
      {!anchored ? (
        <>
          <Image source={require('@/assets/images/ciel/drapeau-sommet.png')} style={[styles.flag, { left: top.x * k - 2, top: top.y - 30 }]} />
          <Animated.View style={[styles.point, walk]}>
            {bare ? <View style={[styles.here, { backgroundColor: c.accent }]} /> : <Image source={require('@/assets/images/ciel/randonneur.png')} style={styles.hiker} />}
          </Animated.View>
        </>
      ) : (
        <Image source={require('@/assets/images/ciel/randonneur-sommet.png')} style={[styles.summit, { left: top.x * k - 14, top: top.y - 46 }]} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  clip: { overflow: 'hidden' },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', paddingTop: 10, paddingHorizontal: 10 },
  hit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  screen: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '500' },
  period: { fontSize: 16, color: SKY_TEXT },
  now: { paddingTop: 8, paddingHorizontal: 24 },
  sub: { fontSize: 15, lineHeight: 20, color: SKY_TEXT },
  title: { fontFamily: Display.medium, lineHeight: 48, letterSpacing: -0.8 },
  facts: { fontSize: 14, lineHeight: 20, color: SKY_TEXT },
  hills: { position: 'absolute', left: 0, bottom: 0, width: '100%', height: HILLS },
  suns: { position: 'absolute', left: 0, right: 0, bottom: 0, height: SUN_LOW + SUN_RISE + (SUN + SUN_HALO) / 2 },
  columns: { flexGrow: 1, paddingHorizontal: 14 },
  column: { flexGrow: 1, minWidth: 48, alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: 5, paddingBottom: 2 },
  sun: { position: 'absolute', bottom: SUN_LOW, width: SUN, height: SUN },
  disc: { width: SUN, height: SUN, borderRadius: SUN / 2 },
  sunHalo: { position: 'absolute', left: (SUN - SUN_HALO) / 2, top: (SUN - SUN_HALO) / 2, width: SUN_HALO, height: SUN_HALO },
  name: { fontSize: 14, lineHeight: 20 },
  nameDense: { fontSize: 13 },
  tabs: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 44 },
  tab: { flexGrow: 1, minWidth: 48, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  tabText: { fontSize: 15, borderBottomWidth: 2, paddingBottom: 3 },
  onSlope: { position: 'absolute', transform: [{ translateX: '-50%' }], fontSize: 13, lineHeight: 17, color: '#B0ADA6', backgroundColor: SLOPE },
  stage: { position: 'absolute', width: 8, height: 8, borderRadius: 4 },
  // Largeur fixe : près du bord droit, Android couperait le mot en deux.
  anchor: { width: 46, marginTop: 1, textAlign: 'center' },
  // Le premier palier est au bord : son nom part de la marge au lieu d'être centré.
  stageFirst: { left: 16, transform: [] },
  decor: { top: -PATH_UP },
  sceneIn: { marginTop: PATH_UP },
  here: { position: 'absolute', left: -7, top: -7, width: 14, height: 14, borderRadius: 7 },
  preview: { height: 160, overflow: 'hidden' },
  previewPath: { position: 'absolute', left: 0, top: -14 },
  // Loin des bords : le retour d'Android part de là.
  hill: { position: 'absolute', left: 24, right: 24, bottom: 44, height: 150 },
  scene: { position: 'absolute', left: 0, bottom: PATH_BOTTOM },
  layer: { position: 'absolute', left: 0, top: 0 },
  point: { position: 'absolute', left: 0, top: 0, width: 0, height: 0 },
  halo: { position: 'absolute', left: -HALO / 2, top: -HALO / 2, width: HALO, height: HALO },
  bigSun: { position: 'absolute', left: -BIG_SUN / 2, top: -BIG_SUN / 2, width: BIG_SUN, height: BIG_SUN, borderRadius: BIG_SUN / 2 },
  flag: { position: 'absolute', width: 22, height: 32 },
  hiker: { position: 'absolute', left: -14, top: -31, width: 28, height: 34 },
  summit: { position: 'absolute', width: 40, height: 50 },
});
