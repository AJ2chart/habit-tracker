# Cadrage — widgets de la version Android 1.8.1

Fiche préparée le 16 déc. 2026 par Claude Code pour le Claude du chat, qui cadre les lots avec l'utilisateur. Objectif : décider ce qui part dans la **1.8.1**, une seule version Android pour tous les changements de widgets, avec un seul Contrôle béton.

## Pourquoi regrouper
- Un widget est du code natif Android (Kotlin) : il n'arrive **jamais** par la mise à jour à distance, il faut une nouvelle version Android (APK) à installer.
- Règle du projet : Contrôle béton avant chaque version Android (30 à 60 min sur GitHub), puis fabrication chez Expo (souvent 1 h de file d'attente), puis installation sur le téléphone.
- Décision du 16 déc. : les changements de widgets se regroupent en une seule version quand c'est possible.

## Où on en est
| Widget | Taille | État |
|---|---|---|
| Aube · Journée | 4×2, ou étroit 2×3 et plus haut | Inchangé depuis la 1.7.1 (8 déc.). **À cadrer** (voir plus bas). |
| Aube · Semaine | 4×3 (jamais moins de 4 de large) | Inchangé. |
| Aube · + Note | 1×1 | Inchangé, reste tel quel (demande du lot 19). |
| Aube · Ajout rapide | 2×1 | **Lot 19c fait, pas encore publié** : carte gris foncé, deux moitiés « Note » et « Tâche » (icône jaune au trait + un mot), piste B choisie par l'utilisateur sur maquette. Attend la 1.8.1. |

Version 1.8.0 installée le 16 déc. : widget « Ajout rapide » en 3×1 jugé raté (boutons en gros ovales), d'où le lot 19c.

## Ce que fait le widget Journée aujourd'hui
- **4×2** : titre « Aujourd'hui · <jour> », mini Volt (batterie + %), bouton « + Note » ; puis les blocs **restants** du jour (heure, titre, trait de couleur de la catégorie), ligne « maintenant », le reste en « +N autres ».
- **Étroit (2 ou 3 de large, 3 de haut et plus)** : date seule, Volt sans %, « + » ; heure au-dessus du titre.
- Toucher le titre : ouvre Aujourd'hui. Toucher un bloc : ouvre ce bloc. Pas de « Fait » depuis le widget (décision du 8 déc. : il sert à lire).
- Rafraîchi à chaque changement du planning ou des habitudes, à minuit, à la fin ou au début d'un bloc.

**Décalage avec l'appli** : depuis le lot 16 (15 déc.), l'écran Aujourd'hui est en trois temps (Matin, Journée, Soir), l'activité en cours est allumée en jaune, icônes au trait, Volt retiré de l'écran (« Volt reste dans le widget »). Le widget a gardé l'ancien style (liste de blocs + Volt).

**Aperçu dans la liste des widgets d'Android** (vu par l'utilisateur le 16 déc.) : Journée et Semaine y sont presque vides (titre et « 0 % » seulement), parce que l'aperçu est le gabarit vide. Noté en « Plus tard » dans le plan.

## Contraintes techniques (à connaître pour cadrer)
- **Confidentialité** : le widget ne lit jamais la base chiffrée. L'appli lui dépose une copie limitée : blocs des 7 prochains jours (heure, titre, catégorie, fait ou non) et charge de Volt de chaque jour. **Jamais** journal, humeur, sommeil, ni notes. Ajouter une donnée (habitudes, check-in…) est possible mais doit être décidé explicitement.
- **Ce qu'un widget Android sait afficher** : textes, images, icônes, listes simples, barres de progression. Pas d'animation, pas de glisser, pas de champ de saisie, pas de dessin libre (pas d'arc). Un toucher ne peut qu'ouvrir l'appli à un endroit précis, ou déclencher une action simple.
- **Tailles** : Android propose les tailles que le widget déclare ; un même widget peut s'adapter à sa largeur (c'est déjà le cas de Journée).
- Ce qu'on ne peut pas vérifier hors du téléphone : le rendu réel du widget. Seuls les calculs (test Kotlin) et les liens ouverts dans l'appli (contrôle visuel) sont testés automatiquement. Des maquettes peuvent être faites avant de coder (comme pour l'ajout rapide).

## Questions à trancher avec l'utilisateur
1. **Widget Journée** : l'utilisateur dit en avoir déjà parlé, mais rien n'est noté dans le dépôt. Qu'attend-il ?
   - le refaire au style du nouvel Aujourd'hui (trois temps, activité en cours en jaune, icônes au trait) ?
   - garder Volt dedans, ou pas ?
   - quelles tailles (4×2, étroit, autre) ?
   - montrer aussi les tâches sans heure ? les habitudes ?
   - un « Fait » depuis le widget (revient sur la décision du 8 déc.) ?
2. **Aperçus dans la liste des widgets** : les faire dans la 1.8.1 (image d'exemple pour Journée et Semaine), ou plus tard ?
3. **Semaine** : quelque chose à changer pendant qu'on y est ?
4. **Découpage** : un lot par widget (une heure au plus chacun), tous dans la 1.8.1, puis un seul Contrôle béton et la version.

## Ce que Claude Code attend en retour
Pour chaque lot retenu : l'objectif, ce qui est montré à chaque taille, ce que fait chaque toucher, et le critère de fin. Si possible, une validation sur maquette avant de coder (Claude Code peut fabriquer les maquettes).
