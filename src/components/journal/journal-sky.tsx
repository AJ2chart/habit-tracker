import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NoteSymbol } from '@/components/notepad/note-icon';
import { SkyTitle } from '@/components/today/sky';
import { Gradients, MaxContentWidth, MoodColors } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { SkyEvening } from '@/logic';

/** Mesures de la maquette (docs/maquettes/lot-45-tous-les-onglets.html) : trois rangées de dix soirs au-dessus des collines. */
const HEIGHT = 300;
const HILLS = 96;
const PER_ROW = 10;

/** Un soir : de la couleur de l'humeur ; cercle vide si pas écrit ; gris clair pour une note sans humeur. */
export function EveningDot({ written, mood }: Pick<SkyEvening, 'written' | 'mood'>) {
  const c = useTheme();
  return <View style={[styles.dot, written ? { backgroundColor: mood != null ? MoodColors[mood] : '#D5D1C7' } : { borderWidth: 1.5, borderColor: c.textSecondary }]} />;
}

/** Ciel de nuit du Journal (lot 50) : les 30 derniers soirs, le plus récent en bas à droite. */
export function JournalSky({ evenings, onSearch }: { evenings: SkyEvening[]; onSearch: () => void }) {
  const { top } = useSafeAreaInsets();
  const written = evenings.filter((e) => e.written).length;
  const rows = Array.from({ length: Math.ceil(evenings.length / PER_ROW) }, (_, i) => evenings.slice(i * PER_ROW, (i + 1) * PER_ROW));
  return (
    <View style={{ height: HEIGHT + top, backgroundImage: Gradients.skyNight }}>
      <Image source={require('@/assets/images/ciel/collines.png')} resizeMode="stretch" style={styles.hills} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      <View style={[styles.content, { paddingTop: top }]}>
        <View style={styles.bar}>
          <Text style={styles.name}>Journal</Text>
          <Pressable onPress={onSearch} accessibilityRole="button" accessibilityLabel="Rechercher dans le Journal" style={({ pressed }) => [styles.search, pressed && { opacity: 0.6 }]}>
            <NoteSymbol name="search" size={22} color="#D5D1C7" />
          </Pressable>
        </View>
        <SkyTitle sub={`Soirs écrits en ${evenings.length} jours`} title={`${written} sur ${evenings.length}`} />
        <View accessible accessibilityRole="image" accessibilityLabel="Un point par soir, de la couleur de ton humeur ; cercle vide : pas écrit" style={styles.dots}>
          {rows.map((row) => (
            <View key={row[0].day} style={styles.row}>
              {row.map((e) => (
                <View key={e.day} style={styles.cell}>
                  <EveningDot written={e.written} mood={e.mood} />
                </View>
              ))}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hills: { position: 'absolute', left: 0, right: 0, bottom: 0, width: '100%', height: HILLS },
  content: { flex: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 24 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, marginTop: 14 },
  name: { fontSize: 16, color: '#D5D1C7' },
  // L'icône s'aligne sur la marge de l'écran, sa zone de toucher déborde dans la marge.
  search: { width: 44, height: 44, marginRight: -11, alignItems: 'center', justifyContent: 'center' },
  dots: { marginTop: 10, gap: 11 },
  row: { flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6 },
});
