import { useIsFocused } from 'expo-router';
import { useEffect } from 'react';
import { BackHandler } from 'react-native';

import { ClimbLine } from '@/components/session/climb-lines';
import { failCause, longDay, plural, reviewHint, someNames, type Data, type PlanReview } from '@/logic';

export type ReviewList = 'echecs' | 'exercices';

/** Sous le ciel d'un programme fini (lot 48c) : l'essentiel en quatre lignes au plus, ou la liste choisie à leur place. */
export function PlanReviewLines({ data, review, list, onList }: { data: Data; review: PlanReview; list: ReviewList | null; onList: (l: ReviewList | null) => void }) {
  // Retour d'Android : revient au bilan au lieu de quitter l'écran.
  const focused = useIsFocused();
  useEffect(() => {
    if (!list || !focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onList(null);
      return true;
    });
    return () => sub.remove();
  }, [list, focused, onList]);

  const { fails, causes, exercises, best, stable, down, up, compared } = review;
  if (list)
    return (
      <>
        <ClimbLine icon="gauche" label="Bilan" onPress={() => onList(null)} accessibilityLabel="Revenir au bilan" />
        {list === 'echecs'
          ? fails.map((s) => <ClimbLine key={s.slot.id} icon="croix" bad label={s.slot.title} hint={longDay(s.slot.date)} value={failCause(data, s)} />)
          : exercises.map((e) => <ClimbLine key={e.typeId} icon="haltere" label={e.name} hint={reviewHint(e)} value={e.line} />)}
      </>
    );
  const openExercises = () => onList('exercices');
  return (
    <>
      {fails.length ? <ClimbLine icon="croix" bad label={plural(fails.length, 'échec')} value={causes} onPress={() => onList('echecs')} /> : null}
      {best ? <ClimbLine icon="progres" label={best.name} hint="Plus gros progrès" value={best.line} onPress={openExercises} /> : null}
      {/* Une seule ligne pour les deux, pour que le bilan tienne sur un écran. */}
      {stable.length ? (
        <ClimbLine icon="moins" label="Sans progrès" hint={down.length ? `${down.length} en baisse` : undefined} value={someNames(stable)} onPress={openExercises} />
      ) : down.length ? (
        <ClimbLine icon="bas" label="En baisse" value={someNames(down)} onPress={openExercises} />
      ) : null}
      {exercises.length ? <ClimbLine icon="liste" label="Tous les exercices" value={compared ? `${up} en progrès sur ${compared}` : undefined} onPress={openExercises} /> : null}
    </>
  );
}
