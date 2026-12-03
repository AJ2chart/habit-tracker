import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { DayArc } from '@/logic';

const H = 84;
const DOTS = 31;
const TOP = 14;

/**
 * Arc de la journée, du réveil au coucher, avec un éclair jaune à l'heure actuelle.
 * Dessiné avec des points (pas de bibliothèque de dessin native) le long d'une courbe.
 */
export function DayArcView({ arc, now }: { arc: DayArc; now: string }) {
  const c = useTheme();
  const [w, setW] = useState(0);
  const pad = 12;
  const y0 = H - 8;
  const cy = 2 * TOP - y0; // sommet de la courbe à TOP
  const at = (t: number) => ({
    x: (1 - t) * (1 - t) * pad + 2 * (1 - t) * t * (w / 2) + t * t * (w - pad),
    y: (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y0,
  });
  const bolt = at(arc.progress);
  const percent = Math.round(arc.progress * 100);

  return (
    <View
      accessible
      accessibilityLabel={`Journée avancée à ${percent} %, du réveil à ${arc.wake} au coucher à ${arc.bed}`}
      style={styles.wrap}>
      <View style={styles.curve} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w
          ? Array.from({ length: DOTS }, (_, i) => {
              const t = i / (DOTS - 1);
              const p = at(t);
              const lit = t <= arc.progress;
              const size = lit ? 5 : 3;
              return (
                <View
                  key={i}
                  style={[styles.dot, { left: p.x - size / 2, top: p.y - size / 2, width: size, height: size, borderRadius: size / 2, backgroundColor: lit ? c.accent : c.faint }]}
                />
              );
            })
          : null}
        {w ? (
          <View style={[styles.bolt, { left: bolt.x - 13, top: bolt.y - 13, backgroundColor: c.accent, boxShadow: `0 0 14px ${c.accent}` }]}>
            <Text style={[styles.boltGlyph, { color: c.onAccent }]}>ϟ</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.labels}>
        <Text style={[styles.label, { color: c.textSecondary }]}>
          <Text style={[styles.time, { color: c.text }]}>{arc.wake}</Text> réveil
        </Text>
        <Text style={[styles.time, styles.now, { color: c.accent }]}>{now}</Text>
        <Text style={[styles.label, { color: c.textSecondary }]}>
          coucher <Text style={[styles.time, { color: c.text }]}>{arc.bed}</Text>
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  curve: { height: H, width: '100%' },
  dot: { position: 'absolute' },
  bolt: { position: 'absolute', width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  boltGlyph: { fontSize: 17, lineHeight: 20, fontWeight: '700' },
  labels: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  label: { fontSize: 12 },
  time: { fontFamily: Display.medium, fontSize: 13, fontVariant: ['tabular-nums'] },
  now: { fontSize: 15, fontFamily: Display.semibold },
});
