import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GoalForm, type GoalTarget } from '@/components/goals/goal-form';
import { GoalsSky } from '@/components/goals/goal-sky';
import { Muted, Screen } from '@/components/ui';
import { UndoBar, type Undo } from '@/components/undo-bar';
import { Display, Radius } from '@/constants/theme';
import { setGoalRemoved } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { goalAreas, goalsTitle, goalValue, openingArea } from '@/logic';

const NONE = { sub: 'Rien à atteindre pour l’instant', title: 'Aucun objectif', note: '', bad: false, id: null };

/**
 * Objectifs (lot 62a) : un ciel étoilé, une constellation par composante, une étoile par objectif. Une composante à la fois,
 * pour que tout tienne sur l'écran ; elle s'ouvre sur celle où quelque chose coince.
 */
export default function GoalsScreen() {
  const c = useTheme();
  const { db, data, today, reload } = useAppData();
  /** Composante touchée ; null : celle de l'ouverture */
  const [picked, setPicked] = useState<string | null>(null);
  const [form, setForm] = useState<GoalTarget | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  // Objectif retiré depuis sa page : retour ici, avec de quoi l'annuler. `quand` : le même, retiré deux fois de suite.
  const { retire, nom, quand } = useLocalSearchParams<{ retire?: string; nom?: string; quand?: string }>();
  useOnChange(quand, () => {
    if (!retire) return;
    setUndo({
      text: `${nom} retiré`,
      undo: async () => {
        await setGoalRemoved(db, retire, false, today);
        await reload();
      },
    });
  });
  const areas = useMemo(() => (data ? goalAreas(data, today) : []), [data, today]);
  if (!data) return <Screen title="Objectifs" subtitle="Chargement…" back="/semaine" />;

  const open = picked && areas.some((a) => a.name === picked) ? picked : openingArea(areas);
  const area = areas.find((a) => a.name === open) ?? null;
  const show = (id: string) => router.push({ pathname: '/objectif', params: { id } });

  return (
    <View style={[styles.flex, { backgroundColor: c.background }]}>
      <Screen
        hero={
          <GoalsSky
            areas={areas}
            area={area}
            title={area ? goalsTitle(area, today) : NONE}
            onArea={setPicked}
            onOpen={show}
            onAdd={() => setForm({ goal: null })}
            onBack={() => (router.canGoBack() ? router.back() : router.navigate('/semaine'))}
          />
        }>
        {area ? (
          <View>
            <View style={[styles.areas, areas.length > 4 && styles.many]}>
              {areas.map((a) => {
                const on = a === area;
                return (
                  <Pressable key={a.name} onPress={() => setPicked(a.name)} accessibilityRole="button" accessibilityState={{ selected: on }} aria-selected={on} style={({ pressed }) => [styles.area, pressed && styles.pressed]}>
                    <Text style={[styles.text, styles.areaText, { color: on ? c.text : c.textSecondary, borderBottomColor: on ? c.accent : 'transparent' }]}>{a.name}</Text>
                  </Pressable>
                );
              })}
            </View>
            {area.goals.map((g) => (
              <Pressable key={g.goal.id} onPress={() => show(g.goal.id)} accessibilityRole="button" accessibilityLabel={`${g.goal.title}, ${goalValue(g)}`} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                <Text style={[styles.text, styles.name, { color: c.text }]} numberOfLines={1}>
                  {g.goal.title}
                </Text>
                <Text style={[styles.value, { color: g.done ? c.accent : g.trouble ? c.miss : c.textSecondary }]}>{goalValue(g)}</Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <View style={styles.empty}>
            <Muted>Un objectif a une ligne d’arrivée : 50 kg aux dips, un diplôme, 10 000 € de côté. Ce qui se tient chaque jour reste dans Habitudes.</Muted>
            <Pressable onPress={() => setForm({ goal: null })} accessibilityRole="button" style={({ pressed }) => [styles.start, { backgroundColor: c.accent }, pressed && styles.pressed]}>
              <Text style={[styles.startText, { color: c.onAccent }]}>Fixer un objectif</Text>
            </Pressable>
          </View>
        )}
      </Screen>
      {undo ? <UndoBar key={quand} system item={undo} onDone={() => setUndo(null)} onUndo={() => void undo.undo().then(() => setUndo(null))} /> : null}
      <GoalForm
        target={form}
        onClose={() => setForm(null)}
        onSaved={(id, name, asks) => {
          setPicked(name);
          if (asks) router.push({ pathname: '/plan-objectif', params: { id } });
          else show(id);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  flex: { flex: 1 },
  areas: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 26 },
  many: { columnGap: 14 },
  area: { minHeight: 46, justifyContent: 'center' },
  areaText: { borderBottomWidth: 2, paddingBottom: 3 },
  text: { fontSize: 16, lineHeight: 21 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44, paddingVertical: 4 },
  // Un nombre très long passe à la ligne plutôt que d'écraser un nom court.
  name: { flex: 1, minWidth: '28%' },
  value: { flexShrink: 1, textAlign: 'right', fontFamily: Display.medium, fontSize: 16, lineHeight: 21 },
  empty: { gap: 24, paddingTop: 8 },
  start: { minHeight: 54, borderRadius: Radius.big, alignItems: 'center', justifyContent: 'center' },
  startText: { fontSize: 17, fontWeight: '500' },
});
