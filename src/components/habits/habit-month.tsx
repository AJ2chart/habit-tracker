import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { longDay } from '@/components/day/day-detail';
import { LineIcon } from '@/components/line-icon';
import { CauseRow } from '@/components/today/cause-row';
import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { plural, type Cause, type DayKey, type DayMark, type FailReason, type HabitState, type MarkedDay, type RoutineSkips } from '@/logic';

import { DAY_LETTERS, SPOKEN } from './week-grid';

/** Calendrier du mois : ✓, ✕, chiffre pas noté, chiffre éteint. Les jours vides à compléter sont entourés. */
export function MonthGrid({ blanks, days, canFill, chosen, onChoose }: { blanks: number; days: MarkedDay[]; canFill: (day: DayKey) => boolean; chosen: DayKey | null; onChoose: (day: DayKey | null) => void }) {
  const c = useTheme();
  const inside = (d: MarkedDay) =>
    d.mark === 'fait' ? (
      <LineIcon name="coche" size={19} color={c.text} />
    ) : d.mark === 'echec' ? (
      <LineIcon name="croix" size={18} color={c.miss} />
    ) : (
      <Text style={[styles.number, { color: d.mark === 'vide' ? c.textSecondary : c.off }]}>{String(Number(d.day.slice(8)))}</Text>
    );
  return (
    <View>
      <View style={styles.row}>
        {DAY_LETTERS.map((l, i) => (
          <Text key={i} style={[styles.letter, { color: c.textSecondary }]}>
            {l}
          </Text>
        ))}
      </View>
      {/* Une rangée par semaine : des cases en pour-cent qui passent seules à la ligne n'en laissent que 6 sur Android (arrondi). */}
      {Array.from({ length: Math.ceil((blanks + days.length) / 7) }, (_, week) => (
        <View key={week} style={styles.row}>
          {Array.from({ length: 7 }, (_, i) => {
            const d = days[week * 7 + i - blanks];
            if (!d) return <View key={i} style={styles.cell} />;
            const label = `${longDay(d.day)} : ${SPOKEN[d.mark]}`;
            if (!canFill(d.day))
              return (
                <View key={i} accessible accessibilityLabel={label} style={styles.cell}>
                  {inside(d)}
                </View>
              );
            const on = d.day === chosen;
            return (
              <Pressable key={i} onPress={() => onChoose(on ? null : d.day)} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }} aria-selected={on} style={({ pressed }) => [styles.cell, pressed && styles.pressed]}>
                <View style={[styles.round, { borderColor: on ? c.text : d.mark === 'vide' ? '#8D897F' : 'transparent' }]}>{inside(d)}</View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

/** Jour choisi : ✓ et ✕, et les causes du journal du soir sous un échec ; un second appui efface. */
export function DayEditor({
  day,
  mark,
  name,
  causes,
  picked,
  onState,
  onPick,
  onAdd,
  onSettle,
}: {
  day: DayKey;
  mark: DayMark;
  name: string;
  causes: Cause[];
  picked: string[];
  onState: (s: HabitState) => void;
  onPick: (id: string, on: boolean) => void;
  onAdd: (text: string) => void;
  onSettle: (id: string) => void;
}) {
  const c = useTheme();
  const names = causes.filter((x) => picked.includes(x.id)).map((x) => x.name);
  const choice = (state: 'fait' | 'echec') => {
    const on = mark === state;
    return (
      <Pressable
        onPress={() => onState(on ? null : state)}
        accessibilityRole="button"
        accessibilityLabel={state === 'fait' ? 'Fait' : 'Échec'}
        accessibilityState={{ selected: on }}
        aria-selected={on}
        style={({ pressed }) => [styles.choice, on && { backgroundColor: state === 'fait' ? c.accent : c.miss }, pressed && styles.pressed]}>
        <LineIcon name={state === 'fait' ? 'coche' : 'croix'} size={22} color={on ? c.onAccent : c.textSecondary} />
      </Pressable>
    );
  };
  return (
    <View>
      <View style={styles.edit}>
        <View style={styles.flex}>
          <Text style={[styles.day, { color: c.text }]}>{longDay(day)}</Text>
          <Text style={[styles.state, { color: c.textSecondary }]}>{[SPOKEN[mark], ...(mark === 'echec' ? names : [])].join(', ')}</Text>
        </View>
        {choice('fait')}
        {choice('echec')}
      </View>
      {mark === 'echec' ? <CauseRow flush name={name} causes={causes} picked={picked} onPick={onPick} onAdd={onAdd} onSettle={onSettle} /> : null}
    </View>
  );
}

/** « 3 jours entourés à compléter. Touche-les. » */
export function FillHint({ days }: { days: number }) {
  const c = useTheme();
  if (!days) return null;
  return <Text style={[styles.hint, { color: c.text }]}>{`${plural(days, 'jour entouré', 'jours entourés')} à compléter. Touche-${days > 1 ? 'les' : 'le'}.`}</Text>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const c = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: c.textSecondary }]}>{title}</Text>
      {children}
    </View>
  );
}

/** Causes des échecs du mois, la plus fréquente en premier ; « Réglée ? » sous une cause disparue. */
export function WhySection({ reasons, monthText, onSettle }: { reasons: FailReason[]; monthText: string; onSettle: (id: string) => void }) {
  const c = useTheme();
  const max = Math.max(1, ...reasons.map((x) => x.count));
  // Barres alignées : la colonne des noms prend la place du plus long, sans dépasser la moitié.
  const wide = Math.max(...reasons.map((x) => x.name.length)) > 12;
  return (
    <Section title="Pourquoi tu échoues">
      {reasons.some((x) => x.count) ? null : <Text style={[styles.plain, { color: c.text }]}>{`Aucun échec noté ${monthText}.`}</Text>}
      {reasons.map((x) => (
        <View key={x.id ?? 'sans'}>
          {x.count ? (
            <View accessible accessibilityLabel={`${x.name} : ${plural(x.count, 'échec')}`} style={styles.cause}>
              <Text style={[styles.causeName, { width: wide ? '56%' : 88, color: x.settled || !x.id ? c.textSecondary : c.text }]}>{x.name}</Text>
              <View style={styles.flex}>
                <View style={[styles.causeBar, { width: `${(x.count / max) * 100}%`, backgroundColor: x.settled || !x.id ? c.faint : c.miss }]} />
              </View>
              <Text style={[styles.causeCount, { color: c.text }]}>{String(x.count)}</Text>
            </View>
          ) : null}
          {x.askAfter && x.id ? (
            <View style={styles.ask}>
              <Text style={[styles.askText, { color: c.textSecondary }]}>{`${x.name}, absente depuis ${plural(x.askAfter, 'jour')}`}</Text>
              <Pressable onPress={() => onSettle(x.id!)} accessibilityRole="button" accessibilityLabel={`${x.name} : réglée ?`} style={({ pressed }) => [styles.settle, pressed && styles.pressed]}>
                <Text style={[styles.plain, { color: c.text }]}>{'Réglée\u00a0?'}</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ))}
    </Section>
  );
}

/** Routine du matin : l'étape la plus souvent sautée du mois. */
export function SkippedSection({ skips, monthText }: { skips: RoutineSkips; monthText: string }) {
  const c = useTheme();
  const { top, known, held } = skips;
  return (
    <Section title="Ce que tu sautes le plus">
      {top ? (
        <View style={styles.skipped}>
          <Text style={[styles.plain, styles.flex, { color: c.text }]}>{top.label}</Text>
          <Text style={[styles.causeCount, { color: c.text }]}>{`${top.skipped} fois sur ${top.days}`}</Text>
        </View>
      ) : (
        <Text style={[styles.plain, { color: c.text }]}>{known ? `Rien\u00a0: ${plural(held, 'routine')} sur ${known} ${known > 1 ? 'complètes' : 'complète'}.` : `Pas encore de routine finie ${monthText}.`}</Text>
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row' },
  letter: { flex: 1, textAlign: 'center', fontSize: 14, lineHeight: 20 },
  cell: { flex: 1, height: 44, alignItems: 'center', justifyContent: 'center' },
  round: { width: 36, height: 36, borderRadius: 18, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  number: { fontFamily: Display.regular, fontSize: 15, lineHeight: 20 },
  edit: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 56, marginTop: 6 },
  day: { fontSize: 16, lineHeight: 22 },
  state: { fontSize: 14, lineHeight: 20 },
  choice: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  hint: { fontSize: 15, lineHeight: 21, marginTop: 8 },
  section: { marginTop: 14, gap: 4 },
  sectionTitle: { fontSize: 15, lineHeight: 21 },
  plain: { fontSize: 15, lineHeight: 21 },
  cause: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 32 },
  causeName: { fontSize: 15, lineHeight: 20 },
  causeBar: { height: 10, borderRadius: 4 },
  causeCount: { minWidth: 24, textAlign: 'right', fontFamily: Display.medium, fontSize: 15 },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  askText: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20 },
  settle: { minHeight: 44, justifyContent: 'center' },
  skipped: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 32 },
});
