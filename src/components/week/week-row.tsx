import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { longDay } from '@/components/day/day-detail';
import { LineIcon } from '@/components/line-icon';
import { Display, MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fitLine, fromKey, textWidth, type WeekItem, type WeekLine } from '@/logic';

export const DAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
/** « sam. », ou « 5 janv. » hors de la semaine affichée. */
export const shortDay = (day: string, monday?: string) => {
  const far = monday != null && Math.abs(fromKey(day).getTime() - fromKey(monday).getTime()) > 6.5 * 86_400_000;
  return fromKey(day).toLocaleDateString('fr-FR', far ? { day: 'numeric', month: 'short' } : { weekday: 'short' });
};
const STATES = { fait: 'fait', rate: 'pas fait', recale: 'recalé', avenir: '' } as const;

/** Marges de la ligne et colonne du jour ; marge de chaque côté d'une activité. */
const LEFT = 12;
const DAY = 52;
const RIGHT = 15;
const PAD = 9;
const ICON = 17;
const GAP = 6;
const TEXT = 16;
const HOUR = 14;
/** Place du « + » quand on cale une tâche. */
const PLUS = 30;

/** Hauteur d'une ligne : deux rangées d'activités, et un peu d'air quand il y a la place. */
export const ROW_MIN = 52;
export const ROW_MAX = 60;

/**
 * Une ligne de la Semaine (lot 63a) : le jour, puis ses activités sur deux rangées au plus. Toute la ligne ouvre le jour.
 * Les rangées sont calculées (`fitLine`), jamais laissées au retour à la ligne : Android ne les couperait pas comme le web.
 */
export function WeekRow({ line, index, today, height, placing, onPress }: { line: WeekLine; index: number; today: string; height: number; /** On cale une tâche : ce jour peut la recevoir, ou non */ placing?: 'oui' | 'non'; onPress: () => void }) {
  const c = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const color = line.day === today ? c.accent : c.textSecondary;
  const hours = line.line.length <= 2;
  const parts = line.line.map((x) => ({
    item: x,
    text: x.to ? `${x.slot.title} → ${shortDay(x.to, line.day)}` : x.slot.title,
    hour: hours && x.state === 'avenir' && !x.slot.untimed ? x.slot.start.replace(/^0/, '') : '',
    icon: x.state === 'fait' || x.state === 'rate',
  }));
  const more = (n: number) => 2 * PAD + textWidth(`+${n}`, TEXT * fontScale);
  const { rows, hidden } = fitLine(
    parts.map((p) => 2 * PAD + (p.icon ? ICON + GAP : 0) + textWidth(p.text, TEXT * fontScale) + (p.hour ? GAP + textWidth(p.hour, HOUR * fontScale) : 0)),
    parts.map((p) => p.item.state),
    Math.min(width, MaxContentWidth) - LEFT - DAY - RIGHT - (placing === 'oui' ? PLUS : 0),
    more,
  );
  const say = (x: WeekItem) => [x.slot.title, x.slot.untimed ? '' : x.slot.start, x.to ? `recalé à ${longDay(x.to).toLowerCase()}` : STATES[x.state]].filter(Boolean).join(', ');
  return (
    <Pressable
      onPress={onPress}
      disabled={placing === 'non'}
      accessibilityRole="button"
      accessibilityState={{ disabled: placing === 'non' }}
      accessibilityLabel={placing ? `Caler à ${longDay(line.day).toLowerCase()}` : `${longDay(line.day)} : ${line.line.map(say).join(' ; ') || 'rien de spécial'}. Ouvrir le jour`}
      style={({ pressed }) => [styles.row, { height, borderTopColor: c.backgroundElement }, placing === 'non' && styles.off, pressed && styles.pressed]}>
      <View style={styles.day}>
        <Text style={[styles.letter, { color }]}>{DAY_LETTERS[index]}</Text>
        <Text style={[styles.number, { color }]}>{Number(line.day.slice(8))}</Text>
      </View>
      <View style={styles.rows}>
        {rows.length || placing ? null : <Text style={[styles.empty, { color: c.textSecondary }]}>Rien de spécial</Text>}
        {rows.map((r, n) => (
          <View key={n} style={styles.line}>
            {r.map((i) => {
              const { item, text, hour, icon } = parts[i];
              return (
                <View key={item.key} style={styles.item}>
                  {icon ? <LineIcon name={item.state === 'fait' ? 'coche' : 'croix'} size={ICON} color={item.state === 'fait' ? c.textSecondary : c.miss} /> : null}
                  <Text numberOfLines={1} style={[styles.text, { color: item.state === 'avenir' ? c.text : c.textSecondary }]}>
                    {text}
                  </Text>
                  {hour ? <Text style={[styles.hour, { color: c.textSecondary }]}>{hour}</Text> : null}
                </View>
              );
            })}
            {hidden && n === rows.length - 1 ? <Text numberOfLines={1} style={[styles.more, { color: c.textSecondary }]}>{`+${hidden}`}</Text> : null}
          </View>
        ))}
      </View>
      {placing === 'oui' ? <LineIcon name="plus" size={20} color={c.accent} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  off: { opacity: 0.35 },
  row: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, paddingLeft: LEFT, paddingRight: RIGHT },
  day: { width: DAY, alignItems: 'center' },
  letter: { fontSize: 14, lineHeight: 18 },
  number: { fontFamily: Display.medium, fontSize: 16, lineHeight: 20 },
  rows: { flex: 1, minWidth: 0, gap: 1 },
  line: { flexDirection: 'row', alignItems: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0, gap: GAP, paddingHorizontal: PAD },
  text: { fontSize: TEXT, lineHeight: 24, flexShrink: 1 },
  hour: { fontFamily: Display.regular, fontVariant: ['tabular-nums'], fontSize: HOUR, lineHeight: 24 },
  more: { flexShrink: 0, fontSize: TEXT, lineHeight: 24, paddingHorizontal: PAD },
  empty: { fontSize: TEXT, lineHeight: 24, paddingHorizontal: PAD },
});
