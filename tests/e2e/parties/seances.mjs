import { BASE, MORNING, OUT, VIEWPORTS, btn, check, longPress, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Onglet Séances sur la base extrême (mercredi 25 nov. 2026) : plusieurs séances aujourd'hui, un programme à venir,
 * séance faite à corriger, tuiles et préréglages, Programmes, Modèles, Historique ; puis base vide.
 */
export async function seancesPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Séances · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  const visible = (text) => (typeof text === 'string' ? page.getByText(text, { exact: true }) : page.getByText(text)).filter({ visible: true });
  const expect = async (text, what) => {
    if (!(await visible(text).count())) report(where.current, 'texte absent', `« ${text} » absent ${what}`);
  };
  const open = async () => {
    await page.goto(`${BASE}/seances`);
    await visible(/en 30 jours$/).first().waitFor({ timeout: 120_000 });
    await page.waitForTimeout(400);
  };

  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await open();

  // a) Aujourd'hui (mercredi) : la première séance à faire, les autres du jour dessous, le programme à venir, tuiles.
  where.current = 'Séances · aujourd’hui';
  await btn(page, /^Commencer Séance /, false).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'bouton absent', '« Commencer » absent alors qu’une séance est prévue aujourd’hui'));
  for (const t of ['Stretching', 'Méditation', 'Fractionné', 'Composer une séance', 'Programme', 'commence lundi']) await expect(t, 'de l’onglet Séances');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seances-aujourdhui.png`, fullPage: true });

  // b2) « Modifier » une séance faite (S2b) : erreur lisible, série corrigée, ajoutée, retirée, durée, ressenti, note.
  where.current = 'Séances · modifier une séance faite';
  const editBtn = page.getByRole('button', { name: 'Modifier la séance faite Séance course et force' }).filter({ visible: true }).first();
  // Lundi 23 : au jour 27 du relief ; deux séances ce jour-là, « course et force » à 18:00 est la première.
  await page.mouse.click(((16 + (27 - 0.15) * 11.4) * VIEWPORTS.petit.width) / 400, 104 + 185);
  await visible('Lundi 23 novembre, arrêtée à 1 série sur 4').first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance non choisie', 'toucher le relief ne montre pas la séance de lundi'));
  await visible('Squat').first().waitFor({ timeout: 10_000 }).catch(() => {}); // le détail attend l'arrêt du doigt
  await expect('Squat', 'du détail de la séance faite');
  await expect(/^1 × 8 à \d+(,\d+)? kg$/, 'des séries faites (« 1 × 8 à 70 kg »)');
  await editBtn.click();
  await visible('Modifier la séance').first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'fenêtre absente', '« Modifier » n’ouvre pas la correction de la séance'));
  await check(page, where.current);
  await page.waitForTimeout(600); // fin de l'animation de la fenêtre
  await page.screenshot({ path: `${OUT}/seances-modifier.png`, fullPage: true });
  const squatValue = page.getByLabel('Squat, série 1 : répétitions', { exact: true });
  await squatValue.fill('abc');
  await page.getByRole('button', { name: 'Enregistrer les corrections' }).click();
  await expect('Squat, série 1 : nombre de répétitions invalide.', 'pour une série illisible');
  await squatValue.fill('6');
  await page.getByLabel('Squat, série 1 : charge en kg', { exact: true }).fill('72,5');
  await page.getByRole('button', { name: 'Ajouter une série à Squat' }).click();
  if ((await page.getByLabel('Squat, série 2 : répétitions', { exact: true }).inputValue().catch(() => '')) !== '6') report(where.current, 'série non recopiée', 'la série ajoutée ne recopie pas la précédente');
  await page.getByLabel('Durée de la séance', { exact: true }).fill('50');
  await page.getByRole('button', { name: 'Ressenti 8 sur 10' }).click();
  await page.getByLabel('Note de séance', { exact: true }).fill('Corrigé après coup');
  await check(page, `${where.current} · saisie`);
  await page.getByRole('button', { name: 'Enregistrer les corrections' }).click();
  await visible('2 × 6 à 72,5 kg').first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'correction absente', '« 2 × 6 à 72,5 kg » absent de la carte après correction'));
  await expect('50 min · ressenti 8/10', 'de la carte après correction');
  await expect('Corrigé après coup', 'de la carte après correction (note)');
  await expect('Note de séance', 'du détail d’une séance faite avec note');
  await editBtn.click();
  await page.getByRole('button', { name: 'Retirer la série 2 de Squat' }).click();
  if (await page.getByLabel('Squat, série 2 : répétitions', { exact: true }).count()) report(where.current, 'série non retirée', '« × » ne retire pas la série');
  await page.getByRole('button', { name: 'Enregistrer les corrections' }).click();
  await visible('1 × 6 à 72,5 kg').first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'série non retirée', 'la carte ne montre pas « 1 × 6 à 72,5 kg » après avoir retiré une série'));
  await check(page, where.current);

  // f) Tuile « Stretching » : le minuteur d'intervalles s'ouvre.
  where.current = 'Séances · tuile';
  await page.getByRole('button', { name: /^Lancer Stretching/ }).click();
  await page.waitForURL(/\/intervalles/, { timeout: 30_000 }).catch(() => report(where.current, 'tuile', '« Stretching » n’ouvre pas le minuteur d’intervalles'));
  await page.waitForTimeout(600);
  await visible(/Stretching · 8 postures × 45 s/).first().waitFor({ timeout: 30_000 }).catch(() => {});
  await expect(/Stretching · 8 postures × 45 s/, 'du minuteur lancé par la tuile (préréglage par défaut)');
  await check(page, where.current);

  // f0) Appui long sur une tuile (S3) : panneau des préréglages, sans lancer la tuile au relâcher.
  where.current = 'Séances · panneau de tuile';
  await open();
  const medTile = page.getByRole('button', { name: /^Lancer Méditation, / }).filter({ visible: true });
  await longPress(page, medTile);
  if (!page.url().includes('/seances')) report(where.current, 'toucher au relâcher', `relâcher l’appui long sur la tuile l’a lancée : ${page.url()}`);
  for (const t of ['Respiration 4-7-8', 'par défaut', 'HABITUDE LIÉE', 'Lier à l’habitude « Méditation » ?', 'La durée faite est enregistrée même sans habitude liée.', 'Rétablir les préréglages d’origine'])
    await expect(t, 'du panneau de la tuile Méditation');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seances-tuile-panneau.png`, fullPage: true });
  await page.getByRole('button', { name: 'Lier à l’habitude Méditation' }).click();
  await expect('« Méditation » est cochée quand tu finis une pratique de cette tuile.', 'après « Lier »');
  // Appui long sur une ligne : par défaut, puis supprimer ; le relâcher ne lance rien.
  await longPress(page, page.getByRole('button', { name: /^Lancer 5 min, / }));
  if (!page.url().includes('/seances')) report(where.current, 'toucher au relâcher', 'relâcher l’appui long sur une ligne l’a lancée');
  await page.getByRole('button', { name: 'Définir 5 min par défaut' }).click();
  await page.waitForTimeout(300);
  if (!(await page.getByRole('button', { name: 'Lancer 5 min, 5 min, par défaut' }).count())) report(where.current, 'défaut inchangé', '« 5 min » n’est pas devenu le préréglage par défaut');
  await longPress(page, page.getByRole('button', { name: /^Lancer 20 min, / }));
  await page.getByRole('button', { name: 'Supprimer le préréglage 20 min' }).click();
  await page.waitForTimeout(300);
  if (await page.getByRole('button', { name: /^Lancer 20 min, / }).count()) report(where.current, 'préréglage non supprimé', '« 20 min » est encore listé après « Supprimer »');
  await check(page, `${where.current} · actions`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  if (!(await page.getByRole('button', { name: 'Lancer Méditation, 5 min' }).filter({ visible: true }).count())) report(where.current, 'tuile non mise à jour', 'la tuile ne montre pas le nouveau préréglage par défaut (5 min)');
  // Rétablir : les préréglages d'origine reviennent, l'habitude liée reste.
  await longPress(page, medTile);
  await page.getByRole('button', { name: 'Rétablir les préréglages d’origine' }).click();
  await expect('Les préréglages de cette tuile reviennent à ceux d’origine. L’habitude liée et ce qui est déjà fait restent.', 'avant de rétablir');
  await page.getByRole('button', { name: 'Rétablir', exact: true }).click();
  await page.waitForTimeout(300);
  if (!(await page.getByRole('button', { name: 'Lancer 10 min, 10 min, par défaut' }).count()) || !(await page.getByRole('button', { name: /^Lancer 20 min, / }).count()))
    report(where.current, 'non rétabli', 'les préréglages d’origine ne sont pas revenus');
  await expect('« Méditation » est cochée quand tu finis une pratique de cette tuile.', 'après « Rétablir » (habitude gardée)');
  // S3b : « + Nouveau préréglage » (minuteur simple), puis « Modifier » en séquence.
  where.current = 'Séances · nouveau préréglage';
  await page.getByRole('button', { name: 'Nouveau préréglage Méditation' }).click();
  await expect('Nouveau préréglage', 'du titre de l’éditeur');
  for (const t of ['Minuteur', 'Séquence', 'Respiration']) await expect(t, 'du choix minuteur / séquence / respiration');
  await check(page, where.current);
  await page.getByRole('button', { name: 'Enregistrer le préréglage' }).click();
  await expect('Donne un nom au préréglage.', 'après « Enregistrer » sans nom');
  await page.getByLabel('Nom du préréglage').fill('Soir-Été 15');
  await page.getByLabel('Durée en minutes du préréglage').fill('15');
  await page.getByRole('button', { name: 'Enregistrer le préréglage' }).click();
  await page.waitForTimeout(300);
  if (!(await page.getByRole('button', { name: 'Lancer Soir-Été 15, 15 min' }).count())) report(where.current, 'préréglage absent', '« Soir-Été 15 » (15 min) n’apparaît pas dans le panneau après « Enregistrer »');
  where.current = 'Séances · modifier un préréglage';
  await longPress(page, page.getByRole('button', { name: /^Lancer Soir-Été 15, / }));
  if (!page.url().includes('/seances')) report(where.current, 'toucher au relâcher', 'relâcher l’appui long sur le nouveau préréglage l’a lancé');
  await page.getByRole('button', { name: 'Modifier le préréglage Soir-Été 15' }).click();
  await page.getByLabel('Nom du préréglage').waitFor({ timeout: 10_000 }).catch(() => {}); // le menu se ferme d'abord
  await expect('Modifier le préréglage', 'du titre de l’éditeur');
  await page.getByRole('button', { name: 'Séquence', exact: true }).click();
  await expect('Groupe 1', 'de l’éditeur de séquence');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seances-tuile-editeur.png`, fullPage: true });
  await page.getByLabel('Répétitions du groupe 1').fill('3');
  await page.getByRole('button', { name: 'Enregistrer le préréglage' }).click();
  await page.waitForTimeout(300);
  if (!(await page.getByRole('button', { name: 'Lancer Soir-Été 15, 3 min' }).count())) report(where.current, 'préréglage non modifié', '« Soir-Été 15 » ne dure pas 3 min après la modification en séquence');
  await check(page, `${where.current} · panneau`);
  // Lot 21 : créer un préréglage de respiration (cycles et secondes de chaque phase), qui s'ouvre en mode Respiration.
  where.current = 'Séances · préréglage de respiration';
  await page.getByRole('button', { name: 'Nouveau préréglage Méditation' }).click();
  await page.getByRole('button', { name: 'Respiration', exact: true }).click();
  for (const t of ['CYCLES', 'INSPIRE (S)', 'BLOQUE, PLEIN (S)', 'EXPIRE (S)', 'BLOQUE, VIDE (S)', 'Bloque à 0 : pas de pause. Un soleil guide la respiration, sans son ni vibration.'])
    await expect(t, 'de l’éditeur de respiration');
  await check(page, where.current);
  // « Enregistrer » toujours en haut de la feuille (vu au lot 21 : bas de la feuille hors d'atteinte sur le téléphone).
  const saveBox = await page.getByRole('button', { name: 'Enregistrer le préréglage' }).filter({ visible: true }).boundingBox();
  if (!saveBox || saveBox.y > page.viewportSize().height / 3) report(where.current, 'Enregistrer hors d’atteinte', `« Enregistrer » n’est pas en haut de l’éditeur de préréglage (y = ${saveBox?.y ?? 'absent'})`);
  await page.screenshot({ path: `${OUT}/seances-tuile-respiration.png`, fullPage: true });
  await page.getByLabel('Nom du préréglage').fill('Cohérence-Été 5-5');
  await page.getByLabel('Secondes pour inspirer').fill('0');
  await page.getByRole('button', { name: 'Enregistrer le préréglage' }).click();
  await expect('Inspire : entre 1 et 60 secondes.', 'après « Enregistrer » avec une inspiration à 0');
  await page.getByLabel('Nombre de cycles').fill('20');
  await page.getByLabel('Secondes pour inspirer').fill('5');
  await page.getByLabel('Secondes à bloquer poumons pleins').fill('0');
  await page.getByLabel('Secondes pour expirer').fill('5');
  await page.getByLabel('Secondes à bloquer poumons vides').fill('');
  await page.getByRole('button', { name: 'Enregistrer le préréglage' }).click();
  await page.waitForTimeout(300);
  if (!(await page.getByRole('button', { name: 'Lancer Cohérence-Été 5-5, 3 min' }).count())) report(where.current, 'préréglage absent', '« Cohérence-Été 5-5 » (3 min) n’apparaît pas dans le panneau après « Enregistrer »');
  await check(page, `${where.current} · panneau`);
  where.current = 'Séances · panneau de tuile';
  // Lot 21 : toucher « Carré 4-4-4-4 » : lancé une fois en mode Respiration (cercle, phase, points, cycles ;
  // ni gros décompte ni bouton « Passer » du mode Intervalles), enregistré par « Terminer », visible dans l'Analyse.
  const at = (ms) => page.clock.setFixedTime(new Date(new Date(MORNING).getTime() + ms));
  await at(0);
  await page.getByRole('button', { name: /^Lancer Carré 4-4-4-4, / }).click();
  await page.waitForURL(/\/respiration/, { timeout: 30_000 }).catch(() => report(where.current, 'non lancé', 'toucher « Carré 4-4-4-4 » n’ouvre pas le mode Respiration'));
  await visible('Installe-toi').first().waitFor({ timeout: 30_000 }).catch(() => {});
  await expect('Carré 4-4-4-4', 'du titre du mode Respiration');
  await expect('Installe-toi', 'avant la première inspiration');
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'non démarré', 'la respiration ne démarre pas après 3 s'));
  const circle = async () => (await page.getByLabel(/^Soleil de respiration, /).first().getAttribute('aria-label')) ?? '';
  const breathStep = async (ms, phase, extra, size, label) => {
    await at(ms);
    await page.waitForTimeout(400);
    await expect(phase, label);
    await expect(extra, label);
    const c = await circle();
    if (size && !c.endsWith(size)) report(where.current, 'cercle', `${label} : cercle à « ${c} », attendu ${size}`);
  };
  await breathStep(1_000, 'Inspire', 'Cycle 1 / 10 · ≈ 3 min', '', 'à l’inspiration');
  await check(page, `${where.current} · respiration`);
  await page.screenshot({ path: `${OUT}/respiration.png`, fullPage: true });
  await breathStep(5_000, 'Bloque', 'Cycle 1 / 10 · ≈ 3 min', '100 %', 'à la rétention poumons pleins');
  if (!(await page.getByLabel('Seconde 2 sur 4').filter({ visible: true }).count())) report(where.current, 'points', 'les points des secondes ne montrent pas « Seconde 2 sur 4 » à la 2ᵉ seconde de la rétention');
  await breathStep(13_000, 'Bloque', 'Cycle 1 / 10 · ≈ 3 min', '35 %', 'à la rétention poumons vides');
  await breathStep(17_000, 'Inspire', 'Cycle 2 / 10 · ≈ 3 min', '', 'au deuxième cycle');
  // Lot 44c : le soleil dessiné (pas seulement son libellé) suit la phase ; pause : il ne bouge plus. Pas de barre d'onglets.
  const drawn = () =>
    page
      .getByLabel(/^Soleil de respiration, /)
      .filter({ visible: true })
      .first()
      .evaluate((e) => new DOMMatrix(getComputedStyle(e.firstElementChild).transform).a);
  await breathStep(21_000, 'Bloque', 'Cycle 2 / 10 · ≈ 3 min', '100 %', 'à la rétention poumons pleins du deuxième cycle');
  if (Math.abs((await drawn()) - 1) > 0.01) report(where.current, 'soleil', `poumons pleins : soleil dessiné à ${await drawn()}, attendu 1`);
  await page.screenshot({ path: `${OUT}/respiration-plein.png`, fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) report(where.current, 'halo', 'le halo du soleil élargit la page : il doit être coupé au bord de l’écran');
  await breathStep(29_000, 'Bloque', 'Cycle 2 / 10 · ≈ 3 min', '35 %', 'à la rétention poumons vides du deuxième cycle');
  if (Math.abs((await drawn()) - 0.35) > 0.01) report(where.current, 'soleil', `poumons vides : soleil dessiné à ${await drawn()}, attendu 0,35`);
  await breathStep(33_000, 'Inspire', 'Cycle 3 / 10 · ≈ 3 min', '', 'au troisième cycle');
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  await expect('EN PAUSE', 'après « Mettre en pause »');
  await page.waitForTimeout(300);
  const still = await drawn();
  await page.waitForTimeout(700);
  if (Math.abs((await drawn()) - still) > 0.001) report(where.current, 'pause', `le soleil bouge pendant la pause : ${still} puis ${await drawn()}`);
  await check(page, `${where.current} · respiration en pause`);
  await page.screenshot({ path: `${OUT}/respiration-pause.png`, fullPage: true });
  await page.getByRole('button', { name: 'Reprendre' }).click();
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 10_000 });
  if (await page.getByRole('tab').filter({ visible: true }).count()) report(where.current, 'barre d’onglets', 'la barre d’onglets est visible pendant la respiration');
  for (const t of [/^\d+:\d\d$/, 'Passer', 'Arrêter'])
    if (await visible(t).count()) report(where.current, 'mode Intervalles', `« ${t} » affiché en mode Respiration`);
  await at(65_000);
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await page.waitForURL(/\/seances/, { timeout: 30_000 }).catch(() => report(where.current, 'retour absent', '« Terminer » ne revient pas à l’onglet Séances'));
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/analyse-sport`);
  await visible('PRATIQUES CHRONOMÉTRÉES').first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'pratique absente', '« PRATIQUES CHRONOMÉTRÉES » absent de l’Analyse après une pratique lancée par une tuile'));
  await expect('Méditation', 'des pratiques de l’Analyse (nom de l’habitude liée)');
  await check(page, `${where.current} · Analyse`);
  // Le défaut n'a pas changé : la tuile lance toujours « 10 min ».
  await open();
  if (!(await page.getByRole('button', { name: 'Lancer Méditation, 10 min' }).filter({ visible: true }).count())) report(where.current, 'défaut changé', 'lancer une ligne du panneau a changé le préréglage par défaut');

  // f2) Programme ouvre la semaine, puis les programmes, où sont Modèles et Exercices.
  where.current = 'Séances · liens';
  await open();
  await btn(page, 'Programme, commence lundi').click();
  // Lot 57a : la semaine 1 d'un programme pas encore commencé ; « ··· » mène à la liste, jusqu'au lot 57e.
  await visible(/^Semaine 1 sur \d+$/).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'écran absent', '« Programme » n’ouvre pas la semaine 1 d’un programme qui commence lundi'));
  await page.waitForTimeout(500);
  await check(page, `${where.current} · semaine`);
  await page.screenshot({ path: `${OUT}/seances-programme-a-venir.png` });
  await btn(page, 'Options du programme').click();
  await btn(page, 'Tous les programmes').click();
  await page.getByRole('button', { name: 'Importer un programme' }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'écran absent', 'Programme n’ouvre pas la liste des programmes'));
  await expect(/^Programme importé /, 'de l’écran Programmes');
  await check(page, `${where.current} · Programmes`);
  await btn(page, /^Modèles, \d+$/, false).click();
  await page.getByRole('button', { name: 'Modifier le modèle Haut du corps' }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'écran absent', 'Modèles n’ouvre pas la liste des modèles'));
  await check(page, `${where.current} · Modèles`);
  where.current = 'Séances · historique';
  await open();
  await page.getByRole('button', { name: /^Historique, / }).click();
  await visible(/^\d+ séances? faites?$/).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'écran absent', 'Historique ne s’ouvre pas'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seances-historique.png`, fullPage: true });
  // La séance du soir de lundi (faite, seed) : toucher la ligne ouvre la même carte (FAITE, détail des exercices).
  await page.getByRole('button', { name: /^lun\. 23 nov\., Séance du soir/ }).first().click();
  await visible(/^LUN\. 23 · 22:15 · FAITE$/).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'carte absente', 'toucher une séance de l’historique n’ouvre pas sa carte'));
  await expect('Tractions', 'de la carte ouverte depuis l’historique');
  await check(page, `${where.current} · carte`);
  // Séance cochée sans chrono (lundi soir) : « Modifier » depuis l'historique, « Aucune série notée ».
  await page.getByRole('button', { name: 'Modifier la séance faite Séance du soir' }).click();
  await visible('Aucune série notée.').first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', '« Aucune série notée. » absent de la correction d’une séance sans séries'));
  await check(page, `${where.current} · modifier`);
  await page.getByRole('button', { name: 'Ajouter une série à Tractions' }).click();
  await page.getByRole('button', { name: 'Enregistrer les corrections' }).click();
  await page.waitForTimeout(800);
  if (!(await page.getByRole('button', { name: /^lun\. 23 nov\., Séance du soir/ }).filter({ visible: true }).count())) report(where.current, 'liste perdue', 'la liste de l’historique n’est plus affichée après une correction');
  await page.goto(`${BASE}/reglages`);
  await page.getByText('Réglages', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
  if (await page.getByRole('button', { name: 'Importer un programme' }).filter({ visible: true }).count()) report('Réglages', 'rubrique en trop', 'Réglages montre encore les programmes (déplacés dans Séances)');

  // g) Base vide : une plaine, « Composer », rien à refaire.
  where.current = 'Séances · base vide';
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await open();
  for (const t of ['aucune séance en 30 jours', 'Séance libre', 'Aucun programme en cours', 'Composer', 'Lancer un programme', 'rien encore']) await expect(t, 'sans aucune séance');
  if (await visible('Refaire la dernière').count()) report(where.current, 'ligne en trop', '« Refaire la dernière » sans aucune séance faite');
  await page.mouse.click(60, 104 + 185); // aucune séance où aller : rien ne change
  await page.waitForTimeout(300);
  await expect('Composer', 'après un toucher sur la plaine');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seances-vide.png`, fullPage: true });
  await page.goto(`${BASE}/historique`);
  await visible('0 séance faite').first().waitFor({ timeout: 30_000 }).catch(() => {});
  for (const t of ['0 séance faite', 'Aucune séance faite pour l’instant. Elles s’ajoutent ici à la fin de chaque séance.']) await expect(t, 'de l’historique vide');
  await page.goto(`${BASE}/programmes`);
  await visible('Importer un programme').first().waitFor({ timeout: 30_000 }).catch(() => {});
  await expect('Un programme de plusieurs semaines (en JSON) remplit le planning de ses séances.', 'des programmes vides');
  await check(page, `${where.current} · programmes`);
  // Lot 39 : l'écran d'import ne cite plus de fichier du dépôt.
  await page.goto(`${BASE}/import-programme`);
  await page.getByLabel('Texte du programme').waitFor({ timeout: 60_000 });
  await expect('Colle ici le programme préparé par Claude, au format JSON.', 'de l’écran d’import');
  if (await page.getByText(/docs\/|\.md/).count()) report(where.current, 'texte technique', 'l’écran d’import cite un fichier du dépôt');
  await context.close();
}
