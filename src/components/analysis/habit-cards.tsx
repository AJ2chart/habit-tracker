import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DashedLine, fr1, ValueLine } from '@/components/analysis/compare';
import { LineIcon } from '@/components/line-icon';
import { Button, Muted } from '@/components/ui';
import { Display, MoodTextColors, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { FACTOR_MIN_DAYS, formatDayShort, habitTrend, missingLine, MOOD_MIN_WITHOUT, plural, ROUTINE_ID, type CauseLine, type HabitCauses, type HabitStats, type HabitTrend, type HabitWeek, type RoutineStats } from '@/logic';

/** Hauteur d'un jour dans les barres : 7 jours = toute la hauteur. */
const DAY_H = 16;
/** Colonnes au moins (vides à gauche) : une habitude toute récente n'a pas une barre large comme l'écran. */
const MIN_COLUMNS = 5;

/** Partie du détail d'une habitude (lot 49b) : un titre discret, sans carte (maquette). */
function Section({ title, children }: { title: string; children: ReactNode }) {
  const c = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: c.textSecondary }]}>{title}</Text>
      {children}
    </View>
  );
}

function useTrendColor() {
  const c = useTheme();
  return (t: HabitTrend) => (t === 'en hausse' ? MoodTextColors[4] : t === 'en baisse' ? MoodTextColors[0] : c.textSecondary);
}

/** Barre d'une semaine : jaune si l'objectif est atteint, grise sinon. */
function Bar({ week, dayHeight }: { week: HabitWeek; dayHeight: number }) {
  const c = useTheme();
  return (
    <View
      style={{
        width: '100%',
        height: Math.max(2, week.count * dayHeight),
        borderRadius: 2,
        backgroundColor: week.reached ? c.accent : c.textSecondary,
        opacity: week.reached ? 1 : 0.5,
      }}
    />
  );
}

/** Faits, échecs, pas notés (lot 45b2) : une barre partagée et les trois nombres. */
export function HabitDays({ stats }: { stats: HabitStats }) {
  const c = useTheme();
  const { held, failed } = stats;
  const unknown = stats.total - held - failed;
  const parts = [
    { key: 'faits', n: held, text: plural(held, 'fait'), bar: c.accent, color: c.text },
    { key: 'echecs', n: failed, text: plural(failed, 'échec'), bar: c.miss, color: failed ? c.miss : c.textSecondary },
    { key: 'pas-notes', n: unknown, text: plural(unknown, 'pas noté', 'pas notés'), bar: c.faint, color: c.textSecondary },
  ];
  return (
    <View style={styles.days}>
      <View style={styles.mix} testID="jours-notes">
        {parts.map((p) => (p.n ? <View key={p.key} style={[styles.mixPart, { flex: p.n, backgroundColor: p.bar }]} /> : null))}
      </View>
      <View style={styles.legend}>
        {parts.map((p) => (
          <Text key={p.key} style={[styles.legendText, { color: p.color }]}>
            {p.text}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** 30 derniers jours : jours tenus en grand, échecs, pas notés, et la tendance en clair. */
export function HabitHeld({ stats }: { stats: HabitStats }) {
  const c = useTheme();
  const trendColor = useTrendColor();
  const trend = habitTrend(stats);
  const unknown = stats.total - stats.held - stats.failed;
  return (
    <View style={styles.section}>
      <Text style={[styles.big, { color: c.text }]}>{plural(stats.held, 'jour')}</Text>
      <Text style={[styles.heldText, { color: c.textSecondary }]}>
        {`sur ${stats.total}, `}
        <Text style={{ color: stats.failed ? c.miss : c.textSecondary }}>{plural(stats.failed, 'échec')}</Text>
        {`, ${plural(unknown, 'pas noté', 'pas notés')}`}
      </Text>
      {trend ? (
        <Muted>
          <Text style={{ color: trendColor(trend) }}>{trend.charAt(0).toUpperCase() + trend.slice(1)}</Text>
          {`\u00a0: les 2 dernières semaines complètes, comparées à celles d’avant.`}
        </Muted>
      ) : (
        <Muted>La tendance apparaît après 3 semaines complètes.</Muted>
      )}
    </View>
  );
}

/** Une cause : son nombre d'échecs, celui de la période d'avant, une barre ; « Réglée ? » si elle a disparu (jamais sans `onSettle`). */
export function CauseItem({ cause, max, onSettle }: { cause: CauseLine; max: number; onSettle?: (id: string) => void }) {
  const c = useTheme();
  const before = cause.previous == null ? '' : `${cause.previous} avant`;
  return (
    <View style={styles.cause}>
      <View
        accessible
        accessibilityLabel={`Cause ${cause.name}${cause.settled ? ', réglée' : ''} : ${plural(cause.count, 'échec')}${before && `, ${before}`}`}
        style={{ gap: 4 }}>
        <View style={styles.causeLine}>
          <Text style={[styles.causeName, { color: cause.settled ? c.textSecondary : c.text }]}>{cause.name}</Text>
          <Text style={[styles.causeCount, { color: cause.settled ? c.textSecondary : c.text }]}>{String(cause.count)}</Text>
          {before ? <Text style={[styles.facts, { color: c.textSecondary }]}>{before}</Text> : null}
          {cause.settled ? <LineIcon name="coche" size={16} color={c.textSecondary} /> : null}
        </View>
        {cause.count && !cause.settled ? <View style={[styles.causeBar, { width: `${(cause.count / max) * 100}%`, backgroundColor: c.miss }]} /> : null}
      </View>
      {cause.askAfter && onSettle ? (
        <View style={styles.ask}>
          <Text style={[styles.askText, { color: c.textSecondary }]}>{`Plus notée depuis ${plural(cause.askAfter, 'jour')}.`}</Text>
          <Button label={'Réglée\u00a0?'} accessibilityLabel={`${cause.name} : réglée ?`} variant="ghost" onPress={() => onSettle(cause.id)} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Cause principale des échecs ; toucher montre toutes les causes (lot 45b2), les réglées en gris. Dépliée d'office s'il
 * y a une question « Réglée ? » : cachée, personne n'y répondrait.
 */
export function HabitCausesSection({ causes, onSettle }: { causes: HabitCauses; onSettle: (id: string) => void }) {
  const c = useTheme();
  const { lines, comparedOn } = causes;
  // Choisi à l'ouverture seulement : répondre « Réglée » ne replie pas la liste sous le doigt.
  const [open, setOpen] = useState(() => lines.some((x) => x.askAfter));
  const max = Math.max(1, ...lines.filter((x) => !x.settled).map((x) => x.count));
  const main = lines.find((x) => !x.settled && x.count);
  if (!lines.length)
    return (
      <Section title="Causes des échecs">
        <Muted>Aucune cause notée. Choisis-en une dans le journal du soir, sous chaque échec.</Muted>
      </Section>
    );
  const value = main ? `${main.name}, ${main.count} fois` : 'aucune sur 30 jours';
  return (
    <View style={styles.section}>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        accessibilityLabel={`Cause principale : ${value}. ${open ? 'Replier' : 'Voir toutes les causes'}`}
        style={({ pressed }) => [styles.main, pressed && { opacity: 0.6 }]}>
        <Text style={[styles.sectionTitle, { color: c.textSecondary }]}>Cause principale</Text>
        <Text style={[styles.mainValue, { color: c.text }]}>{value}</Text>
        <LineIcon name={open ? 'haut' : 'bas'} size={18} color={c.textSecondary} />
      </Pressable>
      {open ? lines.map((x) => <CauseItem key={x.id} cause={x} max={max} onSettle={onSettle} />) : null}
      {open && comparedOn ? <Muted>{`Comparaison avec la période d’avant à partir du ${formatDayShort(comparedOn)}`}</Muted> : null}
    </View>
  );
}

/** Une barre par semaine avec son nombre, ligne pointillée à l'objectif hebdomadaire. */
export function HabitWeeksSection({ stats }: { stats: HabitStats }) {
  const c = useTheme();
  const { weeks, habit } = stats;
  const empty = Math.max(0, MIN_COLUMNS - weeks.length);
  return (
    <Section title={`Par semaine, objectif ${habit.perWeek}`}>
      <View>
        <View style={styles.bars}>
          {Array.from({ length: empty }, (_, i) => (
            <View key={`vide${i}`} style={styles.col} />
          ))}
          {weeks.map((w) => (
            <View
              key={w.week}
              accessible
              accessibilityLabel={`Semaine du ${formatDayShort(w.week)}${w.current ? ', en cours' : ''} : ${plural(w.count, 'jour')} sur ${habit.perWeek}`}
              style={styles.col}>
              <Text style={[styles.count, { color: c.text }]}>{String(w.count)}</Text>
              <Bar week={w} dayHeight={DAY_H} />
            </View>
          ))}
        </View>
        <DashedLine bottom={habit.perWeek * DAY_H} testID="objectif" />
      </View>
      <View style={styles.between}>
        <Muted>{empty ? '' : `Sem. du ${formatDayShort(weeks[0].week)}`}</Muted>
        <Muted>en cours</Muted>
      </View>
      <Muted>{`Pointillés : ton objectif actuel, ${plural(habit.perWeek, 'jour')} par semaine. En jaune, les semaines où il est atteint.`}</Muted>
    </Section>
  );
}

/** Humeur du soir moyenne les jours faits et les jours d'échec noté ; un jour pas noté ne compte d'aucun côté. */
export function HabitMoodSection({ stats }: { stats: HabitStats }) {
  const m = stats.mood;
  const routine = stats.habit.id === ROUTINE_ID;
  return (
    <Section title="Humeur du soir">
      {m ? (
        <>
          <ValueLine label={`${routine ? 'Jours avec' : 'Faite'} (${plural(m.withDays, 'jour')})`} value={`${fr1(m.withAvg)}/5`} />
          <ValueLine label={`${routine ? 'Jours sans' : 'Échec'} (${plural(m.withoutDays, 'jour')})`} value={`${fr1(m.withoutAvg)}/5`} />
          <Muted>Un lien, pas forcément une cause.</Muted>
        </>
      ) : (
        <Muted>{`Pas encore assez de soirs notés pour comparer\u00a0: il en faut ${FACTOR_MIN_DAYS} avec ${routine ? 'la routine' : 'l’habitude faite'} et ${MOOD_MIN_WITHOUT} ${routine ? 'sans' : 'avec un échec noté'}.`}</Muted>
      )}
    </Section>
  );
}

/** Routine du matin (lot 44a) : l'étape la plus souvent sautée. Un constat, jamais une question. */
export function RoutineSkippedSection({ routine }: { routine: RoutineStats }) {
  const m = routine.mostSkipped;
  return (
    <Section title="Étape la plus souvent sautée">
      {m ? (
        <ValueLine label={m.label} value={`${m.skipped} fois sur ${m.days}`} />
      ) : (
        <Muted>{routine.known >= FACTOR_MIN_DAYS ? 'Aucune étape sautée sur la période.' : `Pas encore assez de matins\u00a0: il en faut ${FACTOR_MIN_DAYS}.`}</Muted>
      )}
    </Section>
  );
}

/** Routine tenue après une nuit de 6 h ou plus, et après une nuit plus courte. */
export function RoutineNightSection({ routine }: { routine: RoutineStats }) {
  const n = routine.byNight;
  return (
    <Section title="Après une nuit courte">
      {n.ready ? (
        <>
          <ValueLine label="Nuits de 6 h ou plus" value={`tenue ${n.a.value} fois sur ${n.a.days}`} />
          <ValueLine label="Moins de 6 h" value={`tenue ${n.b.value} fois sur ${n.b.days}`} />
          <Muted>Un lien, pas forcément une cause.</Muted>
        </>
      ) : (
        <Muted>{missingLine(n.missing, 'matin', ['après une nuit de 6 h ou plus', 'après une nuit de moins de 6 h'])}</Muted>
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  sectionTitle: { fontSize: 14, lineHeight: 20 },
  facts: { fontSize: 13, fontVariant: ['tabular-nums'] },
  big: { fontFamily: Display.medium, fontSize: 34, lineHeight: 40 },
  heldText: { fontSize: 15, lineHeight: 20 },
  main: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 44 },
  mainValue: { flex: 1, minWidth: 0, textAlign: 'right', fontSize: 15 },
  days: { gap: 8 },
  mix: { flexDirection: 'row', gap: 3, height: 12 },
  mixPart: { minWidth: 4, borderRadius: 4 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: Spacing.two },
  legendText: { fontSize: 14, fontVariant: ['tabular-nums'] },
  cause: { gap: 4 },
  causeLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  causeName: { flex: 1, minWidth: 0, fontSize: 15 },
  causeCount: { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  causeBar: { height: 8, borderRadius: 4 },
  ask: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  askText: { flex: 1, minWidth: 0, fontSize: 13 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 7 * DAY_H + 18 },
  col: { flex: 1, minWidth: 0, alignItems: 'center' },
  count: { fontSize: 12, lineHeight: 16, fontVariant: ['tabular-nums'] },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: Spacing.two },
});
