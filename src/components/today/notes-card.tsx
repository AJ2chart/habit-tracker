import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Card, Chip, Sheet } from '@/components/ui';
import { Radius } from '@/constants/theme';
import { useOnChange } from '@/hooks/use-on-change';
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
  onNotepad,
  onTyping,
}: {
  notes: DayNote[];
  /** Note ouverte directement en modification (touchée dans l'aperçu d'Aujourd'hui) */
  editId?: string | null;
  /** Ouvre le clavier sur « Nouvelle note » (bouton « + Note ») */
  autoFocus?: boolean;
  onAdd: (text: string) => void;
  onUpdate: (id: string, text: string) => void;
  onDelete: (id: string) => void;
  /**
   * Lot 23c : bascule « Du jour / Bloc-notes » de la saisie d'une nouvelle note (widgets « Note », « + Note ») :
   * « Bloc-notes » ouvre une note du bloc-notes, avec ce qui était déjà tapé.
   */
  onNotepad?: (draft: string) => void;
  /** Lot 25 : une nouvelle note est en cours de frappe, pas encore ajoutée (la feuille demande confirmation avant de fermer). */
  onTyping?: (typing: boolean) => void;
}) {
  const c = useTheme();
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<string | null>(editId ?? null);
  const [editText, setEditText] = useState(() => notes.find((n) => n.id === editId)?.text ?? '');
  const typing = !!draft.trim();
  useEffect(() => {
    onTyping?.(typing);
  }, [typing, onTyping]);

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
      {/* Juste au-dessus du champ, pour rester visible avec lui (la feuille défile jusqu'au champ actif). */}
      {autoFocus && onNotepad ? (
        <View style={styles.toggle}>
          <Chip label="Du jour" selected onPress={() => {}} accessibilityLabel="Note du jour" style={styles.flex} />
          <Chip label="Bloc-notes" onPress={() => onNotepad(draft.trim())} accessibilityLabel="Écrire dans le bloc-notes" style={styles.flex} />
        </View>
      ) : null}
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

/** Feuille des notes du jour : bouton « + Note » de l'en-tête ou de la zone des notes (clavier ouvert), « Tout voir » ou une note de l'aperçu. */
export function NotesSheet({
  visible,
  onClose,
  focusNew,
  ...props
}: Omit<Parameters<typeof NotesCard>[0], 'autoFocus' | 'onTyping'> & { visible: boolean; onClose: () => void; focusNew: boolean }) {
  const [typing, setTyping] = useState(false);
  useOnChange(visible, () => setTyping(false));
  return (
    <Sheet visible={visible} onClose={onClose} dirty={typing} title="Notes du jour">
      <NotesCard {...props} autoFocus={focusNew} onTyping={setTyping} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  toggle: { flexDirection: 'row', gap: 8 },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  time: { fontSize: 13, fontVariant: ['tabular-nums'], paddingTop: 2, width: 40 },
  text: { fontSize: 15, lineHeight: 21 },
  del: { fontSize: 20, lineHeight: 22, paddingHorizontal: 4 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 8, fontSize: 15 },
  addBtn: { width: 40, height: 40, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  addText: { fontSize: 22, fontWeight: '600', lineHeight: 26 },
});
