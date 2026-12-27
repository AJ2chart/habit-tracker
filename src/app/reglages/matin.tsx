import { useState } from 'react';

import { MorningCard } from '@/components/settings/morning-card';
import { DuplicatesCard, RoutineCard } from '@/components/settings/routine-card';
import { Screen } from '@/components/ui';
import { addHabit, replaceHabit, stopRule } from '@/db/actions';
import { saveSettings } from '@/db/settings';
import { useAppData } from '@/hooks/use-app-data';
import { useSettingsScreen } from '@/hooks/use-settings-screen';
import { morningChecklist, parseKeptRules, parseTiles, ROUTINE_KEPT_KEY, routineDuplicates } from '@/logic';

/** Réglages › Matin : étapes de la routine, blocs en double (lot 44a), rappel. */
export default function MorningScreen() {
  const { db, data, today, reload } = useAppData();
  const s = useSettingsScreen();
  const [dragging, setDragging] = useState(false);
  if (!data || !s.loaded) return <Screen title="Matin" back="/reglages" />;

  const items = morningChecklist(data, today, s.morning);
  const kept = parseKeptRules(s.raw);
  return (
    <Screen title="Matin" back="/reglages" scrollEnabled={!dragging}>
      <RoutineCard data={data} today={today} tiles={parseTiles(s.raw)} steps={s.morning.routine} onNewHabit={(name, stopId) => (stopId ? replaceHabit(db, stopId, name, 7) : addHabit(db, name, 7))} onChange={(routine) => void s.changeMorning({ ...s.morning, routine })} onDragChange={setDragging} />
      <DuplicatesCard
        list={routineDuplicates(data, today, items, kept)}
        onStop={(r) => void stopRule(db, r.id, today).then(reload)}
        onKeep={(r) => void saveSettings(db, { [ROUTINE_KEPT_KEY]: JSON.stringify([...kept, r.id]) }).then(reload)}
      />
      <MorningCard settings={s.morning} hasSteps={items.length > 0} onChange={(m) => void s.changeMorning(m)} />
    </Screen>
  );
}
