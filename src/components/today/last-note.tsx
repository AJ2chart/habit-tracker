import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

/** Note de la veille, après un échec (lot 45b1), en haut du check-in : trois lignes, la toucher la montre en entier. */
export function LastNote({ text }: { text: string }) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <Pressable
      onPress={() => setOpen(!open)}
      accessibilityRole="button"
      accessibilityLabel={`Ta note d’hier soir : ${text}`}
      accessibilityState={{ expanded: open }}
      aria-expanded={open}
      style={({ pressed }) => [styles.box, pressed && { opacity: 0.6 }]}>
      <Text style={[styles.label, { color: c.textSecondary }]}>Ta note d’hier soir</Text>
      <Text style={[styles.text, { color: c.text }]} numberOfLines={open ? undefined : 3}>
        {text}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { minHeight: 44, gap: 4, paddingBottom: 16 },
  label: { fontSize: 13 },
  text: { fontSize: 16, lineHeight: 22 },
});
