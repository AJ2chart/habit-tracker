import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { AUTO_OPEN_SNOOZE_MINUTES, ROUTINE_LABELS, type RoutinePeriod } from '@/logic';

/**
 * Sous la carte d'une routine ouverte automatiquement : « Plus tard » et « Passer aujourd'hui »,
 * discrets (texte gris, petite taille) mais avec une grande zone de toucher.
 * Après un choix, une courte phrase remplace les boutons.
 */
export function RoutineDeferBar({
  period,
  note,
  onSnooze,
  onSkip,
}: {
  period: RoutinePeriod;
  note: string | null;
  onSnooze: () => void;
  onSkip: () => void;
}) {
  const c = useTheme();
  const label = ROUTINE_LABELS[period].toLowerCase();
  if (note)
    return (
      <Text style={[styles.note, { color: c.textSecondary }]} accessibilityLiveRegion="polite">
        {note}
      </Text>
    );
  return (
    <View style={styles.row}>
      <Pressable
        onPress={onSnooze}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={`Plus tard : ne plus ouvrir Aube pendant ${AUTO_OPEN_SNOOZE_MINUTES} minutes (${label})`}
        style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
        <Text style={[styles.text, { color: c.textSecondary }]}>{`Plus tard (${AUTO_OPEN_SNOOZE_MINUTES} min)`}</Text>
      </Pressable>
      <Text style={[styles.text, { color: c.line }]} importantForAccessibility="no">
        ·
      </Text>
      <Pressable
        onPress={onSkip}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={`Passer aujourd'hui (${label})`}
        style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
        <Text style={[styles.text, { color: c.textSecondary }]}>Passer aujourd’hui</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: -4 },
  action: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 4 },
  pressed: { opacity: 0.5 },
  text: { fontSize: 13, fontWeight: '500' },
  note: { fontSize: 13, textAlign: 'right', marginTop: -4 },
});
