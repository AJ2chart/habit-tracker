import { useLayoutEffect, useRef, type ComponentRef } from 'react';
import { Platform, type TextInput } from 'react-native';

/**
 * Champ multiligne qui grandit avec son texte. Sur le téléphone, le système le fait déjà
 * (minHeight / maxHeight suffisent) ; sur le web, la zone de texte garde sa hauteur :
 * on la recalcule d'après son contenu, entre `min` et `max` (au-delà, elle défile).
 */
export function useAutoGrow(value: string, min: number, max: number) {
  const ref = useRef<ComponentRef<typeof TextInput>>(null);
  useLayoutEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = ref.current as unknown as HTMLTextAreaElement | null;
    if (!el?.style) return;
    el.rows = 1; // sans cela, le navigateur garde la place de deux lignes, même vide
    el.style.height = 'auto';
    el.style.height = `${Math.min(max, Math.max(min, el.scrollHeight + 2))}px`;
  }, [value, min, max]);
  return ref;
}
