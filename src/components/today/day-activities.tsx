import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LineIcon, type LineIconName } from '@/components/line-icon';
import { GhostMenu, Glyph, SlotMenu, type RemoveMode } from '@/components/today/activity-parts';
import { Display, Gradients } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { currentLabel, isMissed, isMorningOver, isSessionRunning, ROUTINE_NAME, routineIcon, routineLeft, routineProgress, type Activity, type ActivityIcon, type Data, type MorningItem, type Slot } from '@/logic';

const NUM = { fontFamily: Display.regular, fontVariant: ['tabular-nums' as const] };

/** Libellé d'une activité pour un lecteur d'écran : « Titre, 18:00 à 18:45, en cours. Ouvrir » pour un bloc. */
function activityLabel(a: Activity, state: string) {
  return a.kind === 'slot' ? `${a.title}, ${a.time} à ${a.end}${state}. Ouvrir` : `${a.title}${a.time ? `, ${a.time}` : ''}${state}`;
}

/** Une ligne du jour : icône, nom, heure ou état à droite. Ni fond ni trait ; la toucher ouvre. */
function Line({
  icon,
  mark,
  title,
  sub,
  miss,
  value,
  fold,
  dim,
  lit,
  label,
  expanded,
  hint,
  onPress,
  onLongPress,
}: {
  icon?: ActivityIcon;
  /** Signe à la place de l'icône (coche, flèche) */
  mark?: LineIconName;
  title: string;
  sub?: string;
  /** Oubli : la petite ligne « Pas fait : … », ou « non fait » à droite, passe en rouge clair (lot 45c) */
  miss?: boolean;
  value?: string;
  /** Flèche à droite : la ligne se déplie */
  fold?: LineIconName;
  dim?: boolean;
  /** Activité du moment (lot 44f) : tout en jaune, sur une lumière rasante d'un bord à l'autre de l'écran */
  lit?: boolean;
  label: string;
  expanded?: boolean;
  hint?: string;
  onPress?: () => void;
  onLongPress?: () => void;
}) {
  const c = useTheme();
  const soft = lit ? c.accent : c.textSecondary;
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={label}
      accessibilityHint={hint}
      aria-expanded={expanded}
      accessibilityState={expanded == null ? undefined : { expanded }}
      style={({ pressed }) => [styles.line, !!sub && styles.tall, lit && styles.lit, pressed && styles.pressed]}>
      <View style={styles.icon}>{mark ? <LineIcon name={mark} color={soft} /> : <Glyph icon={icon!} color={soft} />}</View>
      <View style={styles.main}>
        <Text style={[styles.title, { color: lit ? c.accent : dim ? c.textSecondary : c.text }]} numberOfLines={2}>
          {title}
        </Text>
        {sub ? (
          <Text style={[styles.sub, { color: miss ? c.miss : c.textSecondary }]} numberOfLines={2}>
            {sub}
          </Text>
        ) : null}
      </View>
      {value ? <Text style={[styles.value, NUM, { color: miss && !sub ? c.miss : soft }]}>{value}</Text> : null}
      {fold ? <LineIcon name={fold} color={c.textSecondary} /> : null}
    </Pressable>
  );
}

/**
 * Sous le ciel (lot 44b) : les étapes de la routine en une rangée tant qu'elle est l'action du moment, puis les
 * activités du jour, une ligne chacune ; celle du ciel, l'activité du moment, est éclairée (lot 44f). Dès deux activités
 * faites, elles se regroupent en « 3 activités faites », à déplier. Appui long sur une étape ou un bloc : ses actions.
 */
export function DayActivities({
  data,
  routine,
  routineCurrent,
  plannedSteps,
  items,
  heroKey,
  day,
  today,
  now,
  canOpenStep,
  onStep,
  onMark,
  onOpen,
  onToggleSlot,
  onPlanSlot,
  onRemoveSlot,
  onAdd,
  menu,
  setMenu,
}: {
  data: Data;
  routine: MorningItem[];
  routineCurrent: boolean;
  /** Jour à venir : nombre d'étapes de la routine prévue ; 0 sans routine */
  plannedSteps: number;
  items: Activity[];
  /** Activité affichée dans le ciel : sa ligne est éclairée */
  heroKey: string | null;
  day: string;
  today: string;
  now: string;
  /** L'étape a un écran à ouvrir ce jour-là ; sinon, la toucher montre Fait / Pas fait */
  canOpenStep: (i: MorningItem) => boolean;
  onStep: (i: MorningItem) => void;
  onMark: (i: MorningItem, on: boolean) => void;
  onOpen: (a: Activity) => void;
  onToggleSlot: (s: Slot) => void;
  onPlanSlot: (s: Slot) => void;
  onRemoveSlot: (s: Slot, mode: RemoveMode) => void;
  onAdd: () => void;
  /** Étape ou bloc dont les actions (appui long) sont affichées */
  menu: string | null;
  setMenu: (k: string | null) => void;
}) {
  const c = useTheme();
  const [stepsOpen, setStepsOpen] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const next = routine.find((i) => !i.done);
  const held = routine.length > 0 && !next;
  const done = items.filter((a) => a.done);
  const left = items.filter((a) => !a.done);
  const doneCount = done.length + (held ? 1 : 0);
  const grouped = doneCount > 1;
  const showDone = !grouped || doneOpen;
  const menuStep = routine.find((i) => i.key === menu);
  const menuSlot = items.find((a): a is Extract<Activity, { kind: 'slot' }> => a.kind === 'slot' && a.key === menu)?.slot;
  const tapStep = (i: MorningItem) => {
    setMenu(null);
    if (canOpenStep(i)) onStep(i);
    else setMenu(i.key);
  };
  const steps = (
    <View>
      <View style={styles.steps}>
        {routine.map((i) => {
          const on = routineCurrent && i.key === next?.key;
          return (
            <Pressable
              key={i.key}
              onPress={() => tapStep(i)}
              onLongPress={i.kind === 'checkin' ? undefined : () => setMenu(i.key)}
              accessibilityRole="button"
              accessibilityLabel={`${i.label}${i.done ? ', fait' : on ? ', en cours' : ''}`}
              accessibilityHint={i.kind === 'checkin' ? undefined : 'Appui long : fait ou pas fait'}
              style={({ pressed }) => [styles.step, pressed && styles.pressed]}>
              <View style={styles.stepIcon}>{i.done ? <LineIcon name="coche" size={24} color={c.accent} /> : <Glyph icon={routineIcon(i)} size={24} color={on ? c.accent : c.textSecondary} />}</View>
              <Text style={[styles.stepLabel, { color: on ? c.text : c.textSecondary }]} numberOfLines={3}>
                {i.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {menuStep ? <GhostMenu title={menuStep.label} onClose={() => setMenu(null)} actions={[[menuStep.done ? 'Pas fait' : 'Fait', () => onMark(menuStep, !menuStep.done)]]} /> : null}
    </View>
  );
  const slotMenu = menuSlot ? <SlotMenu slot={menuSlot} onClose={() => setMenu(null)} onToggle={() => onToggleSlot(menuSlot)} onPlan={() => onPlanSlot(menuSlot)} onRemove={(mode) => onRemoveSlot(menuSlot, mode)} /> : null;
  const row = (a: Activity) => {
    // Séance laissée en route aujourd'hui : « en cours », jamais « non fait ».
    const lit = a.key === heroKey;
    const value = lit ? currentLabel(data, a, day, today, now) : '';
    const state = lit ? (value === a.time ? '' : value) : a.done ? 'fait' : day === today && isSessionRunning(data, a) ? 'en cours' : isMissed(a, day, today, now) ? 'non fait' : '';
    return (
      <View key={a.key}>
        <Line
          icon={a.icon}
          title={a.title}
          value={state || a.time}
          dim={a.done}
          miss={state === 'non fait'}
          lit={lit}
          label={activityLabel(a, state && `, ${state}`)}
          hint={a.kind === 'slot' ? 'Appui long : fait, planifier, retirer' : undefined}
          onPress={() => onOpen(a)}
          onLongPress={a.kind === 'slot' ? () => setMenu(a.key) : undefined}
        />
        {menu === a.key ? slotMenu : null}
      </View>
    );
  };

  const over = isMorningOver(data, day, today, now);

  return (
    <View>
      {routineCurrent ? steps : null}
      {next && !routineCurrent ? (
        <View style={styles.routineLine}>
          <View style={styles.flex}>
            <Line icon="checkin" title={ROUTINE_NAME} sub={routineLeft(routine, over)} miss={over} value={routineProgress(routine)} label={`${ROUTINE_NAME}, ${routineProgress(routine)}. ${routineLeft(routine, over)}. Ouvrir ${next.label}`} onPress={() => tapStep(next)} />
          </View>
          <Pressable
            onPress={() => setStepsOpen(!stepsOpen)}
            accessibilityRole="button"
            aria-expanded={stepsOpen}
            accessibilityState={{ expanded: stepsOpen }}
            accessibilityLabel={stepsOpen ? 'Replier les étapes' : 'Voir les étapes'}
            style={({ pressed }) => [styles.chevron, pressed && styles.pressed]}>
            <LineIcon name={stepsOpen ? 'haut' : 'bas'} color={c.textSecondary} />
          </Pressable>
        </View>
      ) : null}
      {next && !routineCurrent && (stepsOpen || menuStep) ? steps : null}
      {grouped ? (
        <Line mark={doneOpen ? 'haut' : 'coche'} title={doneOpen ? 'Replier' : `${doneCount} activités faites`} fold={doneOpen ? undefined : 'bas'} dim label={doneOpen ? 'Replier les activités faites' : `${doneCount} activités faites`} expanded={doneOpen} onPress={() => setDoneOpen(!doneOpen)} />
      ) : null}
      {showDone && held ? (
        <Line mark="coche" title={`${ROUTINE_NAME}, faite`} fold={stepsOpen ? 'haut' : 'bas'} dim label={`${ROUTINE_NAME}, faite`} expanded={stepsOpen} onPress={() => setStepsOpen(!stepsOpen)} />
      ) : null}
      {showDone && held && stepsOpen ? steps : null}
      {showDone ? done.map(row) : null}
      {plannedSteps ? <Line icon="checkin" title={ROUTINE_NAME} value={`${plannedSteps} étapes`} label={`${ROUTINE_NAME}, ${plannedSteps} étapes`} /> : null}
      {left.map(row)}
      {day === today && !items.some((a) => a.kind === 'slot') ? (
        <Pressable onPress={onAdd} accessibilityRole="button" accessibilityLabel="Rien de prévu · Planifier un bloc" style={({ pressed }) => [styles.line, pressed && styles.pressed]}>
          <Text style={[styles.sub, { color: c.textSecondary }]}>+ Rien de prévu · Planifier un bloc</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 44 },
  tall: { minHeight: 58 },
  // Déborde des marges de l'écran (24), sans carte ni coins.
  lit: { marginHorizontal: -24, paddingHorizontal: 24, backgroundImage: Gradients.now },
  icon: { width: 24, alignItems: 'center' },
  main: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, lineHeight: 21 },
  sub: { fontSize: 14, lineHeight: 18 },
  value: { fontSize: 15 },
  routineLine: { flexDirection: 'row', alignItems: 'center' },
  chevron: { width: 36, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  // Quatre étapes par rangée, un peu plus larges que les lignes pour que les noms longs tiennent.
  steps: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -12, paddingBottom: 4 },
  step: { width: '25%', alignItems: 'center', gap: 5, minHeight: 64, paddingHorizontal: 2, paddingTop: 4 },
  stepIcon: { height: 28, alignItems: 'center', justifyContent: 'center' },
  stepLabel: { fontSize: 13, lineHeight: 16, textAlign: 'center' },
  pressed: { opacity: 0.6 },
});
