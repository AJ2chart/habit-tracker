import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DayDetailSheet, LevelDot, longDay, useQuestionLabels } from '@/components/day/day-detail';
import { Card, IconButton, Muted, Screen, TextButton } from '@/components/ui';
import { ReviewCard } from '@/components/week/review-card';
import { MoodColors, Spacing } from '@/constants/theme';
import { saveReview } from '@/db/actions';
import { newId } from '@/db/repo';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import {
  addDays,
  compactDuration,
  formatDuration,
  fromKey,
  mondayOf,
  sleepLevel,
  weekBars,
  weekFindings,
  weekGrid,
  type WeekDay,
} from '@/logic';

const DAY_LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const short = (k: string) => fromKey(k).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const dayTag = (k: string) => {
  const s = fromKey(k).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }).replace('.', '');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
/** « · semaine dernière », « · dans 3 semaines »… (vide pour la semaine en cours). */
const relative = (monday: string, current: string) => {
  const n = Math.round((fromKey(monday).getTime() - fromKey(current).getTime()) / (7 * 86_400_000));
  if (n === 0) return '';
  if (n === -1) return ' · semaine dernière';
  if (n === 1) return ' · semaine prochaine';
  return n < 0 ? ` · il y a ${-n} semaines` : ` · dans ${n} semaines`;
};
/** Texte sombre sur les cases colorées (lisible sur toute la palette et sur le jaune). */
const ON_COLOR = '#141414';

/** Une ligne de la grille : ce qu'elle affiche pour un jour (valeur et couleur), ou rien (case en pointillés). */
type RowDef = { key: string; label: string; cell: (d: WeekDay, accent: string) => { text: string; bg: string; opacity?: number; spoken: string } | null };

const ROWS: RowDef[] = [
  {
    key: 'sommeil',
    label: 'Sommeil',
    cell: (d) => (d.sleepMin != null ? { text: compactDuration(d.sleepMin), bg: MoodColors[sleepLevel(d.sleepMin)], spoken: formatDuration(d.sleepMin) } : null),
  },
  { key: 'matin', label: 'Énergie matin', cell: (d) => (d.energyAm != null ? { text: String(d.energyAm + 1), bg: MoodColors[d.energyAm], spoken: `${d.energyAm + 1} sur 5` } : null) },
  { key: 'soir', label: 'Énergie soir', cell: (d) => (d.energyPm != null ? { text: String(d.energyPm + 1), bg: MoodColors[d.energyPm], spoken: `${d.energyPm + 1} sur 5` } : null) },
  { key: 'humeur', label: 'Humeur', cell: (d) => (d.mood != null ? { text: String(d.mood + 1), bg: MoodColors[d.mood], spoken: `${d.mood + 1} sur 5` } : null) },
  {
    key: 'sport',
    label: 'Sport',
    cell: (d, accent) => (d.sport ? { text: d.sportMin ? compactDuration(d.sportMin) : '✓', bg: accent, spoken: d.sportMin ? `séance de ${formatDuration(d.sportMin)}` : 'séance faite' } : null),
  },
  {
    key: 'habitudes',
    label: 'Habitudes',
    // Intensité du jaune selon la part d'habitudes cochées.
    cell: (d, accent) =>
      d.habitsTotal && (d.habitsDone || !d.future)
        ? { text: `${d.habitsDone}/${d.habitsTotal}`, bg: accent, opacity: 0.18 + 0.82 * (d.habitsDone / d.habitsTotal), spoken: `${d.habitsDone} sur ${d.habitsTotal}` }
        : null,
  },
];

export default function WeekScreen() {
  const c = useTheme();
  const { db, data, today, reload } = useAppData();
  const questions = useQuestionLabels(db, data);
  const [picked, setPicked] = useState<string | null>(null);
  /** Jour dont le détail est ouvert */
  const [detail, setDetail] = useState<string | null>(null);

  const monday = picked ?? mondayOf(today);
  const isCurrent = monday === mondayOf(today);
  const future = monday > today;

  if (!data) return <Screen title="Semaine" subtitle="Chargement…" />;

  const run = async (fn: () => Promise<unknown>) => {
    await fn();
    await reload();
  };

  const grid = weekGrid(data, monday, today);
  const findings = weekFindings(data, monday, today);
  const bars = weekBars(data, monday, newId);

  return (
    <Screen
      // Titre court (il tient entre les deux flèches sur petit écran) ; la précision passe dans le sous-titre.
      title={isCurrent ? 'Cette semaine' : 'Semaine'}
      subtitle={`${short(monday)} – ${short(addDays(monday, 6))}${relative(monday, mondayOf(today))}`}
      left={<IconButton label="Semaine précédente" glyph="‹" onPress={() => setPicked(addDays(monday, -7))} />}
      right={<IconButton label="Semaine suivante" glyph="›" onPress={() => setPicked(addDays(monday, 7))} />}>
      {!isCurrent ? (
        <View style={{ alignItems: 'center' }}>
          <TextButton label="Revenir à cette semaine" onPress={() => setPicked(null)} />
        </View>
      ) : null}

      <Card>
        <View style={styles.row}>
          <View style={styles.labelCol} />
          {grid.map((d, i) => (
            <View key={d.day} style={styles.headCell}>
              <Text style={[styles.headLetter, { color: d.isToday ? c.accent : c.textSecondary }]}>{DAY_LETTERS[i]}</Text>
              <Text style={[styles.headNum, { color: d.isToday ? c.accent : c.text, fontWeight: d.isToday ? '800' : '500' }]}>{Number(d.day.slice(8))}</Text>
            </View>
          ))}
        </View>
        {ROWS.map((r) => (
          <View key={r.key} style={styles.row}>
            <Text style={[styles.rowLabel, { color: c.textSecondary }]} numberOfLines={2}>
              {r.label}
            </Text>
            {grid.map((d) => {
              const v = r.cell(d, c.accent);
              return (
                <Pressable
                  key={d.day}
                  onPress={() => setDetail(d.day)}
                  accessibilityRole="button"
                  accessibilityLabel={`${r.label}, ${longDay(d.day)} : ${v ? v.spoken : 'non rempli'}. Ouvrir le détail du jour`}
                  style={({ pressed }) => [styles.cellHit, pressed && { opacity: 0.6 }]}>
                  {v ? (
                    <View style={[styles.cell, { borderColor: d.isToday ? c.accent : 'transparent' }]}>
                      <View style={[StyleSheet.absoluteFill, { backgroundColor: v.bg, opacity: v.opacity ?? 1, borderRadius: 7 }]} />
                      <Text style={[styles.cellText, { color: (v.opacity ?? 1) < 0.5 ? c.text : ON_COLOR }]} numberOfLines={1}>
                        {v.text}
                      </Text>
                    </View>
                  ) : (
                    <View style={[styles.cell, styles.empty, { borderColor: d.isToday ? c.accent : c.faint, opacity: d.future ? 0.45 : 1 }]} />
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
        <View style={styles.legend}>
          <Muted>Difficile</Muted>
          {MoodColors.map((col) => (
            <View key={col} style={[styles.swatch, { backgroundColor: col }]} />
          ))}
          <Muted>Bien</Muted>
        </View>
        <Muted>Touche une case pour voir le détail du jour.</Muted>
      </Card>

      <Card title="Ce que la semaine montre">
        {findings.length ? (
          findings.map((f) => (
            <Pressable
              key={`${f.day}-${f.text}`}
              onPress={() => setDetail(f.day)}
              accessibilityRole="button"
              accessibilityLabel={`${longDay(f.day)} : ${f.text}. Ouvrir le détail du jour`}
              style={({ pressed }) => [styles.finding, pressed && { opacity: 0.6 }]}>
              <View style={[styles.dayTag, { borderColor: MoodColors[f.level] }]}>
                <LevelDot level={f.level} size={7} />
                <Text style={[styles.dayTagText, { color: c.text }]}>{dayTag(f.day)}</Text>
              </View>
              <Text style={[styles.findingText, { color: c.text }]}>{f.text}</Text>
            </Pressable>
          ))
        ) : (
          <Muted>{future ? 'Semaine à venir.' : 'Rien de marquant pour l’instant. Note ta nuit, ton énergie et ton humeur : les liens entre elles apparaîtront ici.'}</Muted>
        )}
      </Card>

      <Card title="Objectifs de la semaine" right={<TextButton label="Tous ›" onPress={() => router.navigate('/objectifs')} accessibilityLabel="Tous les objectifs" />}>
        {!bars.length ? <Muted>Aucun objectif pour cette semaine. Séances, habitudes et objectifs se fixent dans le planning et dans « Tous les objectifs ».</Muted> : null}
        {bars.map((b) => {
          const pct = b.target ? Math.min(100, Math.round((b.done / b.target) * 100)) : 0;
          return (
            <View key={b.label} style={styles.goal} accessibilityLabel={`${b.label} : ${b.done} sur ${b.target}`}>
              <View style={styles.goalTop}>
                <Text style={[styles.goalTitle, { color: c.text }]}>{b.label}</Text>
                <Text style={[styles.goalNums, { color: b.done >= b.target ? c.accent : c.textSecondary }]}>{`${b.done}/${b.target}`}</Text>
              </View>
              <View style={[styles.progress, { backgroundColor: c.goalSoft }]}>
                <View style={{ width: `${pct}%` as `${number}%`, height: '100%', backgroundColor: c.goal, borderRadius: 4 }} />
              </View>
              {b.hint ? <Muted>{b.hint}</Muted> : null}
            </View>
          );
        })}
      </Card>

      <ReviewCard
        weekStart={monday}
        review={data.reviews[monday]}
        previous={data.reviews[addDays(monday, -7)]}
        future={future}
        onSave={(f) => run(() => saveReview(db, monday, f))}
      />

      <DayDetailSheet data={data} day={detail} questions={questions} onClose={() => setDetail(null)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  labelCol: { width: 62 },
  rowLabel: { width: 62, fontSize: 11, lineHeight: 13 },
  headCell: { flex: 1, alignItems: 'center', paddingBottom: 2 },
  headLetter: { fontSize: 11, fontWeight: '600' },
  headNum: { fontSize: 13, fontVariant: ['tabular-nums'] },
  cellHit: { flex: 1, paddingVertical: 2 },
  cell: { height: 30, borderRadius: 7, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  empty: { borderStyle: 'dashed' },
  cellText: { fontSize: 10, fontWeight: '700', fontVariant: ['tabular-nums'], letterSpacing: -0.3 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: Spacing.one },
  swatch: { width: 18, height: 8, borderRadius: 3 },
  finding: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two, paddingVertical: 2 },
  dayTag: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  dayTagText: { fontSize: 12, fontWeight: '600' },
  findingText: { flex: 1, fontSize: 14, lineHeight: 20, paddingTop: 1 },
  goal: { gap: 6, paddingVertical: Spacing.one },
  goalTop: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  goalTitle: { fontSize: 15, fontWeight: '500', flexShrink: 1 },
  goalNums: { fontSize: 13, fontVariant: ['tabular-nums'], fontWeight: '600' },
  progress: { height: 8, borderRadius: 4, overflow: 'hidden' },
});
