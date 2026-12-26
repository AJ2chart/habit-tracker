import { memo } from 'react';
import { Image, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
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
/** Colonnes fines sous la ligne : assez étroites pour que la ligne cache leurs marches. */
const COLUMNS = 160;

/** Montagne de l'humeur, faite de Views (aucune bibliothèque de dessin dans l'appli). Redessinée seulement si l'humeur ou la largeur change. */
const Relief = memo(function Relief({ points, width }: { points: number[]; width: number }) {
  const c = useTheme();
  const dx = width / COLUMNS;
  const y = (i: number) => LOW + reliefAt(points, i / COLUMNS) * STEP;
  const columns = Array.from({ length: COLUMNS }, (_, i) => ({ left: i * dx, middle: (y(i) + y(i + 1)) / 2, rise: y(i + 1) - y(i) }));
  return (
    <>
      {columns.map(({ left, middle }) => (
        <View key={left} style={{ position: 'absolute', left, bottom: 0, width: dx + 0.5, height: middle, backgroundColor: '#191612' }} />
      ))}
      {/* La ligne après toute la montagne : sinon chaque colonne cache le bout du trait d'à côté, et les pentes paraissent hachées. */}
      {columns.map(({ left, middle, rise }) => {
        const length = Math.hypot(dx, rise) + 1;
        return (
          <View
            key={left}
            style={{ position: 'absolute', left: left + (dx - length) / 2, bottom: middle - LINE / 2, width: length, height: LINE, backgroundColor: c.accent, transform: [{ rotate: `${Math.atan2(-rise, dx)}rad` }] }}
          />
        );
      })}
    </>
  );
});

/** Ciel de l'Analyse (lot 49) : ce qui pèse le plus en grand, l'humeur de la période en relief. Toucher le titre montre tous les écarts. */
export function MoodSky({ title, line, noted, points, period, onOpen }: { title: string; line: string; noted: string; points: number[]; period: string; onOpen: () => void }) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  return (
    <View style={{ height: HEIGHT + top, backgroundColor: c.background, backgroundImage: Gradients.skyGlow }}>
      {points.length ? (
        <View {...{ dataSet: { decor: 'ciel' } }} style={[StyleSheet.absoluteFill, styles.clip]} pointerEvents="none" accessible accessibilityRole="image" accessibilityLabel={`Ton humeur en relief, ${period}`}>
          <Relief points={points} width={width} />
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
