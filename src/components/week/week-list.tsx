import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { Sheet } from '@/components/ui';
import { MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fitLine, fromKey, textWidth, type ToPlace } from '@/logic';

const SIDE = 24;
const PAD = 9;
const ICON = 17;
const GAP = 6;
const TEXT = 16;
const HEAD = 44;
const ACTIONS = 44;
const TITLE_MAX = 60;

/** Les tâches sur deux rangées au plus, et la hauteur de la liste : assez pour « quel jour ? », pour que rien ne bouge quand on touche. */
export function useWeekList(items: ToPlace[], picking: boolean) {
  const { width, fontScale } = useWindowDimensions();
  const more = (n: number) => 2 * PAD + textWidth(`+${n}`, TEXT * fontScale);
  const room = Math.min(width, MaxContentWidth) - 2 * (SIDE - PAD);
  const fit = fitLine(
    items.map((x) => 2 * PAD + ICON + GAP + textWidth(x.title, TEXT * fontScale)),
    items.map((x) => (x.missed ? 'rate' : 'avenir')),
    room,
    more,
  );
  const line = Math.round((fit.rows.length > 1 ? 32 : 40) * fontScale);
  const height = 4 + HEAD + (fit.rows.length ? fit.rows.length * line + 4 : 0);
  // Un raté qu'on cale dans une semaine sans liste : la place de ses actions.
  return { ...fit, line, height: picking ? Math.max(height, 4 + HEAD + ACTIONS) : height };
}

/** ✕ : raté cette semaine ; rond vide : tâche sans jour. */
function Mark({ item }: { item: ToPlace }) {
  const c = useTheme();
  return item.missed ? <LineIcon name="croix" size={ICON} color={c.miss} /> : <View style={[styles.round, { borderColor: c.textSecondary }]} />;
}

type Props = {
  items: ToPlace[];
  fit: ReturnType<typeof useWeekList>;
  title: string;
  /** Tâche touchée : on choisit son jour */
  pick: ToPlace | null;
  /** À la place de « quel jour ? » : pourquoi elle ne change plus de jour */
  stuck: string | null;
  onPick: (x: ToPlace | null) => void;
  /** Ce qu'on peut faire de la tâche touchée, en plus de la caler */
  actions: { label: string; onPress: () => void; danger?: boolean }[];
  adding: boolean;
  onAdding: (open: boolean) => void;
  onAdd: (title: string) => void;
  /** Ligne « Annuler », à la place du titre */
  note: ReactNode;
};

/** « À caler cette semaine » (lot 63b), entre l'image et les jours : toucher une tâche, puis un jour. */
export function WeekList({ items, fit, title, pick, stuck, onPick, actions, adding, onAdding, onAdd, note }: Props) {
  const c = useTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [draft, setDraft] = useState('');
  const [all, setAll] = useState(false);
  const add = () => {
    const text = draft.trim();
    if (!text) return onAdding(false);
    setDraft('');
    onAdd(text);
    input.current?.focus();
  };

  if (pick)
    return (
      <View style={[styles.box, { height: fit.height }]}>
        <View style={styles.head}>
          <Text numberOfLines={1} style={[styles.pickTitle, styles.shrink, { color: c.text }]}>
            {pick.title}
          </Text>
          <Text style={[styles.pickTitle, styles.keep, { color: c.text }]}>{`\u00a0: ${stuck ?? 'quel jour\u00a0?'}`}</Text>
          <Pressable onPress={() => onPick(null)} accessibilityRole="button" accessibilityLabel="Ne rien changer" style={({ pressed }) => [styles.icon, pressed && styles.pressed]}>
            <LineIcon name="croix" size={20} color={c.text} />
          </Pressable>
        </View>
        <View style={styles.actions}>
          {actions.map((a) => (
            <Pressable key={a.label} onPress={a.onPress} accessibilityRole="button" style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
              <Text style={[styles.actionText, { color: a.danger ? c.miss : c.text }]}>{a.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    );

  return (
    <View style={[styles.box, { height: fit.height }]}>
      <View style={styles.head}>
        {adding ? (
          <>
            <TextInput
              ref={input}
              autoFocus
              value={draft}
              onChangeText={setDraft}
              onBlur={() => draft.trim() || onAdding(false)}
              onSubmitEditing={add}
              maxLength={TITLE_MAX}
              submitBehavior="submit"
              // La version web ne connaît que l’ancien nom : sans lui, Entrée ferait perdre le curseur.
              {...({ blurOnSubmit: false } as object)}
              returnKeyType="done"
              placeholder="Quoi, cette semaine ?"
              placeholderTextColor={c.textSecondary}
              accessibilityLabel="Nouvelle tâche de la semaine"
              style={[styles.input, { color: c.text, borderBottomColor: c.accent }]}
            />
            <Pressable onPress={add} accessibilityRole="button" style={({ pressed }) => [styles.add, pressed && styles.pressed]}>
              <Text style={[styles.addText, { color: draft.trim() ? c.text : c.textSecondary }]}>Ajouter</Text>
            </Pressable>
          </>
        ) : (
          (note ?? (
            <>
              <Text style={[styles.title, { color: c.textSecondary }]}>{items.length ? title : 'Tout est calé'}</Text>
              <Pressable onPress={() => onAdding(true)} accessibilityRole="button" accessibilityLabel="Ajouter une tâche de la semaine" style={({ pressed }) => [styles.icon, pressed && styles.pressed]}>
                <LineIcon name="plus" size={20} color={c.text} />
              </Pressable>
            </>
          ))
        )}
      </View>
      {fit.rows.map((r, n) => (
        <View key={n} style={[styles.line, { height: fit.line }]}>
          {r.map((i) => (
            <Pressable key={items[i].key} onPress={() => onPick(items[i])} accessibilityRole="button" accessibilityLabel={`Caler ${items[i].title}${items[i].missed ? ', pas fait' : ''}`} style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
              <Mark item={items[i]} />
              <Text numberOfLines={1} style={[styles.text, { color: items[i].missed ? c.miss : c.text }]}>
                {items[i].title}
              </Text>
            </Pressable>
          ))}
          {fit.hidden && n === fit.rows.length - 1 ? (
            <Pressable onPress={() => setAll(true)} accessibilityRole="button" accessibilityLabel={`${fit.hidden} de plus. Voir toute la liste`} hitSlop={{ right: 16 }} style={({ pressed }) => [styles.item, styles.keep, pressed && styles.pressed]}>
              <Text numberOfLines={1} style={[styles.text, { color: c.textSecondary }]}>{`+${fit.hidden}`}</Text>
            </Pressable>
          ) : null}
        </View>
      ))}
      <Sheet visible={all} onClose={() => setAll(false)} title={title} light>
        <View>
          {items.map((x) => (
            <Pressable
              key={x.key}
              onPress={() => {
                setAll(false);
                onPick(x);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Caler ${x.title}${x.missed ? ', pas fait' : ''}`}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <Mark item={x} />
              <Text numberOfLines={2} style={[styles.text, styles.flex, { color: x.missed ? c.miss : c.text }]}>
                {x.title}
              </Text>
              {x.missed ? <Text style={[styles.when, { color: c.textSecondary }]}>{`raté ${fromKey(x.missed.day).toLocaleDateString('fr-FR', { weekday: 'long' })}`}</Text> : null}
            </Pressable>
          ))}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  keep: { flexShrink: 0 },
  box: { paddingTop: 4, paddingHorizontal: SIDE - PAD },
  head: { flexDirection: 'row', alignItems: 'center', minHeight: HEAD, paddingLeft: PAD },
  title: { flex: 1, fontSize: 15, lineHeight: 20 },
  pickTitle: { fontSize: 17, lineHeight: 22, fontWeight: '500' },
  icon: { width: 44, height: 44, marginLeft: 'auto', alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'center' },
  item: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0, gap: GAP, paddingHorizontal: PAD },
  text: { fontSize: TEXT, lineHeight: 22, flexShrink: 1 },
  round: { width: 15, height: 15, margin: 1, borderWidth: 1.5, borderRadius: 8 },
  actions: { flex: 1, flexDirection: 'row', alignItems: 'center', columnGap: 16, paddingLeft: PAD },
  action: { minHeight: 40, justifyContent: 'center' },
  actionText: { fontSize: 15, lineHeight: 20 },
  input: { outlineStyle: 'solid', outlineWidth: 0, flex: 1, minWidth: 0, height: 40, padding: 0, borderBottomWidth: 2, fontSize: 16 },
  add: { minHeight: 44, justifyContent: 'center', paddingLeft: 16, paddingRight: PAD },
  addText: { fontSize: 16, lineHeight: 21, fontWeight: '500' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50 },
  when: { fontSize: 15, lineHeight: 20 },
});
