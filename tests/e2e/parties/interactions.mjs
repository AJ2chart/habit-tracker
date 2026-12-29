import { BASE, MORNING, NIGHT, OUT, VIEWPORTS, btn, check, editTask, closeCheckIn, closeJournal, closePanel, gotoToday, longPress, openCheckInEdit, openTile, report, setUntimed, taskField, waitReady, watchConsole, yellowButtons } from '../outils.mjs';

/** Fiche d'un bloc (lot 15) : ouvre la ligne d'un réglage puis choisit une valeur (« Répétition » › « Chaque jour »). */
async function pickSetting(page, row, value) {
  await page.getByRole('button', { name: new RegExp(`^${row} : `) }).filter({ visible: true }).last().click();
  await btn(page, `${row} : ${value}`).click();
  await page.waitForTimeout(250);
}

// ——— Interactions minutées (règle 9 : aussi sur appareil ralenti ×6) ———
export async function timedPass(browser, slow) {
  const tag = slow ? 'ralenti ×6' : 'normal';
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const page = await context.newPage();
  const where = { current: `interactions ${tag}` };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await page.goto(`${BASE}/`);
  await waitReady(page);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  if (slow) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  }

  // a) Roues du coucher : visibles tout de suite, sans −/+ ni clavier ; la valeur touchée est choisie, minuit suit 23 h.
  where.current = `interactions ${tag} · roue d'heure`;
  await openCheckInEdit(page);
  const wheel = (v) => page.getByRole('button', { name: `Coucher, ${v}`, exact: true });
  const on = async (v) => (await wheel(v).getAttribute('aria-selected')) === 'true';
  const pick = async (v) => {
    await wheel(v).click();
    await page.waitForTimeout(500);
    if (!(await on(v))) report(where.current, 'roue sans effet', `« ${v} » touché mais pas choisi`);
  };
  if (await page.getByRole('button', { name: /15 minutes plus/ }).count()) report(where.current, 'ancien réglage', 'les − / + de l’ancien réglage d’heure sont encore là');
  await pick('heure 22');
  await pick('minutes 30');
  if (!(await on('heure 22'))) report(where.current, 'heure changée', 'choisir les minutes a changé l’heure');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/roue-heure-${slow ? 'ralenti' : 'normal'}.png` });
  await pick('heure 23');
  await pick('heure 00');
  const [y23, y00] = [await wheel('heure 23').boundingBox(), await wheel('heure 00').boundingBox()];
  if (!y23 || !y00 || Math.round(y00.y - y23.y) !== 36) report(where.current, 'minuit loin', '00 ne suit pas 23 dans la roue du coucher');
  // Cartes d'énergie : même hauteur, batteries alignées, libellé entier (« Moyenne » au petit écran).
  const cards = [];
  for (const l of ['vide', 'basse', 'moyenne', 'bonne', 'pleine'])
    cards.push(await page.getByRole('button', { name: `Énergie ${l}`, exact: true }).first().evaluate((e) => ({ h: Math.round(e.getBoundingClientRect().height), icon: Math.round(e.firstElementChild.getBoundingClientRect().top) })));
  if (new Set(cards.map((q) => q.h)).size > 1 || new Set(cards.map((q) => q.icon)).size > 1)
    report(where.current, 'cartes désalignées', `hauteurs ${cards.map((q) => q.h).join('/')}, batteries à ${cards.map((q) => q.icon).join('/')}`);

  // b) Ce matin (lot 8) : réveils et énergie choisis, « Enregistrer » garde tout (nuit et énergie ensemble).
  where.current = `interactions ${tag} · ce matin enregistré`;
  await page.getByRole('button', { name: 'Réveils : 1', exact: true }).click();
  const bonne = page.getByRole('button', { name: 'Énergie bonne', exact: true });
  await bonne.click();
  await page.waitForTimeout(300);
  if ((await bonne.getAttribute('aria-selected')) !== 'true') report(where.current, 'énergie non choisie', '« Bonne » n’est pas choisie après le toucher');
  // Toucher la carte choisie la retire ; une autre carte remplace la précédente.
  await bonne.click();
  await page.waitForTimeout(300);
  if ((await bonne.getAttribute('aria-selected')) === 'true') report(where.current, 'énergie non retirée', 'toucher « Bonne » choisie ne la retire pas');
  await page.getByRole('button', { name: 'Énergie basse', exact: true }).click();
  await bonne.click();
  await page.waitForTimeout(300);
  if ((await page.getByRole('button', { name: /^Énergie / }).evaluateAll((els) => els.filter((e) => e.getAttribute('aria-selected') === 'true').length)) !== 1)
    report(where.current, 'plusieurs énergies', 'plus d’une carte d’énergie choisie');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/ce-matin-${slow ? 'ralenti' : 'normal'}.png` });
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.waitForTimeout(1200);
  await page.reload();
  await waitReady(page);
  await openTile(page, 'Check-in');
  if (!(await page.getByText('4/5 · bonne', { exact: true }).count())) report(where.current, 'énergie perdue', '« 4/5 · bonne » absent du check-in après rechargement');
  await openCheckInEdit(page);
  if ((await page.getByRole('button', { name: 'Énergie bonne', exact: true }).getAttribute('aria-selected')) !== 'true') report(where.current, 'énergie perdue', '« Bonne » n’est plus choisie après rechargement');
  if ((await page.getByRole('button', { name: 'Réveils : 1', exact: true }).getAttribute('aria-selected')) !== 'true') report(where.current, 'réveils perdus', '« 1 » réveil n’est plus choisi après rechargement');
  if (!(await on('heure 00')) || !(await on('minutes 30'))) report(where.current, 'coucher perdu', 'le coucher relu n’est pas 00:30');
  if (!(await page.getByRole('button', { name: 'Effacer la nuit', exact: true }).count())) report(where.current, 'bouton absent', '« Effacer la nuit » absent d’une nuit notée');
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await page.waitForTimeout(300);
  if (await page.getByRole('button', { name: 'Enregistrer', exact: true }).count()) report(where.current, 'carte non refermée', '« Annuler » ne referme pas la carte « Ce matin »');
  if (await page.getByRole('button', { name: 'Quitter le check-in' }).count()) await closeCheckIn(page);

  // b2) Réglages : plus de questions du matin.
  where.current = `interactions ${tag} · Réglages du matin`;
  // Réglages : derrière l'icône en haut d'Aujourd'hui, avec un bouton retour.
  await page.getByRole('button', { name: 'Réglages' }).first().click();
  // Lot 14 : l'accueil est une liste ; le matin a son sous-écran.
  await page.getByRole('button', { name: /^Matin : (\d\d:\d\d|Désactivé)$/ }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Matin : (\d\d:\d\d|Désactivé)$/ }).filter({ visible: true }).click();
  await page.getByText('Rappel du matin', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(500);
  if (await page.getByLabel('Nouvelle question du matin').count()) report(where.current, 'questions restées', 'les questions du matin sont encore réglables (retirées au lot 8)');
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
  // Le rappel ne s'active pas sur le web (pas de notifications) : l'étape « Nuit et énergie » est vérifiée sur la pastille
  // du check-in (données de test, ancienne étape « Énergie du matin » comprise) et par tests/logic.test.ts.
  await check(page, where.current);
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
  await page.waitForTimeout(1000);

  // c) Notes rapides : ajouter, modifier, relire après rechargement.
  where.current = `interactions ${tag} · notes rapides`;
  // Lot 12 : plus de « + Note » dans l'en-tête (trop voyant, doublon) ; on ajoute par « + Note » de « Notes du jour ».
  if (await page.getByRole('button', { name: 'Nouvelle note rapide', exact: true }).count()) report(where.current, 'bouton en trop', '« + Note » est encore dans l’en-tête');
  // « + Note » : la feuille s'ouvre, clavier sur la nouvelle note.
  await page.getByRole('button', { name: 'Écrire une note' }).click();
  await page.waitForTimeout(600);
  if (!(await page.getByLabel('Nouvelle note', { exact: true }).evaluate((e) => e === document.activeElement))) report(where.current, 'champ sans focus', '« + Note » n’a pas mis le curseur dans « Nouvelle note »');
  await page.getByLabel('Nouvelle note', { exact: true }).fill('Ressenti à chaud #test');
  await page.getByRole('button', { name: 'Ajouter la note' }).click();
  await page.waitForTimeout(800);
  // La note de la feuille (l'aperçu d'Aujourd'hui, derrière, a son propre libellé « Note de … »).
  await page.getByRole('button', { name: 'Ressenti à chaud #test', exact: true }).click();
  await page.getByLabel(/^Modifier la note de /).fill('Ressenti modifié');
  await page.getByLabel('Nouvelle note', { exact: true }).click(); // quitte le champ : enregistre
  await page.waitForTimeout(1200);
  await page.reload();
  await waitReady(page);
  // Notes repliées en bas (lot 16b) : déplier, puis toucher la note l'ouvre directement en modification.
  await page.getByRole('button', { name: /^Notes( : \d+)?$/ }).click();
  await page.waitForTimeout(400);
  const line = page.getByRole('button', { name: /^Note de \d\d:\d\d : Ressenti modifié\. Modifier$/ });
  if (!(await line.count())) report(where.current, 'aperçu des notes', '« Ressenti modifié » absent de l’aperçu des notes (ou modification perdue)');
  else {
    await line.click();
    await page.waitForTimeout(600);
    const edit = page.getByLabel(/^Modifier la note de /);
    if (!(await edit.count()) || (await edit.inputValue()) !== 'Ressenti modifié') report(where.current, 'note non ouverte', 'toucher la note de l’aperçu ne l’ouvre pas en modification');
    await check(page, `${where.current} · feuille des notes`);
    // Glisser la feuille vers le bas depuis son titre : elle se ferme.
    const head = await page.getByText('Notes du jour', { exact: true }).boundingBox();
    await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2);
    await page.mouse.down();
    const vh = page.viewportSize().height;
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2 + i * 20);
      await page.waitForTimeout(25);
      // En plein glisser, le voile sombre couvre tout l'écran (vu : bande claire en bas, sous la feuille qui descend).
      if (i === 4) {
        const veil = await page.getByLabel('Fermer', { exact: true }).last().boundingBox({ timeout: 3000 }).catch(() => null);
        if (!veil || veil.y > 1 || veil.y + veil.height < vh - 1) report(where.current, 'voile incomplet', `voile de ${veil ? Math.round(veil.y) : '?'} à ${veil ? Math.round(veil.y + veil.height) : '?'} px, écran de ${vh} px`);
      }
    }
    await page.mouse.up();
    await page.waitForTimeout(900);
    if (await page.getByLabel('Nouvelle note', { exact: true }).count()) {
      report(where.current, 'feuille non fermée', 'glisser la feuille vers le bas ne la ferme pas');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }
  }

  // d) Bilan de la semaine tapé puis feuille fermée aussitôt : il doit être gardé.
  where.current = `interactions ${tag} · bilan de la semaine`;
  // Depuis le lot 63a, un bilan vide ne s'ouvre que par le lien d'Aujourd'hui, le dimanche ; écrit, il a sa ligne.
  await page.goto(`${BASE}/semaine?bilan=1&t=1`);
  const good = page.getByLabel("Qu'as-tu bien fait ?");
  const openReview = async (first = false) => {
    if (!first) await page.getByRole('button', { name: 'Bilan écrit', exact: true }).filter({ visible: true }).click({ timeout: 30_000 });
    await good.first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(500); // fin de la montée de la feuille
  };
  await openReview(true);
  await good.first().fill('Revue tapée vite');
  await page.mouse.click(20, 20);
  await good.first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'feuille non fermée', 'toucher le voile ne ferme pas le bilan'));
  await openReview();
  if ((await good.first().inputValue()) !== 'Revue tapée vite') report(where.current, 'bilan perdu', 'le texte tapé juste avant de fermer le bilan a disparu');
  await page.mouse.click(20, 20);
  await good.first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});

  // e) Nouveau bloc, bouton jaune de l'activité en cours, appui long, répétition (base vide, routine du matin désactivée).
  where.current = `interactions ${tag} · nouveau bloc et activité en cours`;
  await page.getByRole('link', { name: /Aujourd.hui/ }).first().click();
  await page.waitForTimeout(800);
  const expectText = async (text, what) => {
    if (!(await page.getByText(text).count())) report(where.current, 'texte absent', `${what} : « ${text} » absent`);
  };
  const linkIs = async (value, work) => {
    const row = page.getByRole('button', { name: /^Habitude ou pratique : / });
    if (!(await btn(page, `Habitude ou pratique : ${value}`).count())) report(where.current, 'habitude ou pratique', `« ${value} » attendu, lu « ${await row.getAttribute('aria-label')} »`);
    const box = page.getByRole('checkbox', { name: 'Lié au travail' });
    if (work === undefined ? await box.count() : (await box.getAttribute('aria-checked')) !== String(work)) report(where.current, 'lié au travail', work === undefined ? '« Lié au travail » proposé pour un bloc qui ne se répète pas' : '« Lié au travail » perdu');
  };
  const yellowCount = async (what) => {
    const y = await yellowButtons(page);
    if (y.length > 1) report(where.current, 'plusieurs boutons jaunes', `${what} : ${y.join(', ')}`);
    return y;
  };
  // Lot 16 : journée vide = « Rien de prévu · Planifier un bloc » en pointillés ; tâches : « + » à droite du titre (lot 51b).
  await expectText('+ Rien de prévu · Planifier un bloc', 'Journée vide');
  if (await page.getByLabel('Ajouter une tâche', { exact: true }).count()) report(where.current, 'champ en trop', '« Ajouter une tâche » visible sans avoir touché le « + » (lot 51b)');
  if (!(await page.getByRole('button', { name: 'Nouvelle tâche', exact: true }).count())) report(where.current, 'ajout rapide absent', '« + » de Tâches absent');
  for (const gone of ['SANS HORAIRE', 'Rien de prévu pour l’instant.', 'PLANNING DU JOUR'])
    if (await page.getByText(gone).count()) report(where.current, 'texte en trop', `« ${gone} » est encore affiché`);
  await page.getByRole('button', { name: 'Rien de prévu · Planifier un bloc' }).click();
  const blockName = page.getByLabel('Titre du bloc');
  await blockName.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(400);
  // Titre en grand, clavier dessus à la création.
  if (!(await blockName.evaluate((e) => e === document.activeElement))) report(where.current, 'titre sans focus', 'le titre d’un nouveau bloc n’a pas le curseur');
  await blockName.fill('Tâche éclair');
  await setUntimed(page, true);
  if (!(await page.getByRole('button', { name: /^Quand : .* · Sans heure$/ }).count())) report(where.current, 'sans heure', 'ligne « Quand » sans « Sans heure » après l’avoir choisi');
  if (await page.getByRole('button', { name: /^Rappel : / }).count()) report(where.current, 'rappel sans heure', 'ligne « Rappel » proposée pour un bloc sans heure');
  await linkIs('Aucune');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.waitForTimeout(1200);
  const task = page.getByRole('button', { name: /^Tâche éclair, sans horaire\. Cocher$/ });
  if (!(await task.count())) report(where.current, 'bloc absent', '« Tâche éclair » absent des tâches');

  // Bloc répété : type RDV (rappel 30 min par défaut), lié au travail.
  await page.getByRole('button', { name: 'Ajouter un bloc' }).click();
  await blockName.waitFor({ timeout: 30_000 });
  await blockName.fill('Rdv éclair');
  await page.getByRole('button', { name: 'Type : RDV', exact: true }).click();
  if (!(await page.getByRole('button', { name: 'Rappel : 30 min avant', exact: true }).count()))
    report(where.current, 'rappel par défaut', 'type RDV : le rappel 30 min n’est pas proposé par défaut');
  if (!(await page.getByPlaceholder('Ajouter un lieu ou une description').count())) report(where.current, 'description', '« Ajouter un lieu ou une description » absent pour un RDV');
  await pickSetting(page, 'Répétition', 'Chaque jour');
  await pickSetting(page, 'Catégorie', 'Travail');
  await page.getByRole('checkbox', { name: 'Lié au travail' }).click();
  // Lot 45c : sans habitude, l'aide dit où en créer une.
  await page.getByRole('button', { name: /^Habitude ou pratique/ }).filter({ visible: true }).click();
  await expectText('Aucune habitude. Crée-la dans l’écran Habitudes.', 'du choix d’habitude d’un bloc');
  await check(page, `${where.current} · choix d’habitude`);
  await btn(page, 'Retour').click();
  await page.waitForTimeout(300);
  await linkIs('Aucune', true);
  await check(page, `${where.current} · feuille Nouveau bloc`);
  // Le bloc (10:00 – 11:00) devient l'activité en cours : l'horloge avance à 10:05, le temps de vérifier son bouton jaune.
  await page.clock.setFixedTime(new Date(new Date(MORNING).getTime() + 65 * 60_000));
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.waitForTimeout(1500);
  const rdv = page.getByRole('button', { name: /^Rdv éclair, \d\d:\d\d/ });
  if (!(await rdv.count())) report(where.current, 'bloc absent', '« Rdv éclair » absent de la journée');

  // Le seul bouton jaune est celui de l'activité en cours ; « Fait » / « Terminé » coche le bloc.
  const goRdv = page.getByRole('button', { name: /^(Fait|Terminé) : Rdv éclair$/ });
  if (!(await goRdv.count())) report(where.current, 'bouton absent', `bouton jaune de « Rdv éclair » absent (lus : ${(await yellowButtons(page)).join(', ')} ; bloc : ${await rdv.first().getAttribute('aria-label')} ; temps : ${(await page.locator('[aria-expanded]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).join(' / ')})`);
  else {
    await yellowCount('activité en cours');
    await goRdv.click();
    await page.waitForTimeout(1000);
    if (!(await page.getByRole('button', { name: /^Rdv éclair, .*, fait/ }).count())) report(where.current, 'bloc non coché', '« Fait » n’a pas coché « Rdv éclair »');
  }
  await page.clock.setFixedTime(new Date(MORNING));

  // Appui long : bloc ponctuel retiré ; relâcher ne doit pas ouvrir la fiche.
  where.current = `interactions ${tag} · appui long pour retirer`;
  await longPress(page, task);
  if (await blockName.count()) report(where.current, 'fiche ouverte à l’appui long', 'relâcher à la fin de l’appui long a ouvert la fiche du bloc');
  await closePanel(page, 'Supprimer : Tâche éclair').catch(() => report(where.current, 'menu resté ouvert', 'le bouton retour ne referme pas le menu de l’appui long'));
  if (!(await task.count())) report(where.current, 'bloc retiré', 'fermer le menu a retiré « Tâche éclair »');
  await longPress(page, task);
  await yellowCount('menu de l’appui long');
  await page.getByRole('button', { name: 'Supprimer : Tâche éclair' }).click();
  await page.waitForTimeout(1000);
  if (await task.count()) report(where.current, 'bloc non retiré', '« Tâche éclair » encore là après « Supprimer »');
  // Bloc répété : « Juste aujourd'hui », puis le lendemain « Ne plus répéter ».
  await longPress(page, rdv);
  if (await blockName.count()) report(where.current, 'fiche ouverte à l’appui long', 'relâcher à la fin de l’appui long a ouvert la fiche du bloc répété');
  await page.getByRole('button', { name: 'Supprimer : Rdv éclair' }).click();
  await check(page, `${where.current} · menu d’un bloc répété`);
  // Actions de l'appui long : jamais jaunes (lot 16 : un seul bouton jaune à l'écran).
  for (const name of ['Juste aujourd’hui : Rdv éclair', 'Ne plus répéter : Rdv éclair']) {
    const color = await page.getByRole('button', { name }).evaluate((e) => getComputedStyle(e).backgroundColor);
    if (color === 'rgb(255, 210, 63)') report(where.current, 'couleur de l’appui long', `« ${name} » est jaune (un seul bouton jaune par écran)`);
  }
  await page.getByRole('button', { name: 'Juste aujourd’hui : Rdv éclair' }).click();
  await page.waitForTimeout(1000);
  if (await rdv.count()) report(where.current, 'bloc non retiré', '« Rdv éclair » encore là après « Juste aujourd’hui »');
  await page.getByRole('button', { name: 'Jour suivant' }).click();
  await page.waitForTimeout(1200);
  if (!(await rdv.count())) report(where.current, 'répétition perdue', '« Juste aujourd’hui » a aussi retiré le bloc du lendemain');
  else {
    if ((await yellowButtons(page)).join() !== 'Ajouter une activité : Demain') report(where.current, 'bouton jaune un autre jour', `« Ajouter une activité » attendu seul sur un jour à venir, trouvé : ${(await yellowButtons(page)).join(', ')}`);
    // Éditeur pré-rempli ; une description propre à « cette occurrence » ne touche pas les autres jours.
    await rdv.click();
    await blockName.waitFor({ timeout: 30_000 });
    await page.waitForTimeout(600);
    await linkIs('Aucune', true);
    for (const name of ['Type : RDV', 'Répétition : Chaque jour', 'Catégorie : Travail', 'Rappel : 30 min avant'])
      if (!(await page.getByRole('button', { name, exact: true }).count())) report(where.current, 'réglage non repris', `ligne « ${name} » absente de la fiche du bloc répété`);
    await check(page, `${where.current} · éditeur bloc répété`);
    await page.getByLabel('Description', { exact: true }).fill('Juste ce jour-là');
    await page.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    await page.getByRole('button', { name: 'Cette occurrence' }).click();
    await page.waitForTimeout(1200);
    const descOf = async () => {
      await rdv.click();
      await blockName.waitFor({ timeout: 30_000 });
      await page.waitForTimeout(400);
      const d = page.getByLabel('Description', { exact: true });
      const v = (await d.count()) ? await d.inputValue() : '';
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
      return v;
    };
    if ((await descOf()) !== 'Juste ce jour-là') report(where.current, 'description perdue', 'description de cette occurrence absente de sa fiche');
    await page.getByRole('button', { name: 'Jour suivant' }).click();
    await page.waitForTimeout(1200);
    if ((await descOf()) === 'Juste ce jour-là') report(where.current, 'occurrence', '« cette occurrence » a changé aussi le jour suivant');
    await page.getByRole('button', { name: 'Jour précédent' }).click();
    await page.waitForTimeout(1200);
    await longPress(page, rdv);
    await page.getByRole('button', { name: 'Supprimer : Rdv éclair' }).click();
    await page.getByRole('button', { name: 'Ne plus répéter : Rdv éclair' }).click();
    await page.waitForTimeout(1000);
    if (await rdv.count()) report(where.current, 'bloc non retiré', '« Rdv éclair » encore là après « Ne plus répéter »');
    await page.getByRole('button', { name: 'Jour suivant' }).click();
    await page.waitForTimeout(1200);
    if (await rdv.count()) report(where.current, 'répétition non arrêtée', '« Rdv éclair » revient après « Ne plus répéter »');
  }
  await page.getByRole('button', { name: "Revenir à aujourd'hui" }).click();
  await page.waitForTimeout(800);

  // e2) Tâches sans heure (lot 16b) : champ « Ajouter une tâche » sur place, appui long « Choisir un moment », dupliquer.
  where.current = `interactions ${tag} · tâches et planifier`;
  /** Ajoute une tâche sans heure par la fiche « Nouveau bloc ». */
  const addUntimed = async (title) => {
    await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
    await blockName.waitFor({ timeout: 30_000 });
    await blockName.fill(title);
    await setUntimed(page, true);
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await blockName.waitFor({ state: 'detached', timeout: 30_000 });
    await page.getByRole('button', { name: `${title}, sans horaire. Cocher` }).first().waitFor({ timeout: 30_000 }).catch(async (e) => {
      await page.screenshot({ path: `${OUT}/echec-${title}.png`, fullPage: true }); // pour comprendre une alerte rare
      throw e;
    });
  };
  const quick = await taskField(page);
  await quick.fill('Tâche rapide 1');
  await quick.press('Enter');
  await page.getByRole('button', { name: 'Tâche rapide 1, sans horaire. Cocher' }).waitFor({ timeout: 30_000 });
  if ((await quick.inputValue()) !== '') report(where.current, 'ajout rapide', 'le champ ne se vide pas après Entrée');
  if (!(await quick.evaluate((e) => e === document.activeElement))) report(where.current, 'ajout rapide', 'le clavier quitte le champ après Entrée (on ne peut pas enchaîner)');
  await quick.fill('Tâche rapide 2');
  await page.getByRole('button', { name: 'Valider la tâche', exact: true }).click();
  await page.getByRole('button', { name: 'Tâche rapide 2, sans horaire. Cocher' }).waitFor({ timeout: 30_000 });
  await quick.fill('   ');
  await quick.press('Enter');
  await page.waitForTimeout(600);
  if (await page.getByRole('button', { name: /^\s*, sans horaire\. Cocher$/ }).count()) report(where.current, 'ajout rapide', 'un titre vide crée une tâche');
  await quick.fill('');
  await quick.focus();
  {
    // Ordre de la page : les activités du jour, puis Tâches sur toute la largeur (lot 45a3), puis Notes.
    const box = async (loc) => (await loc.filter({ visible: true }).first().boundingBox()) ?? { x: 0, y: 0, width: 0 };
    const [day, tasks, field, notes] = [await box(page.getByRole('button', { name: /^Journal, 21:00/ })), await box(page.getByText('Tâches', { exact: true })), await box(quick), await box(page.getByRole('button', { name: 'Écrire une note' }))];
    if (!(day.y < tasks.y && tasks.y < notes.y)) report(where.current, 'ordre de la page', `hauteurs : ${[day, tasks, notes].map((x) => Math.round(x.y)).join(' / ')} (Journal, puis Tâches, puis Notes)`);
    const wide = page.viewportSize().width;
    if (field.width < wide * 0.7) report(where.current, 'largeur des tâches', `« Ajouter une tâche » : ${Math.round(field.width)} px sur ${wide} (toute la largeur attendue)`);
  }
  await check(page, `${where.current} · ajout rapide`);
  // Lot 51b : quitté vide, le champ disparaît ; quitté avec un texte, il reste.
  await quick.fill('Brouillon');
  await quick.blur();
  await page.waitForTimeout(500);
  if ((await quick.count()) !== 1) report(where.current, 'texte perdu', 'le champ quitté avec un texte a disparu');
  await quick.fill('');
  await quick.focus();
  await quick.blur();
  await quick.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => report(where.current, 'champ resté', '« Ajouter une tâche » vide et quitté reste affiché'));
  // Appui long : « Choisir un moment » apparaît, et le relâcher n'ouvre pas l'éditeur.
  const t1 = page.getByRole('button', { name: 'Tâche rapide 1, sans horaire. Cocher' });
  await longPress(page, t1);
  if (await blockName.count()) report(where.current, 'éditeur ouvert au relâcher', 'l’appui long a aussi ouvert l’éditeur');
  const plan = page.getByRole('button', { name: 'Choisir un moment : Tâche rapide 1', exact: true });
  if (!(await plan.count())) report(where.current, 'menu absent', '« Choisir un moment » absent après un appui long');
  else {
    await check(page, `${where.current} · menu appui long`);
    await plan.click();
    await blockName.waitFor({ timeout: 30_000 });
    await page.waitForTimeout(500);
    if (await page.getByRole('button', { name: /^Quand : .* · Sans heure$/ }).count()) report(where.current, 'planifier sans heure', '« Choisir un moment » ouvre l’éditeur sans heure');
    await page.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    await page.waitForTimeout(1200);
    if (!(await page.getByRole('button', { name: /^Tâche rapide 1, \d\d:\d\d/ }).count())) report(where.current, 'tâche non planifiée', '« Tâche rapide 1 » n’est pas passée dans un temps, à une heure');
  }
  // Dupliquer : la copie s'ouvre dans l'éditeur, puis existe en double.
  await editTask(page, page.getByRole('button', { name: 'Tâche rapide 2, sans horaire. Cocher' }));
  await blockName.waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Dupliquer', exact: true }).click();
  await page.waitForTimeout(1500);
  if ((await blockName.count()) && (await blockName.inputValue()) !== 'Tâche rapide 2') report(where.current, 'copie non ouverte', 'la copie ne s’ouvre pas dans l’éditeur');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  if ((await page.getByRole('button', { name: 'Tâche rapide 2, sans horaire. Cocher' }).count()) !== 2) report(where.current, 'copie absente', '« Dupliquer » n’a pas créé de copie');
  // Une tâche faite se replie dans « N faite(s) » ; elle revient en la dépliant.
  await page.getByRole('checkbox', { name: 'Marquer Tâche rapide 2 comme fait' }).first().click();
  await page.waitForTimeout(1000);
  if ((await page.getByRole('button', { name: 'Tâche rapide 2, sans horaire. Cocher' }).count()) !== 1) report(where.current, 'tâche faite visible', 'une tâche faite reste dans la liste au lieu d’être repliée');
  await page.getByRole('button', { name: '1 faite', exact: true }).click();
  await page.waitForTimeout(400);
  if ((await page.getByRole('button', { name: /^Tâche rapide 2, sans horaire\. (Cocher|Décocher)$/ }).count()) !== 2) report(where.current, 'tâches faites', '« 1 faite » déplié ne montre pas la tâche faite');
  // Sur un autre jour, le champ ajoute la tâche au jour affiché (pas à aujourd'hui).
  await page.getByRole('button', { name: 'Jour suivant' }).click();
  await page.waitForTimeout(1200);
  await (await taskField(page)).fill('Tâche de demain');
  await quick.press('Enter');
  await page.getByRole('button', { name: 'Tâche de demain, sans horaire. Ouvrir' }).waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: "Revenir à aujourd'hui" }).click();
  await page.waitForTimeout(1200);
  if (await page.getByRole('button', { name: 'Tâche de demain, sans horaire. Cocher' }).count()) report(where.current, 'mauvais jour', '« Tâche de demain » ajoutée sur un autre jour apparaît aujourd’hui');
  // Beaucoup de tâches : toutes restent visibles, l'écran défile (jamais un compteur à la place).
  for (let n = 3; n <= 14; n++) await addUntimed(`Tâche rapide ${n}`);
  if ((await page.getByRole('button', { name: /^Tâche rapide \d+, sans horaire\. Cocher$/ }).count()) < 13) report(where.current, 'tâches cachées', `${await page.getByRole('button', { name: /^Tâche rapide \d+, sans horaire\. Cocher$/ }).count()} tâche(s) affichée(s) sur 13 pas faites`);

  // f) À 21:30, journal pas écrit : il est l'activité en cours du Soir ; « Écrire » le déplie sous son rond.
  where.current = `interactions ${tag} · journal du soir à 21:30`;
  await page.clock.setFixedTime(new Date(NIGHT));
  await gotoToday(page);
  const write = page.getByRole('button', { name: 'Écrire : Journal' });
  if (!(await write.count())) report(where.current, 'bouton absent', `« Écrire » absent à 21:30 (boutons jaunes : ${(await yellowButtons(page)).join(', ')})`);
  else {
    await yellowCount('soir');
    await write.click();
    await page.waitForTimeout(800);
    const field = page.getByLabel('Ce soir : note', { exact: true });
    if (!(await field.count())) report(where.current, 'journal absent', '« Écrire » n’a pas ouvert le journal du soir');
    else {
      if (await field.evaluate((e) => e === document.activeElement)) report(where.current, 'clavier ouvert seul', 'le journal s’ouvre avec le curseur dans la note');
      if (await page.getByText('Ta priorité de ce matin').count()) report(where.current, 'priorité affichée', 'le soir rappelle une priorité (retirée au lot 9)');
      const save = page.getByRole('button', { name: 'Enregistrer ce soir', exact: true });
      if (!(await save.isDisabled())) report(where.current, 'enregistrer actif', '« Enregistrer » actif sans humeur');
      if ((await yellowButtons(page)).length) report(where.current, 'bouton jaune', '« Enregistrer » jaune sans humeur choisie');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/journal-du-soir-${slow ? 'ralenti' : 'normal'}.png` });
      // Humeur au toucher : retirée en la touchant de nouveau, remplacée par une autre.
      const bien = page.getByRole('button', { name: 'Humeur bien', exact: true });
      await bien.click();
      await bien.click();
      await page.waitForTimeout(300);
      if ((await bien.getAttribute('aria-selected')) === 'true') report(where.current, 'humeur non retirée', 'toucher « Bien » choisie ne la retire pas');
      await page.getByRole('button', { name: 'Humeur bof', exact: true }).click();
      await bien.click();
      await page.waitForTimeout(300);
      if ((await page.getByRole('button', { name: /^Humeur / }).evaluateAll((els) => els.filter((e) => e.getAttribute('aria-selected') === 'true').length)) !== 1)
        report(where.current, 'plusieurs humeurs', 'plus d’une humeur choisie');
      if ((await yellowCount('journal, humeur choisie')).join() !== 'Enregistrer ce soir') report(where.current, 'enregistrer gris', '« Enregistrer » n’est pas devenu jaune une fois l’humeur choisie');
      await field.fill('Soirée calme #mal-de-tête');
      await save.click();
      await page.waitForTimeout(1500);
      // Le journal se referme, et le ciel dit que la journée est finie.
      if (await field.count()) report(where.current, 'journal resté ouvert', 'le journal ne se referme pas une fois l’humeur enregistrée');
      if (!(await page.getByRole('heading', { name: 'Bonne nuit' }).count())) report(where.current, 'fin de journée', '« Bonne nuit » absent une fois le journal écrit');
      // Enregistré : une ligne de résumé, gardée après rechargement.
      where.current = `interactions ${tag} · ce soir enregistré`;
      await page.reload();
      await waitReady(page);
      await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 60_000 });
      if (!(await page.getByRole('button', { name: /^Journal, 21:00, fait$/ }).count())) report(where.current, 'ligne du soir', 'la ligne « Journal » n’est pas marquée faite');
      await openTile(page, 'Journal');
      // Rouvert : humeur choisie et note relue ; « Quitter » ne change pas l'humeur enregistrée.
      const kept = async (when) => {
        await bien.waitFor({ timeout: 15_000 });
        if ((await bien.getAttribute('aria-selected')) !== 'true') report(where.current, 'humeur perdue', `« Bien » n’est plus choisie ${when}`);
        if ((await field.inputValue().catch(() => '')) !== 'Soirée calme #mal-de-tête') report(where.current, 'note perdue', `la note du soir n’est pas relue ${when}`);
      };
      await kept('après rechargement');
      await check(page, where.current);
      await page.getByRole('button', { name: 'Humeur super', exact: true }).click();
      await closeJournal(page);
      await openTile(page, 'Journal');
      await kept('après « Quitter »');
      await closeJournal(page);
    }
  }

  await check(page, `interactions ${tag} · écran final`);
  await context.close();
}
