import { router } from 'expo-router';

import { plannedOpening, type Data, type DayKey, type Slot } from '@/logic';

/**
 * « Modifier les exercices » : le même écran pour toutes les séances, du programme ou non (lot 65b1).
 * `running` : ouvert depuis la séance en cours, qui a sa propre façon de s'annuler.
 */
export function openExercises(s: Pick<Slot, 'id'>, running = false) {
  router.push({ pathname: '/programme-seance', params: { slot: s.id, ...(running ? { enCours: '1' } : {}) } });
}

/** Séance du programme à faire : s'ouvre directement, sans fiche. Faux : elle passe encore par l'ancienne fiche. */
export function openPlanned(data: Data, s: Slot, today: DayKey): boolean {
  const how = plannedOpening(data, s, today);
  if (how) router.navigate({ pathname: how === 'reprendre' ? '/seance' : '/programme-seance', params: { slot: s.id } });
  return !!how;
}
