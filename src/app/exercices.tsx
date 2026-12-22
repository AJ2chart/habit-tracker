import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { TypeChips } from '@/components/session/exercise-sheet';
import { Button, Card, ListScreen, Muted, Sheet } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { mergeExercises, setExerciseType } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { canMerge, duplicateSuggestions, exerciseList, exerciseTypeOf, plural, type ExerciseItem, type ExerciseType } from '@/logic';

/** « Pull · 12 séries · Pull A, Pull B » ; « type à choisir » s'il n'a pas pu être deviné, « aucune série » si rien n'est encore noté. */
const itemMeta = (x: ExerciseItem) => [exerciseTypeOf(x.type) ?? 'type à choisir', x.sets ? plural(x.sets, 'série') : 'aucune série', x.models.join(', ')].filter(Boolean).join(' · ');

/**
 * Exercices des séances (lot 15c) : un exercice est l'endroit où ses séries sont notées. Les imports ont pu créer
 * le même exercice sous deux noms (« Pull ups » / « Pull-ups ») : la carte « Doublons possibles » propose de les
 * fusionner, et toucher un exercice permet de le fusionner avec un autre (« Tirage vertical » / « Vertical Pull »).
 * Le type (Push, Pull…, lot P3b) est deviné d'après le nom ; il se corrige ici, dans la feuille de l'exercice.
 * Une fusion réunit tout l'historique sous le nom gardé ; les prochains imports reconnaissent l'autre nom.
 */
export default function ExercisesScreen() {
  const c = useTheme();
  const { db, data, reload } = useAppData();
  /** Exercice touché ; `partner` choisi : on confirme la fusion des deux */
  const [sel, setSel] = useState<{ item: ExerciseItem; partner?: ExerciseItem } | null>(null);
  const [error, setError] = useState('');
  const items = data ? exerciseList(data) : [];
  const pairs = duplicateSuggestions(items);

  const merge = async (keep: ExerciseItem, drop: ExerciseItem) => {
    try {
      await mergeExercises(db, drop.type.id, keep.type.id);
      setSel(null);
      setError('');
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Fusion impossible.');
    }
  };
  const pickType = async (item: ExerciseItem, type: ExerciseType) => {
    setSel({ item: { ...item, type: { ...item.type, exerciseType: type } } });
    try {
      await setExerciseType(db, item.type.id, type);
      await reload();
    } catch {
      setSel({ item });
      setError('Le type n’a pas pu être enregistré. Réessaie.');
    }
  };
  const close = () => {
    setSel(null);
    setError('');
  };

  const top = !data ? null : !items.length ? (
    <Card>
      <Muted>Aucun exercice pour l’instant : ils viennent des modèles de séance (Séances › Modèles, ou un programme importé).</Muted>
    </Card>
  ) : pairs.length ? (
    <Card title="Doublons possibles">
      <Muted>Le même exercice sous deux noms, souvent après un import. Les fusionner réunit leur historique.</Muted>
      {pairs.map(([a, b]) => (
        <Pressable
          key={`${a.type.id}-${b.type.id}`}
          accessibilityRole="button"
          accessibilityLabel={`Doublon : ${a.type.name} et ${b.type.name}`}
          onPress={() => setSel({ item: a, partner: b })}
          style={({ pressed }) => [styles.pair, { borderTopColor: c.line }, pressed && styles.pressed]}>
          <Text style={[styles.name, styles.flex, { color: c.text }]} numberOfLines={2}>
            {`${a.type.name} · ${b.type.name}`}
          </Text>
          <Text style={[styles.action, { color: c.accent }]}>Fusionner</Text>
        </Pressable>
      ))}
    </Card>
  ) : null;

  const partners = sel && !sel.partner ? items.filter((x) => canMerge(x.type, sel.item.type)) : [];

  return (
    <>
      <ListScreen
        title="Exercices"
        subtitle={data ? plural(items.length, 'exercice') : 'Chargement…'}
        back="/seances"
        items={items}
        keyOf={(x) => x.type.id}
        top={top}
        renderItem={(x) => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${x.type.name}, ${itemMeta(x)}`}
            onPress={() => setSel({ item: x })}
            style={({ pressed }) => [styles.row, { borderBottomColor: c.line }, pressed && styles.pressed]}>
            <View style={styles.main}>
              <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
                {x.type.name}
              </Text>
              <Text style={[styles.meta, { color: c.textSecondary }]} numberOfLines={2}>
                {itemMeta(x)}
              </Text>
            </View>
            <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
          </Pressable>
        )}
      />
      {sel ? (
        <Sheet visible onClose={close} title={sel.partner ? 'Fusionner' : sel.item.type.name}>
          {sel.partner ? (
            <>
              <Muted>
                {`Un seul exercice reste, avec toutes les séries des deux (${plural(sel.item.sets + sel.partner.sets, 'série')}). Les modèles et les prochains imports utilisent le nom gardé.`}
              </Muted>
              {[sel.item, sel.partner].map((keep, i, both) => (
                <Button
                  key={keep.type.id}
                  label={`Garder « ${keep.type.name} »`}
                  variant={i === 0 ? 'primary' : 'ghost'}
                  onPress={() => void merge(keep, both[1 - i])}
                />
              ))}
              {error ? <Text style={{ color: c.warn }}>{error}</Text> : null}
              <Button label="Annuler" variant="ghost" onPress={close} />
            </>
          ) : (
            <>
              <Muted>{itemMeta(sel.item)}</Muted>
              <View style={styles.typeBox}>
                <Text style={[styles.kicker, { color: c.textSecondary }]}>TYPE</Text>
                <TypeChips value={exerciseTypeOf(sel.item.type)} onPick={(t) => void pickType(sel.item, t)} />
              </View>
              {error ? <Text style={{ color: c.warn }}>{error}</Text> : null}
              <Text style={[styles.kicker, { color: c.textSecondary }]}>FUSIONNER AVEC…</Text>
              {partners.length ? (
                <View>
                  {partners.map((p) => (
                    <Pressable
                      key={p.type.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Fusionner avec ${p.type.name}`}
                      onPress={() => setSel({ item: sel.item, partner: p })}
                      style={({ pressed }) => [styles.row, { borderBottomColor: c.line }, pressed && styles.pressed]}>
                      <View style={styles.main}>
                        <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
                          {p.type.name}
                        </Text>
                        <Text style={[styles.meta, { color: c.textSecondary }]} numberOfLines={1}>
                          {itemMeta(p)}
                        </Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
              ) : (
                <Muted>Aucun autre exercice ne se note de la même façon (répétitions, durée ou distance).</Muted>
              )}
            </>
          )}
        </Sheet>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 56, paddingVertical: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth },
  pair: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth },
  main: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 16, fontWeight: '600' },
  meta: { fontSize: 13 },
  action: { fontSize: 14, fontWeight: '600' },
  chevron: { fontSize: 22 },
  typeBox: { gap: Spacing.two },
  kicker: { fontSize: 11, fontWeight: '500', letterSpacing: 1.2 },
});
