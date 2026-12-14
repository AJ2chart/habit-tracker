import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as Updates from 'expo-updates';

import { ColorDots, InfoLine, SettingsGroup, SettingsRow } from '@/components/settings/settings-list';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { useSettingsScreen } from '@/hooks/use-settings-screen';
import { activeRules, backupStatus, firstNameStatus, reminderStatus } from '@/logic';

/**
 * Accueil de Réglages (lot 14) : une liste courte en trois groupes, qui tient sur un écran sans défiler.
 * Chaque ligne ouvre un sous-écran (`src/app/reglages/…`) qui reprend la carte d'avant telle quelle.
 */
export default function SettingsScreen() {
  const { data, today } = useAppData();
  const s = useSettingsScreen();

  const version = Constants.expoConfig?.version ?? '—';
  const update = Updates.isEnabled && !Updates.isEmbeddedLaunch && Updates.createdAt
    ? Updates.createdAt.toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : 'version d’origine';
  const colors = (data?.categories ?? []).filter((x) => !x.archived).map((x) => x.color);
  const rules = data ? activeRules(data.rules, today).length : 0;

  return (
    <Screen title="Réglages" back="/">
      <SettingsGroup>
        <SettingsRow icon="☺" title="Prénom" help="Pour le « Bonjour » d’Aujourd’hui" value={s.loaded ? firstNameStatus(s.firstName) : ''} onPress={() => router.push('/reglages/prenom')} />
      </SettingsGroup>

      <SettingsGroup title="MA JOURNÉE">
        <SettingsRow icon="☀︎" title="Matin" help="Rappel et routine à cocher" value={s.loaded ? reminderStatus(s.morning.enabled, s.morning.time) : ''} onPress={() => router.push('/reglages/matin')} />
        <SettingsRow icon="☾" title="Soir" help="Rappel tant que la journée n’est pas remplie" value={s.loaded ? reminderStatus(s.reminder.enabled, s.reminder.time) : ''} onPress={() => router.push('/reglages/soir')} />
        <SettingsRow icon="◉" title="Catégories" help="Couleurs des blocs du planning" value={<ColorDots colors={colors} />} onPress={() => router.push('/reglages/categories')} />
        <SettingsRow icon="↻" title="Tâches répétées" help="Voir et arrêter une répétition" value={String(rules)} onPress={() => router.push('/reglages/repetitions')} />
      </SettingsGroup>

      <SettingsGroup title="MES DONNÉES">
        <SettingsRow icon="⇩" title="Sauvegarde" help="Exporter ou restaurer, chiffré" value={s.loaded ? backupStatus(s.lastBackup) : ''} onPress={() => router.push('/reglages/sauvegarde')} />
        <SettingsRow icon="✓" title="Confidentialité" help="Tout reste sur ce téléphone, chiffré. Rien n’est envoyé." />
      </SettingsGroup>

      <SettingsGroup title="À PROPOS">
        <InfoLine label="Version" value={version} />
        <InfoLine label="Dernière mise à jour" value={update} />
        {Updates.channel ? <InfoLine label="Canal" value={Updates.channel} /> : null}
      </SettingsGroup>
    </Screen>
  );
}
