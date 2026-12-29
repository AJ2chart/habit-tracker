import {
  SpaceGrotesk_400Regular,
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
  useFonts,
} from '@expo-google-fonts/space-grotesk';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { DatabaseGate, Loading } from '@/components/database-gate';
import { Colors } from '@/constants/theme';
import { AppDataProvider } from '@/hooks/use-app-data';
import { useOpenDayFromNotification } from '@/notifications/open-day';
import { setupSignalChannels } from '@/notifications/timer';

SplashScreen.preventAutoHideAsync();

// Version web, pour rendre comme Android : coupe les mots trop longs pour leur cadre (sinon ils débordent),
// et laisse un texte ou un champ rétrécir dans sa ligne (Android n'impose pas de largeur minimale ; le
// navigateur, si : le voisin était poussé hors de la carte). :where() cède devant toute largeur minimale voulue.
// Un champ de plusieurs lignes grandit avec son texte, comme sur Android (lot 65b2).
// Pas de recalage du défilement quand le contenu change (Android n'en fait pas) : la page sautait sous le doigt (lot 61).
if (process.env.EXPO_OS === 'web' && typeof document !== 'undefined') {
  const style = document.createElement('style');
  style.textContent = '* { overflow-anchor: none; } div, span { overflow-wrap: anywhere; } :where([dir="auto"], input, textarea) { min-width: 0; } textarea { field-sizing: content; } ::selection { background: #FFD23F59; }';
  document.head.appendChild(style);
}

/** Navigation en thème sombre, sur le noir de l'appli. */
const NavTheme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: Colors.dark.background, card: Colors.dark.background, border: Colors.dark.line, primary: Colors.dark.accent, text: Colors.dark.text } };

/** Pile racine. Les rappels touchés n'ouvrent un jour qu'une fois la pile en place (pas depuis l'écran de secours). */
function AppStack() {
  useOpenDayFromNotification();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.dark.background } }} />;
}

export default function RootLayout() {
  // Lot 17 : les trois catégories de signaux existent dès le lancement, les anciennes sont supprimées.
  useEffect(() => void setupSignalChannels(), []);
  // Space Grotesk (titres et chiffres) : chargée avant le premier affichage, pour éviter un saut de police.
  const [fontsLoaded, fontError] = useFonts({ SpaceGrotesk_400Regular, SpaceGrotesk_500Medium, SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold });
  if (!fontsLoaded && !fontError) return <Loading />;
  return (
    // Gestes (glisser un bloc pour le retirer) et clavier pour toute l'appli (voir AGENTS.md, « Clavier et champs de saisie »).
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: Colors.dark.background }}>
    <KeyboardProvider>
    <ThemeProvider value={NavTheme}>
      <AnimatedSplashOverlay />
      {/* Base locale, chiffrée dans la version installable (en clair dans Expo Go) ; écran de secours si elle ne s'ouvre pas. */}
      <DatabaseGate>
        {/* Données partagées par tous les écrans : un seul chargement, relu après chaque écriture. */}
        <AppDataProvider>
          {/* Pile racine : les onglets, puis Réglages et Objectifs qui s'ouvrent par-dessus (en-têtes dessinés par les écrans). */}
          <AppStack />
        </AppDataProvider>
      </DatabaseGate>
    </ThemeProvider>
    </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
