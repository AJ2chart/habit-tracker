import { PlansList } from '@/components/session/programs';
import { Screen } from '@/components/ui';
import { removePlan } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';

/** Programmes importés (S1b : déplacés de Réglages vers l'onglet Séances). */
export default function PlansScreen() {
  const { db, data, today, reload } = useAppData();
  return (
    <Screen title="Programmes" back="/seances">
      {data ? (
        <PlansList
          imports={data.imports}
          onRemovePlan={async (id) => {
            await removePlan(db, id, today);
            await reload();
          }}
        />
      ) : null}
    </Screen>
  );
}
