import { router } from 'expo-router';
import { useState } from 'react';

import { HabitsWeekSky } from '@/components/habits/habit-sky';
import { WeekGrid } from '@/components/habits/week-grid';
import { Muted, Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { addDays, countDays, HABIT_MAX, habitTracks, heldLevel, leastDone, mondayOf, monthStart, ROUTINE_ID, weekMarks, weekRange, type HabitTrack } from '@/logic';

/** Habitudes, la semaine (lot 56a) : un soleil et une ligne par habitude. Ouvert depuis Semaine et depuis l'Analyse. */
export default function AnalyseHabitudesScreen() {
  const { data, today } = useAppData();
  /** Un jour de la semaine affichée ; null : la semaine en cours */
  const [week, setWeek] = useState<string | null>(null);
  if (!data) return <Screen title="Habitudes" subtitle="Chargement…" back="/analyse" />;

  const monday = mondayOf(week ?? today);
  const tracks = habitTracks(data, today);
  const weeks = tracks.map((t) => weekMarks(t, monday, today));
  const counts = tracks.map((t, i) => countDays(weeks[i], t.habit.perWeek));
  const dense = tracks.filter((t) => t.habit.id !== ROUTINE_ID).length >= HABIT_MAX;
  const first = tracks.map((t) => t.start).sort()[0] ?? today;
  const last = addDays(monday, 6) < today ? addDays(monday, 6) : today;
  const open = (t: HabitTrack) => router.push({ pathname: '/analyse-habitude', params: { habitude: t.habit.id, mois: monthStart(last) } });
  return (
    <Screen
      hero={
        <HabitsWeekSky
          tracks={tracks}
          counts={counts}
          levels={counts.map(heldLevel)}
          low={leastDone(counts)}
          dense={dense}
          onOpen={open}
          period={weekRange(monday)}
          before={{ label: 'Semaine précédente', onPress: monday > first ? () => setWeek(addDays(monday, -7)) : undefined }}
          after={{ label: 'Semaine suivante', onPress: monday < mondayOf(today) ? () => setWeek(addDays(monday, 7)) : undefined }}
        />
      }>
      {tracks.length ? <WeekGrid tracks={tracks} weeks={weeks} counts={counts} today={today} dense={dense} onOpen={open} /> : <Muted>Ajoute-en une avec le « + » du journal du soir.</Muted>}
    </Screen>
  );
}
