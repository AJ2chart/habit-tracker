# Mesures de fluidité (chantier « fluidité »)

Données : `?seed=annees`, 3 ans d'utilisation ordinaire (environ 930 entrées de journal, 880 check-ins du matin,
990 nuits, 4 000 mesures, 370 séances, des notes, habitudes et revues). Version web, processeur ralenti ×6
(comme les interactions minutées du Contrôle béton), téléphone 393 × 851. Médiane de 3 passages, en millisecondes.

- **Affiché en** : du toucher jusqu'au repère de l'écran (un texte qui n'existe qu'une fois les données là).
- **Écran bloqué** : temps total où le navigateur ne répond plus (tâches de plus de 50 ms), jusqu'au calme.
- **Chargements complets** : nombre de relectures des 19 tables (`loadData`) déclenchées par l'action.

Relancer : `npx expo export -p web`, `node tests/e2e/serve.mjs dist`, puis `node tests/e2e/mesure.mjs`
(et `npx tsx tests/mesure-rappels.ts` pour les rappels).

## Avant (8 déc. 2026, lot 1)

| Action | Affiché en | Écran bloqué | Chargements complets | Durée d’un loadData |
|---|---:|---:|---:|---:|
| Démarrage (Aujourd’hui) | 2736 | 1627 | 1 | 423 |
| Semaine · 1re ouverture | 1161 | 372 | 1 | 146 |
| Analyse · 1re ouverture | 1211 | 483 | 1 | 131 |
| Journal · 1re ouverture | 1215 | 700 | 1 | 99 |
| Semaine · retour | 315 | 215 | 1 | 229 |
| Analyse · retour | 367 | 227 | 1 | 236 |
| Journal · retour | 434 | 545 | 1 | 346 |
| Aujourd’hui · retour | 466 | 364 | 1 | 385 |
| Journal · recherche « parc » | 744 | 619 | 0 | — |

Rappels (téléphone seulement, compté sous Node, non ralenti) : à **chaque** rechargement, donc à chaque
changement d'onglet, 49 rappels annulés puis reprogrammés, soit 100 appels au système Android ; `loadData` 38 ms.

Ce qu'on retient : chaque retour sur un onglet relit tout (100 à 400 ms ralenti) et refait les 100 appels de
rappels ; le Journal est l'écran le plus lourd (700 ms bloqué à l'ouverture, 545 ms au retour).

## Après

(à remplir au lot 4)
