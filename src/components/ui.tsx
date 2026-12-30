import { router, type Href } from 'expo-router';
import { Children, createContext, useContext, useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react';
import {
  Dimensions,
  FlatList,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import Animated, { SlideInDown, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BottomTabInset, Display, Gradients, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useKeepFocusedInputVisible, useKeyboardHeight } from '@/hooks/use-keyboard';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { sheetCloseAction } from '@/logic';

/** Bouton retour : écran précédent, ou `fallback` si la page a été ouverte directement (lien, notification). */
export function BackButton({ fallback }: { fallback: Href }) {
  return <IconButton label="Retour" glyph="‹" onPress={() => (router.canGoBack() ? router.back() : router.navigate(fallback))} />;
}

/** Défilement au bout duquel le voile de la barre d'état est plein. */
const VEIL_SCROLL = 24;
const VEIL_FADE = 14;
/** Sous l'heure et la caméra, un ciel qui défile emporterait ses titres : le noir y vient dès que la page bouge (lot 65b2). */
export function StatusVeil({ scrolled }: { scrolled: SharedValue<number> }) {
  const { top } = useSafeAreaInsets();
  const shown = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, scrolled.get() / VEIL_SCROLL)) }));
  const height = top + VEIL_FADE;
  return <Animated.View pointerEvents="none" testID="voile-heure" style={[styles.statusVeil, { height, backgroundImage: `linear-gradient(180deg, #0B0B0C ${Math.round((top / height) * 100)}%, rgba(11,11,12,0) 100%)` }, shown]} />;
}

/**
 * Écran défilant avec titre, sous-titre et boutons optionnels de part et d'autre du titre.
 * `back` : page ouverte par-dessus les onglets (Réglages, Objectifs), avec un bouton retour vers cet onglet, ou ce qu'il fait.
 * `header` : en-tête sur mesure à la place du titre (Aujourd'hui).
 * `hero` : bandeau pleine largeur collé en haut, derrière la barre d'état (le ciel d'Aujourd'hui), à la place de l'en-tête.
 * `backdrop` : dégradé du fond à la place du reflet métallique.
 * `tail` : dernier bloc, qui ne bouge pas sous le doigt quand ce qui le précède grandit (tuiles « Ajouter un exercice » :
 * chaque toucher allonge la liste au-dessus). `fit` : avec `hero`, le contenu remplit l'écran au pixel près, sans marge (Semaine). `footer` : barre fixe en bas de l'écran (bouton principal toujours atteignable).
 */
export function Screen({
  title,
  subtitle,
  left,
  right,
  back,
  header,
  hero,
  backdrop,
  scrollEnabled,
  tail,
  footer,
  fit,
  children,
}: {
  title?: string;
  subtitle?: string;
  left?: ReactNode;
  right?: ReactNode;
  back?: Href | (() => void);
  header?: ReactNode;
  hero?: ReactNode;
  backdrop?: string;
  /** false pendant un glisser-déposer : le doigt déplace l'élément, pas la page */
  scrollEnabled?: boolean;
  tail?: ReactNode;
  footer?: ReactNode;
  fit?: boolean;
  children?: ReactNode;
}) {
  const c = useTheme();
  if (back) {
    left = typeof back === 'function' ? <IconButton label="Retour" glyph="‹" onPress={back} /> : <BackButton fallback={back} />;
    right ??= <View style={styles.backSpacer} />;
  }
  const centered = !!(left || right);
  const insets = useSafeAreaInsets();
  const scrolled = useSharedValue(0);

  return (
    <SafeAreaView edges={hero ? [] : ['top']} style={[styles.flex, { backgroundColor: c.background, backgroundImage: hero ? undefined : (backdrop ?? Gradients.screen) }]}>
      {/* Défile tout seul pour garder le champ touché au-dessus du clavier (et de sa barre de suggestions). */}
      <KeyboardAwareScrollView
        scrollEnabled={scrollEnabled}
        bottomOffset={Spacing.five}
        onScroll={hero ? (e) => scrolled.set(e.nativeEvent.contentOffset.y) : undefined}
        // Rang de `tail` parmi les blocs de l'écran (l'en-tête est le premier) : Android le garde en place.
        maintainVisibleContentPosition={tail ? { minIndexForVisible: Children.toArray(children).length + 1 } : undefined}
        contentContainerStyle={hero ? undefined : [styles.scroll, !!footer && styles.scrollAboveFooter]}
        keyboardShouldPersistTaps="handled">
        {hero ? (
          <>
            {hero}
            <View style={fit ? styles.fit : [styles.scroll, styles.underHero]}>{children}</View>
          </>
        ) : null}
        {hero ? null : header ?? (
        <View style={[styles.header, centered && styles.headerRow]}>
          {left}
          <View style={[styles.flex, centered && styles.center]}>
            <Text style={[styles.title, { color: c.text }]} numberOfLines={1} adjustsFontSizeToFit>
              {title}
            </Text>
            {subtitle ? <Text style={[styles.subtitle, { color: c.textSecondary }]}>{subtitle}</Text> : null}
          </View>
          {right}
        </View>
        )}
        {hero ? null : children}
        {tail ? <View>{tail}</View> : null}
      </KeyboardAwareScrollView>
      {hero ? <StatusVeil scrolled={scrolled} /> : null}
      {footer ? <View style={[styles.footer, { borderTopColor: c.line, backgroundColor: c.background, paddingBottom: insets.bottom + Spacing.two }]}>{footer}</View> : null}
    </SafeAreaView>
  );
}

/**
 * Écran fait d'une longue liste (Journal, résultats de recherche) : seuls les éléments visibles sont dessinés
 * (FlatList), au lieu de tout le contenu d'un coup (chantier « fluidité »). Même titre, même marge et même
 * défilement que `Screen` : la liste défile avec `KeyboardAwareScrollView`, qui garde le champ touché (ex. la
 * recherche, dans `top`) au-dessus du clavier. `top` : ce qui précède la liste ; `footer` : ce qui la suit.
 */
export function ListScreen<T>({
  title,
  subtitle,
  top,
  items,
  keyOf,
  renderItem,
  footer,
  back,
  right,
  hero,
}: {
  title: string;
  subtitle?: string;
  /** Bouton à droite du titre (fermer la recherche du Journal) */
  right?: ReactNode;
  /** Bandeau pleine largeur derrière la barre d'état, à la place du titre (ciel du Journal, lot 50), comme `Screen` */
  hero?: ReactNode;
  /** Écran ouvert par-dessus (Historique) : flèche retour, titre centré, comme `Screen` */
  back?: Href;
  top?: ReactNode;
  items: readonly T[];
  keyOf: (item: T) => string;
  renderItem: (item: T) => ReactNode;
  footer?: ReactNode;
}) {
  const c = useTheme();
  const scrolled = useSharedValue(0);
  return (
    <SafeAreaView edges={hero ? [] : ['top']} style={[styles.flex, { backgroundColor: c.background, backgroundImage: hero ? undefined : Gradients.screen }]}>
      <FlatList
        data={items}
        keyExtractor={keyOf}
        renderItem={({ item }) => (hero ? <View style={styles.heroItem}>{renderItem(item)}</View> : <>{renderItem(item)}</>)}
        onScroll={hero ? (e) => scrolled.set(e.nativeEvent.contentOffset.y) : undefined}
        renderScrollComponent={(props) => <KeyboardAwareScrollView {...props} bottomOffset={Spacing.five} />}
        contentContainerStyle={hero ? styles.heroList : styles.scroll}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={3}
        windowSize={7}
        ListHeaderComponent={
          hero ? (
            <>
              {hero}
              {top ? <View style={[styles.heroItem, styles.heroTop]}>{top}</View> : null}
            </>
          ) : (
            <View style={styles.listTop}>
              <View style={[styles.header, !!(back || right) && styles.headerRow]}>
                {back ? <BackButton fallback={back} /> : null}
                <View style={[styles.flex, back && styles.center]}>
                  <Text style={[styles.title, { color: c.text }]} numberOfLines={1} adjustsFontSizeToFit>
                    {title}
                  </Text>
                  {subtitle ? <Text style={[styles.subtitle, { color: c.textSecondary }]}>{subtitle}</Text> : null}
                </View>
                {right ?? (back ? <View style={styles.backSpacer} /> : null)}
              </View>
              {top}
            </View>
          )
        }
        ListFooterComponent={footer ? <>{footer}</> : undefined}
      />
      {hero ? <StatusVeil scrolled={scrolled} /> : null}
    </SafeAreaView>
  );
}

export function Card({ title, right, children, style }: { title?: string; right?: ReactNode; children?: ReactNode; style?: ViewStyle }) {
  const c = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: c.backgroundElement, backgroundImage: Gradients.card, borderColor: c.cardBorder, borderTopColor: c.cardHighlight }, style]}>
      {title ? (
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: c.text }]}>{title}</Text>
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function Muted({ children, style }: { children: ReactNode; style?: TextStyle }) {
  const c = useTheme();
  return <Text style={[styles.muted, { color: c.textSecondary }, style]}>{children}</Text>;
}

export function Body({ children, style, numberOfLines }: { children: ReactNode; style?: TextStyle; numberOfLines?: number }) {
  const c = useTheme();
  return (
    <Text style={[styles.body, { color: c.text }, style]} numberOfLines={numberOfLines}>
      {children}
    </Text>
  );
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  style,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'ghost' | 'small';
  disabled?: boolean;
  style?: ViewStyle;
  /** Nom lu à la place du libellé (deux « Enregistrer » sur le même écran, par exemple) */
  accessibilityLabel?: string;
}) {
  const c = useTheme();
  const primary = variant === 'primary';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        variant === 'small' ? styles.btnSmall : styles.btn,
        primary ? { backgroundColor: disabled ? c.backgroundSelected : c.accent } : { borderColor: c.cardBorder, borderWidth: 1 },
        // Bouton jaune désactivé : gris, sans transparence (sur Android, « texte à contraste élevé » détoure un texte sombre sur fond sombre).
        (pressed || (disabled && !primary)) && { opacity: disabled ? 0.4 : 0.7 },
        style,
      ]}>
      <Text style={[styles.btnText, variant === 'small' && styles.btnTextSmall, { color: primary ? (disabled ? c.textSecondary : c.onAccent) : c.text }]}>{label}</Text>
    </Pressable>
  );
}

/** Action discrète en texte, pour l'en-tête d'une carte (« + Ajouter », « Gérer »). */
export function TextButton({ label, onPress, accessibilityLabel, color }: { label: string; onPress: () => void; accessibilityLabel?: string; color?: string }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={14} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} style={({ pressed }) => pressed && { opacity: 0.5 }}>
      <Text style={{ color: color ?? c.goal, fontSize: 14, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** Bouton icône carré (flèches de navigation). */
export function IconButton({ label, glyph, onPress }: { label: string; glyph: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.iconBtn, { borderColor: c.line }, pressed && { opacity: 0.6 }]}>
      <Text style={[styles.iconGlyph, { color: c.text }]}>{glyph}</Text>
    </Pressable>
  );
}

let measureCtx: CanvasRenderingContext2D | null = null;
/**
 * Web : largeur réelle (en px, à 12 px, en gras pour garder de la marge) du mot le plus long d'un libellé.
 * Une estimation au nombre de lettres se trompait selon la police (« Moyenne » coupé au petit écran).
 */
function longestWordWidth(label: string) {
  const words = label.split(' ');
  if (typeof document !== 'undefined') {
    measureCtx ??= document.createElement('canvas').getContext('2d');
    if (measureCtx) {
      // Police des textes de react-native-web (celle de la page, Times, est plus étroite).
      measureCtx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
      return Math.max(1, ...words.map((w) => measureCtx!.measureText(w).width));
    }
  }
  return Math.max(...words.map((w) => w.length)) * 12 * 0.62;
}

export function Chip({
  label,
  selected,
  onPress,
  children,
  style,
  accessibilityLabel,
  fixed,
}: {
  label: string;
  selected?: boolean;
  onPress: () => void;
  children?: ReactNode;
  style?: ViewStyle;
  /** Hauteur fixe, contenu aligné en haut : les pastilles d'une rangée restent alignées même si un libellé passe sur 2 lignes */
  fixed?: boolean;
  /** Nom lu par le lecteur d'écran, si le libellé seul ne suffit pas */
  accessibilityLabel?: string;
}) {
  const c = useTheme();
  // Le web ne sait pas réduire le texte pour qu'il tienne (adjustsFontSizeToFit) : on calcule la taille
  // d'après la largeur du choix et le mot le plus long, pour que le rendu ressemble à celui du téléphone.
  const [width, setWidth] = useState(0);
  const webSize = Platform.OS === 'web' && width ? Math.max(9, Math.min(12, (12 * (width - 10)) / longestWordWidth(label))) : undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      // Le web ne transmet pas accessibilityState au navigateur : l'état « choisi » passe par aria-selected.
      aria-selected={!!selected}
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      onLayout={Platform.OS === 'web' ? (e) => setWidth(e.nativeEvent.layout.width) : undefined}
      style={({ pressed }) => [
        styles.chip,
        fixed && styles.chipFixed,
        { borderColor: selected ? c.accent : c.line, backgroundColor: selected ? c.goalSoft : 'transparent' },
        pressed && { opacity: 0.7 },
        style,
      ]}>
      {children}
      {/* Plusieurs mots : deux lignes centrées, coupées entre les mots. Un seul mot : réduit s'il ne tient pas. */}
      <Text
        style={[styles.chipText, { color: selected ? c.text : c.textSecondary, fontWeight: selected ? '600' : '400' }, webSize ? { fontSize: webSize } : null]}
        numberOfLines={label.includes(' ') ? 2 : 1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Field({ label, style, secureTextEntry, ...props }: TextInputProps & { label: string }) {
  const c = useTheme();
  const [hidden, setHidden] = useState(true);
  const input = (
    <TextInput
      placeholderTextColor={c.textSecondary}
      secureTextEntry={secureTextEntry ? hidden : false}
      style={[styles.input, { color: c.text, backgroundColor: 'transparent', borderColor: c.line }, secureTextEntry && styles.inputWithToggle, style]}
      {...props}
    />
  );
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: c.textSecondary }]}>{label}</Text>
      {secureTextEntry ? (
        <View style={styles.secureWrap}>
          {input}
          {/* Mot de passe : bouton pour vérifier ce qu'on tape. */}
          <Pressable
            onPress={() => setHidden(!hidden)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Afficher le mot de passe' : 'Masquer le mot de passe'}
            style={styles.toggle}>
            <Text style={[styles.toggleText, { color: c.textSecondary }]}>{hidden ? 'Afficher' : 'Masquer'}</Text>
          </Pressable>
        </View>
      ) : (
        input
      )}
    </View>
  );
}

/** Ciel de la fiche d'un bloc, barre d'état du téléphone comprise (lot 55a). */
const BAND_HEIGHT = 145;

/** Distance (px) ou vitesse (px/s) vers le bas au-delà de laquelle une feuille glissée se ferme. */
export const SHEET_CLOSE_DISTANCE = 90;
export const SHEET_CLOSE_SPEED = 900;

type Measurable = { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void };
type Reveal = (view: Measurable | null) => void;
export const RevealContext = createContext<Reveal>(() => {});

/** Fait défiler juste ce qu'il faut pour montrer une partie qui s'ouvre (`Unfold`) ; `offset` : défilement actuel. */
export function useReveal(scrollRef: RefObject<unknown>, offset: RefObject<number>): Reveal {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (view) => {
    clearTimeout(timer.current);
    // Clavier en train de se fermer : attendre que la feuille ait repris sa hauteur.
    timer.current = setTimeout(
      () => {
        const area = scrollRef.current as (Measurable & { scrollTo: (o: { y: number; animated: boolean }) => void }) | null;
        area?.measureInWindow?.((_ax, top, _aw, height) => {
          view?.measureInWindow?.((_x, y, _w, h) => {
            // Partie plus haute que la place libre : son début, et la ligne qui l'ouvre, restent à l'écran.
            const by = Math.min(y + h + Spacing.two - (top + height), y - top - 56);
            if (by > 0) area.scrollTo({ y: offset.current + by, animated: true });
          });
        });
      },
      Keyboard.isVisible() ? 350 : 30,
    );
  };
}

/** Partie d'une feuille qui s'ouvre au toucher : la feuille défile juste ce qu'il faut pour la montrer en entier (lot 55a). */
export function Unfold({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const reveal = useContext(RevealContext);
  const ref = useRef<ComponentRef<typeof View>>(null);
  return (
    <View ref={ref} onLayout={() => reveal(ref.current)} style={style}>
      {children}
    </View>
  );
}

/**
 * Feuille qui monte du bas de l'écran. Se ferme par un toucher en dehors, ou en la glissant vers le bas
 * depuis sa poignée ou son titre (le contenu, lui, garde son défilement). `full` : presque tout l'écran
 * (éditeur de bloc), une bande reste en haut pour la fermer d'un toucher.
 * Retour, voile et glisser suivent `sheetCloseAction` : sous-page → page précédente ; saisie modifiée (`dirty`)
 * → « Abandonner les modifications ? ». `onClose` (bouton « Annuler » de la feuille) ferme sans question.
 * `black` (lot 55a) : tout l'écran, barre d'état comprise, sur le noir de l'appli ; `band` : ciel derrière un en-tête discret.
 */
export function Sheet({
  visible,
  onClose,
  title,
  full,
  children,
  onBack,
  right,
  head,
  light,
  dirty,
  black,
  band,
  onFold,
  footer,
  raised,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  full?: boolean;
  children: ReactNode;
  /** « ‹ » avant le titre : revenir à la page précédente de la feuille (choix d'un réglage) */
  onBack?: () => void;
  /** Action discrète à droite du titre (« Annuler ») */
  right?: ReactNode;
  /** À la place du titre : « ‹ Mardi 29 › » (Semaine) */
  head?: ReactNode;
  /** Titre plus léger (fiche d'un bloc, maquette du lot 15) */
  light?: boolean;
  /** Saisie modifiée et pas encore enregistrée : fermer par le retour, le voile ou le glisser demande confirmation. */
  dirty?: boolean;
  /** Fiche noire en plein écran (lot 55a) : elle se ferme par le retour, le glisser ou son bouton, il n'y a plus de voile à toucher */
  black?: boolean;
  /** Avec `black` : décor de l'en-tête (`SkyBand`), titre en petit */
  band?: ReactNode;
  /** Une partie est ouverte dans la feuille (`Unfold`) : retour et glisser la replient au lieu de fermer */
  onFold?: () => void;
  /** Toujours visible sous le contenu qui défile (« Enregistrer »), au-dessus du clavier */
  footer?: ReactNode;
  /** Champ ouvert dans un petit panneau (lot 58a) : il passe en haut de l'écran, loin du clavier */
  raised?: boolean;
}) {
  const c = useTheme();
  const kb = useKeyboardHeight();
  const insets = useSafeAreaInsets();
  // Sur Android plein écran, la hauteur annoncée du clavier n'inclut pas la barre de navigation du système.
  const lift = kb ? kb + (Platform.OS === 'android' ? insets.bottom : 0) : 0;
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  // Le bas fixe cache autant que le clavier, et grandit pendant la saisie (réponse de la fiche d'un objectif, lot 62d1).
  const [foot, setFoot] = useState(0);
  useKeepFocusedInputVisible(lift && lift + (footer ? foot : 0), scrollRef as never, offset);
  const reveal = useReveal(scrollRef, offset);
  const drag = useSharedValue(0);
  const [asking, setAsking] = useState(false);
  // Rouverte : repart de sa place, sans question.
  useEffect(() => {
    if (visible) drag.set(0);
  }, [visible, drag]);
  useOnChange(visible, () => setAsking(false));
  const requestClose = () => {
    const action = sheetCloseAction({ asking, hasBack: !!(onBack ?? onFold), dirty: !!dirty });
    if (action === 'close') return onClose();
    drag.set(withTiming(0, { duration: 160 }));
    if (action === 'continue') setAsking(false);
    else if (action === 'back') (onBack ?? onFold)?.();
    else {
      Keyboard.dismiss();
      setAsking(true);
    }
  };
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetY(6)
    .onUpdate((e) => {
      drag.set(Math.max(0, e.translationY));
    })
    .onEnd((e) => {
      if (e.translationY > SHEET_CLOSE_DISTANCE || e.velocityY > SHEET_CLOSE_SPEED) requestClose();
      else drag.set(withTiming(0, { duration: 160 }));
    });
  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: drag.get() }] }));
  // Le voile couvre tout l'écran (même la bande libérée sous la feuille qu'on glisse) et s'éclaircit à mesure qu'elle descend.
  const veil = useAnimatedStyle(() => ({ opacity: Math.max(0.2, 1 - drag.get() / 400) }));
  return (
    <Modal visible={visible} animationType="slide" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={requestClose}>
      {/* Les gestes d'une fenêtre Modal ont besoin de leur propre racine sur Android. */}
      <GestureHandlerRootView style={[styles.sheetRoot, raised && styles.sheetRootTop]}>
        <Animated.View style={[StyleSheet.absoluteFill, veil]}>
          <Pressable style={styles.backdrop} onPress={requestClose} accessibilityLabel="Fermer" />
        </Animated.View>
        {/* La feuille remonte au-dessus du clavier, sur iPhone comme sur Android. */}
        <Animated.View
          style={[
            styles.sheet,
            { backgroundColor: c.panel, borderColor: c.panelLine, marginBottom: lift, maxHeight: lift ? Dimensions.get('window').height - lift - 48 : full ? '94%' : '85%' },
            full && { height: lift ? Dimensions.get('window').height - lift - 48 : '94%' },
            black && [styles.sheetBlack, { backgroundColor: c.background }],
            raised && [styles.sheetTop, { paddingTop: insets.top, marginBottom: 0, maxHeight: Dimensions.get('window').height - lift }],
            moved,
          ]}>
          <GestureDetector gesture={pan}>
            <View
              style={[styles.sheetHead, black && { paddingTop: insets.top + Spacing.two }, band ? { height: Math.max(BAND_HEIGHT, insets.top + 100) } : null]}
              accessibilityHint="Glisser vers le bas pour fermer">
              {band}
              <View style={[styles.sheetTitleRow, black && styles.sheetTitleBlack]}>
                {onBack ? (
                  <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button" accessibilityLabel="Retour" style={styles.sheetBack}>
                    <Text style={[styles.sheetBackGlyph, { color: c.text }]}>‹</Text>
                  </Pressable>
                ) : null}
                {head ?? (
                  <Text accessibilityRole={black ? 'header' : undefined} style={[styles.sheetTitle, light && styles.sheetTitleLight, black && !band && styles.sheetTitlePage, !!band && styles.sheetTitleBand, styles.flexShrink, { color: band ? '#D5D1C7' : c.text }]}>
                    {title}
                  </Text>
                )}
                {right}
              </View>
            </View>
          </GestureDetector>
          <ScrollView
            ref={scrollRef}
            onScroll={(e) => {
              offset.current = e.nativeEvent.contentOffset.y;
            }}
            scrollEventThrottle={32}
            keyboardShouldPersistTaps="handled"
            // Clavier fermé : laisse la place à la barre de navigation du téléphone (ou à la barre d'accueil de l'iPhone).
            contentContainerStyle={[styles.sheetContent, { paddingBottom: footer ? Spacing.four : Spacing.five + (lift ? 0 : insets.bottom) }]}>
            <RevealContext.Provider value={reveal}>{children}</RevealContext.Provider>
          </ScrollView>
          {footer ? (
            <View onLayout={(e) => setFoot(Math.round(e.nativeEvent.layout.height))} style={[styles.sheetFooter, { backgroundColor: black ? c.background : undefined, paddingBottom: Spacing.three + (lift ? 0 : insets.bottom) }]}>
              {/* Le contenu s'efface dans le noir au lieu d'être coupé net. */}
              {black ? <View pointerEvents="none" style={styles.sheetFade} /> : null}
              {footer}
            </View>
          ) : null}
        </Animated.View>
        {asking ? (
          <View style={styles.askWrap}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setAsking(false)} accessibilityLabel="Continuer la saisie" />
            {/* Même panneau que les menus (`ActionPanel`), posé dans cette fenêtre : deux fenêtres l'une sur l'autre gênent le retour d'Android. */}
            <Animated.View entering={SlideInDown.duration(220)} accessibilityRole="alert" style={[styles.askPanel, { backgroundColor: c.panel, borderColor: c.panelLine, marginBottom: lift, paddingBottom: Spacing.five + (lift ? 0 : insets.bottom) }]}>
              <Text style={[styles.sheetTitle, styles.sheetTitleLight, styles.askTitle, { color: c.text }]}>{'Abandonner les modifications\u00a0?'}</Text>
              <Muted>Ce qui a été saisi ne sera pas enregistré.</Muted>
              {[{ label: 'Abandonner', onPress: onClose }, { label: 'Continuer', onPress: () => setAsking(false) }].map((x) => (
                <Pressable key={x.label} onPress={x.onPress} accessibilityRole="button" accessibilityLabel={x.label} style={({ pressed }) => [styles.askRow, pressed && { opacity: 0.6 }]}>
                  <Text style={[styles.menuText, { color: c.text }]}>{x.label}</Text>
                </Pressable>
              ))}
            </Animated.View>
          </View>
        ) : null}
      </GestureHandlerRootView>
    </Modal>
  );
}

/** Ligne d'un menu « ⋮ » ouvert dans une feuille (note, programme) ; `color` : action qui retire ou supprime. */
export function MenuRow({ label, onPress, color }: { label: string; onPress: () => void; color?: string }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.menuRow, { borderColor: c.line }, pressed && { opacity: 0.6 }]}>
      <Text style={[styles.menuText, { color: color ?? c.text }]}>{label}</Text>
    </Pressable>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export const uiStyles = StyleSheet.create({ hairline: { height: StyleSheet.hairlineWidth } });

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignItems: 'center' },
  statusVeil: { position: 'absolute', top: 0, left: 0, right: 0 },
  scroll: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.three,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.three,
  },
  fit: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center' },
  underHero: { paddingTop: Spacing.two, paddingHorizontal: Spacing.four, gap: Spacing.two },
  scrollAboveFooter: { paddingBottom: Spacing.four },
  footer: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: Spacing.three, paddingTop: Spacing.two, gap: Spacing.two },
  header: { paddingTop: Spacing.two, gap: Spacing.half },
  heroList: { paddingBottom: BottomTabInset + Spacing.four, gap: Spacing.three },
  heroItem: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: Spacing.four },
  heroTop: { paddingTop: Spacing.three },
  listTop: { gap: Spacing.three },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  backSpacer: { width: 44 },
  title: { fontSize: 28, fontWeight: '500', letterSpacing: -0.5 },
  subtitle: { fontSize: 13 },
  card: { borderWidth: 1, borderRadius: Radius.card, paddingHorizontal: 16, paddingVertical: 14, gap: 10, overflow: 'hidden' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two },
  cardTitle: { fontSize: 17, fontWeight: '500' },
  sheetTitleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  sheetBack: { width: 32, height: 36, justifyContent: 'center' },
  sheetBackGlyph: { fontSize: 30, lineHeight: 34 },
  flexShrink: { flex: 1, minWidth: 0 },
  sheetTitle: { fontSize: 24, fontWeight: '500', letterSpacing: -0.4 },
  sheetTitleLight: { fontSize: 22, fontWeight: '500', letterSpacing: -0.2 },
  muted: { fontSize: 13, lineHeight: 18 },
  body: { fontSize: 15, lineHeight: 21 },
  btn: { minHeight: 44, borderRadius: Radius.control, paddingVertical: 11, paddingHorizontal: Spacing.four, alignItems: 'center', justifyContent: 'center' },
  btnSmall: { minHeight: 44, borderRadius: Radius.control, paddingVertical: 8, paddingHorizontal: 14, alignSelf: 'flex-start', justifyContent: 'center' },
  btnText: { fontSize: 15, fontWeight: '500' },
  btnTextSmall: { fontSize: 13, fontWeight: '500' },
  iconBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  iconGlyph: { fontSize: 20, lineHeight: 22 },
  chip: { maxWidth: '100%', minHeight: 44, borderWidth: 1, borderRadius: Radius.control, paddingVertical: 8, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', gap: 4 },
  chipFixed: { height: 64, justifyContent: 'flex-start', paddingTop: 10 },
  chipText: { fontSize: 12, textAlign: 'center' },
  field: { gap: 4 },
  fieldLabel: { fontSize: 13 },
  secureWrap: { justifyContent: 'center' },
  inputWithToggle: { paddingRight: 80 },
  toggle: { position: 'absolute', right: 12 },
  toggleText: { fontSize: 13, fontWeight: '500' },
  input: { minHeight: 44, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  sheetRootTop: { justifyContent: 'flex-start' },
  sheetTop: { borderTopLeftRadius: 0, borderTopRightRadius: 0, borderBottomLeftRadius: 22, borderBottomRightRadius: 22, borderTopWidth: 0, borderBottomWidth: 1 },
  askWrap: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  askPanel: { borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, paddingHorizontal: Spacing.four, paddingTop: 20 },
  askTitle: { marginBottom: Spacing.three },
  askRow: { minHeight: 52, justifyContent: 'center' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, maxHeight: '85%', overflow: 'hidden' },
  sheetBlack: { flex: 1, maxHeight: '100%', borderTopWidth: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0 },
  sheetTitleBlack: { minHeight: 44 },
  sheetTitlePage: { fontFamily: Display.medium, fontWeight: undefined },
  sheetTitleBand: { fontSize: 14, fontWeight: '400', letterSpacing: 0 },
  sheetHead: { paddingHorizontal: Spacing.four, paddingTop: 20, paddingBottom: Spacing.two, gap: Spacing.three },
  sheetFooter: { paddingHorizontal: Spacing.four, paddingTop: Spacing.two },
  sheetFade: { position: 'absolute', left: 0, right: 0, top: -24, height: 24, backgroundImage: 'linear-gradient(180deg, rgba(11,11,12,0) 0%, #0B0B0C 100%)' },
  sheetContent: { padding: Spacing.four, paddingTop: Spacing.two, paddingBottom: Spacing.five, gap: Spacing.four },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  menuRow: { minHeight: 48, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  menuText: { fontSize: 16 },
});
