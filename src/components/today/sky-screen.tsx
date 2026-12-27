import { useRef, type ComponentRef, type ReactNode } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SkyTitle } from '@/components/today/sky';
import { Gradients, MaxContentWidth } from '@/constants/theme';
import { useKeepFocusedInputVisible, useKeyboardHeight } from '@/hooks/use-keyboard';
import { useTheme } from '@/hooks/use-theme';

/** Bouton du bas (52) et ses marges : place à laisser entre le clavier et le champ. */
const FOOTER = 72;

/**
 * Saisie en plein écran sur le ciel : check-in (lot 44b, ciel de l'aube) et journal du soir (lot 45a1, `night`).
 * « Quitter » et le retour d'Android ferment. `footer` (« Enregistrer ») reste en bas, au-dessus du clavier ; le
 * contenu défile au-dessus de lui et le champ en cours de saisie reste visible.
 */
export function SkyScreen({
  visible,
  title,
  sub,
  quitLabel,
  quit = 'Quitter',
  night,
  plain,
  onClose,
  children,
  footer,
}: {
  visible: boolean;
  title: string;
  sub: string;
  /** « Quitter le check-in » : lu à la place de « Quitter » */
  quitLabel: string;
  /** « Passer » : saisie proposée, pas demandée (lot 45b1) */
  quit?: string;
  night?: boolean;
  /** Fond noir, sans ciel (Réglages : ajouter une étape, lot 54a) */
  plain?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const kb = useKeyboardHeight();
  // Sur Android plein écran, la hauteur annoncée du clavier n'inclut pas la barre de navigation du système.
  const lift = kb ? kb + (Platform.OS === 'android' ? insets.bottom : 0) : 0;
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  useKeepFocusedInputVisible(lift && footer ? lift + FOOTER : lift, scrollRef as never, offset);
  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <GestureHandlerRootView style={[styles.flex, { backgroundColor: c.background, backgroundImage: plain ? undefined : night ? Gradients.skyNight : Gradients.skyDawn, paddingBottom: lift }]}>
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          onScroll={(e) => {
            offset.current = e.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={32}
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 12, paddingBottom: footer ? 8 : insets.bottom + 16 }]}
          keyboardShouldPersistTaps="handled">
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={quitLabel} hitSlop={8} style={({ pressed }) => [styles.quit, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.quitText, { color: c.textSecondary }]}>{quit}</Text>
          </Pressable>
          <SkyTitle sub={sub} title={title} />
          <View style={styles.body}>{children}</View>
        </ScrollView>
        {footer ? <View style={[styles.footer, { paddingBottom: lift ? 8 : insets.bottom + 16 }]}>{footer}</View> : null}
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
  footer: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 8 },
});
