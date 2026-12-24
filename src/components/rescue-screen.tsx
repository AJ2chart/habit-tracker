import { useState } from 'react';

import { RestoreForm } from '@/components/settings/restore-form';
import { Body, Button, Card, Muted, Screen } from '@/components/ui';
import type { Dump } from '@/db/backup';
import type { OpenFailure } from '@/db/rescue';

const WHY: Record<OpenFailure, string> = {
  cle: 'La clé qui déverrouille tes données n’est plus dans ce téléphone. Sans elle, personne ne peut les relire.',
  fichier: 'Le fichier de tes données est illisible : il est abîmé, ou sa clé a changé.',
  autre: 'Quelque chose empêche d’ouvrir tes données. C’est peut-être passager.',
};

/** La base ne s'ouvre pas (lot 36a) : pourquoi, « Réessayer », ou repartir d'une sauvegarde. */
export function RescueScreen({ failure, onRetry, onRestore }: { failure: OpenFailure; onRetry: () => Promise<void>; onRestore: (dump: Dump) => Promise<void> }) {
  const [restoring, setRestoring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const retry = async () => {
    setBusy(true);
    await onRetry();
    // Toujours affiché : le nouvel essai a échoué lui aussi.
    setBusy(false);
    setTried(true);
  };
  return (
    <Screen title="Données inaccessibles">
      <Card>
        <Body>{WHY[failure]}</Body>
        <Muted>Rien n’a été effacé. Réessaie d’abord ; si ça ne suffit pas, restaure ta dernière sauvegarde.</Muted>
        {tried && !busy ? <Muted>Toujours impossible à ouvrir.</Muted> : null}
        <Button label={busy ? 'Ouverture…' : 'Réessayer'} onPress={() => void retry()} disabled={busy} />
        {!restoring ? <Button label="Restaurer une sauvegarde" variant="ghost" onPress={() => setRestoring(true)} disabled={busy} /> : null}
      </Card>
      {restoring ? (
        <Card title="Restaurer une sauvegarde">
          <RestoreForm
            onRestore={onRestore}
            onCancel={() => setRestoring(false)}
            warning="L’appli repart de cette sauvegarde : ce que tu as noté depuis n’y sera pas. Les données illisibles sont mises de côté sur le téléphone, pas effacées."
            confirmLabel="Restaurer"
          />
        </Card>
      ) : null}
    </Screen>
  );
}
