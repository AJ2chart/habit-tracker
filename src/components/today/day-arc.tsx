import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { DayArc } from '@/logic';

/** Hauteur de la courbe ; avec les heures en dessous, l'arc tient dans 70 px environ. */
const H = 50;
const DOTS = 41;
const TOP = 10;
const SUN = 16;
/** Largeur réservée à l'heure actuelle sous le soleil */
const NOW_W = 52;

/**
 * Arc aplati de la journée, du réveil au coucher, en pointillés, avec un soleil lumineux à l'heure actuelle.
 * Dessiné avec des points (pas de bibliothèque de dessin native) le long d'une courbe.
 * En dessous : réveil à gauche, heure actuelle sous le soleil, coucher à droite.
 */
export function DayArcView({ arc, now }: { arc: DayArc; now: string }) {
  const c = useTheme();
  const [w, setW] = useState(0);
  const [wakeW, setWakeW] = useState(0);
  const [bedW, setBedW] = useState(0);
  const pad = SUN / 2 + 2;
  const y0 = H - 4;
  const cy = 2 * TOP - y0; // sommet de la courbe à TOP
  const at = (t: number) => ({
    x: (1 - t) * (1 - t) * pad + 2 * (1 - t) * t * (w / 2) + t * t * (w - pad),
    y: (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y0,
  });
  const sun = at(arc.progress);
  const percent = Math.round(arc.progress * 100);
  // L'heure actuelle suit le soleil, bornée entre les libellés du réveil et du coucher (jamais par-dessus).
  const nowLeft = Math.max(wakeW, Math.min(w - bedW - NOW_W, sun.x - NOW_W / 2));

  return (
    <View accessible accessibilityLabel={`Journée avancée à ${percent} %, du réveil à ${arc.wake} au coucher à ${arc.bed}`} style={styles.wrap}>
      <View style={styles.curve} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w
          ? Array.from({ length: DOTS }, (_, i) => {
              const t = i / (DOTS - 1);
              const p = at(t);
              const lit = t <= arc.progress;
              const size = lit ? 4 : 3;
              return (
                <View
                  key={i}
                  style={[styles.dot, { left: p.x - size / 2, top: p.y - size / 2, width: size, height: size, borderRadius: size / 2, backgroundColor: lit ? c.accent : c.faint }]}
                />
              );
            })
          : null}
        {w ? <View style={[styles.sun, { left: sun.x - SUN / 2, top: sun.y - SUN / 2, backgroundColor: c.accent, boxShadow: `0 0 12px 3px ${c.accent}` }]} /> : null}
      </View>
      <View style={styles.labels}>
        <Text style={[styles.label, { color: c.textSecondary }]} onLayout={(e) => setWakeW(e.nativeEvent.layout.width)}>
          <Text style={[styles.time, { color: c.text }]}>{arc.wake}</Text> réveil
        </Text>
        <Text style={[styles.label, { color: c.textSecondary }]} onLayout={(e) => setBedW(e.nativeEvent.layout.width)}>
          coucher <Text style={[styles.time, { color: c.text }]}>{arc.bed}</Text>
        </Text>
        {w && wakeW && bedW ? (
          <Text style={[styles.time, styles.now, { color: c.accent, left: nowLeft }]} accessibilityLabel={`Maintenant ${now}`}>
            {now}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 2 },
  curve: { height: H, width: '100%' },
  dot: { position: 'absolute' },
  sun: { position: 'absolute', width: SUN, height: SUN, borderRadius: SUN / 2 },
  labels: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', height: 18 },
  label: { fontSize: 12 },
  time: { fontFamily: Display.medium, fontSize: 13, fontVariant: ['tabular-nums'] },
  now: { position: 'absolute', top: 0, width: NOW_W, textAlign: 'center', fontFamily: Display.semibold, fontSize: 14, lineHeight: 18 },
});
