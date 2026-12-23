import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ExercisePicker } from '@/components/session/exercise-picker';
import { ExerciseSheet } from '@/components/session/exercise-sheet';
import { SortableList } from '@/components/sortable-list';
import { Display, Radius, Spacing } from '@/constants/theme';
import { newId } from '@/db/repo';
import { useTheme } from '@/hooks/use-theme';
import { checkProgramDraft, draftExerciseType, exerciseSummary, exerciseTiles, mergedNameWarning, moveItem, NEW_EXERCISE, type Data, type ExerciseDraft, type ExerciseType } from '@/logic';

type RowDraft = { key: string; d: ExerciseDraft };
const GAP = 8;

/** Résumé d'un exercice en cours de saisie ; null tant qu'il n'est pas complet. */
function draftSummary(d: ExerciseDraft): string | null {
  const r = checkProgramDraft({ name: 'x', exercises: [d] });
  return r.ok ? exerciseSummary(r.value.exercises[0]) : null;
}

/**
 * Composition d'une séance, partagée par la fiche d'un modèle et la séance libre (lot P3b). `list` : exercices en
 * lignes compactes, réordonnés par glisser-déposer, toucher une ligne ouvre ses champs ; `picker` : « Ajouter un
 * exercice », les tuiles (à passer à `tail` de `Screen`) ; `sheet` : la feuille de l'exercice ouvert (hors de l'écran).
 */
export function useExerciseComposer(data: Data | null, error: string, setError: (e: string) => void) {
  const c = useTheme();
  const [rows, writeRows] = useState<RowDraft[]>([]);
  /** Toute correction efface l'erreur affichée : elle ne reste pas au-dessus du bouton une fois réglée. */
  const setRows: typeof writeRows = (next) => {
    if (error) setError('');
    writeRows(next);
  };
  const [open, setOpen] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const tiles = useMemo(() => (data ? exerciseTiles(data) : []), [data]);
  const exercises = rows.map((x) => x.d);

  const add = (d: ExerciseDraft) => setRows((list) => [...list, { key: newId(), d }]);
  const addNew = (type: ExerciseType | null) => {
    add({ ...NEW_EXERCISE, ...(type ? { type } : {}) });
    setOpen(rows.length);
  };

  const list = (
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
  );

  const current = open != null ? (rows[open]?.d ?? null) : null;
  const sheet = (
    <ExerciseSheet
      index={open}
      draft={current}
      type={data && current ? draftExerciseType(data.measureTypes, current) : null}
      warning={data && current ? mergedNameWarning(data.measureTypes, current.name, current.kind) : null}
      onChange={(d) => setRows(rows.map((x, j) => (j === open ? { ...x, d } : x)))}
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
  );

  return {
    exercises,
    /** Remplace toute la liste (modèle chargé) */
    load: (list: ExerciseDraft[]) => {
      setRows(list.map((d) => ({ key: newId(), d })));
      setOpen(null);
    },
    /** Ouvre l'exercice nommé par une erreur (« Exercice 2 : … ») */
    showError: (message: string) => {
      const m = /^Exercice (\d+)/.exec(message);
      if (m) setOpen(Number(m[1]) - 1);
    },
    dragging,
    list,
    picker: <ExercisePicker tiles={tiles} added={exercises} onAdd={(t) => add({ ...t.draft })} onNew={addNew} />,
    sheet,
  };
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 64, borderWidth: 1, borderRadius: Radius.control, paddingRight: Spacing.two },
  grip: { fontSize: 22, width: 48, textAlign: 'center', lineHeight: 64 },
  rowBody: { flex: 1, paddingVertical: Spacing.two, gap: 2 },
  rowName: { fontSize: 16, fontWeight: '600' },
  rowMeta: { fontSize: 13, fontFamily: Display.regular },
  chevron: { fontSize: 22 },
});
