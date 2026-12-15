import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Display, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import type { MorningItem } from "@/logic";

/**
 * Check-in du matin : tant que la routine n'est pas faite, il prend la place de Volt en haut d'Aujourd'hui
 * et montre directement l'étape en cours (nuit, planning, humeur, habitude). Les pastilles des étapes
 * indiquent ce qui est fait ; en toucher une l'affiche.
 */
export function CheckInCard({
  items,
  percent,
  active,
  onPick,
  children,
}: {
  items: MorningItem[];
  percent: number;
  /** Étape affichée */
  active: MorningItem | undefined;
  onPick: (key: string) => void;
  /** Contenu de l'étape affichée */
  children: ReactNode;
}) {
  const c = useTheme();
  const done = items.filter((i) => i.done).length;
  return (
    <View style={styles.outer}>
      <View
        style={[
          styles.wrap,
          { borderColor: c.accent, backgroundColor: c.backgroundElement },
        ]}
      >
        <View style={styles.top}>
          <Text
            style={[styles.kicker, { color: c.accent }]}
          >{`CHECK-IN DU MATIN · ${done}/${items.length}`}</Text>
          <Text
            style={[styles.percent, { color: c.accent }]}
            accessibilityLabel={`Routine chargée à ${percent} %`}
          >{`${percent} %`}</Text>
        </View>
        <View style={styles.steps}>
          {items.map((i) => {
            const on = i.key === active?.key;
            return (
              <Pressable
                key={i.key}
                onPress={() => onPick(i.key)}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                aria-selected={on}
                accessibilityLabel={`Étape ${i.label}${i.done ? ", faite" : ""}`}
                style={({ pressed }) => [
                  styles.step,
                  {
                    borderColor: on ? c.accent : c.line,
                    backgroundColor: i.done
                      ? c.backgroundSelected
                      : "transparent",
                  },
                  pressed && { opacity: 0.6 },
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.stepText,
                    { color: i.done ? c.textSecondary : c.text },
                  ]}
                >
                  {i.done ? `✓ ${i.label}` : i.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {/* L'étape en dessous, en pleine largeur (les choix de la nuit restent lisibles au petit écran). */}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { gap: Spacing.two },
  wrap: {
    borderWidth: 1,
    borderRadius: 20,
    padding: Spacing.three,
    gap: Spacing.two + 2,
  },
  top: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: 8,
  },
  kicker: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: "500",
    letterSpacing: 1.2,
  },
  percent: {
    fontFamily: Display.semibold,
    fontSize: 17,
    fontVariant: ["tabular-nums"],
  },
  steps: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  step: {
    minHeight: 32,
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    maxWidth: "100%",
  },
  stepText: { fontSize: 12, fontWeight: "500" },
});
