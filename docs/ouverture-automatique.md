# Ouverture automatique : installation et plan de test

## Installer la version 1.4.0

| Étape | Où | Durée |
|---|---|---|
| 1. Lancer « Contrôle béton » sur la branche `ouverture-auto` (GitHub → Actions → Contrôle béton → Run workflow → choisir la branche) | GitHub | ~15 min d'attente |
| 2. Lancer « Nouvelle version Android » sur la même branche | GitHub | ~15–25 min d'attente |
| 3. Ouvrir le lien de l'APK (fin du build, ou expo.dev → Builds) sur le téléphone, télécharger, installer par-dessus la version actuelle (les données sont gardées) | Téléphone | ~5 min |
| 4. Aube → Réglages → **Ouverture automatique** : « Activée », puis toucher « Autoriser » sur chaque ligne jusqu'à ce que les 4 soient « Accordée » | Téléphone | ~5 min |
| 5. Vérifier que **Rappel du matin** est activé (sinon il n'y a pas de routine du matin à ouvrir) | Téléphone | 1 min |

Sur Xiaomi / Redmi / POCO (MIUI, HyperOS), il faut aussi : Paramètres → Applis → Carnet d'aube → Autres autorisations → **« Afficher des fenêtres pop-up en arrière-plan »**, et **Démarrage automatique** activé.

Pour tester sans attendre 5 h du matin : changer temporairement `AUTO_OPEN_WINDOWS` dans `src/logic/auto-open.ts` (ex. une plage qui commence dans 5 min) puis rouvrir l'appli : les horaires sont renvoyés au téléphone à chaque ouverture (mise à jour à distance suffisante, pas de nouvel APK).

## Plan de test manuel

Pour chaque test : verrouiller l'écran, attendre quelques secondes, déverrouiller. « Ouvre » = Aube passe devant, sur Aujourd'hui, la routine en premier.

| # | Situation | Attendu |
|---|---|---|
| 1 | Hors plage (ex. 12:00) | Rien ne s'ouvre. Aucune notification « en attente ». |
| 2 | Dans la plage du matin, routine pas faite | Notification discrète « Routine du matin en attente » dès le début de la plage ; au déverrouillage, Aube **ouvre** la routine du matin. |
| 3 | Idem, puis finir la routine (toutes les cases) | La notification disparaît ; déverrouiller à nouveau : rien ne s'ouvre. |
| 4 | Décocher une case de la routine faite (toujours dans la plage) | La surveillance reprend : au déverrouillage suivant, Aube ouvre. |
| 5 | Soir 21:00–23:00, entrée du soir vide | Ouvre « Ce soir » en premier. Écrire une humeur ou une note → plus d'ouverture. |
| 6 | « Plus tard (15 min) » | Message « Pas d'ouverture automatique avant HH:MM » ; déverrouiller avant cette heure : rien ; après : Aube ouvre. |
| 7 | « Passer aujourd'hui » | Notification retirée ; plus d'ouverture pour cette routine aujourd'hui. Le lendemain : fonctionne à nouveau. |
| 8 | Pendant un appel (téléphone ou WhatsApp/visio), déverrouiller | Aube ne passe **pas** devant l'appel. |
| 9 | Aube déjà ouverte, verrouiller puis déverrouiller | Pas de second lancement ; l'écran reste celui où tu étais (au pire, il se recale sur la routine). |
| 10 | Redémarrer le téléphone **pendant** une plage, routine pas faite | Après le démarrage et le premier déverrouillage : la notification revient et Aube ouvre (peut demander ~1 min après le démarrage). |
| 11 | Redémarrer **hors** plage | Au début de la plage suivante, la notification apparaît (les alarmes ont été replanifiées). |
| 12 | Retirer « Afficher par-dessus les autres applis » | Aube ne s'ouvre plus, **sans planter** ; Réglages affiche la ligne en orange et le message « Aube n'a pas pu s'ouvrir… ». |
| 13 | Retirer « Alarmes et rappels » | Le début de plage peut glisser de quelques minutes ; tout le reste fonctionne. |
| 14 | Retirer les notifications | La surveillance marche quand même (la notification est juste invisible). |
| 15 | Mode économie de batterie activé, et/ou batterie « optimisée » | Doit continuer à marcher si « Alarmes et rappels » est accordé. Si Réglages affiche « Android a bloqué la surveillance », autoriser la batterie sans restriction. |
| 16 | Désactiver la fonction dans Réglages pendant une plage | Notification retirée ; plus aucune ouverture. |
| 17 | Clavier | Sur Aujourd'hui (routine du soir en tête) : toucher le champ de note : il reste visible au-dessus du clavier ; passer au champ « Notes du jour » clavier ouvert. |

Batterie : en dehors des plages, aucun service ne tourne (vérifiable dans Paramètres → Batterie → Carnet d'aube).
