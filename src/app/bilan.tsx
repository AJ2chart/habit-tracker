import { useLocalSearchParams } from 'expo-router';

import { SessionsHome } from '@/components/session/sessions-home';

/** Bilan d'un programme fini (lot 48c), ouvert depuis Programmes : même ciel et mêmes gestes que l'onglet Séances. */
export default function PlanReviewScreen() {
  const { plan } = useLocalSearchParams<{ plan?: string }>();
  return <SessionsHome planId={plan ?? ''} />;
}
