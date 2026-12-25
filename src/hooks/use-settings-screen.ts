import { useEffect, useState } from 'react';

import { loadSettings, saveSettings } from '@/db/settings';
import { useAppData } from '@/hooks/use-app-data';
import {
  DEFAULT_MORNING,
  DEFAULT_REMINDER,
  parseMorningSettings,
  parseReminderSettings,
  serializeMorningSettings,
  type MorningSettings,
  type ReminderSettings,
} from '@/logic';

/**
 * Réglages lus dans la table `settings` (rappels, dernière sauvegarde), communs à l'accueil de
 * Réglages et à ses sous-écrans (lot 14). Relus après chaque écriture (`data` change) ; chaque
 * modification est enregistrée tout de suite.
 */
export function useSettingsScreen() {
  const { db, data, reload } = useAppData();
  const [loaded, setLoaded] = useState(false);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const [reminder, setReminder] = useState<ReminderSettings>(DEFAULT_REMINDER);
  /** Réglages bruts (tuiles, blocs en double gardés) */
  const [raw, setRaw] = useState<Record<string, string>>({});
  const [morning, setMorning] = useState<MorningSettings>(DEFAULT_MORNING);

  useEffect(() => {
    void loadSettings(db).then((s) => {
      setLastBackup(s.last_backup ?? null);
      setReminder(parseReminderSettings(s));
      setRaw(s);
      setMorning(parseMorningSettings(s));
      setLoaded(true);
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

  const changeMorning = async (m: MorningSettings) => {
    setMorning(m);
    await saveSettings(db, serializeMorningSettings(m));
    await reload(); // reprogramme les rappels
  };

  return { loaded, raw, lastBackup, reminder, morning, changeReminder, changeMorning };
}
