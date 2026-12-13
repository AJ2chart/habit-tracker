import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button, Row, TextButton } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Habit, TodoItem, TodoSummary } from '@/logic';

/**
 * Habitudes du jour (lot 7, en section propre au-dessus du planning depuis les lots 11-12) : en-tête « HABITUDES X/Y · Gérer »,
 * puis les habitudes sans bloc ce jour-là en
 * texte discret qu'on touche pour cocher (○ à faire, ✓ fait, grisé), sur une rangée qui défile de côté s'il
 * y en a beaucoup. Une habitude planifiée à une heure est dans la frise. Appui long → « Planifier ».
 */
export function HabitsLine({
  items,
  onToggleHabit,
  onPlanHabit,
  summary,
  onManageHabits,
}: {
  items: TodoItem[];
  onToggleHabit: (h: Habit, on: boolean) => void;
  onPlanHabit: (h: Habit) => void;
  /** Habitudes cochées / actives ce jour (celles de la frise comprises) */
  summary: TodoSummary;
  onManageHabits: () => void;
}) {
  const c = useTheme();
  /** Habitude dont le menu d'appui long est ouvert */
  const [menu, setMenu] = useState<Habit | null>(null);
  const habits = items.flatMap((i) => (i.kind === 'habit' ? [i] : []));
  const { habitsDone, habitsTotal } = summary;

  return (
    <View>
      {/* Lot 12 : en-tête comme les autres sections (titre gris à gauche, action à droite). */}
      <View style={styles.headRow}>
        <Text style={[styles.kicker, { color: c.textSecondary }]} numberOfLines={1}>
          {'HABITUDES'}
          {habitsTotal ? <Text style={[styles.count, { color: habitsDone === habitsTotal ? c.accent : c.text }]}>{`  ${habitsDone}/${habitsTotal}`}</Text> : null}
        </Text>
        <TextButton label="Gérer" onPress={onManageHabits} accessibilityLabel="Gérer les habitudes" />
      </View>
      <View style={styles.line}>
        {habits.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.flex} contentContainerStyle={styles.items}
            // Rangée qui défile de côté exprès (tolérée par le contrôle visuel).
            {...({ dataSet: { defile: 'lateral' } } as object)}>
            {habits.map(({ habit: h, done }) => (
              <Pressable
                key={h.id}
                onPress={() => onToggleHabit(h, !done)}
                onLongPress={() => setMenu(h)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: done }}
                aria-checked={done}
                accessibilityLabel={h.name}
                accessibilityHint="Appui long : planifier à une heure"
                style={({ pressed }) => [styles.item, pressed && { opacity: 0.5 }]}>
                <Text style={[styles.mark, { color: done ? c.textSecondary : c.faint }]}>{done ? '✓' : '○'}</Text>
                <Text numberOfLines={1} style={[styles.name, { color: done ? c.textSecondary : c.text }]}>
                  {h.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        {/* Lot 13 : léger fondu au bord droit, pour montrer que la rangée continue (sans bibliothèque de dégradé). */}
        {habits.length > 2 ? (
          <View pointerEvents="none" style={styles.fade}>
            {FADE.map((a) => (
              <View key={a} style={[styles.fadeStep, { backgroundColor: `${c.background}${a}` }]} />
            ))}
          </View>
        ) : null}
      </View>
      {menu ? (
        <Row style={styles.menu}>
          <Button
            label="Planifier"
            variant="small"
            onPress={() => {
              setMenu(null);
              onPlanHabit(menu);
            }}
          />
          <Button label="Annuler" variant="small" onPress={() => setMenu(null)} />
          <Text style={[styles.hint, { color: c.textSecondary }]} numberOfLines={1}>{`« ${menu.name} » à une heure`}</Text>
        </Row>
      ) : null}
      {!habitsTotal ? <Text style={[styles.hint, { color: c.textSecondary }]}>Aucune habitude pour l’instant : « Gérer » pour en ajouter une.</Text> : null}
    </View>
  );
}

/** Opacités du fondu (hexadécimal), de transparent à opaque. */
const FADE = ['22', '55', '88', 'BB', 'EE'];

const styles = StyleSheet.create({
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 },
  kicker: { fontSize: 11, fontWeight: '600', letterSpacing: 1.4 },
  line: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  fade: { position: 'absolute', right: 0, top: 0, bottom: 0, flexDirection: 'row' },
  fadeStep: { width: 5 },
  flex: { flex: 1 },
  count: { fontFamily: Display.bold, fontSize: 15, fontVariant: ['tabular-nums'] },
  items: { alignItems: 'center', gap: Spacing.three },
  item: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44 },
  mark: { fontSize: 13, fontWeight: '700' },
  name: { fontSize: 14, maxWidth: 160 },
  menu: { alignItems: 'center', paddingBottom: Spacing.one, flexWrap: 'wrap' },
  hint: { flexShrink: 1, fontSize: 12 },
});
