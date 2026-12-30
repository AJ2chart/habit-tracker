import { Keyboard, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { type Picked } from '@/components/session/exercise-choice';
import { ExerciseSettings } from '@/components/session/exercise-settings';
import { SortableList } from '@/components/sortable-list';
import { Muted } from '@/components/ui';
import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { draftSummary, keepLoad, loadOrigin, withLoad, type ExerciseDraft, type ProposedLoad } from '@/logic';

export type RowDraft = Picked & { key: string };

/**
 * Exercices d'une séance (lot 57a), réglés sur place : les six points déplacent, toucher la ligne la déplie. Sert à une
 * séance du programme et à celle qu'on compose (lot 57c). `onMove` doit rester stable : le glisser en cours en dépend.
 */
export function ExerciseList({
  rows,
  open,
  onOpen,
  onRows,
  onMove,
  onDragChange,
  onAdd,
  lastOf,
  loadOf,
  doneOf,
  plainAlone,
}: {
  rows: RowDraft[];
  /** Exercice déplié */
  open: string | null;
  onOpen: (key: string | null) => void;
  onRows: (rows: RowDraft[]) => void;
  onMove: (from: number, to: number) => void;
  onDragChange: (on: boolean) => void;
  /** « Ajouter un exercice » */
  onAdd: () => void;
  /** « Dernière fois » d'un exercice ; '' si jamais fait */
  lastOf: (d: ExerciseDraft) => string;
  /** Charge que la séance proposera (lot 65a) ; null : rien à montrer */
  loadOf: (d: ExerciseDraft) => ProposedLoad | null;
  /** « 1 sur 4 faites », pendant la séance (lot 65b1) ; '' : le prévu reste affiché */
  doneOf?: (r: RowDraft) => string;
  /** Un exercice seul n'a pas de poignée : il n'y a rien à ranger (routine, lot 57e1) */
  plainAlone?: boolean;
}) {
  const c = useTheme();
  const { height } = useWindowDimensions();
  const alone = !!plainAlone && rows.length === 1;
  return (
    <>
      <SortableList
        items={rows}
        keyOf={(r) => r.key}
        gap={0}
        instant
        onDragChange={onDragChange}
        onMove={onMove}
        handleLabel={(r) => `Déplacer ${r.d.name}`}
        renderItem={(r, _i, handle, lifted) => {
          const on = open === r.key;
          const dim = open != null && !on;
          const load = loadOf(r.d);
          const d = withLoad(r.d, load);
          const summary = draftSummary(d) && (doneOf?.(r) || draftSummary(d));
          return (
            <View style={lifted && styles.lifted}>
              <View style={[styles.row, !alone && styles.gripped, { minHeight: Math.min(68, Math.max(56, height * 0.082)) }]}>
                {alone ? null : handle(<Grip color={lifted ? c.accent : dim ? c.faint : c.off} />)}
                <Pressable
                  onPress={() => {
                    Keyboard.dismiss();
                    onOpen(on ? null : r.key);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: on }}
                  aria-expanded={on}
                  accessibilityLabel={`${r.d.name}, ${summary ?? 'à compléter'}`}
                  style={({ pressed }) => [styles.body, pressed && { opacity: 0.6 }]}>
                  <Text style={[styles.name, { color: dim ? c.off : c.text }]} numberOfLines={2}>
                    {r.d.name}
                  </Text>
                  <Text style={[styles.summary, { color: !summary ? c.miss : dim ? c.off : on ? c.text : c.textSecondary }]} numberOfLines={2}>
                    {summary?.replace(/(\d) (s|min)\b/g, '$1\u00a0$2') ?? 'À compléter'}
                  </Text>
                </Pressable>
              </View>
              {on ? (
                <ExerciseSettings
                  draft={d}
                  origin={load ? loadOrigin(load) : ''}
                  last={lastOf(r.d)}
                  fresh={r.fresh}
                  flush={alone}
                  onChange={(next) => onRows(rows.map((x) => (x.key === r.key ? { ...x, d: keepLoad(r.d, next) } : x)))}
                  onRemove={() => {
                    onRows(rows.filter((x) => x.key !== r.key));
                    onOpen(null);
                  }}
                />
              ) : null}
            </View>
          );
        }}
      />
      <Pressable onPress={onAdd} accessibilityRole="button" style={({ pressed }) => [styles.add, pressed && { opacity: 0.6 }]}>
        <LineIcon name="plus" size={20} color={c.textSecondary} />
        <Text style={[styles.name, { color: c.textSecondary }]}>Ajouter un exercice</Text>
      </Pressable>
      {rows.length ? null : <Muted>Ajoute au moins un exercice pour enregistrer.</Muted>}
    </>
  );
}

/** Six points : la poignée qui déplace un exercice, 48 px de large. */
function Grip({ color }: { color: string }) {
  return (
    <View style={styles.grip}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={styles.dots}>
          <View style={[styles.dot, { backgroundColor: color }]} />
          <View style={[styles.dot, { backgroundColor: color }]} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'stretch' },
  gripped: { marginLeft: -14 },
  lifted: { backgroundColor: '#1B1B1E', borderRadius: 14, boxShadow: '0 0 0 6px #1B1B1E, 0 8px 24px 6px rgba(0,0,0,0.66)' },
  grip: { flex: 1, width: 48, minHeight: 44, alignItems: 'center', justifyContent: 'center', gap: 4 },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 3, height: 3, borderRadius: 1.5 },
  body: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { flexShrink: 1, minWidth: 0, fontSize: 16, lineHeight: 22 },
  summary: { flexShrink: 0, maxWidth: '55%', marginLeft: 'auto', textAlign: 'right', fontFamily: Display.medium, fontSize: 15, lineHeight: 20 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 56, alignSelf: 'stretch' },
});
