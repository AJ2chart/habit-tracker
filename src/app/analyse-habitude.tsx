import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { GoalLeadLine } from '@/components/goals/goal-habit-line';
import { DayEditor, FillHint, MonthGrid, SkippedSection, WhySection } from '@/components/habits/habit-month';
import { HabitSheet, type HabitTarget } from '@/components/habits/habit-sheet';
import { HabitPathSky } from '@/components/habits/habit-sky';
import { Muted, Screen } from '@/components/ui';
import { addFailCause, archiveHabit, setFailCause, setHabitState, settleCause } from '@/db/actions';
import { weekSlot } from '@/db/week';
import { useAppData } from '@/hooks/use-app-data';
import { useBlockEditor } from '@/hooks/use-block-editor';
import { useTheme } from '@/hooks/use-theme';
import { addDays, ANCHOR_DAYS, canFill, countDays, doneDays, eveningCauses, failReasons, fromKey, goalView, habitRules, habitTracks, heldLately, isApart, lighterStart, markOf, monthCalendar, monthEnd, monthStart, nextOccurrence, notYet, ROUTINE_ID, routineSkips } from '@/logic';

/** Une habitude, ou la routine du matin (lot 56a) : son chemin de 66 jours, son mois à compléter, et ce qui la fait rater ; « ··· » la gère (lot 56b). */
export default function AnalyseHabitudeScreen() {
  const c = useTheme();
  const { db, data, today, reload } = useAppData();
  const params = useLocalSearchParams<{ habitude?: string; mois?: string }>();
  const [id, setId] = useState(params.habitude);
  const [chosenMonth, setMonth] = useState(params.mois ?? monthStart(today));
  const [day, setDay] = useState<string | null>(null);
  const [form, setForm] = useState<HabitTarget | null>(null);
  const [menu, setMenu] = useState<Panel | null>(null);
  const { setEditor, sheet: blockSheet } = useBlockEditor({ tabs: false });
  const all = data ? habitTracks(data, today) : [];
  const shown = all.find((t) => t.habit.id === id);
  // Les ancrées ne sont plus dans le ciel de la semaine : on passe de l'une à l'autre entre elles.
  const tracks = shown ? all.filter((t) => isApart(t) === isApart(shown)) : [];
  const index = tracks.findIndex((t) => t.habit.id === id);
  if (!data || index < 0)
    return (
      <Screen title="Habitude" subtitle={data ? undefined : 'Chargement…'} back="/analyse-habitudes">
        {data ? <Muted>Cette habitude n’est plus suivie.</Muted> : null}
      </Screen>
    );

  const track = tracks[index];
  const { habit } = track;
  // Une habitude plus récente que le mois affiché s'ouvre sur son premier mois.
  const month = chosenMonth < monthStart(track.start) ? monthStart(track.start) : chosenMonth;
  const { blanks, days, previous, next } = monthCalendar(track, month, today);
  const thisMonth = month === monthStart(today);
  const name = fromKey(month).toLocaleDateString('fr-FR', month.slice(0, 4) === today.slice(0, 4) ? { month: 'long' } : { month: 'long', year: 'numeric' });
  const title = name.charAt(0).toUpperCase() + name.slice(1);
  // Une autre année : mois abrégé, sinon la barre déborde sur un petit écran.
  const period = month.slice(0, 4) === today.slice(0, 4) ? title : fromKey(month).toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' });
  const monthText = thisMonth ? 'ce mois-ci' : `en ${name}`;
  const done = doneDays(track, today);
  const lately = done >= ANCHOR_DAYS && !track.anchored ? heldLately(track, today) : null;
  const lighter = habit.id === ROUTINE_ID || track.anchored ? null : lighterStart(habit);
  const stop = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/analyse-habitudes');
    void archiveHabit(db, habit.id, today);
  };
  /** Déjà dans le planning : son heure se change, « Planifier » en ajouterait une deuxième. */
  const planned = habitRules(data, habit.id, today).flatMap((r) => nextOccurrence(data, r, today) ?? []);
  const openMenu = () =>
    setMenu({
      title: habit.name,
      actions:
        habit.id === ROUTINE_ID
          ? [{ icon: 'crayon', label: 'Modifier les étapes', opens: true, onPress: () => router.push('/reglages/matin') }]
          : [
              { icon: 'crayon', label: 'Modifier', opens: true, onPress: () => setForm({ mode: 'edit', habit }) },
              ...planned.map((s) => ({
                icon: 'chrono' as const,
                label: planned.length > 1 && !s.untimed ? `Changer ${s.start}` : 'Changer l’heure',
                opens: true,
                onPress: () => 
                  void weekSlot(db, data, s).then(async (slot) => {
                    await reload();
                    setEditor({ mode: 'edit', slot, timed: true, when: true });
                  }),
              })),
              ...(planned.length ? [] : [{ icon: 'calendrier' as const, label: 'Planifier', opens: true, onPress: () => setEditor({ mode: 'new', day: today, prefill: { title: habit.name, habitId: habit.id, repeat: 'daily' } }) }]),
              {
                icon: 'arret',
                label: 'Arrêter',
                danger: true,
                ask: {
                  title: `Arrêter ${habit.name}\u00a0?`,
                  note: 'Elle quitte tes habitudes. Son historique reste.',
                  actions: [
                    { label: 'Garder' },
                    { label: 'Arrêter', spoken: `Oui, arrêter ${habit.name}`, danger: true, onPress: stop },
                  ],
                },
              },
            ],
    });
  const show = (m: string) => {
    setMonth(m);
    setDay(null);
  };
  const fillable = (k: string) => canFill(track, k, today);
  return (
    <Screen
      hero={
        <HabitPathSky
          tracks={tracks}
          index={index}
          done={done}
          menu={{ label: `Gérer ${habit.name}`, onPress: openMenu }}
          count={countDays(days, habit.perWeek)}
          month={title}
          period={period}
          onPick={(i) => {
            setId(tracks[i].habit.id);
            setDay(null);
          }}
          before={{ label: 'Mois précédent', onPress: previous ? () => show(monthStart(addDays(month, -1))) : undefined }}
          after={{ label: 'Mois suivant', onPress: next ? () => show(addDays(monthEnd(month), 1)) : undefined }}
        />
      }>
      <View>
        {lately ? <Text style={[styles.lately, { color: c.text }]}>{notYet(lately)}</Text> : null}
        {data.goals
          .filter((g) => g.habitId === habit.id)
          .map((g) => (
            <GoalLeadLine key={g.id} view={goalView(data, g, today)} onPress={() => router.push({ pathname: '/objectif', params: { id: g.id } })} />
          ))}
        <MonthGrid blanks={blanks} days={days} canFill={fillable} chosen={day} onChoose={setDay} />
        {day ? (
          <DayEditor
            key={`${habit.id} ${day}`}
            day={day}
            mark={markOf(track, day, today)}
            name={habit.name}
            causes={eveningCauses(data, day)}
            picked={data.failCauses[day]?.[habit.id] ?? []}
            onState={(s) => void setHabitState(db, day, habit.id, s)}
            onPick={(cause, on) => void setFailCause(db, day, habit.id, cause, on)}
            onAdd={(text) => void addFailCause(db, day, habit.id, text)}
            onSettle={(cause) => void settleCause(db, cause, today)}
          />
        ) : (
          <FillHint days={days.filter((d) => d.mark === 'vide' && fillable(d.day)).length} />
        )}
        {habit.id === ROUTINE_ID ? (
          <SkippedSection skips={routineSkips(data, month, monthEnd(month), today)} monthText={monthText} />
        ) : (
          <WhySection reasons={failReasons(data, habit.id, month, monthEnd(month), today, thisMonth)} monthText={monthText} onSettle={(cause) => void settleCause(db, cause, today)} />
        )}
        {lighter ? (
          <Pressable onPress={() => setForm({ mode: 'edit', habit, lighter: true })} accessibilityRole="button" style={({ pressed }) => [styles.lighter, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.lighterText, { color: c.textSecondary }]}>{`Trop haut\u00a0? Repartir à ${lighter}`}</Text>
          </Pressable>
        ) : null}
      </View>
      <ActionPanel panel={menu} onClose={() => setMenu(null)} />
      <HabitSheet target={form} onClose={() => setForm(null)} />
      {blockSheet}
    </Screen>
  );
}

const styles = StyleSheet.create({
  lately: { fontSize: 15, lineHeight: 21, marginBottom: 22 },
  lighter: { minHeight: 48, marginTop: 14, justifyContent: 'center', alignSelf: 'flex-start' },
  lighterText: { fontSize: 16, lineHeight: 22 },
});
