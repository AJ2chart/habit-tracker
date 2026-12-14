import { MorningCard } from '@/components/settings/morning-card';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';
import { useSettingsScreen } from '@/hooks/use-settings-screen';

/** Réglages › Matin : rappel et routine à cocher. */
export default function MorningScreen() {
  const { data } = useAppData();
  const s = useSettingsScreen();
  return (
    <Screen title="Matin" back="/reglages">
      <MorningCard settings={s.morning} habits={(data?.habits ?? []).filter((h) => !h.archived)} onChange={(m) => void s.changeMorning(m)} />
    </Screen>
  );
}
