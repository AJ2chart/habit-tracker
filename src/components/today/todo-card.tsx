import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Card, Row } from '@/components/ui';
import { CategoryDot, HabitBadge, prioLabel, Star, SwipeToRemove, type RemoveMode } from '@/components/today/timeline';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { blockDetail, carriedLabel, slotNote, type Data, type Habit, type Slot, type TodoItem, type TodoSummary } from '@/logic';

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
 * Carte « À faire aujourd'hui », sous la priorité et avant la frise : tâches sans heure, puis habitudes
 * sans bloc ce jour-là (marque « habitude »). En-tête : tâches restantes en jaune, « Habitudes X/Y · Gérer »
 * à droite (seul accès à la gestion et à l'ajout d'habitudes). Ajout en une ligne (Entrée ajoute et garde le clavier dans le champ), case à cocher (une habitude
 * cochée ici est la même donnée qu'ailleurs), « reportée ×N » pour une tâche reportée, appui long
 * → « Planifier » (la tâche devient un bloc à une heure), glisser vers la gauche pour retirer.
 */
export function TodoCard({
  items,
  summary,
  onManage,
  data,
  priorityId,
  onAdd,
  onToggleSlot,
  onToggleHabit,
  onOpen,
  onRemove,
  onPlanSlot,
  onPlanHabit,
}: {
  items: TodoItem[];
  summary: TodoSummary;
  onManage: () => void;
  data: Data;
  priorityId: string | null;
  onAdd: (title: string) => void;
  onToggleSlot: (s: Slot) => void;
  onToggleHabit: (h: Habit, on: boolean) => void;
  onOpen: (s: Slot) => void;
  onRemove: (s: Slot, mode: RemoveMode) => void;
  onPlanSlot: (s: Slot) => void;
  onPlanHabit: (h: Habit) => void;
}) {
  const c = useTheme();
  const [text, setText] = useState('');
  /** Ligne dont le menu d'appui long est ouvert */
  const [menu, setMenu] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  const submit = () => {
    const t = text.trim();
    if (!t) return;
    onAdd(t);
    setText('');
    // Reste dans le champ pour enchaîner les ajouts (le téléphone le garde déjà ; la version web le perd à Entrée).
    input.current?.focus();
  };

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

  return (
    <Card style={styles.section}>
      {/* Petit écran : « Habitudes X/Y · Gérer » passe à la ligne plutôt que de couper le titre. */}
      <View style={styles.head}>
        <View style={styles.headLeft}>
          <Text style={[styles.kicker, { color: c.textSecondary }]}>À FAIRE AUJOURD’HUI</Text>
          {summary.tasksLeft ? (
            <Text style={[styles.count, { color: c.accent }]} accessibilityLabel={`${summary.tasksLeft} ${summary.tasksLeft > 1 ? 'tâches restantes' : 'tâche restante'}`}>
              {String(summary.tasksLeft)}
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={onManage}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Gérer les habitudes"
          accessibilityHint={summary.habitsTotal ? `${summary.habitsDone} sur ${summary.habitsTotal} cochées` : 'Aucune habitude : en ajouter une'}
          style={({ pressed }) => [styles.habits, pressed && { opacity: 0.5 }]}>
          <Text style={[styles.habitsText, { color: c.textSecondary }]} numberOfLines={1}>
            {'Habitudes '}
            {summary.habitsTotal ? (
              <Text style={[styles.habitsCount, { color: summary.habitsDone === summary.habitsTotal ? c.accent : c.text }]}>{`${summary.habitsDone}/${summary.habitsTotal}`}</Text>
            ) : null}
            <Text style={{ color: c.goal }}>{summary.habitsTotal ? ' · Gérer' : '· Gérer'}</Text>
          </Text>
        </Pressable>
      </View>

      <TextInput
        ref={input}
        value={text}
        onChangeText={setText}
        onSubmitEditing={submit}
        submitBehavior="submit"
        // Version web : elle ne connaît pas submitBehavior et quitte le champ à Entrée sans cette option.
        blurOnSubmit={false}
        returnKeyType="done"
        placeholder="+ Ajouter une tâche"
        placeholderTextColor={c.textSecondary}
        accessibilityLabel="Ajouter une tâche"
        maxLength={80}
        style={[styles.add, { color: c.text, backgroundColor: c.background, borderColor: text ? c.accent : c.line }]}
      />
      {summary.allDone ? <Text style={[styles.allDone, { color: c.textSecondary }]}>Tout est fait ✓</Text> : null}

      {items.map((item, i) => {
        if (item.kind === 'habit') {
          const h = item.habit;
          const key = `h-${h.id}`;
          // Fine séparation entre les tâches et le groupe des habitudes.
          const first = i > 0 && items[i - 1].kind === 'slot';
          return (
            <View key={key} style={first ? [styles.groupStart, { borderTopColor: c.line }] : undefined}>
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
                    <View style={styles.titleRow}>
                      <Text numberOfLines={2} style={[styles.title, { color: item.done ? c.textSecondary : c.text, textDecorationLine: item.done ? 'line-through' : 'none' }]}>
                        {h.name}
                      </Text>
                      <HabitBadge />
                    </View>
                  </View>
                </Pressable>
              </View>
              {planMenu(key, () => onPlanHabit(h), h.name)}
            </View>
          );
        }
        const s = item.slot;
        const key = `s-${s.id}`;
        const detail = [carriedLabel(s.carried), blockDetail({ ...s, note: slotNote(data, s) })].filter(Boolean).join(' · ');
        const prio = s.id === priorityId;
        return (
          <View key={key}>
            <SwipeToRemove slot={s} onRemove={onRemove}>
              {(guard) => (
                <View style={styles.row}>
                  <Pressable
                    onPress={guard(() => onToggleSlot(s))}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: s.done }}
                    aria-checked={s.done}
                    accessibilityLabel={`Marquer ${s.title} comme fait`}
                    style={styles.checkHit}>
                    <Check on={s.done} />
                  </Pressable>
                  <Pressable
                    style={styles.main}
                    onPress={guard(() => onOpen(s))}
                    onLongPress={guard(() => setMenu(key))}
                    accessibilityRole="button"
                    accessibilityLabel={`${s.title}, à faire aujourd’hui${prioLabel(prio)}. Ouvrir`}
                    accessibilityHint="Appui long : planifier à une heure">
                    <View style={styles.titleRow}>
                      <CategoryDot data={data} slot={s} />
                      <Text numberOfLines={2} style={[styles.title, { color: s.done ? c.textSecondary : c.text, textDecorationLine: s.done ? 'line-through' : 'none' }]}>
                        <Star on={prio} />
                        {s.title}
                      </Text>
                      {s.habitId ? <HabitBadge /> : null}
                    </View>
                    {detail ? (
                      <Text numberOfLines={1} style={[styles.detail, { color: c.textSecondary }]}>
                        {detail}
                      </Text>
                    ) : null}
                  </Pressable>
                </View>
              )}
            </SwipeToRemove>
            {planMenu(key, () => onPlanSlot(s), s.title)}
          </View>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.one },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: Spacing.two, minHeight: 32 },
  headLeft: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 32 },
  kicker: { fontSize: 11, fontWeight: '600', letterSpacing: 1.4 },
  count: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  habits: { marginLeft: 'auto', minHeight: 32, justifyContent: 'center' },
  habitsText: { fontSize: 13, fontWeight: '600' },
  habitsCount: { fontWeight: '800', fontVariant: ['tabular-nums'] },
  allDone: { fontSize: 13, paddingVertical: 2 },
  groupStart: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 2 },
  add: { minHeight: 44, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, fontSize: 15, marginBottom: Spacing.one },
  row: { flexDirection: 'row', alignItems: 'stretch', minHeight: 52 },
  rowPress: { flex: 1, flexDirection: 'row', alignItems: 'stretch' },
  checkHit: { width: 44, alignItems: 'center', justifyContent: 'center' },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  checkMark: { fontSize: 14, fontWeight: '700' },
  main: { flex: 1, paddingVertical: 8, gap: 2, justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flexShrink: 1, fontSize: 16, fontWeight: '500' },
  detail: { fontSize: 13 },
  menu: { alignItems: 'center', paddingLeft: 44, paddingBottom: Spacing.two, flexWrap: 'wrap' },
  menuHint: { flexShrink: 1, fontSize: 12 },
});
