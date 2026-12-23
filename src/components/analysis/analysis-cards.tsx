import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

import { LevelDot, longDay } from '@/components/day/day-detail';
import { Card, Muted, TextButton } from '@/components/ui';
import { MoodColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  compactDuration,
  formatDuration,
  fromKey,
  glanceIndex,
  plural,
  signed,
  sleepLevel,
  FACTOR_MIN_DAYS,
  type CommonPoint,
  type GlancePoint,
  type HardDay,
  type MoodFactor,
  type Period,
  type SportStats,
} from '@/logic';

/** Vert des écarts positifs, rouge des négatifs (extrémités de la palette de l'humeur). */
const UP = MoodColors[4];
const DOWN = MoodColors[0];
/** Couleur de la courbe du sommeil (distincte de la palette de l'humeur). */
const SLEEP_LINE = '#7A9CF0';

const shortDay = (k: string) => {
  const s = fromKey(k).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const fr1 = (n: number) => n.toFixed(1).replace('.', ',');

/** Étiquette d'un jour, bordée de la couleur de son humeur ; touchée, ouvre le détail du jour. */
function DayChip({ day, level, onOpen }: { day: string; level: number | null; onOpen: (k: string) => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={() => onOpen(day)}
      accessibilityRole="button"
      accessibilityLabel={`${longDay(day)}. Ouvrir le détail du jour`}
      style={({ pressed }) => [styles.dayChip, { borderColor: level != null ? MoodColors[level] : c.line }, pressed && { opacity: 0.6 }]}>
      <LevelDot level={level} size={7} />
      <Text style={[styles.dayChipText, { color: c.text }]}>{shortDay(day)}</Text>
    </Pressable>
  );
}

// ——— Ce qui pèse sur tes journées ———

/** Écart moyen de l'humeur du soir par facteur, en barres divergentes ; toucher un facteur liste ses jours. */
export function FactorsCard({ factors, moodOf, onOpen }: { factors: MoodFactor[]; moodOf: (k: string) => number | null; onOpen: (k: string) => void }) {
  const c = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  const max = Math.max(1, ...factors.map((f) => Math.abs(f.delta)));
  return (
    <Card title="Ce qui pèse sur tes journées">
      {factors.length ? (
        <Muted>Humeur du soir les jours avec chaque élément, comparée aux autres jours (en points sur 5). Un lien, pas forcément une cause.</Muted>
      ) : (
        <Muted>{`Pas encore assez de jours notés. Un élément (séance, nuit courte, #étiquette, habitude) apparaît ici dès ${FACTOR_MIN_DAYS} jours avec lui et une humeur du soir notée.`}</Muted>
      )}
      {factors.map((f) => {
        const pct = (Math.abs(f.delta) / max) * 50;
        const color = f.delta > 0 ? UP : DOWN;
        const expanded = open === f.key;
        return (
          <View key={f.key} style={{ gap: 6 }}>
            <Pressable
              onPress={() => setOpen(expanded ? null : f.key)}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              aria-expanded={expanded}
              accessibilityLabel={`${f.label} : ${signed(f.delta)} sur l'humeur du soir, ${plural(f.days.length, 'jour')}. ${expanded ? 'Masquer' : 'Voir'} les jours`}
              style={({ pressed }) => [{ gap: 4 }, pressed && { opacity: 0.7 }]}>
              <View style={styles.factorHead}>
                <Text style={[styles.factorLabel, { color: c.text }]} numberOfLines={1}>
                  {f.label}
                </Text>
                <Text style={[styles.factorValue, { color }]}>{signed(f.delta)}</Text>
                <Text style={[styles.factorDays, { color: c.textSecondary }]}>{`${f.days.length} j ${expanded ? '▴' : '▾'}`}</Text>
              </View>
              <View style={[styles.divTrack, { backgroundColor: c.backgroundSelected }]}>
                <View style={[styles.divAxis, { backgroundColor: c.textSecondary }]} />
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    borderRadius: 3,
                    backgroundColor: color,
                    width: `${pct}%` as `${number}%`,
                    ...(f.delta > 0 ? { left: '50%' } : { right: '50%' }),
                  }}
                />
              </View>
            </Pressable>
            {expanded ? (
              <View style={styles.chips}>
                {f.days.map((k) => (
                  <DayChip key={k} day={k} level={moodOf(k)} onOpen={onOpen} />
                ))}
              </View>
            ) : null}
          </View>
        );
      })}
      {factors.length ? (
        <View style={styles.divLegend}>
          <Text style={[styles.legendText, { color: DOWN }]}>◂ humeur plus basse</Text>
          <Text style={[styles.legendText, { color: UP }]}>humeur plus haute ▸</Text>
        </View>
      ) : null}
    </Card>
  );
}

// ——— Jours difficiles ———

/** Ce qui revient au moins un jour difficile sur deux : « Nuit de moins de 6 h · 3 sur 4 ». */
export function CommonPointsCard({ points }: { points: CommonPoint[] }) {
  const c = useTheme();
  return (
    <Card title="Points communs de tes jours difficiles">
      {points.map((p) => (
        <View key={p.label} style={styles.common}>
          <Text style={[styles.commonLabel, { color: c.text }]}>{p.label}</Text>
          <Text style={[styles.commonCount, { color: c.text }]}>{`${p.count} sur ${p.total}`}</Text>
        </View>
      ))}
      <Muted>
        {points.length
          ? 'Ce qui revient au moins un jour sur deux, veille comprise pour les étiquettes. Une nuit non notée ne compte pas.'
          : 'Rien ne revient au moins un jour sur deux sur la période.'}
      </Muted>
    </Card>
  );
}

/** Jours d'humeur ≤ 2, avec la nuit, les séances sautées, les étiquettes de la veille et du jour, et un extrait de la note du soir. */
export function HardDaysCard({ days, onOpen }: { days: HardDay[]; onOpen: (k: string) => void }) {
  const c = useTheme();
  return (
    <Card title="Jours difficiles" right={days.length ? <Muted>{plural(days.length, 'jour')}</Muted> : undefined}>
      {!days.length ? <Muted>Aucun jour difficile (humeur du soir à 1 ou 2 sur 5) sur la période.</Muted> : null}
      {days.slice(0, 8).map((d) => {
        const facts: string[] = [];
        if (d.sleepMin != null) facts.push(`Nuit ${compactDuration(d.sleepMin)}`);
        if (d.skippedBefore) facts.push(`${plural(d.skippedBefore, 'séance sautée', 'séances sautées')} la veille`);
        if (d.skipped) facts.push(`${plural(d.skipped, 'séance sautée', 'séances sautées')} ce jour`);
        return (
          <Pressable
            key={d.day}
            onPress={() => onOpen(d.day)}
            accessibilityRole="button"
            accessibilityLabel={`Jour difficile, ${longDay(d.day)}. Ouvrir le détail du jour`}
            style={({ pressed }) => [styles.hard, { borderTopColor: c.line }, pressed && { opacity: 0.6 }]}>
            <View style={styles.hardHead}>
              <LevelDot level={d.mood} size={9} />
              <Text style={[styles.hardDate, { color: c.text }]}>{shortDay(d.day)}</Text>
              <Text style={[styles.hardMood, { color: MoodColors[d.mood] }]}>{`${d.mood + 1}/5`}</Text>
              {d.sleepMin != null ? <LevelDot level={sleepLevel(d.sleepMin)} size={7} /> : null}
            </View>
            {facts.length ? <Muted>{facts.join(' · ')}</Muted> : <Muted>Nuit non notée, aucune séance sautée</Muted>}
            {d.tagsBefore.length ? <Muted>{`Veille : ${d.tagsBefore.map((t) => `#${t}`).join(' ')}`}</Muted> : null}
            {d.tags.length ? <Muted>{`Ce jour : ${d.tags.map((t) => `#${t}`).join(' ')}`}</Muted> : null}
            {d.note ? (
              <Text style={[styles.hardNote, { color: c.text }]} numberOfLines={2}>
                {d.note}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
      {days.length > 8 ? <Muted>{`Et ${plural(days.length - 8, 'autre jour', 'autres jours')} : filtre « Jours difficiles » du Journal.`}</Muted> : null}
    </Card>
  );
}

// ——— 30 jours en un coup d'œil ———

export const CHART_H = 96;
/** Position verticale (0 en bas, 1 en haut) : humeur 1 à 5, sommeil de 4 h à 10 h. */
const moodY = (m: number) => m / 4;
const sleepY = (min: number) => Math.max(0, Math.min(1, (min - 240) / 360));

/** Courbe faite de segments (des Views inclinées) : pas de dépendance de dessin. Une valeur absente coupe la courbe. */
export function Curve({ values, width, color }: { values: (number | null)[]; width: number; color: string }) {
  const n = values.length;
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * width : width / 2);
  const y = (v: number) => CHART_H - v * CHART_H;
  const parts: React.ReactNode[] = [];
  values.forEach((v, i) => {
    if (v == null) return;
    const next = values[i + 1];
    if (next != null && i + 1 < n) {
      const x1 = x(i);
      const y1 = y(v);
      const dx = x(i + 1) - x1;
      const dy = y(next) - y1;
      const len = Math.sqrt(dx * dx + dy * dy);
      parts.push(
        <View
          key={`s${i}`}
          style={{
            position: 'absolute',
            left: x1 + dx / 2 - len / 2,
            top: y1 + dy / 2 - 1,
            width: len,
            height: 2,
            borderRadius: 1,
            backgroundColor: color,
            transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
          }}
        />,
      );
    }
    parts.push(<View key={`p${i}`} style={{ position: 'absolute', left: x(i) - 2.5, top: y(v) - 2.5, width: 5, height: 5, borderRadius: 3, backgroundColor: color }} />);
  });
  return <>{parts}</>;
}

/** Humeur et sommeil des 30 derniers jours, bande des séances, curseur à glisser (ou toucher) pour lire un jour. */
export function GlanceCard({ points, onOpen }: { points: GlancePoint[]; onOpen: (k: string) => void }) {
  const c = useTheme();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(points.length - 1);
  const i = Math.min(index, points.length - 1);
  const p = points[i];
  const pick = (x: number) => width && setIndex(glanceIndex(points.length, x / width));
  // Glisser à l'horizontale déplace le curseur ; un glisser vertical laisse défiler l'écran. Un toucher place le curseur.
  // Exclusive : un glisser relâché ne compte pas en plus comme un toucher.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-6, 6])
    .failOffsetY([-14, 14])
    .onUpdate((e) => pick(e.x));
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => pick(e.x));
  const gesture = Gesture.Exclusive(pan, tap);
  const any = points.some((q) => q.mood != null || q.sleepMin != null || q.sport);

  const facts = [
    p.mood != null ? `Humeur ${p.mood + 1}/5` : 'Humeur non notée',
    p.sleepMin != null ? `Nuit ${compactDuration(p.sleepMin)}` : 'Nuit non notée',
    ...(p.sport ? [p.sportMin ? `Séance ${compactDuration(p.sportMin)}` : 'Séance faite'] : []),
  ];

  return (
    <Card title="30 jours en un coup d’œil">
      {!any ? <Muted>Rien de noté ces 30 derniers jours : humeur du soir, nuit et séances s’afficheront ici.</Muted> : null}
      <Pressable
        onPress={() => onOpen(p.day)}
        accessibilityRole="button"
        accessibilityLabel={`${longDay(p.day)} : ${facts.join(', ')}. Ouvrir le détail du jour`}
        style={({ pressed }) => [styles.readout, { borderColor: c.line }, pressed && { opacity: 0.6 }]}>
        <Text style={[styles.readDate, { color: c.text }]}>{shortDay(p.day)}</Text>
        <Text style={[styles.readFacts, { color: c.textSecondary }]} numberOfLines={2}>
          {facts.join(' · ')}
        </Text>
        <Text style={{ color: c.textSecondary }}>›</Text>
      </Pressable>
      <GestureDetector gesture={gesture}>
        <View
          accessibilityLabel="Courbes de l'humeur et du sommeil. Glisse pour choisir un jour"
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ gap: 6 }}>
          <View style={{ height: CHART_H }}>
            {[0, 0.5, 1].map((g) => (
              <View key={g} style={[styles.grid, { top: CHART_H - g * CHART_H, backgroundColor: c.line }]} />
            ))}
            {width ? (
              <>
                <Curve values={points.map((q) => (q.sleepMin != null ? sleepY(q.sleepMin) : null))} width={width} color={SLEEP_LINE} />
                <Curve values={points.map((q) => (q.mood != null ? moodY(q.mood) : null))} width={width} color={UP} />
                <View style={[styles.cursor, { left: (points.length > 1 ? (i / (points.length - 1)) * width : width / 2) - 1, backgroundColor: c.accent }]} />
              </>
            ) : null}
          </View>
          <View style={styles.band}>
            {points.map((q) => (
              <View key={q.day} style={[styles.bandCell, { backgroundColor: q.sport ? c.accent : c.backgroundSelected }]} />
            ))}
          </View>
        </View>
      </GestureDetector>
      <View style={styles.curveLegend}>
        <View style={styles.legendItem}>
          <View style={[styles.legendLine, { backgroundColor: UP }]} />
          <Muted>Humeur</Muted>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendLine, { backgroundColor: SLEEP_LINE }]} />
          <Muted>Sommeil (4 h → 10 h)</Muted>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendSquare, { backgroundColor: c.accent }]} />
          <Muted>Séance</Muted>
        </View>
      </View>
    </Card>
  );
}

// ——— Sport ———

/** Exercices montrés avant « Tous les exercices ». */
const TOP_EXERCISES = 5;

/** Séances (et écart avec la période d'avant), progression par exercice, volume par semaine, énergie du lendemain. */
export function SportCard({ stats, period }: { stats: SportStats; period: Period }) {
  const c = useTheme();
  const [all, setAll] = useState(false);
  const shown = all ? stats.exercises : stats.exercises.slice(0, TOP_EXERCISES);
  const diff = stats.sessions - stats.previous;
  const maxWeek = Math.max(1, ...stats.weeks.map((w) => w.sessions));
  return (
    <Card title="Sport">
      <View style={styles.sportTop}>
        <Text style={[styles.big, { color: c.text }]}>{String(stats.sessions)}</Text>
        <View style={{ flex: 1 }}>
          <Text style={[styles.sportLabel, { color: c.text }]}>{stats.sessions > 1 ? 'séances' : 'séance'}</Text>
          <Muted>
            {`${diff === 0 ? 'Autant que' : diff > 0 ? `${diff} de plus que` : `${-diff} de moins que`} la période précédente${stats.totalMin ? ` · ${formatDuration(stats.totalMin)} au total` : ''}`}
          </Muted>
        </View>
      </View>
      {!stats.sessions ? <Muted>Aucune séance enregistrée sur la période.</Muted> : null}

      {stats.weeks.length > 1 ? (
        <>
          <Text style={[styles.kicker, { color: c.textSecondary }]}>SÉANCES PAR SEMAINE</Text>
          <View style={styles.weekBars}>
            {stats.weeks.map((w) => (
              <View key={w.week} style={styles.weekCol} accessibilityLabel={`Semaine du ${shortDay(w.week)} : ${plural(w.sessions, 'séance')}`}>
                <Text style={[styles.weekNum, { color: c.textSecondary }]}>{w.sessions ? String(w.sessions) : ''}</Text>
                <View style={[styles.weekTrack, { backgroundColor: c.backgroundSelected }]}>
                  <View style={{ height: `${Math.round((w.sessions / maxWeek) * 100)}%` as `${number}%`, backgroundColor: c.accent, borderRadius: 3 }} />
                </View>
              </View>
            ))}
          </View>
        </>
      ) : null}

      {stats.exercises.length ? (
        <>
          <Text style={[styles.kicker, { color: c.textSecondary }]}>PROGRESSION</Text>
          {shown.map((e) => (
            <Pressable
              key={e.typeId}
              onPress={() => router.push({ pathname: '/analyse-exercice', params: { exercice: e.typeId, periode: period } })}
              accessibilityRole="button"
              accessibilityLabel={`${e.name} : ${e.line}${e.delta ? `, ${e.delta.text}` : ''}, ${plural(e.times, 'séance')}. Voir le détail`}
              style={({ pressed }) => [styles.trend, pressed && { opacity: 0.6 }]}>
              <View style={styles.exo}>
                <Text style={[styles.exoName, { color: c.text }]} numberOfLines={1}>
                  {e.name}
                </Text>
                <Text style={[styles.exoTimes, { color: c.textSecondary }]}>{`×${e.times} ›`}</Text>
              </View>
              <View style={styles.trendFacts}>
                <Text style={[styles.trendLine, { color: c.textSecondary }]}>{e.line}</Text>
                {e.delta ? (
                  <Text style={[styles.exoNums, { color: e.delta.trend > 0 ? UP : e.delta.trend < 0 ? DOWN : c.textSecondary }]}>{e.delta.text}</Text>
                ) : null}
              </View>
            </Pressable>
          ))}
          {stats.exercises.length > TOP_EXERCISES ? (
            <TextButton label={all ? 'Les plus fréquents' : `Tous les exercices (${stats.exercises.length})`} onPress={() => setAll(!all)} />
          ) : null}
        </>
      ) : null}

      {stats.practices.length ? (
        <>
          <Text style={[styles.kicker, { color: c.textSecondary }]}>PRATIQUES CHRONOMÉTRÉES</Text>
          {stats.practices.map((p) => (
            <View key={p.typeId} style={styles.exo}>
              <Text style={[styles.exoName, { color: c.text }]} numberOfLines={1}>
                {p.name}
              </Text>
              <Text style={[styles.exoNums, { color: c.textSecondary }]}>{formatDuration(Math.max(1, p.minutes))}</Text>
              <Text style={[styles.exoTimes, { color: c.textSecondary }]}>{`×${p.times}`}</Text>
            </View>
          ))}
        </>
      ) : null}

      {stats.nextDayEnergy ? (
        <Muted>
          {`Énergie du matin le lendemain d’une séance : ${fr1(stats.nextDayEnergy.after + 1)}/5, contre ${fr1(stats.nextDayEnergy.other + 1)}/5 les autres jours (${stats.nextDayEnergy.afterDays} et ${stats.nextDayEnergy.otherDays} matins).`}
        </Muted>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  dayChip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 4 },
  dayChipText: { fontSize: 12, fontWeight: '500' },
  factorHead: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two },
  factorLabel: { flex: 1, fontSize: 14, fontWeight: '500' },
  factorValue: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  factorDays: { fontSize: 12, fontVariant: ['tabular-nums'], minWidth: 38, textAlign: 'right' },
  divTrack: { height: 8, borderRadius: 4, overflow: 'hidden' },
  divAxis: { position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, opacity: 0.6 },
  divLegend: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  legendText: { fontSize: 11, fontWeight: '500' },
  hard: { gap: 2, paddingTop: Spacing.two, borderTopWidth: StyleSheet.hairlineWidth },
  hardNote: { fontSize: 14, lineHeight: 20, marginTop: 2 },
  common: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two },
  commonLabel: { flex: 1, fontSize: 14, fontWeight: '500' },
  commonCount: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  hardHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hardDate: { fontSize: 15, fontWeight: '600' },
  hardMood: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  readout: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  readDate: { fontSize: 13, fontWeight: '600' },
  readFacts: { flex: 1, fontSize: 13 },
  grid: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth },
  cursor: { position: 'absolute', top: -4, bottom: -4, width: 2, borderRadius: 1 },
  band: { flexDirection: 'row', gap: 1, height: 8 },
  bandCell: { flex: 1, borderRadius: 2 },
  curveLegend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendLine: { width: 14, height: 2, borderRadius: 1 },
  legendSquare: { width: 8, height: 8, borderRadius: 2 },
  sportTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  big: { fontSize: 32, fontWeight: '600', fontVariant: ['tabular-nums'] },
  sportLabel: { fontSize: 15, fontWeight: '600' },
  kicker: { fontSize: 11, fontWeight: '500', letterSpacing: 1.4, marginTop: Spacing.one },
  weekBars: { flexDirection: 'row', gap: 4, height: 64, alignItems: 'flex-end' },
  weekCol: { flex: 1, alignItems: 'center', gap: 2, height: '100%' },
  weekNum: { fontSize: 10, fontVariant: ['tabular-nums'] },
  weekTrack: { flex: 1, width: '100%', borderRadius: 3, justifyContent: 'flex-end', overflow: 'hidden' },
  exo: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.two },
  trend: { gap: 2, minHeight: 44, justifyContent: 'center' },
  trendFacts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: Spacing.two },
  trendLine: { fontSize: 13, fontVariant: ['tabular-nums'] },
  exoName: { flex: 1, fontSize: 14 },
  exoNums: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  exoTimes: { fontSize: 12, fontVariant: ['tabular-nums'], minWidth: 26, textAlign: 'right' },
});
