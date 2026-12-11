import { useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Swipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";

import { Display, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { Button, Row } from "@/components/ui";
import { blockDetail, carriedLabel, categoryOf, nowIndex, slotNote, type Data, type FlowItem, type Slot } from "@/logic";

/** Ce qu'on fait d'un bloc retiré : seulement ce jour-là, ou toute la répétition à partir de ce jour. */
export type RemoveMode = "today" | "stop";

type RowActions = {
  data: Data;
  onToggle: (s: Slot) => void;
  onOpen: (s: Slot) => void;
  onRemove: (s: Slot, mode: RemoveMode) => void;
  /** Bloc épinglé comme priorité du jour (étoile devant son nom) */
  priorityId?: string | null;
};

/** Étoile jaune devant le nom du bloc prioritaire. */
export function Star({ on }: { on: boolean }) {
  const c = useTheme();
  return on ? <Text style={{ color: c.accent }}>{"★ "}</Text> : null;
}
export const prioLabel = (on: boolean) => (on ? ", priorité du jour" : "");

/**
 * Ligne qu'on glisse vers la gauche pour la retirer : « Juste aujourd'hui » ou « Ne plus répéter »
 * pour un bloc répété, « Retirer » pour un bloc ponctuel.
 */
export function SwipeToRemove({
  slot,
  onRemove,
  children,
}: {
  slot: Slot;
  onRemove: RowActions["onRemove"];
  /** `guard` protège les touchers de la ligne : ignorés juste après un glisser, ou referment la ligne ouverte */
  children: (guard: (fn: () => void) => () => void) => ReactNode;
}) {
  const c = useTheme();
  const ref = useRef<SwipeableMethods>(null);
  // Les boutons ne sont posés qu'au glisser : la ligne reste transparente sur le fond dégradé.
  const [revealed, setRevealed] = useState(false);
  // Relâcher le doigt (ou la souris) à la fin d'un glisser ne doit pas compter comme un toucher sur la ligne.
  const dragAt = useRef(0);
  const dragged = () => {
    dragAt.current = Date.now();
  };
  const guard = (fn: () => void) => () => {
    if (Date.now() - dragAt.current < 400) return;
    if (revealed) return ref.current?.close();
    fn();
  };
  const act = (mode: RemoveMode) => {
    ref.current?.close();
    onRemove(slot, mode);
  };
  /** `filled` : bouton jaune plein ; sinon contour jaune (« Ne plus répéter », l'action la plus forte, se distingue). */
  const action = (label: string, mode: RemoveMode, filled: boolean) => (
    <Pressable
      key={mode}
      onPress={() => act(mode)}
      accessibilityRole="button"
      accessibilityLabel={`${label} : ${slot.title}`}
      style={({ pressed }) => [
        styles.action,
        filled ? { backgroundColor: c.accent } : { backgroundColor: c.backgroundElement, borderWidth: 1.5, borderColor: c.accent },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Text style={[styles.actionText, { color: filled ? c.onAccent : c.accent }]}>{label}</Text>
    </Pressable>
  );
  return (
    <Swipeable
      ref={ref}
      friction={1.5}
      rightThreshold={40}
      overshootRight={false}
      onSwipeableOpenStartDrag={() => {
        dragged();
        setRevealed(true);
      }}
      onSwipeableCloseStartDrag={dragged}
      onSwipeableWillOpen={dragged}
      onSwipeableWillClose={dragged}
      onSwipeableClose={() => setRevealed(false)}
      renderRightActions={() => (
        <View
          style={[styles.actions, !revealed && styles.hidden]}
          aria-hidden={!revealed}
        >
          {slot.ruleId
            ? [
                action("Juste aujourd’hui", "today", true),
                action("Ne plus répéter", "stop", false),
              ]
            : action("Retirer", "today", true)}
        </View>
      )}
    >
      {/* Ligne glissée : contour jaune et légère ombre, comme soulevée (bordure transparente sinon : rien ne bouge). */}
      <View
        style={[
          styles.lift,
          revealed
            ? { borderColor: c.accent, backgroundColor: c.backgroundElement, boxShadow: `0 4px 14px rgba(0,0,0,0.45), 0 0 8px ${c.accent}55` }
            : { borderColor: "transparent" },
        ]}
      >
        {children(guard)}
      </View>
    </Swipeable>
  );
}

/** Détail d'un bloc sous son titre (description de sa répétition comprise ; l'habitude a sa propre marque). */
const detailOf = (data: Data, s: Slot) => blockDetail({ ...s, note: slotNote(data, s) });

/** Marque discrète « habitude » d'un bloc ou d'une ligne liée à une habitude. */
export function HabitBadge() {
  const c = useTheme();
  return (
    <View style={[styles.badge, { borderColor: c.faint }]} accessibilityLabel="habitude">
      <Text style={[styles.badgeText, { color: c.textSecondary }]}>habitude</Text>
    </View>
  );
}

/** Pastille de couleur de la catégorie, devant le titre. */
export function CategoryDot({ data, slot }: { data: Data; slot: Slot }) {
  const cat = categoryOf(data, slot.categoryId);
  return cat ? <View style={[styles.catDot, { backgroundColor: cat.color }]} accessibilityLabel={`Catégorie ${cat.name}`} /> : null;
}

/** Ligne fixe de la frise (check-in du matin, journal du soir) : un toucher la déplie. */
export interface FixedRow {
  title: string;
  /** Résumé sous le titre (« nuit 7 h 30 · bien », « À écrire ») */
  detail: string;
  done: boolean;
  /** Mise en avant (journal du soir à écrire après 21:00) */
  current?: boolean;
  open: boolean;
  onToggle: () => void;
  /** Contenu déplié */
  body: ReactNode;
}

/** Point de la frise : creux à venir, jaune lumineux en cours, gris avec ✓ une fois fait. */
function Dot({ done, current }: { done: boolean; current: boolean }) {
  const c = useTheme();
  if (done)
    return (
      <View style={[styles.doneDot, { backgroundColor: c.backgroundSelected, borderColor: c.textSecondary }]}>
        <Text style={[styles.doneMark, { color: c.textSecondary }]}>✓</Text>
      </View>
    );
  return (
    <View
      style={[
        styles.dot,
        current ? { backgroundColor: c.accent, borderColor: c.accent, boxShadow: `0 0 10px ${c.accent}` } : { backgroundColor: c.background, borderColor: c.faint },
      ]}
    />
  );
}

/**
 * Frise de toute la journée : check-in au réveil, blocs à heure fixe, journal du soir à 21:00.
 * Les blocs faits sont grisés avec un ✓ ; un bloc se coche sur son point et s'ouvre sur son titre.
 */
export function Timeline({
  items,
  untimed = [],
  onPlan,
  currentId,
  checkIn,
  evening,
  onJournalLayout,
  now,
  onNowLayout,
  ...a
}: RowActions & {
  items: FlowItem[];
  /** Blocs sans heure du jour (tâches, séances importées) : section « Sans horaire » en tête de la frise */
  untimed?: Slot[];
  /** Appui long sur un bloc sans heure → « Planifier » : lui donner une heure (le même bloc descend dans la frise) */
  onPlan?: (s: Slot) => void;
  currentId: string | null;
  checkIn?: FixedRow;
  evening?: FixedRow;
  /** Position de la ligne du journal dans la frise, pour y défiler (« Écrire maintenant ») */
  onJournalLayout?: (y: number) => void;
  /** Heure actuelle "HH:MM" (aujourd'hui seulement) : ligne « maintenant » jaune à sa place */
  now?: string;
  /** Position de la ligne « maintenant », pour y défiler à l'ouverture */
  onNowLayout?: (y: number) => void;
}) {
  const c = useTheme();
  const nowAt = now ? nowIndex(items, now) : -1;
  const nowLine = (
    <View key="now" style={styles.nowRow} onLayout={onNowLayout ? (e) => onNowLayout(e.nativeEvent.layout.y) : undefined} accessibilityLabel={`Maintenant, ${now}`}>
      <Text style={[styles.nowTime, { color: c.accent }]}>{now}</Text>
      <View style={[styles.nowDot, { backgroundColor: c.accent, boxShadow: `0 0 8px ${c.accent}` }]} />
      <View style={[styles.nowLine, { backgroundColor: c.accent }]} />
    </View>
  );
  const rail = (i: number, done: boolean, current: boolean, onPress: (() => void) | undefined, label: string, checked: boolean | undefined) => {
    const line = <View style={[styles.line, { backgroundColor: c.line }, i === 0 && styles.lineFirst, i === items.length - 1 && styles.lineLast]} />;
    if (!onPress)
      return (
        <View style={styles.rail}>
          {line}
          <Dot done={done} current={current} />
        </View>
      );
    return (
      <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked }} aria-checked={checked} accessibilityLabel={label} style={styles.rail}>
        {line}
        <Dot done={done} current={current} />
      </Pressable>
    );
  };
  const timeText = (t: string, done: boolean, current: boolean) => (
    <Text style={[styles.time, { color: current ? c.accent : done ? c.textSecondary : c.text }]}>{t}</Text>
  );

  return (
    <View>
      {untimed.length ? <UntimedSection slots={untimed} onPlan={onPlan} {...a} /> : null}
      {items.map((item, i) => {
        const row = renderItem(item, i);
        return i === nowAt ? [nowLine, row] : row;
      })}
      {nowAt === items.length ? nowLine : null}
    </View>
  );

  function renderItem(item: FlowItem, i: number) {
        if (item.kind !== 'slot') {
          const f = item.kind === 'checkin' ? checkIn : evening;
          if (!f) return null;
          const current = !!f.current && !f.done;
          return (
            <View key={item.kind} onLayout={item.kind === 'journal' && onJournalLayout ? (e) => onJournalLayout(e.nativeEvent.layout.y) : undefined}>
              <View style={styles.row}>
                {timeText(item.time, f.done, current)}
                {rail(i, f.done, current, undefined, '', undefined)}
                <Pressable
                  style={styles.main}
                  onPress={f.onToggle}
                  accessibilityRole="button"
                  aria-expanded={f.open}
                  accessibilityState={{ expanded: f.open }}
                  accessibilityLabel={`${f.title} : ${f.detail}`}>
                  <View style={styles.titleRow}>
                    <Text numberOfLines={1} style={[styles.title, styles.flex, { color: f.done ? c.textSecondary : c.text }]}>
                      {f.done ? `${f.title} ✓` : f.title}
                    </Text>
                    <Text style={[styles.chevron, { color: c.textSecondary }]}>{f.open ? '⌃' : '⌄'}</Text>
                  </View>
                  <Text numberOfLines={1} style={[styles.detail, { color: current ? c.accent : c.textSecondary }]}>
                    {f.detail}
                  </Text>
                </Pressable>
              </View>
              {f.open ? <View style={styles.body}>{f.body}</View> : null}
            </View>
          );
        }
        const s = item.slot;
        const current = s.id === currentId;
        const detail = detailOf(a.data, s);
        return (
          <SwipeToRemove key={s.id} slot={s} onRemove={a.onRemove}>
            {(guard) => (
              <View style={styles.row}>
                {timeText(s.start, s.done, current)}
                {rail(i, s.done, current, guard(() => a.onToggle(s)), `Marquer ${s.title} comme fait`, s.done)}
                <Pressable style={styles.main} onPress={guard(() => a.onOpen(s))} accessibilityRole="button" accessibilityLabel={`${s.title}, ${s.start} à ${s.end}${prioLabel(s.id === a.priorityId)}. Ouvrir`}>
                  <View style={styles.titleRow}>
                    <CategoryDot data={a.data} slot={s} />
                    <Text numberOfLines={2} style={[styles.title, styles.flex, { color: s.done ? c.textSecondary : c.text }]}>
                      <Star on={s.id === a.priorityId} />
                      {s.title}
                    </Text>
                    {s.habitId ? <HabitBadge /> : null}
                  </View>
                  {detail ? (
                    <Text numberOfLines={1} style={[styles.detail, { color: current ? c.accent : c.textSecondary }]}>
                      {detail}
                    </Text>
                  ) : null}
                </Pressable>
              </View>
            )}
          </SwipeToRemove>
        );
  }
}

/** Case carrée d'un bloc sans heure, jaune une fois cochée. */
function Check({ on }: { on: boolean }) {
  const c = useTheme();
  return (
    <View style={[styles.check, { borderColor: on ? c.accent : c.faint, backgroundColor: on ? c.accent : "transparent" }]}>
      {on ? <Text style={[styles.checkMark, { color: c.onAccent }]}>✓</Text> : null}
    </View>
  );
}

/**
 * « Sans horaire », en tête de la frise : tâches et blocs sans heure (séance importée sans heure comprise),
 * ce qui reste à faire d'abord. Case carrée à cocher, toucher le titre ouvre le bloc, appui long → « Planifier »
 * (le bloc reçoit une heure et descend dans la frise : pas de doublon), glisser vers la gauche pour retirer.
 */
function UntimedSection({ slots, onPlan, ...a }: RowActions & { slots: Slot[]; onPlan?: (s: Slot) => void }) {
  const c = useTheme();
  /** Ligne dont le menu d'appui long est ouvert */
  const [menu, setMenu] = useState<string | null>(null);
  const sorted = [...slots.filter((s) => !s.done), ...slots.filter((s) => s.done)];
  const left = slots.filter((s) => !s.done).length;
  return (
    <View style={styles.untimed}>
      <Text style={[styles.section, { color: c.textSecondary }]} accessibilityRole="header" accessibilityLabel={`Sans horaire, ${left} à faire`}>
        {left ? `SANS HORAIRE · ${left}` : "SANS HORAIRE ✓"}
      </Text>
      {sorted.map((s) => {
        const prio = s.id === a.priorityId;
        const detail = [carriedLabel(s.carried), detailOf(a.data, s)].filter(Boolean).join(" · ");
        return (
          <View key={s.id}>
            <SwipeToRemove slot={s} onRemove={a.onRemove}>
              {(guard) => (
                <View style={styles.untimedRow}>
                  <View style={styles.time} />
                  <Pressable
                    onPress={guard(() => a.onToggle(s))}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: s.done }}
                    aria-checked={s.done}
                    accessibilityLabel={`Marquer ${s.title} comme fait`}
                    style={styles.checkHit}>
                    <Check on={s.done} />
                  </Pressable>
                  <Pressable
                    style={styles.main}
                    onPress={guard(() => a.onOpen(s))}
                    onLongPress={onPlan ? guard(() => setMenu(s.id)) : undefined}
                    accessibilityRole="button"
                    accessibilityLabel={`${s.title}, sans horaire${prioLabel(prio)}. Ouvrir`}
                    accessibilityHint={onPlan ? "Appui long : planifier à une heure" : undefined}>
                    <View style={styles.titleRow}>
                      <CategoryDot data={a.data} slot={s} />
                      <Text numberOfLines={2} style={[styles.title, styles.flex, { color: s.done ? c.textSecondary : c.text, textDecorationLine: s.done ? "line-through" : "none" }]}>
                        <Star on={prio} />
                        {s.title}
                      </Text>
                      {s.habitId ? <HabitBadge /> : null}
                    </View>
                    {detail ? (
                      <Text numberOfLines={1} style={[styles.detail, { color: c.textSecondary }]}>
                        {detail}
                      </Text>
                    ) : null}
                  </Pressable>
                </View>
              )}
            </SwipeToRemove>
            {menu === s.id && onPlan ? (
              <Row style={styles.menu}>
                <Button
                  label="Planifier"
                  variant="small"
                  onPress={() => {
                    setMenu(null);
                    onPlan(s);
                  }}
                />
                <Button label="Annuler" variant="small" onPress={() => setMenu(null)} />
                <Text style={[styles.menuHint, { color: c.textSecondary }]} numberOfLines={1}>{`« ${s.title} » à une heure`}</Text>
              </Row>
            ) : null}
          </View>
        );
      })}
      <View style={[styles.sectionLine, { backgroundColor: c.line }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  untimed: { marginBottom: Spacing.one },
  section: { marginLeft: 46, fontSize: 11, fontWeight: "700", letterSpacing: 1.2, marginBottom: 2 },
  sectionLine: { height: StyleSheet.hairlineWidth, marginLeft: 46, marginTop: Spacing.one },
  untimedRow: { flexDirection: "row", alignItems: "stretch", minHeight: 52 },
  menu: { alignItems: "center", paddingLeft: 90, paddingBottom: Spacing.two, flexWrap: "wrap" },
  menuHint: { flexShrink: 1, fontSize: 12 },
  row: { flexDirection: "row", alignItems: "stretch", minHeight: 60 },
  time: {
    width: 46,
    paddingTop: 12,
    fontFamily: Display.medium,
    fontSize: 14,
    fontVariant: ["tabular-nums"],
  },
  rail: { width: 44, alignItems: "center" },
  line: { position: "absolute", top: 0, bottom: 0, width: 1 },
  lineFirst: { top: 18 },
  lineLast: { bottom: undefined, height: 18 },
  flex: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  chevron: { fontSize: 14, width: 16, textAlign: "center" },
  body: { paddingTop: 4, paddingBottom: 12, gap: 10 },
  doneDot: {
    marginTop: 11,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  doneMark: { fontSize: 10, lineHeight: 12, fontWeight: "700" },
  dot: {
    marginTop: 13,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  main: { flex: 1, paddingVertical: 9, gap: 2, justifyContent: "center" },
  title: { fontSize: 16, fontWeight: "500" },
  detail: { fontSize: 13 },
  checkHit: { width: 44, alignItems: "center", justifyContent: "center" },
  check: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  checkMark: { fontSize: 14, fontWeight: "700" },
  actions: { flexDirection: "row", gap: 4, paddingLeft: 6 },
  lift: { borderWidth: 1, borderRadius: 12 },
  hidden: { opacity: 0, pointerEvents: "none" },
  action: {
    width: 104,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  actionText: { fontSize: 13, fontWeight: "600", textAlign: "center" },
  badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 },
  badgeText: { fontSize: 10, fontWeight: "600", letterSpacing: 0.4 },
  catDot: { width: 8, height: 8, borderRadius: 4 },
  nowRow: { flexDirection: "row", alignItems: "center", height: 22 },
  nowTime: { width: 46, fontFamily: Display.bold, fontSize: 12, fontVariant: ["tabular-nums"] },
  nowDot: { width: 10, height: 10, borderRadius: 5, marginLeft: 17, marginRight: -2 },
  nowLine: { flex: 1, height: 2, borderRadius: 1 },
});
