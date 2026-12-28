import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { LineIcon, type LineIconName } from '@/components/line-icon';
import { Unfold } from '@/components/ui';
import { Display, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatDuration, isValidTime, nearestIndex } from '@/logic';

export { shiftTime } from '@/logic';

/** Hauteur d'une ligne de roue ; la roue en montre trois, celle du milieu est la valeur choisie. */
const ITEM = 36;
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
/** Heures d'un coucher, de midi à midi : 23 et 00 se suivent. */
const NIGHT_HOURS = [...HOURS.slice(12), ...HOURS.slice(0, 12)];
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

/**
 * Roue de sélection : on la fait défiler (elle s'aimante sur une valeur) ou on touche une valeur.
 * Rien ne change tant que la roue n'a pas quitté la valeur affichée au départ : une heure à 07:12
 * reste 07:12 si on ne touche pas aux minutes. Ni boîte ni jaune : la bande grise est celle de `TimePair`.
 */
function Wheel({ values, selected, label, onSelect }: { values: string[]; selected: string; label: string; onSelect: (v: string) => void }) {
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
  // Roue repliée : un dernier défilement reçu après coup ne doit plus rien choisir (« Sans heure » redevenait 00:00).
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
      if (settle.current) clearTimeout(settle.current);
    };
  }, []);

  const pick = (i: number) => {
    const k = Math.max(0, Math.min(values.length - 1, i));
    if (k !== latest.current.current) latest.current.onSelect(values[k]);
  };

  return (
    <View style={styles.wheel}>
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
          if (!shown.current) return;
          // La roue est arrêtée depuis un instant : la valeur du milieu est choisie.
          settle.current = setTimeout(() => pick(Math.round(y / ITEM)), 140);
        }}>
        {values.map((v, i) => {
          const on = i === current;
          return (
            <Pressable
              key={v}
              onPress={() => {
                // Un défilement qui vient de finir (roue tout juste ouverte) ne reprend pas l'ancienne valeur après coup.
                if (settle.current) clearTimeout(settle.current);
                ref.current?.scrollTo({ y: i * ITEM, animated: true });
                pick(i);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              aria-selected={on}
              accessibilityLabel={`${label} ${v}`}
              style={styles.item}>
              <Text style={[styles.itemText, { color: on ? c.text : c.textSecondary }, on && styles.itemOn]}>{v}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Une heure à régler : roue des heures, roue des minutes, une bande grise en travers. */
function TimePair({ label, value, onChange, hours = HOURS }: { label: string; value: string; onChange: (v: string) => void; hours?: string[] }) {
  const c = useTheme();
  const [h, m] = isValidTime(value) ? value.split(':') : ['00', '00'];
  return (
    <View style={styles.pair}>
      <View pointerEvents="none" style={[styles.band, { backgroundColor: c.backgroundSelected }]} />
      <Wheel values={hours} selected={h} label={`${label}, heure`} onSelect={(v) => onChange(`${v}:${m}`)} />
      <Text style={[styles.colon, { color: c.textSecondary }]}>:</Text>
      <Wheel values={MINUTES.includes(m) ? MINUTES : [...MINUTES, m].sort()} selected={m} label={`${label}, minutes`} onSelect={(v) => onChange(`${h}:${v}`)} />
    </View>
  );
}

/**
 * Deux heures côte à côte (début et fin d'un bloc, coucher et lever) : on fait glisser, il n'y a rien d'autre à ouvrir
 * (lot 55a). `length` : durée en minutes, écrite à côté du second nom. Une minute hors des pas de 5 (07:12) garde sa place.
 * `night` : la première heure est un coucher, sa roue va de midi à midi pour passer minuit d'un cran.
 */
export function TimeWheels({
  labels,
  start,
  end,
  length,
  night,
  onStart,
  onEnd,
}: {
  labels: [string, string];
  start: string;
  end: string;
  length: number;
  night?: boolean;
  onStart: (v: string) => void;
  onEnd: (v: string) => void;
}) {
  const c = useTheme();
  return (
    <View>
      <View style={styles.pairs}>
        <Text style={[styles.pairLabel, { color: c.textSecondary }]}>{labels[0]}</Text>
        <Text style={[styles.pairLabel, { color: c.textSecondary }]}>{length > 0 ? `${labels[1]} · ${formatDuration(length)}` : labels[1]}</Text>
      </View>
      <View style={styles.pairs}>
        <TimePair label={labels[0]} value={start} onChange={onStart} hours={night ? NIGHT_HOURS : HOURS} />
        <TimePair label={labels[1]} value={end} onChange={onEnd} />
      </View>
    </View>
  );
}

/**
 * Heure d'un réglage enregistré tout de suite (rappels) : une ligne, et les roues dessous seulement quand on la touche,
 * sinon faire défiler la page pourrait changer l'heure sans qu'on le voie. `suggested` (lot 57b) : l'heure est facultative,
 * vide se lit « Sans heure » ; toucher la ligne pose celle-ci, et « Sans heure » sous les roues la retire.
 * `day` et `sub` (lot 57d1) : le jour dans sa colonne à gauche, une précision sous le nom.
 */
export function TimeRow({
  label,
  value,
  onChange,
  suggested,
  icon,
  day,
  sub,
  spoken = label,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  suggested?: string;
  icon?: LineIconName;
  /** « Lun. » ; '' : même jour que la ligne d'au-dessus */
  day?: string;
  sub?: string;
  /** Nom lu à la place de `label` (« Lundi, Pull A ») */
  spoken?: string;
}) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <View>
      <Pressable
        onPress={() => {
          if (!open && !value && suggested) onChange(suggested);
          setOpen(!open);
        }}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        accessibilityLabel={`${spoken} : ${value || 'sans heure'}`}
        style={({ pressed }) => [styles.line, day !== undefined && styles.dayLine, pressed && { opacity: 0.6 }]}>
        {day !== undefined ? <Text style={[styles.day, { color: c.textSecondary }]}>{day}</Text> : null}
        {icon ? <LineIcon name={icon} size={22} color={open ? c.text : c.textSecondary} /> : null}
        <View style={[styles.lineTexts, icon && styles.lineAfterIcon]}>
          <Text style={[styles.lineLabel, { color: c.text }]}>{label}</Text>
          {sub ? <Text style={[styles.lineSub, { color: c.textSecondary }]}>{sub}</Text> : null}
        </View>
        {open ? <LineIcon name="haut" size={20} color={c.textSecondary} /> : <Text style={[styles.lineValue, { color: value ? c.text : c.textSecondary }]}>{value || 'Sans heure'}</Text>}
      </Pressable>
      {open ? (
        <Unfold style={styles.pairs}>
          <TimePair label={spoken} value={value} onChange={onChange} />
        </Unfold>
      ) : null}
      {open && suggested ? (
        <Pressable
          onPress={() => {
            setOpen(false);
            onChange('');
          }}
          accessibilityRole="button"
          style={({ pressed }) => [styles.clear, pressed && { opacity: 0.6 }]}>
          <Text style={[styles.clearText, { color: c.textSecondary }]}>Sans heure</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pairs: { flexDirection: 'row', gap: Spacing.three },
  pair: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  pairLabel: { flex: 1, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  colon: { fontSize: 18, fontFamily: Display.semibold },
  wheel: { flex: 1, height: ITEM * 3, overflow: 'hidden' },
  band: { position: 'absolute', left: 0, right: 0, top: ITEM, height: ITEM, borderRadius: Radius.control },
  item: { height: ITEM, alignItems: 'center', justifyContent: 'center' },
  itemText: { fontSize: 17, fontFamily: Display.medium, fontVariant: ['tabular-nums'] },
  itemOn: { fontFamily: Display.semibold, fontSize: 19 },
  clear: { minHeight: 44, justifyContent: 'center', alignSelf: 'center', paddingHorizontal: Spacing.three },
  clearText: { fontSize: 15 },
  line: { flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: Spacing.two },
  dayLine: { minHeight: 64, gap: 12 },
  day: { width: 40, textAlign: 'center', fontSize: 14, lineHeight: 18 },
  lineTexts: { flex: 1, minWidth: 0 },
  lineLabel: { fontSize: 16, lineHeight: 21 },
  lineSub: { fontSize: 14, lineHeight: 19, marginTop: 1 },
  lineAfterIcon: { marginLeft: 6 },
  lineValue: { fontFamily: Display.medium, fontVariant: ['tabular-nums'], fontSize: 16, lineHeight: 21 },
});
