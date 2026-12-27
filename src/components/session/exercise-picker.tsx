import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Chip, Muted } from '@/components/ui';
import { Display, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { EXERCISE_TYPES, exerciseKey, typeLabel, type ExerciseDraft, type ExerciseTile, type ExerciseType } from '@/logic';

/**
 * « Ajouter un exercice » (lot P3b) : pastilles Tous / types, puis une tuile par exercice connu. Toucher une tuile
 * l'ajoute en fin de séance avec ses derniers réglages ; un « ✓ » marque ceux déjà dans la séance.
 */
export function ExercisePicker({
  tiles,
  added,
  onAdd,
  onNew,
}: {
  tiles: ExerciseTile[];
  /** Exercices déjà dans la séance */
  added: ExerciseDraft[];
  onAdd: (t: ExerciseTile) => void;
  /** « + Nouvel exercice », avec le type de la pastille choisie */
  onNew: (type: ExerciseType | null) => void;
}) {
  const c = useTheme();
  const [type, setType] = useState<ExerciseType | null>(null);
  const shown = type ? tiles.filter((t) => t.type === type) : tiles;
  const count = (t: ExerciseTile) => added.filter((d) => d.kind === t.draft.kind && exerciseKey(d.name) === exerciseKey(t.name)).length;
  return (
    <View style={styles.box}>
      <Text style={[styles.section, { color: c.textSecondary }]}>AJOUTER UN EXERCICE</Text>
      {tiles.length ? (
        <View style={styles.chips}>
          {[null, ...EXERCISE_TYPES].map((t) => (
            <Chip key={t ?? 'tous'} label={t ? typeLabel(t) : 'Tous'} accessibilityLabel={t ? `Type ${typeLabel(t)}` : 'Tous les types'} selected={type === t} onPress={() => setType(t)} style={styles.chip} />
          ))}
        </View>
      ) : null}
      {shown.length ? (
        <View style={styles.grid}>
          {shown.map((t) => {
            const n = count(t);
            return (
              <Pressable
                key={t.id}
                onPress={() => onAdd(t)}
                accessibilityRole="button"
                accessibilityLabel={`Ajouter ${t.name}, ${t.summary}${n ? `, déjà ajouté${n > 1 ? ` ${n} fois` : ''}` : ''}`}
                style={({ pressed }) => [styles.tile, { backgroundColor: c.backgroundElement, borderColor: n ? c.accent : c.cardBorder }, pressed && { opacity: 0.6 }]}>
                <View style={styles.tileHead}>
                  <Text style={[styles.tileName, { color: c.text }]} numberOfLines={2}>
                    {t.name}
                  </Text>
                  {n ? <Text style={[styles.mark, { color: c.accent }]}>{n > 1 ? `✓ ${n}` : '✓'}</Text> : null}
                </View>
                <Text style={[styles.tileMeta, { color: c.textSecondary }]} numberOfLines={2}>
                  {t.summary}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <Muted>
          {type ? `Aucun exercice de type ${typeLabel(type)}. Le type se choisit dans Séances › Exercices.` : 'Aucun exercice pour l’instant : crée le premier, il aura ensuite sa tuile ici.'}
        </Muted>
      )}
      <Button label="+ Nouvel exercice" variant="ghost" onPress={() => onNew(type)} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: Spacing.three },
  section: { fontSize: 12, fontWeight: '500', letterSpacing: 1, marginTop: Spacing.two },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: { flexBasis: '30%', flexGrow: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  tile: { flexBasis: '45%', flexGrow: 1, maxWidth: '49%', minWidth: 0, minHeight: 68, borderWidth: 1, borderRadius: Radius.control, padding: 12, gap: 4 },
  tileHead: { flexDirection: 'row', gap: Spacing.one },
  tileName: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: '600' },
  mark: { fontSize: 14, fontWeight: '600', flexShrink: 0 },
  tileMeta: { fontSize: 13, fontFamily: Display.regular },
});
