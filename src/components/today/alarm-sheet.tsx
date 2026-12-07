import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';

import { Body, Button, Muted, Sheet } from '@/components/ui';
import { loadSettings, saveSettings } from '@/db/settings';
import { hasExactAlarmPermission, hasReminderPermission, requestExactAlarmPermission } from '@/notifications/reminders';
import { canUseWakeScreen, openWakeScreenSettings, wakeScreenAvailable } from '@/notifications/wake-screen';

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

/**
 * Écran plein au réveil (Android 14+, une seule fois) : l'autorisation « notifications plein écran » peut être
 * refusée par défaut ; on explique, puis on ouvre la page Android. Refusée : le rappel du matin habituel reste.
 * Attend que la question « Alarmes et rappels » soit réglée, pour ne jamais ouvrir deux fenêtres à la fois.
 */
export function WakeScreenSheet({ db, morningEnabled }: { db: SQLiteDatabase; morningEnabled: boolean }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'android' || !morningEnabled || !wakeScreenAvailable()) return;
    let off = false;
    void (async () => {
      const s = await loadSettings(db);
      if (s.wake_screen_asked === '1' || canUseWakeScreen() || !(await hasReminderPermission())) return;
      if (s.exact_alarm_asked !== '1' && !(await hasExactAlarmPermission())) return;
      if (!off) setVisible(true);
    })();
    return () => {
      off = true;
    };
  }, [db, morningEnabled]);

  const close = () => {
    setVisible(false);
    void saveSettings(db, { wake_screen_asked: '1' });
  };

  return (
    <Sheet visible={visible} onClose={close} title="Écran plein au réveil">
      <Body>À l’heure du rappel du matin, Carnet d’aube peut s’afficher en plein écran, comme un réveil, tant que le check-in n’est pas fait.</Body>
      <Muted>Android demande pour cela l’autorisation « Notifications plein écran ». L’écran reste sobre : rien de ton journal n’y apparaît, et il faut déverrouiller le téléphone pour ouvrir le check-in.</Muted>
      <Button
        label="Autoriser l’écran plein"
        onPress={() => {
          openWakeScreenSettings();
          close();
        }}
      />
      <Muted>Sans elle, rien ne change : le rappel du matin habituel continue.</Muted>
      <Button label="Plus tard" variant="ghost" onPress={close} />
    </Sheet>
  );
}
