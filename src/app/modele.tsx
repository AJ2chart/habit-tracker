import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ExerciseSheet } from '@/components/session/exercise-sheet';
import { SortableList } from '@/components/sortable-list';
import { Button, Card, Field, Muted, Row, Screen } from '@/components/ui';
import { Display, Radius, Spacing } from '@/constants/theme';
import { archiveProgram, saveProgram, saveProgramForSlot, updateSlotBlock } from '@/db/actions';
import { newId } from '@/db/repo';
import { useAppData } from '@/hooks/use-app-data';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { checkProgramDraft, exerciseSummary, isDeloadSession, moveItem, NEW_EXERCISE, programToDraft, type ExerciseDraft, type Program } from '@/logic';

type RowDraft = { key: string; d: ExerciseDraft };
const GAP = 8;

/** Résumé d'un exercice en cours de saisie ; null tant qu'il n'est pas complet. */
function draftSummary(d: ExerciseDraft): string | null {
  const r = checkProgramDraft({ name: 'x', exercises: [d] });
  return r.ok ? exerciseSummary(r.value.exercises[0]) : null;
}

/**
 * Éditeur de modèle de séance (plein écran). Exercices en lignes compactes, réordonnées par glisser-déposer ;
 * toucher une ligne ouvre ses champs dans une feuille. Ouvert depuis l'écran Séance (`slot`) : on choisit
 * « Juste aujourd'hui » (copie pour ce bloc) ou « Modifier le modèle ».
 */
export default function ModelScreen() {
  const { id, slot: slotId } = useLocalSearchParams<{ id?: string; slot?: string }>();
  const { db, data, reload } = useAppData();
  const c = useTheme();

  const slot = data && slotId ? Object.values(data.slots).flat().find((s) => s.id === slotId) : undefined;
  const current: Program | undefined = data?.programs.find((p) => p.id === (slot ? slot.programId : id));
  /** Modèle d'origine (celui qu'on modifie avec « Modifier le modèle ») */
  const model = current?.sourceId ? data?.programs.find((p) => p.id === current.sourceId) : current;

  const [name, setName] = useState('');
  const [rows, setRows] = useState<RowDraft[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);

  // Brouillon rempli quand les données arrivent (ou en changeant de modèle).
  useOnChange(`${id}|${slotId}|${!!data}|${current?.id}`, () => {
    if (!data) return;
    const d = current ? programToDraft(current) : { name: '', exercises: [{ ...NEW_EXERCISE }] };
    setName(d.name);
    setRows(d.exercises.map((x) => ({ key: newId(), d: x })));
    setOpen(current ? null : 0);
  });

  const leave = () => (router.canGoBack() ? router.back() : router.navigate('/modeles'));

  const save = async (mode: 'model' | 'today') => {
    const r = checkProgramDraft({ name, exercises: rows.map((x) => x.d) });
    if (!r.ok) {
      setError(r.error);
      const m = /^Exercice (\d+)/.exec(r.error);
      if (m) setOpen(Number(m[1]) - 1);
      return;
    }
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (mode === 'today' && slot) await saveProgramForSlot(db, slot.id, r.value);
      else {
        const saved = await saveProgram(db, { id: model?.id, ...r.value });
        // Le bloc avait une copie du jour : il repart sur le modèle modifié.
        if (slot && slot.programId !== saved) await updateSlotBlock(db, slot.id, { programId: saved });
      }
      await reload();
      leave();
    } catch {
      setError('Le modèle n’a pas pu être enregistré. Réessaie.');
      setBusy(false);
    }
  };

  const setRow = (i: number, d: ExerciseDraft) => setRows(rows.map((x, j) => (j === i ? { ...x, d } : x)));

  if (data && (id || slotId) && !current)
    return (
      <Screen title="Modèle" back="/modeles">
        <Muted>{slotId ? 'Ce bloc n’a pas de modèle de séance.' : 'Modèle introuvable.'}</Muted>
      </Screen>
    );

  return (
    <Screen title={slot ? 'Séance du bloc' : current ? 'Modèle' : 'Nouveau modèle'} back="/modeles" scrollEnabled={!dragging}>
      <Field label="NOM DU MODÈLE" accessibilityLabel="Nom du modèle" value={name} onChangeText={setName} placeholder="Haut du corps" maxLength={60} />

      {slot && isDeloadSession(slot, current) ? (
        <Muted>Semaine deload : garde ici les séries normales, la séance en retire une par exercice.</Muted>
      ) : null}
      <Muted>Touche un exercice pour le modifier. Appui long sur ≡ puis glisse pour changer l’ordre.</Muted>
      <SortableList
        items={rows}
        keyOf={(x) => x.key}
        gap={GAP}
        onDragChange={setDragging}
        onMove={(from, to) => setRows(moveItem(rows, from, to))}
        handleLabel={(x, i) => `Déplacer l’exercice ${i + 1}${x.d.name ? `, ${x.d.name}` : ''}`}
        renderItem={(x, i, handle, lifted) => {
          const summary = draftSummary(x.d);
          return (
            <View
              style={[
                styles.row,
                { backgroundColor: c.backgroundElement, borderColor: lifted ? c.accent : c.cardBorder },
                lifted && { boxShadow: `0 4px 14px rgba(0,0,0,0.45), 0 0 8px ${c.accent}55` },
              ]}>
              {handle(<Text style={[styles.grip, { color: lifted ? c.accent : c.textSecondary }]}>≡</Text>)}
              <Pressable
                onPress={() => setOpen(i)}
                accessibilityRole="button"
                accessibilityLabel={`Modifier l’exercice ${i + 1}${x.d.name ? `, ${x.d.name}` : ''}`}
                style={({ pressed }) => [styles.rowBody, pressed && { opacity: 0.6 }]}>
                <Text style={[styles.rowName, { color: c.text }]} numberOfLines={1}>
                  {x.d.name.trim() || `Exercice ${i + 1}`}
                </Text>
                <Text style={[styles.rowMeta, { color: summary ? c.textSecondary : c.warn }]} numberOfLines={1}>
                  {summary ?? 'À compléter'}
                </Text>
              </Pressable>
              <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
            </View>
          );
        }}
      />
      <Button
        label="+ Ajouter un exercice"
        variant="ghost"
        onPress={() => {
          setRows([...rows, { key: newId(), d: { ...NEW_EXERCISE } }]);
          setOpen(rows.length);
        }}
      />

      {error ? <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">{error}</Text> : null}
      {slot ? (
        <Card>
          <Muted>Enregistrer pour…</Muted>
          <Row>
            <Button label="Juste aujourd’hui" variant="ghost" onPress={() => void save('today')} disabled={busy} style={styles.flex} />
            <Button label="Modifier le modèle" onPress={() => void save('model')} disabled={busy} style={styles.flex} />
          </Row>
        </Card>
      ) : (
        <Button label="Enregistrer le modèle" onPress={() => void save('model')} disabled={busy} style={styles.big} />
      )}
      {!slot && current ? (
        confirmArchive ? (
          <View style={{ gap: Spacing.one }}>
            <Muted>Il ne sera plus proposé. Les séances déjà notées restent dans l’historique.</Muted>
            <Row>
              <Button label="Annuler" variant="ghost" onPress={() => setConfirmArchive(false)} style={styles.flex} />
              <Button label="Archiver" onPress={() => void archiveProgram(db, current.id).then(reload).then(leave)} style={styles.flex} />
            </Row>
          </View>
        ) : (
          <Button label="Archiver le modèle" variant="ghost" onPress={() => setConfirmArchive(true)} />
        )
      ) : null}

      <ExerciseSheet
        index={open}
        draft={open != null ? (rows[open]?.d ?? null) : null}
        onChange={(d) => open != null && setRow(open, d)}
        onClose={() => setOpen(null)}
        error={open != null && error.startsWith(`Exercice ${open + 1} `) ? error : ''}
        onDuplicate={() => {
          if (open == null) return;
          const copy = { key: newId(), d: { ...rows[open].d } };
          setRows([...rows.slice(0, open + 1), copy, ...rows.slice(open + 1)]);
          setOpen(open + 1);
        }}
        onDelete={() => {
          if (open == null) return;
          setRows(rows.filter((_, j) => j !== open));
          setOpen(null);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  big: { minHeight: 56 },
  error: { fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 64, borderWidth: 1, borderRadius: Radius.control, paddingRight: Spacing.two },
  grip: { fontSize: 22, width: 48, textAlign: 'center', lineHeight: 64 },
  rowBody: { flex: 1, paddingVertical: Spacing.two, gap: 2 },
  rowName: { fontSize: 16, fontWeight: '600' },
  rowMeta: { fontSize: 13, fontFamily: Display.regular },
  chevron: { fontSize: 22 },
});
