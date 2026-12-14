import { BackupCard } from '@/components/settings/backup-card';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { useSettingsScreen } from '@/hooks/use-settings-screen';

/** Réglages › Sauvegarde : exporter ou restaurer, chiffré. */
export default function BackupScreen() {
  const { db, reload } = useAppData();
  const s = useSettingsScreen();
  return (
    <Screen title="Sauvegarde" back="/reglages">
      <BackupCard db={db} lastBackup={s.lastBackup} onDone={() => void reload()} />
    </Screen>
  );
}
