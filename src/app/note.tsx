import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { NoteIcon, NoteSymbol } from '@/components/notepad/note-icon';
import { BackButton, IconButton, Muted, Screen, Sheet } from '@/components/ui';
import { addNotepadNote, deleteNotepadNote, setNotepadPinned, updateNotepadNote } from '@/db/actions';
import { Radius, Spacing } from '@/constants/theme';
import { useAppData } from '@/hooks/use-app-data';
import { useAutoGrow } from '@/hooks/use-auto-grow';
import { useTheme } from '@/hooks/use-theme';
import {
  addCheckBlock,
  fromBlocks,
  isBlankNote,
  NOTE_ICONS,
  noteDates,
  noteTitle,
  removeBlock,
  toBlocks,
  toggleBlock,
  type NoteBlock,
  type NotepadNote,
} from '@/logic';

/** Nom lu de chaque icône (même ordre que NOTE_ICONS). */
const ICON_LABELS: Record<string, string> = {
  panier: 'Chariot',
  livres: 'Livres',
  idee: 'Ampoule',
  document: 'Document coché',
  cle: 'Clé',
  etudes: 'Études',
  travail: 'Travail',
  sport: 'Sport',
  repas: 'Repas',
  voyage: 'Voyage',
  cadeau: 'Cadeau',
  film: 'Film',
  coeur: 'Cœur',
  maison: 'Maison',
  argent: 'Argent',
  telephone: 'Téléphone',
  musique: 'Musique',
};

/** Délai d'enregistrement au fil de la frappe (ms). */
const SAVE_DELAY = 500;

/**
 * Note du bloc-notes (lot 23b) : icône facultative (toucher l'icône à côté du titre), titre, texte libre et cases à
 * cocher mélangés (« Case à cocher » en bas ; Entrée dans une case en ajoute une ; cochées en fin de liste, barrées),
 * épingler et supprimer (⋮). Enregistrée au fil de la frappe ; une note laissée vide n'est pas gardée.
 * `?id=` : note existante ; sans id : nouvelle note (créée en base au premier caractère).
 */
export default function NoteScreen() {
  const { data } = useAppData();
  // `text` : nouvelle note commencée dans la saisie d'une note du jour (bascule « Bloc-notes », lot 23c).
  const { id, text } = useLocalSearchParams<{ id?: string; text?: string }>();
  const stored = id ? data?.notepad.find((n) => n.id === id) : null;
  if (id && !data) return null;
  if (id && !stored)
    return (
      <Screen header={<Header />}>
        <Muted>Cette note n’existe plus.</Muted>
      </Screen>
    );
  // Saisie initialisée une seule fois depuis la note : une relecture des données ne la remplace jamais.
  return <NoteEditor key={id ?? 'nouvelle'} initial={stored ?? null} draft={id ? '' : (text ?? '')} />;
}

function Header({ onMenu }: { onMenu?: () => void }) {
  return (
    <View style={styles.header}>
      <BackButton fallback="/bloc-notes" />
      <View style={styles.flex} />
      {onMenu ? <IconButton label="Options de la note" glyph="⋮" onPress={onMenu} /> : <View style={styles.spacer} />}
    </View>
  );
}

function NoteEditor({ initial, draft }: { initial: NotepadNote | null; draft: string }) {
  const c = useTheme();
  const { db, data, today } = useAppData();
  const [noteId, setNoteId] = useState<string | null>(initial?.id ?? null);
  const stored = data?.notepad.find((n) => n.id === noteId) ?? null;

  const [title, setTitle] = useState(initial?.title ?? '');
  const [icon, setIcon] = useState<string | null>(initial?.icon ?? null);
  const [blocks, setBlocks] = useState<NoteBlock[]>(() => toBlocks(initial?.body ?? draft));
  const [iconsOpen, setIconsOpen] = useState(false);
  const [menu, setMenu] = useState<null | 'menu' | 'confirm'>(null);
  const inputs = useRef(new Map<string, ComponentRef<typeof TextInput> | null>());
  /** Bloc qui prend le curseur une fois affiché (case ajoutée, case vide effacée). */
  const pendingFocus = useRef<string | null>(null);

  // Enregistrement au fil de la frappe : une écriture à la fois, dans l'ordre ; la dernière saisie l'emporte.
  // `latest` est mis à jour par chaque modification (jamais pendant l'affichage).
  const latest = useRef({
    title: initial?.title ?? '',
    icon: initial?.icon ?? (null as string | null),
    blocks,
    noteId: initial?.id ?? (null as string | null),
    // Texte repris de la saisie d'une note du jour : à enregistrer même sans autre frappe.
    dirty: !initial && !!draft.trim(),
  });
  const chain = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (!latest.current.dirty) return chain.current;
    latest.current.dirty = false;
    const { title: t, icon: i, blocks: b } = latest.current;
    chain.current = chain.current
      .then(async () => {
        const body = fromBlocks(b);
        const id = latest.current.noteId;
        if (id) await updateNotepadNote(db, id, { title: t, body, icon: i });
        else if (!isBlankNote(t, b) || i) {
          const nid = await addNotepadNote(db, { title: t, body, icon: i });
          latest.current.noteId = nid;
          setNoteId(nid);
        }
      })
      .catch(() => {});
    return chain.current;
  };
  const changed = () => {
    latest.current.dirty = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY);
  };
  // En quittant : dernière saisie enregistrée ; une note vidée (ni titre, ni texte, ni icône) est retirée.
  useEffect(
    () => () => {
      void flush().then(async () => {
        const { title: t, icon: i, blocks: b, noteId: id } = latest.current;
        if (id && isBlankNote(t, b) && !i) await deleteNotepadNote(db, id);
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    const k = pendingFocus.current;
    if (!k) return;
    pendingFocus.current = null;
    inputs.current.get(k)?.focus();
  }, [blocks]);

  const edit = (next: NoteBlock[]) => {
    setBlocks(next);
    latest.current.blocks = next;
    changed();
  };
  const setText = (key: string, text: string) => edit(blocks.map((b) => (b.key === key ? { ...b, text } : b)));
  /**
   * Frappe dans une case : un retour à la ligne (Entrée, là où « submitBehavior » n'existe pas, comme sur le web) la
   * termine et ouvre une nouvelle case juste après, avec le texte qui suivait le curseur ; une case reste sur une ligne.
   */
  const typeCheck = (key: string, t: string) => {
    const nl = t.indexOf('\n');
    if (nl < 0) return setText(key, t);
    const r = addCheckBlock(
      blocks.map((b) => (b.key === key ? { ...b, text: t.slice(0, nl) } : b)),
      key,
    );
    pendingFocus.current = r.key;
    edit(r.blocks.map((b) => (b.key === r.key ? { ...b, text: t.slice(nl + 1).replace(/\n/g, ' ') } : b)));
  };
  const addCheck = (after?: string) => {
    const r = addCheckBlock(blocks, after);
    pendingFocus.current = r.key;
    edit(r.blocks);
  };

  const sole = blocks.length === 1 && blocks[0].kind === 'text';
  return (
    <>
      <Screen header={<Header onMenu={stored ? () => setMenu('menu') : undefined} />}>
        <View style={styles.page}>
          <View style={styles.titleRow}>
            <Pressable
              onPress={() => setIconsOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={icon ? `Icône : ${ICON_LABELS[icon] ?? icon}. Changer` : 'Choisir une icône'}
              style={({ pressed }) => [styles.iconSlot, pressed && { opacity: 0.6 }]}
            >
              {icon ? <NoteIcon icon={icon} size={24} /> : <NoteSymbol name="add_reaction" size={22} color={c.textSecondary} />}
            </Pressable>
            <GrowInput
              min={44}
              value={title}
              onChangeText={(v) => {
                // Entrée dans le titre (là où « submitBehavior » n'existe pas) : on passe au texte.
                const t = v.replace(/\n/g, '');
                setTitle(t);
                latest.current.title = t;
                changed();
                if (t !== v) inputs.current.get(blocks[0].key)?.focus();
              }}
              autoFocus={!initial}
              placeholder="Titre"
              placeholderTextColor={c.textSecondary}
              accessibilityLabel="Titre de la note"
              maxLength={200}
              returnKeyType="next"
              onSubmitEditing={() => inputs.current.get(blocks[0].key)?.focus()}
              submitBehavior="submit"
              multiline
              style={[styles.title, { color: c.text }]}
            />
          </View>
          <Text style={[styles.meta, { color: c.textSecondary }]}>
            {stored ? noteDates(stored, today) : 'Nouvelle note'}
            {stored?.pinned ? ' · épinglée' : ''}
          </Text>

          <View style={styles.blocks}>
            {blocks.map((b) =>
              b.kind === 'text' ? (
                <GrowInput
                  key={b.key}
                  min={36}
                  register={(r) => inputs.current.set(b.key, r)}
                  value={b.text}
                  onChangeText={(t) => setText(b.key, t)}
                  multiline
                  scrollEnabled={false}
                  placeholder={sole ? 'Écrire… #étiquettes' : undefined}
                  placeholderTextColor={c.textSecondary}
                  accessibilityLabel="Texte de la note"
                  style={[styles.text, { color: c.text }]}
                />
              ) : (
                <View key={b.key} style={styles.check}>
                  <Pressable
                    onPress={() => edit(toggleBlock(blocks, b.key))}
                    hitSlop={12}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: b.done }}
                    aria-checked={b.done}
                    accessibilityLabel={b.text.trim() || 'Case vide'}
                    style={[
                      styles.box,
                      {
                        borderColor: b.done ? c.accent : c.textSecondary,
                        backgroundColor: b.done ? c.accent : 'transparent',
                      },
                    ]}
                  >
                    {b.done ? <Text style={[styles.mark, { color: c.onAccent }]}>✓</Text> : null}
                  </Pressable>
                  <GrowInput
                    min={36}
                    register={(r) => inputs.current.set(b.key, r)}
                    value={b.text}
                    onChangeText={(t) => typeCheck(b.key, t)}
                    multiline
                    scrollEnabled={false}
                    submitBehavior="submit"
                    returnKeyType="next"
                    onSubmitEditing={() => addCheck(b.key)}
                    onKeyPress={(e) => {
                      if (e.nativeEvent.key !== 'Backspace' || b.text) return;
                      // Le même appui n'efface pas en plus la dernière lettre de la case qui reprend le curseur.
                      e.preventDefault();
                      const r = removeBlock(blocks, b.key);
                      pendingFocus.current = r.focus;
                      edit(r.blocks);
                    }}
                    placeholder="Élément"
                    placeholderTextColor={c.textSecondary}
                    accessibilityLabel={`Case : ${b.text.trim() || 'vide'}`}
                    style={[styles.text, styles.checkText, b.done && styles.done, { color: b.done ? c.textSecondary : c.text }]}
                  />
                </View>
              ),
            )}
          </View>

          <Pressable
            onPress={() => addCheck()}
            accessibilityRole="button"
            accessibilityLabel="Case à cocher"
            style={({ pressed }) => [styles.addCheck, { borderColor: c.line }, pressed && { opacity: 0.6 }]}
          >
            <NoteSymbol name="check_box" size={18} color={c.textSecondary} />
            <Text style={[styles.addCheckText, { color: c.textSecondary }]}>Case à cocher</Text>
          </Pressable>
        </View>
      </Screen>

      <Sheet visible={iconsOpen} onClose={() => setIconsOpen(false)} title="Icône de la note">
        <View style={styles.grid}>
          {NOTE_ICONS.map(([key]) => (
            <Pressable
              key={key}
              onPress={() => {
                setIcon(key);
                latest.current.icon = key;
                changed();
                setIconsOpen(false);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: icon === key }}
              aria-selected={icon === key}
              accessibilityLabel={`Icône ${ICON_LABELS[key]}`}
              style={({ pressed }) => [
                styles.cell,
                {
                  backgroundColor: c.backgroundElement,
                  borderColor: icon === key ? c.accent : 'transparent',
                },
                pressed && { opacity: 0.6 },
              ]}
            >
              <NoteIcon icon={key} size={24} color={icon === key ? c.accent : c.text} />
            </Pressable>
          ))}
          <Pressable
            onPress={() => {
              setIcon(null);
              latest.current.icon = null;
              changed();
              setIconsOpen(false);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: !icon }}
            aria-selected={!icon}
            accessibilityLabel="Aucune icône"
            style={({ pressed }) => [
              styles.cell,
              {
                backgroundColor: c.backgroundElement,
                borderColor: !icon ? c.accent : 'transparent',
              },
              pressed && { opacity: 0.6 },
            ]}
          >
            <Text style={[styles.noneText, { color: c.text }]}>Aucune</Text>
          </Pressable>
        </View>
      </Sheet>

      <Sheet visible={!!menu && !!stored} onClose={() => setMenu(null)} title={menu === 'confirm' ? 'Supprimer cette note ?' : 'Note'}>
        {menu === 'confirm' ? (
          <View style={styles.menu}>
            <Muted>{`« ${stored ? noteTitle(stored) : ''} » sera supprimée du bloc-notes. Elle ne pourra pas être récupérée.`}</Muted>
            <MenuRow
              label="Supprimer"
              warn
              onPress={async () => {
                const id = latest.current.noteId;
                if (timer.current) clearTimeout(timer.current);
                latest.current.dirty = false;
                latest.current.noteId = null;
                setMenu(null);
                await chain.current;
                if (id) await deleteNotepadNote(db, id);
                if (router.canGoBack()) router.back();
                else router.replace('/bloc-notes');
              }}
            />
            <MenuRow label="Annuler" onPress={() => setMenu('menu')} />
          </View>
        ) : (
          <View style={styles.menu}>
            <MenuRow
              label={stored?.pinned ? 'Ne plus épingler' : 'Épingler'}
              onPress={async () => {
                setMenu(null);
                await flush();
                if (stored) await setNotepadPinned(db, stored.id, !stored.pinned);
              }}
            />
            <MenuRow label="Supprimer" warn onPress={() => setMenu('confirm')} />
          </View>
        )}
      </Sheet>
    </>
  );
}

type Input = ComponentRef<typeof TextInput>;

/** Champ multiligne qui grandit avec son texte (sur le web aussi), sans défilement propre : la page défile. */
function GrowInput({ min, register, value, ...props }: TextInputProps & { min: number; register?: (r: Input | null) => void }) {
  const grow = useAutoGrow(value ?? '', min, 100_000);
  // Le champ est connu de la note (curseur posé sur une case ajoutée) ; retiré quand il disparaît.
  useEffect(() => {
    register?.(grow.current);
    return () => register?.(null);
  });
  // Sur le téléphone, le défilement de `Screen` (KeyboardAwareScrollView) garde la ligne en cours de frappe
  // au-dessus du clavier ; la version web n'a pas ce mécanisme : on y garde le champ actif visible de la même façon,
  // pour que le contrôle visuel voie ce que montre le téléphone.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = grow.current as unknown as HTMLElement | null;
    if (el && document.activeElement === el) el.scrollIntoView({ block: 'nearest' });
  }, [value, grow]);
  return (
    <TextInput
      {...props}
      value={value}
      multiline
      scrollEnabled={false}
      // Web : une zone de texte part de 2 lignes ; elle part d'une seule, comme sur le téléphone, puis grandit.
      {...(Platform.OS === 'web' ? { rows: 1 } : {})}
      ref={grow}
      onFocus={(e) => {
        if (Platform.OS === 'web') (grow.current as unknown as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
        props.onFocus?.(e);
      }}
    />
  );
}

function MenuRow({ label, onPress, warn }: { label: string; onPress: () => void; warn?: boolean }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.menuRow, { borderColor: c.line }, pressed && { opacity: 0.6 }]}
    >
      <Text style={[styles.menuText, { color: warn ? c.warn : c.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: Spacing.two,
  },
  spacer: { width: 44 },
  page: { gap: Spacing.two },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  iconSlot: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -10,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 22,
    fontWeight: '600',
    lineHeight: 28,
    paddingVertical: 8,
  },
  meta: { fontSize: 12, marginTop: -6 },
  blocks: { gap: 2 },
  text: { fontSize: 16, lineHeight: 23, paddingVertical: 6, minHeight: 36 },
  check: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  box: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 9,
  },
  mark: { fontSize: 13, fontWeight: '700', lineHeight: 15 },
  checkText: { flex: 1, minWidth: 0 },
  done: { textDecorationLine: 'line-through' },
  addCheck: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: Radius.chip,
    marginTop: Spacing.two,
  },
  addCheckText: { fontSize: 14 },
  // 6 par rangée, comme la maquette : 3 rangées, « Aucune » en dernière case.
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: {
    width: '14.5%',
    flexGrow: 1,
    height: 44,
    borderRadius: Radius.control,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },

  noneText: { fontSize: 12 },
  menu: { gap: 8 },
  menuRow: {
    minHeight: 48,
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  menuText: { fontSize: 16 },
});
