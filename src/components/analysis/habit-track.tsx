import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { longDay } from '@/components/day/day-detail';
import { LineIcon } from '@/components/line-icon';
import { Muted } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { addDays, countMarks, fromKey, monthCalendar, monthEnd, monthMarks, monthStart, plural, weekMarks, YEAR_GOAL, yearBars, type Data, type DayMark, type HabitTrack, type HabitView, type MarkedDay, type MonthBar } from '@/logic';

const SPOKEN: Record<DayMark, string> = { fait: 'fait', echec: 'échec', vide: 'pas noté', hors: 'pas suivi' };
const DAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
/** Hauteur d'une barre de l'année à 100 %. */
const YEAR_H = 48;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const monthName = (k: string, year = true) => fromKey(k).toLocaleDateString('fr-FR', year ? { month: 'long', year: 'numeric' } : { month: 'long' });

/** Un jour : rond jaune (fait), rouge clair (échec), contour (pas noté), rien (avant le début, à venir). */
function Dot({ mark, size, children, label }: { mark: DayMark; size: number; children?: ReactNode; label?: string }) {
  const c = useTheme();
  const fill = mark === 'fait' ? c.accent : mark === 'echec' ? c.miss : undefined;
  return (
    <View
      accessible={!!label}
      accessibilityLabel={label}
      style={[styles.dot, { width: size, height: size, borderRadius: size / 2, backgroundColor: fill, borderColor: fill ?? (mark === 'vide' ? c.textSecondary : 'transparent') }]}>
      {children}
    </View>
  );
}

/** Légende des ronds. */
export function DotKeys() {
  const c = useTheme();
  return (
    <View style={styles.keys}>
      {(['fait', 'echec', 'vide'] as const).map((m) => (
        <View key={m} style={styles.key}>
          <Dot mark={m} size={10} />
          <Text style={[styles.small, { color: c.textSecondary }]}>{SPOKEN[m]}</Text>
        </View>
      ))}
    </View>
  );
}

function WeekDots({ days }: { days: MarkedDay[] }) {
  const c = useTheme();
  return (
    <View style={styles.row}>
      {days.map((d) => (
        <View key={d.day} style={styles.seventh}>
          <Dot mark={d.mark} size={24} label={`${longDay(d.day)} : ${SPOKEN[d.mark]}`}>
            {d.mark === 'fait' ? <LineIcon name="coche" size={15} color={c.onAccent} /> : d.mark === 'echec' ? <LineIcon name="croix" size={15} color={c.onAccent} /> : null}
          </Dot>
        </View>
      ))}
    </View>
  );
}

function MonthDots({ days }: { days: MarkedDay[] }) {
  return (
    <View style={styles.wrap}>
      {days.map((d) => (
        <View key={d.day} style={styles.fifteenth}>
          <Dot mark={d.mark} size={13} label={`${longDay(d.day)} : ${SPOKEN[d.mark]}`} />
        </View>
      ))}
    </View>
  );
}

/** Une barre par mois : jours tenus en bas (jaune dès 70 %), échecs au-dessus ; ce qui manque n'est pas noté. */
function YearBars({ bars }: { bars: MonthBar[] }) {
  const c = useTheme();
  return (
    <View style={[styles.row, styles.year]}>
      {bars.map((b) => (
        <View
          key={b.month}
          accessible
          accessibilityLabel={`${capitalize(monthName(b.month))} : ${b.total ? `${b.heldPct} % des jours tenus, ${plural(b.failed, 'échec')}` : SPOKEN.hors}`}
          style={styles.month}>
          <View style={styles.monthBar}>
            {b.failedPct ? <View style={[styles.bar, { height: Math.max(3, (b.failedPct / 100) * YEAR_H), backgroundColor: c.miss }]} /> : null}
            {b.total ? <View style={[styles.bar, { height: Math.max(2, (b.heldPct / 100) * YEAR_H), backgroundColor: b.heldPct >= YEAR_GOAL ? c.accent : c.textSecondary }]} /> : null}
          </View>
          <Text style={[styles.small, { color: c.textSecondary }]}>{monthName(b.month, false).charAt(0).toUpperCase()}</Text>
        </View>
      ))}
    </View>
  );
}

/** Écran Habitudes : une habitude par ligne, dans la vue choisie ; toucher ouvre son détail. */
export function HabitTrackList({ data, tracks, view, today }: { data: Data; tracks: HabitTrack[]; view: HabitView; today: string }) {
  const c = useTheme();
  if (!tracks.length) return <Muted>Aucune habitude suivie pour l’instant : ajoute-en une avec le « + » du journal du soir.</Muted>;
  return (
    <View>
      {view === 'semaine' ? (
        <View style={styles.row}>
          {DAY_LETTERS.map((l, i) => (
            <Text key={i} style={[styles.seventh, styles.letter, { color: c.textSecondary }]}>
              {l}
            </Text>
          ))}
        </View>
      ) : null}
      {tracks.map((t) => {
        const bars = view === 'annee' ? yearBars(t, today) : [];
        const days = view === 'semaine' ? weekMarks(t, today) : view === 'mois' ? monthMarks(data, t, today) : [];
        const n = view === 'annee' ? bars.reduce((a, b) => ({ held: a.held + b.held, failed: a.failed + b.failed, total: a.total + b.total }), { held: 0, failed: 0, total: 0 }) : countMarks(days);
        const held = `${n.held} sur ${view === 'semaine' ? t.habit.perWeek : n.total}`;
        const failed = n.failed ? plural(n.failed, 'échec') : '';
        return (
          <Pressable
            key={t.habit.id}
            onPress={() => router.push({ pathname: '/analyse-habitude', params: { habitude: t.habit.id } })}
            accessibilityRole="button"
            accessibilityLabel={`${t.habit.name} : ${held}${failed && `, ${failed}`}. Voir le détail`}
            style={({ pressed }) => [styles.habit, pressed && { opacity: 0.6 }]}>
            <View style={styles.head}>
              <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
                {t.habit.name}
              </Text>
              <Text style={[styles.facts, { color: c.textSecondary }]}>
                {held}
                {failed ? ', ' : ''}
                {failed ? <Text style={{ color: c.miss }}>{failed}</Text> : null}
              </Text>
            </View>
            {view === 'semaine' ? <WeekDots days={days} /> : view === 'mois' ? <MonthDots days={days} /> : <YearBars bars={bars} />}
          </Pressable>
        );
      })}
      {view === 'annee' ? <Muted>{`En jaune, les mois tenus au moins ${YEAR_GOAL} % des jours. En rouge, les échecs. Le reste n’est pas noté.`}</Muted> : <DotKeys />}
    </View>
  );
}

/** Calendrier du mois, avec les mois d'avant jusqu'au début de l'habitude. */
export function HabitCalendar({ track, today }: { track: HabitTrack; today: string }) {
  const c = useTheme();
  const [month, setMonth] = useState(monthStart(today));
  const { blanks, days, previous, next } = monthCalendar(track, month, today);
  const arrow = (label: string, icon: 'gauche' | 'droite', on: boolean, to: string) => (
    <Pressable onPress={() => setMonth(to)} disabled={!on} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !on }} style={({ pressed }) => [styles.arrow, pressed && { opacity: 0.6 }]}>
      {on ? <LineIcon name={icon} size={20} color={c.textSecondary} /> : null}
    </Pressable>
  );
  return (
    <View style={styles.calendar}>
      <View style={styles.monthHead}>
        {arrow('Mois précédent', 'gauche', previous, monthStart(addDays(month, -1)))}
        <Text style={[styles.monthName, { color: c.text }]}>{capitalize(monthName(month))}</Text>
        {arrow('Mois suivant', 'droite', next, addDays(monthEnd(month), 1))}
      </View>
      <View style={styles.wrap}>
        {DAY_LETTERS.map((l, i) => (
          <Text key={`l${i}`} style={[styles.seventh, styles.letter, { color: c.textSecondary }]}>
            {l}
          </Text>
        ))}
        {Array.from({ length: blanks }, (_, i) => (
          <View key={`b${i}`} style={styles.seventh} />
        ))}
        {days.map((d) => (
          <View key={d.day} style={styles.seventh}>
            <Dot mark={d.mark} size={32} label={`${longDay(d.day)} : ${SPOKEN[d.mark]}`}>
              <Text style={[styles.number, { color: d.mark === 'fait' || d.mark === 'echec' ? c.onAccent : d.mark === 'vide' ? c.text : c.textSecondary }]}>{String(Number(d.day.slice(8)))}</Text>
            </Dot>
          </View>
        ))}
      </View>
      <DotKeys />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 6 },
  seventh: { width: `${100 / 7}%`, alignItems: 'center' },
  fifteenth: { width: `${100 / 15}%`, alignItems: 'center' },
  dot: { borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  letter: { fontSize: 13, lineHeight: 18, textAlign: 'center' },
  small: { fontSize: 13, lineHeight: 18 },
  keys: { flexDirection: 'row', gap: 16, marginTop: 10 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  habit: { paddingVertical: 12, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  name: { flex: 1, minWidth: 0, fontSize: 17, lineHeight: 23, fontWeight: '500' },
  facts: { fontSize: 15, fontVariant: ['tabular-nums'] },
  year: { gap: 5 },
  month: { flex: 1, alignItems: 'center', gap: 3 },
  monthBar: { height: YEAR_H, width: '100%', justifyContent: 'flex-end', gap: 1 },
  bar: { width: '100%', borderRadius: 3 },
  calendar: { gap: 4 },
  monthHead: { flexDirection: 'row', alignItems: 'center' },
  monthName: { flex: 1, textAlign: 'center', fontSize: 15 },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  number: { fontSize: 14, lineHeight: 18, fontVariant: ['tabular-nums'] },
});
