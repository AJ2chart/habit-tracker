# Carnet d'aube — consignes pour Claude

Carnet d'aube (« Aube ») : appli Android de journal, de suivi d'habitudes et d'emploi du temps, avec objectifs hebdomadaires, mensuels et annuels. Stack, structure et tests : `README.md`. Décisions : `docs/decisions.md` (à lire avant un chantier).

<!-- DÉBUT bloc commun « Façon de travailler » — identique dans Gleamvault, Carnet d'aube et Trad Journal : le modifier partout à la fois -->
## Façon de travailler (demandée par l'utilisateur, valable sur tous ses projets)
- Répondre en français, simplement : l'utilisateur n'est pas développeur. Interface, commentaires et messages de commit en français.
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
- **Un push sur `main` publie** : il déclenche une mise à jour à distance sur le téléphone de l'utilisateur (`mise-a-jour.yml`). Il faut donc son accord avant chaque push sur `main`.
- **Contrôle béton obligatoire avant chaque nouvelle version Android** (`version-android.yml`).
- **Données très sensibles** (journal intime, humeur, sommeil) : elles restent chiffrées sur le téléphone. Ne jamais les envoyer vers un service extérieur, les écrire en clair (journaux, fichiers de debug) ni affaiblir le chiffrement sans en parler d'abord à l'utilisateur.
- Base : ne jamais modifier un bloc de migration déjà publié (`src/db/schema.ts`) ; ajouter une nouvelle version.
- Les données de test (`?seed=extreme`, `?seed=empty`) ne servent que sur la version web, jamais sur le téléphone.
- Plan de dev : docs/plan.md, à cocher à la fin de chaque phase.

## Règles Expo, clavier et Contrôle béton détaillées
@AGENTS.md
