import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { TimeRange } from '@/components/time-field';
import { Button, Chip, Row, TextButton } from '@/components/ui';
import { EnergyLabels, Spacing } from '@/constants/theme';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { useTyping } from '@/hooks/use-typing';
import { formatDuration, sleepMinutes, type Energy, type MorningEntry, type SleepEntry } from '@/logic';

/** Ce que la carte enregistre : la nuit (la qualité d'une nuit déjà notée est gardée telle quelle) et l'énergie. */
export type MorningDraft = { bed: string; wake: string; awakenings: number | null; energy: Energy | null };

/** Remplissage de la batterie de chaque niveau d'énergie (Vide → Pleine), sur 19 unités (maquette du lot 8). */
const FILL = [3, 7, 9, 14, 19];

/** Petite batterie : contour arrondi, pointe à droite, remplie selon le niveau. */
function BatteryIcon({ level, color, line }: { level: number; color: string; line: string }) {
  return (
    <View style={styles.battery} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.batteryBody, { borderColor: line }]}>
        <View style={{ width: `${(FILL[level] / 19) * 100}%` as `${number}%`, height: '100%', backgroundColor: color, borderRadius: 1.5 }} />
      </View>
      <View style={[styles.batteryTip, { backgroundColor: line }]} />
    </View>
  );
}

/** Énergie en cinq cartes à batterie ; toucher la carte choisie la retire. */
function EnergyChoice({ value, onChange }: { value: Energy | null; onChange: (v: Energy | null) => void }) {
  const c = useTheme();
  return (
    <View style={styles.energy}>
      {EnergyLabels.map((l, i) => {
        const on = value === i;
        return (
          <Pressable
            key={l}
            onPress={() => onChange(on ? null : (i as Energy))}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            accessibilityLabel={`Énergie ${l.toLowerCase()}`}
            style={({ pressed }) => [
              styles.energyCard,
              { borderColor: on ? c.accent : c.line, backgroundColor: on ? c.backgroundSelected : 'transparent' },
              pressed && { opacity: 0.6 },
            ]}>
            <BatteryIcon level={i} color={on ? c.accent : c.textSecondary} line={on ? c.accent : c.textSecondary} />
            <Text numberOfLines={1} style={[styles.energyText, { color: on ? c.accent : c.textSecondary }, on && styles.energyOn]}>
              {l}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * « Ce matin » (lot 8) : la nuit (coucher, lever, réveils) puis l'énergie en cinq batteries, enregistrées
 * ensemble. Une ligne de résumé une fois notée (toucher pour modifier). La nuit est rattachée au jour du réveil.
 */
export function MorningEntryCard({
  day,
  sleep,
  entry,
  previous,
  startEditing,
  onSave,
  onDelete,
  onClose,
  onTyping,
}: {
  day: string;
  sleep: SleepEntry | undefined;
  entry: MorningEntry | undefined;
  /** Dernière nuit notée avant ce jour : ses heures sont proposées par défaut. */
  previous: SleepEntry | undefined;
  /** Ouverte directement en modification (lien « Modifier » du check-in) */
  startEditing?: boolean;
  onSave: (d: MorningDraft) => void;
  onDelete: () => void;
  /** Fermeture sans enregistrer (« Annuler ») quand la carte a été ouverte par « Modifier le check-in » */
  onClose?: () => void;
  /** Saisie affichée ou non : elle porte alors le seul bouton jaune (« Enregistrer ») */
  onTyping?: (on: boolean) => void;
}) {
  const c = useTheme();
  const filled = !!sleep;
  const [editing, setEditing] = useState(!filled || !!startEditing);
  const [bed, setBed] = useState(sleep?.bed ?? previous?.bed ?? '23:00');
  const [wake, setWake] = useState(sleep?.wake ?? previous?.wake ?? '07:00');
  const [awakenings, setAwakenings] = useState<number | null>(sleep?.awakenings ?? null);
  const [energy, setEnergy] = useState<Energy | null>(entry?.energy ?? null);

  useOnChange(`${day}|${filled}`, () => {
    setEditing(!filled || !!startEditing);
    setBed(sleep?.bed ?? previous?.bed ?? '23:00');
    setWake(sleep?.wake ?? previous?.wake ?? '07:00');
    setAwakenings(sleep?.awakenings ?? null);
    setEnergy(entry?.energy ?? null);
  });

  useTyping(!sleep || editing, onTyping);

  const duration = sleepMinutes(bed, wake);
  const plausible = duration >= 60 && duration <= 16 * 60;

  if (sleep && !editing) {
    const e = entry?.energy;
    return (
      <Pressable onPress={() => setEditing(true)} accessibilityRole="button" accessibilityLabel="Modifier ce matin">
        <View style={styles.summaryBox}>
          <View style={styles.summary}>
            <Text style={[styles.label, { color: c.textSecondary }]}>Ce matin</Text>
            <Text style={[styles.big, { color: c.text }]}>{formatDuration(sleepMinutes(sleep.bed, sleep.wake))}</Text>
            <Text style={[styles.times, { color: c.textSecondary }]}>{`${sleep.bed} → ${sleep.wake}`}</Text>
            <View style={{ flex: 1 }} />
            {e != null ? <BatteryIcon level={e} color={c.accent} line={c.textSecondary} /> : null}
          </View>
        </View>
      </Pressable>
    );
  }

  return (
    // Lot 44b : saisie en plein écran sur le ciel ; « Enregistrer » en bas de l'écran.
    <View style={styles.form}>
      <Text style={[styles.label, { color: c.textSecondary }]}>Nuit</Text>
      <TimeRange startLabel="Coucher" endLabel="Lever" start={bed} end={wake} onStart={setBed} onEnd={setWake} />
      {plausible ? (
        <Text style={[styles.label, { color: c.textSecondary }]}>{`Durée : ${formatDuration(duration)}`}</Text>
      ) : (
        <Text style={{ color: c.warn, fontSize: 13 }}>Durée inhabituelle : vérifie les heures.</Text>
      )}
      <Text style={[styles.label, { color: c.textSecondary }]}>Réveils dans la nuit</Text>
      <Row>
        {[0, 1, 2, 3].map((n) => (
          <Chip
            key={n}
            label={n === 3 ? '3+' : String(n)}
            accessibilityLabel={`Réveils : ${n === 3 ? '3 ou plus' : n}`}
            selected={awakenings === n}
            onPress={() => setAwakenings(awakenings === n ? null : n)}
            style={{ flex: 1 }}
          />
        ))}
      </Row>
      <Text style={[styles.label, { color: c.textSecondary }]}>Énergie</Text>
      <EnergyChoice value={energy} onChange={setEnergy} />
      <View style={styles.push} />
      <Button
        label="Enregistrer"
        disabled={!plausible}
        onPress={() => {
          onSave({ bed, wake, awakenings, energy });
          setEditing(false);
        }}
      />
      {sleep || onClose ? (
        <Row style={{ justifyContent: 'space-between' }}>
          {sleep ? <TextButton label="Effacer la nuit" onPress={onDelete} /> : <View />}
          <TextButton
            label="Annuler"
            onPress={() => {
              setEditing(false);
              onClose?.();
            }}
          />
        </Row>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  form: { flexGrow: 1, gap: Spacing.two + 2 },
  push: { flexGrow: 1, minHeight: Spacing.two },
  summaryBox: { minHeight: 44, justifyContent: 'center' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two + 2 },
  label: { fontSize: 13 },
  big: { fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'] },
  times: { fontSize: 14, fontVariant: ['tabular-nums'] },
  // 5 cartes sur une ligne : écart et marges réduits pour que « Moyenne » tienne sur un écran de 320 px.
  energy: { flexDirection: 'row', gap: 4 },
  energyCard: { flex: 1, minWidth: 0, alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 0, borderWidth: 1, borderRadius: 12 },
  energyText: { fontSize: 11, letterSpacing: -0.4 },
  energyOn: { fontWeight: '600' },
  battery: { flexDirection: 'row', alignItems: 'center' },
  batteryBody: { width: 26, height: 14, borderWidth: 1, borderRadius: 4, padding: 1.5 },
  batteryTip: { width: 2.5, height: 6, borderTopRightRadius: 1.5, borderBottomRightRadius: 1.5 },
});
