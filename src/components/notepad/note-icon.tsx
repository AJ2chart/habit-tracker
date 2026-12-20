import { SymbolView, type AndroidSymbol } from 'expo-symbols';
import light from 'expo-symbols/androidWeights/light';

import { useTheme } from '@/hooks/use-theme';
import { noteIconSymbol } from '@/logic';

/**
 * Icône au trait d'une note du bloc-notes (lot 23b) : collection d'icônes Google, dessinée par une police chargée
 * avec la mise à jour à distance (sans brique native). Jaune par défaut ; rien pour « Aucune » ou une clé inconnue.
 */
export function NoteIcon({ icon, size = 18, color }: { icon: string | null; size?: number; color?: string }) {
  const c = useTheme();
  const name = noteIconSymbol(icon);
  if (!name) return null;
  return <NoteSymbol name={name} size={size} color={color ?? c.accent} />;
}

/** Icônes redressées pour suivre la maquette (l'haltère de la collection est en biais). */
const TURNED: Record<string, string> = { exercise: '45deg' };

/** Une icône de la collection par son nom (ex. « sticky_note_2 » pour l'emplacement vide). */
export function NoteSymbol({ name, size = 18, color }: { name: string; size?: number; color: string }) {
  const symbol = name as AndroidSymbol;
  return (
    <SymbolView
      name={{ ios: 'square', android: symbol, web: symbol }}
      size={size}
      tintColor={color}
      weight={{ ios: 'light', android: light }}
      style={TURNED[name] ? { transform: [{ rotate: TURNED[name] }] } : undefined}
    />
  );
}
