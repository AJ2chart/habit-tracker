import { useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { NoteSymbol } from '@/components/notepad/note-icon';
import { TextTabs } from '@/components/session/exercise-settings';
import { PlanPage } from '@/components/session/plan-page';
import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { draftSummary, exerciseKey, exerciseTiles, mergedNameWarning, newExerciseDraft, newExerciseName, plural, searchTiles, TYPE_TABS, typeLabel, type Data, type ExerciseDraft, type ExerciseTile, type ExerciseType } from '@/logic';

export type Picked = { d: ExerciseDraft; /** Créé à l'instant */ fresh?: boolean };

const pickKey = (d: Pick<ExerciseDraft, 'name' | 'kind'>) => `${exerciseKey(d.name)}|${d.kind}`;

function withCreated(tiles: ExerciseTile[], created: ExerciseDraft[]): ExerciseTile[] {
  const known = new Set(tiles.map((t) => exerciseKey(t.name)));
  const extra = new Map(created.filter((d) => !known.has(exerciseKey(d.name))).map((d) => [exerciseKey(d.name), d]));
  return [...tiles, ...[...extra].map(([id, d]) => ({ id, name: d.name, type: d.type ?? null, summary: draftSummary(d) ?? '', draft: d }))];
}

/**
 * « Ajouter un exercice » (lot 57a) : les exercices du type de la séance, touchés dans l'ordre et numérotés à la suite de
 * ceux déjà là. Le champ cherche dans tous les types et propose de créer un nom qui n'existe pas.
 */
export function ExerciseChoice({
  data,
  session,
  type,
  sure,
  present,
  created = [],
  title,
  picks,
  onPicks,
  onBack,
  onAdd,
}: {
  data: Data;
  /** Nom de la séance, dans la barre du haut */
  session: string;
  type: ExerciseType;
  /** Le nom de la séance dit son type ; sinon, les autres types sont proposés en onglets */
  sure: boolean;
  present: ExerciseDraft[];
  /** Exercices créés pour une autre séance du programme qu'on compose, pas encore enregistrés */
  created?: ExerciseDraft[];
  /** Titre à la place du type (« Hybride ») */
  title?: string;
  picks: Picked[];
  onPicks: (p: Picked[]) => void;
  onBack: () => void;
  onAdd: () => void;
}) {
  const c = useTheme();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState(type);
  const tiles = withCreated(exerciseTiles(data), created);
  const searching = !!exerciseKey(query);
  const already = new Set(present.map(pickKey));

  const toggle = (p: Picked) => {
    const key = pickKey(p.d);
    const on = picks.some((x) => pickKey(x.d) === key);
    onPicks(on ? picks.filter((x) => pickKey(x.d) !== key) : [...picks, p]);
    if (searching) {
      setQuery('');
      Keyboard.dismiss();
    }
  };
  const found = searching ? searchTiles(tiles, query) : tiles.filter((t) => t.type === tab);
  const shown: Picked[] = found.map((t) => ({ d: t.draft }));
  if (!searching) {
    // Choisis dans un autre type, ou créés : ils restent visibles à la suite.
    const keys = new Set(shown.map((p) => pickKey(p.d)));
    shown.push(...picks.filter((p) => !keys.has(pickKey(p.d))));
  }
  const name = searching ? newExerciseName(tiles, query) : null;
  // Déjà créé pendant cet ajout, ou plus tôt dans la même séance : pas deux fois le même.
  const taken = !!name && [...present, ...picks.map((p) => p.d)].some((d) => exerciseKey(d.name) === exerciseKey(name));
  const merged = name && !taken ? mergedNameWarning(data.measureTypes, name, tab === 'Cardio' ? 'duree' : 'reps') : null;

  return (
    <PlanPage
      label={session}
      onBack={onBack}
      title={title ?? (sure ? typeLabel(type) : 'Exercices')}
      sub="Choisis dans l’ordre, règle ensuite."
      footer={searching ? null : { label: picks.length ? `Ajouter ${plural(picks.length, 'exercice')}` : 'Ajouter', onPress: onAdd, disabled: !picks.length }}>
      <View style={[styles.search, { borderBottomColor: searching ? c.text : c.faint }]}>
        <NoteSymbol name="search" size={22} color={c.textSecondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Chercher ou créer"
          placeholderTextColor={c.textSecondary}
          accessibilityLabel="Chercher ou créer un exercice"
          autoCorrect={false}
          returnKeyType="done"
          maxLength={60}
          style={[styles.input, { color: c.text }]}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel="Effacer la recherche" style={styles.clear}>
            <LineIcon name="croix" size={18} color={c.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      {sure || searching ? null : <TextTabs label="Type" spread items={TYPE_TABS.map((t) => ({ key: t, label: typeLabel(t) }))} value={tab} onPick={setTab} />}
      {shown.map((p) => {
        const n = picks.findIndex((x) => pickKey(x.d) === pickKey(p.d)) + 1;
        const here = already.has(pickKey(p.d));
        return (
          <Pressable
            key={pickKey(p.d)}
            onPress={() => toggle(p)}
            accessibilityRole="button"
            accessibilityState={{ selected: n > 0 }}
            aria-selected={n > 0}
            accessibilityLabel={`${p.d.name}, ${draftSummary(p.d) ?? ''}${here ? ', déjà dans la séance' : ''}${n ? `, numéro ${present.length + n}` : ''}`}
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
            <View style={styles.mark}>
              {n ? <Text style={[styles.number, { color: c.text }]}>{present.length + n}</Text> : <LineIcon name="plus" size={20} color={c.off} />}
            </View>
            <View style={styles.texts}>
              <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
                {p.d.name}
              </Text>
              {here ? <Text style={[styles.here, { color: c.textSecondary }]}>déjà dans la séance</Text> : null}
            </View>
            <Text style={[styles.summary, { color: c.textSecondary }]} numberOfLines={2}>
              {draftSummary(p.d)}
            </Text>
          </Pressable>
        );
      })}
      {name && !taken ? (
        <>
          <Pressable
            onPress={() => toggle({ d: newExerciseDraft(name, tab), fresh: true })}
            accessibilityRole="button"
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
            <View style={styles.mark}>
              <LineIcon name="plus" size={20} color={c.text} />
            </View>
            <Text style={[styles.name, styles.texts, { color: c.text }]}>{`Créer « ${name} »`}</Text>
          </Pressable>
          {merged ? <Text style={[styles.here, { color: c.textSecondary }]}>{merged}</Text> : null}
        </>
      ) : null}
      {!shown.length && !name ? <Text style={[styles.empty, { color: c.textSecondary }]}>{taken ? 'Il est déjà dans la séance.' : 'Aucun exercice de ce type. Écris un nom pour le créer.'}</Text> : null}
    </PlanPage>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderBottomWidth: 1, marginTop: 14, marginBottom: 10 },
  input: { flex: 1, minWidth: 0, height: 52, padding: 0, fontSize: 16, outlineStyle: 'solid', outlineWidth: 0 },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60 },
  mark: { width: 24, alignItems: 'center' },
  number: { fontFamily: Display.medium, fontSize: 17 },
  texts: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 22 },
  here: { fontSize: 14, lineHeight: 19 },
  summary: { flexShrink: 0, maxWidth: '50%', textAlign: 'right', fontFamily: Display.medium, fontSize: 15 },
  empty: { fontSize: 15, lineHeight: 21, marginTop: 14 },
});
