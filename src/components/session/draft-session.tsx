import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { ExerciseChoice, type Picked } from '@/components/session/exercise-choice';
import { ExerciseList, type RowDraft } from '@/components/session/exercise-list';
import { NameField } from '@/components/session/name-field';
import { PlanPage } from '@/components/session/plan-page';
import { TimeRow } from '@/components/time-field';
import { newId } from '@/db/repo';
import { useTheme } from '@/hooks/use-theme';
import { checkProgramDraft, comingLoad, draftChanged, findExercise, lastTime, moveItem, sessionExerciseType, type Data, type DayKey, type ExerciseDraft } from '@/logic';

/** « Abandonner / Continuer » (lot 57) : quitter une saisie en cours. */
export const abandonPanel = (title: string, note: string, onYes: () => void): Panel => ({
  title,
  note,
  actions: [
    { label: 'Abandonner', spoken: 'Abandonner', onPress: onYes },
    { label: 'Continuer', spoken: 'Continuer' },
  ],
});

/**
 * Séance qu'on compose (lot 57c), pas encore dans le planning : ses exercices et son heure, le même écran qu'une séance
 * du programme. `fresh` : elle vient d'être choisie, le bouton est prêt sans rien changer. Sans `when`, ni jour ni heure :
 * une séance de la routine du matin (lot 57e1), dont l'exercice, s'il est seul, est déjà déplié.
 */
export function DraftSession({
  data,
  today,
  label = 'Séance',
  name: startName,
  sub,
  from,
  when,
  initial,
  created,
  hour: startHour = '',
  suggested = '',
  fresh,
  action,
  error: saveError,
  busy,
  onBack,
  onSave,
  onRemove,
  onHide,
  rename,
}: {
  data: Data;
  today: DayKey;
  /** D'où l'on vient, dans la barre du haut */
  label?: string;
  name: string;
  sub?: string;
  /** Séance du dernier programme dont elle vient, pour « Dernière fois » */
  from?: string;
  /** « Lundi et vendredi » */
  when?: string;
  initial: ExerciseDraft[];
  created?: ExerciseDraft[];
  hour?: string;
  /** Heure proposée si elle n'en a pas */
  suggested?: string;
  fresh?: boolean;
  action: string;
  error?: string;
  busy?: boolean;
  onBack: () => void;
  onSave: (drafts: ExerciseDraft[], hour: string, name: string) => void;
  onRemove?: () => void;
  /** « Ne plus proposer » une séance hors programme (lot 57e2) */
  onHide?: () => void;
  /** Le nom se change sur place */
  rename?: boolean;
}) {
  const c = useTheme();
  const isNew = (d: ExerciseDraft) => d.kind !== 'intervalles' && !findExercise(data.measureTypes, d.name, d.kind);
  const [rows, setRows] = useState<RowDraft[]>(() => initial.map((d) => ({ key: newId(), d, fresh: isNew(d) })));
  const [name, setName] = useState(startName);
  const [hour, setHour] = useState(startHour);
  const [open, setOpen] = useState<string | null>(() => (!when && rows.length === 1 ? rows[0].key : null));
  const [dragging, setDragging] = useState(false);
  const [picks, setPicks] = useState<Picked[] | null>(null);
  const [added, setAdded] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState('');

  const drafts = rows.map((r) => r.d);
  const dirty = draftChanged(initial, drafts) || hour !== startHour || name.trim() !== startName;
  const change = (next: RowDraft[]) => {
    setError('');
    setRows(next);
  };
  const move = useCallback((from: number, to: number) => setRows((list) => moveItem(list, from, to)), []);
  const ask = (yes: () => void) => {
    Keyboard.dismiss();
    setPanel(abandonPanel('Abandonner les modifications\u00a0?', 'Ce qui a changé ne sera pas gardé.', yes));
  };
  const closePicks = () => {
    setAdded(true);
    setPicks(null);
  };
  const back = () => {
    if (picks) return picks.length ? ask(closePicks) : closePicks();
    if (dirty) return ask(onBack);
    onBack();
  };
  // Retour d'Android : la même chose que la flèche.
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  });
  const save = () => {
    Keyboard.dismiss();
    const r = checkProgramDraft({ name, exercises: drafts });
    if (!r.ok) return setError(r.error);
    onSave(drafts, hour, r.value.name);
  };
  const questions = <ActionPanel panel={panel} onClose={() => setPanel(null)} />;

  if (picks) {
    const kind = sessionExerciseType(data, name, drafts);
    return (
      <View style={styles.flex}>
        <ExerciseChoice
          data={data}
          session={name}
          type={kind.type}
          sure={kind.sure}
          present={drafts}
          created={created}
          picks={picks}
          onPicks={setPicks}
          onBack={back}
          onAdd={() => {
            const more = picks.map((p) => ({ ...p, key: newId() }));
            change([...rows, ...more]);
            setOpen((more.length === 1 ? more[0] : more.find((r) => r.fresh))?.key ?? null);
            closePicks();
          }}
        />
        {questions}
      </View>
    );
  }
  const message = error || saveError;
  return (
    <View style={styles.flex}>
      <PlanPage
        key="seance"
        label={label}
        onBack={back}
        title={rename ? undefined : name}
        sub={sub}
        locked={dragging}
        atEnd={added}
        footer={{ label: action, onPress: save, disabled: !rows.length || busy || (!fresh && !dirty) }}>
        {rename ? (
          <NameField
            value={name}
            label="Nom de la séance"
            onChange={(v) => {
              setError('');
              setName(v);
            }}
          />
        ) : null}
        {when ? (
          <View style={[styles.when, { borderBottomColor: c.line }]}>
            <TimeRow
              icon="calendrier"
              label={when}
              value={hour}
              suggested={suggested}
              onChange={(h) => {
                setError('');
                setHour(h);
              }}
            />
          </View>
        ) : rename ? null : (
          <View style={styles.air} />
        )}
        <ExerciseList
          rows={rows}
          open={open}
          onOpen={setOpen}
          onRows={change}
          onMove={move}
          onDragChange={setDragging}
          onAdd={() => setPicks([])}
          plainAlone={!when}
          lastOf={(d) => lastTime(data, { id: '', date: today, programId: from ?? null }, d)}
          loadOf={(d) => comingLoad(data, { id: '', date: today, programId: from ?? null }, d)}
        />
        {message ? (
          <Text style={[styles.error, { color: c.miss }]} accessibilityRole="alert">
            {message}
          </Text>
        ) : null}
        {onRemove ? (
          <Pressable onPress={onRemove} accessibilityRole="button" style={({ pressed }) => [styles.remove, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.removeText, { color: c.miss }]}>Supprimer la séance</Text>
          </Pressable>
        ) : null}
        {onHide ? (
          <Pressable onPress={() => (dirty ? ask(onHide) : onHide())} disabled={busy} accessibilityRole="button" style={({ pressed }) => [styles.remove, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.removeText, { color: c.textSecondary }]}>Ne plus proposer</Text>
          </Pressable>
        ) : null}
      </PlanPage>
      {questions}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  when: { paddingBottom: 8, marginBottom: 8, borderBottomWidth: 1 },
  air: { height: 14 },
  error: { fontSize: 14, lineHeight: 20, marginTop: 8 },
  remove: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start', marginTop: 20 },
  removeText: { fontSize: 16, lineHeight: 22 },
});
