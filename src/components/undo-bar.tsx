import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const VISIBLE_MS = 6000;
/** Place prise sous la page, trait compris : un champ s'arrête au-dessus, clavier ouvert. */
export const UNDO_BAR = 49;

export type Undo = { text: string; undo: () => Promise<void>; /** Un simple message, sans « Annuler » */ plain?: boolean };

/** Message à montrer par l'écran d'avant, dès qu'il réapparaît (lot 57e1) : c'est lui qui a le bandeau. */
let onReturn: Undo | null = null;
export const undoOnReturn = (u: Undo) => {
  onReturn = u;
};
/** Rendu une seule fois. Hors du composant : le compilateur React y relirait la variable déjà vidée. */
export const takeUndo = () => {
  const next = onReturn;
  onReturn = null;
  return next;
};

/**
 * Bandeau après « Supprimer », « Demain » ou « Ce soir » (lot 52) : ce qui a été fait, et « Annuler ». Une ligne sans
 * boîte, un trait fin au-dessus pour ne pas la lire comme une tâche (lot 54b), posée sous la page et non par-dessus : la page raccourcit, aucune ligne n'est cachée.
 */
export function UndoBar({ item, onUndo, onDone, system = false, inline = false }: { item: Undo; onUndo: () => void; onDone: () => void; /** Rien dessous (ni onglets, ni bouton) : place laissée à la barre du téléphone */ system?: boolean; /** À la place d'un titre de la page (Semaine) : ni trait ni marge */ inline?: boolean }) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  // `onDone` doit rester stable (setState), sinon le délai repartirait à chaque rendu.
  useEffect(() => {
    const t = setTimeout(onDone, VISIBLE_MS);
    return () => clearTimeout(t);
  }, [item, onDone]);
  return (
    <View style={inline ? styles.inline : { borderTopWidth: 1, borderTopColor: c.backgroundSelected, paddingBottom: system ? insets.bottom : 0 }}>
      <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.bar, inline && styles.inlineBar]}>
        <Text style={[styles.text, { color: c.text }]}>{item.text}</Text>
        {item.plain ? null : (
          <Pressable onPress={onUndo} accessibilityRole="button" accessibilityLabel={`Annuler : ${item.text}`} style={({ pressed }) => [styles.button, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.buttonText, { color: c.accent }]}>Annuler</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', minHeight: 48, paddingHorizontal: Spacing.four },
  inline: { flex: 1 },
  inlineBar: { minHeight: 44, paddingHorizontal: 0, paddingRight: 9 },
  text: { flex: 1, minWidth: 0, fontSize: 15, lineHeight: 20, paddingVertical: 8 },
  // Zone de toucher qui dépasse dans la marge : le mot finit au bord droit, comme les heures.
  button: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, marginRight: -16 },
  buttonText: { fontSize: 15, fontWeight: '500' },
});
