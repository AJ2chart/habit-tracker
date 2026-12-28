import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { HabitSheet, type HabitTarget } from '@/components/habits/habit-sheet';
import { HabitsWeekSky } from '@/components/habits/habit-sky';
import { WeekGrid } from '@/components/habits/week-grid';
import { LineIcon } from '@/components/line-icon';
import { Screen } from '@/components/ui';
import { Display } from '@/constants/theme';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { addDays, countDays, doneDays, HABIT_MAX, habitTracks, heldLately, heldLevel, isApart, labelAt, leastDone, longestGap, mondayOf, monthStart, ROUTINE_ID, weekMarks, weekRange, type HabitTrack } from '@/logic';

/**
 * Habitudes, la semaine (lot 56a) : un soleil et une ligne par habitude, puis les ancrées et « Nouvelle habitude »
 * (lot 56b). Ouvert depuis Semaine et depuis l'Analyse.
 */
export default function AnalyseHabitudesScreen() {
  const c = useTheme();
  const { data, today } = useAppData();
  const [form, setForm] = useState<HabitTarget | null>(null);
  /** Un jour de la semaine affichée ; null : la semaine en cours */
  const [week, setWeek] = useState<string | null>(null);
  if (!data) return <Screen title="Habitudes" subtitle="Chargement…" back="/analyse" />;

  const monday = mondayOf(week ?? today);
  const all = habitTracks(data, today);
  const tracks = all.filter((t) => !isApart(t));
  const anchored = all.filter(isApart);
  const weeks = tracks.map((t) => weekMarks(t, monday, today));
  const counts = tracks.map((t, i) => countDays(weeks[i], t.habit.perWeek));
  const dense = tracks.filter((t) => t.habit.id !== ROUTINE_ID).length >= HABIT_MAX;
  const first = all.map((t) => t.start).sort()[0] ?? today;
  const last = addDays(monday, 6) < today ? addDays(monday, 6) : today;
  const open = (t: HabitTrack) => router.push({ pathname: '/analyse-habitude', params: { habitude: t.habit.id, mois: monthStart(last) } });
  // « 2 jours sans » se dit aujourd'hui : pas en regardant une semaine passée.
  const gap = monday === mondayOf(today) ? longestGap(tracks, today) : { index: -1, days: 0 };
  return (
    <Screen
      hero={
        <HabitsWeekSky
          tracks={tracks}
          counts={counts}
          levels={counts.map(heldLevel)}
          labels={tracks.map((t) => labelAt(t.habit, doneDays(t, today)))}
          low={gap.days ? gap.index : leastDone(counts)}
          gap={gap.days}
          anchored={anchored.length > 0}
          dense={dense}
          onOpen={open}
          period={weekRange(monday)}
          before={{ label: 'Semaine précédente', onPress: monday > first ? () => setWeek(addDays(monday, -7)) : undefined }}
          after={{ label: 'Semaine suivante', onPress: monday < mondayOf(today) ? () => setWeek(addDays(monday, 7)) : undefined }}
        />
      }>
      <View>
        {tracks.length ? <WeekGrid tracks={tracks} weeks={weeks} counts={counts} today={today} dense={dense} onOpen={open} /> : null}
        {anchored.length ? <Text style={[styles.section, { color: c.textSecondary }]}>Ancrées</Text> : null}
        {anchored.map((t) => {
          const n = countDays(weekMarks(t, monday, today), t.habit.perWeek);
          const { held, need } = heldLately(t, today);
          const count = `${n.held} sur ${n.goal}`;
          return (
            <Pressable key={t.habit.id} onPress={() => open(t)} accessibilityRole="button" accessibilityLabel={`${t.habit.name}, ancrée : ${count}${held < need ? ', elle retombe' : ''}. Voir l’habitude`} style={({ pressed }) => [styles.line, pressed && styles.pressed]}>
              <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
                {t.habit.name}
              </Text>
              <LineIcon name="droite" size={14} color={c.text} />
              {n.total ? <Text style={[styles.count, { color: held < need ? c.miss : c.textSecondary }]}>{count}</Text> : null}
            </Pressable>
          );
        })}
        <Pressable onPress={() => setForm({ mode: 'new' })} accessibilityRole="button" accessibilityLabel="Nouvelle habitude" style={({ pressed }) => [styles.line, styles.add, pressed && styles.pressed]}>
          <LineIcon name="plus" size={20} color={c.textSecondary} />
          <Text style={[styles.addText, { color: c.textSecondary }]}>Nouvelle habitude</Text>
        </Pressable>
      </View>
      <HabitSheet target={form} onClose={() => setForm(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  section: { fontSize: 15, lineHeight: 21, marginTop: 14 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  name: { flexShrink: 1, minWidth: 0, fontSize: 15, lineHeight: 21 },
  count: { marginLeft: 'auto', fontFamily: Display.medium, fontSize: 15, lineHeight: 21 },
  add: { gap: 12, minHeight: 48, marginTop: 10 },
  addText: { fontSize: 15, lineHeight: 21 },
});
