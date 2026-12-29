import { router } from 'expo-router';

import { sessionOpening, type Data, type Slot } from '@/logic';

/**
 * « Modifier les exercices » : le même écran pour toutes les séances, du programme ou non (lot 65b1).
 * `running` : ouvert depuis la séance en cours, qui a sa propre façon de s'annuler.
 */
export function openExercises(s: Pick<Slot, 'id'>, running = false) {
  router.push({ pathname: '/programme-seance', params: { slot: s.id, ...(running ? { enCours: '1' } : {}) } });
}

const SCREENS = { faite: '/seance-faite', reprendre: '/seance', preparer: '/programme-seance' } as const;

/** Toucher une séance, d'où qu'on vienne : faite, elle se relit ; commencée, elle continue ; sinon elle se prépare. */
export const openSession = (data: Data, s: Slot) => router.navigate({ pathname: SCREENS[sessionOpening(data, s)], params: { slot: s.id } });
