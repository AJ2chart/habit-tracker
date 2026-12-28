import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { AddSession } from '@/components/session/add-session';
import { abandonPanel, DraftSession } from '@/components/session/draft-session';
import { BarButton, PlanPage } from '@/components/session/plan-page';
import { StartPanel } from '@/components/session/start-panel';
import { UndoBar, type Undo } from '@/components/undo-bar';
import { Display } from '@/constants/theme';
import { importPlan } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import {
  buildNewPlan,
  clampWeeks,
  daysLabel,
  editEntry,
  EMPTY_WEEK,
  lastPlan,
  newPlanName,
  newPlanStart,
  overlapNote,
  placeSession,
  plural,
  removeEntry,
  sameEntries,
  typicalWeek,
  usualHour,
  weekdayLabel,
  type Data,
  type NewEntry,
  type NewWeek,
} from '@/logic';
import { requestReminderPermission } from '@/notifications/reminders';

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/seances'));
const DEFAULT_WEEKS = 4;

/** Nouveau programme (lot 57c) : reprendre le dernier, importer, ou composer sa semaine, répétée à l'identique. */
export default function NewPlanScreen() {
  const { data } = useAppData();
  if (!data) return <PlanPage label="Nouveau programme" onBack={leave} />;
  return <NewPlan data={data} />;
}

type Step = { at: 'depart' } | { at: 'semaine' } | { at: 'ajout'; weekday: number } | { at: 'seance'; entry: NewEntry };

function NewPlan({ data }: { data: Data }) {
  const { db, today, reload } = useAppData();
  const { height } = useWindowDimensions();
  const c = useTheme();
  const [step, setStep] = useState<Step>({ at: 'depart' });
  const [week, setWeek] = useState<NewWeek>(EMPTY_WEEK);
  /** Semaine de départ : la quitter sans y avoir touché ne demande rien */
  const [base, setBase] = useState<NewWeek>(EMPTY_WEEK);
  /** Nom repris du dernier programme ; null : « Programme du 4 janvier » */
  const [name, setName] = useState<string | null>(null);
  const [weeks, setWeeks] = useState(DEFAULT_WEEKS);
  const [first, setFirst] = useState(() => newPlanStart(data, today));
  const [starting, setStarting] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** Programmes connus en partant importer : au retour, le nouveau s'ouvre */
  const [known, setKnown] = useState<string[] | null>(null);

  const last = lastPlan(data, today);
  const hour = usualHour(data, last);
  const created = week.sessions.flatMap((s) => s.drafts);

  const begin = (w: NewWeek, from: string | null, count: number) => {
    setWeek(w);
    setBase(w);
    setName(from);
    setWeeks(clampWeeks(count));
    setFirst(newPlanStart(data, today));
    setStep({ at: 'semaine' });
  };
  const update = (w: NewWeek) => {
    setUndo(null);
    setWeek(w);
    setStep({ at: 'semaine' });
  };
  const back = () => {
    if (step.at === 'depart') return leave();
    if (step.at !== 'semaine') return setStep({ at: 'semaine' });
    const quit = () => {
      setUndo(null);
      setStep({ at: 'depart' });
    };
    if (week === base || (!week.entries.length && !base.entries.length)) return quit();
    setPanel(abandonPanel('Abandonner ce programme\u00a0?', 'La semaine que tu composes ne sera pas gardée.', quit));
  };

  const focused = useIsFocused();
  const own = step.at === 'depart' || step.at === 'semaine';
  useEffect(() => {
    // Les autres étapes gèrent elles-mêmes le retour d'Android.
    if (!focused || !own) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  });
  const imported = focused && known ? data.imports.find((p) => !p.removed && !known.includes(p.id))?.id : undefined;
  useEffect(() => {
    if (imported) router.replace({ pathname: '/programme-semaine', params: { plan: imported } });
  }, [imported]);
  const clearUndo = useCallback(() => setUndo(null), []);

  const create = async () => {
    if (busy) return;
    const r = buildNewPlan(week, weeks, name ?? newPlanName(first.start));
    if (!r.ok) return setError(r.error);
    setBusy(true);
    setError('');
    try {
      if (week.entries.some((e) => e.hour)) await requestReminderPermission();
      const plan = await importPlan(db, r.program, first.start);
      await reload();
      setStarting(false);
      router.replace({ pathname: '/programme-semaine', params: { plan } });
    } catch {
      setError('Le programme n’a pas pu être créé. Rien n’a été ajouté.');
      setBusy(false);
    }
  };

  if (step.at === 'ajout')
    return (
      <AddSession
        data={data}
        today={today}
        label="Ta semaine"
        day={weekdayLabel(step.weekday)}
        when={weekdayLabel(step.weekday)}
        others={week.sessions.map((s) => s.name)}
        taken={week.sessions.map((s) => s.name)}
        created={created}
        hour={hour}
        onBack={back}
        onSame={(n) => update(placeSession(week, step.weekday, week.sessions.find((s) => s.name === n)!, week.entries.find((e) => e.name === n)?.hour ?? hour))}
        onDone={(n, drafts, h) => update(placeSession(week, step.weekday, { name: n, drafts }, h))}
      />
    );
  if (step.at === 'seance') {
    const { entry } = step;
    const session = week.sessions.find((s) => s.name === entry.name)!;
    return (
      <DraftSession
        data={data}
        today={today}
        name={session.name}
        from={session.from}
        when={daysLabel(sameEntries(week, entry))}
        initial={session.drafts}
        created={created}
        hour={entry.hour}
        suggested={hour}
        action="Enregistrer"
        onBack={back}
        onSave={(drafts, h) => update(editEntry(week, entry, drafts, h))}
        onRemove={() => {
          const before = week;
          update(removeEntry(week, entry));
          setUndo({ text: `${entry.name} supprimée`, undo: async () => setWeek(before) });
        }}
      />
    );
  }

  if (step.at === 'depart') {
    const start = (icon: LineIconName, label: string, hint: string, onPress: () => void) => (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [styles.start, { minHeight: Math.min(124, Math.max(92, height * 0.15)) }, pressed && { opacity: 0.6 }]}>
        <LineIcon name={icon} size={26} color={c.textSecondary} />
        <View style={styles.texts}>
          <Text style={[styles.startName, { color: c.text }]}>{label}</Text>
          <Text style={[styles.line, { color: c.textSecondary }]}>{hint}</Text>
        </View>
      </Pressable>
    );
    return (
      <PlanPage
        key="depart"
        label="Séances"
        onBack={back}
        // Bilans, modèles et exercices, jusqu'au lot 57e : sans programme, il n'y a pas d'autre chemin vers eux.
        right={<BarButton icon="menu" label="Tous les programmes" onPress={() => router.push('/programmes')} />}
        title="Nouveau programme"
        sub="Tu pars de quoi ?">
        <View style={styles.starts}>
          {last ? start('refaire', 'Mon dernier programme', `${last.name}, ${plural(last.weeks, 'semaine')}. Tes charges à jour`, () => begin(typicalWeek(data, last, today), last.name, last.weeks)) : null}
          {start('importer', 'Importer un programme', 'Texte de Claude', () => {
            setKnown(data.imports.map((p) => p.id));
            router.push('/import-programme');
          })}
          {start('plus', 'De zéro', 'Tu composes ta semaine', () => begin(EMPTY_WEEK, null, DEFAULT_WEEKS))}
        </View>
      </PlanPage>
    );
  }

  const n = week.entries.length;
  const rowHeight = Math.min(84, Math.max(62, (height - 330) / 7));
  return (
    <View style={styles.flex}>
      <PlanPage
        key="semaine"
        label="Nouveau programme"
        onBack={back}
        title="Ta semaine"
        sub={n ? plural(n, 'séance') : 'Touche un jour pour ajouter une séance.'}
        notice={
          undo ? (
            <UndoBar
              item={undo}
              onDone={clearUndo}
              onUndo={() => {
                setUndo(null);
                void undo.undo();
              }}
            />
          ) : null
        }
        footer={{
          label: 'Continuer',
          disabled: !n,
          onPress: () => {
            setUndo(null);
            setError('');
            setStarting(true);
          },
        }}>
        <View style={styles.days}>
          {Array.from({ length: 7 }, (_, weekday) => {
            const day = weekdayLabel(weekday);
            const list = week.entries.filter((e) => e.weekday === weekday);
            const short = (dim: boolean) => <Text style={[styles.day, { color: dim ? c.off : c.textSecondary }]}>{`${day.slice(0, 3)}.`}</Text>;
            if (!list.length)
              return (
                <Pressable
                  key={weekday}
                  onPress={() => {
                    setUndo(null);
                    setStep({ at: 'ajout', weekday });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`${day}, ajouter une séance`}
                  style={({ pressed }) => [styles.row, { minHeight: rowHeight }, pressed && { opacity: 0.6 }]}>
                  {short(true)}
                  <Text style={[styles.name, styles.texts, { color: c.off }]}>Repos</Text>
                  <LineIcon name="plus" size={22} color={c.off} />
                </Pressable>
              );
            return list.map((entry, i) => (
              <Pressable
                key={`${weekday}-${i}`}
                onPress={() => {
                  setUndo(null);
                  setStep({ at: 'seance', entry });
                }}
                accessibilityRole="button"
                accessibilityLabel={`${entry.name}, ${day}${entry.hour ? ` à ${entry.hour}` : ''}`}
                style={({ pressed }) => [styles.row, { minHeight: rowHeight }, pressed && { opacity: 0.6 }]}>
                {i ? <View style={styles.day} /> : short(false)}
                <View style={styles.texts}>
                  <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
                    {entry.name}
                  </Text>
                  <Text style={[styles.line, { color: c.textSecondary }]}>{plural(week.sessions.find((s) => s.name === entry.name)?.drafts.length ?? 0, 'exercice')}</Text>
                </View>
                {entry.hour ? <Text style={[styles.hour, { color: c.textSecondary }]}>{entry.hour}</Text> : null}
              </Pressable>
            ));
          })}
        </View>
      </PlanPage>
      <StartPanel
        visible={starting}
        start={first.start}
        min={first.min}
        weeks={weeks}
        perWeek={n}
        note={overlapNote(data, first.start, weeks, today)}
        error={error}
        busy={busy}
        onStart={(start) => setFirst({ ...first, start })}
        onWeeks={setWeeks}
        onClose={() => setStarting(false)}
        onCreate={() => void create()}
      />
      <ActionPanel panel={panel} onClose={() => setPanel(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  starts: { marginTop: 20 },
  start: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  startName: { fontSize: 18, lineHeight: 24 },
  days: { marginTop: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  day: { width: 40, textAlign: 'center', fontSize: 14, lineHeight: 18 },
  texts: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 22 },
  line: { fontSize: 14, lineHeight: 19, marginTop: 1 },
  hour: { fontFamily: Display.medium, fontVariant: ['tabular-nums'], fontSize: 15 },
});
