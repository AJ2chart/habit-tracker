import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionPanel, askPlanLoss, type Panel } from '@/components/action-panel';
import { LineIcon } from '@/components/line-icon';
import { ExerciseChoice, type Picked } from '@/components/session/exercise-choice';
import { ExerciseList, type RowDraft } from '@/components/session/exercise-list';
import { PlanPage } from '@/components/session/plan-page';
import { SessionWhen } from '@/components/session/session-when';
import { Muted } from '@/components/ui';
import { savePlanSessionEdit, updateSlotBlock } from '@/db/actions';
import { newId } from '@/db/repo';
import { useAppData } from '@/hooks/use-app-data';
import { removeOnReturn } from '@/hooks/use-block-editor';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  apartLabel,
  byHand,
  changedBeyondSets,
  checkProgramDraft,
  comingLoad,
  comingSessions,
  draftChanged,
  formatDayShort,
  inPlan,
  isDeloadSession,
  lastTime,
  lightDraft,
  lightLabel,
  moveDays,
  moveItem,
  otherHourLabel,
  planProgram,
  plural,
  sameHour,
  sessionDrafts,
  sessionExerciseType,
  sessionStarted,
  setsChanged,
  slotHour,
  slotNote,
  slotRecords,
  timeAt,
  weekdayName,
  type Data,
  type Program,
  type Slot,
} from '@/logic';

/** Durée de « Enregistré » avant que le bouton propose de commencer */
const SAVED_MS = 2000;

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/seances'));

/** Une séance du programme (lot 57a) : ses exercices, réglés sur place. `enCours` : ouverte depuis la séance en train de se faire. */
export default function PlanSessionScreen() {
  const { slot: slotId, enCours } = useLocalSearchParams<{ slot?: string; enCours?: string }>();
  const { data } = useAppData();
  const slot = data ? Object.values(data.slots).flat().find((s) => s.id === slotId) : undefined;
  const program = data && slot ? planProgram(data, slot) : undefined;
  if (!data) return <PlanPage label="Séance" onBack={leave} />;
  if (!slot || !program)
    return (
      <PlanPage label="Séance" onBack={leave}>
        <Muted>Cette séance n’est plus dans le programme.</Muted>
      </PlanPage>
    );
  return <SessionEditor key={slot.id} data={data} slot={slot} program={program} running={!!enCours} />;
}

function SessionEditor({ data, slot, program, running }: { data: Data; slot: Slot; program: Program; running: boolean }) {
  const { db, today, reload } = useAppData();
  const c = useTheme();
  /** Semaine allégée (lot 57f) : les séries affichées sont celles à faire, et ne se règlent que pour cette séance. */
  const light = isDeloadSession(slot, program);
  const [start, setStart] = useState(() => sessionDrafts(program, isDeloadSession(slot, program)));
  const [rows, setRows] = useState<RowDraft[]>(() => start.map((d) => ({ key: newId(), d })));
  /** Jour et heure (lot 57b), dépliés sous le titre */
  const [date, setDate] = useState(slot.date);
  const [hour, setHour] = useState(slotHour(slot));
  const [whenOpen, setWhenOpen] = useState(false);
  /** Exercice déplié */
  const [open, setOpen] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  /** Exercices choisis dans « Ajouter un exercice » ; null : la liste est fermée */
  const [picks, setPicks] = useState<Picked[] | null>(null);
  /** De retour de l'ajout : la page s'ouvre sur ce qui vient d'arriver */
  const [added, setAdded] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** « Enregistré » reste un instant, sans agir : un second toucher ne lance pas la séance. */
  const [justSaved, setJustSaved] = useState(false);
  /** Nombre d'enregistrements : on reste sur la séance, repartie de ce qui vient d'être écrit */
  const [saves, setSaves] = useState(0);
  useOnChange(saves, () => {
    if (!saves) return;
    const list = sessionDrafts(program, light);
    setStart(list);
    setJustSaved(true);
    setRows((old) => old.map((x, i) => ({ ...x, d: list[i] ?? x.d })));
  });

  useEffect(() => {
    if (!saves) return;
    const t = setTimeout(() => setJustSaved(false), SAVED_MS);
    return () => clearTimeout(t);
  }, [saves]);

  const drafts = rows.map((r) => r.d);
  const listChanged = draftChanged(start, drafts);
  /** Ce que « Toutes » peut changer dans la liste */
  const sharedChanged = light ? changedBeyondSets(start, drafts) : listChanged;
  const hourChanged = hour !== slotHour(slot);
  const moved = date !== slot.date;
  const dirty = listChanged || hourChanged || moved;
  // Commencée, ou sa semaine est finie : le jour et l'heure ne se règlent plus ici.
  const canMove = !running && !sessionStarted(data, slot) && moveDays(slot, today).some((d) => d.open);
  const change = (next: RowDraft[]) => {
    setError('');
    setRows(next);
  };

  const abandon = (yes: () => void) => {
    Keyboard.dismiss();
    setPanel({
      title: 'Abandonner les modifications\u00a0?',
      note: 'Ce qui a changé ne sera pas enregistré.',
      actions: [
        { label: 'Abandonner', spoken: 'Abandonner', onPress: yes },
        { label: 'Continuer', spoken: 'Continuer' },
      ],
    });
  };
  const closePicks = () => {
    setAdded(true);
    setPicks(null);
  };
  const back = () => {
    if (picks) return picks.length ? abandon(closePicks) : closePicks();
    if (dirty) return abandon(leave);
    leave();
  };

  // Retour d'Android : ferme l'ajout, replie l'exercice ouvert, puis quitte (avec la question si quelque chose a changé).
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!picks && open) setOpen(null);
      else if (!picks && whenOpen) setWhenOpen(false);
      else back();
      return true;
    });
    return () => sub.remove();
  });

  /** Séances à venir que « Toutes » changerait : pour l'heure seule, celles qui avaient la même. */
  const concerned = () => {
    const coming = comingSessions(data, slot, today);
    const hours = sameHour(coming.all, slot);
    return { ...coming, hours, all: sharedChanged ? coming.all : hours };
  };

  const write = async (all: boolean) => {
    const r = checkProgramDraft({ name: program.name, exercises: drafts });
    if (!r.ok) return setError(r.error);
    if (busy) return;
    setBusy(true);
    try {
      await savePlanSessionEdit(db, slot.id, today, {
        exercises: listChanged ? { name: program.name, list: r.value.exercises, all: all && sharedChanged } : undefined,
        times: hourChanged ? (all ? concerned().hours : [slot]).map((s) => timeAt(s, hour)) : undefined,
        date: moved ? date : undefined,
      });
      await reload();
      // Pendant la séance, on revient à la série en cours ; sinon on reste ici pour continuer à régler.
      if (running) return leave();
      setSaves((n) => n + 1);
    } catch {
      setError('La séance n’a pas pu être enregistrée. Réessaie.');
    }
    setBusy(false);
  };
  const save = () => {
    Keyboard.dismiss();
    const r = checkProgramDraft({ name: program.name, exercises: drafts });
    if (!r.ok) return setError(r.error);
    const coming = concerned();
    const n = coming.all.length;
    // Seul le jour change, ou les séries d'une séance allégée, ou une seule séance concernée : rien à demander.
    if ((!sharedChanged && !hourChanged) || n < 2) return void write(false);
    const others = hourChanged ? comingSessions(data, slot, today).all.length - coming.hours.length : 0;
    setPanel({
      title: 'Tu changes quoi ?',
      note: [light && setsChanged(start, drafts) ? 'Semaine allégée : le nombre de séries ne change que pour celle-ci.' : '', coming.apart ? apartLabel(coming.apart) : '', others ? otherHourLabel(others) : '', moved ? 'Le jour ne change que pour celle-ci.' : ''].filter(Boolean).join(' ') || undefined,
      actions: [
        { label: 'Juste celle-ci', spoken: 'Juste celle-ci', hint: formatDayShort(date, true), onPress: () => void write(false) },
        { label: `Toutes les ${coming.name} à venir`, spoken: `Toutes les ${coming.name} à venir, ${plural(n, 'séance')}`, hint: plural(n, 'séance'), onPress: () => void write(true) },
      ],
    });
  };

  // À faire : le jour même, le bouton du bas la lance dès que tout est enregistré. Un autre jour, ses séries seraient
  // notées à ce jour-là : « Faire maintenant » la passe d'abord à aujourd'hui.
  const todo = !running && !slot.done && !sessionStarted(data, slot) && rows.length > 0;
  const canStart = todo && !dirty && !justSaved && slot.date === today;
  const go = () => router.replace({ pathname: '/seance', params: { slot: slot.id } });
  const doNow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await updateSlotBlock(db, slot.id, { date: today });
      await reload();
      go();
    } catch {
      setError('La séance n’a pas pu être passée à aujourd’hui. Réessaie.');
      setBusy(false);
    }
  };
  const footer = canStart
    ? { label: 'Commencer la séance', onPress: go }
    : {
        label: moved && !listChanged && !hourChanged ? `Déplacer à ${weekdayName(date)}` : saves && !dirty ? 'Enregistré' : 'Enregistrer',
        onPress: save,
        disabled: !dirty || !rows.length || busy,
      };
  const note = slotNote(data, slot);

  // Gardées d'un affichage à l'autre : le glisser en cours en dépend.
  const move = useCallback((from: number, to: number) => {
    setError('');
    setRows((list) => moveItem(list, from, to));
  }, []);

  const questions = <ActionPanel panel={panel} onClose={() => setPanel(null)} />;

  if (picks) {
    const kind = sessionExerciseType(data, slot.title, drafts);
    return (
      <View style={styles.flex}>
        <ExerciseChoice
          data={data}
          session={slot.title}
          type={kind.type}
          sure={kind.sure}
          present={drafts}
          picks={picks}
          onPicks={setPicks}
          onBack={back}
          onAdd={() => {
            const fresh = picks.map((p) => ({ ...p, d: light ? lightDraft(p.d) : p.d, key: newId() }));
            change([...rows, ...fresh]);
            // Un seul exercice, ou un exercice créé : ses réglages s'ouvrent tout de suite.
            setOpen((fresh.length === 1 ? fresh[0] : fresh.find((r) => r.fresh))?.key ?? null);
            closePicks();
          }}
        />
        {questions}
      </View>
    );
  }

  return (
    <View style={styles.flex}>
      <PlanPage
        key="seance"
        label="Séance"
        onBack={back}
        title={slot.title}
        locked={dragging}
        atEnd={added}
        footer={footer}>
        <SessionWhen
          data={data}
          slot={slot}
          today={today}
          date={date}
          hour={hour}
          open={whenOpen}
          onToggle={
            canMove
              ? () => {
                  Keyboard.dismiss();
                  setOpen(null);
                  setWhenOpen(!whenOpen);
                }
              : undefined
          }
          onDate={(d) => {
            setError('');
            setDate(d);
          }}
          onHour={(h) => {
            setError('');
            setHour(h);
          }}
        />
        {light ? <Text style={[styles.light, { color: c.textSecondary }]}>{lightLabel(drafts.some(byHand))}</Text> : null}
        {note ? <Text style={[styles.light, { color: c.text }]}>{note}</Text> : null}
        <ExerciseList
          rows={rows}
          open={open}
          onOpen={(key) => {
            setWhenOpen(false);
            setOpen(key);
          }}
          onRows={change}
          onMove={move}
          onDragChange={setDragging}
          onAdd={() => setPicks([])}
          lastOf={(d) => lastTime(data, slot, d)}
          loadOf={(d) => comingLoad(data, slot, d)}
        />
        {error ? (
          <Text style={[styles.error, { color: c.miss }]} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        {todo && !dirty && slot.date !== today ? (
          <Pressable onPress={() => void doNow()} accessibilityRole="button" style={({ pressed }) => [styles.add, pressed && { opacity: 0.6 }]}>
            <LineIcon name="haltere" size={20} color={c.text} />
            <Text style={[styles.name, { color: c.text }]}>Faire maintenant</Text>
          </Pressable>
        ) : null}
        {/* La séance en cours s'annule depuis son propre menu. */}
        {running ? null : (
          <Pressable
            onPress={() => {
              const go = () => {
                removeOnReturn(slot);
                leave();
              };
              // Déjà notée : la question des séries, au retour, prévient aussi pour le programme.
              const r = slotRecords(data, slot.id);
              if (r.sets || r.workout || !inPlan(data, slot)) return go();
              Keyboard.dismiss();
              setPanel(askPlanLoss(slot.title, go));
            }}
            accessibilityRole="button"
            style={({ pressed }) => [styles.remove, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.name, { color: c.miss }]}>Supprimer la séance</Text>
          </Pressable>
        )}
      </PlanPage>
      {questions}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  light: { fontSize: 14, lineHeight: 20, marginTop: 4, marginBottom: 4 },
  name: { flexShrink: 1, minWidth: 0, fontSize: 16, lineHeight: 22 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, alignSelf: 'stretch' },
  error: { fontSize: 14, lineHeight: 20, marginTop: 8 },
  remove: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start', marginTop: 20 },
});
