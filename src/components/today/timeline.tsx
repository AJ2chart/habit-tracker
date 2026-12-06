import { useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Swipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";

import { Display } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { blockDetail, type Data, type FlowItem, type Slot } from "@/logic";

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
function Star({ on }: { on: boolean }) {
  const c = useTheme();
  return on ? <Text style={{ color: c.accent }}>{"★ "}</Text> : null;
}
const prioLabel = (on: boolean) => (on ? ", priorité du jour" : "");

/**
 * Ligne qu'on glisse vers la gauche pour la retirer : « Juste aujourd'hui » ou « Ne plus répéter »
 * pour un bloc répété, « Retirer » pour un bloc ponctuel.
 */
function SwipeToRemove({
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

const habitOf = (data: Data, s: Slot) =>
  s.habitId ? data.habits.find((h) => h.id === s.habitId)?.name : undefined;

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
  currentId,
  checkIn,
  evening,
  onJournalLayout,
  ...a
}: RowActions & {
  items: FlowItem[];
  currentId: string | null;
  checkIn?: FixedRow;
  evening?: FixedRow;
  /** Position de la ligne du journal dans la frise, pour y défiler (« Écrire maintenant ») */
  onJournalLayout?: (y: number) => void;
}) {
  const c = useTheme();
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
      {items.map((item, i) => {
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
        const detail = blockDetail(s, habitOf(a.data, s));
        return (
          <SwipeToRemove key={s.id} slot={s} onRemove={a.onRemove}>
            {(guard) => (
              <View style={styles.row}>
                {timeText(s.start, s.done, current)}
                {rail(i, s.done, current, guard(() => a.onToggle(s)), `Marquer ${s.title} comme fait`, s.done)}
                <Pressable style={styles.main} onPress={guard(() => a.onOpen(s))} accessibilityRole="button" accessibilityLabel={`${s.title}, ${s.start} à ${s.end}${prioLabel(s.id === a.priorityId)}. Ouvrir`}>
                  <Text numberOfLines={2} style={[styles.title, { color: s.done ? c.textSecondary : c.text }]}>
                    <Star on={s.id === a.priorityId} />
                    {s.title}
                  </Text>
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
      })}
    </View>
  );
}

/** Blocs « dans la journée » (sans heure) : une case à cocher et le titre. */
export function DayList({ slots, ...a }: RowActions & { slots: Slot[] }) {
  const c = useTheme();
  return (
    <View>
      {slots.map((s) => {
        const detail = blockDetail(s, habitOf(a.data, s));
        return (
          <SwipeToRemove key={s.id} slot={s} onRemove={a.onRemove}>
            {(guard) => (
              <View style={styles.row}>
                <Pressable
                  onPress={guard(() => a.onToggle(s))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: s.done }}
                  aria-checked={s.done}
                  accessibilityLabel={`Marquer ${s.title} comme fait`}
                  style={styles.checkHit}
                >
                  <View
                    style={[
                      styles.check,
                      {
                        borderColor: s.done ? c.accent : c.faint,
                        backgroundColor: s.done ? c.accent : "transparent",
                      },
                    ]}
                  >
                    {s.done ? (
                      <Text style={[styles.checkMark, { color: c.onAccent }]}>
                        ✓
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
                <Pressable
                  style={styles.main}
                  onPress={guard(() => a.onOpen(s))}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.title}, dans la journée${prioLabel(s.id === a.priorityId)}. Ouvrir`}
                >
                  <Text
                    numberOfLines={2}
                    style={[
                      styles.title,
                      {
                        color: s.done ? c.textSecondary : c.text,
                        textDecorationLine: s.done ? "line-through" : "none",
                      },
                    ]}
                  >
                    <Star on={s.id === a.priorityId} />
                    {s.title}
                  </Text>
                  {detail ? (
                    <Text
                      numberOfLines={1}
                      style={[styles.detail, { color: c.textSecondary }]}
                    >
                      {detail}
                    </Text>
                  ) : null}
                </Pressable>
              </View>
            )}
          </SwipeToRemove>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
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
});
