import { useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { AppState, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { rowStyles } from '@/components/today/activity-parts';
import { Button } from '@/components/ui';
import { UNDO_BAR } from '@/components/undo-bar';
import { Display, Gradients, MaxContentWidth, Radius } from '@/constants/theme';
import { useAutosaveText } from '@/hooks/use-autosave-text';
import { useKeepFocusedInputVisible, useKeyboardHeight } from '@/hooks/use-keyboard';
import { useTheme } from '@/hooks/use-theme';
import { cleanTag, fold, nowHM, prepareTags, prepareText, selectedTask, wordLabel, type Prepared } from '@/logic';

/** Marge de l'écran, la même qu'Aujourd'hui. */
const EDGE = 24;
/** Bandeau de ciel de la maquette, sous la barre d'état. */
const SKY = 142;
/** « C'est parti » (52) et ses marges : place à laisser entre le clavier et un champ. */
const FOOTER = 72;
/** Un texte long s'écrit d'une traite : enregistré à chaque pause d'une seconde et demie, pas à chaque mot. */
const SAVE_DELAY = 1500;

/**
 * « Prépare ta journée » (lot 54a) : écrire le matin, puis poser ses tâches et son planning. Le texte s'écrit en plein
 * écran (`Writer`) et se replie ici sur 4 lignes. Texte et étiquettes sont enregistrés au fil de la saisie ; seul
 * « C'est parti » fait disparaître la proposition du ciel. Monté à l'ouverture, pour un seul jour.
 */
export function PrepareScreen({
  title,
  saved,
  suggestTags,
  titles,
  late,
  tasks,
  planning,
  sheets,
  undoBar,
  onSave,
  onAddTask,
  onGo,
  onClose,
}: {
  /** Date du jour, en haut du ciel */
  title: string;
  saved: Prepared;
  /** Étiquettes à proposer, les plus utilisées d'abord ; lues une fois à l'ouverture du texte */
  suggestTags: () => string[];
  /** Noms de ce qui est déjà dans la journée : la même ligne ne se propose pas deux fois */
  titles: string[];
  /** « En retard » (lot 54b) ; rien si tout est à jour */
  late: ReactNode;
  tasks: ReactNode;
  planning: ReactNode;
  /** Fiches ouvertes d'ici : dans cette fenêtre, pour passer au-dessus d'elle */
  sheets: ReactNode;
  /** « Annuler », entre la page et « C'est parti » */
  undoBar: ReactNode;
  onSave: (answers: Record<string, string>) => void;
  onAddTask: (title: string) => Promise<void>;
  /** « C'est parti » ; absent un jour passé */
  onGo?: () => void;
  onClose: () => void;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const kb = useKeyboardHeight();
  // Sur Android plein écran, la hauteur annoncée du clavier n'inclut pas la barre de navigation du système.
  const lift = kb ? kb + (Platform.OS === 'android' ? insets.bottom : 0) : 0;
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  useKeepFocusedInputVisible(lift && lift + (onGo ? FOOTER : 0) + (undoBar ? UNDO_BAR : 0), scrollRef as never, offset);
  const [writing, setWriting] = useState(false);
  const note = useAutosaveText('', saved.text, (t) => onSave(prepareText(t, saved.at, nowHM())), SAVE_DELAY);
  // Appli quittée au milieu d'une phrase : ce qui est tapé est gardé.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s !== 'active' && note.blur());
    return () => sub.remove();
  });
  const [tags, setTags] = useState(saved.tags);
  const changeTags = (next: string[]) => {
    setTags(next);
    onSave(prepareTags(next));
  };
  const finish = () => {
    note.blur();
    setWriting(false);
  };
  /** « Terminé » du texte ouvert, joué aussi par le retour d'Android : une étiquette en cours de frappe est gardée. */
  const done = useRef<(() => void) | null>(null);
  const written = !!note.text.trim();

  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={() => (writing ? (done.current ?? finish)() : onClose())}>
      <GestureHandlerRootView style={[styles.flex, { backgroundColor: c.background, paddingBottom: lift }]}>
        {writing ? (
          <Writer text={note.text} onChange={note.change} tags={tags} onTags={changeTags} suggestTags={suggestTags} titles={titles} onAddTask={onAddTask} onDone={finish} doneRef={done} bottom={lift ? 0 : insets.bottom} />
        ) : (
          <>
            <ScrollView
              ref={scrollRef}
              style={styles.flex}
              onScroll={(e) => {
                offset.current = e.nativeEvent.contentOffset.y;
              }}
              scrollEventThrottle={32}
              contentContainerStyle={{ paddingBottom: onGo ? 8 : insets.bottom + 16 }}
              keyboardShouldPersistTaps="handled">
              <View style={{ height: SKY + insets.top, backgroundImage: Gradients.skyDay }}>
                <View {...{ dataSet: { decor: 'ciel' } }} style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <Image source={require('@/assets/images/ciel/collines.png')} resizeMode="stretch" style={styles.hills} />
                </View>
                <View style={[styles.column, { paddingTop: insets.top + 8 }]}>
                  <View style={styles.bar}>
                    <Text style={styles.date} numberOfLines={1}>
                      {title}
                    </Text>
                    <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer Prépare ta journée" style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
                      <Text style={styles.date}>Fermer</Text>
                    </Pressable>
                  </View>
                  <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
                    Prépare ta journée
                  </Text>
                </View>
              </View>
              <View style={styles.column}>
                <Pressable
                  onPress={() => setWriting(true)}
                  accessibilityRole="button"
                  accessibilityLabel={written ? `Texte du matin : ${note.text}. Relire ou continuer` : 'Écrire le texte du matin'}
                  style={({ pressed }) => [styles.preview, pressed && styles.pressed]}>
                  <Text style={[styles.text, { color: written ? c.text : c.textSecondary }]} numberOfLines={4}>
                    {written ? note.text.trim() : 'Ton corps, tes rêves, ta journée…'}
                  </Text>
                  {written || tags.length ? (
                    <Text style={[styles.count, { color: c.textSecondary }]} numberOfLines={1}>
                      {written ? wordLabel(note.text) : ''}
                      {tags.length ? <Text style={{ color: c.text }}>{`${written ? '  ' : ''}${tags.map((t) => `#${t}`).join(' ')}`}</Text> : null}
                    </Text>
                  ) : null}
                </Pressable>
                {late}
                {tasks}
                {planning}
              </View>
            </ScrollView>
            {undoBar ? <View style={{ paddingBottom: onGo || lift ? 0 : insets.bottom }}>{undoBar}</View> : null}
            {onGo ? (
              <View style={[styles.column, styles.footer, { paddingBottom: lift ? 8 : insets.bottom + 16 }]}>
                <Button
                  label="C’est parti"
                  onPress={() => {
                    note.blur();
                    onGo();
                  }}
                  style={styles.go}
                />
              </View>
            ) : null}
          </>
        )}
        {sheets}
      </GestureHandlerRootView>
    </Modal>
  );
}

/**
 * Le texte en plein écran. Le champ prend toute la place et défile lui-même : le système garde ainsi le curseur visible
 * dans un texte de 500 mots, et la barre du bas (« + Tâche », étiquettes) reste posée sur le clavier. Vide, il ouvre le
 * clavier ; déjà écrit, il se relit d'abord, le clavier vient en touchant le texte.
 */
function Writer({
  text,
  onChange,
  tags,
  onTags,
  suggestTags,
  titles,
  onAddTask,
  onDone,
  doneRef,
  bottom,
}: {
  text: string;
  onChange: (t: string) => void;
  tags: string[];
  onTags: (t: string[]) => void;
  suggestTags: () => string[];
  titles: string[];
  onAddTask: (title: string) => Promise<void>;
  onDone: () => void;
  doneRef: RefObject<(() => void) | null>;
  /** Barre de navigation du téléphone, clavier fermé */
  bottom: number;
}) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [startsEmpty] = useState(!text.trim());
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  /** Tâches ajoutées, pas encore relues dans la journée : deux appuis rapides n'en font qu'une. */
  const [adding, setAdding] = useState<string[]>([]);
  const task = selectedTask(text, selection.start, selection.end);
  const known = !!task && [...titles, ...adding].some((t) => fold(t.trim()) === fold(task));
  const addTask = () => {
    setAdding([...adding, task]);
    void onAddTask(task).finally(() => setAdding((a) => a.filter((t) => t !== task)));
  };

  // Ordre fixé à l'ouverture : rien ne bouge sous le doigt. Une étiquette choisie avant y est toujours.
  const [list, setList] = useState(() => {
    const top12 = suggestTags();
    return [...tags.filter((t) => !top12.includes(t)), ...top12];
  });
  /** Étiquette en cours de frappe (« + ») ; null : la rangée est affichée */
  const [own, setOwn] = useState<string | null>(null);
  const row = useRef<ComponentRef<typeof ScrollView>>(null);
  const toEnd = useRef(false);
  const commitOwn = () => {
    const typed = cleanTag(own ?? '');
    setOwn(null);
    if (!typed) return;
    const known = list.find((t) => fold(t) === fold(typed));
    if (!known) {
      setList([...list, typed]);
      toEnd.current = true;
    }
    const tag = known ?? typed;
    if (!tags.includes(tag)) onTags([...tags, tag]);
  };
  const end = () => {
    commitOwn();
    onDone();
  };
  useEffect(() => {
    doneRef.current = end;
    return () => {
      doneRef.current = null;
    };
  });

  return (
    <View style={[styles.flex, styles.column, { paddingTop: top, paddingBottom: bottom }]}>
      <View style={styles.writerBar}>
        <Text style={[styles.count, { color: c.textSecondary }]}>{wordLabel(text)}</Text>
        <Pressable
          onPress={end}
          accessibilityRole="button"
          accessibilityLabel="Terminé"
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
          <Text style={[styles.done, { color: c.accent }]}>Terminé</Text>
        </Pressable>
      </View>
      <TextInput
        ref={input}
        value={text}
        onChangeText={onChange}
        onSelectionChange={(e) => setSelection(e.nativeEvent.selection)}
        autoFocus={startsEmpty}
        multiline
        // Surligné au jaune d'Aube ; les poignées et le curseur suivent.
        selectionColor={`${c.accent}59`}
        cursorColor={c.accent}
        selectionHandleColor={c.accent}
        placeholder="Ton corps, tes rêves, ta journée…"
        placeholderTextColor={c.textSecondary}
        accessibilityLabel="Texte du matin"
        style={[styles.flex, styles.text, styles.input, { color: c.text }]}
      />
      <View style={[styles.tools, { borderTopColor: c.backgroundSelected }]}>
        {/* Une seule rangée : les étiquettes, ou la tâche tant qu'un texte est sélectionné. */}
        {own != null ? (
          <View style={styles.toolRow}>
            <View style={styles.ownRow}>
              <Text style={[styles.tag, { color: c.textSecondary }]}>#</Text>
              <TextInput
                autoFocus
                value={own}
                onChangeText={setOwn}
                onSubmitEditing={() => {
                  commitOwn();
                  input.current?.focus();
                }}
                submitBehavior="submit"
                returnKeyType="done"
                autoCapitalize="none"
                maxLength={30}
                placeholder="Ton étiquette"
                placeholderTextColor={c.textSecondary}
                accessibilityLabel="Nouvelle étiquette"
                style={[styles.ownInput, { color: c.text }]}
              />
              <Pressable
                onPress={() => {
                  commitOwn();
                  input.current?.focus();
                }}
                accessibilityRole="button"
                accessibilityLabel="Valider l’étiquette"
                style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
                <Text style={[styles.tag, { color: c.text }]}>OK</Text>
              </Pressable>
            </View>
          </View>
        ) : task && known ? (
          <View style={rowStyles.line}>
            <View style={rowStyles.icon}>
              <LineIcon name="coche" color={c.textSecondary} />
            </View>
            <Text style={[rowStyles.title, styles.flex, { color: c.textSecondary }]} numberOfLines={1}>
              Dans ta journée
            </Text>
          </View>
        ) : task ? (
          <Pressable onPress={addTask} accessibilityRole="button" accessibilityLabel={`Ajouter la tâche : ${task}`} style={({ pressed }) => [rowStyles.line, pressed && styles.pressed]}>
            <View style={rowStyles.icon}>
              <LineIcon name="plus" color={c.text} />
            </View>
            <Text style={[rowStyles.title, styles.flex, { color: c.text }]} numberOfLines={1}>
              {`Tâche : ${task}`}
            </Text>
          </Pressable>
        ) : (
          <ScrollView
            ref={row}
            horizontal
            {...{ dataSet: { defile: 'lateral' } }}
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            onContentSizeChange={() => {
              if (toEnd.current) row.current?.scrollToEnd({ animated: false });
              toEnd.current = false;
            }}
            style={styles.tags}
            contentContainerStyle={styles.tagsContent}>
            {list.map((t) => {
              const on = tags.includes(t);
              return (
                <Pressable
                  key={t}
                  onPress={() => onTags(on ? tags.filter((x) => x !== t) : [...tags, t])}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  aria-selected={on}
                  accessibilityLabel={`Étiquette ${t}`}
                  style={({ pressed }) => [styles.tagHit, pressed && styles.pressed]}>
                  <Text style={[styles.tag, { color: on ? c.text : c.textSecondary, textDecorationLine: on ? 'underline' : 'none' }]}>{`#${t}`}</Text>
                </Pressable>
              );
            })}
            <Pressable onPress={() => setOwn('')} accessibilityRole="button" accessibilityLabel="Ajouter une étiquette" style={({ pressed }) => [styles.tagHit, pressed && styles.pressed]}>
              <LineIcon name="plus" size={18} color={c.textSecondary} />
            </Pressable>
          </ScrollView>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  column: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: EDGE },
  hills: { position: 'absolute', left: 0, bottom: 0, width: '100%', height: 62 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  date: { flexShrink: 1, fontSize: 15, lineHeight: 20, color: '#D5D1C7' },
  // Zone de 44 px qui dépasse dans la marge : le mot finit au bord droit, comme les heures.
  close: { minWidth: 44, minHeight: 44, paddingHorizontal: 12, marginRight: -12, alignItems: 'flex-end', justifyContent: 'center' },
  title: { fontFamily: Display.medium, fontSize: 26, lineHeight: 34, letterSpacing: -0.3 },
  preview: { minHeight: 52, paddingTop: 8 },
  text: { fontSize: 16, lineHeight: 26 },
  count: { fontSize: 14, lineHeight: 20, paddingTop: 6 },
  footer: { paddingTop: 8 },
  go: { minHeight: 52, borderRadius: Radius.big },
  writerBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52 },
  done: { fontSize: 16, lineHeight: 21, fontWeight: '500' },
  input: { paddingHorizontal: 0, paddingVertical: 4, textAlignVertical: 'top' },
  tools: { borderTopWidth: 1, marginTop: 8, marginHorizontal: -EDGE, paddingHorizontal: EDGE, paddingVertical: 4 },
  toolRow: { minHeight: 44 },
  // Jusqu'au bord de l'écran : la dernière étiquette coupée montre que la rangée défile.
  tags: { flexGrow: 0, marginRight: -EDGE, marginLeft: -7 },
  tagsContent: { paddingRight: EDGE },
  tagHit: { minWidth: 44, minHeight: 44, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center' },
  tag: { fontSize: 14, lineHeight: 20 },
  ownRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  ownInput: { flex: 1, minWidth: 0, minHeight: 44, fontSize: 14, padding: 0 },
});
