import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { DraftSession } from '@/components/session/draft-session';
import { PlanPage } from '@/components/session/plan-page';
import { Muted } from '@/components/ui';
import { undoOnReturn } from '@/components/undo-bar';
import { saveRoutineProgram } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useMinute } from '@/hooks/use-minute';
import { checkProgramDraft, comingLoad, draftSummary, programToDraft, routineEditTiming, ROUTINE_NAME, slotNoted, stepName, withLoad, type Data, type ExerciseDraft, type Program } from '@/logic';

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/'));

/**
 * « Modifier » une séance de la routine du matin (lot 57e1), depuis l'appui long de son étape : ses exercices, pour
 * toutes les fois suivantes, sans rien demander. `faite` : l'étape est cochée, même par son habitude.
 */
export default function RoutineSessionScreen() {
  const { seance, etape, faite } = useLocalSearchParams<{ seance?: string; etape?: string; faite?: string }>();
  const { data } = useAppData();
  const program = data?.programs.find((p) => p.id === seance);
  if (!data) return <PlanPage label={ROUTINE_NAME} onBack={leave} />;
  if (!program || !etape)
    return (
      <PlanPage label={ROUTINE_NAME} onBack={leave}>
        <Muted>Cette séance n’existe plus.</Muted>
      </PlanPage>
    );
  return <RoutineEditor data={data} program={program} step={etape} done={!!faite} />;
}

function RoutineEditor({ data, program, step, done }: { data: Data; program: Program; step: string; done: boolean }) {
  const { db, today, reload } = useAppData();
  const now = useMinute(data);
  const [initial] = useState(() => programToDraft(program).exercises);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const name = stepName(program.name);
  const slot = (data.slots[today] ?? []).find((s) => s.routineStep === step);
  const timing = routineEditTiming({ done: done || !!slot?.done, started: !!slot && slotNoted(data, slot), now });

  /** « Push ups : 5 × 12 dès ce matin » : avec la charge que la séance proposera. */
  const message = (list: ExerciseDraft[]) => {
    const only = list.length === 1 && initial.length === 1 ? list[0] : null;
    const what = only && draftSummary(withLoad(only, comingLoad(data, { id: '', date: today, programId: program.id }, only)));
    return what ? `${name}\u00a0: ${what} ${timing.from}` : `${name}\u00a0: changé ${timing.from}`;
  };
  const save = async (list: ExerciseDraft[]) => {
    const r = checkProgramDraft({ name: program.name, exercises: list });
    if (!r.ok) return setError(r.error);
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await saveRoutineProgram(db, program.id, step, today, r.value.exercises);
      undoOnReturn({ text: message(list), undo: async () => {}, plain: true });
      await reload();
      leave();
    } catch {
      setError('La séance n’a pas pu être enregistrée. Réessaie.');
      setBusy(false);
    }
  };
  return <DraftSession data={data} today={today} label={ROUTINE_NAME} name={name} sub={timing.sub} from={program.id} initial={initial} action="Enregistrer" error={error} busy={busy} onBack={leave} onSave={(list) => void save(list)} />;
}
