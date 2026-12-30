import { BASE, MORNING, OUT, VIEWPORTS, btn, check, fiche, gotoToday, openPlanMenu, pickLater, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * P3b : tuiles d'exercices (filtre, fiche d'un exercice, glisser) et séance libre, sans rien taper ; séance libre depuis l'onglet Séances (composée, faite, dans l'Historique, absente de
 * « Mes séances », puis « La garder pour la refaire ») et depuis la fiche d'une Séance, aujourd'hui et un autre jour.
 */
export async function librePass(browser) {
  const full = VIEWPORTS.petit;
  const context = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'P3b · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  const text = (t) => (typeof t === 'string' ? page.getByText(t, { exact: true }) : page.getByText(t)).filter({ visible: true });
  const has = (t, what) => text(t).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
  const tile = (name) => page.getByRole('button', { name: new RegExp(`^Ajouter ${name}, `) }).filter({ visible: true }).last();
  const tiles = () => page.getByRole('button', { name: /^Ajouter .+, .*\d/ }).filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  /** Le bouton du bas reste entier à l'écran, sans défiler, quelle que soit la longueur de la liste. */
  const atBottom = async (name) => {
    const box = await btn(page, name).boundingBox({ timeout: 15_000 }).catch(() => null);
    if (!box || box.y < 0 || box.y + box.height > full.height) report(where.current, 'bouton hors d’atteinte', `« ${name} » n’est pas entier à l’écran sans défiler`);
  };
  const shot = (name, fullPage = false) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage });

  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);

  // a) Tuiles : marque « déjà ajouté », filtre par type, toucher sans rien taper.
  where.current = 'P3b · tuiles';
  await page.goto(`${BASE}/seance-libre`);
  await tile('Pompes').click({ timeout: 60_000 });
  await has('AJOUTER UN EXERCICE', 'sous la liste d’une séance');
  await check(page, where.current);
  const all = await tiles();
  if (!all.some((l) => /^Ajouter Pompes, .*, déjà ajouté$/.test(l))) report(where.current, 'marque absente', `« Pompes » n’est pas marqué « déjà ajouté » (${all.join(' | ')})`);
  if (!(await text('✓').count())) report(where.current, 'marque absente', '✓ absent des tuiles déjà ajoutées');
  await btn(page, 'Type Push').click();
  await page.waitForTimeout(300);
  const push = await tiles();
  if (!push.length || push.length >= all.length || push.some((l) => /Squat|Footing|Gainage|Tractions/.test(l)) || !push.some((l) => /^Ajouter Pompes/.test(l))) report(where.current, 'filtre', `tuiles Push inattendues : ${push.join(' | ')}`);
  await tile('Pompes').click();
  await has('✓ 2', 'après avoir ajouté « Pompes » une 2e fois');
  if (!(await page.getByLabel('Déplacer l’exercice 2, Pompes', { exact: true }).count())) report(where.current, 'ajout', '« Pompes » n’est pas ajouté en fin de séance');
  if (await page.getByLabel('Nom de l’exercice 2').count()) report(where.current, 'saisie demandée', 'toucher une tuile ouvre la fiche de l’exercice');
  await check(page, `${where.current} · Push`);
  await shot('p3b-push');

  // b) Fiche d'un exercice : erreurs de saisie, modes, intervalles, puis glisser-déposer.
  where.current = 'P3b · fiche d’un exercice, erreurs';
  await btn(page, '+ Nouvel exercice').click();
  await page.getByLabel('Nom de l’exercice 3').waitFor({ timeout: 30_000 });
  await btn(page, 'OK').click();
  await page.waitForTimeout(400);
  await has('À compléter', 'sur un exercice sans nom');
  await btn(page, 'Commencer · 3 exercices').click();
  await has('Exercice 3 : donne-lui un nom.', 'pour un exercice sans nom');
  await page.getByLabel('Nom de l’exercice 3').fill('Dips');
  await btn(page, 'Mode Durée').click();
  await page.getByLabel('Durée par série de l’exercice 3').fill('abc');
  await btn(page, 'OK').click();
  await btn(page, 'Commencer · 3 exercices').click();
  // L'erreur s'affiche dans la feuille rouverte (sinon la feuille la recouvre).
  await page.getByRole('alert').filter({ hasText: 'durée par série invalide' }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'erreur cachée', 'l’erreur de l’exercice n’est pas affichée dans sa feuille'));
  await has('Exercice 3 : durée par série invalide (ex. 0:45 ou 45).', 'pour une durée illisible');
  await check(page, `${where.current} · feuille`);
  await shot('p3b-fiche-erreur');
  where.current = 'P3b · fiche d’un exercice, modes';
  await btn(page, 'Mode Distance').click();
  await has('DISTANCE (KM)', 'en mode distance');
  await btn(page, 'Mode Intervalles').click();
  await has('Échauffement', 'en mode intervalles');
  await btn(page, 'Fractionné 45/15 ×12').click();
  await page.waitForTimeout(400);
  await check(page, where.current);
  await shot('p3b-fiche-intervalles');
  await btn(page, 'Mode Durée').click();
  await page.getByLabel('Durée par série de l’exercice 3').fill('0:30');
  await btn(page, 'OK').click();
  await page.waitForTimeout(400);
  if (await page.getByRole('alert').filter({ visible: true }).count()) report(where.current, 'erreur restée', 'l’erreur reste affichée une fois l’exercice corrigé');
  // Appui long sur ≡ de l'exercice 3 puis glisser d'une ligne vers le haut ; le relâcher n'ouvre pas la feuille.
  where.current = 'P3b · glisser-déposer';
  const grip = page.getByLabel('Déplacer l’exercice 3, Dips', { exact: true });
  await grip.scrollIntoViewIfNeeded();
  const held = await grip.boundingBox();
  if (!held) report(where.current, 'poignée absente', '≡ de l’exercice 3 introuvable');
  else {
    const [x, y] = [held.x + held.width / 2, held.y + held.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(700); // durée de l'appui long
    for (let k = 1; k <= 8; k++) {
      await page.mouse.move(x, y - k * 9);
      await page.waitForTimeout(30);
    }
    await shot('p3b-souleve');
    await page.mouse.up();
    await page.getByLabel('Déplacer l’exercice 2, Dips', { exact: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'ordre inchangé', 'Dips n’est pas monté d’un cran après le glisser'));
    if (await page.getByLabel('Nom de l’exercice 2').count()) report(where.current, 'toucher au relâcher', 'relâcher le glisser a ouvert la feuille de l’exercice');
  }
  await check(page, where.current);

  // c) Séance libre depuis l'onglet Séances.
  where.current = 'P3b · séance libre';
  await page.goto(`${BASE}/seances`);
  await btn(page, /^Composer une séance( libre)?$/, false).waitFor({ timeout: 60_000 });
  await check(page, `${where.current} · onglet`);
  await btn(page, /^Composer une séance( libre)?$/, false).scrollIntoViewIfNeeded();
  await shot('p3b-onglet');
  await btn(page, /^Composer une séance( libre)?$/, false).click();
  await has('Touche les exercices à faire : ils s’ajoutent ici avec leurs derniers réglages.', 'sur une séance libre vide');
  if ((await btn(page, 'Commencer').getAttribute('aria-disabled')) !== 'true') report(where.current, 'bouton actif', '« Commencer » n’est pas grisé sans exercice');
  await atBottom('Commencer');
  await check(page, `${where.current} · vide`);
  await shot('p3b-libre-vide');
  await tile('Pompes').click();
  await tile('Tractions').click();
  await atBottom('Commencer · 2 exercices');
  await check(page, `${where.current} · composée`);
  await shot('p3b-libre');
  // Lot 65b2 : la flèche demande avant de perdre les exercices choisis.
  await btn(page, 'Retour').click();
  await has('Abandonner cette séance\u00a0?', 'en quittant des exercices choisis');
  await page.waitForTimeout(400);
  await check(page, `${where.current} · abandonner`);
  await shot('p3b-abandonner');
  await btn(page, 'Continuer').click();
  await atBottom('Commencer · 2 exercices');
  await btn(page, 'Retour').click();
  await btn(page, 'Abandonner').click();
  await btn(page, /^Composer une séance( libre)?$/, false).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'retour absent', '« Abandonner » ne revient pas à Séances'));
  // Retour sans commencer : aucun bloc vide laissé derrière.
  await page.goto(`${BASE}/historique`);
  await text(/^\d+ séances? faites?$/).first().waitFor({ timeout: 60_000 });
  if (await btn(page, /Séance libre/, false).count()) report(where.current, 'bloc de trop', 'une séance libre quittée sans commencer est dans l’Historique');
  await page.goto(`${BASE}/seances`);
  await btn(page, /^Composer une séance( libre)?$/, false).click();
  await tile('Tractions').waitFor({ timeout: 30_000 });
  await tile('Tractions').click();
  await btn(page, 'Commencer · 1 exercice').click();
  const validate = page.getByRole('button', { name: 'Valider la série' }).filter({ visible: true }).first();
  await validate.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'séance non ouverte', '« Commencer » n’ouvre pas la séance'));
  await has(/^Séance libre/, 'en tête de la séance');
  await check(page, `${where.current} · en cours`);

  // d) Modifier la séance libre : pas de nom, un seul bouton.
  where.current = 'P3b · modifier la séance libre';
  await (await openPlanMenu(page, 'Options de la séance', 'Modifier la séance')).click();
  await atBottom('Reprendre la séance');
  if (await page.getByLabel('Nom de la séance').filter({ visible: true }).count()) report(where.current, 'champ de trop', 'un nom est demandé pour une séance libre');
  await page.getByRole('button', { name: /^Tractions, / }).filter({ visible: true }).last().click();
  const sets = page.getByLabel('Séries', { exact: true }).filter({ visible: true }).last();
  await sets.fill('1');
  await sets.press('Enter');
  await page.waitForTimeout(400);
  await check(page, where.current);
  await shot('p3b-modifier');
  // Rien à demander : elle n'a pas de prochaine fois.
  await btn(page, 'Reprendre la séance').click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 1 sur 1$/, 'après la modification');
  await validate.click();

  // e) Fin : « La garder pour la refaire », nom vide refusé, « Enregistrer » au-dessus du clavier simulé, séance ajoutée à la liste.
  where.current = 'P3b · garder pour la refaire';
  await has('Séance libre, faite', 'après la dernière série');
  await check(page, `${where.current} · ligne`);
  await shot('p3b-fin', true);
  await page.goto(`${BASE}/mes-seances`);
  await page.getByRole('button', { name: /^Haut du corps, / }).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
  if (await text('Séance libre').count()) report(where.current, 'séance de trop', 'la séance libre est listée dans « Mes séances »');
  await page.goBack();
  await has('Séance libre, faite', 'en revenant à la séance');
  await btn(page, 'La garder pour la refaire').click();
  const name = page.getByLabel('Haut du corps', { exact: true }).filter({ visible: true });
  await name.waitFor();
  await name.fill('  ');
  if (await btn(page, 'Enregistrer').isEnabled()) report(where.current, 'nom vide', '« Enregistrer » est actif sans nom');
  const kb = Math.round(full.height * 0.55);
  await page.setViewportSize({ width: full.width, height: kb });
  await name.fill('Tirage d’été');
  await page.waitForTimeout(500);
  const box = await btn(page, 'Enregistrer').boundingBox();
  if (!box || box.y < 0 || box.y + box.height > kb) report(where.current, 'bouton sous le clavier', `« Enregistrer » est caché par le clavier simulé (${kb} px visibles)`);
  await check(page, `${where.current} · nom`);
  await shot('p3b-garder');
  await btn(page, 'Enregistrer').click();
  await page.setViewportSize(full);
  await has('Tirage d’été, faite', 'après « Enregistrer »');
  await has('Gardée. Elle est dans « Mes séances ».', 'après « Enregistrer »');
  if (await btn(page, 'La garder pour la refaire').count()) report(where.current, 'ligne en trop', 'une séance déjà gardée est encore proposée');
  await check(page, `${where.current} · gardé`);
  await btn(page, 'Terminer').click();
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/mes-seances`);
  await btn(page, /^Tirage d’été, /, false).waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'séance absente', '« Tirage d’été » absente de « Mes séances »'));

  // f) Séance libre depuis la fiche d'une Séance : aujourd'hui, elle démarre et compte dans l'Historique.
  const freeFromSheet = async (days) => {
    await gotoToday(page);
    await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
    await btn(page, 'Type : Séance').click();
    await page.waitForTimeout(300);
    if (days) {
      await page.getByRole('button', { name: /^Quand : / }).filter({ visible: true }).last().click();
      await pickLater(page, days);
      await fiche(page).click();
    }
    await btn(page, 'Séance : aucune').click();
    await btn(page, 'Séance libre').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    await check(page, `${where.current} · fiche`);
    if (!days) await shot('p3b-fiche');
    await btn(page, 'Séance libre').click();
    await tile('Squat').waitFor({ timeout: 30_000 });
    await btn(page, 'Type Cardio').click();
    await btn(page, 'Type Legs').click();
    await tile('Squat').click();
  };
  where.current = 'P3b · depuis la fiche, autre jour';
  await freeFromSheet(2);
  await atBottom('Enregistrer · 1 exercice');
  await check(page, where.current);
  await btn(page, 'Enregistrer · 1 exercice').click();
  await page.waitForTimeout(1200);
  await page.goto(`${BASE}/?w=1&day=2026-11-27`);
  const block = page.getByText('Séance libre', { exact: true }).filter({ visible: true }).first();
  await block.waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'bloc absent', 'la séance libre n’est pas dans le planning du 27 nov.'));
  await block.click();
  await btn(page, 'Faire maintenant').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'écran absent', 'la séance libre d’un autre jour ne s’ouvre pas'));
  await has('Squat', 'dans la préparation de la séance');
  await page.waitForTimeout(400);
  await check(page, `${where.current} · bloc`);
  await shot('p3b-bloc');

  where.current = 'P3b · depuis la fiche, aujourd’hui';
  await freeFromSheet(0);
  await btn(page, 'Commencer · 1 exercice').click();
  await validate.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'séance non ouverte', '« Commencer » n’ouvre pas la séance'));
  await check(page, `${where.current} · en cours`);
  await validate.click();
  await btn(page, 'Passer le repos').click();
  await page.clock.setFixedTime(new Date('2026-11-25T08:02:00')); // sinon la 2e série est prise pour un double toucher
  await validate.click();
  await has('Séance libre, faite', 'après les deux séries de Squat');
  await btn(page, 'Terminer').click();
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/historique`);
  await btn(page, /^Mercredi 25 novembre, Séance libre/, false).waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'séance absente', 'la séance libre finie n’est pas dans l’Historique'));
  await check(page, `${where.current} · Historique`);
  await shot('p3b-historique');
  await context.close();

  // g) Base vide : ni pastille ni tuile, textes d'aide ; un type sans exercice.
  const empty = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'light' });
  const p2 = await empty.newPage();
  where.current = 'P3b · base vide';
  watchConsole(p2, where);
  await p2.goto(`${BASE}/?seed=empty`);
  await waitReady(p2);
  await p2.goto(`${BASE}/seance-libre`);
  const seen = (t) => p2.getByText(t, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent`));
  await seen('Aucun exercice pour l’instant : crée le premier, il aura ensuite sa tuile ici.');
  if (await p2.getByRole('button', { name: 'Tous les types' }).count()) report(where.current, 'pastilles de trop', 'pastilles affichées sans exercice');
  await check(p2, where.current);
  await btn(p2, '+ Nouvel exercice').click();
  await p2.getByLabel('Nom de l’exercice 1').fill('Mal-de-tête');
  await btn(p2, 'Type de l’exercice : Cardio').click();
  await p2.waitForTimeout(400);
  await check(p2, `${where.current} · nouvel exercice`);
  await p2.screenshot({ path: `${OUT}/p3b-nouvel-exercice.png` });
  await btn(p2, 'OK').click();
  await btn(p2, 'Commencer · 1 exercice').click();
  await p2.getByRole('button', { name: 'Valider la série' }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'séance non ouverte', 'le premier exercice créé ne lance pas la séance'));
  await p2.goto(`${BASE}/seance-libre`);
  await btn(p2, 'Type Cardio').click({ timeout: 60_000 });
  await p2.getByRole('button', { name: /^Ajouter Mal-de-tête, / }).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'type perdu', '« Mal-de-tête » n’est pas dans les tuiles Cardio'));
  await btn(p2, 'Type Push').click();
  await seen('Aucun exercice de type Push. Le type se choisit dans Mes exercices.');
  await check(p2, `${where.current} · type vide`);
  await p2.screenshot({ path: `${OUT}/p3b-type-vide.png` });
  await empty.close();
}
