import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { Button, Sheet } from '@/components/ui';
import { Display, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { addDays, clampWeeks, formatDayShort, MAX_PLAN_WEEKS, planSpan, plural, type DayKey } from '@/logic';

/** « Tu commences quand ? » (lot 57c) : le lundi de début, le nombre de semaines, et « Créer 16 séances ». */
export function StartPanel({
  visible,
  start,
  min,
  weeks,
  perWeek,
  note,
  error,
  busy,
  onStart,
  onWeeks,
  onClose,
  onCreate,
}: {
  visible: boolean;
  start: DayKey;
  /** Premier lundi possible */
  min: DayKey;
  weeks: number;
  perWeek: number;
  /** Chevauchement avec un programme en cours */
  note: string;
  error: string;
  busy: boolean;
  onStart: (d: DayKey) => void;
  onWeeks: (n: number) => void;
  onClose: () => void;
  onCreate: () => void;
}) {
  const c = useTheme();
  return (
    <Sheet visible={visible} onClose={onClose} title="Tu commences quand ?" light>
      <View>
        <StepLine label="Début" value={formatDayShort(start, true)} less={start > min ? () => onStart(addDays(start, -7)) : undefined} more={() => onStart(addDays(start, 7))} />
        <StepLine label="Pendant" value={plural(weeks, 'semaine')} less={weeks > 1 ? () => onWeeks(clampWeeks(weeks - 1)) : undefined} more={weeks < MAX_PLAN_WEEKS ? () => onWeeks(clampWeeks(weeks + 1)) : undefined} />
        <Text style={[styles.note, { color: c.textSecondary }]}>{planSpan(start, weeks)}</Text>
        {note ? <Text style={[styles.note, { color: c.text }]}>{note}</Text> : null}
        {error ? (
          <Text style={[styles.note, { color: c.miss }]} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <Button label={`Créer ${plural(perWeek * weeks, 'séance')}`} onPress={onCreate} disabled={busy} style={styles.go} />
      </View>
    </Sheet>
  );
}

/** Un réglage et ses − et + (« Début », « Pendant »). */
export function StepLine({ label, value, less, more }: { label: string; value: string; less?: () => void; more?: () => void }) {
  const c = useTheme();
  const button = (name: 'moins' | 'plus', onPress?: () => void) => (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label} ${name}`}
      accessibilityState={{ disabled: !onPress }}
      style={({ pressed }) => [styles.step, (pressed || !onPress) && { opacity: onPress ? 0.5 : 0.3 }]}>
      <LineIcon name={name} size={20} color={c.textSecondary} />
    </Pressable>
  );
  return (
    <View style={styles.line}>
      <Text style={[styles.label, { color: c.text }]}>{label}</Text>
      {button('moins', less)}
      <Text style={[styles.value, { color: c.text }]} accessibilityLiveRegion="polite">
        {value}
      </Text>
      {button('plus', more)}
    </View>
  );
}

const styles = StyleSheet.create({
  // Le + finit au bord droit du texte, malgré ses 44 px de toucher.
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 62, marginRight: -12 },
  label: { flex: 1, minWidth: 0, fontSize: 16 },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  value: { width: 124, textAlign: 'center', fontFamily: Display.medium, fontSize: 17 },
  note: { fontSize: 14, lineHeight: 20, marginTop: 4 },
  go: { minHeight: 52, borderRadius: Radius.big, marginTop: 16 },
});
