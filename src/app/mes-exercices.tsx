import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { ExerciseRow, joinPanel, tileNote } from '@/components/session/exercise-row';
import { TextTabs } from '@/components/session/exercise-settings';
import { PlanPage } from '@/components/session/plan-page';
import { SearchField } from '@/components/session/search-field';
import { takeUndo, UndoBar, type Undo } from '@/components/undo-bar';
import { mergeExercises, undoMerge } from '@/db/merge';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { duplicateSuggestions, exerciseKey, exerciseList, exerciseTiles, searchTiles, TYPE_TABS, typeLabel, type ExerciseItem, type ExerciseTile, type ExerciseType } from '@/logic';

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/seances'));

/**
 * « Mes exercices » (lot 57e1) : un type à la fois, avec les derniers réglages ; le champ cherche dans tous les types.
 * Deux noms qui désignent sans doute le même exercice sont proposés en haut, à réunir.
 */
export default function MyExercisesScreen() {
  const { db, data, reload } = useAppData();
  const c = useTheme();
  const [query, setQuery] = useState('');
  /** Type choisi ; null : le premier qui a des exercices */
  const [picked, setPicked] = useState<ExerciseType | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [error, setError] = useState('');
  const clearUndo = useCallback(() => setUndo(null), []);

  // Réunis depuis la fiche : « Annuler » est ici, où l'on revient.
  const focused = useIsFocused();
  useEffect(() => {
    const said = focused ? takeUndo() : null;
    if (said) setTimeout(() => setUndo(said), 0);
  });

  if (!data) return <PlanPage label="Programme" onBack={leave} title="Mes exercices" />;
  const tiles = exerciseTiles(data);
  const pairs = duplicateSuggestions(exerciseList(data));
  const searching = !!exerciseKey(query);
  const tab = picked ?? TYPE_TABS.find((t) => tiles.some((x) => x.type === t)) ?? TYPE_TABS[0];
  // Sans type, il ne doit pas disparaître : il reste à la fin, quel que soit l'onglet.
  const shown = searching ? searchTiles(tiles, query) : [...tiles.filter((t) => t.type === tab), ...tiles.filter((t) => !t.type)];

  const open = (t: ExerciseTile) => {
    Keyboard.dismiss();
    router.push({ pathname: '/exercice', params: { id: t.id } });
  };
  const join = async (keep: ExerciseItem, drop: ExerciseItem) => {
    setError('');
    try {
      await mergeExercises(db, drop.type.id, keep.type.id);
      await reload();
      setUndo({ text: `Réunis dans ${keep.type.name}`, undo: () => undoMerge(db, drop.type.id) });
    } catch {
      setError('Les deux exercices n’ont pas pu être réunis. Réessaie.');
    }
  };
  const undoIt = async (u: Undo) => {
    setUndo(null);
    try {
      await u.undo();
      await reload();
    } catch {
      setError('Ils n’ont pas pu être séparés. Réessaie depuis la fiche.');
    }
  };

  return (
    <View style={styles.flex}>
      <PlanPage
        label="Programme"
        onBack={leave}
        title="Mes exercices"
        sub={tiles.length ? 'Tes derniers réglages.' : 'Aucun exercice pour l’instant. Ils arrivent avec ta première séance.'}
        notice={undo ? <UndoBar system item={undo} onDone={clearUndo} onUndo={() => void undoIt(undo)} /> : null}>
        {tiles.length ? (
          <>
            <SearchField value={query} onChange={setQuery} on={searching} placeholder="Chercher" label="Chercher un exercice" />
            {error ? (
              <Text style={[styles.error, { color: c.miss }]} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
            {searching ? null : (
              <>
                {pairs.map(([a, b]) => (
                  <ExerciseRow
                    key={`${a.type.id}-${b.type.id}`}
                    name={`${a.type.name} et ${b.type.name}`}
                    note={'Sans doute le même. Les réunir\u00a0?'}
                    label={`Réunir ${a.type.name} et ${b.type.name}`}
                    onPress={() => setPanel(joinPanel(a, b, (keep, drop) => void join(keep, drop)))}
                  />
                ))}
                <TextTabs label="Type" spread items={TYPE_TABS.map((t) => ({ key: t, label: typeLabel(t) }))} value={tab} onPick={setPicked} />
              </>
            )}
            {shown.map((t) => (
              <ExerciseRow key={t.id} name={t.name} summary={t.summary} note={tileNote(t)} onPress={() => open(t)} />
            ))}
            {shown.length ? null : <Text style={[styles.empty, { color: c.textSecondary }]}>{searching ? 'Aucun exercice de ce nom.' : 'Aucun exercice de ce type.'}</Text>}
          </>
        ) : null}
      </PlanPage>
      <ActionPanel panel={panel} onClose={() => setPanel(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  error: { fontSize: 14, lineHeight: 20, marginBottom: 8 },
  empty: { fontSize: 15, lineHeight: 21, marginTop: 14 },
});
