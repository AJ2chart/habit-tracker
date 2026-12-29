import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Keyboard, StyleSheet, Text } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { catchUpPanel } from '@/components/session/catch-up-panel';
import { abandonPanel } from '@/components/session/draft-session';
import type { BlockDraft } from '@/components/today/block-sheet';
import { Button, Muted, Screen } from '@/components/ui';
import { createFreeSession } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { catchUp, writeBlock } from '@/hooks/use-block-editor';
import { useExerciseComposer } from '@/hooks/use-exercise-composer';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { checkProgramDraft, draftChanged, FREE_SESSION, missedTwin, plural, programToDraft, sessionHistory, sessionProgram, type DayKey, type ExerciseDraft, type Slot } from '@/logic';

/** Bloc préparé dans la fiche d'une Séance (jour, heure, rappel…), passé en paramètre ; null s'il est illisible ou absent. */
function readBlock(raw: string | undefined): BlockDraft | null {
  try {
    const b = raw ? (JSON.parse(raw) as BlockDraft) : null;
    return b && typeof b.date === 'string' ? b : null;
  } catch {
    return null;
  }
}

/** Séance libre lancée depuis l'onglet Séances : un bloc d'aujourd'hui, sans heure. */
const todayBlock = (date: DayKey, categoryId: string | null, title: string): BlockDraft => ({
  title,
  date,
  untimed: true,
  start: '',
  end: '',
  repeat: 'once',
  days: [],
  note: '',
  categoryId,
  reminderMin: null,
  kind: 'seance',
  work: false,
  measureIds: [],
  habitId: null,
  programId: null,
  practice: null,
});

/**
 * Séance libre (lot P3b) : composée avec les tuiles, sans modèle, puis « Commencer · N exercices » (ou
 * « Enregistrer · N exercices » pour un autre jour). Rien n'est écrit avant ce bouton : quitter l'écran ne laisse
 * aucun bloc vide. Ouverte depuis l'onglet Séances, ou depuis la fiche d'une Séance (`bloc`, et `slot` s'il existe déjà).
 * `refaire` (lot 48b) : la séance faite dont elle reprend les exercices et le titre.
 */
export default function FreeSessionScreen() {
  const { bloc, slot: slotId, refaire } = useLocalSearchParams<{ bloc?: string; slot?: string; refaire?: string }>();
  const { db, data, today, reload } = useAppData();
  const c = useTheme();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** La même séance vient d'être ratée (lot 48d), ou des exercices choisis vont être perdus */
  const [panel, setPanel] = useState<Panel | null>(null);
  const composer = useExerciseComposer(data, error, setError);

  const redo = data && refaire ? sessionHistory(data).find((s) => s.id === refaire) : undefined;
  /** Exercices de départ : les quitter tels quels ne demande rien */
  const [start, setStart] = useState<ExerciseDraft[]>([]);
  useOnChange(redo?.id, () => {
    const program = data && redo ? sessionProgram(data, redo) : undefined;
    if (!program) return;
    const list = programToDraft(program).exercises;
    setStart(list);
    composer.load(list);
  });

  // Flèche et retour d'Android : la même chose, avec la question si des exercices ont été choisis (lot 65b2).
  const back = () => {
    const leave = () => (router.canGoBack() ? router.back() : router.navigate('/seances'));
    if (!draftChanged(start, composer.exercises)) return leave();
    Keyboard.dismiss();
    setPanel(abandonPanel('Abandonner cette séance\u00a0?', 'Les exercices choisis ne seront pas gardés.', leave));
  };
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  });

  const block = readBlock(bloc);
  const now = !block || block.date === today;
  const n = composer.exercises.length;

  /** `answer` : réponse à « Tu la rattrapes ? » ; absente, la question est posée s'il y a lieu. */
  const save = async (answer?: { missed: Slot | null }) => {
    if (!data || busy) return;
    const r = checkProgramDraft({ name: FREE_SESSION, exercises: composer.exercises });
    if (!r.ok) {
      setError(r.error);
      return composer.showError(r.error);
    }
    const sport = data.categories.find((x) => !x.archived && x.id === 'cat-sport');
    const draft = block ?? todayBlock(today, sport?.id ?? null, redo?.title ?? FREE_SESSION);
    const twin = answer || slotId || draft.repeat !== 'once' ? null : missedTwin(data, { ...draft, programId: null }, today);
    if (twin) return setPanel(catchUpPanel(twin, today, () => void save({ missed: twin }), () => void save({ missed: null })));
    setBusy(true);
    setError('');
    try {
      const slot = slotId ? (Object.values(data.slots).flat().find((s) => s.id === slotId) ?? null) : null;
      if (slotId && !slot) throw new Error('Bloc introuvable.'); // jamais une deuxième séance à la place
      const programId = await createFreeSession(db, r.value.exercises);
      let id = answer?.missed?.id ?? null;
      if (answer?.missed) await catchUp(db, data, answer.missed, { ...draft, programId });
      else id = await writeBlock(db, data, today, { ...draft, programId }, 'one', slot);
      await reload();
      if (now && id) router.replace({ pathname: '/seance', params: { slot: id } });
      else if (router.canGoBack()) router.back();
      else router.navigate('/seances');
    } catch {
      setError('La séance n’a pas pu être enregistrée. Réessaie.');
      setBusy(false);
    }
  };

  return (
    <>
      <Screen
        title={redo?.title ?? FREE_SESSION}
        back={back}
        scrollEnabled={!composer.dragging}
        tail={composer.picker}
        footer={
          <>
            {error ? (
              <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
            <Button label={`${now ? 'Commencer' : 'Enregistrer'}${n ? ` · ${plural(n, 'exercice')}` : ''}`} onPress={() => void save()} disabled={!n || busy} style={styles.big} />
          </>
        }>
        <Muted>{n ? 'Touche un exercice pour le modifier. Appui long sur ≡ puis glisse pour changer l’ordre.' : 'Touche les exercices à faire : ils s’ajoutent ici avec leurs derniers réglages.'}</Muted>
        {composer.list}
      </Screen>
      {composer.sheet}
      <ActionPanel panel={panel} onClose={() => setPanel(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  big: { minHeight: 52 },
  error: { fontSize: 14, lineHeight: 20 },
});
