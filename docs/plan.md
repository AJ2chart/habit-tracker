# Carnet d'aube — plan de dev

Plan partagé entre Claude Code et Claude dans le chat. Une ligne par point, cochée à la fin de chaque phase.

## ⚠️ En cours (8 déc. 2026) — à lire avant de commencer un chantier
La version Android 1.7.0 (widgets, lot 6) est en fabrication chez Expo, puis à tester sur le téléphone. Tant que ce bloc est là :
- Travailler sur une branche à part ; **rien sur `main`** sans l'accord de l'utilisateur, et pas avant son test des widgets (une fois la 1.7.0 installée, chaque publication sur `main` arrive sur son téléphone : ne pas mélanger deux nouveautés).
- **Ne pas toucher `modules/` ni `plugins/`** : un changement là demande un nouvel APK, et une correction de la 1.7.0 peut y être nécessaire.
- Tests pour chaque changement, puis fusionner `main` dans la branche et Contrôle béton à 0 alerte avant de publier.
Ce bloc sera retiré une fois la 1.7.0 validée sur le téléphone.

- [x] Phase A1 — Écran Aujourd'hui : doublon d'habitudes, bouton « + Nouvelle », carte « À faire aujourd'hui »
- [x] Phase A2 — Écran plein au réveil (module natif, version Android) — code fait ; à valider sur le téléphone avec la version 1.6.0
- [x] Lot 5 — Semaine (grille), Analyse (facteurs, jours difficiles, 30 jours, sport), Journal (une ligne par jour) — à vérifier sur le téléphone (mise à jour à distance, pas de nouvelle version Android)
- [x] Lot 6 — Widgets Android : agenda (journée / semaine) et note rapide — code fait ; à vérifier sur le téléphone avec la version 1.7.0
