import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { NoteSymbol } from '@/components/notepad/note-icon';
import { Display, Gradients, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** Accueil de Réglages (lot 14) : groupes de lignes courtes, chacune ouvre son sous-écran. */

/** Groupe titré (« MA JOURNÉE ») ; sans titre : carte seule. */
export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  const c = useTheme();
  const rows = (Array.isArray(children) ? children : [children]).filter(Boolean);
  return (
    <View style={styles.group}>
      {title ? <Text style={[styles.groupTitle, { color: c.textSecondary }]} numberOfLines={1}>{title}</Text> : null}
      <View style={[styles.box, { backgroundColor: c.backgroundElement, backgroundImage: Gradients.card, borderColor: c.cardBorder, borderTopColor: c.cardHighlight }]}>
        {rows.map((row, i) => (
          <View key={i} style={i > 0 && { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth }}>
            {row}
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * Ligne : icône au trait (nom dans la collection, ex. « bedtime »), titre, ligne d'aide, état à droite et › si elle ouvre un sous-écran.
 * `value` : texte (heure, nombre, date) ou pastilles ; sans `onPress`, simple ligne d'information.
 */
export function SettingsRow({
  icon,
  title,
  help,
  value,
  onPress,
}: {
  icon: string;
  title: string;
  help: string;
  value?: ReactNode;
  onPress?: () => void;
}) {
  const c = useTheme();
  const content = (
    <>
      <View style={[styles.icon, { backgroundColor: c.backgroundSelected }]}>
        <NoteSymbol name={icon} size={20} color={c.accent} />
      </View>
      <View style={styles.texts}>
        <Text style={[styles.title, { color: c.text }]}>{title}</Text>
        <Text style={[styles.help, { color: c.textSecondary }]}>{help}</Text>
      </View>
      {typeof value === 'string' ? (
        <Text style={[styles.value, { color: c.textSecondary }]}>{value}</Text>
      ) : (
        value
      )}
      {onPress ? <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text> : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{content}</View>;
  const label = typeof value === 'string' ? `${title} : ${value}` : title;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      {content}
    </Pressable>
  );
}

/** Ligne d'information « Version  1.7.1 » (À propos). */
export function InfoLine({ label, value }: { label: string; value: string }) {
  const c = useTheme();
  return (
    <View style={styles.info}>
      <Text style={[styles.infoLabel, { color: c.text }]}>{label}</Text>
      <Text style={[styles.value, { color: c.textSecondary }]}>{value}</Text>
    </View>
  );
}

/** Pastilles de couleur des catégories (4 au plus). */
export function ColorDots({ colors }: { colors: string[] }) {
  return (
    <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {colors.slice(0, 4).map((col, i) => (
        <View key={i} style={[styles.dot, { backgroundColor: col }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: Spacing.one },
  groupTitle: { fontSize: 11, letterSpacing: 0.7, marginLeft: 4, fontWeight: '600' },
  box: { borderWidth: 1, borderRadius: Radius.card, paddingHorizontal: 14, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 6 },
  icon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1, minWidth: 0, gap: 1 },
  title: { fontSize: 15 },
  help: { fontSize: 12, lineHeight: 16 },
  value: { fontSize: 14, fontFamily: Display.regular, flexShrink: 1, maxWidth: '45%', textAlign: 'right' },
  chevron: { fontSize: 20, lineHeight: 22, marginLeft: -4 },
  info: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two, minHeight: 44 },
  infoLabel: { fontSize: 14, flexShrink: 1 },
  dots: { flexDirection: 'row', gap: 3 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
