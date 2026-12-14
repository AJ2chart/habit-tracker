import { RulesCard } from '@/components/settings/rules-card';
import { Screen } from '@/components/ui';
import { stopRule } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { activeRules } from '@/logic';

/** Réglages › Tâches répétées : voir et arrêter une répétition. */
export default function RulesScreen() {
  const { db, data, today, reload } = useAppData();
  return (
    <Screen title="Tâches répétées" back="/reglages">
      {data ? <RulesCard rules={activeRules(data.rules, today)} onStop={(id) => void stopRule(db, id, today).then(reload)} /> : null}
    </Screen>
  );
}
