import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { Body, Button, Muted, Sheet } from '@/components/ui';
import { loadSettings, saveSettings } from '@/db/settings';
import { hasExactAlarmPermission, hasReminderPermission, requestExactAlarmPermission } from '@/notifications/reminders';

/** Page Android des applis dont la batterie n'est pas restreinte (aucune autorisation à déclarer pour l'ouvrir). */
export async function openBatterySettings() {
  try {
    await Linking.sendIntent('android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
  } catch {
    await Linking.openSettings();
  }
}

/**
 * Explication, une seule fois (Android, rappel du matin activé, notifications permises) : l'autorisation
 * « Alarmes et rappels » fait sonner le rappel du matin et les bips d'intervalles à l'heure en veille.
 * Refusée : la notification persistante reste, elle peut juste arriver quelques minutes plus tard.
 */
export function ExactAlarmSheet({ db, morningEnabled }: { db: SQLiteDatabase; morningEnabled: boolean }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'android' || !morningEnabled) return;
    let off = false;
    void (async () => {
      const s = await loadSettings(db);
      if (s.exact_alarm_asked === '1' || !(await hasReminderPermission()) || (await hasExactAlarmPermission())) return;
      if (!off) setVisible(true);
    })();
    return () => {
      off = true;
    };
  }, [db, morningEnabled]);

  const close = () => {
    setVisible(false);
    void saveSettings(db, { exact_alarm_asked: '1' });
  };

  return (
    <Sheet visible={visible} onClose={close} title="Rappel du matin à l’heure">
      <Body>
        Pour que le rappel du matin sonne à l’heure exacte (et les bips des intervalles pendant le sport), Android demande l’autorisation « Alarmes et rappels ».
      </Body>
      <Muted>Sans elle, le rappel s’affiche quand même et reste tant que le check-in n’est pas fait, mais il peut arriver quelques minutes en retard quand le téléphone est en veille.</Muted>
      <Button
        label="Autoriser les alarmes"
        onPress={() => {
          void requestExactAlarmPermission();
          close();
        }}
      />
      <Muted>Certains téléphones retardent encore les alarmes pour économiser la batterie : choisis « Ne pas optimiser » (ou « Non restreinte ») pour Carnet d’aube.</Muted>
      <Button label="Réglage de la batterie" variant="ghost" onPress={() => void openBatterySettings()} />
      <Button label="Plus tard" variant="ghost" onPress={close} />
    </Sheet>
  );
}
