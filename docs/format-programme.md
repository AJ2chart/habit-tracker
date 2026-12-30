# Format d'un programme à importer (Carnet d'aube, version 1)

Ce document décrit le texte JSON que l'appli Aube (Carnet d'aube) sait lire : Nouveau programme › « Importer un programme » › « Un texte de Claude », puis coller.

## Ce que fait l'import

- Il pose chaque séance dans le planning, à la bonne date, avec ses exercices.
- L'heure est facultative : l'appli propose l'heure habituelle de l'utilisateur, qu'il règle jour par jour avant d'importer, pour toutes les semaines. Ne mets une heure que s'il l'a donnée.
- L'utilisateur choisit le lundi de la semaine 1 dans l'appli : n'écris aucune date.
- Le texte autour du programme est ignoré, mais le programme doit être complet, de la première à la dernière accolade.

## Règles générales

- Le texte est du JSON strict : guillemets droits `"`, pas de virgule après le dernier élément d'une liste, pas de commentaire.
- Les noms de champs sont en français, **sans accent**, et en minuscules. Un champ inconnu est refusé (pour repérer les fautes de frappe).
- Les durées s'écrivent en secondes (`90`) ou en texte (`"1:30"`, `"45 s"`, `"2 min"`).
- Les distances sont en kilomètres, avec un point décimal (`5`, `0.4`).
- Les charges sont en kilos (`22.5`).
- En cas d'erreur, l'appli affiche jusqu'à 8 messages en français, avec le numéro de ligne et le champ concerné, par exemple : `Ligne 14 : séance « Force A », exercice 2 : « reps » (répétitions par série) doit être un nombre entier positif.`

## Le programme

| Champ | Obligatoire | Valeur |
|---|---|---|
| `version` | oui | toujours `1` |
| `nom` | oui | nom du programme (ex. `"Prépa 10 km"`) |
| `semaines` | oui | durée en semaines, nombre entier de 1 à 52 |
| `modeles` | oui | liste des séances types (au moins une) |
| `seances` | oui | liste des séances datées (au moins une, 400 au plus) |

## Une séance type (`modeles`)

| Champ | Obligatoire | Valeur |
|---|---|---|
| `id` | oui | mot court et unique, repris par les séances (ex. `"force-a"`) |
| `nom` | oui | nom affiché (ex. `"Force A"`). Deux séances différentes ont deux noms différents (`"Pull A"`, `"Pull B"`). |
| `exercices` | oui | liste des exercices, dans l'ordre (au moins un) |

## Un exercice (`exercices`)

| Champ | Obligatoire | Valeur |
|---|---|---|
| `nom` | oui | nom de l'exercice (ex. `"Squat"`). Un exercice déjà connu est repris, même écrit autrement (majuscules, accents, espaces, tirets : `"Pull-ups"` = `"pull ups"`), ou sous un nom réuni avec un autre dans l'appli : son historique continue. |
| `mode` | oui | `"reps"` (répétitions, avec charge facultative), `"duree"` (temps par série), `"distance"` (km) ou `"intervalles"` |
| `series` | non | nombre de séries, de 1 à 20 (1 par défaut) ; ignoré en mode `"intervalles"` |
| `reps` | en mode `"reps"` | répétitions par série |
| `charge` | non | kg par répétition, seulement en mode `"reps"` (0 ou absent = sans charge) |
| `duree` | en mode `"duree"` | durée d'une série (ex. `45` ou `"0:45"`) |
| `distance` | en mode `"distance"` | km par série (ex. `5` ou `0.4`) |
| `repos` | non | repos entre les séries (0 par défaut) |
| `note` | non | consigne courte, 300 caractères au plus (ex. `"Dos droit"`) |
| `intervalles` | en mode `"intervalles"` | la séquence minutée, voir ci-dessous |

### La séquence d'intervalles (`intervalles`)

| Champ | Obligatoire | Valeur |
|---|---|---|
| `echauffement` | non | durée d'échauffement (0 ou absent = aucun) |
| `groupes` | oui | liste de groupes répétés (au moins un) |
| `retour_au_calme` | non | durée du retour au calme (0 ou absent = aucun) |
| `son` | non | `"bip"` (par défaut) ou `"gong"` (méditation, plus doux) |

Un groupe : `repetitions` (1 à 99, 1 par défaut) et `etapes`, une liste d'étapes `{ "nom": "Effort", "duree": 30 }` (30 étapes au plus par groupe). La séquence complète compte 200 intervalles au plus. Exemple : 10 × (30 s d'effort, 30 s de récupération) s'écrit `{ "repetitions": 10, "etapes": [{ "nom": "Effort", "duree": 30 }, { "nom": "Récup", "duree": 30 }] }`.

## Une séance (`seances`)

| Champ | Obligatoire | Valeur |
|---|---|---|
| `semaine` | oui | numéro de la semaine, de 1 à `semaines` |
| `jour` | oui | `"lundi"` … `"dimanche"`, ou un nombre de 1 (lundi) à 7 (dimanche) |
| `modele` | oui | l'`id` d'une séance type de `modeles` |
| `heure` | non | heure de début, `"18:30"` (ou `"18h30"`) ; sans heure, la séance se fait « dans la journée » |
| `duree` | non | durée prévue du bloc en minutes, de 5 à 600 (60 par défaut) ; la séance doit finir avant minuit |

## Faire évoluer une séance d'une semaine à l'autre

Une séance type vaut pour toutes les semaines où elle est placée. Pour monter les charges ou les répétitions en cours de programme, crée une autre séance type avec ` · S` et le numéro de la semaine où elle commence : `"Push A"` pour les semaines 1 et 2, `"Push A · S3"` à partir de la semaine 3. L'appli les reconnaît comme la même séance.

Pour une semaine allégée, crée une séance type du même nom suivi de `deload`, avec les séries normales (`"Push A deload"`, à côté de `"Push A"`), et place-la cette semaine-là : l'appli retire elle-même une série par exercice.

## Exemple complet (2 semaines)

```json
{
  "version": 1,
  "nom": "Remise en forme · 2 semaines",
  "semaines": 2,
  "modeles": [
    {
      "id": "force-a",
      "nom": "Force A",
      "exercices": [
        { "nom": "Squat", "mode": "reps", "series": 4, "reps": 8, "charge": 40, "repos": "1:30", "note": "Dos droit, talons au sol" },
        { "nom": "Pompes", "mode": "reps", "series": 3, "reps": 12, "repos": 60 },
        { "nom": "Gainage", "mode": "duree", "series": 3, "duree": "0:45", "repos": 30 }
      ]
    },
    {
      "id": "cardio",
      "nom": "Fractionné",
      "exercices": [
        {
          "nom": "Fractionné 30/30",
          "mode": "intervalles",
          "intervalles": {
            "echauffement": "5:00",
            "groupes": [
              { "repetitions": 10, "etapes": [{ "nom": "Effort", "duree": 30 }, { "nom": "Récup", "duree": 30 }] }
            ],
            "retour_au_calme": "5:00",
            "son": "bip"
          }
        }
      ]
    },
    {
      "id": "footing",
      "nom": "Footing",
      "exercices": [
        { "nom": "Footing facile", "mode": "distance", "distance": 5, "note": "Allure conversation" }
      ]
    },
    {
      "id": "souplesse",
      "nom": "Souplesse",
      "exercices": [
        {
          "nom": "Stretching",
          "mode": "intervalles",
          "intervalles": {
            "groupes": [
              {
                "repetitions": 1,
                "etapes": [
                  { "nom": "Ischios", "duree": 45 },
                  { "nom": "Quadriceps", "duree": 45 },
                  { "nom": "Mollets", "duree": 45 },
                  { "nom": "Dos", "duree": 45 }
                ]
              }
            ],
            "son": "gong"
          }
        }
      ]
    }
  ],
  "seances": [
    { "semaine": 1, "jour": "lundi", "modele": "force-a", "heure": "18:30", "duree": 60 },
    { "semaine": 1, "jour": "mercredi", "modele": "cardio", "heure": "07:00", "duree": 30 },
    { "semaine": 1, "jour": "samedi", "modele": "footing" },
    { "semaine": 1, "jour": "dimanche", "modele": "souplesse" },
    { "semaine": 2, "jour": "lundi", "modele": "force-a", "heure": "18:30", "duree": 60 },
    { "semaine": 2, "jour": "mercredi", "modele": "cardio", "heure": "07:00", "duree": 30 },
    { "semaine": 2, "jour": "vendredi", "modele": "force-a", "heure": "18:30", "duree": 60 },
    { "semaine": 2, "jour": "samedi", "modele": "footing" }
  ]
}
```

Résultat dans l'appli : 8 séances sur deux semaines, à partir du lundi choisi.
