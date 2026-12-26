import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { HabitCausesSection, HabitHeld, HabitMoodSection, HabitWeeksSection, RoutineNightSection, RoutineSkippedSection } from '@/components/analysis/habit-cards';
import { HabitCalendar } from '@/components/analysis/habit-track';
import { BackButton, Muted, Screen } from '@/components/ui';
import { settleCause } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { habitCauses, habitTracks, ROUTINE_ID, routineStats, trackStats } from '@/logic';

/** Une habitude, ou la routine du matin (lots 34 et 49b) : 30 jours, calendrier, 12 semaines, causes des échecs, humeur du soir. */
export default function AnalyseHabitudeScreen() {
  const c = useTheme();
  const { db, data, today } = useAppData();
  const { habitude } = useLocalSearchParams<{ habitude?: string }>();
  const track = data ? habitTracks(data, today).find((t) => t.habit.id === habitude) : undefined;
  /** Lot 44a : la routine du matin, avec deux parties de plus et sans causes. */
  const routine = data && habitude === ROUTINE_ID ? routineStats(data, '30', today) : null;
  const stats = data && track ? trackStats(data, track, '30', today) : null;
  return (
    <Screen
      header={
        <View style={styles.header}>
          <BackButton fallback="/analyse-habitudes" />
          <Text style={[styles.name, { color: c.text }]} numberOfLines={3} accessibilityRole="header">
            {track?.habit.name ?? (data ? 'Habitude' : 'Chargement…')}
          </Text>
        </View>
      }>
      {data && track && stats ? (
        <>
          <HabitHeld stats={stats} />
          <HabitCalendar track={track} today={today} />
          <HabitWeeksSection stats={trackStats(data, track, '90', today)} />
          {routine ? null : <HabitCausesSection causes={habitCauses(data, track.habit, '30', today)} onSettle={(id) => void settleCause(db, id, today)} />}
          <HabitMoodSection stats={stats} />
          {routine ? (
            <>
              <RoutineSkippedSection routine={routine} />
              <RoutineNightSection routine={routine} />
            </>
          ) : null}
        </>
      ) : data ? (
        <Muted>Cette habitude n’est plus suivie.</Muted>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 8 },
  name: { flex: 1, minWidth: 0, fontSize: 18, lineHeight: 24, fontWeight: '500' },
});
