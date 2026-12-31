# Carnet d'aube — consignes pour Claude

Carnet d'aube (« Aube ») : appli Android de journal, de suivi d'habitudes et d'emploi du temps, avec des objectifs à atteindre (« 50 kg aux dips », un diplôme). Stack, structure et tests : `README.md`. Décisions : `docs/decisions.md` (à lire avant un chantier).

**But :** progresser au quotidien et sur la durée. Aube montre ce qui a été fait, ce qui a raté et pourquoi, pour que l'utilisateur prenne ses responsabilités et corrige. La saisie reste rapide. Tout ajout doit servir une mesure de l'Analyse ou une action du jour ; sinon, on ne le fait pas.

<!-- DÉBUT bloc commun « Façon de travailler » — identique dans Gleamvault, Carnet d'aube et Trad Journal : le modifier partout à la fois -->
## Façon de travailler (demandée par l'utilisateur, valable sur tous ses projets)
- Répondre en français, simplement : l'utilisateur n'est pas développeur. Interface, commentaires et messages de commit en français.
- **Être cash tout le temps**, sans qu'il ait à le demander (27 déc. 2026) : dire franchement ce qui ne va pas et ce qu'on ferait à la place, y compris sur son propre travail.
- **Au début d'un chantier : temps estimé et liste des commandes prévues expliquées en mots simples, en une fois.** Ensuite, n'expliquer que les commandes imprévues ou qui modifient/publient quelque chose.
- **Un chantier = un objectif, une session d'une heure au plus** ; proposer de couper en lots si c'est plus long.
- **Ne jamais publier sans l'accord explicite de l'utilisateur** : pas de `git push` sur la branche principale, de PR fusionnée ni de nouvelle version sans son « oui ».
- D'autres sessions Claude modifient aussi le dépôt : toujours `git pull` avant de travailler.
- Les tests vont dans le dépôt (dossier `tests/`), jamais seulement dans un dossier temporaire.
- **Décisions** : lire `docs/decisions.md` avant un chantier ; y ajouter une ligne datée pour chaque choix tranché par l'utilisateur (le quoi et le pourquoi, en une phrase).
- **Contrôle béton** (skill `controle-beton` du compte) après une grosse évolution : zéro alerte tolérée, tout bug laisse un test permanent, rapport jamais tronqué. Relever spontanément toute nouvelle règle utile au Contrôle béton.
- Mobile : un champ de saisie ne doit jamais être recouvert par le clavier ; l'anticiper dès la conception et le vérifier avant de livrer.
- Vérifier et optimiser le code de temps en temps si sa taille ou sa complexité ralentit le travail.
<!-- FIN bloc commun -->

## Propre à Carnet d'aube
- **Un push sur `main` publie** : il déclenche une mise à jour à distance sur le téléphone de l'utilisateur (`mise-a-jour.yml`), refusée si ce contenu n'a pas réussi son Contrôle béton (AGENTS.md, « Contrôle complet ou partiel »). Il faut son accord avant chaque push sur `main`, documents compris.
- **Contrôle béton complet obligatoire avant chaque nouvelle version Android** (`version-android.yml`).
- **Données très sensibles** (journal intime, humeur, sommeil) : elles restent chiffrées sur le téléphone. Ne jamais les envoyer vers un service extérieur, les écrire en clair (journaux, fichiers de debug) ni affaiblir le chiffrement sans en parler d'abord à l'utilisateur.
- **Textes de l'appli : directs** (31 déc. 2026). Dire ce qu'il faut faire et ce qui a raté, avec le chiffre. Jamais d'excuse, de permission de rater ni de consolation.
- Base : ne jamais modifier un bloc de migration déjà publié (`src/db/schema.ts`) ; ajouter une nouvelle version.
- Les données de test (`?seed=extreme`, `?seed=empty`) ne servent que sur la version web, jamais sur le téléphone.
- Plan de dev : docs/plan.md, à cocher à la fin de chaque lot (case cochée + date). Lots terminés et décisions dépassées : `docs/archives/`, à n'ouvrir que si un lot à faire y renvoie ou pour l'histoire d'un choix.

## Processus de travail (validé par l'utilisateur le 11 déc. 2026)
- **Rôles** : le Claude du chat cadre les lots avec l'utilisateur (objectif, critère de fin), sans écrire de code. Toi, Claude Code, tu développes un lot à la fois, une fois le lot validé.
- **Plan** : une fois un lot décidé, le Claude du chat l'écrit lui-même dans `docs/plan.md` (et la ligne de `docs/decisions.md`), prêt à être lancé : « Lot N de docs/plan.md » suffit à Claude Code pour le développer (précisé par l'utilisateur le 20 déc. 2026).
- **Une branche par lot**, supprimée après fusion. Pas de branche de sauvegarde, ni de branche créée à partir d'une autre branche.
- **Rien sur `main` sans le « oui » de l'utilisateur.** Une fusion vaut validation.
- **À la fin d'un lot** : cocher le lot dans `docs/plan.md` avec sa date, et ajouter une ligne dans `docs/decisions.md` pour chaque choix tranché par l'utilisateur.
- **Avant de coder** : lire CLAUDE.md, `docs/decisions.md`, `docs/plan.md` et le rapport du contrôle de nuit (AGENTS.md, « Contrôle complet ou partiel »), puis annoncer le temps estimé et les commandes prévues, en une fois.
- **Un point flou** : poser la question avant de coder, au lieu de supposer.
- **Relire à charge avant CHAQUE envoi, sans qu'il le demande** (29 déc. 2026), pour un plan, un process ou un compte rendu comme pour un écran : qu'est-ce qui manque, qu'est-ce qui peut casser, qu'est-ce qui est supposé et pas vérifié ? Corriger d'abord, puis envoyer en disant ce qui reste à prouver.

## Design : la version aboutie du premier coup (demandé par l'utilisateur le 27 déc. 2026)
- **Avis cash, d'emblée** : si le plan ou la maquette demande quelque chose que tu ne ferais pas, le dire avant de coder, avec ta proposition. Ne pas attendre que l'utilisateur pose la question.
- **Direction artistique d'Aube en tête** : le modèle est l'écran Aujourd'hui (noir, lignes sans boîtes, un seul jaune, gris = vide, icônes au trait). Relire chaque écran face à lui avant de l'envoyer.
- **Le fonctionnement compte autant que le style** : nombre de touchers, bouton retour, clavier, bouton qui valide toujours visible.
- **Check cash DA avant CHAQUE envoi, sans qu'il le demande** (29 déc. 2026 ; il a dû le répéter à chaque chat et à chaque session). Vaut pour le chat comme pour Claude Code, pour une maquette comme pour une capture, et de nouveau après chaque ajout, même petit. Regarder les captures de tous les écrans touchés, avec la vraie police, à la taille de son téléphone, et répondre à chaque point :
  1. Trop chargé ? Une information dite deux fois, deux tableaux de suite, une ligne qu'on peut retirer : la retirer.
  2. Un seul jaune, du rouge seulement sur ce qui coince, pas de boîtes, gris = vide ?
  3. L'image et l'esprit d'Aube y sont, ou est-ce un formulaire ?
  4. Même place et même style d'un écran à l'autre (bouton en bas, question en gras, constat en gris) ?
  5. Rien de collé, de coupé ou qui défile ? Le clavier ouvert ne cache rien ?
  Corriger d'abord, puis envoyer avec le verdict en une ligne : ce qui a été corrigé, ce qui n'a pas pu être vérifié.
  **Planche obligatoire** (lot 65b2, le check avait été annoncé sans être fini) : `node scripts/planche.mjs e2e-out planche [filtre]` rassemble les captures des parties touchées ; ouvrir **chaque** page, en 360 et 393 px, avant de dire que la DA est bonne ou de demander à publier. Un écran touché sans capture en reçoit une dans le contrôle visuel ; un écran pas regardé est annoncé « pas vu ». « 0 alerte » ne vaut pas check DA.
- **Un défaut vu se corrige avant l'envoi** ; il ne se présente pas comme « acceptable » et ne fait pas l'objet d'un aller-retour de plus.
- **Ordre** : captures de la vraie appli, validation de l'utilisateur, puis publication si les contrôles sont sans alerte.

## Règles Expo, clavier et Contrôle béton détaillées
@AGENTS.md
