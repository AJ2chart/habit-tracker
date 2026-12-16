# Cadrage — widgets de la version Android 1.8.1

Fiche préparée le 16 déc. 2026 par Claude Code pour le Claude du chat, qui cadre les lots avec l'utilisateur. Objectif : cadrer le **widget Journée en 2×3**, seul nouveau changement de la **1.8.1** avec l'ajout rapide déjà fait (une seule version Android, un seul Contrôle béton).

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

## Périmètre (décidé par l'utilisateur le 16 déc.)
**Seul le widget Journée en format 2×3 est à cadrer.** Le format large 4×2, le widget Semaine, le « + Note » 1×1 et les aperçus de la liste des widgets ne changent pas dans la 1.8.1.

Format 2×3 actuel (version 1.7.1) : en-tête avec la date seule, la batterie de Volt sans % et un « + » pour la note ; puis les blocs restants du jour, heure au-dessus du titre (bloc en cours avec son heure de fin), autant que la hauteur permet, le reste en « +N autres ».

## Questions à trancher avec l'utilisateur
1. Qu'est-ce qui ne va pas dans le 2×3 actuel, et qu'attend-il (l'utilisateur dit en avoir déjà parlé, mais rien n'est noté dans le dépôt) ?
2. Style : au style du nouvel Aujourd'hui (activité en cours allumée en jaune, icônes au trait, trois temps Matin / Journée / Soir) ?
3. Contenu : garder Volt ? montrer les tâches sans heure, les habitudes ? que faire quand tout ne tient pas ?
4. Touchers : que fait chaque zone (bloc, en-tête, « + ») ? un « Fait » depuis le widget (revient sur la décision du 8 déc.) ?
5. Le 2×3 seul, ou aussi les formats étroits plus hauts (2×4…) qui partagent la même mise en page ?

## Ce que Claude Code attend en retour
Pour chaque lot retenu : l'objectif, ce qui est montré à chaque taille, ce que fait chaque toucher, et le critère de fin. Si possible, une validation sur maquette avant de coder (Claude Code peut fabriquer les maquettes).
