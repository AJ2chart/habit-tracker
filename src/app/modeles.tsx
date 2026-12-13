import { ModelsList } from '@/components/session/programs';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';

/** Modèles de séance (S1b : déplacés de Réglages vers l'onglet Séances). */
export default function ModelsScreen() {
  const { data } = useAppData();
  return <Screen title="Modèles" back="/seances">{data ? <ModelsList programs={data.programs} /> : null}</Screen>;
}
