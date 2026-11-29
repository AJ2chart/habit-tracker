# Carnet d'aube — consignes pour Claude

Appli mobile Android (Expo SDK 58, React Native, TypeScript) : journal, habitudes, emploi du temps, objectifs. Données locales dans une base SQLite chiffrée. Détails techniques et commandes : @AGENTS.md (à suivre) et @README.md.

## Façon de travailler (demandée par l'utilisateur)
- Répondre en français, simplement : l'utilisateur n'est pas développeur.
- Expliquer en mots simples toute commande avant de la lancer (ce qu'elle fait, si elle modifie quelque chose).
- **Ne jamais pousser sur `main` sans accord explicite** : chaque push sur `main` envoie une mise à jour à distance sur le téléphone (`mise-a-jour.yml`). Travailler sur une branche.
- Lire seulement les fichiers utiles à la tâche (chercher avec grep d'abord) plutôt que tout le projet.

## Où est quoi
- `src/app/` : un fichier = un écran (`index` Aujourd'hui, `journal`, `objectifs`, `semaine`, `reglages`).
- `src/components/` : morceaux d'écran, rangés par écran (`today/`, `goals/`, `week/`, `settings/`, `journal/`) ; `ui.tsx` : `Screen`, `Sheet` et éléments communs.
- `src/logic/` : calculs purs (testés dans `tests/logic.test.ts`).
- `src/db/` : schéma et migrations (`schema.ts`, ne jamais modifier une migration publiée), actions, chiffrement, sauvegarde.
- `src/notifications/` : rappels (versions `.web.ts` sans notifications).

## Avant de dire « c'est fini »
`npx expo lint`, `npx tsc --noEmit`, puis les tests concernés (`npx tsx tests/logic.test.ts`, `tests/db.test.ts`, `tests/backup.test.ts`).
