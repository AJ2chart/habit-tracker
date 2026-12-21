import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Button, Chip, Field, Muted, Row, Sheet } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Data } from '@/logic';
import { useOnChange } from '@/hooks/use-on-change';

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
    <Sheet visible={visible} onClose={onClose} dirty={!!name.trim() || perWeek !== 7} title="Nouvelle habitude">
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
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  repeatChip: { paddingHorizontal: 12 },
  habitRow: { borderWidth: 1, borderRadius: Radius.control + 2, padding: 10, gap: Spacing.two },
  habitName: { borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15, fontWeight: '600' },
});

/** Liste des habitudes : renommer, changer la fréquence, archiver. */
export function ManageHabitsSheet({
  visible,
  data,
  onClose,
  onUpdate,
  onArchive,
  onAdd,
}: {
  visible: boolean;
  data: Data;
  onClose: () => void;
  onUpdate: (id: string, name: string, perWeek: number) => void;
  onArchive: (id: string) => void;
  /** Ouvre « Nouvelle habitude » (aussi ouverte par le « + » de la rangée des habitudes, lot 24) */
  onAdd: () => void;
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
      <Button label="+ Nouvelle habitude" variant="small" onPress={onAdd} />
      <Muted>Une habitude archivée disparaît des écrans ; ses jours cochés restent dans l’historique et les analyses passées.</Muted>
      <Button label="Terminé" onPress={onClose} />
    </Sheet>
  );
}
