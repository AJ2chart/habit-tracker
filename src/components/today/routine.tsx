import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { GhostMenu, GoButton, Ring } from '@/components/today/moments';
import { useTheme } from '@/hooks/use-theme';
import { ROUTINE_NAME, routineIcon, routineLeft, routineProgress, stepOpens, type MorningItem } from '@/logic';

/**
 * Routine du matin (lot 44a), au-dessus des trois temps. Action du moment : ses étapes en ronds et le seul bouton jaune,
 * qui ouvre la prochaine. Sinon, une ligne « Routine du matin · 2 sur 4 » avec ce qui reste ; la toucher ouvre la
 * prochaine étape, la flèche déplie les étapes. Toucher une étape l'ouvre sans la cocher ; appui long : Fait / Pas fait.
 */
export function RoutineView({
  items,
  current,
  canOpen,
  onOpen,
  onMark,
  checkInOpen,
  checkInBody,
  quiet,
}: {
  items: MorningItem[];
  current: boolean;
  /** L'étape a un écran à ouvrir ce jour-là ; sinon, la toucher montre Fait / Pas fait */
  canOpen: (i: MorningItem) => boolean;
  onOpen: (i: MorningItem) => void;
  onMark: (i: MorningItem, on: boolean) => void;
  checkInOpen: boolean;
  checkInBody: () => ReactNode;
  /** Une saisie est ouverte : son « Enregistrer » est le seul bouton jaune */
  quiet: boolean;
}) {
  const c = useTheme();
  const [unfolded, setUnfolded] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const next = items.find((i) => !i.done);
  const progress = routineProgress(items);
  const left = routineLeft(items);
  const shown = current || unfolded || checkInOpen || !!menu;
  const menuItem = items.find((i) => i.key === menu);
  const tap = (i: MorningItem) => {
    setMenu(null);
    if (canOpen(i)) onOpen(i);
    else setMenu(i.key);
  };
  const plain = !!next && !stepOpens(next);
  const goLabel = plain ? 'Fait' : items.some((i) => i.done) ? 'Continuer' : 'Commencer';

  return (
    <View style={styles.section}>
      {current ? (
        <View style={styles.head}>
          <Text style={[styles.kicker, { color: c.textSecondary }]}>{ROUTINE_NAME.toUpperCase()}</Text>
          <Text style={[styles.progress, { color: c.accent }]}>{progress}</Text>
        </View>
      ) : (
        <View style={styles.line}>
          <Pressable
            onPress={() => (next ? tap(next) : setUnfolded(!unfolded))}
            accessibilityRole="button"
            accessibilityLabel={next ? `${ROUTINE_NAME}, ${progress}. ${left}. Ouvrir ${next.label}` : `${ROUTINE_NAME}, faite`}
            style={({ pressed }) => [styles.lineMain, pressed && styles.pressed]}>
            <Text style={[styles.title, { color: next ? c.text : c.textSecondary }]} numberOfLines={1}>
              {`${next ? '' : '✓ '}${ROUTINE_NAME} · ${progress}`}
            </Text>
            {left ? (
              <Text style={[styles.sub, { color: c.textSecondary }]} numberOfLines={2}>
                {left}
              </Text>
            ) : null}
          </Pressable>
          <Pressable
            onPress={() => setUnfolded(!unfolded)}
            accessibilityRole="button"
            aria-expanded={unfolded}
            accessibilityState={{ expanded: unfolded }}
            accessibilityLabel={unfolded ? 'Replier les étapes' : 'Voir les étapes'}
            style={({ pressed }) => [styles.chevronHit, pressed && styles.pressed]}>
            <Text style={[styles.chevron, { color: c.textSecondary }]}>{unfolded ? '⌃' : '⌄'}</Text>
          </Pressable>
        </View>
      )}

      {shown ? (
        <View style={styles.row}>
          {items.map((i) => {
            const on = current && i.key === next?.key;
            return (
              <Pressable
                key={i.key}
                onPress={() => tap(i)}
                onLongPress={i.kind === 'checkin' ? undefined : () => setMenu(i.key)}
                accessibilityRole="button"
                accessibilityLabel={`${i.label}${i.done ? ', fait' : on ? ', en cours' : ''}`}
                accessibilityHint={i.kind === 'checkin' ? undefined : 'Appui long : fait ou pas fait'}
                aria-expanded={i.kind === 'checkin' ? checkInOpen : undefined}
                style={({ pressed }) => [styles.tile, pressed && styles.pressed]}>
                <Ring icon={routineIcon(i)} on={on} done={i.done} />
                <Text style={[styles.tileLabel, { color: on ? c.accent : i.done ? c.textSecondary : c.text }]} numberOfLines={3}>
                  {i.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {menuItem ? <GhostMenu title={menuItem.label} onClose={() => setMenu(null)} actions={[[menuItem.done ? 'Pas fait' : 'Fait', () => onMark(menuItem, !menuItem.done)]]} /> : null}
      {checkInOpen ? <View style={styles.body}>{checkInBody()}</View> : null}

      {current && next && !(checkInOpen && next.kind === 'checkin') ? (
        <View style={styles.strip}>
          <View style={styles.lineMain}>
            <Text style={[styles.title, { color: c.text }]} numberOfLines={2}>
              {next.label}
            </Text>
            {next.hint ? (
              <Text style={[styles.sub, { color: c.textSecondary }]} numberOfLines={1}>
                {next.hint}
              </Text>
            ) : null}
          </View>
          <GoButton quiet={quiet} label={goLabel} title={next.label} onPress={() => (plain ? onMark(next, true) : onOpen(next))} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingBottom: 10 },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: 8, minHeight: 20 },
  kicker: { fontSize: 11, letterSpacing: 0.66 },
  progress: { marginLeft: 'auto', fontSize: 12 },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  lineMain: { flex: 1, minWidth: 0, gap: 3, minHeight: 44, justifyContent: 'center' },
  title: { fontSize: 15 },
  sub: { fontSize: 12, lineHeight: 17 },
  chevronHit: { width: 44, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  chevron: { fontSize: 14, width: 16, textAlign: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10, marginTop: 8 },
  tile: { width: '25%', alignItems: 'center', gap: 5, paddingHorizontal: 2 },
  tileLabel: { fontSize: 13, textAlign: 'center', lineHeight: 16 },
  body: { paddingTop: 12 },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 },
  pressed: { opacity: 0.6 },
});
