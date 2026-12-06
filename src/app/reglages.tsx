import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BackupCard } from '@/components/settings/backup-card';
import { CategoriesCard } from '@/components/settings/categories-card';
import { MorningCard } from '@/components/settings/morning-card';
import { ProgramsCard } from '@/components/settings/programs-card';
import { ReminderCard } from '@/components/settings/reminder-card';
import { RulesCard } from '@/components/settings/rules-card';
import { addCategory, archiveCategory, archiveProgram, saveProgram, stopRule, updateCategory } from '@/db/actions';
import { loadSettings, saveSettings } from '@/db/settings';
import {
  cleanFirstName,
  DEFAULT_MORNING,
  DEFAULT_REMINDER,
  FIRST_NAME_MAX,
  parseMorningSettings,
  serializeMorningSettings,
  parseReminderSettings,
  type MorningSettings,
  type ReminderSettings,
} from '@/logic';
import { Card, Field, Muted, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';

function InfoRow({ label, value }: { label: string; value: string }) {
  const c = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.label, { color: c.textSecondary }]}>{label}</Text>
      <Text style={[styles.value, { color: c.text }]}>{value}</Text>
    </View>
  );
}

export default function SettingsScreen() {
  const { db, data, today, reload } = useAppData();
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const [reminder, setReminder] = useState<ReminderSettings>(DEFAULT_REMINDER);
  const [morning, setMorning] = useState<MorningSettings>(DEFAULT_MORNING);
  const [firstName, setFirstName] = useState('');

  useEffect(() => {
    void loadSettings(db).then((s) => {
      setLastBackup(s.last_backup ?? null);
      setReminder(parseReminderSettings(s));
      setMorning(parseMorningSettings(s));
      setFirstName(s.first_name ?? '');
    });
  }, [db, data]);

  const changeReminder = async (r: ReminderSettings) => {
    setReminder(r);
    await saveSettings(db, {
      reminder_enabled: r.enabled ? '1' : '0',
      reminder_time: r.time,
      reminder_repeat: String(r.repeat),
      reminder_until: r.until,
      reminder_criteria: r.criteria,
    });
    await reload(); // reprogramme les rappels
  };

  const version = Constants.expoConfig?.version ?? '—';
  const update = Updates.isEnabled && !Updates.isEmbeddedLaunch && Updates.createdAt
    ? Updates.createdAt.toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
    : 'version d’origine';

  // Enregistré à chaque lettre (file commune) : rien n'est perdu si on revient aussitôt à Aujourd'hui.
  const changeFirstName = (v: string) => {
    setFirstName(v);
    void saveSettings(db, { first_name: cleanFirstName(v) });
  };

  const changeMorning = async (m: MorningSettings) => {
    setMorning(m);
    await saveSettings(db, serializeMorningSettings(m));
    await reload(); // reprogramme les rappels
  };

  return (
    <Screen title="Réglages" back="/">
      <Card title="Toi">
        <Field
          label="Prénom"
          accessibilityLabel="Prénom"
          value={firstName}
          onChangeText={changeFirstName}
          placeholder="Pour le bonjour d’Aujourd’hui"
          maxLength={FIRST_NAME_MAX}
          autoCapitalize="words"
          autoComplete="given-name"
        />
        <Muted>Affiché en haut d’Aujourd’hui (« Bonjour … »). Laisse vide pour un simple « Bonjour ». Reste sur ce téléphone, chiffré.</Muted>
      </Card>

      <MorningCard settings={morning} habits={(data?.habits ?? []).filter((h) => !h.archived)} onChange={(m) => void changeMorning(m)} />

      {data ? (
        <ProgramsCard
          programs={data.programs}
          onSave={async (id, p) => {
            await saveProgram(db, { id, ...p });
            await reload();
          }}
          onArchive={async (id) => {
            await archiveProgram(db, id);
            await reload();
          }}
        />
      ) : null}

      {data ? (
        <CategoriesCard
          categories={data.categories}
          onSave={(id, name, color) => void updateCategory(db, id, name, color).then(reload)}
          onAdd={(name, color) => void addCategory(db, name, color).then(reload)}
          onArchive={(id) => void archiveCategory(db, id).then(reload)}
        />
      ) : null}

      <ReminderCard settings={reminder} onChange={(r) => void changeReminder(r)} />

      <BackupCard db={db} lastBackup={lastBackup} onDone={() => void reload()} />

      {data ? (
        <RulesCard
          rules={data.rules.filter((r) => !r.until || r.until >= today).sort((a, b) => a.start.localeCompare(b.start))}
          onStop={(id) => void stopRule(db, id, today).then(reload)}
        />
      ) : null}

      <Card title="Confidentialité">
        <Muted>Tes données restent sur ce téléphone, chiffrées. Rien n’est envoyé sur Internet.</Muted>
      </Card>

      <Card title="Compte">
        <Muted>Bientôt : synchronisation chiffrée et consultation sur le web.</Muted>
      </Card>

      <Card title="À propos">
        <InfoRow label="Version" value={version} />
        <InfoRow label="Dernière mise à jour" value={update} />
        {Updates.channel ? <InfoRow label="Canal" value={Updates.channel} /> : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two, paddingVertical: 2 },
  label: { fontSize: 14 },
  value: { fontSize: 14, fontWeight: '500', flexShrink: 1, textAlign: 'right' },
});
