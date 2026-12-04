import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Muted, TextButton } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { brokenStreaks, isChecked, plural, streak, type Data } from '@/logic';

/**
 * Habitudes du jour en chips : un toucher coche ou décoche (chip remplie en jaune une fois cochée).
 * Titre « HABITUDES » avec le compteur X/Y juste à droite, et « Gérer » au bout de la ligne.
 */
export function HabitsCard({
  data,
  day,
  today,
  onToggle,
  onAdd,
  onManage,
}: {
  data: Data;
  day: string;
  today: string;
  onToggle: (habitId: string, on: boolean) => void;
  onAdd: () => void;
  onManage: () => void;
}) {
  const c = useTheme();
  const habits = data.habits.filter((h) => !h.archived);
  const count = habits.filter((h) => isChecked(data, day, h.id)).length;
  // Habitudes sautées 2 jours de suite : signalées sur leur chip plutôt que par un bandeau.
  const late = new Set(day === today ? brokenStreaks(data, today).map((h) => h.id) : []);

  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>HABITUDES</Text>
        {habits.length ? (
          <Text style={[styles.count, { color: count === habits.length ? c.accent : c.text }]} accessibilityLabel={`${count} sur ${habits.length} cochées`}>
            {`${count}/${habits.length}`}
          </Text>
        ) : null}
        <View style={styles.flex} />
        {habits.length ? <TextButton label="Gérer" onPress={onManage} accessibilityLabel="Gérer les habitudes" /> : null}
      </View>
      {habits.length === 0 ? <Muted>Ajoute ta première habitude pour commencer le suivi.</Muted> : null}
      <View style={styles.wrap}>
        {habits.map((h) => {
          const on = isChecked(data, day, h.id);
          const st = day === today ? streak(data, h.id, today) : 0;
          const isLate = !on && late.has(h.id);
          return (
            <Pressable
              key={h.id}
              onPress={() => onToggle(h.id, !on)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              aria-checked={on}
              accessibilityLabel={`${h.name}${st ? `, série de ${plural(st, 'jour')}` : ''}${isLate ? ', pas faite depuis 2 jours' : ''}`}
              style={({ pressed }) => [
                styles.pill,
                { borderColor: on ? c.accent : isLate ? c.warn : c.line, backgroundColor: on ? c.accent : 'transparent' },
                pressed && { opacity: 0.7 },
              ]}>
              <Text numberOfLines={2} style={[styles.name, { color: on ? c.onAccent : c.text }]}>{on ? `✓ ${h.name}` : h.name}</Text>
              {isLate ? (
                // Petit « ! » orange : pas faite depuis 2 jours (le détail est lu par le lecteur d'écran).
                <View style={[styles.warn, { backgroundColor: c.warn }]}>
                  <Text style={[styles.warnText, { color: c.background }]}>!</Text>
                </View>
              ) : null}
              {st > 1 ? <Text style={[styles.streak, { color: on ? c.onAccent : c.textSecondary }]}>{`${st} j`}</Text> : null}
            </Pressable>
          );
        })}
        <Pressable onPress={onAdd} accessibilityRole="button" accessibilityLabel="Nouvelle habitude" style={({ pressed }) => [styles.pill, styles.add, { borderColor: c.line }, pressed && { opacity: 0.6 }]}>
          <Text style={[styles.name, { color: c.textSecondary }]}>+ Habitude</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.two },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two },
  kicker: { fontSize: 11, fontWeight: '600', letterSpacing: 1.4 },
  count: { fontFamily: Display.semibold, fontSize: 14, fontVariant: ['tabular-nums'] },
  flex: { flex: 1 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  // Un nom très long passe sur deux lignes au lieu de sortir de la carte.
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, maxWidth: '100%' },
  add: { borderStyle: 'dashed' },
  name: { fontSize: 14, fontWeight: '500', flexShrink: 1 },
  streak: { fontSize: 12, opacity: 0.8 },
  warn: { width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  warnText: { fontSize: 11, fontWeight: '800', lineHeight: 13 },
});
