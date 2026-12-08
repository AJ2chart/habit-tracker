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

## Étape : après le lot F2 (données partagées)

| Action | Affiché en | Écran bloqué | Chargements complets |
|---|---:|---:|---:|
| Démarrage (Aujourd’hui) | 3485 | 2313 | 1 |
| Semaine · 1re ouverture | 694 | 283 | 0 |
| Analyse · 1re ouverture | 744 | 259 | 0 |
| Journal · 1re ouverture | 1280 | 506 | 0 |
| Semaine · retour | 274 | 52 | 0 |
| Analyse · retour | 348 | 119 | 0 |
| Journal · retour | 314 | 131 | 0 |
| Aujourd’hui · retour | 493 | 215 | 0 |
| Journal · recherche « parc » | 906 | 759 | 0 |

Plus aucune relecture de la base en changeant d'onglet (avant : une à chaque fois), et donc plus de rappels
reprogrammés à chaque changement d'onglet sur le téléphone.

**Attention aux comparaisons** : la machine de mesure varie d'un moment à l'autre. Le démarrage semblait plus lent
(3,5 s contre 2,7 s), mais la version d'avant, remesurée au même moment, donnait aussi 3,4 s (et 0,9 s pour la
recherche). Pour le bilan final, mesurer l'ancienne et la nouvelle version tour à tour, dans la même session.

## Étape : après le lot F3a (relecture partielle, rappels seulement si besoin)

La mesure compte maintenant aussi une écriture ordinaire (cocher une habitude) et distingue relectures complètes
et partielles (seulement les tables changées).

| Action | Affiché en | Écran bloqué | Relectures complètes | Relectures partielles | Durée d’une relecture |
|---|---:|---:|---:|---:|---:|
| Démarrage (Aujourd’hui) | 2787 | 1635 | 1 | 0 | 439 |
| Semaine · 1re ouverture | 609 | 195 | 0 | 0 | — |
| Analyse · 1re ouverture | 709 | 128 | 0 | 0 | — |
| Journal · 1re ouverture | 730 | 358 | 0 | 0 | — |
| Semaine · retour | 210 | 0 | 0 | 0 | — |
| Analyse · retour | 368 | 113 | 0 | 0 | — |
| Journal · retour | 289 | 147 | 0 | 0 | — |
| Aujourd’hui · retour | 505 | 231 | 0 | 0 | — |
| Journal · recherche « parc » | 789 | 571 | 0 | 0 | — |
| Aujourd’hui · cocher une habitude | 213 | 594 | 0 | 1 | 27 |

Cocher une habitude ne relit plus que sa table (27 ms au lieu d'environ 400 ms pour tout relire). Il reste
environ 0,6 s d'écran bloqué : après une écriture, les quatre onglets ouverts se redessinent, même cachés (piste pour F4).

## Après

(à remplir au lot 4)
