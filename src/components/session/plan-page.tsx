import { useRef, type ComponentRef, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { KeyboardAwareScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSharedValue } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon, type LineIconName } from '@/components/line-icon';
import { Button, RevealContext, StatusVeil, useReveal } from '@/components/ui';
import { Display, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { glued } from '@/logic';

/** Hauteur du bouton du bas et de ses marges : un champ s'arrête au-dessus, clavier ouvert. */
const FOOTER = 76;

/**
 * Écran d'un programme (lot 57a) : noir, une barre fine (retour, d'où l'on vient), un grand titre, des lignes, et le
 * bouton du bas qui reste au-dessus du clavier. Une partie qui s'ouvre (`Unfold`) est montrée en entier.
 * `hero` (lot 62e1) : un ciel derrière la barre d'état, avec sa propre barre, à la place de la barre fine ; il défile.
 */
export function PlanPage({
  label,
  onBack,
  right,
  title,
  faint,
  sub,
  footer,
  notice,
  error,
  locked,
  atEnd,
  hero,
  children,
}: {
  label: string;
  onBack: () => void;
  /** Boutons au bout de la barre (`BarButton`) */
  right?: ReactNode;
  title?: string;
  /** Suite du titre, éteinte (« sur 4 ») */
  faint?: string;
  sub?: string;
  footer?: { label: string; onPress: () => void; disabled?: boolean } | null;
  /** Ligne au-dessus du bouton du bas (« Annuler ») */
  notice?: ReactNode;
  /** Ce qui empêche d'enregistrer, au-dessus du bouton : visible même quand la page est longue (éditeur d'intervalles) */
  error?: string;
  /** Glisser en cours : le doigt déplace la ligne, pas la page */
  locked?: boolean;
  /** S'ouvre en bas de la page (exercices qu'on vient d'ajouter) */
  atEnd?: boolean;
  hero?: ReactNode;
  children?: ReactNode;
}) {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ComponentRef<typeof KeyboardAwareScrollView>>(null);
  const offset = useRef(0);
  const placed = useRef(false);
  const reveal = useReveal(scroll, offset);
  const scrolled = useSharedValue(0);
  const bottom = { paddingBottom: (hero ? Spacing.three : Spacing.five) + (footer ? 0 : insets.bottom) };
  return (
    <SafeAreaView edges={hero ? [] : ['top']} style={[styles.page, { backgroundColor: c.background }]}>
      {hero ? null : <PlanBar label={label} onBack={onBack} right={right} />}
      <KeyboardAwareScrollView
        ref={scroll}
        scrollEnabled={!locked}
        bottomOffset={footer ? FOOTER + Spacing.three : Spacing.five}
        onScroll={(e) => {
          offset.current = e.nativeEvent.contentOffset.y;
          if (hero) scrolled.set(offset.current);
        }}
        onContentSizeChange={() => {
          if (atEnd && !placed.current) scroll.current?.scrollToEnd({ animated: false });
          placed.current = true;
        }}
        keyboardShouldPersistTaps="handled"
        style={styles.flex}
        contentContainerStyle={hero ? undefined : [styles.content, bottom]}>
        {hero}
        <View style={hero ? [styles.content, bottom] : undefined}>
          <PlanTitle title={title} faint={faint} sub={sub} />
          <RevealContext.Provider value={reveal}>{children}</RevealContext.Provider>
        </View>
      </KeyboardAwareScrollView>
      {hero ? <StatusVeil scrolled={scrolled} /> : null}
      {notice}
      {footer ? (
        <KeyboardStickyView offset={{ opened: insets.bottom }} style={[styles.footer, { backgroundColor: c.background, paddingBottom: Spacing.two + insets.bottom }]}>
          {notice ? null : <View pointerEvents="none" style={styles.fade} />}
          {error ? (
            <Text style={[styles.error, { color: c.miss }]} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <Button label={footer.label} onPress={footer.onPress} disabled={footer.disabled} style={styles.big} />
        </KeyboardStickyView>
      ) : null}
    </SafeAreaView>
  );
}

/** Barre fine du haut : retour, d'où l'on vient, boutons. */
export function PlanBar({ label, onBack, right }: { label: string; onBack: () => void; right?: ReactNode }) {
  const c = useTheme();
  return (
    <View style={styles.bar}>
      <BarButton icon="retour" label="Retour" onPress={onBack} />
      <Text style={[styles.barLabel, { color: c.text }]} numberOfLines={1}>
        {label}
      </Text>
      {right}
    </View>
  );
}

/** Grand titre et sa précision, en haut de ce qui défile. */
export function PlanTitle({ title, faint, sub }: { title?: string; faint?: string; sub?: string }) {
  const c = useTheme();
  return (
    <>
      {title ? (
        <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>
          {title}
          {faint ? <Text style={{ color: c.off }}>{` ${faint}`}</Text> : null}
        </Text>
      ) : null}
      {sub ? <Text style={[styles.sub, { color: c.textSecondary }]}>{glued(sub)}</Text> : null}
    </>
  );
}

/** Bouton à icône de la barre, 44 px ; `menu` : trois points. */
export function BarButton({ icon, label, onPress, disabled }: { icon: LineIconName | 'menu'; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [styles.barButton, (pressed || disabled) && { opacity: disabled ? 0.3 : 0.5 }]}>
      {icon === 'menu' ? (
        <View style={styles.dots}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.dot} />
          ))}
        </View>
      ) : (
        <LineIcon name={icon} size={22} color="#D5D1C7" />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  error: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingBottom: Spacing.two, fontSize: 14, lineHeight: 20 },
  page: { flex: 1 },
  flex: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', minHeight: 52, paddingHorizontal: 10 },
  barButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', gap: 4 },
  dot: { width: 3.5, height: 3.5, borderRadius: 2, backgroundColor: '#D5D1C7' },
  barLabel: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '500' },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: Spacing.four },
  title: { fontFamily: Display.medium, fontSize: 34, lineHeight: 39, letterSpacing: -0.3, marginTop: 14, marginBottom: 6 },
  sub: { fontSize: 15, lineHeight: 21 },
  footer: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: Spacing.four, paddingTop: Spacing.two },
  fade: { position: 'absolute', left: 0, right: 0, top: -20, height: 20, backgroundImage: 'linear-gradient(180deg, rgba(11,11,12,0) 0%, #0B0B0C 100%)' },
  big: { minHeight: 52, borderRadius: Radius.big },
});
