import { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Chip, Muted, Row } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { AUTO_OPEN_WINDOWS, nowHM, ROUTINE_LABELS, type MorningSettings, type RoutinePeriod } from '@/logic';
import { getStatus, openSettings, setEnabled, type AutoOpenPermission, type AutoOpenStatus } from '@/native/auto-open';
import { requestReminderPermission } from '@/notifications/reminders';

const PERMISSIONS: { key: AutoOpenPermission; label: string; why: string }[] = [
  { key: 'overlay', label: 'Afficher par-dessus les autres applis', why: 'Indispensable : permet à Aube de s’ouvrir toute seule.' },
  { key: 'exactAlarm', label: 'Alarmes et rappels', why: 'La surveillance démarre et s’arrête à l’heure pile.' },
  { key: 'notifications', label: 'Notifications', why: 'Notification discrète pendant la plage ; un toucher ouvre la routine.' },
  { key: 'battery', label: 'Batterie sans restriction', why: 'Évite qu’Android bloque la surveillance.' },
];

const PROBLEMS: Record<string, string> = {
  service_blocked: 'Android a bloqué la surveillance : autorise les alarmes et rappels, ou la batterie sans restriction.',
  overlay_missing: 'Aube n’a pas pu s’ouvrir : autorise « Afficher par-dessus les autres applis ».',
};

/** État du module, avec le « plus tard » en cours calculé au moment de la lecture. */
const readStatus = () => {
  const s = getStatus();
  return { ...s, snoozed: s.snoozedUntil > Date.now() };
};

/**
 * Réglages de l'ouverture automatique au déverrouillage : interrupteur et état des permissions,
 * avec un bouton vers le bon écran des paramètres Android. L'état est relu au retour dans l'appli
 * (l'utilisateur revient des paramètres du téléphone).
 */
export function AutoOpenCard({ morning }: { morning: MorningSettings }) {
  const c = useTheme();
  const [status, setStatus] = useState<AutoOpenStatus & { snoozed: boolean }>(readStatus);
  const refresh = useCallback(() => setStatus(readStatus()), []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const toggle = (on: boolean) => {
    setEnabled(on);
    refresh();
  };

  const fix = async (key: AutoOpenPermission) => {
    // Notifications : d'abord la demande du système (Android 13+), puis l'écran des paramètres si refusée.
    if (key === 'notifications' && (await requestReminderPermission())) return refresh();
    openSettings(key);
  };

  const windows = (Object.keys(AUTO_OPEN_WINDOWS) as RoutinePeriod[])
    .map((p) => `${p === 'morning' ? 'Matin' : 'Soir'} ${AUTO_OPEN_WINDOWS[p].start}–${AUTO_OPEN_WINDOWS[p].end}`)
    .join(' · ');

  return (
    <Card title="Ouverture automatique">
      <Muted>Au déverrouillage du téléphone, pendant ces plages, Aube s’ouvre sur la routine pas encore faite.</Muted>
      <Text style={[styles.windows, { color: c.text }]}>{windows}</Text>

      {!status.available ? (
        <Muted>Disponible dans l’appli installée sur Android (version 1.4.0 ou plus récente).</Muted>
      ) : (
        <>
          <Row>
            <Chip label="Désactivée" selected={!status.enabled} onPress={() => toggle(false)} style={{ flex: 1 }} />
            <Chip label="Activée" selected={status.enabled} onPress={() => toggle(true)} style={{ flex: 1 }} />
          </Row>

          {status.enabled && !morning.enabled ? (
            <Text style={[styles.small, { color: c.warn }]}>Matin : active le rappel du matin ci-dessus, sinon il n’y a pas de routine à ouvrir.</Text>
          ) : null}

          {status.enabled && status.watching && status.activePeriod ? (
            <Muted>{`Surveillance en cours : ${ROUTINE_LABELS[status.activePeriod].toLowerCase()}${status.snoozed ? `, en pause jusqu’à ${nowHM(new Date(status.snoozedUntil))}` : ''}.`}</Muted>
          ) : null}

          {status.enabled && status.problem && PROBLEMS[status.problem] ? (
            <Text style={[styles.small, { color: c.warn }]}>{PROBLEMS[status.problem]}</Text>
          ) : null}

          <Muted>Autorisations</Muted>
          <View style={styles.list}>
            {PERMISSIONS.map((p) => {
              const ok = status.permissions[p.key];
              return (
                <View key={p.key} style={styles.perm}>
                  <View style={styles.permText}>
                    <Text style={[styles.permLabel, { color: c.text }]}>{p.label}</Text>
                    <Text style={[styles.small, { color: ok ? c.textSecondary : c.warn }]}>{ok ? 'Accordée' : `À autoriser. ${p.why}`}</Text>
                  </View>
                  <Button
                    label={ok ? 'Voir' : 'Autoriser'}
                    variant="small"
                    onPress={() => void fix(p.key)}
                    accessibilityLabel={`${ok ? 'Voir' : 'Autoriser'} : ${p.label}`}
                  />
                </View>
              );
            })}
          </View>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  windows: { fontSize: 15, fontWeight: '600' },
  small: { fontSize: 13, lineHeight: 18 },
  list: { gap: Spacing.two },
  perm: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  permText: { flex: 1, gap: 2 },
  permLabel: { fontSize: 15 },
});
