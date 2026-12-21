import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Muted, Sheet, TextButton } from '@/components/ui';
import { Display, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { planDays, planTimeChanges, WEEKDAYS_FR, type Slot, type SlotTime } from '@/logic';

/**
 * P1 : heures d'un programme déjà importé, une par jour de la semaine (même réglage qu'à l'import, lot S4).
 * « Appliquer » (en haut, toujours atteignable) met ces heures à toutes ses séances à venir non commencées.
 */
export function PlanHoursSheet({
  name,
  upcoming,
  onApply,
  onClose,
}: {
  name: string;
  upcoming: Slot[];
  onApply: (changes: SlotTime[]) => Promise<void>;
  onClose: () => void;
}) {
  const c = useTheme();
  const days = planDays(upcoming);
  const start = Object.fromEntries(days.map((d) => [d.weekday, d.time]));
  const [times, setTimes] = useState<Record<number, string>>(start);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dirty = days.some((d) => (times[d.weekday] ?? '').trim() !== d.time);
  const n = upcoming.length;

  const apply = async () => {
    if (busy) return;
    const r = planTimeChanges(upcoming, times);
    if (!r.ok) return setError(r.error);
    setBusy(true);
    try {
      await onApply(r.changes);
      onClose();
    } catch {
      setError('Les heures n’ont pas pu être changées. Rien n’a été modifié.');
      setBusy(false);
    }
  };

  return (
    <Sheet
      visible
      full
      onClose={onClose}
      dirty={dirty}
      title="Heures"
      right={<TextButton label="Appliquer" accessibilityLabel="Appliquer les heures" onPress={() => void apply()} />}>
      {error ? (
        <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
        {name}
      </Text>
      <Muted>{`S’applique aux ${n} séance${n > 1 ? 's' : ''} à venir non commencée${n > 1 ? 's' : ''}. Les séances faites ou commencées ne changent pas.`}</Muted>
      {days.map((d) => {
        const day = WEEKDAYS_FR[d.weekday];
        return (
          <View key={d.weekday} style={[styles.day, { borderTopColor: c.line }]}>
            <Text style={[styles.dayName, { color: c.text }]} numberOfLines={2}>
              {`${day.charAt(0).toUpperCase()}${day.slice(1)} · ${d.models.join(' / ')}`}
            </Text>
            {d.several ? (
              <Text style={[styles.several, { color: c.textSecondary }]}>heures gardées</Text>
            ) : (
              <TextInput
                accessibilityLabel={`Heure des séances du ${day}`}
                value={times[d.weekday] ?? ''}
                onChangeText={(t) => {
                  setTimes({ ...times, [d.weekday]: t });
                  setError('');
                }}
                placeholder="sans"
                placeholderTextColor={c.textSecondary}
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                style={[styles.time, { color: c.text, borderColor: c.line }]}
              />
            )}
          </View>
        );
      })}
      <Muted>
        {days.some((d) => d.several)
          ? 'Laisse vide pour un jour sans heure fixe. Un jour à plusieurs séances garde ses heures.'
          : 'Laisse vide pour un jour sans heure fixe.'}
      </Muted>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  name: { fontSize: 16, fontWeight: '600' },
  error: { fontSize: 14, lineHeight: 20 },
  day: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 52, borderTopWidth: StyleSheet.hairlineWidth },
  dayName: { flex: 1, minWidth: 0, fontSize: 15 },
  time: { width: 76, minHeight: 44, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 8, fontSize: 16, textAlign: 'center', fontFamily: Display.medium },
  several: { fontSize: 13 },
});
