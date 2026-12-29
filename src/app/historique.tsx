import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { EditSessionSheet } from '@/components/session/edit-session-sheet';
import { SessionCard } from '@/components/session/session-card';
import { Button, Card, ListScreen, Muted, Row, Sheet } from '@/components/ui';
import { deleteSessionRecords, saveWorkoutEdit, skipSlot } from '@/db/actions';
import { Spacing } from '@/constants/theme';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { doneLength, doneTitle, formatDayShort, inPlan, PLAN_LOSS, sessionHistory, type HistoryItem, type Slot } from '@/logic';

/**
 * Historique des séances (S1b) : liste simple des séances faites, la plus récente d'abord (date, nom, durée,
 * ressenti). Toucher une ligne ouvre la même carte que dans l'onglet Séances. S5 : une séance dont le bloc a été
 * supprimé est listée aussi (« bloc retiré du planning »), et toute séance peut être supprimée avec ses séries.
 */
export default function HistoryScreen() {
  const c = useTheme();
  const { db, data, today, reload } = useAppData();
  const [open, setOpen] = useState<HistoryItem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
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
          const meta = [data ? doneLength(data, s) : '', s.removed ? 'bloc retiré du planning' : ''].filter(Boolean).join(' · ');
          const name = data ? doneTitle(data, s) : s.title;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${formatDayShort(s.date, true)}, ${name}${meta ? `, ${meta}` : ''}`}
              onPress={() => setOpen(s)}
              style={({ pressed }) => [styles.row, { borderBottomColor: c.line }, pressed && { opacity: 0.6 }]}>
              <Text style={[styles.date, { color: c.textSecondary }]}>{formatDayShort(s.date, true)}</Text>
              <View style={styles.main}>
                <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
                  {name}
                </Text>
                {meta ? <Text style={[styles.meta, { color: c.textSecondary }]}>{meta}</Text> : null}
              </View>
              <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
            </Pressable>
          );
        }}
      />
      {open && data ? (
        <Sheet
          visible
          onClose={() => {
            setOpen(null);
            setConfirmDelete(false);
          }}
          title="Séance">
          <SessionCard
            data={data}
            slot={open}
            today={today}
            onEdit={
              open.removed
                ? undefined
                : () => {
                    const s = open;
                    setOpen(null);
                    setTimeout(() => setEdit(s), 350);
                  }
            }
          />
          {open.removed ? <Muted>Son bloc a été retiré du planning, mais elle compte encore dans l’Analyse.</Muted> : null}
          {confirmDelete ? (
            <View style={styles.confirm}>
              <Muted>Ses séries, sa durée et son ressenti sont effacés : elle ne compte plus dans l’Analyse.{!open.removed && data && inPlan(data, open) ? ` ${PLAN_LOSS}` : ''}</Muted>
              <Row>
                <Button label="Annuler" variant="ghost" onPress={() => setConfirmDelete(false)} style={styles.flex} />
                <Button
                  label="Supprimer"
                  accessibilityLabel={`Supprimer définitivement ${open.title}`}
                  onPress={() => {
                    const s = open;
                    setOpen(null);
                    setConfirmDelete(false);
                    void (async () => {
                      await deleteSessionRecords(db, s.id);
                      if (!s.removed) await skipSlot(db, s);
                      await reload();
                    })();
                  }}
                  style={styles.flex}
                />
              </Row>
            </View>
          ) : (
            <Button label="Supprimer la séance" accessibilityLabel={`Supprimer la séance ${open.title}`} variant="ghost" onPress={() => setConfirmDelete(true)} />
          )}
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
  confirm: { gap: Spacing.two },
  flex: { flex: 1 },
});
