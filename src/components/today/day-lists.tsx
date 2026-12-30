import { router } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Display, LateColors, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { lateLabel, lateSpoken, lateTone, noteTitle, type DayNote, type NotepadNote, type Slot } from '@/logic';

import { LineIcon } from '@/components/line-icon';
import { NoteSymbol } from '@/components/notepad/note-icon';

import { rowStyles } from './activity-parts';
import { Box } from './habit-box';

const NUM = { fontFamily: Display.medium, fontVariant: ['tabular-nums' as const] };

/** Titre de Tâches, de Notes ou de Planning (lots 51b, 54a) : petit et gris, un « + » à droite, aligné sur les heures du planning. */
export function Head({ title, addLabel, onAdd, fold }: { title: string; /** « + » à droite ; absents : pas de « + » */ addLabel?: string; onAdd?: () => void; fold?: { open: boolean; label: string; onPress: () => void } }) {
  const c = useTheme();
  const text = <Text style={[styles.kicker, { color: c.textSecondary }]}>{title}</Text>;
  return (
    <View style={styles.head}>
      {fold ? (
        <Pressable
          onPress={fold.onPress}
          accessibilityRole="button"
          aria-expanded={fold.open}
          accessibilityState={{ expanded: fold.open }}
          accessibilityLabel={fold.label}
          style={({ pressed }) => [styles.headMain, pressed && { opacity: 0.6 }]}>
          {text}
        </Pressable>
      ) : (
        <View style={styles.headMain}>{text}</View>
      )}
      {onAdd ? (
        <Pressable onPress={onAdd} accessibilityRole="button" accessibilityLabel={addLabel} style={({ pressed }) => [styles.round, pressed && { opacity: 0.6 }]}>
          <LineIcon name="plus" size={18} color={c.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Coche d'une liste de tâches : cochée, une tâche s'en va et la suivante prend sa place ; un second appui trop rapide ne doit pas la cocher aussi. */
function useTick(onToggle: (s: Slot) => void) {
  const ticked = useRef<{ id: string; timer: ReturnType<typeof setTimeout> }>(undefined);
  return (s: Slot) => {
    if (ticked.current && ticked.current.id !== s.id) return;
    clearTimeout(ticked.current?.timer);
    ticked.current = { id: s.id, timer: setTimeout(() => (ticked.current = undefined), 400) };
    onToggle(s);
  };
}

/** Une tâche : sa case, son titre, « (9 j) » en rouge si elle est en retard. */
function TaskRow({ slot: s, late, action, hint, onCheck, onPress, onMenu }: { slot: Slot; late: number; /** Ce que fait un toucher, pour le lecteur d'écran */ action: string; hint?: string; onCheck: () => void; onPress: () => void; onMenu: () => void }) {
  const c = useTheme();
  return (
    <View style={rowStyles.line}>
      <Pressable
        onPress={onCheck}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: s.done }}
        aria-checked={s.done}
        accessibilityLabel={`Marquer ${s.title} comme fait`}
        hitSlop={8}
        style={rowStyles.icon}>
        <Box state={s.done ? 'fait' : null} />
      </Pressable>
      <Pressable
        onPress={onPress}
        onLongPress={onMenu}
        accessibilityRole="button"
        accessibilityLabel={`${[s.title, lateSpoken(late), 'sans horaire'].filter(Boolean).join(', ')}. ${action}`}
        accessibilityHint={hint}
        style={({ pressed }) => [styles.taskMain, pressed && { opacity: 0.6 }]}>
        <Text style={[rowStyles.title, styles.taskTitle, { color: s.done ? c.textSecondary : c.text, textDecorationLine: s.done ? 'line-through' : 'none' }]}>
          {s.title}
          {late ? <Text style={[rowStyles.value, { color: LateColors[lateTone(late)] }]}>{`\u00a0${lateLabel(late)}`}</Text> : null}
        </Text>
      </Pressable>
    </View>
  );
}

/** « En retard » de « Prépare ta journée » (lot 54b) : la case coche, toucher la ligne demande quand la faire. Vide, rien ne s'affiche. */
export function LateSection({ tasks, onToggle, onMenu }: { tasks: { slot: Slot; late: number }[]; onToggle: (s: Slot) => void; onMenu: (s: Slot) => void }) {
  const toggle = useTick(onToggle);
  if (!tasks.length) return null;
  return (
    <View style={styles.section}>
      <Head title="En retard" />
      {tasks.map(({ slot: s, late }) => (
        <TaskRow key={s.id} slot={s} late={late} action="Choisir quand la faire" onCheck={() => toggle(s)} onPress={() => onMenu(s)} onMenu={() => onMenu(s)} />
      ))}
    </View>
  );
}

/**
 * Tâches sans heure (lot 16b), en lignes comme celles du planning (lot 51b) ; toutes les tâches pas faites toujours
 * visibles en entier (l'écran défile plutôt que d'en cacher une) ; « + » ouvre le champ « Ajouter une tâche » sur place,
 * qui disparaît quitté vide ; tâches faites repliées (« 2 faites ⌄ »). Appui long → menu (lot 52). Lot 53 : les retards
 * en haut, « (9 j) » en rouge après le titre ; toucher la ligne coche la tâche (`checks`), une séance ou une pratique s'ouvre.
 */
export function TasksSection({
  tasks,
  checks,
  onToggle,
  onOpen,
  onAdd,
  onMenu,
  focus = false,
  onFocused,
}: {
  /** Dans l'ordre d'affichage, avec les jours de retard (0 : aucun) */
  tasks: { slot: Slot; late: number }[];
  checks: (s: Slot) => boolean;
  onToggle: (s: Slot) => void;
  onOpen: (s: Slot) => void;
  onAdd: (title: string) => void;
  onMenu: (s: Slot) => void;
  /** Widget « + Tâche » : curseur dans le champ, clavier sorti (l'écran défile jusqu'au champ). */
  focus?: boolean;
  /** Appelé une fois le focus donné ; à garder stable (useCallback), sinon le délai repart à chaque rendu. */
  onFocused?: () => void;
}) {
  const c = useTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [adding, setAdding] = useState(focus);
  const [draft, setDraft] = useState('');
  if (focus && !adding) setAdding(true);
  useEffect(() => {
    if (!focus) return;
    // Laisse l'écran se dessiner (retour au jour même) avant de donner le focus.
    const t = setTimeout(() => {
      input.current?.focus();
      onFocused?.();
    }, 150);
    return () => clearTimeout(t);
  }, [focus, onFocused]);
  // Champ vide et quitté : il disparaît. Un court délai laisse l'appui en cours finir avant que la page ne bouge.
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
  const empty = !draft.trim();
  const leave = () => {
    if (empty) closing.current = setTimeout(() => setAdding(false), 200);
  };
  // Sur Android, le bouton retour ferme le clavier sans que le champ perde le curseur.
  useEffect(() => {
    if (!adding || !empty) return;
    const hide = Keyboard.addListener('keyboardDidHide', () => setAdding(false));
    return () => hide.remove();
  }, [adding, empty]);
  const openField = () => {
    setAdding(true);
    input.current?.focus();
  };
  const [doneOpen, setDoneOpen] = useState(false);
  const todo = tasks.filter((t) => !t.slot.done);
  const done = tasks.filter((t) => t.slot.done);
  const toggle = useTick(onToggle);
  const add = () => {
    const t = draft.trim();
    if (!t) return;
    onAdd(t);
    setDraft('');
  };
  const row = ({ slot: s, late }: { slot: Slot; late: number }) => {
    const tap = checks(s);
    return (
      <TaskRow
        key={s.id}
        slot={s}
        late={late}
        action={!tap ? 'Ouvrir' : s.done ? 'Décocher' : 'Cocher'}
        hint="Appui long : déplacer, modifier, supprimer"
        onCheck={() => toggle(s)}
        onPress={() => (tap ? toggle(s) : onOpen(s))}
        onMenu={() => onMenu(s)}
      />
    );
  };
  return (
    <View style={styles.section}>
      <Head title="Tâches" addLabel="Nouvelle tâche" onAdd={openField} />
      {todo.map(row)}
      {adding ? (
        <View style={rowStyles.line}>
          <View style={rowStyles.icon}>
            <Box state={null} />
          </View>
          <TextInput
            ref={input}
            // Ouvert par le widget, il prend le curseur un peu plus tard (effet ci-dessus).
            autoFocus={!focus}
            value={draft}
            onChangeText={setDraft}
            onFocus={() => clearTimeout(closing.current)}
            onBlur={leave}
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
          {empty ? null : (
            <Pressable
              onPress={() => {
                add();
                input.current?.focus();
              }}
              accessibilityRole="button"
              accessibilityLabel="Valider la tâche"
              hitSlop={8}
              style={[styles.addBtn, { backgroundColor: c.backgroundSelected }]}>
              <Text style={[styles.addText, { color: c.text }]}>OK</Text>
            </Pressable>
          )}
        </View>
      ) : null}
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
 * Notes (lot 16b) : repliées sous leur titre, le même que celui des tâches (lot 51b) ; le toucher montre les notes du jour,
 * « Il y a un an » et le bloc-notes. « + » ouvre la saisie d'une note.
 */
export function NotesFold({
  notes,
  notepad = [],
  onNew,
  onOpen,
  lastYear,
  morning,
}: {
  notes: DayNote[];
  /** Lot 23c : notes du bloc-notes créées ou modifiées ce jour-là (icône carnet ; toucher = ouvrir la note) */
  notepad?: { note: NotepadNote; time: string }[];
  onNew: () => void;
  onOpen: (id: string) => void;
  /** « Il y a un an » : contenu affiché une fois déplié (absent sans journal l'an dernier) */
  lastYear?: ReactNode;
  /** Texte de « Prépare ta journée » (lot 54a) : une ligne toujours visible, même notes repliées ; la toucher le rouvre. Texte vide : ligne grise pour l'écrire. */
  morning?: { text: string; time: string; onOpen: () => void };
}) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  const count = notes.length + notepad.length + (morning?.text ? 1 : 0);
  // Notes du jour et du bloc-notes mêlées par heure, la plus récente d'abord.
  const items = [...notes.map((n) => ({ day: n, time: n.time })), ...notepad.map((p) => ({ pad: p.note, time: p.time }))].sort((a, b) =>
    a.time < b.time ? 1 : a.time > b.time ? -1 : 0,
  );
  return (
    <View>
      <Head title="Notes" addLabel="Écrire une note" onAdd={onNew} fold={{ open, label: count ? `Notes : ${count}` : 'Notes', onPress: () => setOpen(!open) }} />
      {morning ? (
        <Pressable
          onPress={morning.onOpen}
          accessibilityRole="button"
          accessibilityLabel={morning.text ? `Texte du matin, ${morning.time} : ${morning.text}. Ouvrir` : 'Écrire le texte du matin'}
          style={({ pressed }) => [rowStyles.line, pressed && { opacity: 0.6 }]}>
          <View style={rowStyles.icon}>
            <LineIcon name="crayon" color={c.textSecondary} />
          </View>
          <Text style={[rowStyles.title, styles.taskTitle, { color: morning.text ? c.text : c.textSecondary }]} numberOfLines={1}>
            {morning.text.trim().replace(/\s+/g, ' ') || 'Écrire le texte du matin'}
          </Text>
          {morning.text ? <Text style={[rowStyles.value, NUM, { color: c.textSecondary }]}>{morning.time}</Text> : null}
        </Pressable>
      ) : null}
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
          ) : morning?.text ? null : (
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
  section: { paddingTop: 8 },
  head: { flexDirection: 'row', alignItems: 'center' },
  headMain: { flex: 1, minHeight: 44, justifyContent: 'center' },
  kicker: { fontSize: 15, lineHeight: 20 },
  // Zone de 44 px qui dépasse dans la marge : le trait du « + » finit au bord droit, comme les heures.
  round: { width: 44, height: 44, marginRight: -17, alignItems: 'center', justifyContent: 'center' },
  link: { fontSize: 13 },
  padIcon: { paddingTop: 2 },
  notepadLink: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  hint: { fontSize: 12, paddingVertical: 4 },
  taskMain: { flex: 1, minWidth: 0, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 4 },
  taskTitle: { flex: 1, minWidth: 0 },
  input: { flex: 1, minWidth: 0, fontSize: 16, paddingVertical: 8, paddingHorizontal: 0 },
  addBtn: { height: 36, paddingHorizontal: 8, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  addText: { fontSize: 13 },
  doneLine: { minHeight: 34, justifyContent: 'center' },
  doneText: { fontSize: 13 },
  notesBody: { gap: 4, paddingBottom: 4 },
  note: { flexDirection: 'row', gap: 12, minHeight: 40, alignItems: 'flex-start', paddingVertical: 6 },
  noteTime: { width: 40, fontSize: 12, paddingTop: 2 },
  noteText: { flex: 1, fontSize: 15, lineHeight: 20 },
});
