import { useEffect, useState } from 'react';
import { AppState, Linking, Text, View } from 'react-native';

import { TimeField } from '@/components/time-field';
import { Button, Card, Chip, Muted, Row } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { MorningSettings } from '@/logic';
import { openBatterySettings } from '@/components/today/alarm-sheet';
import { hasExactAlarmPermission, hasReminderPermission, requestExactAlarmPermission, requestReminderPermission } from '@/notifications/reminders';
import { canUseWakeScreen, openWakeScreenSettings, wakeScreenAvailable } from '@/notifications/wake-screen';

/** Réglages du rappel du matin ; chaque changement est enregistré tout de suite. */
export function MorningCard({ settings, hasSteps, onChange }: { settings: MorningSettings; hasSteps: boolean; onChange: (s: MorningSettings) => void }) {
  const c = useTheme();
  const [denied, setDenied] = useState(false);
  const [inexact, setInexact] = useState(false);
  /** Écran plein au réveil non autorisé par Android (module présent seulement) ; relu au retour dans l'appli. */
  const [noWake, setNoWake] = useState(false);
  useEffect(() => {
    const read = () => setNoWake(wakeScreenAvailable() && !canUseWakeScreen());
    read();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && read());
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!settings.enabled) return;
    void hasReminderPermission().then((ok) => setDenied(!ok));
    void hasExactAlarmPermission().then((ok) => setInexact(!ok));
  }, [settings.enabled]);

  const enable = async () => {
    const ok = await requestReminderPermission();
    setDenied(!ok);
    if (ok) onChange({ ...settings, enabled: true });
  };

  return (
    <Card title="Rappel du matin">
      <Muted>À l’heure où commence la routine ; le rappel reste tant qu’elle n’est pas faite.</Muted>
      <Row>
        <Chip label="Désactivé" selected={!settings.enabled} onPress={() => onChange({ ...settings, enabled: false })} style={{ flex: 1 }} />
        <Chip label="Activé" selected={settings.enabled} onPress={() => void enable()} style={{ flex: 1 }} />
      </Row>

      {denied ? (
        <View style={{ gap: Spacing.one }}>
          <Text style={{ color: c.warn, fontSize: 13, lineHeight: 18 }}>
            Les notifications sont bloquées pour l’appli. Autorise-les dans les réglages du téléphone pour recevoir le rappel.
          </Text>
          <Button label="Ouvrir les réglages du téléphone" variant="small" onPress={() => void Linking.openSettings()} />
        </View>
      ) : null}

      {settings.enabled && !denied && inexact ? (
        <View style={{ gap: Spacing.one }}>
          <Muted>« Alarmes et rappels » n’est pas autorisé : le rappel peut arriver quelques minutes en retard en veille.</Muted>
          <Row style={{ flexWrap: 'wrap' }}>
            <Button label="Autoriser les alarmes" variant="small" onPress={() => void requestExactAlarmPermission().then((ok) => setInexact(!ok))} />
            <Button label="Réglage de la batterie" variant="small" onPress={() => void openBatterySettings()} />
          </Row>
        </View>
      ) : null}

      {settings.enabled && !denied && noWake ? (
        <View style={{ gap: Spacing.one }}>
          <Muted>Écran plein au réveil : non autorisé par Android, seul le rappel habituel s’affiche.</Muted>
          <Row>
            <Button label="Autoriser l’écran plein" variant="small" onPress={openWakeScreenSettings} />
          </Row>
        </View>
      ) : null}

      {settings.enabled ? (
        <>
          <Row>
            <TimeField label="Heure du rappel" value={settings.time} onChange={(time) => onChange({ ...settings, time })} />
            <View style={{ flex: 1 }} />
          </Row>
          {hasSteps ? null : <Text style={{ color: c.warn, fontSize: 13 }}>Aucune étape dans la routine : le rappel ne s’affichera pas.</Text>}
          <Muted>Notification</Muted>
          <Row>
            <Chip label="Permanente" selected={settings.sticky} onPress={() => onChange({ ...settings, sticky: true })} style={{ flex: 1 }} />
            <Chip label="Balayable" selected={!settings.sticky} onPress={() => onChange({ ...settings, sticky: false })} style={{ flex: 1 }} />
          </Row>
        </>
      ) : null}

    </Card>
  );
}
