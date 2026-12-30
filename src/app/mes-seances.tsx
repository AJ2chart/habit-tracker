import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { ExerciseRow } from '@/components/session/exercise-row';
import { PlanPage } from '@/components/session/plan-page';
import { takeUndo, UndoBar, type Undo } from '@/components/undo-bar';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { ownSessions } from '@/logic';

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/seances'));

/** « Mes séances » (lot 57e2) : celles gardées pour les refaire, hors programme. Toucher ouvre la séance. */
export default function MySessionsScreen() {
  const { data, reload } = useAppData();
  const c = useTheme();
  const [undo, setUndo] = useState<Undo | null>(null);
  const [error, setError] = useState('');
  const clearUndo = useCallback(() => setUndo(null), []);

  // « Ne plus proposer » se fait dans la séance : « Annuler » est ici, où l'on revient.
  const focused = useIsFocused();
  useEffect(() => {
    const said = focused ? takeUndo() : null;
    if (said) setTimeout(() => setUndo(said), 0);
  });
  if (!data) return <PlanPage label="Programme" onBack={leave} title="Mes séances" />;
  const list = ownSessions(data);
  const undoIt = async (u: Undo) => {
    setUndo(null);
    try {
      await u.undo();
      await reload();
    } catch {
      setError('La séance n’a pas pu être remise. Réessaie.');
    }
  };
  return (
    <PlanPage
      label="Programme"
      onBack={leave}
      title="Mes séances"
      sub={list.length ? 'Hors programme.' : 'Aucune pour l’instant. Une séance créée ici se retrouve dans ton planning et ta routine du matin.'}
      notice={undo ? <UndoBar system item={undo} onDone={clearUndo} onUndo={() => void undoIt(undo)} /> : null}>
      <View style={styles.list}>
        {error ? (
          <Text style={[styles.error, { color: c.miss }]} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        {list.map(({ program, line }) => (
          <ExerciseRow key={program.id} name={program.name} note={line} onPress={() => router.push({ pathname: '/ma-seance', params: { id: program.id } })} />
        ))}
        <Pressable onPress={() => router.push('/ma-seance')} accessibilityRole="button" accessibilityLabel="Nouvelle séance" style={({ pressed }) => [styles.add, pressed && { opacity: 0.6 }]}>
          <Text style={[styles.addText, { color: c.textSecondary }]}>Nouvelle séance</Text>
          <LineIcon name="plus" size={22} color={c.textSecondary} />
        </Pressable>
      </View>
    </PlanPage>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: 14 },
  error: { fontSize: 14, lineHeight: 20, marginBottom: 8 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60 },
  addText: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 22 },
});
