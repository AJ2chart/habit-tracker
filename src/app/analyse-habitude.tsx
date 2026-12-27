import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { DayEditor, FillHint, MonthGrid, SkippedSection, WhySection } from '@/components/habits/habit-month';
import { HabitPathSky } from '@/components/habits/habit-sky';
import { Muted, Screen } from '@/components/ui';
import { addFailCause, setFailCause, setHabitState, settleCause } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { addDays, canFill, countDays, doneDays, eveningCauses, failReasons, fromKey, habitTracks, markOf, monthCalendar, monthEnd, monthStart, ROUTINE_ID, routineSkips } from '@/logic';

/** Une habitude, ou la routine du matin (lot 56a) : son chemin de 66 jours, son mois à compléter, et ce qui la fait rater. */
export default function AnalyseHabitudeScreen() {
  const { db, data, today } = useAppData();
  const params = useLocalSearchParams<{ habitude?: string; mois?: string }>();
  const [id, setId] = useState(params.habitude);
  const [chosenMonth, setMonth] = useState(params.mois ?? monthStart(today));
  const [day, setDay] = useState<string | null>(null);
  const tracks = data ? habitTracks(data, today) : [];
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
  const monthText = thisMonth ? 'ce mois-ci' : `en ${name}`;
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
          done={doneDays(track, today)}
          count={countDays(days, habit.perWeek)}
          month={title}
          period={title}
          onPick={(i) => {
            setId(tracks[i].habit.id);
            setDay(null);
          }}
          before={{ label: 'Mois précédent', onPress: previous ? () => show(monthStart(addDays(month, -1))) : undefined }}
          after={{ label: 'Mois suivant', onPress: next ? () => show(addDays(monthEnd(month), 1)) : undefined }}
        />
      }>
      <View>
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
      </View>
    </Screen>
  );
}
