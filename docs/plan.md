# Carnet d'aube — plan de dev

Plan partagé entre Claude Code et Claude dans le chat. Une ligne par point, cochée à la fin de chaque phase.

- [x] Phase A1 — Écran Aujourd'hui : doublon d'habitudes, bouton « + Nouvelle », carte « À faire aujourd'hui »
- [x] Phase A2 — Écran plein au réveil (module natif, version Android) — code fait ; à valider sur le téléphone avec la version 1.6.0
- [x] Lot 5 — Semaine (grille), Analyse (facteurs, jours difficiles, 30 jours, sport), Journal (une ligne par jour) — à vérifier sur le téléphone (mise à jour à distance, pas de nouvelle version Android)
- [x] Lot 6 — Widgets Android : agenda (journée / semaine) et note rapide — code fait ; à vérifier sur le téléphone avec la version 1.7.0
- [x] Version 1.7.1 — Journée en format étroit (2 × 3, 2 × 4 ou plus haut) : largeur minimale ramenée à 2 cases ; en étroit, heure au-dessus du titre (bloc en cours avec son heure de fin), en-tête date + batterie de Volt sans % + « + » pour la note ; autant de blocs que la hauteur permet, le reste en « +N autres ». Le format large 4 × 2 reste tel quel, le widget choisit selon sa largeur. La Semaine ne descend plus sous 4 cases de large. Bibliothèques Expo à jour (expo 58.1.2, expo-doctor 20/20). Code fait ; à vérifier sur le téléphone avec la version 1.7.1.
- [x] Lot 7 — Aujourd'hui, une seule timeline (suite du lot 3) : tâches sans heure en section « Sans horaire » en haut de la timeline ; séance importée sans doublon ; swipe retiré au profit de l'appui long ; champ d'ajout retiré de la carte ; habitudes en ligne compacte. Critère : séance importée affichée une seule fois, tests verts, vérifié sur Android. Hors périmètre : import avec heure, onglet Séances. — fait le 11 déc. 2026 (7a et 7b) ; à vérifier sur le téléphone (mise à jour à distance) ; Contrôle béton complet reporté à la fin des changements de l'écran Aujourd'hui.
- [x] Lot 8 — Entrée du matin sobre : carte « Ce matin » avec sommeil (coucher, lever, réveils) et énergie en cinq batteries ; retrait du ressenti, de la priorité, des questions guidées et de leurs réglages ; données existantes conservées. Maquette : docs/maquettes/lot-8-entree-matin.html. Hors périmètre : sport, Analyse. — fait le 11 déc. 2026 ; à vérifier sur le téléphone (mise à jour à distance).
- [x] Lot 9 — Journal du soir sobre : humeur en cinq choix, bilan des tâches du planning (calculé), note repliée ; retrait de l'énergie, de la priorité et des étiquettes du soir. Critère : réponses existantes lisibles dans l'Analyse. Maquette : docs/maquettes/lot-9-soir.html. — fait le 13 déc. 2026 ; à vérifier sur le téléphone (mise à jour à distance).
- [ ] Lot 10 — Ajout rapide sans horaire : une ligne « + » dans la section « Sans horaire » d'Aujourd'hui (titre, valider, comme une note). Fin : une tâche sans heure s'ajoute en un geste depuis Aujourd'hui.
- Chantier « Séances » (cadré dans le chat le 13 déc. 2026 ; maquette : docs/maquettes/chantier-seances.html, chaque section décrit le comportement attendu) :
  - [ ] S1 — Onglet Séances : 5ᵉ onglet au centre, carte du jour, pastilles qui changent de jour, Programme / Modèles / Historique déplacés de Réglages. Fin : tout ce qui était dans Réglages › Sport est accessible depuis Séances.
  - [ ] S2 — Après la séance : note « pour la prochaine fois », « Modifier » sur une séance faite, durée estimée. Fin : une séance faite se corrige, et la note réapparaît à la séance suivante du même modèle.
  - [ ] S3 — Tuiles Lancer : préréglage par défaut, appui long (choisir, créer, supprimer, rétablir), pratique enregistrée et habitude liée cochée. Fin : une méditation lancée depuis la tuile apparaît dans l'Analyse.
  - [ ] S4 — Import avec une heure par jour de la semaine. Fin : un programme sans heures arrive à heure fixe dans le planning.
- Chantier « fluidité » (rester rapide avec plusieurs années de données ; chiffres dans `docs/mesures-fluidite.md`) :
  - [x] Lot F1 — Mesure : 3 ans de données de test (`?seed=annees`), temps de chargement et d'ouverture des onglets (ralenti ×6), rappels
  - [x] Lot F2 — Données partagées : un seul chargement, rechargé après une écriture, à minuit ou après une longue pause
  - [x] Lot F3a — Charger moins après une écriture : seules les tables changées sont relues ; rappels et widgets reprogrammés seulement si une donnée qui les concerne a changé
  - [ ] Lot F3b — Fenêtre de dates au démarrage pour le jour et la semaine, historique à la demande (Journal, recherche, Analyse) — mis de côté, à reprendre si le démarrage gêne sur le téléphone
  - [x] Lot F4 — Listes (Journal, recherche), écrans cachés qui ne se redessinent plus, bilan avant/après
