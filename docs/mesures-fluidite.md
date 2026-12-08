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

## Bilan avant/après (8 déc. 2026, lot F4)

Les deux versions mesurées tour à tour dans la même session (avant, après, avant, après), même machine, même
script : **avant** = appli d'origine (lot F1, seulement les repères de mesure ajoutés), **après** = fin du lot F4.
Moyenne des deux tours (chacun : médiane de 3 passages), en millisecondes, processeur ralenti ×6.

| Action | Affiché en (avant → après) | Écran bloqué (avant → après) | Relectures de la base (avant → après) |
|---|---:|---:|---|
| Démarrage (Aujourd’hui) | 2592 → 2841 | 1218 → 1576 | 1 complète → 1 complète |
| Semaine · 1re ouverture | 1097 → 629 | 268 → 161 | 1 complète → aucune |
| Analyse · 1re ouverture | 1114 → 660 | 474 → 144 | 1 complète → aucune |
| Journal · 1re ouverture | 1176 → 1109 | 619 → 375 | 1 complète → aucune |
| Semaine · retour | 328 → 245 | 240 → 27 | 1 complète → aucune |
| Analyse · retour | 245 → 297 | 117 → 55 | 1 complète → aucune |
| Journal · retour | 265 → 329 | 252 → 105 | 1 complète → aucune |
| Aujourd’hui · retour | 325 → 381 | 190 → 189 | 1 complète → aucune |
| Journal · recherche « parc » | 703 → 697 | 590 → 744 | aucune → aucune |
| Aujourd’hui · cocher une habitude | 186 → 194 | 176 → 150 | 1 complète (105 ms) → 1 partielle (28 ms) |

Rappels sur le téléphone : avant, environ 100 appels à Android à chaque changement d'onglet et à chaque écriture ;
après, aucun au changement d'onglet, et seulement après une écriture qui les concerne.

Lecture :
- Gagné : plus aucune relecture de la base en changeant d'onglet ; ouverture de la Semaine et de l'Analyse
  environ 40 % plus rapide ; écran bloqué divisé par 2 à 9 au retour sur un onglet ; une écriture ne relit plus
  que sa table.
- Pas gagné : le démarrage (lot F3b mis de côté), plutôt un peu plus lent, mais l'écart reste dans la variation de
  la machine (avant : 927 à 1509 ms d'écran bloqué selon le tour). La recherche bloque l'écran un peu plus longtemps
  (environ +150 ms ralenti, soit +25 ms à vitesse normale) : la liste dessine ses cartes par paquets. Pistes si ça
  gêne : recherche lancée après une courte pause de frappe, ou index de recherche.
- « Affiché en » bouge peu au retour sur un onglet : l'écran s'affichait déjà vite, la relecture venait après
  (c'est elle qui bloquait l'écran).

## Étapes intermédiaires
Les tableaux « après F2 » et « après F3a » ci-dessus ont été mesurés à des moments différents : à comparer avec
prudence (voir l'avertissement après F2).
