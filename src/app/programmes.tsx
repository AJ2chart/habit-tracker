import { router } from 'expo-router';

import { ClimbLine } from '@/components/session/climb-lines';
import { PlansList } from '@/components/session/programs';
import { shareFile } from '@/components/session/share-file';
import { SettingsGroup } from '@/components/settings/settings-list';
import { Screen } from '@/components/ui';
import { removePlan } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { buildXlsx, climbFinished, exercisesLabel, heldLabel, planClimb, planSheetFileName, planUpcoming, planWorkbook, sessionModels, XLSX_MIME } from '@/logic';

/** Programmes importés (S1b : déplacés de Réglages vers l'onglet Séances) ;
 * P2a : « Exporter en tableau » (.xlsx partagé). */
export default function PlansScreen() {
  const { db, data, today, reload } = useAppData();
  const plans = data ? data.imports.filter((p) => !p.removed) : [];
  const upcoming = Object.fromEntries(plans.map((p) => [p.id, data ? planUpcoming(data, p.id, today) : []]));
  // Bilan d'un programme fini (lot 48c), toujours accessible ici après les 7 jours de l'onglet Séances.
  const reviews = Object.fromEntries(
    plans.flatMap((p) => {
      const climb = data && !upcoming[p.id].length ? planClimb(data, p, today) : null;
      return climb && climbFinished(climb) ? [[p.id, `${heldLabel(climb)} séances tenues`]] : [];
    }),
  );
  return (
    <Screen title="Programmes" back="/seances">
      {data ? (
        <PlansList
          imports={data.imports}
          reviews={reviews}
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
      {data ? (
        // Lot 48a : avec un programme en cours, l'onglet Séances n'a plus ces deux lignes.
        <SettingsGroup title="POUR COMPOSER">
          <ClimbLine icon="tache" label="Modèles" value={String(sessionModels(data).length)} onPress={() => router.push('/modeles')} />
          <ClimbLine icon="haltere" label="Exercices" value={exercisesLabel(data)} onPress={() => router.push('/exercices')} />
        </SettingsGroup>
      ) : null}
    </Screen>
  );
}
