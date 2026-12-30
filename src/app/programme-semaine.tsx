import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { LineIcon } from '@/components/line-icon';
import { openSession } from '@/components/session/open-exercises';
import { BarButton, PlanPage } from '@/components/session/plan-page';
import { shareFile } from '@/components/session/share-file';
import { Muted } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { removePlan, setPlanDeload, updateSlotBlock } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useBlockEditor } from '@/hooks/use-block-editor';
import { useTheme } from '@/hooks/use-theme';
import { buildXlsx, currentPlanWeek, dayWord, longDay, otherPlans, partialLabel, plural, planSheetFileName, planUpcoming, planWeeks, planWorkbook, shortDay, weekDays, weekRange, XLSX_MIME, type Data, type Slot, type WeekDay, type WeekSessionState } from '@/logic';

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/seances'));

/**
 * « Programme » (lot 57a) : la semaine en cours, sept jours, une ligne par séance. Toucher une séance à venir la règle ;
 * une séance faite se relit et se corrige, une séance ratée se rattrape.
 */
export default function PlanWeekScreen() {
  const { plan: planId } = useLocalSearchParams<{ plan?: string }>();
  const { db, data, today, reload } = useAppData();
  const { height } = useWindowDimensions();
  const c = useTheme();
  const { setEditor, sheet, undoBar } = useBlockEditor({ tabs: false });
  /** Semaine choisie ; null = celle d'aujourd'hui */
  const [picked, setPicked] = useState<number | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const plan = data?.imports.find((p) => p.id === planId && !p.removed);
  if (!data) return <PlanPage label="Programme" onBack={leave} />;
  if (!plan)
    return (
      <PlanPage label="Programme" onBack={leave}>
        <Muted>Ce programme n’existe plus.</Muted>
      </PlanPage>
    );

  const weeks = planWeeks(data, plan, today);
  const week = weeks[Math.min(picked ?? currentPlanWeek(plan, weeks.length, today), weeks.length) - 1];
  // Les sept jours remplissent l'écran sans défiler sur un téléphone courant.
  const rowHeight = Math.min(84, Math.max(62, (height - 330) / 7));

  const go = (to: number) => {
    setPicked(to);
    setError('');
  };
  const doNow = async (s: Slot) => {
    await updateSlotBlock(db, s.id, { date: today });
    await reload();
    router.push({ pathname: '/seance', params: { slot: s.id } });
  };
  const press = (s: Slot, state: WeekSessionState) => {
    if (state === 'ratée')
      return setPanel({
        title: s.title,
        note: `${longDay(s.date)}, pas faite`,
        actions: [
          { icon: 'haltere', label: 'Faire maintenant', onPress: () => void doNow(s) },
          { icon: 'calendrier', label: 'Déplacer', opens: true, onPress: () => setEditor({ mode: 'edit', slot: s }) },
        ],
      });
    openSession(data, s);
  };
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await setPlanDeload(db, plan.id, week.week, !week.deload);
    } catch {
      setError('La semaine n’a pas pu être changée. Réessaie.');
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    setError('');
    try {
      await shareFile(buildXlsx(planWorkbook(data, plan)), planSheetFileName(plan), XLSX_MIME);
    } catch {
      setError('Le tableau n’a pas pu être créé ou partagé. Réessaie.');
    }
  };
  const retire = async () => {
    try {
      await removePlan(db, plan.id, today);
      // On quitte d'abord : relu ici, l'écran dirait que ce programme n'existe plus.
      if (upcoming) leave();
      else router.dismissTo('/programmes-finis'); // fini : son bilan, d'où l'on vient, n'existe plus
      await reload();
    } catch {
      setError('Le programme n’a pas pu être retiré. Réessaie.');
    }
  };
  /** Séances que « Retirer » enlève : la même règle que l'écriture */
  const upcoming = planUpcoming(data, plan.id, today).length;
  // Déjà créé pour la suite, ou commencé avant la fin de celui-ci : l'onglet Séances n'en montre qu'un.
  const others = otherPlans(data, plan.id, today);
  const menu: Panel = {
    title: plan.name,
    actions: [
      { icon: 'plus', label: 'Nouveau programme', spoken: 'Nouveau programme', onPress: () => router.push('/nouveau-programme') },
      ...others.map((p) => {
        const label = others.length > 1 ? p.name : p.start > today ? 'Prochain programme' : 'L’autre programme';
        return { icon: 'calendrier' as const, label, spoken: label, hint: p.start > today ? dayWord(p.start, today) : 'en cours', onPress: () => router.push({ pathname: '/programme-semaine', params: { plan: p.id } }) };
      }),
      { icon: 'drapeau', label: 'Programmes finis', spoken: 'Programmes finis', onPress: () => router.push('/programmes-finis') },
      { icon: 'exporter', label: 'Exporter en tableau Excel', spoken: 'Exporter en tableau Excel', onPress: () => void share() },
      { icon: 'liste', label: 'Mes séances', spoken: 'Mes séances', onPress: () => router.push('/mes-seances') },
      { icon: 'haltere', label: 'Mes exercices', spoken: 'Mes exercices', onPress: () => router.push('/mes-exercices') },
      {
        icon: 'poubelle',
        label: 'Retirer ce programme',
        spoken: 'Retirer ce programme',
        danger: true,
        ask: {
          title: 'Retirer ce programme\u00a0?',
          note: `${upcoming ? `${plural(upcoming, 'séance')} à venir en moins` : 'Aucune séance à venir'}. Celles déjà faites restent.`,
          actions: [
            { label: 'Garder', spoken: 'Garder le programme' },
            { label: 'Retirer', spoken: `Oui, retirer ${plan.name}`, danger: true, onPress: () => void retire() },
          ],
        },
      },
    ],
  };

  return (
    <View style={styles.flex}>
      <PlanPage
        label="Programme"
        onBack={leave}
        right={
          <>
            <BarButton icon="gauche" label="Semaine précédente" disabled={week.week <= 1} onPress={() => go(week.week - 1)} />
            <BarButton icon="droite" label="Semaine suivante" disabled={week.week >= weeks.length} onPress={() => go(week.week + 1)} />
            <BarButton icon="menu" label="Options du programme" onPress={() => setPanel(menu)} />
          </>
        }
        title={`Semaine ${week.week}`}
        faint={`sur ${weeks.length}`}
        sub={`${weekRange(week.monday)}, ${week.sessions.length ? plural(week.sessions.length, 'séance') : 'aucune séance'}`}>
        <View style={styles.days}>
          {weekDays(data, week, today).map((d) => (
            <DayRows key={d.date} data={data} day={d} today={today} minHeight={rowHeight} onPress={press} onAdd={() => router.push({ pathname: '/programme-ajout', params: { plan: plan.id, jour: d.date } })} />
          ))}
        </View>
        {week.past ? null : (
          <Pressable
            onPress={() => void toggle()}
            accessibilityRole="switch"
            accessibilityState={{ checked: week.deload }}
            aria-checked={week.deload}
            accessibilityLabel="Semaine allégée"
            style={({ pressed }) => [styles.light, { borderTopColor: c.line }, pressed && { opacity: 0.7 }]}>
            <View style={styles.texts}>
              <Text style={[styles.name, { color: c.text }]}>Semaine allégée</Text>
              <Text style={[styles.line, { color: c.textSecondary }]}>Une série de moins par exercice</Text>
            </View>
            {/* Blanc, pas jaune : le seul jaune de l'écran est aujourd'hui. */}
            <View style={[styles.track, { borderColor: week.deload ? c.text : c.off, backgroundColor: week.deload ? c.text : 'transparent' }]}>
              <View style={[styles.thumb, { backgroundColor: week.deload ? c.background : c.textSecondary, alignSelf: week.deload ? 'flex-end' : 'flex-start' }]} />
            </View>
          </Pressable>
        )}
        {error ? (
          <Text style={[styles.error, { color: c.miss }]} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </PlanPage>
      {sheet}
      <ActionPanel panel={panel} onClose={() => setPanel(null)} />
      {undoBar}
    </View>
  );
}

const SPOKEN: Record<WeekSessionState, string> = { faite: ', faite', ratée: ', pas faite', 'à venir': '' };

/** Un jour : ses séances, ou « Repos ». Le jour et la date ne sont écrits que sur la première ligne. */
function DayRows({ data, day, today, minHeight, onPress, onAdd }: { data: Data; day: WeekDay; today: string; minHeight: number; onPress: (s: Slot, state: WeekSessionState) => void; /** « + » d'un jour vide, aujourd'hui ou plus tard (lot 57c) */ onAdd: () => void }) {
  const c = useTheme();
  const now = day.date === today;
  const rest = day.sessions.length === 0;
  const date = (dim: boolean) => (
    <View style={styles.date}>
      <Text style={[styles.weekday, { color: now ? c.accent : dim ? c.off : c.textSecondary }]}>{shortDay(day.date)}</Text>
      <Text style={[styles.number, { color: now ? c.accent : dim ? c.off : c.text }]}>{Number(day.date.slice(8))}</Text>
    </View>
  );
  if (rest && day.date >= today)
    return (
      <Pressable onPress={onAdd} accessibilityRole="button" accessibilityLabel={`${longDay(day.date)}, ajouter une séance`} style={({ pressed }) => [styles.row, { minHeight }, pressed && { opacity: 0.6 }]}>
        {date(true)}
        <Text style={[styles.name, styles.texts, { color: c.off }]}>Repos</Text>
        <LineIcon name="plus" size={22} color={c.off} />
      </Pressable>
    );
  if (rest)
    return (
      <View style={[styles.row, { minHeight }]}>
        {date(true)}
        <Text style={[styles.name, styles.texts, { color: c.off }]}>Repos</Text>
      </View>
    );
  return day.sessions.map(({ slot, state, line }, i) => {
    const over = state !== 'à venir';
    const partial = partialLabel(data, slot);
    const soft = over ? c.off : c.textSecondary;
    return (
      <Pressable
        key={slot.id}
        onPress={() => onPress(slot, state)}
        accessibilityRole="button"
        accessibilityLabel={`${slot.title}, ${longDay(day.date)}${slot.start ? ` à ${slot.start}` : ''}${partial ? `, ${partial}` : SPOKEN[state]}`}
        style={({ pressed }) => [styles.row, { minHeight }, pressed && { opacity: 0.6 }]}>
        {i ? <View style={styles.date} /> : date(over)}
        <View style={styles.texts}>
          <Text style={[styles.name, { color: over ? c.off : c.text }]} numberOfLines={2}>
            {slot.title}
          </Text>
          <Text style={[styles.line, { color: soft }]}>{line}</Text>
        </View>
        {over ? (
          <LineIcon name={state === 'faite' ? 'coche' : 'pas-fait'} size={20} color={c.off} />
        ) : slot.start && !slot.untimed ? (
          <Text style={[styles.hour, { color: soft }]}>{slot.start}</Text>
        ) : null}
      </Pressable>
    );
  });
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  days: { marginTop: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  date: { width: 40, alignItems: 'center' },
  weekday: { fontSize: 14, lineHeight: 18 },
  number: { fontFamily: Display.medium, fontSize: 17, lineHeight: 21 },
  texts: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 22 },
  line: { fontSize: 14, lineHeight: 19 },
  hour: { fontFamily: Display.medium, fontVariant: ['tabular-nums'], fontSize: 15 },
  light: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 72, marginTop: 14, paddingTop: 10, borderTopWidth: 1 },
  track: { width: 46, height: 27, borderRadius: 14, borderWidth: 1.5, padding: 3 },
  thumb: { width: 18, height: 18, borderRadius: 9 },
  error: { fontSize: 14, lineHeight: 20, marginTop: Spacing.two },
});
