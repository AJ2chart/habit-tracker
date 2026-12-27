import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Chip, Field, Muted, Row, Sheet } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { activeHabits, HABIT_MAX, habitsFull, type Data } from '@/logic';
import { useOnChange } from '@/hooks/use-on-change';

export const FULL_TITLE = `${HABIT_MAX} habitudes, c’est le max. Laquelle tu arrêtes\u00a0?`;

/** À la 6e habitude (lot 56a) : la liste de celles qu'on peut arrêter. */
export function StopHabitList({ data, onStop }: { data: Data; onStop: (id: string) => void }) {
  const c = useTheme();
  return (
    <View>
      <Muted>Elle garde son historique.</Muted>
      {activeHabits(data).map((h) => (
        <Pressable key={h.id} onPress={() => onStop(h.id)} accessibilityRole="button" accessibilityLabel={`Arrêter ${h.name}`} style={({ pressed }) => [styles.stop, pressed && { opacity: 0.6 }]}>
          <Text style={[styles.stopText, { color: c.text }]}>{h.name}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function AddHabitSheet({
  visible,
  onClose,
  data,
  onSubmit,
}: {
  visible: boolean;
  onClose: () => void;
  data: Data;
  /** `stopId` : habitude à arrêter pour lui faire de la place (lot 56a) */
  onSubmit: (name: string, perWeek: number, stopId?: string) => void;
}) {
  const [name, setName] = useState('');
  const [perWeek, setPerWeek] = useState(7);
  /** Déjà 5 habitudes : la fiche demande laquelle arrêter */
  const [asking, setAsking] = useState(false);
  useOnChange(visible, () => {
    if (visible) {
      setName('');
      setPerWeek(7);
      setAsking(false);
    }
  });

  if (asking)
    return (
      <Sheet visible={visible} onClose={onClose} onBack={() => setAsking(false)} light title={FULL_TITLE}>
        <StopHabitList data={data} onStop={(id) => onSubmit(name.trim(), perWeek, id)} />
      </Sheet>
    );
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
        <Button label="Ajouter" disabled={!name.trim()} onPress={() => (habitsFull(data) ? setAsking(true) : onSubmit(name.trim(), perWeek))} />
      </Row>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  stop: { minHeight: 52, justifyContent: 'center' },
  stopText: { fontSize: 16, lineHeight: 22 },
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
  /** Ouvre « Nouvelle habitude » (aussi ouverte par le « + » de l’en-tête des habitudes, lot 28) */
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
