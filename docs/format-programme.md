# Format d'un programme à importer (Carnet d'aube, version 1)

Ce document décrit le texte JSON que l'appli Carnet d'aube sait importer (Réglages → Sport → « Importer un programme », puis coller le texte). Il sert à demander un programme à Claude : transmets-lui ce document, puis décris ce que tu veux (objectif, niveau, nombre de semaines, jours disponibles).

## Retravailler un programme dans un tableur

Un programme déjà importé peut aussi s'ajuster dans Excel : Séances › Programmes › « Exporter en tableau » donne un fichier .xlsx (une ligne par exercice, feuille « Aide » pour les colonnes), et « Importer un tableau » le relit pour remplacer les séances à venir pas encore commencées. Ce document-ci (JSON) reste le moyen de créer un nouveau programme.

## Ce que fait l'import

- Il crée les **modèles de séance** du programme (visibles dans Réglages → Sport).
- Il ajoute un **bloc Séance** (catégorie Sport) dans le planning pour chaque séance, à la bonne date. Une séance avec une heure a un rappel 15 min avant ; une séance sans heure se range dans « dans la journée ». À l'import, une heure par jour de la semaine peut être choisie (celle du fichier est proposée) : elle s'applique à toutes les séances de ce jour ; un jour à plusieurs séances garde les heures du fichier.
- Avant d'importer, l'appli montre un aperçu : nombre de séances, période, et le **lundi de la semaine 1** (ajustable, jamais avant la semaine en cours).
- « Retirer ce programme » enlève ses séances à venir qui ne sont pas commencées. Les séances déjà faites restent dans l'historique.

## Règles générales

- Le texte est du JSON strict : guillemets droits `"`, pas de virgule après le dernier élément d'une liste, pas de commentaire.
- Les noms de champs sont en français, **sans accent**, et en minuscules. Un champ inconnu est refusé (pour repérer les fautes de frappe).
- Les durées s'écrivent en secondes (`90`) ou en texte (`"1:30"`, `"45 s"`, `"2 min"`).
- Les distances sont en kilomètres, avec un point décimal (`5`, `0.4`).
- Les charges sont en kilos (`22.5`).
- En cas d'erreur, l'appli affiche jusqu'à 8 messages en français, avec le numéro de ligne et le champ concerné, par exemple : `Ligne 14 : modèle "force-a", exercice 2 : « reps » (répétitions par série) doit être un nombre entier positif.`

## Le programme

| Champ | Obligatoire | Valeur |
|---|---|---|
| `version` | oui | toujours `1` |
| `nom` | oui | nom du programme (ex. `"Prépa 10 km"`) |
| `semaines` | oui | durée en semaines, nombre entier de 1 à 52 |
| `modeles` | oui | liste des modèles de séance (au moins un) |
| `seances` | oui | liste des séances datées (au moins une, 400 au plus) |

## Un modèle de séance (`modeles`)

| Champ | Obligatoire | Valeur |
|---|---|---|
| `id` | oui | mot court et unique, repris par les séances (ex. `"force-a"`) |
| `nom` | oui | nom affiché (ex. `"Force A"`). Pas besoin de version allégée : une semaine de récupération se règle dans l'appli (Programmes › Semaines › « Semaine deload », une série de moins par exercice). Un modèle dont le nom contient « deload » (ex. `"Force A deload"`) à côté du modèle normal (`"Force A"`) n'est pas gardé en double : ses séances passent sur le modèle normal et leur semaine est mise en deload. |
| `exercices` | oui | liste des exercices, dans l'ordre (au moins un) |

## Un exercice (`exercices`)

| Champ | Obligatoire | Valeur |
|---|---|---|
| `nom` | oui | nom de l'exercice (ex. `"Squat"`). Un exercice déjà connu est repris, même écrit autrement (majuscules, accents, espaces, tirets : `"Pull-ups"` = `"pull ups"`), ou sous un nom fusionné dans Séances › Exercices : son historique continue. |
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
| `modele` | oui | l'`id` d'un modèle de `modeles` |
| `heure` | non | heure de début, `"18:30"` (ou `"18h30"`) ; sans heure, la séance se fait « dans la journée » |
| `duree` | non | durée prévue du bloc en minutes, de 5 à 600 (60 par défaut) ; la séance doit finir avant minuit |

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

Résultat dans l'appli : 4 modèles de séance et 8 blocs Séance sur deux semaines, à partir du lundi choisi dans l'aperçu.
