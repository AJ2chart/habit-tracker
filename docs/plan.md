# Carnet d'aube — plan de dev

Plan partagé entre Claude Code et Claude dans le chat. Une ligne par point, cochée à la fin de chaque phase.

- [x] Phase A1 — Écran Aujourd'hui : doublon d'habitudes, bouton « + Nouvelle », carte « À faire aujourd'hui »
- [x] Phase A2 — Écran plein au réveil (module natif, version Android) — code fait ; à valider sur le téléphone avec la version 1.6.0
- [x] Lot 5 — Semaine (grille), Analyse (facteurs, jours difficiles, 30 jours, sport), Journal (une ligne par jour) — à vérifier sur le téléphone (mise à jour à distance, pas de nouvelle version Android)
- [x] Lot 6 — Widgets Android : agenda (journée / semaine) et note rapide — code fait ; à vérifier sur le téléphone avec la version 1.7.0
- [x] Lot 7 — Aujourd'hui, une seule timeline (suite du lot 3) : tâches sans heure en section « Sans horaire » en haut de la timeline ; séance importée sans doublon ; swipe retiré au profit de l'appui long ; champ d'ajout retiré de la carte ; habitudes en ligne compacte. Critère : séance importée affichée une seule fois, tests verts, vérifié sur Android. Hors périmètre : import avec heure, onglet Séances. — fait le 11 déc. 2026 (7a et 7b) ; à vérifier sur le téléphone (mise à jour à distance) ; Contrôle béton complet reporté à la fin des changements de l'écran Aujourd'hui.
- Chantier « fluidité » (rester rapide avec plusieurs années de données ; chiffres dans `docs/mesures-fluidite.md`) :
  - [x] Lot F1 — Mesure : 3 ans de données de test (`?seed=annees`), temps de chargement et d'ouverture des onglets (ralenti ×6), rappels
  - [x] Lot F2 — Données partagées : un seul chargement, rechargé après une écriture, à minuit ou après une longue pause
  - [x] Lot F3a — Charger moins après une écriture : seules les tables changées sont relues ; rappels et widgets reprogrammés seulement si une donnée qui les concerne a changé
  - [ ] Lot F3b — Fenêtre de dates au démarrage pour le jour et la semaine, historique à la demande (Journal, recherche, Analyse) — mis de côté, à reprendre si le démarrage gêne sur le téléphone
  - [x] Lot F4 — Listes (Journal, recherche), écrans cachés qui ne se redessinent plus, bilan avant/après
