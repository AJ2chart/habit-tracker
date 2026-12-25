import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Display, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { noteTitle, taskAgeLabel, type DayNote, type Habit, type NotepadNote, type Slot } from '@/logic';

import { NoteSymbol } from '@/components/notepad/note-icon';

import type { RemoveMode } from './activity-parts';

/** Actions d'un appui long, affichées sous les deux colonnes (trop étroites pour les porter). */
export type ListMenu = { title: string; actions: [string, () => void][] };

const NUM = { fontFamily: Display.medium, fontVariant: ['tabular-nums' as const] };

/** En-tête d'une colonne : « Tâches  2 », action éventuelle à droite. */
function Head({ title, extra, right }: { title: string; extra?: string; right?: ReactNode }) {
  const c = useTheme();
  return (
    <View style={styles.head}>
      <Text style={[styles.kicker, { color: c.textSecondary }]}>{title}</Text>
      {extra ? <Text style={[styles.extra, NUM, { color: c.textSecondary }]}>{extra}</Text> : null}
      <View style={styles.flex} />
      {right}
    </View>
  );
}

/**
 * Habitudes sans heure (lot 16b), colonne de droite au lot 44b : une case par habitude, sans compteur. Appui long → Planifier
 * (lui donner une heure : elle passe dans son temps) ou Gérer. Lot 28 : un petit « + » gris à droite du titre
 * ouvre directement « Nouvelle habitude » ; il ne bouge pas, quel que soit le nombre d'habitudes.
 */
export function HabitsSection({
  habits,
  onToggle,
  onPlan,
  onManage,
  onAdd,
  onMenu,
}: {
  habits: { habit: Habit; done: boolean }[];
  onToggle: (h: Habit, on: boolean) => void;
  onPlan: (h: Habit) => void;
  onManage: () => void;
  onAdd: () => void;
  onMenu: (m: ListMenu) => void;
}) {
  const c = useTheme();
  return (
    <View style={styles.section}>
      <Head
        title="Habitudes"
        right={
          // Gris et petit (pas jaune : un seul bouton jaune par écran).
          <Pressable
            onPress={onAdd}
            accessibilityRole="button"
            accessibilityLabel="Nouvelle habitude"
            style={({ pressed }) => [styles.habitAdd, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.habitAddGlyph, { color: c.textSecondary }]}>+</Text>
          </Pressable>
        }
      />
      <View>
        {habits.length ? (
          habits.map(({ habit: h, done }) => (
            <Pressable
              key={h.id}
              onPress={() => onToggle(h, !done)}
              onLongPress={() =>
                onMenu({
                  title: h.name,
                  actions: [
                    ['Planifier', () => onPlan(h)],
                    ['Gérer les habitudes', onManage],
                  ],
                })
              }
              accessibilityRole="checkbox"
              accessibilityState={{ checked: done }}
              aria-checked={done}
              accessibilityLabel={h.name}
              accessibilityHint="Appui long : planifier à une heure, gérer"
              style={({ pressed }) => [styles.habit, pressed && { opacity: 0.6 }]}>
              <Box on={done} />
              <Text style={[styles.habitName, { color: done ? c.textSecondary : c.text }]}>{h.name}</Text>
            </Pressable>
          ))
        ) : (
          <Text style={[styles.hint, { color: c.textSecondary }]}>Aucune habitude pour l’instant.</Text>
        )}
      </View>
    </View>
  );
}

/** Case carrée d'une tâche ou d'une habitude. */
function Box({ on }: { on: boolean }) {
  const c = useTheme();
  return (
    <View style={[styles.box, on ? { backgroundColor: c.textSecondary, borderColor: c.textSecondary } : { borderColor: c.textSecondary }]}>
      {on ? <Text style={[styles.hmark, { color: c.background }]}>✓</Text> : null}
    </View>
  );
}

/**
 * Tâches sans heure (lot 16b), colonne de gauche au lot 44b : « Tâches  N » ; toutes les tâches pas faites toujours visibles en
 * entier (l'écran défile plutôt que d'en cacher une) ; champ « Ajouter une tâche » sur place ; tâches faites
 * repliées (« 2 faites ⌄ »). Toucher le titre = fiche ; appui long → Planifier / Retirer.
 */
export function TasksSection({
  slots,
  onToggle,
  onOpen,
  onPlan,
  onRemove,
  onAdd,
  onMenu,
  focus = false,
  onFocused,
}: {
  slots: Slot[];
  onToggle: (s: Slot) => void;
  onOpen: (s: Slot) => void;
  onPlan: (s: Slot) => void;
  onRemove: (s: Slot, mode: RemoveMode) => void;
  onAdd: (title: string) => void;
  onMenu: (m: ListMenu) => void;
  /** Widget « + Tâche » : curseur dans le champ, clavier sorti (l'écran défile jusqu'au champ). */
  focus?: boolean;
  /** Appelé une fois le focus donné ; à garder stable (useCallback), sinon le délai repart à chaque rendu. */
  onFocused?: () => void;
}) {
  const c = useTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (!focus) return;
    // Laisse l'écran se dessiner (retour au jour même) avant de donner le focus.
    const t = setTimeout(() => {
      input.current?.focus();
      onFocused?.();
    }, 150);
    return () => clearTimeout(t);
  }, [focus, onFocused]);
  const [doneOpen, setDoneOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const todo = slots.filter((s) => !s.done);
  const done = slots.filter((s) => s.done);
  const add = () => {
    const t = draft.trim();
    if (!t) return;
    onAdd(t);
    setDraft('');
  };
  const row = (s: Slot) => {
    const age = taskAgeLabel(s.carried);
    return (
        <View key={s.id} style={styles.task}>
          <Pressable
            onPress={() => onToggle(s)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: s.done }}
            aria-checked={s.done}
            accessibilityLabel={`Marquer ${s.title} comme fait`}
            hitSlop={8}
            style={styles.boxHit}>
            <Box on={s.done} />
          </Pressable>
          <Pressable
            onPress={() => onOpen(s)}
            onLongPress={() =>
              onMenu({
                title: s.title,
                actions: [
                  ['Planifier', () => onPlan(s)],
                  ...(s.ruleId
                    ? ([
                        ['Juste aujourd’hui', () => onRemove(s, 'today')],
                        ['Ne plus répéter', () => onRemove(s, 'stop')],
                      ] as [string, () => void][])
                    : ([['Retirer', () => onRemove(s, 'today')]] as [string, () => void][])),
                ],
              })
            }
            accessibilityRole="button"
            accessibilityLabel={`${s.title}, sans horaire. Ouvrir`}
            accessibilityHint="Appui long : planifier à une heure ou retirer"
            style={({ pressed }) => [styles.taskMain, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.taskTitle, { color: s.done ? c.textSecondary : c.text, textDecorationLine: s.done ? 'line-through' : 'none' }]}>{s.title}</Text>
            {age ? <Text style={[styles.age, { color: c.textSecondary }]}>{age}</Text> : null}
          </Pressable>
        </View>
    );
  };
  return (
    <View style={styles.section}>
      <Head title="Tâches" extra={todo.length ? String(todo.length) : undefined} />
      {todo.map(row)}
      <View style={[styles.task, styles.add]}>
        {/* Colonne étroite : le « + » laisse sa place au texte dès qu'on écrit. */}
        {draft ? null : <Text style={[styles.plus, { color: c.textSecondary }]}>+</Text>}
        <TextInput
          ref={input}
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          submitBehavior="submit"
          // La version web ne connaît que l’ancien nom : sans lui, Entrée ferait perdre le curseur.
          {...({ blurOnSubmit: false } as object)}
          returnKeyType="done"
          placeholder="Ajouter une tâche"
          placeholderTextColor={c.textSecondary}
          accessibilityLabel="Ajouter une tâche"
          style={[styles.input, { color: c.text }]}
        />
        {draft.trim() ? (
          <Pressable onPress={add} accessibilityRole="button" accessibilityLabel="Valider la tâche" hitSlop={8} style={[styles.addBtn, { backgroundColor: c.backgroundSelected }]}>
            <Text style={[styles.addText, { color: c.text }]}>OK</Text>
          </Pressable>
        ) : null}
      </View>
      {done.length ? (
        <Pressable
          onPress={() => setDoneOpen(!doneOpen)}
          accessibilityRole="button"
          aria-expanded={doneOpen}
          accessibilityState={{ expanded: doneOpen }}
          accessibilityLabel={`${done.length} ${done.length > 1 ? 'faites' : 'faite'}`}
          style={({ pressed }) => [styles.doneLine, pressed && { opacity: 0.6 }]}>
          <Text style={[styles.doneText, { color: c.textSecondary }]}>{`✓ ${done.length} ${done.length > 1 ? 'faites' : 'faite'} ${doneOpen ? '⌃' : '⌄'}`}</Text>
        </Pressable>
      ) : null}
      {doneOpen ? done.map(row) : null}
    </View>
  );
}

/**
 * Notes (lot 16b) : une ligne repliée en bas (« Notes ⌄  2 » et « + ») ; déplier montre les notes du jour
 * puis « Il y a un an ». « + » ouvre la saisie d'une note.
 */
export function NotesFold({
  notes,
  notepad = [],
  onNew,
  onOpen,
  lastYear,
}: {
  notes: DayNote[];
  /** Lot 23c : notes du bloc-notes créées ou modifiées ce jour-là (icône carnet ; toucher = ouvrir la note) */
  notepad?: { note: NotepadNote; time: string }[];
  onNew: () => void;
  onOpen: (id: string) => void;
  /** « Il y a un an » : contenu affiché une fois déplié (absent sans journal l'an dernier) */
  lastYear?: ReactNode;
}) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  const count = notes.length + notepad.length;
  const label = count ? `Notes : ${count}` : 'Notes';
  // Notes du jour et du bloc-notes mêlées par heure, la plus récente d'abord.
  const items = [...notes.map((n) => ({ day: n, time: n.time })), ...notepad.map((p) => ({ pad: p.note, time: p.time }))].sort((a, b) =>
    a.time < b.time ? 1 : a.time > b.time ? -1 : 0,
  );
  return (
    <View>
      <View style={styles.notesRow}>
        <Pressable
          onPress={() => setOpen(!open)}
          accessibilityRole="button"
          aria-expanded={open}
          accessibilityState={{ expanded: open }}
          accessibilityLabel={label}
          style={({ pressed }) => [styles.notesHit, pressed && { opacity: 0.6 }]}>
          <View style={styles.notesIcon}>
            <NoteSymbol name="edit" size={18} color={c.textSecondary} />
          </View>
          <Text style={[styles.notesTitle, { color: c.text }]}>Notes</Text>
          <Text style={[styles.chev, { color: c.textSecondary }]}>{open ? '⌃' : '⌄'}</Text>
          <View style={styles.flex} />
          {count ? <Text style={[styles.count, NUM, { color: c.textSecondary }]}>{count}</Text> : null}
        </Pressable>
        <Pressable onPress={onNew} accessibilityRole="button" accessibilityLabel="Écrire une note" style={({ pressed }) => [styles.round, pressed && { opacity: 0.6 }]}>
          <Text style={[styles.habitAddGlyph, { color: c.textSecondary }]}>+</Text>
        </Pressable>
      </View>
      {open ? (
        <View style={styles.notesBody}>
          {items.length ? (
            items.map((it) =>
              'day' in it && it.day ? (
                <Pressable
                  key={it.day.id}
                  onPress={() => onOpen(it.day.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`Note de ${it.time} : ${it.day.text}. Modifier`}
                  style={({ pressed }) => [styles.note, pressed && { opacity: 0.6 }]}>
                  <Text style={[styles.noteTime, NUM, { color: c.textSecondary }]}>{it.time}</Text>
                  <Text style={[styles.noteText, { color: c.text }]}>{it.day.text}</Text>
                </Pressable>
              ) : 'pad' in it && it.pad ? (
                <Pressable
                  key={`pad-${it.pad.id}`}
                  onPress={() => router.push({ pathname: '/note', params: { id: it.pad.id } })}
                  accessibilityRole="button"
                  accessibilityLabel={`Bloc-notes, ${it.time} : ${noteTitle(it.pad)}. Ouvrir`}
                  style={({ pressed }) => [styles.note, pressed && { opacity: 0.6 }]}>
                  <Text style={[styles.noteTime, NUM, { color: c.textSecondary }]}>{it.time}</Text>
                  <View style={styles.padIcon}>
                    <NoteSymbol name="book_2" size={15} color={c.textSecondary} />
                  </View>
                  <Text style={[styles.noteText, { color: c.text }]} numberOfLines={2}>
                    {noteTitle(it.pad)}
                  </Text>
                </Pressable>
              ) : null,
            )
          ) : (
            <Text style={[styles.hint, { color: c.textSecondary }]}>Pas encore de note aujourd’hui.</Text>
          )}
          {lastYear}
          {/* Lot 23 : notes libres, à part des notes du jour. */}
          <Pressable
            onPress={() => router.push('/bloc-notes')}
            accessibilityRole="button"
            accessibilityLabel="Tout le bloc-notes"
            style={({ pressed }) => [styles.notepadLink, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.link, { color: c.textSecondary }]}>Tout le bloc-notes ›</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { flex: 1, minWidth: 0 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 8, minHeight: 28 },
  kicker: { fontSize: 15, lineHeight: 20 },
  extra: { fontSize: 14 },
  link: { fontSize: 13 },
  padIcon: { paddingTop: 2 },
  notepadLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  hint: { fontSize: 12, paddingVertical: 4 },
  habit: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  // Zone de toucher de 44 px posée sur l'en-tête sans l'agrandir : elle finit où commencent les habitudes.
  habitAdd: { position: 'absolute', top: -16, right: -12, width: 44, height: 44, paddingTop: 10, alignItems: 'center', justifyContent: 'center' },
  habitAddGlyph: { fontSize: 18, lineHeight: 22, fontWeight: '300' },
  hmark: { fontSize: 10, fontWeight: '700', lineHeight: 12 },
  habitName: { fontSize: 15, lineHeight: 20, flex: 1, minWidth: 0 },
  task: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  boxHit: { width: 20, alignItems: 'center' },
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  taskMain: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center', paddingVertical: 4 },
  taskTitle: { fontSize: 15, lineHeight: 20 },
  age: { fontSize: 12 },
  plus: { width: 20, textAlign: 'center', fontSize: 18 },
  // « Ajouter une tâche » tient en entier dans la demi-colonne d'un écran de 360 px.
  add: { gap: 4 },
  input: { flex: 1, minWidth: 0, fontSize: 14, paddingVertical: 8, paddingHorizontal: 0 },
  addBtn: { height: 36, paddingHorizontal: 8, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  addText: { fontSize: 13 },
  doneLine: { minHeight: 34, justifyContent: 'center' },
  doneText: { fontSize: 13 },
  notesRow: { flexDirection: 'row', alignItems: 'center' },
  notesHit: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  notesIcon: { width: 24, alignItems: 'center' },
  notesTitle: { fontSize: 16, lineHeight: 21, marginLeft: 4 },
  count: { fontSize: 15 },
  chev: { fontSize: 14 },
  round: { width: 44, height: 44, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  notesBody: { gap: 4, paddingBottom: 4 },
  note: { flexDirection: 'row', gap: 12, minHeight: 40, alignItems: 'flex-start', paddingVertical: 6 },
  noteTime: { width: 40, fontSize: 12, paddingTop: 2 },
  noteText: { flex: 1, fontSize: 15, lineHeight: 20 },
});
