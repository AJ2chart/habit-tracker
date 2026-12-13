import { Tabs, TabList, TabTrigger, TabSlot, type TabTriggerSlotProps, type TabListProps } from 'expo-router/ui';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View, type PressableProps } from 'react-native';

import { Colors, MaxContentWidth } from '@/constants/theme';

const c = Colors.dark;

const ICONS = {
  index: require('@/assets/images/tabIcons/today.png'),
  semaine: require('@/assets/images/tabIcons/week.png'),
  seances: require('@/assets/images/tabIcons/sessions.png'),
  analyse: require('@/assets/images/tabIcons/analysis.png'),
  journal: require('@/assets/images/tabIcons/journal.png'),
};

/** Version web : contenu au-dessus, barre d'onglets en bas (comme sur le téléphone), cinq colonnes égales. */
export default function AppTabs() {
  return (
    <Tabs style={styles.flex}>
      <TabSlot style={styles.flex} />
      <TabList asChild>
        <TabBar>
          <TabTrigger name="index" href="/" asChild>
            <TabButton icon={ICONS.index}>Aujourd&apos;hui</TabButton>
          </TabTrigger>
          <TabTrigger name="semaine" href="/semaine" asChild>
            <TabButton icon={ICONS.semaine}>Semaine</TabButton>
          </TabTrigger>
          <TabTrigger name="seances" href="/seances" asChild>
            <TabButton icon={ICONS.seances}>Séances</TabButton>
          </TabTrigger>
          <TabTrigger name="analyse" href="/analyse" asChild>
            <TabButton icon={ICONS.analyse}>Analyse</TabButton>
          </TabTrigger>
          <TabTrigger name="journal" href="/journal" asChild>
            <TabButton icon={ICONS.journal}>Journal</TabButton>
          </TabTrigger>
        </TabBar>
      </TabList>
    </Tabs>
  );
}

export function TabButton({ children, isFocused, icon, ...props }: TabTriggerSlotProps & { icon: number }) {
  const color = isFocused ? c.text : c.textSecondary;
  return (
    // Les props du déclencheur d'onglet ne correspondent pas exactement à celles de Pressable avec React 19.3.
    <Pressable {...(props as unknown as PressableProps)} style={({ pressed }) => [styles.tab, pressed && styles.pressed]}>
      <Image source={icon} style={styles.icon} tintColor={color} />
      <Text style={[styles.label, { color, fontWeight: isFocused ? '600' : '400' }]} numberOfLines={1}>
        {children}
      </Text>
    </Pressable>
  );
}

export function TabBar(props: TabListProps) {
  return (
    <View {...props} style={[styles.bar, { backgroundColor: c.background, borderTopColor: c.line }]}>
      <View style={styles.inner}>{props.children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: { width: '100%', borderTopWidth: 1, alignItems: 'center' },
  inner: { flexDirection: 'row', width: '100%', maxWidth: MaxContentWidth },
  tab: { flex: 1, minWidth: 0, height: 60, alignItems: 'center', justifyContent: 'center', gap: 3 },
  icon: { width: 20, height: 20 },
  label: { fontSize: 11 },
  pressed: { opacity: 0.6 },
});
