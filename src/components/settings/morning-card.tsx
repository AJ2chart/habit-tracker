import { useEffect, useState } from 'react';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';

import { MorningQuestions } from '@/components/settings/morning-questions';
import { TimeField } from '@/components/time-field';
import { Button, Card, Chip, Muted, Row } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { INTERVAL_PRESETS, MORNING_STEP_LABELS, type Habit, type MorningSettings, type MorningStep, type PresetId } from '@/logic';
import { openBatterySettings } from '@/components/today/alarm-sheet';
import { hasExactAlarmPermission, hasReminderPermission, requestExactAlarmPermission, requestReminderPermission } from '@/notifications/reminders';
import { canUseWakeScreen, openWakeScreenSettings, wakeScreenAvailable } from '@/notifications/wake-screen';

/** Durées proposées pour une étape minutée ; 0 = pas de minuteur. */
const STEP_MINUTES = [0, 5, 10, 15, 20, 30];

/** Réglages du rappel du matin ; chaque changement est enregistré tout de suite. */
export function MorningCard({ settings, habits, onChange }: { settings: MorningSettings; habits: Habit[]; onChange: (s: MorningSettings) => void }) {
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
      <Muted>Une routine à cocher chaque matin ; le rappel reste tant qu’elle n’est pas faite.</Muted>
      <Row>
        <Chip label="Désactivé" selected={!settings.enabled} onPress={() => onChange({ ...settings, enabled: false })} style={{ flex: 1 }} />
        <Chip label="Activé" selected={settings.enabled} onPress={() => void enable()} style={{ flex: 1 }} />
      </Row>

      {denied ? (
        <View style={{ gap: Spacing.one }}>
          <Text style={{ color: c.warn, fontSize: 13, lineHeight: 18 }}>
            Les notifications sont bloquées pour l’appli. Autorise-les dans les réglages du téléphone pour recevoir le rappel ; la routine ci-dessous compte quand même dans Volt.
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
          <Muted>Le matin est fait quand tout ceci est coché</Muted>
          <Row style={{ flexWrap: 'wrap' }}>
            {(Object.keys(MORNING_STEP_LABELS) as MorningStep[]).map((k) => {
              const on = settings.steps.includes(k);
              return (
                <Chip
                  key={k}
                  label={MORNING_STEP_LABELS[k]}
                  selected={on}
                  onPress={() => onChange({ ...settings, steps: on ? settings.steps.filter((x) => x !== k) : [...settings.steps, k] })}
                />
              );
            })}
          </Row>
          {habits.length ? (
            <>
              <Muted>Habitudes du matin</Muted>
              <Row style={{ flexWrap: 'wrap' }}>
                {habits.map((h) => {
                  const on = settings.habits.includes(h.id);
                  return (
                    <Chip
                      key={h.id}
                      label={h.name}
                      selected={on}
                      onPress={() => onChange({ ...settings, habits: on ? settings.habits.filter((x) => x !== h.id) : [...settings.habits, h.id] })}
                    />
                  );
                })}
              </Row>
              {habits
                .filter((h) => settings.habits.includes(h.id))
                .map((h) => (
                  <View key={h.id} style={{ gap: Spacing.one }}>
                    <Muted>{`${h.name} : minuteur (méditation…)`}</Muted>
                    <Row style={{ flexWrap: 'wrap' }}>
                      {STEP_MINUTES.map((m) => {
                        const on = (settings.durations[h.id] ?? 0) === m;
                        return (
                          <Chip
                            key={m}
                            label={m ? `${m} min` : 'Aucun'}
                            accessibilityLabel={`Minuteur de ${h.name} : ${m ? `${m} min` : 'aucun'}`}
                            selected={on}
                            onPress={() => {
                              const durations = { ...settings.durations };
                              if (m) durations[h.id] = m;
                              else delete durations[h.id];
                              onChange({ ...settings, durations });
                            }}
                          />
                        );
                      })}
                    </Row>
                    <Muted>{`${h.name} : ou une séquence d’intervalles`}</Muted>
                    <Row style={{ flexWrap: 'wrap' }}>
                      {([null, ...INTERVAL_PRESETS.map((p) => p.id)] as (PresetId | null)[]).map((id) => {
                        const on = (settings.sequences[h.id] ?? null) === id;
                        const name = id ? INTERVAL_PRESETS.find((p) => p.id === id)!.name : 'Aucune';
                        return (
                          <Chip
                            key={id ?? 'aucune'}
                            label={name}
                            accessibilityLabel={`Séquence de ${h.name} : ${name}`}
                            selected={on}
                            onPress={() => {
                              const sequences = { ...settings.sequences };
                              if (id) sequences[h.id] = id;
                              else delete sequences[h.id];
                              onChange({ ...settings, sequences });
                            }}
                          />
                        );
                      })}
                    </Row>
                  </View>
                ))}
            </>
          ) : null}
          {!settings.steps.length && !settings.habits.some((id) => habits.some((h) => h.id === id)) ? (
            <Text style={{ color: c.warn, fontSize: 13 }}>Rien de coché : le rappel ne s’affichera pas.</Text>
          ) : null}
          <Muted>Notification</Muted>
          <Row>
            <Chip label="Permanente" selected={settings.sticky} onPress={() => onChange({ ...settings, sticky: true })} style={{ flex: 1 }} />
            <Chip label="Balayable" selected={!settings.sticky} onPress={() => onChange({ ...settings, sticky: false })} style={{ flex: 1 }} />
          </Row>
        </>
      ) : null}

      <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line }} />
      <MorningQuestions questions={settings.questions} onChange={(questions) => onChange({ ...settings, questions })} />
    </Card>
  );
}
