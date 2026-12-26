import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

/** Choix en ligne, souligné de jaune (période de l'Analyse, vue des Habitudes ; maquette du lot 45). `name` : « Période », « Vue ». */
export function UnderlineChoice<T extends string>({ name, options, value, onChange }: { name: string; options: [T, string][]; value: T; onChange: (v: T) => void }) {
  const c = useTheme();
  return (
    <View style={styles.row}>
      {options.map(([v, label]) => (
        <Pressable key={v} onPress={() => onChange(v)} accessibilityRole="button" accessibilityState={{ selected: value === v }} accessibilityLabel={`${name} : ${label}`} style={({ pressed }) => [styles.option, pressed && { opacity: 0.6 }]}>
          <View>
            <Text style={[styles.text, { color: value === v ? c.text : c.textSecondary }]}>{label}</Text>
            <View style={[styles.underline, value === v && { backgroundColor: c.accent }]} />
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 28 },
  option: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-start' },
  text: { fontSize: 15, lineHeight: 20 },
  underline: { height: 2, marginTop: 3 },
});
