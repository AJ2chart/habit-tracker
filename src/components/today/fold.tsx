import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

/** Section repliée : une ligne (titre, résumé, chevron) qui déplie son contenu en dessous. */
export function Fold({
  title,
  summary,
  open,
  onToggle,
  onLayout,
  children,
}: {
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  onLayout?: (e: LayoutChangeEvent) => void;
  children: ReactNode;
}) {
  const c = useTheme();
  return (
    <View onLayout={onLayout} style={[styles.wrap, { borderTopColor: c.line }]}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        accessibilityLabel={`${title} : ${summary}`}
        style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
        <Text style={[styles.title, { color: c.text }]}>{title}</Text>
        <Text style={[styles.summary, { color: c.textSecondary }]} numberOfLines={1}>
          {summary}
        </Text>
        <Text style={[styles.chevron, { color: c.textSecondary }]}>{open ? '⌃' : '⌄'}</Text>
      </Pressable>
      {open ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderTopWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  title: { fontSize: 16, fontWeight: '500' },
  summary: { flex: 1, fontSize: 14, textAlign: 'right' },
  chevron: { fontSize: 18, width: 22, textAlign: 'center' },
  body: { paddingBottom: 16 },
});
