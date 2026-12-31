This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Clavier et champs de saisie (à respecter pour tout nouveau champ)

Problème déjà rencontré plusieurs fois (Gleamvault, Carnet d'aube) : sur Android en plein écran, le système ne pousse pas le contenu au-dessus du clavier, qui recouvre le champ touché.

- Tout champ de saisie doit vivre dans un `Screen` ou une `Sheet` (`src/components/ui.tsx`).
  - `Screen` utilise `KeyboardAwareScrollView` de **react-native-keyboard-controller** (le `KeyboardProvider` est posé dans `src/app/_layout.tsx`) : défilement natif jusqu'au champ qui a le focus, y compris quand on passe d'un champ à l'autre ou qu'un champ apparaît au toucher. `bottomOffset` laisse la place à la barre de suggestions du clavier.
  - `Sheet` (fenêtre `Modal`) remonte au-dessus du clavier et garde le champ visible via `useKeepFocusedInputVisible` (`src/hooks/use-keyboard.ts`).
  - Une première version maison (défilement calculé à l'ouverture du clavier) ne suffisait pas : ne pas y revenir pour les écrans.
- Une longue liste (Journal, résultats) utilise `ListScreen` (`src/components/ui.tsx`) : FlatList qui ne dessine que ce qui est visible, avec le même défilement clavier que `Screen` (champs dans `top`). Jamais de FlatList dans un `Screen` (liste dans une liste).
- Ne pas ajouter de `KeyboardAvoidingView` ni de défilement maison dans un composant : ça entre en conflit avec ce mécanisme.
- Un champ qui apparaît au toucher (édition en place, `autoFocus`) est couvert par le mécanisme : ne rien ajouter.
- Avant de livrer un écran avec des champs, vérifier : champ en bas de l'écran, champ en bas d'une feuille, passage d'un champ à l'autre clavier ouvert, champ qui apparaît au toucher.

## Base de données

- Données partagées (`src/hooks/use-app-data.tsx`, `src/db/live-data.ts`) : chargées une fois et relues après chaque écriture. Toute écriture passe par le `db` donné par `useAppData()` (il note les tables modifiées), jamais par `useDatabase()` directement (base brute, réservée à `AppDataProvider`) : sinon l'écran ne se met pas à jour. Après une écriture, seules les tables changées sont relues (`loadChanged`, `src/db/repo.ts`) : ne jamais modifier sur place les données reçues (tri, ajout dans une liste…), la modification resterait. Rappels et widgets ne sont reprogrammés que si une table qui les concerne a changé (`affectsReminders`, `src/logic/changes.ts`) : s'ils se mettent à lire une nouvelle donnée, mettre à jour cette liste (un test le vérifie). Un écran caché garde les données qu'il affichait et ne prend les nouvelles qu'en redevenant visible (`useIsFocused` dans `useAppData`) : ne pas compter sur un écran caché pour réagir à une écriture. Pas de relecture au focus d'un écran (`useFocusEffect`) : le contrôle visuel signale une relecture au changement d'onglet (`ONLY=partage`).
- Ouverture de la base : `src/db/open.ts`, affichée par `DatabaseGate` (`src/components/database-gate.tsx`). Si elle échoue, écran de secours : l'ancienne base est renommée (`swapBase`, `src/db/rescue.ts`), jamais effacée, et une clé perdue n'est jamais remplacée en silence (une nouvelle clé n'ouvrirait pas la base existante).
- Toute écriture groupée (transaction) passe par la file commune `src/db/serial.ts` (`inTransaction`, `serial`) : deux transactions ouvertes en même temps sont refusées par SQLite et les données perdues (bug vu sur appareil ralenti en renommant puis ajoutant une question). Ne jamais appeler une fonction qui passe par cette file depuis l'intérieur d'une transaction (blocage).

## Contrôle béton

**Contrôle complet ou partiel** (décidé avec l'utilisateur le 29 déc. 2026) : **l'outil choisit, pas toi** (lot 66b2, `scripts/choix.mjs`).
- Lancer « Contrôle béton » avec la case « parties » **vide**. L'outil compare l'appli à la dernière version contrôlée et lance les parties qui passent par ce qui a changé, plus « tour » (chaque écran ouvert une fois) et tous les tests du code. Le résumé de l'exécution dit quoi et pourquoi.
- Il passe de lui-même en **complet** pour la base et la sauvegarde, les données partagées, la navigation, les bibliothèques et le code natif, les outils du contrôle, ce que toutes les parties traversent, et dans le doute. La liste est `FULL` (`scripts/choix.mjs`).
- « tout » force un complet : toujours avant une nouvelle version Android.
- Des parties écrites à la main (`fin,retex`) servent à travailler ; elles ne permettent pas de publier.
- « Jamais exécuté par le contrôle visuel », dans le résumé : même un complet ne le voit pas (code Android surtout). Le couvrir par un test, ou dire à l'utilisateur quoi vérifier sur son téléphone.
- Risque accepté par l'utilisateur : un défaut que l'outil ne rattache à aucune partie attend le contrôle de nuit.
- **Verrou** (lot 66a) : `mise-a-jour.yml` refuse de publier si ce contenu exact n'a pas réussi un complet, ou un partiel choisi par l'outil ; `version-android.yml` exige un complet. Le contenu compte, pas le numéro d'envoi : une fusion ou un document ajouté ne redemande rien.
- **Publication refusée** : `main` contient l'appli, le téléphone ne l'a pas. Lancer le contrôle qui manque, puis relancer « Mise à jour de l'appli » sur `main`. Un envoi de documents entre-temps ne publie rien et ne fait rien oublier. Ce qui est vraiment sur le téléphone : le numéro écrit dans la branche `version-publiee`, remplie par l'automatisation seule, jamais à la main.
- **Publication forcée** (case « sans_controle », avec la raison) : seulement si le contrôle lui-même est en panne, jamais pour gagner du temps ni parce qu'il trouve une alerte, avec le « oui » de l'utilisateur pour cette fois-là, et une ligne dans `docs/decisions.md`. Impossible pour une version Android.
- **Chaque nuit**, un contrôle complet passe sur `main`, sauf si ce contenu en a déjà réussi un. S'il échoue, un ticket GitHub « Contrôle de nuit » prévient l'utilisateur. Au début d'un chantier :
  - la dernière nuit a tourné et réussi : `gh api 'repos/{owner}/{repo}/actions/workflows/controle-beton.yml/runs?event=schedule&per_page=1' -q '.workflow_runs[] | [.created_at, .conclusion] | @tsv'`. Rien, ou plus de 36 h : le contrôle de nuit ne marche plus, le dire à l'utilisateur et réparer (GitHub le coupe seul après 60 jours sans activité) ;
  - le rapport du dernier complet : `git fetch origin controle-complet-rapport`, puis `git show FETCH_HEAD:rapport.md` (et `version.txt`, la version contrôlée). Une alerte se dit à l'utilisateur et se corrige avant le reste ; fermer ensuite le ticket.
- **Deux sessions, `main` a avancé** : fusionner `main`, puis repasser le contrôle (le verrou l'impose ; l'outil choisit quoi, vu au 63b : deux versions 32 de la base). Le « oui » déjà donné reste valable ; le redemander, résultat à l'appui, seulement si les deux ont modifié le même écran ou la base. Si `main` n'a reçu que des documents, fusionner suffit.

**Défaut signalé par l'utilisateur** : refaire son geste exact avant de corriger. S'il y a plusieurs façons d'arriver au même écran, lui demander laquelle a servi. Le test échoue sans le correctif, pour la bonne raison, et passe avec (vu au 63b : le premier correctif réparait une tâche à heure fixe, la sienne était sans heure).

Après une grosse évolution, **et toujours avant de lancer une nouvelle version Android** (`version-android.yml`), lancer le workflow « Contrôle béton » complet (case « parties » : `tout` ; voir README) et viser **0 alerte** : chaque alerte est examinée ; un faux positif se corrige dans le détecteur (`tests/e2e/detecteurs.mjs`), jamais en l'ignorant ni en relançant automatiquement un test raté. Tout bug trouvé laisse un test permanent. Toute nouveauté d'écran ou de logique arrive avec son test (logique dans `src/logic` + `tests/logic.test.ts`, base dans `tests/db.test.ts`, interaction dans `tests/e2e/parties/`).

Tout nouveau texte qui n'apparaît que dans certains cas (bloc sans heure, jour off, valeur absente…) est affiché au moins une fois par le contrôle visuel : compléter `?seed=extreme` (`src/db/test-seed.ts`) pour qu'il existe, et faire ouvrir par le contrôle visuel (`tests/e2e/parties/`) la fiche ou l'écran qui le montre, en vérifiant sa présence. Un texte jamais affiché pendant le contrôle n'est jamais vérifié (vu au chantier 1 : la fiche d'un bloc n'était jamais ouverte).

Tout geste (glisser, appui long…) est joué par le contrôle visuel, et on vérifie qu'il ne déclenche pas en plus un toucher au relâcher (vu au chantier 2 : relâcher un glisser ouvrait la fiche du bloc).

Le contrôle visuel attend un repère de l'écran (un texte qui n'existe qu'une fois les données chargées, ex. `gotoToday`) plutôt qu'une pause fixe : une pause trop courte fait vérifier l'écran de chargement et donne de fausses alertes, ou en cache de vraies (vu au chantier 2).

Tout texte transformé en recherche (expression régulière, filtre, tag) est testé avec des tirets, des accents et des majuscules (vu au lot 2 : un tag avec tiret, #mal-de-tête, faisait planter l'appli).

Un repère du contrôle visuel ne dépend jamais d'une donnée que le contrôle lui-même modifie ou supprime plus tôt (vu au lot 2 : le rappel de la priorité servait de repère alors que la priorité venait d'être retirée).

Un repère du contrôle visuel n'est jamais un texte que l'écran précédent garde en mémoire derrière le nouveau (la pile de navigation garde les écrans quittés) : le repère serait trouvé deux fois, ou avant la fin de l'action. Attendre plutôt un élément propre au nouvel écran, ou un nombre d'éléments (vu au lot 4 : après l'import, « Prépa 10 km » existait sur la page d'import cachée et dans Réglages).

Un texte attendu par le contrôle visuel se cherche seulement parmi les éléments visibles (`.filter({ visible: true })`), jamais avec un simple `.first()` : l'écran précédent, caché derrière dans la pile, peut contenir le même texte et donner une fausse alerte (vu au Contrôle béton des lots 7 à 13 : « Durée » de fin de séance confondu avec « Durée : 7 h 15 » de la carte « Ce matin »).

Un élément rogné par un conteneur qui masque le débordement (carte aux coins arrondis, ligne qui glisse) est une alerte « bloc coupé en silence », même s'il n'a pas de texte : vu au lot 3, la marque « habitude » était coupée au bord de la carte « À faire » sans qu'aucun détecteur ne le voie. La version web doit rendre comme Android (textes et champs qui rétrécissent dans leur ligne, règle dans `src/app/_layout.tsx`) : un écart du web donne de fausses alertes ou en cache de vraies.

Le code Android des widgets (`modules/aube-widgets`) est compilé à chaque Contrôle béton, sans alerte tolérée (`scripts/compile-widgets-android.sh`) : sans cela, une faute dans le dessin d'un widget ne se voyait qu'à la fabrication de la version Android. Un nouveau fichier Kotlin qui dépend d'Expo (comme `AubeWidgetsModule.kt`) est écarté de cette compilation dans le script ; tout autre fichier y passe (règle ajoutée le 17 déc. 2026, après le lot 19d2).

Toute modification de briques natives (`modules/`, `plugins/`, bibliothèque avec du code natif, mise à jour d'Expo ou de React Native) passe la version dans `app.json` dans le même lot : la mise à jour à distance suit cette version (`runtimeVersion` : `appVersion`), et sans ce passage une fusion sur `main` enverrait au téléphone du code prévu pour des briques natives qu'il n'a pas, avec un risque de plantage. Le Contrôle béton vérifie ce passage avant chaque nouvelle version Android (vu au lot 19b : version passée de 1.7.1 à 1.8.0 avec la mise à jour d'Expo).

Toute nouvelle bibliothèque s'installe avec `npx expo install` (version accordée au SDK ; sans accès au site d'Expo, `EXPO_OFFLINE=1 npx expo install`), et le diagnostic Expo (`npx expo-doctor`) doit passer avant la fusion, pas seulement avant la fabrication de l'APK : une brique exigée par une bibliothèque et non installée peut faire planter l'appli sur le téléphone. Un test vérifie que chaque brique Expo exigée par une bibliothèque est installée directement (vu au lot 22b : expo-audio demandait expo-asset).

Avant le Contrôle béton, fusionner `main` dans la branche du chantier (`git fetch` puis `git merge origin/main`) et contrôler la version fusionnée : d'autres sessions publient sur `main` pendant un chantier et peuvent avoir modifié les mêmes écrans (vu à la phase A : la carte « À faire » refaite en parallèle par une autre session).

Une date des données de test (`src/db/test-seed.ts`) se calcule toujours à partir de `today` (`addDays(today, -2)`…), jamais écrite en dur : le contrôle visuel fixe son horloge (25 nov. 2026), et une date fixe peut tomber dans son futur (vu au lot 14 : sauvegarde du 12 déc. affichée « il y a -18 jour »).

Un défilement de côté voulu (rangée de pastilles qui glisse) se marque dans le code avec `dataSet={{ defile: 'lateral' }}` (attribut `data-defile="lateral"` sur le web) : le détecteur « défilement latéral » ignore ce seul panneau et signale tous les autres, ainsi que la page entière (vu au Journal refait : la rangée de pastilles était signalée à juste titre comme panneau qui défile).

Pas de texte sombre sur fond sombre, même estompé : un bouton jaune désactivé passe en fond gris et texte clair (jamais par transparence), et une indication de champ (placeholder) n'est pas plus sombre que `textSecondary`. Sur Android, le réglage « texte à contraste élevé » détoure ces textes (vu au lot 15d : « Ajouter un titre » et « Enregistrer » détourés dans la fiche ; vérifié par `ONLY=fiche`).

Dans une feuille d'édition (préréglage, fiche…), le bouton qui valide (« Enregistrer ») reste atteignable sur le téléphone sans défiler : de préférence en haut de la feuille, à côté du titre (`right` de `Sheet`), et le message d'erreur juste sous le titre. Le contrôle visuel vérifie sa place (dans le premier tiers de l'écran), car la version web ne montre pas ce défaut (vu au lot 21 : la feuille de l'éditeur de respiration ne défilait pas sur Android, « Enregistrer » en bas était hors d'atteinte).

Dans un panneau du bas (`ActionPanel`), une question se pose toujours dans le titre (« Supprimer Pull A ? »), le constat en gris dessous, les réponses courtes et décollées du texte. Le contrôle visuel surveille chaque panneau qui s'ouvre, même sans capture (`watchPanels`, `tests/e2e/outils.mjs`) : « check DA » dans une alerte vient de là (vu au lot 65b2 : la suppression s'intitulait « Pull A »).

Tout bouton avec du texte est un rectangle arrondi (`Radius.control`, ou `Radius.big` pour les gros boutons de séance), jamais une pilule ; seuls les boutons à icône sont ronds. Une couleur d'humeur utilisée pour un texte se prend dans `MoodTextColors`, pas dans `MoodColors` (son rouge est trop sombre sur une carte). Le contrôle visuel vérifie la forme sur tous les écrans et un contraste d'au moins 4,5 sur les textes d'Analyse (règle ajoutée au lot 40).

Une grille à nombre de colonnes fixe (calendrier de 7 jours) se dessine rangée par rangée, avec des cases en `flex: 1` : jamais des cases en `100 / 7` % qui passent seules à la ligne (`flexWrap`). Android arrondit les largeurs, la 7e case passe dessous et tout se décale, sans que la version web le montre (vu au lot 56a : colonne du dimanche vide sur le téléphone ; un test de logique le vérifie).

Dans une rangée placée dans une autre rangée, un bouton ne s'étire pas (`flexGrow`, `flex`) si la rangée intérieure n'a pas de largeur fixée : Android lui donne toute la ligne, la version web ne le montre pas (vu au lot 65b4 : « Modifier » d'une séance faite, étiré sur toute la largeur ; un test de logique le vérifie pour ce bouton).

Le contrôle visuel n'appuie sur Entrée qu'une fois le champ vraiment choisi (`document.activeElement`) quand un panneau vient de se fermer : la version web rend le focus au panneau jusqu'à la fin de sa fermeture, et la touche part dedans (vu au lot 58a : la cause réécrite après « Réglée » n'était pas notée sur GitHub ; ce piège n'existe pas sur Android).

Avant `check` sur un panneau ou une feuille qui vient de s'ouvrir, le contrôle visuel attend le rôle « dialog » (`page.getByRole('dialog').filter({ has: … })`), pas seulement son bouton : la version web pose d'abord la fenêtre transparente, et tout son texte sort à 1,00 de contraste (vu au lot 62d2, menu de « Changer l'heure » ; ce piège n'existe pas sur Android).

Une nouvelle partie du contrôle visuel a son fichier dans `tests/e2e/parties/` (lot 64c) et s'ajoute à deux endroits, au même rang : `PARTS` (`tests/e2e/parties.mjs`) et `RUN` (`tests/e2e/visual.mjs`). Un outil utilisé par plusieurs parties va dans `tests/e2e/outils.mjs`, un détecteur dans `tests/e2e/detecteurs.mjs` ; une partie n'importe jamais une autre partie ; le contrôle refuse de démarrer si les deux listes diffèrent. Dans une partie, plusieurs écrans vérifiés en même temps s'attendent avec `together` (`tests/e2e/lanceur.mjs`), jamais avec `Promise.all`, qui abandonne les autres à la première panne. Une partie de plus de 2 min se découpe (par taille d'écran, par exemple) : c'est la plus longue qui fixe la durée du contrôle (lot 66b1). Une nouvelle partie reçoit sa durée dans `tests/e2e/durees.json`. Dans `PARTS` et `RUN`, une partie tient sur une ligne : ajoutée ainsi, elle ne demande pas un contrôle complet. Quel contrôle avant de publier : voir « Contrôle complet ou partiel » ci-dessus.

Un nouveau test du contrôle visuel est joué plusieurs fois avec une base ralentie et un affichage ralenti (`BASE_LENTE=20 PROCESSEUR_LENT=6 ONLY=…`) avant d'être livré. Après un toucher qui change d'écran, attendre d'abord un élément propre au nouvel écran, surtout avant de vérifier qu'un élément est absent ou de compter : l'écran reste vide jusqu'à 0,3 s, et lu trop tôt, il donne une fausse alerte ou une vérification qui ne vérifie rien (vu au lot 64b : « 0 bouton jaune »). Pas de pause fixe pour attendre un enregistrement avant de recharger ou de changer d'adresse : `tests/e2e/base.mjs` attend déjà que la base ait fini (règle ajoutée au lot 64b).
