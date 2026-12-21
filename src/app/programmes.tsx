import { useState } from 'react';

import { PlanHoursSheet } from '@/components/session/plan-hours';
import { PlansList } from '@/components/session/programs';
import { shareFile } from '@/components/session/share-file';
import { Screen } from '@/components/ui';
import { removePlan, setPlanTimes } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { buildXlsx, planDays, planHoursSummary, planSheetFileName, planUpcoming, planWorkbook, XLSX_MIME } from '@/logic';

/** Programmes importés (S1b : déplacés de Réglages vers l'onglet Séances) ; P1 : « Heures » de chaque programme ;
 * P2a : « Exporter en tableau » (.xlsx partagé). */
export default function PlansScreen() {
  const { db, data, today, reload } = useAppData();
  const [editing, setEditing] = useState<string | null>(null);
  const plans = data ? data.imports.filter((p) => !p.removed) : [];
  const upcoming = Object.fromEntries(plans.map((p) => [p.id, data ? planUpcoming(data, p.id, today) : []]));
  const hours = Object.fromEntries(plans.filter((p) => upcoming[p.id].length).map((p) => [p.id, planHoursSummary(planDays(upcoming[p.id]))]));
  const plan = plans.find((p) => p.id === editing);
  return (
    <Screen title="Programmes" back="/seances">
      {data ? (
        <PlansList
          imports={data.imports}
          hours={hours}
          onHours={setEditing}
          onExport={async (id) => {
            const p = plans.find((x) => x.id === id);
            if (!p) return null;
            try {
              await shareFile(buildXlsx(planWorkbook(data, p)), planSheetFileName(p), XLSX_MIME);
              return null;
            } catch {
              return 'Le tableau n’a pas pu être créé ou partagé.';
            }
          }}
          onRemovePlan={async (id) => {
            await removePlan(db, id, today);
            await reload();
          }}
        />
      ) : null}
      {plan ? (
        <PlanHoursSheet
          key={plan.id}
          name={plan.name}
          upcoming={upcoming[plan.id]}
          onClose={() => setEditing(null)}
          onApply={async (changes) => {
            // Écriture par le db de useAppData : séances, rappels et widgets sont relus d'eux-mêmes.
            await setPlanTimes(db, plan.id, today, changes);
          }}
        />
      ) : null}
    </Screen>
  );
}
