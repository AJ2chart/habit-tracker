import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { GoalCurve } from '@/components/goals/goal-curve';
import { GoalForm, Input, type GoalTarget } from '@/components/goals/goal-form';
import { HabitLine } from '@/components/goals/goal-habit-line';
import { GoalSky } from '@/components/goals/goal-sky';
import { LineIcon } from '@/components/line-icon';
import { Muted, Screen } from '@/components/ui';
import { UndoBar, type Undo } from '@/components/undo-bar';
import { Display, Radius } from '@/constants/theme';
import { addGoalAmount, addGoalStep, deleteGoalParts, setGoalRemoved, setGoalStepDone } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { GOAL_TITLE_MAX, goalAmount, goalAreas, goalDue, goalFacts, goalHabitLine, goalHeading, goalLate, goalMeasureLabel, goalThisMonth, isBest, isBooks, isReading, needsPlan, nextSessionFor, parseGoalAmount } from '@/logic';

/** Page d'un objectif (lot 62a) : ses étapes à cocher, ou sa courbe, ce qu'il faut et ce qui est fait (lot 62d1) ; un chiffre se note à la main s'il ne vient pas des séances. */
export default function GoalScreen() {
  const c = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { db, data, today, reload } = useAppData();
  const [form, setForm] = useState<GoalTarget | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [undo, setUndo] = useState<Undo | null>(null);
  const area = useMemo(() => (data ? goalAreas(data, today) : []).find((a) => a.goals.some((g) => g.goal.id === id)), [data, today, id]);
  const v = area?.goals.find((g) => g.goal.id === id);
  if (!data) return <Screen title="Objectif" subtitle="Chargement…" back="/objectifs" />;
  if (!area || !v)
    return (
      <Screen title="Objectif" back="/objectifs">
        <Muted>Cet objectif n’existe plus.</Muted>
      </Screen>
    );

  const { goal } = v;
  const write = async (job: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await job();
      await reload();
    } catch {
      setError('Pas enregistré. Réessaie.');
    }
    setBusy(false);
  };
  const addStep = () => {
    const title = text.replace(/\s+/g, ' ').trim();
    if (title)
      void write(async () => {
        await addGoalStep(db, goal.id, title);
        setText('');
      });
  };
  const amount = parseGoalAmount(text);
  const addAmount = () => {
    if (amount == null) return setError('Écris un nombre, par exemple 200.');
    if (reading && amount <= 0) return setError('Écris le chiffre du jour, pas ce que tu as gagné ou perdu.');
    Keyboard.dismiss();
    void write(async () => {
      const part = await addGoalAmount(db, goal.id, today, amount);
      setText('');
      setUndo({
        text: `Noté : ${goalAmount(amount, goal.unit)}`,
        undo: async () => {
          await deleteGoalParts(db, [part]);
          await reload();
        },
      });
    });
  };
  const fact = (label: string, value: string, bad = false) =>
    value ? (
      <View key={label} style={styles.fact}>
        <Text style={[styles.text, styles.label, { color: c.textSecondary }]}>{label}</Text>
        <Text style={[styles.text, styles.value, { color: bad ? c.miss : c.text }]}>{value}</Text>
      </View>
    ) : null;
  const steps = v.kind === 'etapes';
  const reading = isReading(goal);
  const best = isBest(goal) || reading;
  const month = goalThisMonth(v);
  const late = goalLate(v);
  const habit = goalHabitLine(data, goal, today);
  // Atteint : le vrai chiffre reste dit, il peut avoir dépassé l'objectif.
  const sub = `${goalMeasureLabel(v)}${v.done && !steps && !reading ? `\u00a0: ${goalAmount(v.current, goal.unit)}` : ''}`;

  return (
    <View style={[styles.flex, { backgroundColor: c.background }]}>
      <Screen hero={<GoalSky goals={area.goals} id={goal.id} name={goal.title} sub={sub} title={goalHeading(v)} note={goalDue(v)} bad={v.trouble === 'date'} onEdit={() => setForm({ goal })} onBack={() => (router.canGoBack() ? router.back() : router.navigate('/objectifs'))} />}>
        {steps ? (
          <View>
            {goal.steps.map((s) => (
              <Pressable key={s.id} onPress={() => void write(() => setGoalStepDone(db, s.id, s.doneOn ? null : today))} accessibilityRole="checkbox" accessibilityState={{ checked: !!s.doneOn }} aria-checked={!!s.doneOn} accessibilityLabel={s.title} style={({ pressed }) => [styles.step, pressed && styles.pressed]}>
                <View style={[styles.round, s.doneOn ? { backgroundColor: c.accent, borderColor: c.accent } : { borderColor: c.textSecondary }]}>{s.doneOn ? <LineIcon name="coche" size={16} color={c.onAccent} /> : null}</View>
                <Text style={[styles.text, styles.flex, { color: s.doneOn ? c.textSecondary : c.text }]}>{s.title}</Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <GoalCurve data={data} view={v} today={today} />
        )}
        <View>
          {month ? (
            <View style={styles.month}>
              <View style={styles.monthRow}>
                <Text style={[styles.text, styles.label, { color: c.textSecondary }]}>Ce mois-ci</Text>
                <Text style={[styles.text, styles.value, { color: c.text }]}>
                  <Text style={styles.now}>{month.now}</Text>
                  {` sur ${month.need}`}
                </Text>
              </View>
              <View style={[styles.bar, styles.track, { backgroundColor: c.backgroundSelected }]}>
                <View style={[styles.bar, { width: `${month.share * 100}%`, backgroundColor: c.text }]} />
              </View>
              {late ? <Text style={[styles.late, { color: c.textSecondary }]}>{late}</Text> : null}
            </View>
          ) : null}
          {goalFacts(v, today).map((f) => fact(f.label, f.value, f.bad))}
          {fact('Prochaine séance', nextSessionFor(data, goal, today))}
          {habit ? <HabitLine line={habit} onPress={() => router.push({ pathname: '/analyse-habitude', params: { habitude: habit.habit.id } })} /> : null}
          {needsPlan(data, v, today) ? (
            <Pressable onPress={() => router.push({ pathname: '/plan-objectif', params: { id: goal.id } })} accessibilityRole="button" style={({ pressed }) => [styles.fact, pressed && styles.pressed]}>
              <Text style={[styles.text, { color: c.text }]}>Faire mon plan</Text>
              <LineIcon name="droite" size={20} color={c.textSecondary} />
            </Pressable>
          ) : null}
        </View>
        {v.kind === 'seances' ? <Muted>Mesuré par tes séances. Rien à noter.</Muted> : null}
        {v.kind === 'seances' ? null : (
          <View style={styles.add}>
            <View style={styles.flex}>
              <Input
                label={steps ? 'Ajouter une étape' : reading ? `Où tu en es${goal.unit ? `, en ${goal.unit}` : ''}` : best ? `Ton résultat${goal.unit ? `, en ${goal.unit}` : ''}` : isBooks(goal) ? 'Livres finis en plus' : `Ajouter${goal.unit ? `, en ${goal.unit}` : ''}`}
                value={text}
                onChangeText={(t) => {
                  setText(t);
                  setError('');
                }}
                maxLength={steps ? GOAL_TITLE_MAX : 12}
                keyboardType={steps ? 'default' : 'decimal-pad'}
                // Étapes : le clavier reste ouvert, pour en écrire plusieurs à la suite.
                submitBehavior={steps ? 'submit' : 'blurAndSubmit'}
                onSubmitEditing={steps ? addStep : addAmount}
              />
            </View>
            {steps ? (
              <Pressable onPress={addStep} accessibilityRole="button" accessibilityLabel="Ajouter l’étape" style={({ pressed }) => [styles.plus, pressed && styles.pressed]}>
                <LineIcon name="plus" size={24} color={c.text} />
              </Pressable>
            ) : (
              <Pressable onPress={addAmount} disabled={!text.trim() || busy} accessibilityRole="button" accessibilityState={{ disabled: !text.trim() }} style={({ pressed }) => [styles.go, { backgroundColor: text.trim() ? c.accent : c.backgroundSelected }, pressed && styles.pressed]}>
                <Text style={[styles.goText, { color: text.trim() ? c.onAccent : c.textSecondary }]}>{best ? 'Noter' : 'Ajouter'}</Text>
              </Pressable>
            )}
          </View>
        )}
        {error ? <Text style={[styles.error, { color: c.miss }]}>{error}</Text> : null}
      </Screen>
      {undo ? <UndoBar system item={undo} onDone={() => setUndo(null)} onUndo={() => void undo.undo().then(() => setUndo(null))} /> : null}
      <GoalForm
        target={form}
        onClose={() => setForm(null)}
        onRemove={(g) => {
          setForm(null);
          router.dismissTo({ pathname: '/objectifs', params: { retire: g.id, nom: g.title, quand: String(Date.now()) } });
          void setGoalRemoved(db, g.id, true, today).then(reload);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  flex: { flex: 1, minWidth: 0 },
  text: { fontSize: 16, lineHeight: 21 },
  label: { flexShrink: 0 },
  value: { flexShrink: 1, textAlign: 'right' },
  fact: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, minHeight: 48 },
  month: { paddingTop: 6, paddingBottom: 8 },
  monthRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 16 },
  now: { fontFamily: Display.medium, fontSize: 24, lineHeight: 30 },
  bar: { height: 4, borderRadius: 2 },
  track: { marginTop: 8 },
  late: { fontSize: 15, lineHeight: 20, marginTop: 8 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 56 },
  round: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  add: { flexDirection: 'row', alignItems: 'flex-end', gap: 14, paddingTop: 8 },
  plus: { width: 48, height: 48, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  go: { minWidth: 112, height: 48, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  goText: { fontSize: 16, fontWeight: '500' },
  error: { fontSize: 15, lineHeight: 20 },
});
