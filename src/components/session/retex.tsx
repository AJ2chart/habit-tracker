import { useEffect, useRef, type ComponentRef } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { Button } from '@/components/ui';
import { MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const TOAST_MS = 2600;
/** Au-delà, le texte défile dans son champ : « Enregistrer » reste au-dessus du clavier. */
const LONG = 100;

/** Retex en cours d'écriture : son exercice (celui touché, même si la séance avance derrière) et son texte. */
export interface RetexDraft {
  typeId: string;
  exercise: string;
  /** Ce qui était gardé à l'ouverture */
  start: string;
  text: string;
  /** Le repos s'est fini pendant l'écriture, sous les yeux : en sortant, on revient à la série */
  restEnded?: boolean;
}

/**
 * Écriture d'une phrase sous le ciel : retex d'un exercice (lot 58c), note ou nom de la séance finie (lot 58d). L'ancien texte est dans le champ, une croix le vide. L'écran
 * compte sur `onHeight` (champ et bouton) pour laisser la place : « Enregistrer » reste au-dessus du clavier.
 */
export function PhraseEditor({
  label,
  placeholder,
  what,
  text,
  max,
  canSave,
  error,
  onChange,
  onSave,
  onClose,
  onHeight,
}: {
  label: string;
  placeholder: string;
  /** « le retex », pour les boutons lus : « Effacer le retex » */
  what: string;
  text: string;
  max: number;
  canSave: boolean;
  error: string;
  onChange: (text: string) => void;
  onSave: () => void;
  onClose: () => void;
  onHeight: (h: number) => void;
}) {
  const c = useTheme();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  return (
    // Le clavier s'ouvre : la place est déjà faite, on reste en haut au lieu de suivre le curseur.
    <ScrollView ref={scroll} onLayout={() => scroll.current?.scrollTo({ y: 0, animated: false })} style={styles.flex} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View onLayout={(e) => onHeight(e.nativeEvent.layout.height)} style={styles.main}>
        <Text style={[styles.label, { color: c.textSecondary }]} numberOfLines={1}>{label}</Text>
        <PhraseField text={text} max={max} placeholder={placeholder} what={what} onChange={onChange} short />
        {error ? (
          <Text style={[styles.label, { color: c.warn }]} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <Button
          label="Enregistrer"
          disabled={!canSave}
          onPress={() => {
            Keyboard.dismiss();
            onSave();
          }}
          style={styles.save}
        />
      </View>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={`Fermer ${what}`} style={({ pressed }) => [styles.close, pressed && styles.pressed]}>
        <Text style={[styles.closeText, { color: c.textSecondary }]}>Fermer</Text>
      </Pressable>
    </ScrollView>
  );
}

/** Champ d'une phrase, sans boîte : une ligne dessous, une croix pour le vider. `short` : trois lignes au plus, le texte défile dedans. */
export function PhraseField({ text, max, placeholder, what, onChange, short }: { text: string; max: number; placeholder: string; what: string; onChange: (text: string) => void; short?: boolean }) {
  const c = useTheme();
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  return (
    <View style={[styles.field, { borderBottomColor: c.text }]}>
      <TextInput
        ref={field}
        value={text}
        // Une seule phrase : pas de retour à la ligne, même collé.
        onChangeText={(t) => onChange(t.replace(/\s*\n\s*/g, ' '))}
        multiline
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
        autoFocus
        maxLength={max}
        placeholder={placeholder}
        placeholderTextColor={c.textSecondary}
        selectionColor={c.accent}
        maxFontSizeMultiplier={1.3}
        accessibilityLabel={placeholder}
        style={[styles.input, short && max > LONG && styles.long, { color: c.text }]}
      />
      {text ? (
        <Pressable
          onPress={() => {
            onChange('');
            field.current?.focus();
          }}
          accessibilityRole="button"
          accessibilityLabel={`Effacer ${what}`}
          style={({ pressed }) => [styles.wipe, pressed && styles.pressed]}>
          <LineIcon name="croix" size={20} color={c.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** « Retex gardé pour la prochaine fois. » : dit en passant au-dessus des boutons, sans rien à toucher. */
export function RetexToast({ text, onDone }: { text: string; /** Stable (setState), sinon le délai repartirait à chaque rendu */ onDone: (text: string) => void }) {
  const c = useTheme();
  useEffect(() => {
    if (!text) return;
    const t = setTimeout(() => onDone(''), TOAST_MS);
    return () => clearTimeout(t);
  }, [text, onDone]);
  if (!text) return null;
  return (
    <View pointerEvents="none" style={styles.toastWrap}>
      <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.toast, { color: c.text, backgroundColor: c.backgroundSelected }]}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: Spacing.four },
  main: { paddingTop: 6, paddingBottom: 8 },
  label: { fontSize: 15, lineHeight: 20 },
  field: { flexDirection: 'row', gap: 10, borderBottomWidth: 1, marginTop: 4, marginBottom: 12 },
  // Trois lignes : 90 caractères se lisent en entier, sans défiler, même à 360 px.
  input: { flex: 1, minWidth: 0, minHeight: 80, fontSize: 17, lineHeight: 24, paddingHorizontal: 0, paddingVertical: 4, textAlignVertical: 'top', outlineStyle: 'solid', outlineWidth: 0 },
  long: { maxHeight: 80 },
  wipe: { width: 44, height: 44, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  save: { minHeight: 54, borderRadius: Radius.big },
  close: { minHeight: 50, alignItems: 'center', justifyContent: 'center' },
  closeText: { fontSize: 16 },
  pressed: { opacity: 0.6 },
  toastWrap: { position: 'absolute', left: Spacing.four, right: Spacing.four, bottom: '100%' },
  toast: { fontSize: 15, lineHeight: 20, paddingHorizontal: 16, paddingVertical: 14, borderRadius: Radius.control, overflow: 'hidden' },
});
