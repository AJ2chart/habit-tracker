import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Card, Row, TextButton } from '@/components/ui';
import { CategoryDot, HabitBadge, prioLabel, Star, SwipeToRemove, type RemoveMode } from '@/components/today/timeline';
import { Display, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { blockDetail, carriedLabel, slotNote, type Data, type Habit, type Slot, type TodoItem } from '@/logic';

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
 * « À faire aujourd'hui », carte mise en avant en haut du planning (grand titre, liseré et pastille jaunes) :
 * les tâches sans heure, puis une partie « Habitudes » (compteur du jour, « Gérer », habitudes sans bloc
 * ce jour-là ; une habitude planifiée à une heure est dans la frise).
 * Ajout en une ligne (Entrée ajoute et garde le clavier dans le champ), case à cocher (une habitude
 * cochée ici est la même donnée qu'ailleurs), « reportée ×N » pour une tâche reportée, appui long
 * → « Planifier » (la tâche devient un bloc à une heure), glisser vers la gauche pour retirer.
 */
export function TodoCard({
  items,
  data,
  priorityId,
  onAdd,
  onToggleSlot,
  onToggleHabit,
  onOpen,
  onRemove,
  onPlanSlot,
  onPlanHabit,
  habitsDone,
  habitsTotal,
  onManageHabits,
}: {
  items: TodoItem[];
  data: Data;
  priorityId: string | null;
  onAdd: (title: string) => void;
  onToggleSlot: (s: Slot) => void;
  onToggleHabit: (h: Habit, on: boolean) => void;
  onOpen: (s: Slot) => void;
  onRemove: (s: Slot, mode: RemoveMode) => void;
  onPlanSlot: (s: Slot) => void;
  onPlanHabit: (h: Habit) => void;
  /** Habitudes cochées ce jour-là, toutes comprises (celles de la frise aussi) */
  habitsDone: number;
  habitsTotal: number;
  onManageHabits: () => void;
}) {
  const c = useTheme();
  const [text, setText] = useState('');
  /** Ligne dont le menu d'appui long est ouvert */
  const [menu, setMenu] = useState<string | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const tasks = items.filter((i) => i.kind === 'slot');
  const habits = items.filter((i) => i.kind === 'habit');
  const left = tasks.filter((i) => i.kind === 'slot' && !i.slot.done).length;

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

  const renderItem = (item: TodoItem) => {
    if (item.kind === 'habit') {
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
                {/* Pas de marque « habitude » : elles sont déjà sous le titre « Habitudes ». */}
                <Text numberOfLines={2} style={[styles.title, { color: item.done ? c.textSecondary : c.text, textDecorationLine: item.done ? 'line-through' : 'none' }]}>
                  {h.name}
                </Text>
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
  };

  return (
    <Card style={{ ...styles.card, borderColor: c.accent }}>
      <View style={styles.head}>
        <Text style={[styles.heading, { color: c.text }]} numberOfLines={1}>
          À faire aujourd’hui
        </Text>
        {tasks.length ? (
          <View style={[styles.pill, { backgroundColor: left ? c.accent : 'transparent', borderColor: c.accent }]}>
            <Text style={[styles.pillText, { color: left ? c.onAccent : c.accent }]} accessibilityLabel={left ? `${left} à faire` : 'Tout est fait'}>
              {left ? String(left) : '✓'}
            </Text>
          </View>
        ) : null}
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

      {tasks.map(renderItem)}

      <View style={[styles.habitsHead, { borderTopColor: c.line }]}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>HABITUDES</Text>
        {habitsTotal ? (
          <Text style={[styles.count, { color: habitsDone === habitsTotal ? c.accent : c.text }]} accessibilityLabel={`${habitsDone} sur ${habitsTotal} cochées`}>
            {`${habitsDone}/${habitsTotal}`}
          </Text>
        ) : null}
        <View style={styles.flex} />
        <TextButton label="Gérer" onPress={onManageHabits} accessibilityLabel="Gérer les habitudes" />
      </View>
      {habits.map(renderItem)}
      {!habitsTotal ? <Text style={[styles.detail, { color: c.textSecondary }]}>Aucune habitude pour l’instant : « Gérer » pour en ajouter une.</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.one, borderWidth: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginBottom: Spacing.one },
  heading: { flexShrink: 1, fontFamily: Display.bold, fontSize: 22, letterSpacing: -0.4 },
  pill: { minWidth: 28, height: 28, borderRadius: 14, borderWidth: 1, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontFamily: Display.bold, fontSize: 15, fontVariant: ['tabular-nums'] },
  habitsHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 44, marginTop: Spacing.one, borderTopWidth: StyleSheet.hairlineWidth },
  flex: { flex: 1 },
  kicker: { fontSize: 11, fontWeight: '600', letterSpacing: 1.4 },
  count: { fontFamily: Display.bold, fontSize: 15, fontVariant: ['tabular-nums'] },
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
