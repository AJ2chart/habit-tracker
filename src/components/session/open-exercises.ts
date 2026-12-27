import { router } from 'expo-router';

import { plannedOpening, planProgram, type Data, type DayKey, type Slot } from '@/logic';

/**
 * « Modifier les exercices » (lot 57a) : la séance d'un programme s'ouvre dans l'écran du programme, les autres dans
 * l'ancien éditeur jusqu'au lot 57e. `running` : ouvert depuis la séance en cours, qui a sa propre façon de s'annuler.
 */
export function openExercises(data: Data, s: Slot, running = false) {
  if (planProgram(data, s)) router.push({ pathname: '/programme-seance', params: { slot: s.id, ...(running ? { enCours: '1' } : {}) } });
  else router.push({ pathname: '/modele', params: { slot: s.id } });
}

/** Séance du programme à faire : s'ouvre directement, sans fiche. Faux : elle passe encore par l'ancienne fiche. */
export function openPlanned(data: Data, s: Slot, today: DayKey): boolean {
  const how = plannedOpening(data, s, today);
  if (how) router.navigate({ pathname: how === 'reprendre' ? '/seance' : '/programme-seance', params: { slot: s.id } });
  return !!how;
}
