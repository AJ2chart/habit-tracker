import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Field, Muted, Row, TextButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { CATEGORY_COLORS, CATEGORY_NAME_MAX, type Category } from '@/logic';

/** Pastilles de couleur à toucher. */
function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const c = useTheme();
  return (
    <View style={styles.swatches}>
      {CATEGORY_COLORS.map((col) => {
        const on = col === value;
        return (
          <Pressable
            key={col}
            onPress={() => onChange(col)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            accessibilityLabel={`Couleur ${col}`}
            hitSlop={4}
            style={[styles.swatch, { backgroundColor: col, borderColor: on ? c.text : 'transparent' }]}
          />
        );
      })}
    </View>
  );
}

/**
 * Catégories des blocs (Travail, Sport, Perso, TSSR au départ) : renommer, changer la couleur, ajouter,
 * archiver. Une catégorie archivée n'est plus proposée ; les blocs qui l'ont gardent sa couleur.
 */
export function CategoriesCard({
  categories,
  onSave,
  onAdd,
  onArchive,
}: {
  categories: Category[];
  onSave: (id: string, name: string, color: string) => void;
  onAdd: (name: string, color: string) => void;
  onArchive: (id: string) => void;
}) {
  const c = useTheme();
  /** Catégorie en modification ("new" : nouvelle) */
  const [edit, setEdit] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(CATEGORY_COLORS[0]);
  const active = categories.filter((x) => !x.archived);

  const open = (cat: Category | null) => {
    setEdit(cat ? cat.id : 'new');
    setName(cat?.name ?? '');
    setColor(cat?.color ?? CATEGORY_COLORS[active.length % CATEGORY_COLORS.length]);
  };
  const save = () => {
    if (!name.trim() || !edit) return;
    if (edit === 'new') onAdd(name, color);
    else onSave(edit, name, color);
    setEdit(null);
  };

  const editor = (
    <View style={styles.editor}>
      <Field label="Nom" value={name} onChangeText={setName} placeholder="Ex. Maison" maxLength={CATEGORY_NAME_MAX} autoFocus accessibilityLabel="Nom de la catégorie" />
      <Muted>Couleur</Muted>
      <Swatches value={color} onChange={setColor} />
      <Row style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        {edit !== 'new' ? (
          <Button
            label="Archiver"
            variant="small"
            onPress={() => {
              onArchive(edit!);
              setEdit(null);
            }}
          />
        ) : null}
        <Button label="Annuler" variant="small" onPress={() => setEdit(null)} />
        <Button label="Enregistrer" variant="small" disabled={!name.trim()} onPress={save} />
      </Row>
    </View>
  );

  return (
    <Card title="Catégories" right={edit ? undefined : <TextButton label="+ Catégorie" onPress={() => open(null)} accessibilityLabel="Nouvelle catégorie" />}>
      <Muted>La couleur de chaque bloc dans le planning.</Muted>
      {active.map((cat) =>
        edit === cat.id ? (
          <View key={cat.id}>{editor}</View>
        ) : (
          <Pressable
            key={cat.id}
            onPress={() => open(cat)}
            accessibilityRole="button"
            accessibilityLabel={`Modifier la catégorie ${cat.name}`}
            style={({ pressed }) => [styles.row, { borderColor: c.line }, pressed && { opacity: 0.6 }]}>
            <View style={[styles.dot, { backgroundColor: cat.color }]} />
            <Text style={[styles.name, { color: c.text }]} numberOfLines={1}>
              {cat.name}
            </Text>
            <Text style={{ color: c.textSecondary }}>›</Text>
          </Pressable>
        ),
      )}
      {!active.length && edit !== 'new' ? <Muted>Aucune catégorie.</Muted> : null}
      {edit === 'new' ? editor : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth },
  dot: { width: 14, height: 14, borderRadius: 7 },
  name: { flex: 1, fontSize: 15 },
  editor: { gap: Spacing.two, paddingVertical: Spacing.two },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 2 },
});
