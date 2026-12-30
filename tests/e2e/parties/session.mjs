import { BASE, MORNING, OUT, VIEWPORTS, btn, check, expectText, feel, felt, fiche, gotoToday, numberIs, openPlanMenu, report, waitReady, watchConsole } from '../outils.mjs';

// ——— Séance : série, repos, durée, reprise, fin ; programmes dans Réglages ; lien dans Nouveau bloc ———
export async function sessionPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Séance · chargement' };
  watchConsole(page, where);
  const t0 = new Date(MORNING).getTime();
  // S5 : une série validée moins de 2 s après la précédente demande confirmation. L'horloge étant arrêtée, chaque
  // « Valider la série » décale toute la suite de 3 s (les durées vérifiées, relatives, ne changent pas).
  let shift = 0;
  let cur = 0;
  const at = async (sec) => {
    cur = sec;
    await page.clock.setFixedTime(new Date(t0 + (sec + shift) * 1000));
    await page.waitForTimeout(700);
  };
  await at(0);
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  const has = (text, what) => expectText(page, where, text, what);
  const number = (name, value, what) => numberIs(page, where, name, value, what);
  const validate = page.getByRole('button', { name: 'Valider la série' });
  const tap = async () => {
    shift += 3;
    await page.clock.setFixedTime(new Date(t0 + (cur + shift) * 1000));
    await validate.click();
  };
  const skip = page.getByRole('button', { name: 'Passer le repos' });
  /** Touche la séance dans Aujourd'hui et attend `button` ; null : séance commencée, elle continue sans écran entre les deux. */
  const openBlock = async (title, button) => {
    await gotoToday(page);
    const row = page.getByRole('button', { name: new RegExp(`^${title}, sans horaire\\. Ouvrir$`) });
    // Lot 16b : une tâche faite est repliée dans « N faite(s) ».
    if (!(await row.count())) await page.getByRole('button', { name: /^\d+ faites?$/ }).click().catch(() => {});
    await row.click();
    if (!button) return;
    await page.getByRole('button', { name: button }).waitFor({ timeout: 30_000 }).catch(async (e) => {
      await page.screenshot({ path: `${OUT}/echec-${title}.png` });
      throw e;
    });
  };

  // a) Préparation, puis série : nom, points, répétitions pré-remplies, − / +, « Ensuite ».
  where.current = 'Séance · préparation';
  await openBlock('Séance haut du corps', 'Commencer la séance');
  for (const t of ['Pompes', 'Gainage', 'Tractions', '4 × 15']) await has(t, 'dans la préparation (exercices)');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-preparation.png` });
  // Lot 65b2 : hors programme, la ligne du jour ouvre le bloc sur l'écran d'où l'on vient. Fermé sans enregistrer : la
  // séance reste sans heure pour la suite du contrôle.
  where.current = 'Séance · jour et heure';
  await btn(page, 'Mercredi 25 novembre, sans heure').click();
  await fiche(page).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'éditeur absent', 'toucher le jour n’ouvre pas la fiche du bloc'));
  await page.waitForTimeout(500);
  if (await btn(page, 'Commencer la séance').count()) report(where.current, 'écran resté ouvert', 'la préparation reste affichée derrière la fiche');
  // Lot 15 : une séance liée à un modèle montre la carte du modèle à la place du titre.
  if (!(await btn(page, 'Séance : Haut du corps').count())) report(where.current, 'autre bloc', 'la fiche ouverte n’est pas celle de la séance (carte « Séance : Haut du corps » absente)');
  if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'titre en double', 'séance liée à un modèle : le champ titre est encore affiché');
  await check(page, where.current);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  where.current = 'Séance · préparation';
  await openBlock('Séance haut du corps', 'Commencer la séance');
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await validate.waitFor({ timeout: 30_000 });
  where.current = 'Séance · série';
  for (const t of ['Pompes', 'Exercice 1 sur 3, série 1 sur 4', 'Poids du corps', /^Ensuite\s+Gainage$/]) await has(t, 'en série');
  await number('Répétitions', '15', 'en série');
  // Liste des exercices pendant la séance (« Ensuite ») : l'exercice en cours est marqué.
  where.current = 'Séance · liste des exercices';
  await btn(page, 'Ensuite : Gainage. Changer d’exercice').click();
  await page.getByLabel('Pompes, en cours, 0 sur 4', { exact: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'repère absent', 'Pompes n’est pas marqué « en cours » dans la liste'));
  await page.getByLabel(/^Passer à Tractions, 3 × 8/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'repère absent', 'Tractions absent de la liste des exercices'));
  await page.waitForTimeout(500); // la feuille finit de monter
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/feuille-seance-liste.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  where.current = 'Séance · série';
  await page.getByRole('button', { name: 'Une répétition de plus' }).click();
  await number('Répétitions', '16', 'après +');
  await page.getByRole('button', { name: 'Une répétition de moins' }).click();
  await page.getByRole('button', { name: 'Une répétition de moins' }).click();
  await number('Répétitions', '14', 'après − −');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-serie.png` });

  // Lot 58a : au repos, la série notée se corrige sans arrêter le chrono. « Supprimer » (seule série notée) arrête le
  // repos et ramène la série avec ses valeurs ; la séance redevient « prévue ».
  where.current = 'Séance · corriger la série';
  const noted = page.getByRole('button', { name: /^Corriger la série 1 de Pompes, / }).filter({ visible: true });
  if (await noted.count()) report(where.current, 'ligne en trop', 'la correction est affichée hors du repos');
  await tap();
  await btn(page, 'Corriger la série 1 de Pompes, 14 reps').click({ timeout: 30_000 });
  await page.getByText('Série 1, pompes', { exact: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', '« Série 1, pompes » absent en titre de la correction'));
  if (await btn(page, 'Corriger').isEnabled()) report(where.current, 'bouton actif', '« Corriger » est jaune sans changement');
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/feuille-seance-corriger.png` });
  await btn(page, 'Une répétition de moins').click();
  await btn(page, 'Corriger').click();
  await btn(page, 'Corriger la série 1 de Pompes, 13 reps').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'correction perdue', 'la ligne du repos ne montre pas « 13 reps »'));
  await skip.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'repos arrêté', 'corriger une série arrête le repos'));
  await noted.click();
  await btn(page, 'Supprimer cette série').click();
  await validate.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'série absente', '« Valider la série » ne revient pas après « Supprimer cette série »'));
  await has(/série 1 sur 4$/, 'après la suppression');
  await number('Répétitions', '13', 'après la suppression (valeur notée)');
  await page.getByRole('button', { name: 'Retour' }).click();
  await openBlock('Séance haut du corps', 'Commencer la séance').catch(() => report(where.current, 'séance commencée', 'après la suppression de la seule série notée, la séance n’est pas revenue à « Commencer la séance »'));
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Une répétition de moins' }).click();
  await number('Répétitions', '14', 'après « Commencer » de nouveau');

  // b) Repos : chrono qui décompte depuis l'heure de fin, reprise après arrière-plan, +15 s, Passer.
  where.current = 'Séance · repos';
  // « Alarmes et rappels » refusée (simulée sur le web) : le lien qui la demande s'affiche pendant le repos.
  await page.evaluate(() => localStorage.setItem('aube-alarmes-refusees', '1'));
  await tap();
  await page.getByText('Repos', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  // La prochaine série suit la relecture de la série enregistrée, un peu après l'affichage du repos : on l'attend
  // (alerte instable vue au lot P2b quand le texte était cherché aussitôt).
  await page.getByText('Série 2 sur 4, pompes', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => {});
  for (const t of ['1:30', 'Série 2 sur 4, pompes', '+15 s', 'Passer']) await has(t, 'en repos');
  const alarmLink = page.getByText('Bip à l’heure même en veille : autoriser les alarmes', { exact: true }).filter({ visible: true });
  await alarmLink.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', 'lien « autoriser les alarmes » absent, autorisation refusée'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-repos.png` });
  await alarmLink.click();
  await page.waitForTimeout(400);
  if (await alarmLink.count()) report(where.current, 'lien resté', '« autoriser les alarmes » encore affiché une fois l’autorisation donnée');
  await at(43); // l'appli « revient » 43 s plus tard : le temps restant est recalculé
  await has('0:47', 'après 43 s de repos');
  await page.getByRole('button', { name: 'Ajouter 15 secondes de repos' }).click();
  await page.waitForTimeout(400);
  await has('1:02', 'après « +15 s »');
  await skip.click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 2 sur 4$/, 'après « Passer »');
  await number('Répétitions', '15', 'après « Passer » (objectif pré-rempli)');
  // Repos laissé jusqu'au bout sous les yeux (fin vue à la seconde près) : l'écran revient tout seul à la série suivante.
  await tap();
  await page.getByText('Repos', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await at(43 + 91);
  await page.waitForTimeout(600);
  if (await page.getByText('Repos', { exact: true }).filter({ visible: true }).count()) report(where.current, 'repos sans fin', 'le repos reste affiché une fois le chrono à 0');
  await has(/série 3 sur 4$/, 'après un repos laissé jusqu’au bout');

  // c) Reprise : quitter puis revenir reprend à la série suivante (séries déjà notées), repos compris (bug : le
  // chrono disparaissait en quittant l'écran et la série suivante passait toute seule).
  where.current = 'Séance · reprise';
  const seen = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
  const reopen = async () => {
    await page.getByRole('button', { name: 'Retour' }).click();
    await openBlock('Séance haut du corps', null);
  };
  await tap(); // série 3 validée : repos avant la série 4
  await page.getByText('Repos', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await at(cur + 20);
  await reopen();
  await seen('Repos').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'repos perdu', 'le chrono de repos a disparu au retour sur la séance'));
  for (const t of ['1:10', 'Série 4 sur 4, pompes']) if (!(await seen(t).count())) report(where.current, 'texte absent', `« ${t} » absent au retour pendant le repos`);
  // Repos fini pendant qu'on était ailleurs : « Repos terminé », sans passer tout seul à la série suivante.
  await page.getByRole('button', { name: 'Retour' }).click();
  await at(343); // repos fini depuis longtemps ; même heure qu'avant ce scénario pour la suite du contrôle
  await openBlock('Séance haut du corps', null);
  where.current = 'Séance · repos terminé';
  await seen('Repos terminé').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Repos terminé » absent au retour après la fin du repos'));
  if (await validate.count()) report(where.current, 'série passée seule', '« Valider la série » affiché alors que le repos fini n’a pas été confirmé');
  if (!(await seen('Série 4 sur 4, pompes').count())) report(where.current, 'texte absent', '« Série 4 sur 4, pompes » absent après le repos');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-repos-termine.png` });
  await page.getByRole('button', { name: 'Fin du repos : passer à la série suivante' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 4 sur 4$/, 'après « Série suivante »');
  // Revenir encore : le repos confirmé ne réapparaît pas.
  where.current = 'Séance · reprise';
  await reopen();
  await validate.waitFor({ timeout: 30_000 });
  if (await seen('Repos terminé').count()) report(where.current, 'repos revenu', '« Repos terminé » réaffiché après « Série suivante »');
  await has(/série 4 sur 4$/, 'à la reprise');

  // d) Exercice en durée : en secondes, pas de 5 s.
  await tap();
  await skip.click();
  where.current = 'Séance · durée';
  await page.getByText('Gainage', { exact: true }).waitFor({ timeout: 30_000 });
  for (const t of ['Exercice 2 sur 3, série 1 sur 3', /^Ensuite\s+Tractions$/]) await has(t, 'sur l’exercice en durée');
  await number('Secondes', '45', 'sur l’exercice en durée');
  await page.getByRole('button', { name: '5 secondes de plus' }).click();
  await number('Secondes', '50', 'après « 5 secondes de plus »');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-duree.png` });

  // e) Jusqu'au bout : « Dernier exercice », puis récapitulatif ; le bloc est coché.
  where.current = 'Séance · fin';
  let lastSeen = false;
  for (let i = 0; i < 12 && (await validate.count()); i++) {
    if (await page.getByText('Dernier exercice', { exact: true }).count()) lastSeen = true;
    await tap();
    await page.waitForTimeout(500);
    if (await skip.count()) await skip.click();
    await page.waitForTimeout(300);
  }
  if (!lastSeen) report(where.current, 'texte absent', '« Dernier exercice » jamais affiché');
  await page.getByText('Séance finie', { exact: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Séance finie » absent'));
  // S2 : durée et nombre de séries (le détail des séries est dans la séance faite), ressenti, note pour la prochaine fois.
  await has(/, faite$/, 'en fin de séance');
  await has(/, 10 séries$/, 'en fin de séance');
  const NOTE = 'Forme au rowing · Ajouter des dips — 2 séries en plus';
  const nextField = page.getByLabel('Bien dormi ? Mal quelque part ?', { exact: true }).filter({ visible: true });
  await btn(page, 'Écrire une note de séance').click();
  await nextField.fill(NOTE);
  await btn(page, 'Enregistrer').click();
  await btn(page, `Note de séance : ${NOTE}`).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'note absente', 'la note enregistrée n’est pas affichée'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-fin.png` });
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await page.getByRole('button', { name: 'Écrire une note' }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'retour absent', '« Terminer » ne revient pas à Aujourd’hui (d’où la séance a été ouverte)'));
  await openBlock('Séance haut du corps', 'Options de la séance faite'); // faite, elle s'ouvre pour se relire
  await btn(page, `Note de séance : ${NOTE}`).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'note absente', 'la note n’est pas en entier dans la séance faite'));

  // S2 : la note revient à l'ouverture de la prochaine séance du même modèle (Séance du soir = Haut du corps) ; elle ne se
  // recopie plus à la fin de celle-ci (lot 58d).
  where.current = 'Séance · note pour la prochaine fois';
  await page.goto(`${BASE}/seances`);
  await page.getByRole('button', { name: 'Commencer Séance du soir' }).waitFor({ timeout: 30_000 });
  await check(page, where.current);
  await page.getByRole('button', { name: 'Commencer Séance du soir' }).click();
  await validate.waitFor({ timeout: 30_000 });
  // Lot 65b1 : elle se lit en préparant (hors programme aussi), plus sous le premier exercice.
  const lastNote = page.getByText(/Forme au rowing · Ajouter des dips — 2 séries en plus$/).filter({ visible: true });
  if (await lastNote.count()) report(where.current, 'note en trop', 'la note de la dernière séance est affichée sous l’exercice');
  for (let i = 0; i < 12 && (await validate.count()); i++) {
    await tap();
    await page.waitForTimeout(400);
    if (await skip.count()) await skip.click();
    await page.waitForTimeout(250);
  }
  await page.getByText('Séance finie', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Séance finie » absent (Séance du soir)'));
  await btn(page, 'Écrire une note de séance').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'note recopiée', 'la note de la dernière fois est recopiée dans la nouvelle séance'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-fin-sans-note.png` });
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/seances`);
  await page.getByRole('button', { name: 'Modifier la séance faite Séance du soir' }).filter({ visible: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'séance non faite', 'la Séance du soir n’est pas « faite » après « Terminer »'));

  // f) Programme extrême : nom très long, 20 séries (points), sans repos entre les séries.
  where.current = 'Séance · programme extrême';
  await openBlock('Séance extrême', 'Commencer la séance');
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 1 sur 20$/, 'sur le programme extrême');
  await number('Répétitions', '9999', 'sur le programme extrême');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-extreme.png` });
  await tap();
  await page.waitForTimeout(600);
  if (await skip.count()) report(where.current, 'repos en trop', 'un repos s’affiche alors que le programme n’en a pas');
  await has(/série 2 sur 20$/, 'après une série sans repos');

  // g) Modèle « Course et force » : charge et note, saisie au clavier (erreur), distance et allure, intervalles, fin et ressenti.
  where.current = 'Séance · charge';
  await openBlock('Séance course et force', 'Commencer la séance');
  await has('Squat', 'dans la préparation');
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await validate.waitFor({ timeout: 30_000 });
  for (const t of ['Exercice 1 sur 3, série 1 sur 2', 'Dos droit']) await has(t, 'en série (note de l’exercice)');
  await number('Répétitions', '8', 'pré-remplies');
  // Lot 20 : la charge de la même série à la dernière « Course et force » (70 kg, données de test) remplace celle du
  // modèle (60 kg), et la ligne grise rappelle ce qui a été fait.
  await number('Kilos', '70', 'charge reprise de la dernière séance du même nom');
  await has('Dernière fois : 8 à 70 kg', 'en série (dernière séance du même nom)');
  await page.getByRole('button', { name: '2,5 kg de plus' }).click();
  await number('Kilos', '72,5', 'après « +2,5 kg »');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-charge.png` });
  await tap();
  await page.getByText('Repos', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await has('1:00', 'en repos (60 s)');
  await page.getByRole('button', { name: 'Retirer 15 secondes de repos' }).click();
  await page.waitForTimeout(400);
  await has('0:45', 'après « −15 s »');
  await skip.click();
  await validate.waitFor({ timeout: 30_000 });
  // Lot 20 : la charge réglée à la série 1 reste à la série 2 (elle repartait à celle du modèle et la série était notée sans).
  await number('Kilos', '72,5', 'à la série 2 (charge de la série 1 gardée)');
  if (await page.getByText(/^Dernière fois/).filter({ visible: true }).count()) report(where.current, 'texte en trop', '« Dernière fois » pour une série qui n’existait pas la dernière fois');

  where.current = 'Séance · saisie au clavier';
  await has('Pas fait la dernière fois', 'à une série de plus que la dernière fois');
  // Sur place : une saisie illisible s'efface en quittant le champ, la valeur d'avant reste.
  await page.getByLabel('Répétitions', { exact: true }).fill('7');
  await page.getByLabel('Kilos', { exact: true }).fill('abc');
  await page.getByLabel('Kilos', { exact: true }).blur();
  await number('Kilos', '72,5', 'après une charge illisible');
  await page.getByLabel('Kilos', { exact: true }).fill('62,5');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-saisie-clavier.png` });
  await number('Répétitions', '7', 'après la saisie au clavier');
  await tap();
  await page.waitForTimeout(600);
  if (await skip.count()) await skip.click();

  where.current = 'Séance · distance';
  await validate.waitFor({ timeout: 30_000 });
  await has('Footing', 'au 2e exercice');
  await number('Distance en km', '5', 'pré-remplie');
  await number('Temps en minutes', '', '(jamais prérempli)');
  await page.getByLabel('Distance en km', { exact: true }).fill('5,25');
  await page.getByLabel('Temps en minutes', { exact: true }).fill('27,18'); // le clavier des nombres n'a pas de « : »
  await page.getByLabel('Temps en minutes', { exact: true }).blur();
  await number('Temps en minutes', '27:18', 'une fois le champ quitté');
  await has(/Allure 5:12 \/km/, 'après la saisie du temps');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-distance.png` });
  await tap();

  where.current = 'Intervalles · décompte';
  const launch = page.getByRole('button', { name: 'Lancer les intervalles' });
  await launch.waitFor({ timeout: 30_000 });
  await has('Fractionné', 'au 3e exercice');
  await launch.click();
  await page.getByText('PRÊT ?').waitFor({ timeout: 30_000 });
  await has('D’abord : Échauffement', 'pendant le décompte');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/intervalles-decompte.png` });
  where.current = 'Intervalles · en cours';
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 });
  for (const t of ['Échauffement', '1:00', 'Ensuite : Effort · 20 s']) await has(t, 'au début');
  await has(/Intervalle 1 sur 6/, 'au début');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/intervalles-en-cours.png` });
  await at(353); // 10 s plus tard (le temps est recalculé depuis l'heure de fin)
  await has('0:50', 'après 10 s');
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  await at(423);
  await has('0:50', 'en pause, 70 s plus tard');
  await has('EN PAUSE', 'en pause');
  await check(page, `${where.current} · pause`);
  await page.getByRole('button', { name: 'Reprendre' }).click();
  const next = page.getByRole('button', { name: 'Passer à l’intervalle suivant' });
  await next.click();
  await page.waitForTimeout(400);
  await has('Effort', 'après « Passer »');
  await has('0:20', 'après « Passer »');
  await has(/1\/2 · Intervalle 2 sur 6/, 'après « Passer » (tour 1 sur 2)');
  for (let n = 0; n < 4; n++) await next.click();
  await page.waitForTimeout(400);
  await has('Retour au calme', 'au dernier intervalle');
  await has('Ensuite : fin', 'au dernier intervalle');
  await page.getByRole('button', { name: 'Arrêter' }).click();
  where.current = 'Intervalles · arrêté';
  await has('Séquence arrêtée', 'après « Arrêter »');
  await has(/Temps fait/, 'après « Arrêter »');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/intervalles-arrete.png` });
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();

  where.current = 'Séance · fin et ressenti';
  await page.getByText('Séance finie', { exact: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Séance finie » absent après les intervalles'));
  // Seulement un texte visible : l'écran précédent reste caché derrière dans la pile (règle des repères visibles).
  await page.getByText(/^\d+ (min|h)\b.*, \d+ séries?$/).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', '« durée, séries » absent en fin de séance'));
  await feel(page, 7);
  if ((await felt(page)) !== '7 sur 10') report(where.current, 'ressenti non noté', `ressenti à « ${await felt(page)} » après un toucher sur 7`);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-fin-ressenti.png` });
  // Le détail des séries a quitté la fin de séance : il est dans la séance de l'Historique (charges, distance et temps).
  await page.goto(`${BASE}/historique`);
  await page.getByRole('button', { name: /^Mercredi 25 novembre, Séance course et force/ }).filter({ visible: true }).first().click({ timeout: 30_000 });
  await btn(page, 'Options de la séance faite').waitFor({ timeout: 15_000 });
  await has('Mercredi 25 novembre', 'de la séance de l’Historique');
  await has(/^1\s×\s8\sà\s72,5\skg, puis 7\sà\s62,5\skg$/, 'dans la séance de l’Historique (charges)');
  await has(/^5,25\skm en 27:18$/, 'dans la séance de l’Historique (distance)');
  await has(/, ressenti 7 sur 10$/, 'dans la séance de l’Historique (ressenti)');

  // i) Modifier depuis l'écran Séance : « Juste aujourd'hui » (la séance reprend avec la copie ; le modèle ne change pas).
  where.current = 'Séance · modifier juste aujourd’hui';
  await openBlock('Séance extrême', null);
  await (await openPlanMenu(page, 'Options de la séance', 'Modifier la séance')).click();
  // Lot 65b1 : le même écran que la préparation, plus « Séance du bloc ».
  await btn(page, 'Reprendre la séance').waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: /, 1 sur 20 faites$/ }).filter({ visible: true }).first().click();
  const reps = page.getByLabel('Répétitions', { exact: true }).filter({ visible: true }).last();
  await reps.fill('12');
  await reps.press('Enter');
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/modele-depuis-seance.png` });
  await btn(page, 'Reprendre la séance').click();
  await btn(page, 'Les prochaines fois aussi').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'choix absent', '« Les prochaines fois aussi » absent hors programme'));
  await btn(page, 'Juste celle-ci').click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 2 sur 20$/, 'après « Juste aujourd’hui » (séries déjà faites gardées)');
  await number('Répétitions', '12', 'après « Juste aujourd’hui » (copie non appliquée)');
  await page.goto(`${BASE}/mes-seances`);
  const extremeModel = page.getByRole('button', { name: /^Programme / }).filter({ visible: true });
  await extremeModel.first().waitFor({ timeout: 60_000 });
  if ((await extremeModel.count()) !== 1) report(where.current, 'copie listée', 'la copie « juste aujourd’hui » apparaît dans « Mes séances »');
  await extremeModel.first().click();
  await page.getByLabel('Nom de la séance', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await has(/^20 × 9999/, 'dans la séance : elle reste à 9999 (modifiée juste aujourd’hui)');

  // h) « Ne plus proposer » : la séance quitte la liste, et le choix d'une séance (k).
  where.current = 'Mes séances · ne plus proposer';
  await btn(page, 'Ne plus proposer').click();
  await page.getByRole('button', { name: /^Haut du corps, / }).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
  if (await extremeModel.count()) report(where.current, 'séance encore là', 'la séance qui n’est plus proposée est encore listée');

  // k) Nouveau bloc de type Séance : choix de la séance (ni archivé, ni copie du jour).
  where.current = 'Séance · Nouveau bloc';
  await gotoToday(page);
  await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
  await page.getByRole('button', { name: 'Type : Séance', exact: true }).click();
  await page.waitForTimeout(400);
  await btn(page, 'Séance : aucune').click();
  await btn(page, 'Séance : Haut du corps', false).waitFor({ timeout: 10_000 }).catch(() => {});
  if ((await page.getByRole('button', { name: /^Séance : Haut du corps/ }).count()) !== 1) report(where.current, 'choix absent ou en double', '« Haut du corps » absent ou proposé deux fois (copie du jour) dans le choix de la séance');
  if (await page.getByRole('button', { name: /^Séance : Programme / }).count()) report(where.current, 'modèle archivé proposé', 'le modèle archivé est proposé dans le choix de la séance');
  await has(/^\d+ exercices?, environ /, 'dans le choix de la séance (résumé : exercices et durée)');
  await check(page, `${where.current} · choix de la séance`);
  await page.getByRole('button', { name: /^Séance : Haut du corps/ }).click();
  await page.waitForTimeout(300);
  // Le modèle choisi donne le titre et la catégorie Sport : plus de champ titre ni de ligne Catégorie.
  if (!(await btn(page, 'Séance : Haut du corps').count())) report(where.current, 'modèle non choisi', 'carte « Séance : Haut du corps » absente après le choix');
  if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'titre en double', 'le champ titre reste affiché une fois le modèle choisi');
  if ((await page.getByText('Haut du corps', { exact: true }).filter({ visible: true }).count()) > 1) report(where.current, 'nom en double', 'le nom du modèle est écrit deux fois dans la fiche');
  await has(/, Sport$/, 'sur la carte du modèle (catégorie)');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/feuille-nouveau-bloc-seance.png` });
  await page.keyboard.press('Escape');

  // l) Base vide : aucun modèle (message), bloc et étape introuvables.
  where.current = 'Séance · base vide';
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await gotoToday(page);
  await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
  await page.getByRole('button', { name: 'Type : Séance', exact: true }).click();
  await page.waitForTimeout(400);
  await btn(page, 'Séance : aucune').click();
  await page.waitForTimeout(400);
  await has('Gardée pour la refaire', 'sous « Nouvelle séance », sans aucune séance');
  if (!(await btn(page, 'Séance libre').count())) report(where.current, 'choix absent', '« Séance libre » non proposée sans modèle');
  await check(page, where.current);
  await page.keyboard.press('Escape');
  await page.goto(`${BASE}/seance?slot=inconnu`);
  await page.getByText('Bloc introuvable.').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Bloc introuvable. » absent'));
  await has('Il a peut-être été supprimé.', 'sous « Bloc introuvable. »');
  await page.goto(`${BASE}/meditation?habit=inconnue`);
  await page.getByText('Étape introuvable.').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Étape introuvable. » absent'));
  await check(page, where.current);
  await context.close();
}
