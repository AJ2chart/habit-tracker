import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Display, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { currentActivity, foldSummary, isMissed, missedCheckIn, remainingLabel, slotProgress, type Activity, type ActivityIcon, type Moment, type Slot } from '@/logic';


/** Ce qu'on fait d'un bloc retiré : seulement ce jour-là, ou toute la répétition à partir de ce jour. */
export type RemoveMode = 'today' | 'stop';

/** Filet fin entre deux temps (sobriété de la fiche « Nouveau bloc » : pas de boîtes). */
const RULE = 'rgba(255,255,255,0.08)';
const RING = 'rgba(255,255,255,0.14)';
const NUM = { fontFamily: Display.medium, fontVariant: ['tabular-nums' as const] };

export interface MomentsActions {
  /** Toucher un rond ou la ligne d'une activité : lance (séance, minuteur) ou ouvre la fiche */
  onTap: (a: Activity) => void;
  /** Le seul bouton jaune : action de l'activité en cours */
  onGo: (a: Activity) => void;
  goLabel: (a: Activity) => string;
  /** Ligne sous le titre de l'activité mise en avant (« Nuit et énergie · 30 s ») */
  detail: (a: Activity) => string;
  /** Activité dépliée (check-in, journal) : son contenu remplace le bouton dans la bande */
  openKey: string | null;
  /** L'activité dépliée porte un bouton jaune (saisie) : celui de l'activité en cours passe en contour */
  busy: boolean;
  /** Lot 44a : la routine du matin a le bouton jaune, aucune activité n'est mise en avant ici */
  routineCurrent: boolean;
  /** Lot 44a : saisie du check-in ouverte dans la routine, le bouton de l'activité en cours passe en contour */
  quietAll: boolean;
  renderOpen: (a: Activity) => ReactNode;
  /** Appui long sur un bloc : Fait / Planifier / Retirer */
  onToggleSlot: (s: Slot) => void;
  onPlanSlot: (s: Slot) => void;
  onRemoveSlot: (s: Slot, mode: RemoveMode) => void;
  /** Temps vide : « Planifier un bloc » */
  onAdd: () => void;
}

/**
 * Aujourd'hui en trois temps (lot 16a) : le temps passé est replié en une ligne, le temps en cours est déplié
 * (l'activité en cours allumée en jaune, son détail dessous avec le seul bouton jaune), le temps à venir en ronds.
 */
export function MomentsView({ moments, day, today, now, ...a }: MomentsActions & { moments: Moment[]; day: string; today: string; now: string }) {
  /** Temps passés dépliés à la main */
  const [unfolded, setUnfolded] = useState<string[]>([]);
  /** Bloc dont le menu d'appui long est ouvert */
  const [menu, setMenu] = useState<string | null>(null);
  const isFolded = (m: Moment) => m.state === 'past' && !unfolded.includes(m.key);
  /** Temps de l'activité dépliée, si elle porte son propre bouton jaune : celui des autres temps passe en simple contour. */
  const openIn = a.busy ? moments.find((m) => !isFolded(m) && m.items.some((x) => x.key === a.openKey))?.key : undefined;
  return (
    <View>
      {moments.map((m, i) => {
        const folded = isFolded(m);
        const forgotten = missedCheckIn(m);
        const toggle = () => setUnfolded(unfolded.includes(m.key) ? unfolded.filter((k) => k !== m.key) : [...unfolded, m.key]);
        return folded ? (
          <FoldRow key={m.key} m={m} first={i === 0} onPress={() => {
            toggle();
            // Lot 37 : check-in oublié, sa saisie s'ouvre du même toucher.
            if (forgotten) a.onGo(forgotten);
          }} />
        ) : (
          <MomentSection key={m.key} m={m} first={i === 0} day={day} today={today} now={now} menu={menu} setMenu={setMenu} quiet={a.quietAll || (!!openIn && openIn !== m.key)} onFold={m.state === 'past' ? toggle : undefined} {...a} />
        );
      })}
    </View>
  );
}

/** Temps passé replié : « MATIN 06:00 – 08:00 ✓ 4 faits ⌄ » ; « Check-in non fait › » s'il est oublié, en gris aussi (lot 43). */
function FoldRow({ m, first, onPress }: { m: Moment; first: boolean; onPress: () => void }) {
  const c = useTheme();
  const summary = foldSummary(m);
  const forgotten = !!missedCheckIn(m);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      aria-expanded={false}
      accessibilityState={{ expanded: false }}
      accessibilityLabel={`${m.label} : ${summary}`}
      style={({ pressed }) => [styles.fold, !first && { borderTopWidth: 1, borderTopColor: RULE }, pressed && { opacity: 0.6 }]}>
      <Text style={[styles.name, { color: c.textSecondary }]}>{m.label.toUpperCase()}</Text>
      {m.range ? <Text style={[styles.range, NUM, { color: c.textSecondary }]}>{m.range}</Text> : null}
      <Text style={[styles.state, { color: c.textSecondary }]} numberOfLines={1}>
        {!forgotten && m.items.some((x) => x.done) ? '✓ ' : ''}
        {summary}
      </Text>
      <Text style={[styles.chevron, { color: c.textSecondary }]}>{forgotten ? '›' : '⌄'}</Text>
    </Pressable>
  );
}

function MomentSection({
  m,
  first,
  day,
  today,
  now,
  menu,
  setMenu,
  onFold,
  quiet,
  ...a
}: MomentsActions & { m: Moment; first: boolean; day: string; today: string; now: string; menu: string | null; setMenu: (k: string | null) => void; onFold?: () => void; quiet: boolean }) {
  const c = useTheme();
  const current = a.routineCurrent ? null : currentActivity(m, day, today, now);
  const opened = m.items.find((x) => x.key === a.openKey);
  /** Activité mise en avant sous la rangée : celle qu'on a dépliée, sinon celle en cours. */
  const focus = opened ?? current;
  const single = m.items.length === 1 && m.items[0].kind === 'slot' ? m.items[0] : null;
  const menuSlot = m.items.find((x): x is Extract<Activity, { kind: 'slot' }> => x.kind === 'slot' && x.key === menu)?.slot;
  const head = (
    <Pressable
      disabled={!onFold}
      onPress={onFold}
      accessibilityRole={onFold ? 'button' : undefined}
      aria-expanded={onFold ? true : undefined}
      accessibilityLabel={onFold ? `${m.label} : replier` : undefined}
      style={styles.head}>
      <Text style={[styles.name, { color: c.textSecondary }]}>{m.label.toUpperCase()}</Text>
      {m.range ? <Text style={[styles.range, NUM, { color: c.textSecondary }]}>{m.range}</Text> : null}
      {m.state === 'current' ? <Text style={[styles.state, { color: c.accent }]}>en cours</Text> : null}
      {onFold ? <Text style={[styles.state, styles.chevron, { color: c.textSecondary }]}>⌃</Text> : null}
    </Pressable>
  );
  const go = (x: Activity) => <GoButton quiet={quiet} label={a.goLabel(x)} title={x.title} onPress={() => a.onGo(x)} />;

  let body: ReactNode;
  if (!m.items.length)
    body = (
      <Pressable onPress={a.onAdd} accessibilityRole="button" accessibilityLabel="Rien de prévu · Planifier un bloc" style={({ pressed }) => [styles.empty, pressed && { opacity: 0.6 }]}>
        <Text style={[styles.emptyText, { color: c.textSecondary }]}>+ Rien de prévu · Planifier un bloc</Text>
      </Pressable>
    );
  else if (single) {
    // Temps à une seule activité (ex. Travail) : une ligne avec barre d'avancement.
    const isCur = current?.key === single.key;
    const missed = isMissed(single, day, today, now);
    const left = isCur ? remainingLabel(single.time, single.end, now) : '';
    body = (
      <Pressable
        onPress={() => a.onTap(single)}
        onLongPress={() => setMenu(single.key)}
        accessibilityRole="button"
        accessibilityLabel={`${single.title}, ${single.time} à ${single.end}${single.done ? ', fait' : missed ? ', non fait' : ''}. Ouvrir`}
        accessibilityHint="Appui long : fait, planifier, retirer"
        style={styles.line}>
        <Ring icon={single.icon} on={isCur} done={single.done} />
        <View style={styles.lineMain}>
          <Text style={[styles.lineTitle, { color: single.done ? c.textSecondary : c.text }]} numberOfLines={1}>
            {single.title}
          </Text>
          <Text style={[styles.sub, NUM, { color: c.textSecondary }]} numberOfLines={1}>
            {[`${single.time} – ${single.end}`, missed ? 'non fait' : left].filter(Boolean).join(' · ')}
          </Text>
          {isCur && left ? (
            <View style={[styles.bar, { backgroundColor: c.line }]}>
              <View style={[styles.barFill, { width: `${Math.round(slotProgress(single.time, single.end, now) * 100)}%`, backgroundColor: c.accent }]} />
            </View>
          ) : null}
        </View>
        {isCur ? go(single) : null}
      </Pressable>
    );
  } else {
    const idx = focus ? m.items.findIndex((x) => x.key === focus.key) : -1;
    const col = idx % 4;
    /** Rangées de 4 ronds ; la bande de l'activité mise en avant vient juste sous la sienne, flèche vers elle. */
    const rows = Array.from({ length: Math.ceil(m.items.length / 4) }, (_, r) => m.items.slice(r * 4, r * 4 + 4));
    const strip = focus ? (
      <View key="strip" style={[styles.strip, { borderTopColor: `${c.accent}59` }]}>
        <View style={[styles.arrow, { left: `${((col + 0.5) / 4) * 100}%`, backgroundColor: c.background, borderColor: `${c.accent}59` }]} />
        {opened && focus.key === opened.key ? (
          a.renderOpen(focus)
        ) : (
          <View style={styles.stripRow}>
            <View style={styles.lineMain}>
              <Text style={[styles.lineTitle, { color: c.text }]} numberOfLines={2}>
                {focus.title}
              </Text>
              <Text style={[styles.sub, NUM, { color: c.textSecondary }]} numberOfLines={1}>
                {a.detail(focus)}
              </Text>
            </View>
            {go(focus)}
          </View>
        )}
      </View>
    ) : null;
    body = rows.map((row, r) => [
      <View key={`r${r}`} style={styles.row}>
        {row.map((x) => (
          <Tile key={x.key} x={x} opened={x.key === opened?.key} on={x.key === current?.key || x.key === opened?.key} missed={isMissed(x, day, today, now)} onPress={() => a.onTap(x)} onLongPress={x.kind === 'slot' ? () => setMenu(x.key) : undefined} />
        ))}
      </View>,
      Math.floor(idx / 4) === r ? strip : null,
    ]);
  }

  return (
    <View style={[styles.section, !first && { borderTopWidth: 1, borderTopColor: RULE }]}>
      {head}
      {body}
      {single && opened ? <View style={styles.openBody}>{a.renderOpen(opened)}</View> : null}
      {menuSlot ? (
        <SlotMenu
          slot={menuSlot}
          onClose={() => setMenu(null)}
          onToggle={() => a.onToggleSlot(menuSlot)}
          onPlan={() => a.onPlanSlot(menuSlot)}
          onRemove={(mode) => a.onRemoveSlot(menuSlot, mode)}
        />
      ) : null}
    </View>
  );
}

/** Le seul bouton jaune de l'écran (Commencer, Terminé, Lancer…) ; `quiet` : simple contour pendant une saisie. */
export function GoButton({ label, title, quiet, onPress }: { quiet: boolean; label: string; title: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} : ${title}`}
      style={({ pressed }) => [styles.go, quiet ? { borderWidth: 1, borderColor: RING } : { backgroundColor: c.accent }, pressed && { opacity: 0.7 }]}>
      <Text style={[styles.goText, { color: quiet ? c.text : c.onAccent }]}>{label}</Text>
    </Pressable>
  );
}

/** Rond d'une activité : icône, nom, heure ; jaune à sa place quand elle est en cours. */
function Tile({ x, on, opened, missed, onPress, onLongPress }: { x: Activity; on: boolean; opened: boolean; missed: boolean; onPress: () => void; onLongPress?: () => void }) {
  const c = useTheme();
  const state = x.done ? ', fait' : missed ? ', non fait' : on ? ', en cours' : '';
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      // Même libellé qu'une ligne de l'ancienne frise pour un bloc : « Titre, 18:00 à 18:45. Ouvrir ».
      accessibilityLabel={x.kind === 'slot' ? `${x.title}, ${x.time} à ${x.end}${state}. Ouvrir` : `${x.title}${x.time ? `, ${x.time}` : ''}${state}`}
      // Check-in et journal se déplient sous leur rond.
      aria-expanded={x.kind === 'checkin' || x.kind === 'journal' ? opened : undefined}
      accessibilityState={x.kind === 'checkin' || x.kind === 'journal' ? { expanded: opened } : undefined}
      accessibilityHint={onLongPress ? 'Appui long : fait, planifier, retirer' : undefined}
      style={({ pressed }) => [styles.tile, pressed && { opacity: 0.6 }]}>
      <Ring icon={x.icon} on={on} done={x.done} />
      <Text style={[styles.tileLabel, { color: on ? c.accent : x.done ? c.textSecondary : c.text }]} numberOfLines={3}>
        {x.title}
      </Text>
      <Text style={[styles.tileTime, NUM, { color: c.textSecondary }]} numberOfLines={1}>
        {missed ? 'non fait' : x.time}
      </Text>
    </Pressable>
  );
}

/** Rond : coche si fait ; un oubli ne porte pas de marque, « non fait » est écrit dessous (lot 43). */
export function Ring({ icon, on, done }: { icon: ActivityIcon; on: boolean; done: boolean }) {
  const c = useTheme();
  const color = on ? c.accent : c.textSecondary;
  return (
    <View style={[styles.ring, on ? { borderWidth: 1.5, borderColor: c.accent, backgroundColor: `${c.accent}14` } : { borderColor: done ? 'rgba(255,255,255,0.07)' : RING }]}>
      <Glyph icon={icon} color={color} />
      {done ? (
        <View style={[styles.badge, { backgroundColor: c.textSecondary, boxShadow: `0 0 0 2px ${c.background}` }]}>
          <Text style={[styles.badgeText, { color: c.background }]}>✓</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Icônes au trait, dessinées avec des vues (pas de bibliothèque d'icônes à code natif) ;
 * affinées au lot 16c.
 */
export function Glyph({ icon, color }: { icon: ActivityIcon; color: string }) {
  const b = { borderColor: color, borderWidth: 1.5 };
  const f = { backgroundColor: color };
  switch (icon) {
    case 'checkin': // soleil
      return (
        <View style={g.box}>
          <View style={[g.sun, b]} />
          <View style={[g.rayV, f, { top: 0 }]} />
          <View style={[g.rayV, f, { bottom: 0 }]} />
          <View style={[g.rayH, f, { left: 0 }]} />
          <View style={[g.rayH, f, { right: 0 }]} />
        </View>
      );
    case 'journal': // lune
      return (
        <View style={g.box}>
          <View style={[g.moon, { borderLeftColor: color, borderBottomColor: color }]} />
        </View>
      );
    case 'meditation':
      return (
        <View style={g.box}>
          <View style={[g.head, b]} />
          <View style={[g.legs, b]} />
        </View>
      );
    case 'stretching': // silhouette penchée
      return (
        <View style={g.box}>
          <View style={[g.head, b, { position: 'absolute', top: 1, right: 4 }]} />
          <View style={[g.limb, f, { width: 12, top: 9, left: 3, transform: [{ rotate: '-35deg' }] }]} />
          <View style={[g.limb, f, { width: 9, top: 14, left: 9, transform: [{ rotate: '55deg' }] }]} />
          <View style={[g.limb, f, { width: 7, top: 15, left: 1, transform: [{ rotate: '-60deg' }] }]} />
        </View>
      );
    case 'fractionne': // chronomètre
      return (
        <View style={g.box}>
          <View style={[g.nub, f]} />
          <View style={[g.clock, b]} />
          <View style={[g.hand, f]} />
        </View>
      );
    case 'seance':
      return (
        <View style={[g.box, g.dumbbell]}>
          <View style={[g.plate, f]} />
          <View style={[g.bar, f]} />
          <View style={[g.plate, f]} />
        </View>
      );
    case 'travail':
      return (
        <View style={g.box}>
          <View style={[g.handle, b]} />
          <View style={[g.case, b]} />
        </View>
      );
    case 'rdv':
      return (
        <View style={g.box}>
          <View style={[g.cal, b]}>
            <View style={[g.calBar, f]} />
          </View>
        </View>
      );
    case 'livre':
      return (
        <View style={[g.box, g.book]}>
          <View style={[g.page, b]} />
          <View style={[g.page, b]} />
        </View>
      );
    case 'ordinateur':
      return (
        <View style={g.box}>
          <View style={[g.screen, b]} />
          <View style={[g.foot, f]} />
        </View>
      );
    default:
      return (
        <View style={g.box}>
          <View style={[g.task, b]} />
        </View>
      );
  }
}

/** Actions d'un appui long, sous la ligne touchée : boutons gris au trait (un seul jaune à l'écran), puis « Annuler ». */
export function GhostMenu({ title, actions, onClose }: { title: string; actions: [string, () => void][]; onClose: () => void }) {
  const c = useTheme();
  const act = (label: string, fn: () => void) => (
    <Pressable
      key={label}
      onPress={() => {
        onClose();
        fn();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${label} : ${title}`}
      style={({ pressed }) => [styles.ghost, { borderColor: RING }, pressed && { opacity: 0.6 }]}>
      <Text style={[styles.ghostText, { color: label === 'Annuler' ? c.textSecondary : c.text }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={styles.menu}>
      <Text style={[styles.menuTitle, { color: c.textSecondary }]} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.menuRow}>
        {actions.map(([l, fn]) => act(l, fn))}
        {act('Annuler', () => {})}
      </View>
    </View>
  );
}

/** Appui long sur un bloc : Fait, Planifier, Retirer (ou, pour un bloc répété, juste aujourd'hui / ne plus répéter). */
function SlotMenu({ slot, onClose, onToggle, onPlan, onRemove }: { slot: Slot; onClose: () => void; onToggle: () => void; onPlan: () => void; onRemove: (mode: RemoveMode) => void }) {
  const remove: [string, () => void][] = slot.ruleId
    ? [
        ['Juste aujourd’hui', () => onRemove('today')],
        ['Ne plus répéter', () => onRemove('stop')],
      ]
    : [['Retirer', () => onRemove('today')]];
  return <GhostMenu title={slot.title} onClose={onClose} actions={[[slot.done ? 'Pas fait' : 'Fait', onToggle], ['Planifier', onPlan], ...remove]} />;
}

const styles = StyleSheet.create({
  section: { paddingVertical: 10 },
  fold: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 8, minHeight: 20 },
  name: { fontSize: 11, letterSpacing: 0.66 },
  range: { fontSize: 12 },
  state: { marginLeft: 'auto', fontSize: 12, flexShrink: 1 },
  chevron: { fontSize: 14, width: 16, textAlign: 'center' },
  row: { flexDirection: 'row', marginTop: 6 },
  tile: { width: '25%', alignItems: 'center', gap: 5, paddingHorizontal: 2 },
  tileLabel: { fontSize: 13, textAlign: 'center', lineHeight: 16 },
  tileTime: { fontSize: 11 },
  ring: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', right: -2, bottom: -2, width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 10, fontWeight: '700', lineHeight: 12 },
  strip: { marginTop: 12, marginBottom: 4, paddingTop: 12, borderTopWidth: 1 },
  arrow: { position: 'absolute', top: -6, marginLeft: -6, width: 10, height: 10, borderLeftWidth: 1, borderTopWidth: 1, transform: [{ rotate: '45deg' }] },
  stripRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  lineMain: { flex: 1, minWidth: 0, gap: 3 },
  lineTitle: { fontSize: 15 },
  sub: { fontSize: 12 },
  bar: { height: 3, borderRadius: 2, overflow: 'hidden', marginTop: 4 },
  barFill: { height: 3 },
  go: { height: 34, paddingHorizontal: 14, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  goText: { fontSize: 14, fontWeight: '500' },
  empty: { minHeight: 40, borderWidth: 1, borderStyle: 'dashed', borderColor: RING, borderRadius: 12, justifyContent: 'center', paddingHorizontal: 12 },
  emptyText: { fontSize: 13 },
  openBody: { paddingTop: 8 },
  menu: { paddingTop: 10, gap: 6 },
  menuTitle: { fontSize: 12 },
  menuRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  ghost: { minHeight: 36, paddingHorizontal: 12, borderWidth: 1, borderRadius: Radius.control, justifyContent: 'center' },
  ghostText: { fontSize: 13 },
});

const g = StyleSheet.create({
  box: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  sun: { width: 9, height: 9, borderRadius: 5 },
  rayV: { position: 'absolute', width: 1.5, height: 3, left: 9.25 },
  rayH: { position: 'absolute', height: 1.5, width: 3, top: 9.25 },
  moon: { width: 15, height: 15, borderRadius: 8, borderLeftWidth: 2, borderBottomWidth: 2, borderTopColor: 'transparent', borderRightColor: 'transparent', borderTopWidth: 0, borderRightWidth: 0, transform: [{ rotate: '20deg' }] },
  head: { width: 5, height: 5, borderRadius: 3, marginBottom: 2 },
  legs: { width: 14, height: 6, borderTopLeftRadius: 7, borderTopRightRadius: 7, borderBottomWidth: 0 },
  clock: { width: 14, height: 14, borderRadius: 7, marginTop: 3 },
  hand: { position: 'absolute', width: 1.5, height: 5, top: 7, left: 9.25 },
  nub: { position: 'absolute', top: 0, width: 5, height: 2, borderRadius: 1 },
  limb: { position: 'absolute', height: 1.5, borderRadius: 1 },
  dumbbell: { flexDirection: 'row' },
  plate: { width: 3, height: 10, borderRadius: 1 },
  bar: { width: 10, height: 1.5 },
  handle: { width: 6, height: 3, borderBottomWidth: 0, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  case: { width: 17, height: 11, borderRadius: 2 },
  cal: { width: 15, height: 14, borderRadius: 2, overflow: 'hidden' },
  calBar: { height: 3 },
  book: { flexDirection: 'row', gap: 1 },
  page: { width: 7, height: 13, borderRadius: 1 },
  screen: { width: 16, height: 11, borderRadius: 1.5 },
  foot: { width: 10, height: 1.5, marginTop: 2 },
  task: { width: 13, height: 13, borderRadius: 3 },
});
