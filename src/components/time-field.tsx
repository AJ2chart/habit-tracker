import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Display, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDuration, isValidTime, nearestIndex, stepTime, toMin } from '@/logic';

export { shiftTime, splitTime } from '@/logic';

/** Délai avant la répétition quand on garde le doigt sur −/+, puis intervalle entre deux pas. */
const HOLD_DELAY = 400;
const REPEAT_EVERY = 110;

/** Nombre maximal de pas d'affilée en gardant le doigt appuyé (10 h) : filet de sécurité. */
const MAX_REPEAT = 40;

/**
 * Bouton −/+ : un appui = un pas ; garder le doigt dessus fait défiler.
 * Une seule boucle à la fois, arrêtée au relâcher, à l'interruption du geste,
 * au démontage, et dans tous les cas au bout de MAX_REPEAT pas.
 */
function StepButton({ dir, label, onStep }: { dir: 1 | -1; label: string; onStep: (dir: 1 | -1) => void }) {
  const c = useTheme();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Numéro du geste en cours : une boucle d'un ancien geste s'arrête d'elle-même. */
  const gesture = useRef(0);
  const latest = useRef(onStep);
  useEffect(() => {
    latest.current = onStep;
  });

  const stop = useCallback(() => {
    gesture.current++;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  /** Le défilement a-t-il commencé pendant ce geste ? Sinon, le relâcher compte pour un seul pas. */
  const repeated = useRef(false);

  const start = () => {
    stop();
    repeated.current = false;
    const id = gesture.current;
    let count = 0;
    const tick = () => {
      if (gesture.current !== id || ++count > MAX_REPEAT) return stop();
      repeated.current = true;
      latest.current(dir);
      timer.current = setTimeout(tick, REPEAT_EVERY);
    };
    timer.current = setTimeout(tick, HOLD_DELAY);
  };

  // Appui court : un pas (au relâcher, ce qui marche aussi quand l'appui est trop bref pour
  // déclencher onPressIn, comme un clic sur le web). Appui long : le défilement a déjà fait les pas.
  const single = () => {
    if (!repeated.current) latest.current(dir);
    repeated.current = false;
  };

  return (
    <Pressable
      onPressIn={start}
      onPressOut={stop}
      onPress={single}
      onBlur={stop}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.step, { backgroundColor: pressed ? c.backgroundSelected : c.backgroundElement }]}>
      <Text style={[styles.stepText, { color: c.text }]}>{dir > 0 ? '+' : '−'}</Text>
    </Pressable>
  );
}

/** Hauteur d'une ligne de roue ; la roue en montre trois, celle du milieu est la valeur choisie. */
const ITEM = 36;
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

/**
 * Roue de sélection : on la fait défiler (elle s'aimante sur une valeur) ou on touche une valeur.
 * Rien ne change tant que la roue n'a pas quitté la valeur affichée au départ : une heure à 07:12
 * reste 07:12 si on ne touche pas aux minutes. `plain` : sans boîte ni jaune (fiche d'un bloc).
 */
function Wheel({ values, selected, label, onSelect, plain }: { values: string[]; selected: string; label: string; onSelect: (v: string) => void; plain?: boolean }) {
  const c = useTheme();
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = nearestIndex(values, selected);
  const latest = useRef({ current, onSelect });
  useEffect(() => {
    latest.current = { current, onSelect };
  });
  // Place la roue sur la valeur (à l'ouverture, ou quand l'heure change par −/+).
  useEffect(() => {
    ref.current?.scrollTo({ y: current * ITEM, animated: false });
  }, [current]);
  useEffect(() => () => {
    if (settle.current) clearTimeout(settle.current);
  }, []);

  const pick = (i: number) => {
    const k = Math.max(0, Math.min(values.length - 1, i));
    if (k !== latest.current.current) latest.current.onSelect(values[k]);
  };

  return (
    <View style={[styles.wheel, plain ? styles.wheelPlain : { borderColor: c.line }]}>
      {plain ? null : <View pointerEvents="none" style={[styles.band, { backgroundColor: c.backgroundSelected, borderColor: c.accent }]} />}
      <ScrollView
        ref={ref}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM}
        decelerationRate="fast"
        scrollEventThrottle={32}
        contentContainerStyle={{ paddingVertical: ITEM }}
        onScroll={(e) => {
          const y = e.nativeEvent.contentOffset.y;
          if (settle.current) clearTimeout(settle.current);
          // La roue est arrêtée depuis un instant : la valeur du milieu est choisie.
          settle.current = setTimeout(() => pick(Math.round(y / ITEM)), 140);
        }}>
        {values.map((v, i) => {
          const on = i === current;
          return (
            <Pressable
              key={v}
              onPress={() => {
                ref.current?.scrollTo({ y: i * ITEM, animated: true });
                pick(i);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              aria-selected={on}
              accessibilityLabel={`${label} ${v}`}
              style={styles.item}>
              <Text style={[styles.itemText, { color: on ? (plain ? c.text : c.accent) : c.textSecondary }, on && styles.itemOn]}>{v}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/**
 * Champ d'heure : −/+ par pas de 15 min (garder le doigt pour défiler) pour l'ajustement fin ;
 * toucher l'heure ouvre deux roues juste en dessous (heures, puis minutes par pas de 5).
 * Pas de clavier : rien ne peut être recouvert.
 */
export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);

  const step = (dir: 1 | -1) => {
    const next = stepTime(latest.current, dir);
    latest.current = next;
    onChange(next);
  };
  const set = (h: string, m: string) => {
    const next = `${h}:${m}`;
    if (isValidTime(next) && next !== latest.current) {
      latest.current = next;
      onChange(next);
    }
  };
  const [h, m] = isValidTime(value) ? value.split(':') : ['00', '00'];

  return (
    <View style={{ gap: 4, flex: 1 }}>
      <Text style={{ color: c.textSecondary, fontSize: 13 }}>{label}</Text>
      <View style={[styles.field, { backgroundColor: c.background, borderColor: open ? c.accent : c.line, borderWidth: open ? 2 : 1 }]}>
        <StepButton dir={-1} label={`${label} : 15 minutes plus tôt`} onStep={step} />
        <Pressable
          onPress={() => setOpen(!open)}
          // Appui long : ouvre les roues aussi (le relâcher ne les referme pas : onPress n'est pas appelé après un appui long).
          onLongPress={() => setOpen(true)}
          delayLongPress={350}
          accessibilityRole="button"
          aria-expanded={open}
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`${label} : ${value}`}
          accessibilityHint={open ? 'Touche pour fermer les roues' : "Touche ou maintiens le doigt pour choisir l'heure avec les roues"}
          style={styles.timeBox}>
          <Text style={[styles.time, { color: c.text }]}>{value}</Text>
        </Pressable>
        <StepButton dir={1} label={`${label} : 15 minutes plus tard`} onStep={step} />
      </View>
      {open ? (
        <View style={styles.wheels}>
          <Wheel values={HOURS} selected={h} label={`${label}, heure`} onSelect={(v) => set(v, latest.current.split(':')[1] ?? '00')} />
          <Text style={[styles.colon, { color: c.textSecondary }]}>:</Text>
          <Wheel values={MINUTES} selected={m} label={`${label}, minutes`} onSelect={(v) => set(latest.current.split(':')[0] ?? '00', v)} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Début et fin d'un bloc sur les mêmes roues, traversées par une seule bande grise (lot 55a) : on fait glisser, il n'y a
 * rien d'autre à ouvrir. La durée est écrite à côté de « Fin ». Une minute hors des pas de 5 (07:12) garde sa place.
 */
export function TimeWheels({ start, end, onStart, onEnd }: { start: string; end: string; onStart: (v: string) => void; onEnd: (v: string) => void }) {
  const c = useTheme();
  const length = toMin(end) - toMin(start);
  const wheels = (label: string, value: string, onChange: (v: string) => void) => {
    const [h, m] = value.split(':');
    return (
      <View style={styles.pair}>
        <Wheel plain values={HOURS} selected={h} label={`${label}, heure`} onSelect={(v) => onChange(`${v}:${m}`)} />
        <Text style={[styles.colon, { color: c.textSecondary }]}>:</Text>
        <Wheel plain values={MINUTES.includes(m) ? MINUTES : [...MINUTES, m].sort()} selected={m} label={`${label}, minutes`} onSelect={(v) => onChange(`${h}:${v}`)} />
      </View>
    );
  };
  return (
    <View>
      <View style={styles.pairs}>
        <Text style={[styles.pairLabel, { color: c.textSecondary }]}>Début</Text>
        <Text style={[styles.pairLabel, { color: c.textSecondary }]}>{length > 0 ? `Fin · ${formatDuration(length)}` : 'Fin'}</Text>
      </View>
      <View style={styles.pairs}>
        <View pointerEvents="none" style={[styles.band, styles.bandWide, { backgroundColor: c.backgroundSelected }]} />
        {wheels('Début', start, onStart)}
        {wheels('Fin', end, onEnd)}
      </View>
    </View>
  );
}

/** Deux champs d'heure côte à côte. */
export function TimeRange({
  startLabel,
  endLabel,
  start,
  end,
  onStart,
  onEnd,
}: {
  startLabel: string;
  endLabel: string;
  start: string;
  end: string;
  onStart: (v: string) => void;
  onEnd: (v: string) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: Spacing.two }}>
      <TimeField label={startLabel} value={start} onChange={onStart} />
      <TimeField label={endLabel} value={end} onChange={onEnd} />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { borderRadius: Radius.control, padding: 3, flexDirection: 'row', alignItems: 'center', gap: 2 },
  // 38 px de large (44 de haut) : l'heure tient entière entre − et + même au petit écran (360 px, deux champs côte à côte).
  step: { width: 38, height: 44, borderRadius: Radius.control - 2, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontSize: 22, fontWeight: '500', lineHeight: 26 },
  timeBox: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 44 },
  time: { fontSize: 18, fontFamily: Display.semibold, fontVariant: ['tabular-nums'], textAlign: 'center' },
  pairs: { flexDirection: 'row', gap: Spacing.four },
  pair: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  pairLabel: { flex: 1, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  wheelPlain: { borderWidth: 0 },
  bandWide: { left: 0, right: 0, borderWidth: 0, borderRadius: Radius.control },
  wheels: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  colon: { fontSize: 18, fontFamily: Display.semibold },
  wheel: { flex: 1, height: ITEM * 3, borderWidth: 1, borderRadius: Radius.control, overflow: 'hidden' },
  band: { position: 'absolute', left: 4, right: 4, top: ITEM, height: ITEM, borderRadius: 8, borderWidth: 1 },
  item: { height: ITEM, alignItems: 'center', justifyContent: 'center' },
  itemText: { fontSize: 17, fontFamily: Display.medium, fontVariant: ['tabular-nums'] },
  itemOn: { fontFamily: Display.semibold, fontSize: 19 },
});
