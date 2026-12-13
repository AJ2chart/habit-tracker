import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { EditSessionSheet } from '@/components/session/edit-session-sheet';
import { SessionCard } from '@/components/session/session-card';
import { saveWorkoutEdit } from '@/db/actions';
import { Card, ListScreen, Muted, Sheet } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { doneLength, formatDayShort, sessionHistory, type Slot } from '@/logic';

/**
 * Historique des séances (S1b) : liste simple des séances faites, la plus récente d'abord (date, nom, durée,
 * ressenti). Toucher une ligne ouvre la même carte que dans l'onglet Séances.
 */
export default function HistoryScreen() {
  const c = useTheme();
  const { db, data, today, reload } = useAppData();
  const [open, setOpen] = useState<Slot | null>(null);
  /** « Modifier » depuis la carte : la carte se ferme, puis la correction s'ouvre (deux fenêtres à la suite). */
  const [edit, setEdit] = useState<Slot | null>(null);
  const items = data ? sessionHistory(data) : [];

  return (
    <>
      <ListScreen
        title="Historique"
        subtitle={data ? `${items.length} séance${items.length > 1 ? 's' : ''} faite${items.length > 1 ? 's' : ''}` : 'Chargement…'}
        back="/seances"
        items={items}
        keyOf={(s) => s.id}
        top={data && !items.length ? <Card><Muted>Aucune séance faite pour l’instant. Elles s’ajoutent ici à la fin de chaque séance.</Muted></Card> : null}
        renderItem={(s) => {
          const meta = data ? doneLength(data, s) : '';
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${formatDayShort(s.date, true)}, ${s.title}${meta ? `, ${meta}` : ''}`}
              onPress={() => setOpen(s)}
              style={({ pressed }) => [styles.row, { borderBottomColor: c.line }, pressed && { opacity: 0.6 }]}>
              <Text style={[styles.date, { color: c.textSecondary }]}>{formatDayShort(s.date, true)}</Text>
              <View style={styles.main}>
                <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
                  {s.title}
                </Text>
                {meta ? <Text style={[styles.meta, { color: c.textSecondary }]}>{meta}</Text> : null}
              </View>
              <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
            </Pressable>
          );
        }}
      />
      {open && data ? (
        <Sheet visible onClose={() => setOpen(null)} title="Séance">
          <SessionCard
            data={data}
            slot={open}
            today={today}
            onEdit={() => {
              const s = open;
              setOpen(null);
              setTimeout(() => setEdit(s), 350);
            }}
          />
        </Sheet>
      ) : null}
      {edit && data ? (
        <EditSessionSheet
          slot={edit}
          data={data}
          onClose={() => setEdit(null)}
          onSave={async (e, typeIds) => {
            await saveWorkoutEdit(db, edit, typeIds, e);
            await reload();
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 60, paddingVertical: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth },
  date: { width: 92, fontSize: 14 },
  main: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 16, fontWeight: '600' },
  meta: { fontSize: 14 },
  chevron: { fontSize: 22 },
});
