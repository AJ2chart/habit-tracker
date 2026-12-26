import type { ReactNode } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { longDay } from '@/components/day/day-detail';
import { Gradients, MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { sunHeight, type WeekColumn, type WeekPlanDay } from '@/logic';

/** Hauteurs de la maquette (docs/maquettes/lot-45-tous-les-onglets.html) : ciel, collines, course des soleils. */
const HEIGHT = 300;
const HILLS = 96;
const SUNS = 130;
const SUN = 28;
const EMPTY = 14;

const spoken = (d: WeekPlanDay) =>
  d.state === 'vide' ? 'rien de prévu' : d.state === 'avenir' ? 'à venir' : `planning tenu à ${d.pct} %${d.state === 'aujourdhui' ? ' pour l’instant' : ''}`;

/** Le soleil d'un jour. `selected` : anneau clair autour ; aujourd'hui, un anneau jaune le remplace quand un autre jour est choisi. */
function Sun({ d, selected }: { d: WeekPlanDay; selected: boolean }) {
  const c = useTheme();
  const outline = d.state === 'vide' || d.state === 'avenir';
  const size = d.state === 'vide' ? EMPTY : SUN;
  // À venir : à mi-hauteur, sans rien annoncer ; vide : sur l'horizon.
  const up = d.state === 'avenir' ? sunHeight(50) : d.pct == null ? 0 : sunHeight(d.pct);
  const ring = selected ? c.text : d.state === 'aujourdhui' ? c.accent : null;
  const ringSize = size + 10;
  return (
    <View style={[styles.sunBox, { bottom: up * (SUNS - SUN) }]}>
      {ring ? <View style={{ position: 'absolute', width: ringSize, height: ringSize, borderRadius: ringSize, borderWidth: 2, borderColor: ring }} /> : null}
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size,
          backgroundColor: outline ? undefined : d.low ? c.miss : c.accent,
          borderWidth: outline ? 1.5 : 0,
          borderColor: d.state === 'avenir' ? '#D5D1C7' : c.textSecondary,
        }}
      />
    </View>
  );
}

/** Ciel de la Semaine (lot 47) : un soleil par jour, d'autant plus haut que le planning du jour est tenu. */
export function WeekSky({ bar, title, days, selected, onSelect }: { bar: ReactNode; title: ReactNode; days: WeekColumn[]; selected: string; onSelect: (day: string) => void }) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  return (
    <View style={{ height: HEIGHT + top, backgroundColor: c.background, backgroundImage: Gradients.skyDay }}>
      <Image source={require('@/assets/images/ciel/collines.png')} resizeMode="stretch" style={styles.hills} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      <View style={[styles.content, { paddingTop: top }]}>
        {bar}
        {title}
        <View style={styles.suns}>
          {days.map((d) => (
            <Pressable
              key={d.day}
              onPress={() => onSelect(d.day)}
              accessibilityRole="button"
              accessibilityState={{ selected: d.day === selected }}
              accessibilityLabel={`${longDay(d.day)} : ${spoken(d)}`}
              style={styles.sunCol}>
              <Sun d={d} selected={d.day === selected} />
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hills: { position: 'absolute', left: 0, right: 0, bottom: 0, width: '100%', height: HILLS },
  content: { flex: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 24 },
  suns: { position: 'absolute', left: 24, right: 24, bottom: 34, height: SUNS, flexDirection: 'row' },
  sunCol: { flex: 1 },
  sunBox: { position: 'absolute', left: 0, right: 0, height: SUN, alignItems: 'center', justifyContent: 'center' },
});
