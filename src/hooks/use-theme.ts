import { Colors } from '@/constants/theme';

/** Couleurs de l'appli : un seul thème, sombre (« électrique »), quel que soit le réglage du téléphone. */
export function useTheme() {
  return Colors.dark;
}
