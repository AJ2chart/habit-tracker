import { router, type Href } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { NoteSymbol } from '@/components/notepad/note-icon';
import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { AnalysisTile } from '@/logic';

/** Tuile d'une composante sur l'accueil Analyse (lot 30) : icône, nom, un chiffre clé, une ligne ; ouvre son écran. */
export function SummaryTile({ icon, name, tile, href }: { icon: string; name: string; tile: AnalysisTile; href: Href }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={() => router.push(href)}
      accessibilityRole="button"
      accessibilityLabel={`${name} : ${tile.value} ${tile.unit}, ${tile.line}. Ouvrir`}
      style={({ pressed }) => [styles.tile, { backgroundColor: c.backgroundElement, borderColor: c.cardBorder }, pressed && { opacity: 0.7 }]}>
      <View style={styles.head}>
        <NoteSymbol name={icon} size={18} color={c.accent} />
        <Text style={[styles.name, { color: c.text }]}>{name}</Text>
        <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
      </View>
      <Text style={[styles.value, { color: c.text }]}>{String(tile.value)}</Text>
      <Text style={[styles.unit, { color: c.text }]}>{tile.unit}</Text>
      <Text style={[styles.line, { color: c.textSecondary }]}>{tile.line}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: Radius.card, padding: 14 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: '500' },
  chevron: { fontSize: 18, lineHeight: 20 },
  value: { fontSize: 28, fontWeight: '600', fontVariant: ['tabular-nums'], marginTop: 6 },
  unit: { fontSize: 14 },
  line: { fontSize: 13, lineHeight: 18, marginTop: 2 },
});
