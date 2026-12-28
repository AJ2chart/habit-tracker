import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AddSession } from '@/components/session/add-session';
import { CatchUpSheet } from '@/components/session/catch-up-sheet';
import { PlanPage } from '@/components/session/plan-page';
import { Muted } from '@/components/ui';
import { addNewPlanSession, savePlanSession } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { catchUp } from '@/hooks/use-block-editor';
import { checkProgramDraft, longDay, missedTwin, newTimes, planChoices, planNames, usualHour, weekday, weekdayLabel, type PlanChoice, type Slot } from '@/logic';
import { requestReminderPermission } from '@/notifications/reminders';

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/seances'));

/** « + » sur un jour vide d'un programme lancé (lot 57c) : une séance de plus, ce jour-là seulement. */
export default function AddToPlanScreen() {
  const { plan: planId, jour: date = '' } = useLocalSearchParams<{ plan?: string; jour?: string }>();
  const { db, data, today, reload } = useAppData();
  /** La même séance vient d'être ratée (lot 48d) : la rattraper, ou en ajouter une */
  const [ask, setAsk] = useState<{ choice: PlanChoice; missed: Slot } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const plan = data?.imports.find((p) => p.id === planId && !p.removed);
  if (!data) return <PlanPage label="Programme" onBack={leave} />;
  if (!plan || !/^\d{4}-\d\d-\d\d$/.test(date) || date < today)
    return (
      <PlanPage label="Programme" onBack={leave}>
        <Muted>{plan ? 'Ce jour est passé.' : 'Ce programme n’existe plus.'}</Muted>
      </PlanPage>
    );

  const choices = planChoices(data, plan);
  const run = async (timed: boolean, write: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (timed) await requestReminderPermission();
      await write();
      await reload();
      leave();
    } catch {
      setError('La séance n’a pas pu être ajoutée. Réessaie.');
      setBusy(false);
    }
  };
  const same = ({ model, ...time }: PlanChoice) => void run(!time.untimed, () => savePlanSession(db, plan.id, today, { date, ...time, model }));

  return (
    <View style={styles.flex}>
      <AddSession
        data={data}
        today={today}
        label="Programme"
        day={weekdayLabel((weekday(date) + 6) % 7)}
        when={longDay(date)}
        others={choices.map((x) => x.model.name)}
        taken={planNames(data, plan)}
        hour={usualHour(data, plan)}
        error={error}
        busy={busy}
        onBack={leave}
        onSame={(name) => {
          const choice = choices.find((x) => x.model.name === name)!;
          const missed = missedTwin(data, { date, programId: choice.model.id, title: name }, today);
          if (missed) setAsk({ choice, missed });
          else same(choice);
        }}
        onDone={(name, drafts, hour) => {
          const r = checkProgramDraft({ name, exercises: drafts });
          if (!r.ok) return setError(r.error);
          void run(!!hour, () => addNewPlanSession(db, plan.id, today, { date, ...newTimes(hour), name, exercises: r.value.exercises }));
        }}
      />
      {ask ? (
        <CatchUpSheet
          missed={ask.missed}
          today={today}
          onClose={() => setAsk(null)}
          onYes={() => {
            const { choice, missed } = ask;
            setAsk(null);
            void run(!choice.untimed, () => catchUp(db, data, missed, { date, start: choice.start, end: choice.end, untimed: choice.untimed, programId: choice.model.id }));
          }}
          onNo={() => {
            setAsk(null);
            same(ask.choice);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
