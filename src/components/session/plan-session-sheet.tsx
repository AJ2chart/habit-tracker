import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { HourInput } from '@/components/session/hour-input';
import { Chip, Muted, Sheet, TextButton } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  addDays,
  checkPlanSession,
  formatDayShort,
  fromKey,
  modelChoices,
  modelSummary,
  planSessionDraft,
  type Data,
  type DayKey,
  type PlanSessionDraft,
  type PlanSessionInput,
  type Program,
  type Slot,
} from '@/logic';

/**
 * P3a : une séance d'un programme, dans sa semaine : jour, heure et modèle. `slot` null = séance ajoutée.
 * « Enregistrer » en haut, toujours atteignable ; l'heure avant la longue liste des modèles (clavier).
 */
export function PlanSessionSheet({
  data,
  monday,
  today,
  slot,
  onSave,
  onClose,
}: {
  data: Data;
  monday: DayKey;
  today: DayKey;
  slot: Slot | null;
  onSave: (v: PlanSessionInput) => Promise<void>;
  onClose: () => void;
}) {
  const c = useTheme();
  // Un jour passé de la semaine en cours n'est pas proposé.
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).filter((d) => d >= today);
  const [start] = useState<PlanSessionDraft>(() => (slot ? planSessionDraft(data, slot) : { date: days[0], time: '', model: null }));
  const [d, setD] = useState(start);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<PlanSessionDraft>) => {
    setD({ ...d, ...p });
    setError('');
  };
  const ch = modelChoices(data, monday, start.model);
  const models = [...ch.normal, ...ch.deload, ...ch.others];

  const save = async () => {
    if (busy) return;
    const r = checkPlanSession(data, d, slot);
    if (!r.ok) return setError(r.error);
    setBusy(true);
    try {
      await onSave(r.value);
      onClose();
    } catch {
      setError('La séance n’a pas pu être enregistrée : elle a peut-être été faite ou commencée entre-temps.');
      setBusy(false);
    }
  };

  const option = (p: Program) => {
    const on = p.id === d.model;
    return (
      <Pressable
        key={p.id}
        onPress={() => set({ model: p.id })}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        aria-selected={on}
        accessibilityLabel={`Modèle : ${p.name}`}
        style={({ pressed }) => [styles.option, { borderTopColor: c.line }, pressed && { opacity: 0.6 }]}>
        <View style={styles.flex}>
          <Text style={[styles.name, { color: on ? c.accent : c.text }]} numberOfLines={2}>
            {p.name}
          </Text>
          <Text style={[styles.meta, { color: c.textSecondary }]}>{modelSummary(data, p.id)}</Text>
        </View>
        {on ? <Text style={[styles.name, { color: c.accent }]}>✓</Text> : null}
      </Pressable>
    );
  };

  return (
    <Sheet
      visible
      full
      onClose={onClose}
      dirty={d.date !== start.date || d.time !== start.time || d.model !== start.model}
      title={slot ? 'Séance' : 'Nouvelle séance'}
      right={<TextButton label="Enregistrer" accessibilityLabel="Enregistrer la séance" onPress={() => void save()} />}>
      {error ? (
        <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <View style={styles.group}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>JOUR</Text>
        <View style={styles.days}>
          {days.map((k) => (
            <Chip key={k} label={fromKey(k).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })} accessibilityLabel={`Jour : ${formatDayShort(k, true)}`} selected={k === d.date} onPress={() => set({ date: k })} style={styles.day} />
          ))}
        </View>
      </View>
      <View style={styles.group}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>HEURE</Text>
        <View style={styles.hour}>
          <HourInput label="Heure de la séance" value={d.time} onChange={(time) => set({ time })} />
          <Muted style={styles.flex}>Laisse vide pour une séance sans heure fixe.</Muted>
        </View>
      </View>
      <View>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>MODÈLE</Text>
        {models.length ? models.map(option) : <Muted>Aucun modèle de séance pour l’instant : crée-le dans Séances › Modèles.</Muted>}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  error: { fontSize: 14, lineHeight: 20 },
  group: { gap: Spacing.two },
  kicker: { fontSize: 12, fontWeight: '500', letterSpacing: 1 },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  day: { width: 72 },
  hour: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  option: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: Spacing.one },
  name: { fontSize: 16, fontWeight: '600' },
  meta: { fontSize: 13, fontFamily: Display.regular },
});
