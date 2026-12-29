import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { ExerciseRow, joinPanel, tileNote } from '@/components/session/exercise-row';
import { PlanPage } from '@/components/session/plan-page';
import { Muted, Unfold } from '@/components/ui';
import { undoOnReturn } from '@/components/undo-bar';
import { Display } from '@/constants/theme';
import { renameExercise, setExerciseType } from '@/db/actions';
import { mergeExercises, undoMerge } from '@/db/merge';
import { useAppData } from '@/hooks/use-app-data';
import { useAutoGrow } from '@/hooks/use-auto-grow';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { canMerge, exerciseList, exerciseTiles, exerciseTypeOf, joinNote, NAME_MAX, plural, renameExerciseTo, TYPE_TABS, typeLabel, undoableMerges, type Data, type ExerciseItem, type ExerciseType } from '@/logic';

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/mes-exercices'));

/** Fiche d'un exercice (lot 57e1), ouverte depuis « Mes exercices » : son nom, sa progression, son type, le réunir avec un autre. */
export default function ExerciseScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { data } = useAppData();
  const item = data ? exerciseList(data).find((x) => x.type.id === id) : undefined;
  if (!data) return <PlanPage label="Mes exercices" onBack={leave} />;
  if (!item)
    return (
      <PlanPage label="Mes exercices" onBack={leave}>
        <Muted>Cet exercice n’est plus dans ta liste.</Muted>
      </PlanPage>
    );
  return <ExerciseCard key={item.type.id} data={data} item={item} />;
}

function ExerciseCard({ data, item }: { data: Data; item: ExerciseItem }) {
  const { db, reload } = useAppData();
  const c = useTheme();
  const { id, name: saved } = item.type;
  const [name, setName] = useState(saved);
  const [typing, setTyping] = useState(false);
  const field = useAutoGrow(name, 50, 170);
  const [typeOpen, setTypeOpen] = useState(false);
  /** « Réunir » : la liste des autres, à la place de la fiche */
  const [joining, setJoining] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState('');
  useOnChange(saved, () => setName(saved));

  const tiles = exerciseTiles(data);
  const type = exerciseTypeOf(item.type);
  const summary = tiles.find((t) => t.id === id)?.summary;
  const merged = undoableMerges(data.measureTypes, id);

  const attempt = async (action: () => Promise<void>, failed: string): Promise<boolean> => {
    setError('');
    try {
      await action();
      await reload();
      return true;
    } catch {
      setError(failed);
      return false;
    }
  };
  const join = async (keep: ExerciseItem, drop: ExerciseItem) => {
    if (!(await attempt(() => mergeExercises(db, drop.type.id, keep.type.id), 'Les deux exercices n’ont pas pu être réunis. Réessaie.'))) return;
    undoOnReturn({ text: `Réunis dans ${keep.type.name}`, undo: () => undoMerge(db, drop.type.id) });
    leave();
  };

  /** Écriture en cours : quitter le champ et la fiche d'un même geste n'enregistre qu'une fois. */
  const writing = useRef(false);
  /** Enregistre le nom tapé. false : une question est posée, on ne quitte pas la fiche. */
  const commit = async (): Promise<boolean> => {
    const next = renameExerciseTo(data.measureTypes, id, name);
    if (!next) {
      setName(saved);
      return true;
    }
    if (next.taken) {
      const other = next.taken;
      const sets = Object.values(data.measures).flat().filter((m) => m.typeId === other.id).length;
      setName(saved);
      setPanel({
        title: `Réunir avec ${other.name}\u00a0?`,
        note: `Ce nom est déjà pris. ${joinNote(sets + item.sets)}`,
        actions: [
          { label: 'Garder les deux', spoken: 'Garder les deux' },
          { label: 'Réunir', spoken: `Réunir avec ${other.name}`, onPress: () => void join({ type: other, sets, models: [] }, item) },
        ],
      });
      return false;
    }
    if (writing.current) return true;
    writing.current = true;
    const ok = await attempt(() => renameExercise(db, id, next.name), 'Le nom n’a pas pu être enregistré. Réessaie.');
    writing.current = false;
    return ok;
  };
  /** Avant toute autre action : le nom tapé est gardé, sans repasser par le champ. */
  const after = (go: () => void) => async () => {
    Keyboard.dismiss();
    if (name === saved || (await commit())) go();
  };
  const back = joining ? () => setJoining(false) : () => void after(leave)();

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
  const questions = <ActionPanel panel={panel} onClose={() => setPanel(null)} />;
  const problem = error ? (
    <Text style={[styles.error, { color: c.miss }]} accessibilityRole="alert">
      {error}
    </Text>
  ) : null;

  if (joining) {
    const others = exerciseList(data).filter((x) => canMerge(x.type, item.type));
    const same = (x: ExerciseItem) => (exerciseTypeOf(x.type) === type ? 0 : 1);
    return (
      <View style={styles.flex}>
        <PlanPage key="reunir" label={saved} onBack={back} title="Réunir" sub={others.length ? 'C’est le même que lequel\u00a0?' : 'Aucun autre exercice ne se compte de la même façon.'}>
          {problem ?? <View style={styles.air} />}
          {[...others]
            .sort((a, b) => same(a) - same(b))
            .map((x) => {
              const t = tiles.find((y) => y.id === x.type.id);
              return <ExerciseRow key={x.type.id} name={x.type.name} summary={t?.summary} note={t && tileNote(t)} onPress={() => setPanel(joinPanel(item, x, (keep, drop) => void join(keep, drop)))} />;
            })}
        </PlanPage>
        {questions}
      </View>
    );
  }

  const pickType = (t: ExerciseType) => {
    if (t !== type) void attempt(() => setExerciseType(db, id, t), 'Le type n’a pas pu être enregistré. Réessaie.');
    setTypeOpen(false);
  };
  return (
    <View style={styles.flex}>
      <PlanPage key="fiche" label="Mes exercices" onBack={back}>
        <TextInput
          ref={field}
          value={name}
          onChangeText={(t) => setName(t.replace(/\s*\n\s*/g, ' '))}
          onFocus={() => setTyping(true)}
          onBlur={() => {
            setTyping(false);
            void commit();
          }}
          accessibilityLabel="Nom de l’exercice"
          autoCorrect={false}
          maxLength={NAME_MAX}
          multiline
          submitBehavior="blurAndSubmit"
          returnKeyType="done"
          style={[styles.name, { color: c.text, borderBottomColor: typing ? c.text : c.faint }]}
        />
        <Text style={[styles.sub, { color: c.textSecondary }]}>{[summary, item.sets ? `${plural(item.sets, 'série')} ${item.sets > 1 ? 'notées' : 'notée'}` : 'aucune série notée'].filter(Boolean).join(', ')}</Text>
        {problem}
        {item.sets ? <CardRow icon="progres" label="Progression" onPress={() => void after(() => router.push({ pathname: '/analyse-exercice', params: { exercice: id, periode: 'all' } }))()} /> : null}
        <CardRow icon="liste" label="Type" value={type ? typeLabel(type) : 'À choisir'} open={typeOpen} onPress={() => void after(() => setTypeOpen(!typeOpen))()} />
        {typeOpen ? (
          <Unfold>
            {TYPE_TABS.map((t) => (
              <Pressable
                key={t}
                onPress={() => pickType(t)}
                accessibilityRole="button"
                accessibilityState={{ selected: t === type }}
                aria-selected={t === type}
                accessibilityLabel={typeLabel(t)}
                style={({ pressed }) => [styles.choice, pressed && { opacity: 0.6 }]}>
                <Text style={[styles.label, { color: t === type ? c.text : c.textSecondary }]}>{typeLabel(t)}</Text>
                {t === type ? <LineIcon name="coche" size={20} color={c.text} /> : null}
              </Pressable>
            ))}
          </Unfold>
        ) : null}
        <CardRow
          icon="reunir"
          label="Réunir avec un autre"
          onPress={() =>
            void after(() => {
              setError('');
              setTypeOpen(false);
              setJoining(true);
            })()
          }
        />
        {merged.map((t) => (
          <CardRow
            key={t.id}
            icon="separer"
            label={`Séparer ${t.name}`}
            onPress={() =>
              void after(() =>
                setPanel({
                  title: `Séparer ${t.name}\u00a0?`,
                  note: `Il reprend son nom, ses séries et sa place dans tes séances. Ce que tu as noté depuis reste sur ${saved}.`,
                  actions: [
                    { label: 'Garder réunis', spoken: 'Garder réunis' },
                    { label: 'Séparer', spoken: `Oui, séparer ${t.name}`, onPress: () => void attempt(() => undoMerge(db, t.id), 'Ils n’ont pas pu être séparés. Réessaie.') },
                  ],
                }),
              )()
            }
          />
        ))}
      </PlanPage>
      {questions}
    </View>
  );
}

function CardRow({ icon, label, value, open, onPress }: { icon: LineIconName; label: string; value?: string; /** Ligne qui se déplie */ open?: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      accessibilityState={open === undefined ? undefined : { expanded: open }}
      aria-expanded={open}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <LineIcon name={icon} size={22} color={c.textSecondary} />
      <Text style={[styles.label, { color: c.text }]} numberOfLines={2}>
        {label}
      </Text>
      {value && !open ? <Text style={[styles.value, { color: c.textSecondary }]}>{value}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  air: { height: 14 },
  name: { fontFamily: Display.medium, fontSize: 32, lineHeight: 38, letterSpacing: -0.3, minHeight: 50, paddingHorizontal: 0, paddingTop: 4, paddingBottom: 7, marginTop: 14, marginBottom: 10, borderBottomWidth: 1, textAlignVertical: 'top', outlineStyle: 'solid', outlineWidth: 0 },
  sub: { fontSize: 15, lineHeight: 21, marginBottom: 12 },
  error: { fontSize: 14, lineHeight: 20, marginTop: 8, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64 },
  label: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 22 },
  value: { flexShrink: 0, fontSize: 16, lineHeight: 22 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48, paddingLeft: 36 },
});
