import type { ReactNode } from 'react';
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon, type LineIconName } from '@/components/line-icon';
import { Display, Gradients, MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { GoalArea, GoalView } from '@/logic';

/** Mesures de la maquette (docs/maquettes/lot-62-objectifs.html) : 400 de large, étoiles comptées depuis le bas d'un ciel de 308. */
const BASE_W = 400;
const BASE_H = 308;
const HEIGHT = 300;
/** Page d'un objectif : pas de petite ligne sous le titre, le ciel est plus bas. */
const HEIGHT_PAGE = 270;
const HILLS = 80;
/** Un titre d'objectif en grand ne descend pas plus petit. */
const NAME_MIN = 22;
const SKY_TEXT = '#D5D1C7';
const STAR = '#F4F2EC';
/** Zone de toucher d'une étoile : plus grande, elle couvrirait sa voisine. Les lignes sous le ciel ouvrent la même page. */
const HIT = 36;
/** Les autres composantes, à droite : centre de chacune, leur échelle et leur zone de toucher. */
const SMALL = 0.36;
const SMALL_W = 84;
const SMALL_H = 62;
const SMALL_MID = 21;
const SPOTS = [
  [336, 96],
  [338, 164],
  [272, 150],
];
/** Quatre autres composantes : deux colonnes, au-dessus du télescope. */
const SPOTS_FULL = [
  [350, 80],
  [350, 142],
  [260, 146],
  [260, 200],
];

type Point = [number, number];
/** Une forme par nombre d'objectifs, de 1 à 7 (à sept, la Grande Ourse) : ses étoiles, et celles que relie un trait. */
const SHAPES: { stars: Point[]; lines: Point[] }[] = [
  { stars: [], lines: [] },
  { stars: [[128, 212]], lines: [] },
  { stars: [[82, 196], [176, 230]], lines: [[0, 1]] },
  { stars: [[60, 234], [122, 192], [200, 220]], lines: [[0, 1], [1, 2]] },
  { stars: [[50, 226], [96, 190], [158, 204], [208, 242]], lines: [[0, 1], [1, 2], [2, 3]] },
  { stars: [[42, 196], [84, 238], [126, 202], [168, 240], [212, 194]], lines: [[0, 1], [1, 2], [2, 3], [3, 4]] },
  { stars: [[36, 208], [78, 186], [122, 197], [156, 226], [206, 242], [214, 196]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 2]] },
  { stars: [[36, 198], [75, 183], [108, 192], [142, 205], [150, 242], [206, 249], [218, 211]], lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]] },
];
const shapeOf = (goals: GoalView[]) => SHAPES[Math.min(goals.length, SHAPES.length - 1)];

/** Trait entre deux points. */
function Link({ from, to, color, opacity }: { from: Point; to: Point; color: string; opacity: number }) {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const length = Math.hypot(dx, dy);
  return <View style={{ position: 'absolute', left: (from[0] + to[0] - length) / 2, top: (from[1] + to[1] - 1) / 2, width: length, height: 1, backgroundColor: color, opacity, transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }] }} />;
}

/** Une étoile, d'autant plus vive que l'objectif approche ; rouge clair s'il coince, jaune une fois atteint. */
function Star({ view }: { view: GoalView }) {
  const c = useTheme();
  const near = view.share ** 2;
  const color = view.done ? c.accent : view.trouble ? c.miss : STAR;
  const layer = (radius: number, opacity: number, image: number) => <Image source={image} tintColor={color} style={{ position: 'absolute', left: HIT / 2 - radius, top: HIT / 2 - radius, width: radius * 2, height: radius * 2, opacity }} />;
  const core = view.done ? 2.8 : 1.7 + near * 1.4;
  return (
    <>
      {layer(view.done ? 17 : 6 + near * 10, view.done ? 0.8 : 0.4 + near * 0.4, require('@/assets/images/ciel/etoile-lueur.png'))}
      {view.done || view.share > 0.55 ? layer(view.done ? 9.5 : 2.5 + near * 6, view.done ? 1 : 0.8, require('@/assets/images/ciel/etoile-eclat.png')) : null}
      <View style={{ position: 'absolute', left: HIT / 2 - core, top: HIT / 2 - core, width: core * 2, height: core * 2, borderRadius: core, backgroundColor: view.done ? '#FFF1B8' : color, opacity: view.done || view.trouble ? 1 : 0.75 + view.share * 0.25 }} />
    </>
  );
}

/**
 * Ciel commun : Voie lactée, étoiles de la composante, collines, guetteur et son télescope. Les étoiles sont muettes pour
 * un lecteur d'écran : les lignes sous le ciel disent et ouvrent la même chose. `lit` : page d'un objectif, son étoile seule allumée.
 */
function Night({ goals, lit, onStar, over, children }: { goals: GoalView[]; lit?: string; onStar?: (id: string) => void; over?: ReactNode; children: ReactNode }) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const k = width / BASE_W;
  const height = (lit ? HEIGHT_PAGE : HEIGHT) + top;
  const { stars, lines } = shapeOf(goals);
  const at = ([x, y]: Point): Point => [(x + (lit ? 24 : 0)) * k, height - (BASE_H - y)];
  return (
    <View style={{ height, backgroundColor: c.background, backgroundImage: Gradients.skyStars }}>
      <View {...{ dataSet: { decor: 'ciel' } }} style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Image source={require('@/assets/images/ciel/etoiles-fond.png')} resizeMode="stretch" style={styles.fill} />
        <Image source={require('@/assets/images/ciel/etoiles-collines.png')} resizeMode="stretch" style={styles.hills} />
        {lines.map(([a, b]) => {
          const on = !lit && goals[a].done && goals[b].done;
          return <Link key={`${a}-${b}`} from={at(stars[a])} to={at(stars[b])} color={on ? c.accent : SKY_TEXT} opacity={on ? 0.45 : 0.24} />;
        })}
        <Image source={require('@/assets/images/ciel/guetteur.png')} style={[styles.watcher, { left: 338 * k - 46 }]} />
      </View>
      <View style={[styles.content, { paddingTop: top }]}>{children}</View>
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {goals.slice(0, stars.length).map((g, i) => {
          const [x, y] = at(stars[i]);
          const id = g.goal.id;
          return (
            <Pressable key={id} testID={`etoile-${i}`} focusable={false} disabled={!onStar} onPress={() => onStar?.(id)} style={[styles.star, { left: x - HIT / 2, top: y - HIT / 2 }, !!lit && id !== lit && styles.dim]}>
              <Star view={g} />
            </Pressable>
          );
        })}
        {over}
      </View>
    </View>
  );
}

/** Une composante en petit, à toucher pour la passer en grand. */
function SmallArea({ area, spot, onPress }: { area: GoalArea; spot: number[]; onPress: () => void }) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { stars, lines } = shapeOf(area.goals);
  const at = ([x, y]: Point): Point => [SMALL_W / 2 + (x - 128) * SMALL, SMALL_MID + (y - 212) * SMALL];
  const left = Math.min((spot[0] * width) / BASE_W, width - SMALL_W / 2) - SMALL_W / 2;
  return (
    <Pressable testID={`composante-${area.name}`} focusable={false} onPress={onPress} style={({ pressed }) => [styles.small, { left, top: top + HEIGHT - BASE_H + spot[1] - SMALL_MID }, pressed && styles.pressed]}>
      {lines.map(([a, b]) => (
        <Link key={`${a}-${b}`} from={at(stars[a])} to={at(stars[b])} color={SKY_TEXT} opacity={0.3} />
      ))}
      {area.goals.slice(0, stars.length).map((g, i) => {
        const [x, y] = at(stars[i]);
        const r = g.done ? 2.3 : 1.7 + g.share * 0.6;
        return <View key={g.goal.id} style={{ position: 'absolute', left: x - r, top: y - r, width: r * 2, height: r * 2, borderRadius: r, backgroundColor: g.done ? c.accent : g.trouble ? c.miss : STAR, opacity: 0.85 }} />;
      })}
      <Text style={styles.smallName}>{area.name}</Text>
    </Pressable>
  );
}

/** Retour, nom de l'écran, et une action à droite : une icône, ou un mot. */
function Bar({ title, onBack, action }: { title: string; onBack: () => void; action: { icon?: LineIconName; label: string; onPress: () => void } }) {
  const c = useTheme();
  const icon = (name: LineIconName, label: string, onPress: () => void) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.hit, pressed && styles.pressed]}>
      <LineIcon name={name} size={21} color={SKY_TEXT} />
    </Pressable>
  );
  return (
    <View style={styles.bar}>
      {icon('retour', 'Retour', onBack)}
      <Text style={[styles.screen, { color: c.text }]} numberOfLines={1}>
        {title}
      </Text>
      {action.icon ? (
        icon(action.icon, action.label, action.onPress)
      ) : (
        <Pressable onPress={action.onPress} accessibilityRole="button" style={({ pressed }) => [styles.word, pressed && styles.pressed]}>
          <Text style={styles.sub}>{action.label}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Petite ligne, nombre en grand, précision. Le nombre rétrécit pour tenir sur une ligne ; `room` : part de la largeur libre. `name` : c'est un nom, il finit par « … » plutôt que d'être illisible. */
function Title({ sub, title, note, bad, room, name }: { sub: string; title: string; note?: string; bad?: boolean; room: number; name?: boolean }) {
  const c = useTheme();
  const { width } = useWindowDimensions();
  const fontSize = Math.max(name ? NAME_MIN : 0, Math.min(38, (Math.min(width, MaxContentWidth) * room - 48) / (title.length * 0.55)));
  return (
    <>
      <Text style={styles.sub} numberOfLines={1}>
        {sub}
      </Text>
      <Text style={[styles.title, name && styles.name, { color: c.text, fontSize }]} accessibilityRole="header" numberOfLines={name ? 1 : undefined}>
        {title}
      </Text>
      {note ? <Text style={[styles.sub, styles.note, bad && { color: c.miss }]}>{note}</Text> : null}
    </>
  );
}

export type GoalsTitle = { sub: string; title: string; note: string; bad: boolean; id: string | null };

/** Écran Objectifs : la composante choisie en grand, les autres en petit à droite. */
export function GoalsSky({ areas, area, title, onArea, onOpen, onAdd, onBack }: { areas: GoalArea[]; area: GoalArea | null; title: GoalsTitle; onArea: (name: string) => void; onOpen: (id: string) => void; onAdd: () => void; onBack: () => void }) {
  const others = areas.filter((a) => a.name !== area?.name);
  const { id, ...lines } = title;
  const text = <Title {...lines} room={others.length ? 0.78 : 1} />;
  const place = [styles.now, others.length > 0 && styles.beside];
  return (
    <Night goals={area?.goals ?? []} onStar={onOpen} over={others.map((a, i) => <SmallArea key={a.name} area={a} spot={(others.length > SPOTS.length ? SPOTS_FULL : SPOTS)[i]} onPress={() => onArea(a.name)} />)}>
      <Bar title="Objectifs" onBack={onBack} action={{ icon: 'plus', label: 'Nouvel objectif', onPress: onAdd }} />
      {id ? (
        <Pressable onPress={() => onOpen(id)} accessibilityRole="button" accessibilityLabel={[lines.sub, lines.title, lines.note].filter(Boolean).join('. ')} style={({ pressed }) => [place, pressed && styles.pressed]}>
          {text}
        </Pressable>
      ) : (
        <View style={place}>{text}</View>
      )}
    </Night>
  );
}

/** Page d'un objectif : même ciel, son étoile seule allumée. */
export function GoalSky({ goals, id, name, sub, title, note, bad, onEdit, onBack }: { goals: GoalView[]; id: string; name: string; sub: string; title: string; note: string; bad: boolean; onEdit: () => void; onBack: () => void }) {
  return (
    <Night goals={goals} lit={id}>
      <Bar title={name} onBack={onBack} action={{ icon: 'crayon', label: 'Modifier l’objectif', onPress: onEdit }} />
      <View style={styles.now}>
        <Title sub={sub} title={title} note={note} bad={bad} room={1} />
      </View>
    </Night>
  );
}

/** « Ton plan » (lot 62e1) : le même ciel, l'étoile de l'objectif allumée, ce qu'il vise en grand. */
export function PlanSky({ goals, id, sub, title, note, name, onLater, onBack }: { goals: GoalView[]; id: string; sub: string; title: string; note: string; name: boolean; onLater: () => void; onBack: () => void }) {
  return (
    <Night goals={goals} lit={id}>
      <Bar title="Ton plan" onBack={onBack} action={{ label: 'Plus tard', onPress: onLater }} />
      <View style={styles.now}>
        <Title sub={sub} title={title} note={note} room={1} name={name} />
      </View>
    </Night>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  clip: { overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' },
  hills: { position: 'absolute', left: 0, bottom: 0, width: '100%', height: HILLS },
  watcher: { position: 'absolute', bottom: 26, width: 88, height: 62 },
  star: { position: 'absolute', width: HIT, height: HIT },
  dim: { opacity: 0.3 },
  small: { position: 'absolute', width: SMALL_W, height: SMALL_H },
  smallName: { position: 'absolute', left: 0, right: 0, bottom: 4, textAlign: 'center', fontSize: 13, lineHeight: 17, color: '#B0ADA6' },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', paddingTop: 10, paddingHorizontal: 10 },
  hit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  word: { height: 44, paddingHorizontal: 14, justifyContent: 'center' },
  screen: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '500' },
  now: { paddingTop: 4, paddingHorizontal: 24 },
  beside: { width: '78%', paddingRight: 0 },
  sub: { fontSize: 15, lineHeight: 20, color: SKY_TEXT },
  title: { fontFamily: Display.medium, lineHeight: 44, letterSpacing: -0.8 },
  /** Coupé à une ligne : la hauteur entière des lettres, sans pousser le reste. */
  name: { lineHeight: 50, marginVertical: -3 },
  note: { fontSize: 14 },
});
