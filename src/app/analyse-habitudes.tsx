import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { UnderlineChoice } from '@/components/analysis/choice';
import { HabitTrackList } from '@/components/analysis/habit-track';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { habitTracks, habitViewFor, type HabitView } from '@/logic';

const VIEWS: [HabitView, string][] = [
  ['semaine', 'Semaine'],
  ['mois', 'Mois'],
  ['annee', 'Année'],
];

/** Suivi des habitudes (lot 49b), ouvert depuis Semaine et depuis l'Analyse (`periode` choisit la vue de départ). */
export default function AnalyseHabitudesScreen() {
  const { data, today } = useAppData();
  const { periode } = useLocalSearchParams<{ periode?: string }>();
  const [view, setView] = useState(habitViewFor(periode));
  return (
    <Screen title="Habitudes" subtitle={data ? undefined : 'Chargement…'} back="/analyse">
      {data ? (
        <View>
          <UnderlineChoice name="Vue" options={VIEWS} value={view} onChange={setView} />
          <HabitTrackList data={data} tracks={habitTracks(data, today)} view={view} today={today} />
        </View>
      ) : null}
    </Screen>
  );
}
