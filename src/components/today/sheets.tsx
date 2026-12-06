import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Chip, Field, Muted, Row, Sheet } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fromKey, KIND_LABELS, opensSession, reminderLabel, ruleLabel, setsDoneForSlot, slotTimeLabel, type Data, type RecurringRule, type Slot } from '@/logic';
import type { RemoveMode } from '@/components/today/timeline';
import { useOnChange } from '@/hooks/use-on-change';

export function SlotDetailSheet({
  slot,
  data,
  onClose,
  onSaveNote,
  onRemove,
  onEditRule,
  onStartSession,
  pinned = false,
  onPin,
}: {
  slot: Slot | null;
  /** Ce bloc est la priorité du jour */
  pinned?: boolean;
  /** Épingler (ou retirer) ce bloc comme priorité du jour */
  onPin?: (on: boolean) => void;
  data: Data;
  onClose: () => void;
  onSaveNote: (note: string) => void;
  /** Retirer le bloc : ce jour-là seulement, ou la répétition à partir de ce jour */
  onRemove: (mode: RemoveMode) => void;
  onEditRule: (rule: RecurringRule) => void;
  /** Ouvre l'écran Séance (bloc Séance lié à un programme) */
  onStartSession: () => void;
}) {
  const c = useTheme();
  const [note, setNote] = useState('');
  const [confirmStop, setConfirmStop] = useState(false);
  useOnChange(slot?.id, () => {
    setNote(slot?.note ?? '');
    setConfirmStop(false);
  });

  if (!slot) return null;
  const rule = slot.ruleId ? data.rules.find((r) => r.id === slot.ruleId) : undefined;
  const habit = slot.habitId ? data.habits.find((h) => h.id === slot.habitId) : undefined;
  const program = opensSession(slot) ? data.programs.find((p) => p.id === slot.programId) : undefined;
  const started = program ? setsDoneForSlot(program, data.measures[slot.date] ?? [], slot.id) > 0 : false;
  const date = fromKey(slot.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const meta = [
    date,
    slotTimeLabel(slot),
    slot.kind ? KIND_LABELS[slot.kind] : '',
    slot.reminderMin != null && !slot.untimed ? `rappel ${reminderLabel(slot.reminderMin)} avant` : '',
    rule ? `↻ ${ruleLabel(rule)}` : '',
    habit ? `Habitude : ${habit.name}` : '',
    program ? `Programme : ${program.name}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const close = () => {
    if (note !== (slot.note ?? '')) onSaveNote(note);
    onClose();
  };

  return (
    <Sheet visible onClose={close} title={slot.title}>
      <Muted style={{ marginTop: -Spacing.two }}>{meta}</Muted>
      {onPin ? (
        <Pressable
          onPress={() => onPin(!pinned)}
          accessibilityRole="button"
          accessibilityState={{ selected: pinned }}
          aria-selected={pinned}
          accessibilityLabel={pinned ? 'Retirer de la priorité du jour' : 'Épingler comme priorité du jour'}
          style={({ pressed }) => [styles.pin, { borderColor: c.accent, backgroundColor: pinned ? c.accent : 'transparent' }, pressed && { opacity: 0.7 }]}>
          <Text style={[styles.pinText, { color: pinned ? c.onAccent : c.accent }]}>{pinned ? '★ Priorité du jour' : '☆ Épingler comme priorité du jour'}</Text>
        </Pressable>
      ) : null}
      {program ? (
        <Button
          label={slot.done ? 'Voir la séance' : started ? 'Reprendre la séance' : 'Commencer la séance'}
          onPress={() => {
            if (note !== (slot.note ?? '')) onSaveNote(note);
            onStartSession();
          }}
          style={{ minHeight: 56 }}
        />
      ) : null}
      <View style={{ gap: 4 }}>
        <Muted>Description</Muted>
        <TextInput
          value={note}
          onChangeText={setNote}
          multiline
          autoFocus={!slot.note && !program}
          placeholder="Ce qui s'est passé, ce qu'il faut retenir, la suite à donner…"
          placeholderTextColor={c.textSecondary}
          style={[styles.note, { color: c.text, backgroundColor: c.background, borderColor: c.line }]}
        />
      </View>
      {rule && !rule.until ? (
        <Button
          label="Modifier le bloc répété"
          variant="small"
          onPress={() => {
            if (note !== (slot.note ?? '')) onSaveNote(note);
            onEditRule(rule);
          }}
        />
      ) : null}
      <View style={{ gap: 6 }}>
        <Muted>{slot.ruleId ? 'Retirer ce bloc' : 'Retirer'}</Muted>
        <Row style={{ flexWrap: 'wrap' }}>
          <Button label={slot.ruleId ? 'Juste aujourd’hui' : 'Retirer du planning'} variant="small" onPress={() => onRemove('today')} />
          {rule && !rule.until ? (
            <Button
              label={confirmStop ? 'Confirmer : ne plus répéter' : 'Ne plus répéter'}
              variant="small"
              onPress={() => (confirmStop ? onRemove('stop') : setConfirmStop(true))}
            />
          ) : null}
        </Row>
      </View>
      {confirmStop ? <Muted>La répétition s’arrête à partir de ce jour : les prochains blocs non faits disparaissent, l’historique reste.</Muted> : null}
      <Row style={{ justifyContent: 'flex-end' }}>
        <Button label="Terminé" onPress={close} />
      </Row>
    </Sheet>
  );
}

export function AddHabitSheet({
  visible,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  onClose: () => void;
  onSubmit: (name: string, perWeek: number) => void;
}) {
  const [name, setName] = useState('');
  const [perWeek, setPerWeek] = useState(7);
  useOnChange(visible, () => {
    if (visible) {
      setName('');
      setPerWeek(7);
    }
  });

  return (
    <Sheet visible={visible} onClose={onClose} title="Nouvelle habitude">
      <Field label="Nom" value={name} onChangeText={setName} placeholder="Ex. Lecture 20 pages" autoFocus />
      <Muted>Fois par semaine</Muted>
      <Row>
        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
          <Chip key={n} label={String(n)} selected={perWeek === n} onPress={() => setPerWeek(n)} style={styles.flex} />
        ))}
      </Row>
      <Row style={{ justifyContent: 'flex-end' }}>
        <Button label="Annuler" variant="ghost" onPress={onClose} />
        <Button label="Ajouter" disabled={!name.trim()} onPress={() => onSubmit(name.trim(), perWeek)} />
      </Row>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pin: { minHeight: 44, borderWidth: 1, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  pinText: { fontSize: 15, fontWeight: '600' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  repeatChip: { paddingHorizontal: 12 },
  habitRow: { borderWidth: 1, borderRadius: Radius.control + 2, padding: 10, gap: Spacing.two },
  habitName: { borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15, fontWeight: '600' },
  note: { minHeight: 150, borderWidth: 1, borderRadius: Radius.control, padding: 10, fontSize: 15, textAlignVertical: 'top' },
});

/** Liste des habitudes : renommer, changer la fréquence, archiver. */
export function ManageHabitsSheet({
  visible,
  data,
  onClose,
  onUpdate,
  onArchive,
}: {
  visible: boolean;
  data: Data;
  onClose: () => void;
  onUpdate: (id: string, name: string, perWeek: number) => void;
  onArchive: (id: string) => void;
}) {
  const c = useTheme();
  const habits = data.habits.filter((h) => !h.archived);
  const [names, setNames] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<string | null>(null);
  useOnChange(visible, () => {
    if (visible) {
      setNames(Object.fromEntries(habits.map((h) => [h.id, h.name])));
      setConfirm(null);
    }
  });

  return (
    <Sheet visible={visible} onClose={onClose} title="Gérer les habitudes">
      {habits.length === 0 ? <Muted>Aucune habitude.</Muted> : null}
      {habits.map((h) => (
        <View key={h.id} style={[styles.habitRow, { borderColor: c.line }]}>
          <TextInput
            value={names[h.id] ?? h.name}
            onChangeText={(t) => setNames({ ...names, [h.id]: t })}
            onEndEditing={() => {
              const n = (names[h.id] ?? '').trim();
              if (n && n !== h.name) onUpdate(h.id, n, h.perWeek);
            }}
            accessibilityLabel="Nom de l'habitude"
            style={[styles.habitName, { color: c.text, borderColor: c.line, backgroundColor: c.background }]}
          />
          <Row>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <Chip key={n} label={String(n)} selected={h.perWeek === n} onPress={() => onUpdate(h.id, (names[h.id] ?? h.name).trim() || h.name, n)} style={styles.flex} />
            ))}
          </Row>
          <Row style={{ justifyContent: 'space-between' }}>
            <Muted>fois par semaine</Muted>
            <Button
              label={confirm === h.id ? "Confirmer l'archivage" : 'Archiver'}
              variant="small"
              onPress={() => (confirm === h.id ? onArchive(h.id) : setConfirm(h.id))}
            />
          </Row>
        </View>
      ))}
      <Muted>Une habitude archivée disparaît des écrans ; ses jours cochés restent dans l’historique et les analyses passées.</Muted>
      <Button label="Terminé" onPress={onClose} />
    </Sheet>
  );
}
