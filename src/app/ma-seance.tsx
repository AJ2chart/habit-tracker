import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { AddSession } from '@/components/session/add-session';
import { DraftSession } from '@/components/session/draft-session';
import { PlanPage } from '@/components/session/plan-page';
import { Muted } from '@/components/ui';
import { undoOnReturn } from '@/components/undo-bar';
import { archiveProgram, saveOwnSession } from '@/db/actions';
import { loadData } from '@/db/repo';
import { readBlock, withSession } from '@/hooks/block-param';
import { useAppData } from '@/hooks/use-app-data';
import { writeBlock } from '@/hooks/use-block-editor';
import { stepOnReturn } from '@/hooks/step-on-return';
import { checkProgramDraft, ownNameTaken, ownSessions, programToDraft, type Data, type ExerciseDraft, type Program } from '@/logic';

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/mes-seances'));

/**
 * Une séance hors programme (lot 57e2) : son nom et ses exercices, sans jour ni heure. Sans `id`, on la crée. `bloc`
 * (et `slot` s'il existe déjà) : créée depuis la fiche d'un bloc, elle y est mise ; `etape` : depuis Réglages › Matin,
 * elle devient une étape de la routine.
 */
export default function MySessionScreen() {
  const { id, bloc, slot, etape } = useLocalSearchParams<{ id?: string; bloc?: string; slot?: string; etape?: string }>();
  const { data } = useAppData();
  if (!data) return <PlanPage label="Mes séances" onBack={leave} />;
  const program = id ? ownSessions(data).find((x) => x.program.id === id)?.program : undefined;
  if (id && !program)
    return (
      <PlanPage label="Mes séances" onBack={leave}>
        <Muted>Cette séance n’est plus dans ta liste.</Muted>
      </PlanPage>
    );
  return <Editor data={data} program={program} bloc={bloc} slotId={slot} step={!!etape} />;
}

function Editor({ data, program, bloc, slotId, step }: { data: Data; program?: Program; bloc?: string; slotId?: string; step: boolean }) {
  const { db, today, reload } = useAppData();
  const [initial] = useState(() => (program ? programToDraft(program).exercises : []));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (write: () => Promise<unknown>, failed: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await write();
      await reload();
      leave();
    } catch {
      setError(failed);
      setBusy(false);
    }
  };
  const save = (name: string, drafts: ExerciseDraft[]) => {
    const r = checkProgramDraft({ name, exercises: drafts });
    if (!r.ok) return setError(r.error);
    if (ownNameTaken(data, r.value.name, program?.id)) return setError(`Tu as déjà une séance « ${r.value.name} ».`);
    const slot = slotId ? Object.values(data.slots).flat().find((s) => s.id === slotId) : null;
    // Bloc supprimé entre-temps : jamais un deuxième à la place.
    if (slotId && !slot) return setError('Ce bloc n’existe plus.');
    void run(async () => {
      const id = await saveOwnSession(db, { id: program?.id, ...r.value }, today);
      const block = readBlock(bloc);
      if (block) await writeBlock(db, data, today, withSession(block, await loadData(db), id), 'one', slot ?? null);
      if (step) stepOnReturn(id);
    }, 'La séance n’a pas pu être enregistrée. Réessaie.');
  };
  if (!program)
    return (
      <AddSession
        data={data}
        today={today}
        label={bloc ? 'Séance' : step ? 'Routine du matin' : 'Mes séances'}
        day="Nouvelle séance"
        action="Créer la séance"
        others={[]}
        taken={ownSessions(data).map((x) => x.program.name)}
        hour=""
        error={error}
        busy={busy}
        onBack={leave}
        onSame={() => {}}
        onDone={(name, drafts) => save(name, drafts)}
      />
    );
  const hide = () =>
    void run(async () => {
      await archiveProgram(db, program.id);
      undoOnReturn({ text: `${program.name} n’est plus proposée`, undo: () => archiveProgram(db, program.id, false) });
    }, 'La séance n’a pas pu être retirée. Réessaie.');
  return (
    <DraftSession
      data={data}
      today={today}
      label="Mes séances"
      name={program.name}
      rename
      from={program.id}
      initial={initial}
      action="Enregistrer"
      error={error}
      busy={busy}
      onBack={leave}
      onSave={(drafts, _hour, name) => save(name, drafts)}
      onHide={hide}
    />
  );
}
