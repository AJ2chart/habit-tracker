import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { TimeRow } from '@/components/time-field';
import { Unfold } from '@/components/ui';
import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { dayTaken, longDay, moveDays, shortDay, suggestedHour, type Data, type DayKey, type Slot } from '@/logic';

/**
 * Jour et heure d'une séance du programme (lot 57b) : une ligne ; la toucher ouvre dessous les sept jours de sa semaine
 * et l'heure. `onToggle` absent : la séance ne se déplace plus (commencée, ou semaine finie), la ligne se lit seulement.
 */
export function SessionWhen({
  data,
  slot,
  today,
  date,
  hour,
  open,
  onToggle,
  onDate,
  onHour,
}: {
  data: Data;
  slot: Slot;
  today: DayKey;
  /** Jour et heure choisis ('' = sans heure), pas encore enregistrés */
  date: DayKey;
  hour: string;
  open: boolean;
  onToggle?: () => void;
  onDate: (d: DayKey) => void;
  onHour: (h: string) => void;
}) {
  const c = useTheme();
  return (
    <View style={[styles.box, { borderBottomColor: c.line }]}>
      <Pressable
        onPress={onToggle}
        disabled={!onToggle}
        accessibilityRole={onToggle ? 'button' : undefined}
        accessibilityState={onToggle ? { expanded: open } : undefined}
        aria-expanded={onToggle ? open : undefined}
        accessibilityLabel={`${longDay(date)}, ${hour || 'sans heure'}`}
        style={({ pressed }) => [styles.line, pressed && { opacity: 0.6 }]}>
        <LineIcon name="calendrier" size={22} color={open ? c.text : c.textSecondary} />
        <Text style={[styles.day, { color: c.text }]}>{longDay(date)}</Text>
        {hour || onToggle ? <Text style={[styles.hour, { color: open ? c.text : c.textSecondary }]}>{hour || 'Sans heure'}</Text> : null}
      </Pressable>
      {open ? (
        <Unfold>
          <View style={styles.week}>
            {moveDays(slot, today).map((d) => {
              const on = d.date === date;
              const color = on ? c.text : d.open ? c.textSecondary : c.off;
              return (
                <Pressable
                  key={d.date}
                  onPress={() => onDate(d.date)}
                  disabled={!d.open}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on, disabled: !d.open }}
                  aria-selected={on}
                  accessibilityLabel={longDay(d.date)}
                  style={({ pressed }) => [styles.cell, { borderBottomColor: on ? c.text : 'transparent' }, pressed && { opacity: 0.6 }]}>
                  <Text style={[styles.weekday, { color }]}>{shortDay(d.date)}</Text>
                  <Text style={[styles.number, { color }]}>{Number(d.date.slice(8))}</Text>
                </Pressable>
              );
            })}
          </View>
          {date === slot.date ? null : (
            <Text style={[styles.taken, { color: c.textSecondary }]} accessibilityLiveRegion="polite">
              {dayTaken(data, slot, date)}
            </Text>
          )}
          <TimeRow label="Heure" value={hour} onChange={onHour} suggested={suggestedHour(data, slot, today)} />
        </Unfold>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { paddingBottom: 8, marginBottom: 8, borderBottomWidth: 1 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48 },
  day: { flexShrink: 1, minWidth: 0, fontSize: 16, lineHeight: 22 },
  hour: { marginLeft: 'auto', fontFamily: Display.medium, fontVariant: ['tabular-nums'], fontSize: 15 },
  week: { flexDirection: 'row', marginTop: 6, marginBottom: 10, marginHorizontal: -8 },
  cell: { flex: 1, minWidth: 0, height: 60, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2 },
  weekday: { fontSize: 13, lineHeight: 18 },
  number: { fontFamily: Display.medium, fontSize: 18, lineHeight: 25 },
  taken: { fontSize: 14, lineHeight: 20, marginBottom: 6 },
});
