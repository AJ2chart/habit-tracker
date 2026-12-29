import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { LineIcon, type LineIconName } from '@/components/line-icon';
import { Glyph, rowStyles } from '@/components/today/activity-parts';
import { Display, Gradients, MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { currentLabel, isMissed, isMorningOver, isSessionRunning, partialLabel, ROUTINE_NAME, routineIcon, routineLeft, routineProgress, tapChecks, type Activity, type ActivityIcon, type Data, type MorningItem, type Slot } from '@/logic';

/** Marge de l'écran, de chaque côté. */
const EDGE = 24;
/** Largeur prudente d'une lettre des noms d'étapes (13 px). */
const LETTER = 6.8;

const NUM = { fontFamily: Display.regular, fontVariant: ['tabular-nums' as const] };

/** Libellé d'une activité pour un lecteur d'écran : « Titre, 18:00 à 18:45, en cours. Cocher » pour un bloc (ou « Décocher », « Ouvrir »). */
function activityLabel(a: Activity, state: string, tap: string) {
  return a.kind === 'slot' ? `${a.title}, ${a.time} à ${a.end}${state}. ${tap}` : `${a.title}${a.time ? `, ${a.time}` : ''}${state}`;
}

/** Une ligne du jour : icône, nom, heure ou état à droite. Ni fond ni trait ; la toucher ouvre. */
function Line({
  icon,
  mark,
  title,
  sub,
  miss,
  value,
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
  /** Oubli : la petite ligne « Pas fait : … » (lot 45c), ou sans elle le signe `mark` (lot 51), passe en rouge clair */
  miss?: boolean;
  value?: string;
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
      style={({ pressed }) => [rowStyles.line, !!sub && styles.tall, lit && styles.lit, pressed && styles.pressed]}>
      <View style={rowStyles.icon}>{mark ? <LineIcon name={mark} color={miss && !sub ? c.miss : soft} /> : <Glyph icon={icon!} color={soft} />}</View>
      <View style={styles.main}>
        <Text style={[rowStyles.title, { color: lit ? c.accent : dim ? c.textSecondary : c.text }]} numberOfLines={2}>
          {title}
        </Text>
        {sub ? (
          <Text style={[styles.sub, { color: miss ? c.miss : c.textSecondary }]} numberOfLines={2}>
            {sub}
          </Text>
        ) : null}
      </View>
      {value ? <Text style={[rowStyles.value, NUM, { color: soft }]}>{value}</Text> : null}
    </Pressable>
  );
}

/**
 * Sous le ciel (lot 44b) : les étapes de la routine en une rangée tant qu'elle est l'action du moment, puis les
 * activités du jour, une ligne chacune ; celle du ciel, l'activité du moment, est éclairée (lot 44f). Chacune
 * reste à sa place (lot 51) : faite, elle est grise avec une coche ; pas faite, un « ! » cerclé remplace son icône. Appui long sur une étape ou un bloc : ses actions.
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
  onStepMenu,
  onOpen,
  onSlotMenu,
  onAdd,
  opens = false,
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
  /** Appui long : ouvre le menu de l'étape ou du bloc */
  onStepMenu: (i: MorningItem) => void;
  onOpen: (a: Activity) => void;
  onSlotMenu: (s: Slot) => void;
  onAdd: () => void;
  /** Toucher une activité l'ouvre toujours, sans la cocher (« Prépare ta journée », lot 54a) */
  opens?: boolean;
}) {
  const c = useTheme();
  const [stepsOpen, setStepsOpen] = useState(false);
  const next = routine.find((i) => !i.done);
  const held = routine.length > 0 && !next;
  const tapStep = (i: MorningItem) => (canOpenStep(i) ? onStep(i) : onStepMenu(i));
  // Quatre étapes par rangée, dans les marges de l'écran (lot 51b) ; un peu plus large si un mot serait coupé.
  const cell = (Math.min(useWindowDimensions().width, MaxContentWidth) - 2 * EDGE) / 4;
  const wide = routine.some((i) => i.label.split(/\s+/).some((w) => w.length * LETTER > cell));
  const steps = (
    <View style={[styles.steps, wide && styles.stepsWide]}>
      {routine.map((i) => {
        const on = routineCurrent && i.key === next?.key;
        return (
          <Pressable
            key={i.key}
            onPress={() => tapStep(i)}
            onLongPress={i.kind === 'checkin' ? undefined : () => onStepMenu(i)}
            accessibilityRole="button"
            accessibilityLabel={`${i.label}${i.done ? ', fait' : on ? ', en cours' : ''}`}
            accessibilityHint={i.kind === 'checkin' ? undefined : i.kind === 'session' ? 'Appui long : fait ou pas fait, modifier' : 'Appui long : fait ou pas fait'}
            style={({ pressed }) => [styles.step, pressed && styles.pressed]}>
            <View style={styles.stepIcon}>{i.done ? <LineIcon name="coche" size={24} color={c.textSecondary} /> : <Glyph icon={routineIcon(i)} size={24} color={on ? c.accent : c.textSecondary} />}</View>
            <Text style={[styles.stepLabel, { color: on ? c.text : c.textSecondary }]} numberOfLines={3}>
              {i.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
  const row = (a: Activity) => {
    // Séance laissée en route aujourd'hui : « en cours », jamais « pas fait ».
    const lit = a.key === heroKey;
    const value = lit ? currentLabel(data, a, day, today, now) : '';
    const state = lit ? (value === a.time ? '' : value) : a.done ? 'fait' : day === today && isSessionRunning(data, a) ? 'en cours' : isMissed(a, day, today, now) ? 'pas fait' : '';
    const miss = state === 'pas fait';
    // Séance finie avant la fin (lot 58b) : « 5 sur 7 », jamais montrée comme complète.
    const partial = a.done && a.kind === 'slot' ? partialLabel(data, a.slot) : '';
    return (
      <Line
        key={a.key}
        icon={a.icon}
        mark={a.done ? 'coche' : miss ? 'pas-fait' : undefined}
        title={a.title}
        value={a.done ? partial || undefined : state === 'en cours' ? state : a.time}
        dim={a.done}
        miss={miss}
        lit={lit}
        label={activityLabel(a, partial ? `, fait, ${partial}` : state && `, ${state}`, !opens && tapChecks(a, day, today) ? (a.done ? 'Décocher' : 'Cocher') : 'Ouvrir')}
        hint={a.kind === 'slot' ? 'Appui long : déplacer, modifier, supprimer' : undefined}
        onPress={() => onOpen(a)}
        onLongPress={a.kind === 'slot' ? () => onSlotMenu(a.slot) : undefined}
      />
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
      {next && !routineCurrent && stepsOpen ? steps : null}
      {held ? (
        <Line mark="coche" title={ROUTINE_NAME} dim label={`${ROUTINE_NAME}, faite`} expanded={stepsOpen} onPress={() => setStepsOpen(!stepsOpen)} />
      ) : null}
      {held && stepsOpen ? steps : null}
      {plannedSteps ? <Line icon="checkin" title={ROUTINE_NAME} value={`${plannedSteps} étapes`} label={`${ROUTINE_NAME}, ${plannedSteps} étapes`} /> : null}
      {items.map(row)}
      {day === today && !items.some((a) => a.kind === 'slot') ? (
        <Pressable onPress={onAdd} accessibilityRole="button" accessibilityLabel="Rien de prévu · Planifier un bloc" style={({ pressed }) => [rowStyles.line, pressed && styles.pressed]}>
          <Text style={[styles.sub, { color: c.textSecondary }]}>+ Rien de prévu · Planifier un bloc</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  tall: { minHeight: 58 },
  // Déborde des marges de l'écran, sans carte ni coins.
  lit: { marginHorizontal: -EDGE, paddingHorizontal: EDGE, backgroundImage: Gradients.now },
  main: { flex: 1, minWidth: 0 },
  sub: { fontSize: 14, lineHeight: 18 },
  routineLine: { flexDirection: 'row', alignItems: 'center' },
  chevron: { width: 36, height: 44, alignItems: 'flex-end', justifyContent: 'center' },
  steps: { flexDirection: 'row', flexWrap: 'wrap', paddingBottom: 4 },
  stepsWide: { marginHorizontal: -12 },
  step: { width: '25%', alignItems: 'center', gap: 5, minHeight: 64, paddingTop: 4 },
  stepIcon: { height: 28, alignItems: 'center', justifyContent: 'center' },
  stepLabel: { fontSize: 13, lineHeight: 16, textAlign: 'center' },
  pressed: { opacity: 0.6 },
});
