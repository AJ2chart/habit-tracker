import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Row } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Habit, TodoItem, TodoSummary } from '@/logic';

/** Case à cocher ronde-carrée, jaune une fois cochée. */
function Check({ on }: { on: boolean }) {
  const c = useTheme();
  return (
    <View style={[styles.check, { borderColor: on ? c.accent : c.faint, backgroundColor: on ? c.accent : 'transparent' }]}>
      {on ? <Text style={[styles.checkMark, { color: c.onAccent }]}>✓</Text> : null}
    </View>
  );
}

/**
 * Carte des habitudes, sous la priorité, avant la frise : « Habitudes X/Y · Gérer » (seul accès à la gestion et
 * à l'ajout d'habitudes), puis les habitudes sans bloc ce jour-là (une habitude planifiée à une heure est dans
 * la frise ; les tâches sans heure sont dans la section « Sans horaire » de la frise, lot 7).
 * Case à cocher (une habitude cochée ici est la même donnée qu'ailleurs), appui long → « Planifier ».
 */
export function TodoCard({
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
  /** Ligne dont le menu d'appui long est ouvert */
  const [menu, setMenu] = useState<string | null>(null);
  const habits = items.filter((i) => i.kind === 'habit');
  const { habitsDone, habitsTotal } = summary;

  const planMenu = (key: string, onPlan: () => void, title: string) =>
    menu === key ? (
      <Row style={styles.menu}>
        <Button
          label="Planifier"
          variant="small"
          onPress={() => {
            setMenu(null);
            onPlan();
          }}
        />
        <Button label="Annuler" variant="small" onPress={() => setMenu(null)} />
        <Text style={[styles.menuHint, { color: c.textSecondary }]} numberOfLines={1}>{`« ${title} » à une heure`}</Text>
      </Row>
    ) : null;

  const renderItem = (item: TodoItem) => {
    if (item.kind !== 'habit') return null;
    const h = item.habit;
    const key = `h-${h.id}`;
    return (
      <View key={key}>
        <View style={styles.row}>
          <Pressable
            onPress={() => onToggleHabit(h, !item.done)}
            onLongPress={() => setMenu(key)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: item.done }}
            aria-checked={item.done}
            accessibilityLabel={h.name}
            accessibilityHint="Appui long : planifier à une heure"
            style={styles.rowPress}>
            <View style={styles.checkHit}>
              <Check on={item.done} />
            </View>
            <View style={styles.main}>
              <Text numberOfLines={2} style={[styles.title, { color: item.done ? c.textSecondary : c.text, textDecorationLine: item.done ? 'line-through' : 'none' }]}>
                {h.name}
              </Text>
            </View>
          </Pressable>
        </View>
        {planMenu(key, () => onPlanHabit(h), h.name)}
      </View>
    );
  };

  return (
    <Card style={styles.card}>
      <Pressable
        onPress={onManageHabits}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Gérer les habitudes"
        accessibilityHint={habitsTotal ? `${habitsDone} sur ${habitsTotal} cochées` : 'Aucune habitude : en ajouter une'}
        style={({ pressed }) => [styles.habits, pressed && { opacity: 0.5 }]}>
        <Text style={[styles.habitsText, { color: c.textSecondary }]} numberOfLines={1}>
          {'Habitudes '}
          {habitsTotal ? <Text style={[styles.count, { color: habitsDone === habitsTotal ? c.accent : c.text }]}>{`${habitsDone}/${habitsTotal}`}</Text> : null}
          <Text style={{ color: c.goal }}>{habitsTotal ? ' · Gérer' : '· Gérer'}</Text>
        </Text>
      </Pressable>
      {habits.map(renderItem)}
      {!habitsTotal ? <Text style={[styles.detail, { color: c.textSecondary }]}>Aucune habitude pour l’instant : « Gérer » pour en ajouter une.</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.one },
  habits: { minHeight: 32, justifyContent: 'center' },
  habitsText: { fontSize: 13, fontWeight: '600' },
  count: { fontFamily: Display.bold, fontSize: 15, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', alignItems: 'stretch', minHeight: 52 },
  rowPress: { flex: 1, flexDirection: 'row', alignItems: 'stretch' },
  checkHit: { width: 44, alignItems: 'center', justifyContent: 'center' },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  checkMark: { fontSize: 14, fontWeight: '700' },
  main: { flex: 1, paddingVertical: 8, gap: 2, justifyContent: 'center' },
  title: { flexShrink: 1, fontSize: 16, fontWeight: '500' },
  detail: { fontSize: 13 },
  menu: { alignItems: 'center', paddingLeft: 44, paddingBottom: Spacing.two, flexWrap: 'wrap' },
  menuHint: { flexShrink: 1, fontSize: 12 },
});
