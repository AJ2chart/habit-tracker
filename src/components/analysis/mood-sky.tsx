import { useMemo } from 'react';
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { Relief, RELIEF_COLUMNS } from '@/components/relief';
import { SkyTitle } from '@/components/today/sky';
import { Gradients, MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { reliefAt } from '@/logic';

/** Hauteurs de la maquette (docs/maquettes/lot-45-tous-les-onglets.html) : ciel, humeur la plus basse, un point d'humeur. */
const HEIGHT = 300;
const LOW = 44;
const STEP = 23;
/** Pied du relief, qui se fond dans l'écran. */
const FOOT = 40;
const LINE = 2;

/** Ciel de l'Analyse (lot 49) : ce qui pèse le plus en grand, l'humeur de la période en relief. Toucher le titre montre tous les écarts. */
export function MoodSky({ title, line, noted, points, period, onOpen }: { title: string; line: string; noted: string; points: number[]; period: string; onOpen: () => void }) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const heights = useMemo(() => (points.length ? Array.from({ length: RELIEF_COLUMNS + 1 }, (_, i) => LOW + reliefAt(points, i / RELIEF_COLUMNS) * STEP) : []), [points]);
  return (
    <View style={{ height: HEIGHT + top, backgroundColor: c.background, backgroundImage: Gradients.skyGlow }}>
      {points.length ? (
        <View {...{ dataSet: { decor: 'ciel' } }} style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none" accessible accessibilityRole="image" accessibilityLabel={`Ton humeur en relief, ${period}`}>
          <Relief heights={heights} width={width} fill="#191612" line={c.accent} lineWidth={LINE} />
          <View style={[styles.foot, { backgroundImage: 'linear-gradient(180deg, rgba(11,11,12,0) 0%, #0B0B0C 100%)' }]} />
        </View>
      ) : (
        <Image source={require('@/assets/images/ciel/collines.png')} resizeMode="stretch" style={styles.hills} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      )}
      <View style={[styles.content, { paddingTop: top }]}>
        <View style={styles.bar}>
          <Text style={styles.barText}>Analyse</Text>
          <Text style={styles.barText}>{noted}</Text>
        </View>
        <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Ce qui pèse le plus sur tes journées : ${title}. ${line}. Voir tous les écarts`} style={({ pressed }) => pressed && styles.pressed}>
          <SkyTitle sub="Ce qui pèse le plus sur tes journées" title={title} />
          <View style={styles.line}>
            <Text style={styles.lineText}>{line}</Text>
            <LineIcon name="droite" size={16} color="#D5D1C7" />
          </View>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  foot: { position: 'absolute', left: 0, right: 0, bottom: 0, height: FOOT },
  hills: { position: 'absolute', left: 0, right: 0, bottom: 0, width: '100%', height: 96 },
  content: { flex: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 24 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, marginTop: 14 },
  barText: { fontSize: 16, color: '#D5D1C7' },
  pressed: { opacity: 0.6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  lineText: { flexShrink: 1, fontSize: 15, lineHeight: 20, color: '#D5D1C7' },
});
