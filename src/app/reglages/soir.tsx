import { ReminderCard } from '@/components/settings/reminder-card';
import { Screen } from '@/components/ui';
import { useSettingsScreen } from '@/hooks/use-settings-screen';

/** Réglages › Soir : rappel tant que la journée n'est pas remplie. */
export default function EveningScreen() {
  const s = useSettingsScreen();
  return (
    <Screen title="Soir" back="/reglages">
      <ReminderCard settings={s.reminder} onChange={(r) => void s.changeReminder(r)} />
    </Screen>
  );
}
