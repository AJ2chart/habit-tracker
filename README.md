# Carnet d'aube

Appli mobile (Android) de journal, de suivi d'habitudes et d'emploi du temps, avec objectifs hebdomadaires, mensuels et annuels.

- **Stack** : Expo SDK 58 (React Native, TypeScript), Expo Router, SQLite chiffrée (SQLCipher), react-native-keyboard-controller, react-native-gesture-handler (glisser pour retirer un bloc), expo-keep-awake (écran allumé pendant une séance ou une méditation ; déjà embarqué par Expo), police Space Grotesk (`@expo-google-fonts/space-grotesk`).
- **Écrans** : onglets Aujourd'hui · Semaine · Analyse · Journal (`src/app/(tabs)`) ; Réglages (icône en haut d'Aujourd'hui) et Objectifs (depuis Semaine) s'ouvrent par-dessus, avec un bouton retour ; de même pour les écrans Séance (`seance.tsx`, depuis un bloc Séance lié à un modèle de séance ou le bouton de Volt), Méditation (`meditation.tsx`, étape de routine avec minuteur), Intervalles (`intervalles.tsx`, exercice en mode intervalles ou étape de routine avec préréglage), éditeur de modèle (`modele.tsx`, glisser-déposer des exercices) et import de programme (`import-programme.tsx`, format décrit dans `docs/format-programme.md`). Thème unique sombre « électrique » : `src/constants/theme.ts`.
- **Code** : `src/app` (écrans), `src/components`, `src/db` (base, chiffrement, actions, sauvegarde ; `quick-note.ts` : note rapide horodatée, à réutiliser pour un futur widget), `src/logic` (calculs purs), `src/notifications` (rappels ; versions `.web.ts` sans notifications).
- **Module natif** : `modules/aube-wake` (module Expo local, relié automatiquement ; Android seulement) : écran plein au réveil, notification plein écran à l'heure du rappel du matin tant que le check-in n'est pas fait, écran sobre par-dessus l'écran de verrouillage, déverrouillage demandé avant d'ouvrir l'appli. Le config plugin `plugins/with-wake-screen.js` ajoute l'autorisation `USE_FULL_SCREEN_INTENT`. Côté appli : `src/notifications/wake-screen.ts` (sans effet si le module est absent) et `wakeScreenTarget` dans `src/logic/reminders.ts`. Toute modification de `modules/` ou `plugins/` demande une nouvelle version Android.
- **Base** : schéma versionné dans `src/db/schema.ts` (v12 : exercices en 4 modes avec charge, note et séquence d'intervalles, copie « juste aujourd'hui » d'un modèle, programmes importés, charge et temps d'une série, séances réalisées avec durée et ressenti ; v11 : catégories colorées des blocs, tâches sans heure reportées au lendemain avec leur nombre de reports, description commune d'un bloc répété ; v10 : priorité du jour épinglée sur un bloc du planning ; v9 : programmes de séance et leurs exercices, bloc ou règle lié à un programme ; v8 : blocs répétés retirés « juste aujourd'hui », mesures à noter par bloc ; v7 : blocs typés avec ou sans heure et rappel, règles liées au travail, jours off et vacances, mesures chiffrées ; v6 : matin avec questions guidées et priorité tenue, planning validé, notes rapides). Ne jamais modifier un bloc de migration déjà publié.

## Mises à jour et versions

- **Mise à jour à distance** : chaque modification de `main` lance `.github/workflows/mise-a-jour.yml` (TypeScript, tests, puis EAS Update sur le canal `preview`).
- **Nouvelle version complète** (brique native ajoutée ou changée) : workflow « Nouvelle version Android » (`version-android.yml`, lancement manuel). Augmenter `version` dans `app.json` : les mises à jour à distance ne visent que les applis de la même version.

## Tests

- `npx tsx tests/logic.test.ts` : calculs (`src/logic` ; lot 5 dans `days.ts` : grille de la semaine, facteurs, jours difficiles, sport, filtres du Journal).
- `npx tsx tests/db.test.ts` : migrations et lecture/écriture de la base (SQLite de Node).
- `npx tsx tests/backup.test.ts` : sauvegarde chiffrée.
- **Contrôle béton** (lancement manuel, `.github/workflows/controle-beton.yml`) : lint sans alerte, TypeScript, expo-doctor, tous les tests, puis contrôle visuel de la version web avec Playwright (`tests/e2e/visual.mjs`) : débordements, textes coupés, textes cassés (`undefined`, pluriels…), erreurs JavaScript, interactions minutées aussi sur processeur ralenti ×6. Données de test : version web ouverte avec `?seed=extreme` ou `?seed=empty` (`src/db/test-seed.ts`, jamais utilisé sur le téléphone). Le rapport complet et des captures sont publiés sur la branche `controle-beton-rapport`. Pour corriger vite, une partie seulement du contrôle visuel : `ONLY=timed` (interactions), `ONLY=slow` (ralenti ×6), `ONLY=extreme,volt`, `ONLY=empty`, `ONLY=session`, `ONLY=lot5` (Semaine, Analyse, Journal), `ONLY=selftest` (le Contrôle béton lance toujours tout).

Données : tout reste sur le téléphone, dans une base chiffrée dont la clé est gardée par le stockage sécurisé du système.

## Sons des intervalles

`assets/sounds/bip.wav` et `gong.wav` sont générés par `python3 scripts/sons.py` (aucune bibliothèque audio : ils sont joués par les notifications programmées, qui font aussi vibrer la montre écran verrouillé). Un changement de son demande un nouvel APK.
