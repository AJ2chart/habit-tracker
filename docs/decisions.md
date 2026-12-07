# Carnet d'aube — journal des décisions

Une ligne par choix tranché par l'utilisateur : la date, le quoi, le pourquoi. Le plus récent en bas.
Ce fichier est la référence commune au Projet claude.ai et à Claude Code.

## Produit
- Nov. 2026 — Appli de journal / suivi d'habitudes avec emploi du temps intégré et objectifs hebdomadaires, mensuels et annuels, pour garder une trace de ce qui a été fait.
- Nov. 2026 — Appli mobile Android pour l'usage quotidien, en version installable avec les vraies données (pas Expo Go). Version web seulement pour consulter, pas prioritaire.
- Nov. 2026 — Interface simple et minimaliste, l'essentiel visible d'un coup d'œil ; le violet a été essayé et jugé « too much ». Couleurs d'humeur variées (rouge → vert) gardées, car plus visuelles.
- Nov. 2026 — Priorité aux jours difficiles (ce qui ne va pas, pour voir quoi améliorer) plutôt qu'à l'humeur moyenne.
- Nov. 2026 — La saisie quotidienne doit rester rapide : remplir la journée ne doit pas devenir une corvée.
- Nov. 2026 — L'appli insiste (rappel qui reste) tant que la journée n'est pas remplie ; le rappel du matin est le plus important.
- Nov. 2026 — Suivi du sommeil en saisie manuelle d'abord, pour le corréler aux bons et mauvais jours ; liaison avec une montre type Garmin envisagée plus tard.
- Nov. 2026 — Routine du matin configurable (nuit notée, planning du jour validé par un bouton « Valider », humeur du matin, habitudes liées) : entrée courte le matin + entrée du soir, pour comparer l'humeur dans la journée et en dégager les causes probables.
- Nov. 2026 — Appli renommée **Carnet d'aube** (« Aube » désigne aussi le projet) ; logo : un carnet avec un lever de soleil.
- 2 déc. 2026 — Le matin, le champ « intention » est remplacé par des questions guidées fixes et facultatives (« Ma priorité du jour », toujours présente, puis des questions réglables, 5 au plus) : pas de rotation, pour pouvoir comparer et analyser les réponses dans le temps. Le soir, on note si la priorité du matin a été tenue (Tenue / En partie / Non), et l'analyse en affiche le taux.
- 3 déc. 2026 — Aube devient l'appli unique de la journée : elle regroupe le journal, les habitudes, la future appli de sport et le suivi TSSR (« Zéro to TSSR ») sous forme de modules, plutôt qu'une appli par usage, pour avoir au même endroit ce qu'il y a à faire et quand, et pour que l'Analyse puisse tout croiser.
- 3 déc. 2026 — Recentrage sur la planification et la routine, l'idée de départ, plutôt que sur le seul suivi d'habitudes : écran Aujourd'hui avec le déroulé de la journée, des blocs avec ou sans heure, chacun avec un type (routine, rendez-vous, séance, TSSR, tâche).
- 3 déc. 2026 — Rappel réglable avant chaque bloc (1 h, 30, 15 ou 10 min, avec une valeur par défaut selon le type). Ces notifications remontent déjà sur la montre Garmin, donc pas de développement côté montre.
- 3 déc. 2026 — Toute saisie chiffrée (répétitions, km, minutes, module TSSR…) est enregistrée comme une mesure datée dans une table commune. L'Analyse travaille sur ces mesures de façon générique, pour que chaque nouveau module l'alimente sans code en plus. L'Analyse (jour, semaine, objectifs) reste le cœur de l'appli, à affiner au fil du temps.
- 3 déc. 2026 — Ordre des chantiers : 1) base de données (blocs, mesures) ; 2) écran Aujourd'hui et rappels avant les blocs ; 3) saisie des mesures dans un bloc (début du module sport) ; 4) Analyse générique ; 5) module TSSR ; 6) écran plein écran au réveil.
- 3 déc. 2026 — L'écran plein écran au réveil (par-dessus l'écran de verrouillage) est reporté à la fin : il demande une brique native, donc une nouvelle version Android, et la notification persistante actuelle couvre déjà l'essentiel.
- 3 déc. 2026 — Le suivi TSSR se fait dans Aube, sur le téléphone. Pas de synchronisation avec le PC pour l'instant (les données restent chiffrées sur le téléphone) ; à revoir avec le chantier « compte » de la V2.
- 3 déc. 2026 — Refonte du design à prévoir : garder le minimalisme, mais aller au plus simple. Le rendu actuel ne convient pas.
- 3 déc. 2026 — Direction de design retenue : « A · Lever du jour » (titres en serif, arc du soleil qui avance dans la journée, frise des blocs, un seul bloc « Maintenant » mis en avant), en version sombre en priorité, car l'utilisateur préfère le thème sombre. Chronos de repos réglables pour les séances de sport et minuteur de méditation inclus dans le projet.
- 3 déc. 2026 — Style final : variante « électrique » de la direction A, avec fond noir chrome (reflet métallique discret, cartes façon métal brossé), accent jaune, Space Grotesk pour les titres et les chiffres, et Volt, une petite batterie dont la charge suit l'avancement de la routine et de la journée. Chaque écran garde un seul geste principal, et les options secondaires sont repliées.
- 3 déc. 2026 — Pas de profils de journée complets : les horaires sont fixes, les répétitions "en semaine" suffisent ; un interrupteur Jour off / Vacances met en pause les blocs liés au travail.
- 3 déc. 2026 — Un seul thème, sombre (le thème clair disparaît), et quatre onglets : Aujourd'hui · Semaine · Analyse · Journal. Les Objectifs passent dans Semaine et les Réglages derrière une icône en haut d'Aujourd'hui, pour garder la barre d'onglets simple.
- 3 déc. 2026 — Aujourd'hui, de haut en bas : bonjour, arc de la journée, Volt (bouton « Go » vers la prochaine étape), planning du jour, blocs « dans la journée ». Un bloc se retire en le glissant vers la gauche : « Juste aujourd'hui » ou « Ne plus répéter ». Les options d'un nouveau bloc (jours, lié au travail, rappel, mesures à noter) restent repliées, pour que l'ajout reste rapide.
- 4 déc. 2026 — Rappel proposé par défaut selon le type de bloc : RDV 30 min, Séance et TSSR 15 min, Routine et Tâche aucun ; réglable bloc par bloc dans « Options » (valeurs par défaut elles-mêmes réglables plus tard si besoin).
- 4 déc. 2026 — « Ce soir » passe en tête de « Ma journée » après 17 h, mais ne s'ouvre tout seul qu'à partir de 21 h (tant qu'il n'est pas rempli) : 17 h était trop tôt.
- 4 déc. 2026 — Bouton de Volt : « Go » mène à la prochaine étape de la routine, « Fait » coche le bloc en cours ou le prochain, « Ajouter » ouvre la feuille quand rien n'est prévu.
- 4 déc. 2026 — Le prénom du bonjour se règle dans Réglages (champ « Prénom », enregistré chiffré sur le téléphone ; vide = « Bonjour. ») plutôt qu'écrit dans le code, pour qu'il ne parte pas sur GitHub ni dans les mises à jour.
- 4 déc. 2026 — Chantier 3 : programmes de séance (nom, exercices ordonnés en répétitions ou en durée, séries, objectif et repos propres à chaque exercice), créés dans Réglages et liés à un bloc Séance ou à sa répétition ; écran Séance à un seul geste à la fois (série ou repos), chaque série notée comme mesure du bloc, bloc coché à la fin.
- 4 déc. 2026 — Chrono de repos et minuteur de méditation calculés depuis l'heure de fin (justes même après un passage en arrière-plan), avec une notification de fin qui fait vibrer la montre, annulée si on passe, modifie ou met en pause.
- 4 déc. 2026 — Écran gardé allumé pendant une séance ou une méditation, à condition de ne pas exiger de nouvelle bibliothèque native (expo-keep-awake est déjà embarqué par Expo : simple mise à jour, pas de nouvelle version Android).
- 4 déc. 2026 — Minuteur d'une étape de routine réglé dans Réglages (carte « Rappel du matin »), avec des boutons (Aucun, 5, 10, 15, 20, 30 min) plutôt qu'un champ à taper.
- 4 déc. 2026 — Les séries d'un exercice sont notées dans une mesure du même nom (reprise si elle existe déjà), pour garder l'historique d'un exercice groupé d'une séance à l'autre.
- 4 déc. 2026 — Méditation : seul « Terminer » enregistre la durée faite ; quitter par la flèche retour n'enregistre rien.
- 4 déc. 2026 — Le message d'erreur d'enregistrement d'une série (panne de la base) reste hors du contrôle visuel, faute de pouvoir provoquer la panne.
- 4 déc. 2026 — Refonte de l'agencement d'Aujourd'hui (style et données inchangés) : en-tête compact (≈ 150 px, arc aplati avec un soleil), check-in du matin qui remplace Volt tant qu'il n'est pas fait, sinon Volt compact (bloc en cours, %, « Fait », et « Journal du soir » à 21:00) ; frise de toute la journée (check-in au réveil, blocs, journal à 21:00), habitudes en chips cochables, notes via un bouton flottant « + Note » ; les sections Nuit / Ce matin / Ce soir / Notes disparaissent. Pour un écran plus court où tout se fait en un toucher.
- 4 déc. 2026 — La charge de Volt compte les blocs et les habitudes du jour ; le check-in et le journal du soir n'y comptent pas.
- 6 déc. 2026 — Glisser un bloc pour le retirer : boutons jaunes (« Juste aujourd’hui » et « Retirer » pleins, « Ne plus répéter » en contour) et bloc « soulevé » (contour jaune + ombre), pour rester dans le style électrique.
- 6 déc. 2026 — Heure de la nuit choisie avec une roue rapide (heures, puis minutes de 5 en 5), les boutons −/+ 15 min gardés : plus rapide que taper l'heure.
- 6 déc. 2026 — Les feuilles (fenêtres du bas) se ferment en les glissant vers le bas et en touchant à côté.
- 6 déc. 2026 — Le matin, l'énergie (batterie de 1 à 5 façon Volt) remplace l'humeur ; l'humeur reste notée le soir seulement. L'analyse compare l'énergie du matin à celle du soir ; les anciennes humeurs du matin restent lisibles.
- 6 déc. 2026 — « Ma priorité du jour » devient un bloc ou une tâche du planning, épinglé avec une étoile (ou une nouvelle tâche créée depuis le matin) ; le bilan du soir est gardé. Bloc retiré ou supprimé = plus de priorité. Les priorités écrites avant restent lisibles.
- 6 déc. 2026 — Questions du matin : « Ce qui pourrait me freiner » devient « Ce qui pourrait faire dérailler ma journée », suivie d'un champ court « Ma parade » ; « Une chose pour laquelle je suis reconnaissant » est remplacée par « Ce qui me motive aujourd’hui ». Les anciennes réponses restent affichées en lecture.
- 6 déc. 2026 — Tags : 6 pastilles (les plus utilisés ou récents), un champ « Chercher ou créer un tag », la liste complète dans la feuille « Tous les tags ». Le matin, les tags vont sur « dérailler » ; le soir, sur la note.
- 6 déc. 2026 — Rappel du matin insistant faisable sans nouvelle version : il revient toutes les 20 min (6 fois) tant que le check-in n'est pas fait, en priorité « réveil ». L'écran plein (comme une alarme) demande un module natif et une nouvelle version Android : reporté à un chantier séparé.
- 6 déc. 2026 — Notes rapides : aperçu des 3 dernières sous le planning (heure et début du texte), « Tout voir » pour la liste ; toucher une note l'ouvre en modification. Préféré à des notes dans la frise, qui la chargeraient.
- 6 déc. 2026 — Fenêtres du bas : le voile sombre couvre tout l'écran et s'éclaircit quand on glisse la fenêtre vers le bas (une bande claire apparaissait en bas).
- 6 déc. 2026 — Roue d'heure : elle s'ouvre aussi en maintenant le doigt sur l'heure (le toucher simple garde son effet).
- 6 déc. 2026 — Bouton « + Note » : il quitte le bas de l'écran (bouton flottant qui recouvrait le bouton jaune du check-in) pour l'en-tête, à côté des réglages, et la zone des notes garde le sien : plus aucun chevauchement possible.
- 6 déc. 2026 — Lot 3 : chaque bloc reçoit une catégorie colorée (Travail, Sport, Perso, TSSR, éditables dans Réglages) ; le « type » (Séance, RDV…) reste, rangé dans les options, car il pilote l'écran Séance et le rappel par défaut.
- 6 déc. 2026 — Check-in du matin dans un ordre fixe : énergie, « Ressenti au réveil » (texte court, qui porte désormais les #tags du matin), priorité, « dérailler » + « Ma parade », « Ce qui me motive ». Les tags déjà posés sur « dérailler » restent dans leur texte.
- 6 déc. 2026 — Lot 3, planning du jour (plan validé) : éditeur de bloc plein écran façon agenda (toucher un bloc l'ouvre ; la fiche du bloc disparaît) ; « À faire aujourd'hui » en haut du planning (tâches sans heure et habitudes sans bloc), les puces d'habitudes laissant place à une ligne « Habitudes X/Y · Gérer » ; tâches non cochées reportées au lendemain (« reportée ×N »), seulement celles créées après la mise à jour ; priorité affichée en bandeau en tête du planning ; ligne « maintenant » jaune et défilement vers l'heure actuelle (sauf pendant le check-in du matin).
- 6 déc. 2026 — Lot 4 (sport) : « Programmes de séance » devient « Modèles de séance » (exercices en charge et répétitions, durée, distance ou intervalles, avec note) ; « Programme » désigne désormais un plan de plusieurs semaines importé en JSON (format v1, `docs/format-programme.md`), qui crée des blocs Séance (catégorie Sport) datés et se retire sans toucher aux séances faites.
- 6 déc. 2026 — Lot 4 : exercices réordonnés par glisser-déposer (appui long, contour jaune « soulevé » comme dans le planning), préféré aux boutons ↑/↓.
- 6 déc. 2026 — Lot 4 : import d'un programme en collant le texte seulement, sans sélecteur de fichier (le JSON vient de Claude : le coller suffit, pas de nouvelle dépendance).
- 6 déc. 2026 — Lot 4 : bip, vibration et vibration de la montre à chaque changement d'intervalle obtenus par des notifications programmées avec un son embarqué, sans bibliothèque audio ; pas de chrono défilant dans la notification (il faudrait un service natif).
- 6 déc. 2026 — Lot 4 : données sport sans table de séries en double : la charge et le temps s'ajoutent aux mesures (table commune de l'Analyse), et une table « séance réalisée » garde la durée, le modèle, le programme et le ressenti (1 à 10, facultatif).
- 6 déc. 2026 — Lot 4 : une étape de la routine du matin peut lancer un préréglage d'intervalles (stretching, méditation, fractionné) ; une séquence sur mesure se fait dans un modèle de séance.
- 6 déc. 2026 — Lot 4 : l'autorisation Android « Alarmes et rappels » est demandée (une fois, avec un écran d'explication) pour que le rappel du matin et les bips arrivent à l'heure en veille ; l'écran plein au réveil reste reporté à une version suivante (module natif à écrire et à tester à part).
- 7 déc. 2026 — Lot 4 : passage sur main et version Android 1.5.0 validés après un Contrôle béton à 0 alerte ; nouvelle règle du contrôle visuel (pas de repère gardé par l'écran précédent), acceptée.

## Confidentialité
- Nov. 2026 — Données très sensibles : toute la chaîne (gestion, stockage) doit être protégée. Base chiffrée sur le téléphone dès la V1.
- Nov. 2026 — Compte, gros chantier confidentialité et déverrouillage biométrique reportés en V2, après la base de l'appli.
- 29 nov. 2026 — Dépôt GitHub passé en privé.

## Organisation
- 25 nov. 2026 — Contrôle béton lancé avant chaque nouvelle version Android à installer.
- 25 nov. 2026 — Le clavier qui recouvre les champs (déjà vécu sur Gleamvault et ici) est anticipé dès la conception de chaque champ et vérifié avant de livrer (détails dans `AGENTS.md`).
- 29 nov. 2026 — Journal des décisions tenu dans ce fichier, pour que Claude Code y ait accès.
- 2 déc. 2026 — Alerte expo-doctor (bibliothèques Expo en retard, passage à Expo 58.1) traitée tout de suite plutôt qu'à la prochaine version : mise à jour, Contrôle béton puis nouvelle version Android 1.4.0, pour garder zéro alerte.
- 3 déc. 2026 — Contrôle béton : tout texte qui n'apparaît que dans certains cas doit être affiché au moins une fois par le contrôle visuel (données de test + fiche ouverte), car un texte jamais affiché n'est jamais vérifié.
- 4 déc. 2026 — Contrôle béton : tout geste (glisser…) est joué par le contrôle visuel, en vérifiant qu'il ne déclenche pas un toucher au relâcher ; et le contrôle attend un repère de l'écran plutôt qu'une pause fixe. Deux pièges vus au chantier 2.
- 6 déc. 2026 — Le contrôle visuel peut être lancé en partie (`ONLY=timed`, `ONLY=extreme,volt`…) pour corriger vite ; le Contrôle béton lance toujours tout.
- 6 déc. 2026 — Deux règles ajoutées au Contrôle béton (`AGENTS.md`) : tester toute recherche avec tirets, accents et majuscules ; ne jamais prendre comme repère une donnée que le contrôle supprime lui-même.
