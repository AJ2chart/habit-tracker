import { useRef, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Swipeable, {
  type SwipeableMethods,
} from "react-native-gesture-handler/ReanimatedSwipeable";

import { Display } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { blockDetail, type Data, type Slot } from "@/logic";

/** Ce qu'on fait d'un bloc retiré : seulement ce jour-là, ou toute la répétition à partir de ce jour. */
export type RemoveMode = "today" | "stop";

type RowActions = {
  data: Data;
  onToggle: (s: Slot) => void;
  onOpen: (s: Slot) => void;
  onRemove: (s: Slot, mode: RemoveMode) => void;
};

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
  const action = (label: string, mode: RemoveMode, strong: boolean) => (
    <Pressable
      key={mode}
      onPress={() => act(mode)}
      accessibilityRole="button"
      accessibilityLabel={`${label} : ${slot.title}`}
      style={({ pressed }) => [
        styles.action,
        { backgroundColor: strong ? c.warn : c.backgroundSelected },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Text
        style={[styles.actionText, { color: strong ? c.onAccent : c.text }]}
      >
        {label}
      </Text>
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
                action("Juste aujourd’hui", "today", false),
                action("Ne plus répéter", "stop", true),
              ]
            : action("Retirer", "today", true)}
        </View>
      )}
    >
      {children(guard)}
    </Swipeable>
  );
}

const habitOf = (data: Data, s: Slot) =>
  s.habitId ? data.habits.find((h) => h.id === s.habitId)?.name : undefined;

/** Frise des blocs avec une heure : heure, point, titre, détail ; blocs faits barrés. */
export function Timeline({
  slots,
  currentId,
  ...a
}: RowActions & { slots: Slot[]; currentId: string | null }) {
  const c = useTheme();
  return (
    <View>
      {slots.map((s, i) => {
        const current = s.id === currentId;
        const detail = blockDetail(s, habitOf(a.data, s));
        return (
          <SwipeToRemove key={s.id} slot={s} onRemove={a.onRemove}>
            {(guard) => (
              <View style={styles.row}>
                <Text
                  style={[
                    styles.time,
                    {
                      color: current
                        ? c.accent
                        : s.done
                          ? c.textSecondary
                          : c.text,
                    },
                  ]}
                >
                  {s.start}
                </Text>
                <Pressable
                  onPress={guard(() => a.onToggle(s))}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: s.done }}
                  aria-checked={s.done}
                  accessibilityLabel={`Marquer ${s.title} comme fait`}
                  style={styles.rail}
                >
                  <View
                    style={[
                      styles.line,
                      { backgroundColor: c.line },
                      i === 0 && styles.lineFirst,
                      i === slots.length - 1 && styles.lineLast,
                    ]}
                  />
                  <View
                    style={[
                      styles.dot,
                      s.done
                        ? {
                            backgroundColor: c.textSecondary,
                            borderColor: c.textSecondary,
                          }
                        : current
                          ? {
                              backgroundColor: c.accent,
                              borderColor: c.accent,
                              boxShadow: `0 0 10px ${c.accent}`,
                            }
                          : {
                              backgroundColor: c.background,
                              borderColor: c.faint,
                            },
                    ]}
                  />
                </Pressable>
                <Pressable
                  style={styles.main}
                  onPress={guard(() => a.onOpen(s))}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.title}, ${s.start} à ${s.end}. Ouvrir`}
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
                    {s.title}
                  </Text>
                  {detail ? (
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.detail,
                        { color: current ? c.accent : c.textSecondary },
                      ]}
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
                  accessibilityLabel={`${s.title}, dans la journée. Ouvrir`}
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
  actions: { flexDirection: "row" },
  hidden: { opacity: 0, pointerEvents: "none" },
  action: {
    width: 104,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  actionText: { fontSize: 13, fontWeight: "600", textAlign: "center" },
});
