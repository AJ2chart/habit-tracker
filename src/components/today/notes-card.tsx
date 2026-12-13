import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Card, Muted, Sheet, TextButton } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { DayNote } from '@/logic';

/**
 * Notes rapides du jour : un ressenti à chaud, une fin de journée de travail…
 * Chaque note garde son heure. Toucher une note pour la modifier ; la vider la supprime.
 */
export function NotesCard({
  notes,
  onAdd,
  onUpdate,
  onDelete,
  autoFocus,
  editId,
}: {
  notes: DayNote[];
  /** Note ouverte directement en modification (touchée dans l'aperçu d'Aujourd'hui) */
  editId?: string | null;
  /** Ouvre le clavier sur « Nouvelle note » (bouton « + Note ») */
  autoFocus?: boolean;
  onAdd: (text: string) => void;
  onUpdate: (id: string, text: string) => void;
  onDelete: (id: string) => void;
}) {
  const c = useTheme();
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<string | null>(editId ?? null);
  const [editText, setEditText] = useState(() => notes.find((n) => n.id === editId)?.text ?? '');

  const add = () => {
    const t = draft.trim();
    if (!t) return;
    onAdd(t);
    setDraft('');
  };

  const saveEdit = (n: DayNote) => {
    const t = editText.trim();
    if (!t) onDelete(n.id);
    else if (t !== n.text) onUpdate(n.id, t);
    setEditing(null);
  };

  return (
    <Card>
      {notes.map((n) => (
        <View key={n.id} style={styles.note}>
          <Text style={[styles.time, { color: c.textSecondary }]}>{n.time}</Text>
          {editing === n.id ? (
            <TextInput
              autoFocus
              value={editText}
              onChangeText={setEditText}
              onBlur={() => saveEdit(n)}
              multiline
              accessibilityLabel={`Modifier la note de ${n.time}`}
              style={[styles.input, styles.flex, { color: c.text, backgroundColor: c.background, borderColor: c.text }]}
            />
          ) : (
            <Pressable
              style={styles.flex}
              onPress={() => {
                setEditText(n.text);
                setEditing(n.id);
              }}
              accessibilityRole="button"
              accessibilityHint="Touche pour modifier">
              <Text style={[styles.text, { color: c.text }]}>{n.text}</Text>
            </Pressable>
          )}
          <Pressable onPress={() => onDelete(n.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Supprimer la note de ${n.time}`}>
            <Text style={[styles.del, { color: c.textSecondary }]}>×</Text>
          </Pressable>
        </View>
      ))}
      <View style={styles.addRow}>
        <TextInput
          value={draft}
          autoFocus={autoFocus}
          onChangeText={setDraft}
          onSubmitEditing={add}
          returnKeyType="done"
          placeholder="Un ressenti, là, maintenant… #étiquettes"
          placeholderTextColor={c.textSecondary}
          accessibilityLabel="Nouvelle note"
          style={[styles.input, styles.flex, { color: c.text, backgroundColor: c.background, borderColor: c.line }]}
        />
        <Pressable
          onPress={add}
          disabled={!draft.trim()}
          accessibilityRole="button"
          accessibilityLabel="Ajouter la note"
          style={({ pressed }) => [
            styles.addBtn,
            { backgroundColor: draft.trim() ? c.accent : c.backgroundSelected },
            pressed && { opacity: 0.7 },
          ]}>
          <Text style={[styles.addText, { color: draft.trim() ? c.onAccent : c.textSecondary }]}>+</Text>
        </Pressable>
      </View>
    </Card>
  );
}

/** Nombre de notes montrées dans l'aperçu d'Aujourd'hui. */
const PREVIEW = 3;

/**
 * Aperçu des notes du jour sous le planning : les 3 dernières (la plus récente en haut), heure et début du texte
 * sur une ligne. Toucher une note l'ouvre en modification ; « Tout voir » ouvre la liste complète.
 */
export function NotesPreview({ notes, onOpen, onNew }: { notes: DayNote[]; onOpen: (id?: string) => void; onNew: () => void }) {
  const c = useTheme();
  const shown = notes.slice(-PREVIEW).reverse();
  const more = notes.length - shown.length;
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>NOTES DU JOUR</Text>
        {notes.length ? (
          <Text style={[styles.count, { color: c.text }]} accessibilityLabel={`${notes.length} note${notes.length > 1 ? 's' : ''}`}>
            {notes.length}
          </Text>
        ) : null}
        <View style={styles.flex} />
        {/* Lot 13 : « Tout voir » seulement s'il y a des notes cachées (plus que l'aperçu). */}
        {more > 0 ? <TextButton label="Tout voir" onPress={() => onOpen()} accessibilityLabel="Voir toutes les notes" /> : null}
        <TextButton label="+ Note" onPress={onNew} accessibilityLabel="Ajouter une note du jour" />
      </View>
      {shown.map((n) => (
        <Pressable
          key={n.id}
          onPress={() => onOpen(n.id)}
          accessibilityRole="button"
          accessibilityLabel={`Note de ${n.time} : ${n.text}. Modifier`}
          style={({ pressed }) => [styles.previewRow, { borderColor: c.line }, pressed && { opacity: 0.6 }]}>
          <Text style={[styles.time, { color: c.textSecondary, paddingTop: 0 }]}>{n.time}</Text>
          <Text numberOfLines={1} style={[styles.text, styles.flex, { color: c.text }]}>
            {n.text}
          </Text>
        </Pressable>
      ))}
      {more > 0 ? (
        <Pressable onPress={() => onOpen()} accessibilityRole="button" hitSlop={6} style={styles.moreLine}>
          <Muted>{`+ ${more} autre${more > 1 ? 's' : ''} note${more > 1 ? 's' : ''}`}</Muted>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Feuille des notes du jour : bouton « + Note » de l'en-tête ou de la zone des notes (clavier ouvert), « Tout voir » ou une note de l'aperçu. */
export function NotesSheet({
  visible,
  onClose,
  focusNew,
  ...props
}: Omit<Parameters<typeof NotesCard>[0], 'autoFocus'> & { visible: boolean; onClose: () => void; focusNew: boolean }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Notes du jour">
      <NotesCard {...props} autoFocus={focusNew} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  section: { gap: Spacing.two },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two },
  kicker: { fontSize: 11, fontWeight: '600', letterSpacing: 1.4 },
  count: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth },
  moreLine: { minHeight: 32, justifyContent: 'center', alignSelf: 'flex-start' },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  time: { fontSize: 13, fontVariant: ['tabular-nums'], paddingTop: 2, width: 40 },
  text: { fontSize: 15, lineHeight: 21 },
  del: { fontSize: 20, lineHeight: 22, paddingHorizontal: 4 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 8, fontSize: 15 },
  addBtn: { width: 40, height: 40, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  addText: { fontSize: 22, fontWeight: '600', lineHeight: 26 },
});
