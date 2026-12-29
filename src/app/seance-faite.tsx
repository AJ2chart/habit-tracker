import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { abandonPanel } from '@/components/session/draft-session';
import { openExercises } from '@/components/session/open-exercises';
import { BarButton, PlanPage } from '@/components/session/plan-page';
import { PhraseField } from '@/components/session/retex';
import { Effort } from '@/components/session/session-end';
import { FixSheet, SetNumbers, type Fix } from '@/components/session/set-numbers';
import { Button, Muted, Sheet, Unfold } from '@/components/ui';
import { Display, Radius } from '@/constants/theme';
import { deleteSessionRecords, saveWorkoutEdit, skipSlot, WORKOUT_NOTE_MAX } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import {
  addedSet,
  canResume,
  dayTitle,
  doneLength,
  doneSets,
  doneSummary,
  inPlan,
  isWeighted,
  lastSets,
  PLAN_LOSS,
  plural,
  sessionHistory,
  setCells,
  setLabel,
  slotNote,
  stoppedLabel,
  wholeMinutes,
  workoutEdit,
  type Data,
  type HistoryItem,
  type Measure,
  type WorkoutEdit,
  unbroken,
} from '@/logic';

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/seances'));

/** Une séance faite (lot 65b2) : elle se relit en lignes, et chaque ligne touchée se corrige sur place. */
export default function DoneSessionScreen() {
  const { slot: slotId } = useLocalSearchParams<{ slot?: string }>();
  const { data } = useAppData();
  const slot = data ? sessionHistory(data).find((s) => s.id === slotId) : undefined;
  if (!data || !slot)
    return (
      <PlanPage label="Séance" onBack={leave}>
        {data ? <Muted>Cette séance n’est plus dans l’Historique.</Muted> : null}
      </PlanPage>
    );
  return <DoneSession key={slot.id} data={data} slot={slot} />;
}

function DoneSession({ data, slot }: { data: Data; slot: HistoryItem }) {
  const { db, today, reload } = useAppData();
  const c = useTheme();
  /** Rang de l'exercice déplié */
  const [open, setOpen] = useState<number | null>(null);
  const [fix, setFix] = useState<Fix | null>(null);
  const [feeling, setFeeling] = useState(false);
  /** Note en cours d'écriture ; null : la séance se lit */
  const [writing, setWriting] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const edit = workoutEdit(data, slot);
  const list = doneSets(data, slot);
  const typeIds = [...new Set(list.flatMap(({ exercise }) => exercise.measureTypeId ?? []))];
  const instruction = slotNote(data, slot);
  const length = doneLength(data, slot);
  const stopped = stoppedLabel(data, slot);
  /** Bloc supprimé avant le lot 65b2 : ses séries n'étaient plus reliées à elle, « pas fait » serait faux. */
  const loose = !!slot.removed && !edit.sets.length;

  const run = async (job: () => Promise<unknown>, failure = 'La séance n’a pas pu être corrigée. Réessaie.') => {
    if (busy) return false;
    setBusy(true);
    setError('');
    try {
      await job();
      await reload();
      return true;
    } catch {
      setError(failure);
      return false;
    } finally {
      setBusy(false);
    }
  };
  /** Une correction n'écrit que ce qu'elle change, le reste est repris tel qu'il est noté. */
  const save = (patch: Partial<WorkoutEdit>) => run(() => saveWorkoutEdit(db, slot, typeIds, { ...edit, ...patch }));

  const changed = writing != null && writing.trim() !== edit.note.trim();
  const closeNote = () => {
    Keyboard.dismiss();
    setError('');
    setWriting(null);
  };
  const back = () => {
    if (writing == null) return leave();
    if (!changed) return closeNote();
    Keyboard.dismiss();
    setPanel(abandonPanel('Abandonner les modifications\u00a0?', 'Ta note ne sera pas enregistrée.', closeNote));
  };
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  });
  const questions = <ActionPanel panel={panel} onClose={() => setPanel(null)} />;
  const alert = error ? (
    <Text style={[styles.error, { color: c.miss }]} accessibilityRole="alert">
      {error}
    </Text>
  ) : null;

  if (writing != null)
    return (
      <View style={styles.flex}>
        <PlanPage
          key="note"
          label={slot.title}
          onBack={back}
          title="Note de séance"
          footer={{
            label: 'Enregistrer',
            disabled: !changed || busy,
            onPress: () => {
              Keyboard.dismiss();
              void save({ note: writing }).then((ok) => ok && closeNote());
            },
          }}>
          <PhraseField text={writing} max={WORKOUT_NOTE_MAX} placeholder="Bien dormi ? Mal quelque part ?" what="la note" onChange={setWriting} />
          {alert}
        </PlanPage>
        {questions}
      </View>
    );

  const openSet = (m: Measure, set: number, { exercise }: (typeof list)[number]) => {
    setError('');
    setFix({ id: m.id, exercise, set, weighted: isWeighted(lastSets(data, slot, m.typeId), m.load || exercise.load), value: { value: m.value, load: m.load ?? 0, seconds: m.seconds ?? null } });
  };
  const drop = async () => {
    const ok = await run(async () => {
      await deleteSessionRecords(db, slot.id);
      if (!slot.removed) await skipSlot(db, slot);
    }, 'La séance n’a pas pu être supprimée. Réessaie.');
    if (ok) leave();
  };
  const sets = edit.sets.length;
  const menu: Panel = {
    title: slot.title,
    actions: [
      ...(list.length ? [{ icon: 'refaire' as const, label: 'Refaire cette séance', spoken: 'Refaire cette séance', onPress: () => router.push({ pathname: '/seance-libre', params: { refaire: slot.id } }) }] : []),
      ...(list.length && !slot.removed && !slot.routineStep ? [{ icon: 'liste' as const, label: 'Modifier les exercices', spoken: 'Modifier les exercices', onPress: () => openExercises(slot) }] : []),
      {
        icon: 'poubelle',
        label: 'Supprimer la séance',
        spoken: 'Supprimer la séance',
        danger: true,
        ask: {
          title: `Supprimer ${slot.title}\u00a0?`,
          note: `${sets ? `${plural(sets, 'série')} ${sets > 1 ? 'effacées' : 'effacée'}, pour de bon.` : 'Elle ne comptera plus dans l’Analyse.'}${!slot.removed && inPlan(data, slot) ? ` ${PLAN_LOSS}` : ''}`,
          actions: [
            { label: 'Garder', spoken: 'Garder la séance' },
            { label: 'Supprimer', spoken: `Oui, supprimer ${slot.title}`, danger: true, onPress: () => void drop() },
          ],
        },
      },
    ],
  };

  return (
    <View style={styles.flex}>
      <PlanPage
        key="seance"
        label="Séance"
        onBack={back}
        right={<BarButton icon="menu" label="Options de la séance faite" onPress={() => setPanel(menu)} />}
        title={slot.title}
        sub={[dayTitle(slot.date, today), stopped].filter(Boolean).join('. ')}
        footer={!slot.removed && canResume(data, slot, today) ? { label: 'Reprendre la séance', onPress: () => router.navigate({ pathname: '/seance', params: { slot: slot.id, reprendre: '1' } }) } : null}>
        {slot.removed ? <Text style={[styles.small, { color: c.textSecondary }]}>{`Retirée du planning, elle compte encore dans l’Analyse.${loose ? ' Ses séries n’ont pas été gardées avec elle.' : ''}`}</Text> : null}
        {instruction ? <Text style={[styles.small, { color: c.textSecondary }]}>{instruction}</Text> : null}
        <View style={[styles.head, { borderBottomColor: c.line }]}>
          <Line icon="chrono" label={length || 'Durée et ressenti'} missing={length && !edit.rpe ? ', ressenti pas noté' : ''} faint={!length} spoken={`Durée et ressenti : ${length || 'pas notés'}`} onPress={() => setFeeling(true)} />
          <Line icon="crayon" label={edit.note || 'Ajouter une note'} faint={!edit.note} spoken={edit.note ? `Note de séance : ${edit.note}` : 'Ajouter une note'} onPress={() => setWriting(edit.note)} />
        </View>
        {alert}
        {list.length ? null : <Muted>Aucun exercice dans cette séance.</Muted>}
        {list.map((x, i) => {
          const on = open === i;
          const dim = open != null && !on;
          const summary = x.sets.length ? doneSummary(x.exercise, x.sets) : loose ? '' : 'pas fait';
          const typeId = x.exercise.measureTypeId;
          /** « sans poids » ne se dit que là où une charge était possible */
          const weighted = !!x.exercise.load || x.sets.some((m) => m.load);
          return (
            <View key={x.exercise.id}>
              <Pressable
                onPress={() => setOpen(on ? null : i)}
                accessibilityRole="button"
                accessibilityState={{ expanded: on }}
                aria-expanded={on}
                accessibilityLabel={[x.exercise.name, summary].filter(Boolean).join(', ')}
                style={({ pressed }) => [styles.exercise, pressed && styles.pressed]}>
                <View style={styles.texts}>
                  <Text style={[styles.name, { color: dim ? c.off : c.text }]}>{x.exercise.name}</Text>
                  {/* Déplié, ses séries sont dessous : le résumé les dirait deux fois. */}
                  {on || !summary ? null : <Text style={[styles.summary, { color: dim ? c.off : c.textSecondary }]}>{unbroken(summary)}</Text>}
                </View>
                <LineIcon name={on ? 'haut' : 'bas'} size={20} color={dim ? c.off : c.textSecondary} />
              </Pressable>
              {on ? (
                <Unfold style={styles.sets}>
                  {x.sets.map((m, k) => {
                    const cells = setCells(x.exercise, m);
                    return (
                      <Pressable
                        key={m.id}
                        onPress={() => openSet(m, k + 1, x)}
                        accessibilityRole="button"
                        accessibilityLabel={`Corriger ${x.exercise.name}, série ${k + 1}, ${setLabel(x.exercise, m)}`}
                        style={({ pressed }) => [styles.set, pressed && styles.pressed]}>
                        <Text style={[styles.rank, { color: c.textSecondary }]}>{k + 1}</Text>
                        <Text style={[styles.number, styles.texts, { color: c.text }]}>{cells.main}</Text>
                        {x.exercise.kind === 'reps' && !weighted ? null : <Text style={[styles.number, { color: m.load || m.seconds ? c.text : c.textSecondary }]}>{cells.end}</Text>}
                      </Pressable>
                    );
                  })}
                  {typeId ? (
                    <Pressable
                      onPress={() => void save({ sets: [...edit.sets, addedSet(x.exercise, typeId, x.sets.at(-1))] })}
                      disabled={busy}
                      accessibilityRole="button"
                      accessibilityLabel={`Ajouter une série à ${x.exercise.name}`}
                      style={({ pressed }) => [styles.set, pressed && styles.pressed]}>
                      <View style={styles.rankIcon}>
                        <LineIcon name="plus" size={18} color={c.textSecondary} />
                      </View>
                      <Text style={[styles.name, { color: c.textSecondary }]}>Ajouter une série</Text>
                    </Pressable>
                  ) : null}
                </Unfold>
              ) : null}
            </View>
          );
        })}
      </PlanPage>
      {questions}
      <FixSheet
        fix={fix}
        busy={busy}
        error={error}
        onClose={() => {
          setError('');
          setFix(null);
        }}
        onSave={(v) => void save({ sets: edit.sets.map((s) => (s.id === fix?.id ? { ...s, value: v.value, load: v.load || null, seconds: v.seconds } : s)) }).then((ok) => ok && setFix(null))}
        onDelete={() => void save({ sets: edit.sets.filter((s) => s.id !== fix?.id) }).then((ok) => ok && setFix(null))}
      />
      {feeling ? (
        <FeelingSheet
          edit={edit}
          busy={busy}
          error={error}
          onClose={() => {
            setError('');
            setFeeling(false);
          }}
          onSave={(patch) => void save(patch).then((ok) => ok && setFeeling(false))}
        />
      ) : null}
    </View>
  );
}

/** Une ligne à toucher : la durée, la note, écrite en entier. */
function Line({ icon, label, missing, faint, spoken, onPress }: { icon: LineIconName; label: string; missing?: string; faint: boolean; spoken: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={spoken} style={({ pressed }) => [styles.line, pressed && styles.pressed]}>
      <LineIcon name={icon} size={22} color={c.textSecondary} />
      <Text style={[styles.name, styles.texts, { color: faint ? c.textSecondary : c.text }]}>
        {label}
        {missing ? <Text style={{ color: c.textSecondary }}>{missing}</Text> : null}
      </Text>
    </Pressable>
  );
}

/** Une durée réglée en minutes, avec les mêmes − et + qu'une série. */
const MINUTES = { kind: 'duree', target: 3600 } as const;

/** Durée et ressenti, dans le même panneau qu'une série. Les secondes notées restent tant que les minutes ne changent pas. */
function FeelingSheet({ edit, busy, error, onClose, onSave }: { edit: WorkoutEdit; busy: boolean; error: string; onClose: () => void; onSave: (patch: Partial<WorkoutEdit>) => void }) {
  const c = useTheme();
  const start = (wholeMinutes(edit.durationSec) ?? 0) * 60;
  const [sec, setSec] = useState(start);
  const [rpe, setRpe] = useState(edit.rpe);
  const [typing, setTyping] = useState(false);
  const changed = sec !== start || rpe !== edit.rpe;
  return (
    <Sheet visible onClose={onClose} title="Durée et ressenti" light dirty={changed} raised={typing}>
      <View>
        <SetNumbers exercise={MINUTES} weighted={false} value={{ value: sec, load: 0, seconds: null }} onChange={(v) => setSec(v.value)} onTyping={setTyping} />
        {typing ? null : (
          <View style={styles.effort}>
            <Effort value={rpe} onChange={setRpe} onDone={setRpe} />
          </View>
        )}
        {error ? (
          <Text style={[styles.error, { color: c.miss }]} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        {/* Une durée notée ne se remet pas à zéro : la séance ne compterait plus. */}
        <Button
          label="Enregistrer"
          disabled={busy || !changed || (!sec && !!start)}
          onPress={() => {
            Keyboard.dismiss();
            onSave({ durationSec: sec === start ? edit.durationSec : sec, rpe });
          }}
          style={styles.save}
        />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  small: { fontSize: 14, lineHeight: 20, marginTop: 6 },
  head: { marginTop: 8, paddingBottom: 8, marginBottom: 6, borderBottomWidth: 1 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, minHeight: 48, paddingVertical: 13 },
  texts: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 22 },
  exercise: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingVertical: 8 },
  summary: { fontSize: 14, lineHeight: 19 },
  sets: { paddingBottom: 10 },
  set: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  rank: { width: 22, fontFamily: Display.regular, fontSize: 15, lineHeight: 20 },
  rankIcon: { width: 22 },
  number: { fontFamily: Display.medium, fontVariant: ['tabular-nums'], fontSize: 16, lineHeight: 22 },
  effort: { marginTop: 10 },
  error: { fontSize: 14, lineHeight: 20, marginTop: 8 },
  save: { minHeight: 54, borderRadius: Radius.big, marginTop: 12 },
});
