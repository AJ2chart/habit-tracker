import { router, useLocalSearchParams } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DayDetailSheet, longDay, useQuestionLabels } from '@/components/day/day-detail';
import { LineIcon } from '@/components/line-icon';
import { SkyTitle } from '@/components/today/sky';
import { Screen, Sheet } from '@/components/ui';
import { WeekReview } from '@/components/week/week-review';
import { WeekSky } from '@/components/week/week-sky';
import { Display, MoodColors, MoodLabels } from '@/constants/theme';
import { saveReview } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { addDays, formatDuration, mondayOf, SHORT_NIGHT_MIN, weekRange, weekRelative, weekView, type WeekColumn } from '@/logic';

const DAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const clock = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
const SESSIONS = { faite: 'faite', echec: 'échec', prevue: 'prévue' } as const;

/** Une ligne de la grille, alignée sous les soleils : son titre, puis une case par jour. */
function Line({ title, columns, cell }: { title: ReactNode; columns: WeekColumn[]; cell: (d: WeekColumn) => { spoken: string; node: ReactNode } }) {
  const c = useTheme();
  return (
    <View>
      {typeof title === 'string' ? <Text style={[styles.rowTitle, { color: c.textSecondary }]}>{title}</Text> : title}
      <View style={styles.row}>
        {columns.map((d) => {
          const { spoken, node } = cell(d);
          return (
            <View key={d.day} accessible accessibilityLabel={`${longDay(d.day)} : ${spoken}`} style={styles.cell}>
              {node}
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** Onglet Semaine (lot 47) : un soleil par jour, ce qui l'explique dessous, puis le jour choisi en deux lignes. */
export default function WeekScreen() {
  const c = useTheme();
  const { db, data, today, reload } = useAppData();
  const questions = useQuestionLabels(db, data);
  const params = useLocalSearchParams<{ bilan?: string; t?: string }>();
  /** Lundi de la semaine affichée ; null : la semaine en cours */
  const [week, setWeek] = useState<string | null>(null);
  /** Jour choisi ; null : aujourd'hui, ou le lundi d'une autre semaine */
  const [chosen, setChosen] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  // « Dimanche : revue de la semaine › Faire » (Aujourd'hui) ouvre directement le bilan de la semaine en cours.
  useOnChange(`${params.bilan ?? ''}|${params.t ?? ''}`, () => {
    if (!params.bilan) return;
    setWeek(null);
    setChosen(null);
    setReviewOpen(true);
  });

  if (!data) return <Screen title="Semaine" subtitle="Chargement…" />;

  const monday = week ?? mondayOf(today);
  const isCurrent = monday === mondayOf(today);
  const future = monday > today;
  const show = (m: string | null) => {
    setWeek(m === mondayOf(today) ? null : m);
    setChosen(null);
  };
  const { pct, columns } = weekView(data, monday, today);
  const selected = columns.find((d) => d.day === (chosen ?? (isCurrent ? today : monday))) ?? columns[0];
  const range = weekRange(monday);
  const relative = isCurrent ? '' : weekRelative(monday, today);
  const review = data.reviews[monday];
  const dayTitle = capitalize(longDay(selected.day).split(' ')[0]);

  const text = (value: string, bad = false) => <Text style={[styles.num, { color: bad ? c.miss : value === '–' ? c.textSecondary : c.text }]}>{value}</Text>;
  /** Pas noté : « – » ; un jour à venir n'a rien à montrer. */
  const none = (d: WeekColumn) => ({ spoken: d.day > today ? 'à venir' : 'pas noté', node: d.day > today ? null : text('–') });

  const bar = (
    <View style={styles.bar}>
      <Pressable onPress={() => show(addDays(monday, -7))} accessibilityRole="button" accessibilityLabel="Semaine précédente" style={({ pressed }) => [styles.arrow, styles.arrowLeft, pressed && styles.pressed]}>
        <LineIcon name="gauche" size={20} color="#D5D1C7" />
      </Pressable>
      <Pressable
        onPress={() => show(null)}
        disabled={isCurrent}
        accessibilityRole="button"
        accessibilityLabel={isCurrent ? `${range}, cette semaine` : `${range}, ${relative}. Revenir à cette semaine`}
        style={({ pressed }) => [styles.date, pressed && styles.pressed]}>
        <Text style={styles.dateText}>{range}</Text>
      </Pressable>
      <Pressable onPress={() => show(addDays(monday, 7))} accessibilityRole="button" accessibilityLabel="Semaine suivante" style={({ pressed }) => [styles.arrow, styles.arrowRight, pressed && styles.pressed]}>
        <LineIcon name="droite" size={20} color="#D5D1C7" />
      </Pressable>
    </View>
  );

  return (
    <Screen
      hero={
        <WeekSky
          bar={bar}
          title={<SkyTitle sub={relative ? `Planning tenu, ${relative}` : 'Planning tenu'} title={pct != null ? `${pct}\u00a0%` : future ? 'À venir' : isCurrent ? 'Pas encore' : 'Rien de prévu'} />}
          days={columns}
          selected={selected.day}
          onSelect={setChosen}
        />
      }>
      <View>
        <View style={styles.row}>
          {columns.map((d, i) => {
            const color = d.day === selected.day ? c.text : d.day === today ? c.accent : c.textSecondary;
            return (
              <View key={d.day} style={styles.cell}>
                <Text style={[styles.letter, { color }]}>{DAY_LETTERS[i]}</Text>
                <Text style={[styles.dayNum, { color }]}>{Number(d.day.slice(8))}</Text>
              </View>
            );
          })}
        </View>
        <Line
          title="Séance"
          columns={columns}
          cell={(d) => ({
            spoken: `séance ${d.session ? SESSIONS[d.session] : 'aucune'}`,
            node: d.session === 'faite' ? <LineIcon name="coche" size={18} color={c.text} /> : d.session === 'echec' ? <LineIcon name="croix" size={18} color={c.miss} /> : null,
          })}
        />
        <Line
          title="Nuit"
          columns={columns}
          cell={(d) => (d.sleepMin == null ? none(d) : { spoken: `nuit de ${formatDuration(d.sleepMin)}`, node: text(clock(d.sleepMin), d.sleepMin < SHORT_NIGHT_MIN) })}
        />
        <Line
          title={
            <Pressable onPress={() => router.navigate('/analyse-habitudes')} hitSlop={{ top: 12, bottom: 12, left: 10, right: 20 }} accessibilityRole="button" accessibilityLabel="Habitudes. Ouvrir le suivi" style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
              <Text style={[styles.rowTitle, { color: c.text }]}>Habitudes</Text>
              <LineIcon name="droite" size={15} color={c.text} />
            </Pressable>
          }
          columns={columns}
          cell={(d) =>
            d.habits
              ? { spoken: `habitudes ${d.habits.done} sur ${d.habits.total}${d.habits.failed ? `, ${d.habits.failed} en échec` : ''}`, node: text(`${d.habits.done}/${d.habits.total}`, d.habits.failed > 0) }
              : none(d)
          }
        />
        <Line
          title="Humeur du soir"
          columns={columns}
          cell={(d) =>
            d.mood != null
              ? { spoken: `humeur ${MoodLabels[d.mood].toLowerCase()}`, node: <View style={[styles.mood, { backgroundColor: MoodColors[d.mood] }]} /> }
              : { spoken: d.day > today ? 'à venir' : 'soir pas écrit', node: d.day > today ? null : <View style={[styles.mood, styles.moodEmpty, { borderColor: c.textSecondary }]} /> }
          }
        />
      </View>

      <Pressable onPress={() => setDetail(selected.day)} accessibilityRole="button" accessibilityLabel={`${longDay(selected.day)}. ${selected.fact} Ouvrir le détail du jour`} style={({ pressed }) => [styles.day, pressed && styles.pressed]}>
        <View style={styles.dayText}>
          <Text style={[styles.dayTitle, { color: c.text }]}>{selected.pct != null ? `${dayTitle}, ${selected.pct}\u00a0%` : dayTitle}</Text>
          <Text style={[styles.fact, { color: c.textSecondary }]} numberOfLines={2}>
            {selected.fact}
          </Text>
        </View>
        <LineIcon name="droite" size={20} color={c.textSecondary} />
      </Pressable>

      <View style={styles.duo}>
        <Pressable onPress={() => setReviewOpen(true)} accessibilityRole="button" style={({ pressed }) => [styles.half, pressed && styles.pressed]}>
          <LineIcon name="crayon" size={20} color={c.textSecondary} />
          <Text style={[styles.halfText, { color: c.text }]}>{future ? 'Bilan à venir' : review?.change.trim() ? 'Bilan écrit' : 'Bilan à écrire'}</Text>
        </Pressable>
        <Pressable onPress={() => router.navigate('/objectifs')} accessibilityRole="button" style={({ pressed }) => [styles.half, pressed && styles.pressed]}>
          <LineIcon name="objectif" size={20} color={c.textSecondary} />
          <Text style={[styles.halfText, { color: c.text }]}>Objectifs</Text>
        </Pressable>
      </View>

      <Sheet visible={reviewOpen} onClose={() => setReviewOpen(false)} title="Bilan de la semaine">
        <WeekReview
          weekStart={monday}
          review={review}
          previous={data.reviews[addDays(monday, -7)]}
          future={future}
          onSave={(f) => void saveReview(db, monday, f).then(reload)}
        />
      </Sheet>
      <DayDetailSheet data={data} day={detail} questions={questions} onClose={() => setDetail(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 44, marginTop: 14 },
  arrow: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  // La flèche s'aligne sur la marge de l'écran, sa zone de toucher déborde dans la marge.
  arrowLeft: { marginLeft: -12 },
  arrowRight: { marginRight: -12 },
  date: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  dateText: { fontSize: 16, color: '#D5D1C7' },
  row: { flexDirection: 'row', minHeight: 28, alignItems: 'center' },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  letter: { fontSize: 14, lineHeight: 18 },
  dayNum: { fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  rowTitle: { fontSize: 14, lineHeight: 18, marginTop: 4 },
  link: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 2 },
  num: { fontFamily: Display.medium, fontSize: 14, lineHeight: 18 },
  mood: { width: 18, height: 18, borderRadius: 9 },
  moodEmpty: { borderWidth: 1.5 },
  day: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64 },
  dayText: { flex: 1, gap: 2 },
  dayTitle: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  fact: { fontSize: 15, lineHeight: 20 },
  duo: { flexDirection: 'row', gap: 12 },
  half: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  halfText: { fontSize: 16, flexShrink: 1 },
});
