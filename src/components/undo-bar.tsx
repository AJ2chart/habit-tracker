import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BottomTabInset, MaxContentWidth, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const VISIBLE_MS = 6000;

export type Undo = { text: string; undo: () => Promise<void> };

/** Bandeau au-dessus des onglets après « Supprimer », « Demain » ou « Ce soir » (lot 52) : ce qui a été fait, et « Annuler ». */
export function UndoBar({ item, onUndo, onDone, tabs = true, lift = 0 }: { item: Undo; onUndo: () => void; onDone: () => void; /** false : écran sans la barre d'onglets */ tabs?: boolean; /** Place laissée dessous (bouton du bas d'un écran) */ lift?: number }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  // `onDone` doit rester stable (setState), sinon le délai repartirait à chaque rendu.
  useEffect(() => {
    const t = setTimeout(onDone, VISIBLE_MS);
    return () => clearTimeout(t);
  }, [item, onDone]);
  return (
    <View style={[styles.wrap, { bottom: (tabs ? BottomTabInset : 0) + insets.bottom + 8 + lift }]} pointerEvents="box-none">
      <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.bar, { backgroundColor: c.backgroundSelected, borderColor: c.line }]}>
        <Text style={[styles.text, { color: c.text }]}>{item.text}</Text>
        <Pressable onPress={onUndo} accessibilityRole="button" accessibilityLabel={`Annuler : ${item.text}`} style={({ pressed }) => [styles.button, pressed && { opacity: 0.6 }]}>
          {/* Au-dessus d'un bouton jaune, il reste blanc : un seul jaune par écran. */}
          <Text style={[styles.buttonText, { color: lift ? c.text : c.accent }]}>Annuler</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, paddingHorizontal: 16, alignItems: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: MaxContentWidth, minHeight: 48, borderWidth: 1, borderRadius: Radius.control, paddingLeft: 16 },
  text: { flex: 1, minWidth: 0, fontSize: 15, lineHeight: 20, paddingVertical: 8 },
  button: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  buttonText: { fontSize: 15, fontWeight: '500' },
});
