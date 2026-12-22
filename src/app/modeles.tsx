import { ModelsList } from '@/components/session/programs';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';

/** Modèles de séance (S1b : déplacés de Réglages vers l'onglet Séances), rangés par programme (lot 29). */
export default function ModelsScreen() {
  const { data, today } = useAppData();
  return <Screen title="Modèles" back="/seances">{data ? <ModelsList data={data} today={today} /> : null}</Screen>;
}
