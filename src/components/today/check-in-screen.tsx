import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SkyTitle } from '@/components/today/sky';
import { Gradients, MaxContentWidth } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Check-in en plein écran sur le ciel (lot 44b). Aucun champ de texte (heures à la roulette ou − / +) : le clavier ne
 * s'ouvre jamais ici. « Quitter » et le retour d'Android ferment sans rien enregistrer.
 */
export function CheckInScreen({ visible, sub, onClose, children }: { visible: boolean; sub: string; onClose: () => void; children: ReactNode }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <GestureHandlerRootView style={[styles.flex, { backgroundColor: c.background, backgroundImage: Gradients.skyDawn }]}>
        <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }]} keyboardShouldPersistTaps="handled">
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Quitter le check-in" hitSlop={8} style={({ pressed }) => [styles.quit, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.quitText, { color: c.textSecondary }]}>Quitter</Text>
          </Pressable>
          <SkyTitle sub={sub} title="Check-in" />
          <View style={styles.body}>{children}</View>
        </ScrollView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 24 },
  quit: { alignSelf: 'flex-end', minHeight: 44, justifyContent: 'center' },
  quitText: { fontSize: 16 },
  body: { flexGrow: 1, paddingTop: 20 },
});
