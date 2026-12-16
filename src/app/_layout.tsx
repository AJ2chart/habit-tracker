import {
  SpaceGrotesk_400Regular,
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
  useFonts,
} from '@expo-google-fonts/space-grotesk';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { Suspense, useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { Colors } from '@/constants/theme';
import { unlockDatabase } from '@/db/encryption';
import { migrate } from '@/db/schema';
import { AppDataProvider } from '@/hooks/use-app-data';
import { useOpenDayFromNotification } from '@/notifications/open-day';
import { setupSignalChannels } from '@/notifications/timer';
import type { SQLiteDatabase } from 'expo-sqlite';

/** Ouverture de la base : déverrouillage (chiffrement) puis mise à jour du schéma. */
async function initDatabase(db: SQLiteDatabase) {
  await unlockDatabase(db);
  await migrate(db);
  // Contrôle visuel (version web seulement) : `?seed=extreme` ou `?seed=empty` charge des données de test.
  if (process.env.EXPO_OS === 'web' && typeof location !== 'undefined') {
    const seed = new URLSearchParams(location.search).get('seed');
    if (seed) await (await import('@/db/test-seed')).seedForTests(db, seed);
  }
}

SplashScreen.preventAutoHideAsync();

// Version web, pour rendre comme Android : coupe les mots trop longs pour leur cadre (sinon ils débordent),
// et laisse un texte ou un champ rétrécir dans sa ligne (Android n'impose pas de largeur minimale ; le
// navigateur, si : le voisin était poussé hors de la carte). :where() cède devant toute largeur minimale voulue.
if (process.env.EXPO_OS === 'web' && typeof document !== 'undefined') {
  const style = document.createElement('style');
  style.textContent = 'div, span { overflow-wrap: anywhere; } :where([dir="auto"], input, textarea) { min-width: 0; }';
  document.head.appendChild(style);
}

/** Navigation en thème sombre, sur le noir de l'appli. */
const NavTheme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: Colors.dark.background, card: Colors.dark.background, border: Colors.dark.line, primary: Colors.dark.accent, text: Colors.dark.text } };

function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.dark.background }}>
      <ActivityIndicator />
    </View>
  );
}

export default function RootLayout() {
  useOpenDayFromNotification();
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
      <Suspense fallback={<Loading />}>
        {/* Base locale, chiffrée dans la version installable (en clair dans Expo Go). */}
        <SQLiteProvider databaseName="habit-tracker.db" onInit={initDatabase} useSuspense>
          <AnimatedSplashOverlay />
          {/* Pile racine : les onglets, puis Réglages et Objectifs qui s'ouvrent par-dessus (en-têtes dessinés par les écrans). */}
          {/* Données partagées par tous les écrans : un seul chargement, relu après chaque écriture. */}
          <AppDataProvider>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.dark.background } }} />
          </AppDataProvider>
        </SQLiteProvider>
      </Suspense>
    </ThemeProvider>
    </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
