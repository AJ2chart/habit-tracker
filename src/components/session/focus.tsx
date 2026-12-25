import { useEffect, useState, type ReactNode } from 'react';
import { AppState, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BackButton } from '@/components/ui';
import { Gradients, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/**
 * Heure actuelle (ms), rafraîchie toutes les `everyMs` tant que `active`, et aussitôt au retour
 * de l'appli au premier plan : l'affichage du chrono se recalcule depuis l'heure de fin.
 */
export function useNow(active: boolean, everyMs = 250) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setNow(Date.now());
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0); // tout de suite, sans attendre le premier intervalle
    const id = setInterval(tick, everyMs);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [active, everyMs]);
  return now;
}

/**
 * Écran plein, sans défilement (aucun champ de saisie : une saisie au clavier passe par une feuille) :
 * en-tête avec retour et action facultative à droite, puis contenu en colonne. `backdrop` : dégradé du fond.
 */
export function FocusScreen({ title, right, backdrop, children }: { title: ReactNode; right?: ReactNode; backdrop?: string; children: ReactNode }) {
  const c = useTheme();
  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.flex, { backgroundColor: c.background, backgroundImage: backdrop ?? Gradients.screen }, backdrop ? styles.clip : null]}>
      <View style={styles.header}>
        <BackButton fallback="/" />
        <View style={styles.title}>{title}</View>
        {right ?? <View style={styles.spacer} />}
      </View>
      <View style={styles.body}>{children}</View>
    </SafeAreaView>
  );
}

/** Gros bouton de séance (56 px au moins, utilisable en sueur). */
export function BigButton({
  label,
  onPress,
  variant = 'accent',
  accessibilityLabel,
  disabled,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: 'accent' | 'light' | 'ghost';
  accessibilityLabel?: string;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const c = useTheme();
  const bg = variant === 'accent' ? c.accent : variant === 'light' ? c.text : 'transparent';
  const fg = variant === 'ghost' ? c.text : c.onAccent;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [
        styles.big,
        { backgroundColor: disabled && variant !== 'ghost' ? c.backgroundSelected : bg, borderColor: variant === 'ghost' ? c.line : disabled ? c.backgroundSelected : bg },
        (pressed || (disabled && variant === 'ghost')) && { opacity: disabled ? 0.4 : 0.7 },
        style,
      ]}>
      <Text style={[styles.bigText, { color: disabled && variant !== 'ghost' ? c.textSecondary : fg }]}>{label}</Text>
    </Pressable>
  );
}

/** Bouton rond − / + (56 px). */
export function RoundButton({ glyph, label, onPress }: { glyph: string; label: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      style={({ pressed }) => [styles.round, { borderColor: c.line }, pressed && { backgroundColor: c.backgroundSelected }]}>
      <Text style={[styles.roundGlyph, { color: c.text }]}>{glyph}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Décor (halo du soleil) plus large que l'écran : coupé au bord.
  clip: { overflow: 'hidden' },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.three, paddingTop: Spacing.two },
  title: { flex: 1, alignItems: 'center' },
  spacer: { width: 44 },
  body: { flex: 1, paddingHorizontal: Spacing.four, paddingBottom: Spacing.four },
  big: { minHeight: 56, borderRadius: Radius.big, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.three },
  bigText: { fontSize: 16, fontWeight: '600' },
  round: { width: 56, height: 56, borderRadius: 28, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  roundGlyph: { fontSize: 26, lineHeight: 30 },
});
