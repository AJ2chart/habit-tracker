import { BASE, EVENING, JOURNAL_SEARCH, MORNING, OUT, VIEWPORTS, btn, check, editTask, closeCheckIn, closeJournal, fiche, gotoToday, longPress, openCheckInEdit, openJournalSearch, openTile, pickLater, report, waitReady, watchConsole, yellowButtons } from '../outils.mjs';

const SCHEMES = ['light', 'dark'];

const ROUTES = { aujourdhui: '/', semaine: '/semaine', objectifs: '/objectifs', objectif: '/objectif', seances: '/seances', mesSeances: '/mes-seances', mesExercices: '/mes-exercices', programmesFinis: '/programmes-finis', historique: '/historique', analyse: '/analyse', analyseSport: '/analyse-sport', analyseHumeur: '/analyse-humeur', analyseHabitudes: '/analyse-habitudes', analyseSommeil: '/analyse-sommeil', journal: '/journal', reglages: '/reglages', reglagesMatin: '/reglages/matin', reglagesSoir: '/reglages/soir', reglagesCategories: '/reglages/categories', reglagesRepetitions: '/reglages/repetitions', reglagesSauvegarde: '/reglages/sauvegarde', seance: '/seance', meditation: '/meditation', maSeance: '/ma-seance', seanceLibre: '/seance-libre', nouveauProgramme: '/nouveau-programme', intervalles: '/intervalles', blocNotes: '/bloc-notes' };

/** Ouvre toutes les sections repliées d'Aujourd'hui (« Ma journée ») : leur contenu est alors vérifié aussi. */
async function openFolds(page) {
  for (let i = 0; i < 12; i++) {
    // Check-in et journal (lot 16) : un seul déplié à la fois, ouverts à part (openTile).
    const closed = page.locator('[aria-expanded="false"]:not([aria-label^="Check-in"]):not([aria-label^="Journal, "])');
    if (!(await closed.count())) return;
    await closed.first().click();
    await page.waitForTimeout(250);
  }
}

/** Lot 51b : activités, tâches, titres « Tâches » et « Notes » sur les mêmes colonnes (icône, titre, valeur à droite). */
async function alignedRows(page, where) {
  const m = await page.evaluate(() => {
    const shown = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.checkVisibility());
    const box = (e) => e.getBoundingClientRect();
    const mid = (e) => box(e).left + box(e).width / 2;
    const font = (e) => `${getComputedStyle(e).fontSize} ${getComputedStyle(e).lineHeight} ${getComputedStyle(e).color}`;
    const acts = shown('[role=button]').filter((e) => / à \d\d:\d\d(, |\. )/.test(e.getAttribute('aria-label') ?? '') && e.children.length >= 2);
    const tasks = shown('[role=button]').filter((e) => /, sans horaire\. (Cocher|Ouvrir)$/.test(e.getAttribute('aria-label') ?? ''));
    const head = (name) => shown('div').find((e) => !e.children.length && e.textContent === name);
    const plus = (name) => box(shown('[role=button]').find((e) => e.getAttribute('aria-label') === name).querySelector('img')).right - 3.75; // marge du dessin
    return {
      acts: acts.map((e) => ({ icon: mid(e.children[0]), title: box(e.children[1]).left, right: e.children[2] && box(e.children[2]).right, size: getComputedStyle(e.children[1].firstElementChild).fontSize })),
      tasks: tasks.map((e) => ({ icon: mid(e.previousElementSibling), title: box(e.children[0]).left, size: getComputedStyle(e.children[0]).fontSize, tall: box(e.parentElement).height, age: e.children[0].children[0]?.textContent, label: e.getAttribute('aria-label') })),
      heads: ['Tâches', 'Notes'].map((n) => ({ font: font(head(n)), left: box(head(n)).left })),
      plus: [plus('Nouvelle tâche'), plus('Écrire une note')],
    };
  });
  const spread = (what, list) => {
    const xs = list.filter((x) => x != null);
    if (!xs.length || Math.max(...xs) - Math.min(...xs) > 1) report(where.current, 'colonnes pas alignées', `${what} : ${[...new Set(xs.map((x) => Math.round(x)))].join(', ') || 'rien à mesurer'}`);
  };
  const rows = [...m.acts, ...m.tasks];
  if (!m.acts.length || !m.tasks.some((x) => x.age)) report(where.current, 'colonnes pas vérifiées', `${m.acts.length} activités, ${m.tasks.filter((x) => x.age).length} tâches en retard`);
  spread('icônes et cases', rows.map((x) => x.icon));
  spread('titres', rows.map((x) => x.title));
  spread('valeurs et « + »', [...rows.map((x) => x.right), ...m.plus]);
  if (new Set(rows.map((x) => x.size)).size > 1) report(where.current, 'tailles différentes', [...new Set(rows.map((x) => x.size))].join(', '));
  for (const x of m.tasks) if (x.tall < 44) report(where.current, 'ligne trop basse', `${x.label} : ${x.tall} px`);
  for (const x of m.tasks) if (x.age && (!/^\u00a0\(\d+\u00a0j\)$/.test(x.age) || !/, \d+ jours? de retard, sans horaire/.test(x.label))) report(where.current, 'retard', `« ${x.age} », lu « ${x.label} »`);
  if (m.heads[0].font !== m.heads[1].font || m.heads[0].left !== m.heads[1].left) report(where.current, 'titres différents', JSON.stringify(m.heads));
}

/** Ouvre l'appli sur ces données de test. */
async function start(browser, data) {
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const page = await context.newPage();
  const where = { current: `${data} : chargement` };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=${data}`);
  await waitReady(page);
  return { context, page, where };
}

// ——— Passage visuel : tous les écrans, clair et sombre ; une partie par taille d'écran (lot 66b1) ———
export async function visualPass(browser, data, vp) {
  const { context, page, where } = await start(browser, data);
  await page.setViewportSize(VIEWPORTS[vp]);
  for (const scheme of SCHEMES) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const [name, route] of Object.entries(ROUTES)) {
      const times = name === 'aujourdhui' ? { matin: MORNING, soir: EVENING } : { matin: MORNING };
      for (const [moment, time] of Object.entries(times)) {
        where.current = `${data} · ${vp} · ${scheme} · ${name}${name === 'aujourdhui' ? ` · ${moment}` : ''}`;
        await page.clock.setFixedTime(new Date(time));
        await page.goto(`${BASE}${route}`);
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(500);
        if (name === 'aujourdhui') await openFolds(page);
        await check(page, where.current);
        await page.screenshot({ path: `${OUT}/${data}-${vp}-${scheme}-${name}${name === 'aujourdhui' ? `-${moment}` : ''}.png`, fullPage: true });
      }
    }
  }
  await context.close();
}

// ——— Feuilles, fiches et textes propres à ces données ———
export async function sheetsPass(browser, data) {
  const { context, page, where } = await start(browser, data);
  // Feuilles (fenêtres qui montent du bas) : ouvrir celles d'Aujourd'hui au petit écran.
  await page.setViewportSize(VIEWPORTS.petit);
  await page.emulateMedia({ colorScheme: 'dark' });
  await gotoToday(page);
  await openFolds(page);
  for (const name of ['Ajouter un bloc', 'Écrire une note']) { // habitudes : ONLY=habitudes
    const btn = page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();
    if (!(await btn.count())) {
      report(`${data} · petit · dark`, 'bouton absent', `« ${name} » introuvable sur Aujourd'hui`);
      continue;
    }
    where.current = `${data} · petit · dark · feuille « ${name} »`;
    await btn.click();
    await page.waitForTimeout(600);
    await page.waitForTimeout(300);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${data}-feuille-${name.replace(/\W+/g, '-')}.png` });
    await page.keyboard.press('Escape');
    await gotoToday(page);
    await openFolds(page);
  }
  if (data === 'empty') {
    // Base vide : textes des listes vides.
    for (const text of ['+ Rien de prévu · Planifier un bloc', 'Pas encore de note aujourd’hui.'])
      if (!(await page.getByText(text, { exact: true }).count())) report(`${data} · petit · dark · Aujourd'hui`, 'texte absent', `« ${text} » absent de la base vide`);
    where.current = `${data} · petit · dark · Aujourd'hui`;
    await check(page, where.current);
  }
  if (data === 'extreme') {
    // Écran Aujourd'hui : chaque partie et chaque texte qui n'apparaît que dans certains cas.
    where.current = `${data} · petit · dark · Aujourd'hui`;
    // Lot 44b : activités du jour, tâches, notes (dépliées par openFolds).
    for (const text of ['Tâches', 'Notes', 'Routine du matin', '(12\u00a0j)', '(4\u00a0j)', 'Check-in', 'Journal'])
      if (!(await page.getByText(text, { exact: true }).count()) && !(await page.getByPlaceholder(text, { exact: true }).count())) report(where.current, 'texte absent', `« ${text} » absent d'Aujourd'hui`);
    await alignedRows(page, where);
    if (!(await page.getByText(/^IL Y A UN AN · /).count())) report(where.current, 'texte absent', '« Il y a un an » absent des notes dépliées');
    for (const text of ['Habitudes', 'MATIN', 'JOURNÉE', 'SOIR', 'PLANNING DU JOUR', 'VOLT · ROUTINE', 'CHECK-IN DU MATIN', 'NOTES DU JOUR', 'Tout voir'])
      if (await page.getByText(text, { exact: true }).count()) report(where.current, 'reste de l’ancien écran', `« ${text} » encore affiché (retiré au lot 16)`);
    if (await page.getByLabel(/^Maintenant, \d\d:\d\d$/).count()) report(where.current, 'frise restée', 'ligne « maintenant » de l’ancienne frise encore affichée');
    // Notes dépliées : toutes les notes du jour (12 dans les données de test), jamais derrière un compteur.
    if ((await page.getByRole('button', { name: /^Note de \d\d:\d\d : / }).count()) !== 12) report(where.current, 'notes cachées', `${await page.getByRole('button', { name: /^Note de \d\d:\d\d : / }).count()} note(s) affichée(s) (12 attendues)`);
    // Journal du soir en plein écran (lot 45a1) : 5 humeurs, habitudes du jour, note toujours visible, Enregistrer gris.
    where.current = `${data} · petit · dark · journal ouvert`;
    await openTile(page, 'Journal');
    for (const text of ['Fais le point sur ta journée.', 'Difficile', 'Bof', 'Correct', 'Bien', 'Super', 'Habitudes du jour', 'faite à 07:10'])
      if (!(await page.getByText(text, { exact: true }).filter({ visible: true }).count())) report(where.current, 'texte absent', `« ${text} » absent du journal`);
    if (!(await page.getByLabel('Ce soir : note', { exact: true }).count())) report(where.current, 'note absente', 'la note du soir n’est pas affichée');
    if ((await yellowButtons(page)).length) report(where.current, 'bouton jaune', `« Enregistrer » jaune sans humeur choisie : ${(await yellowButtons(page)).join(', ')}`);
    for (const l of ['difficile', 'bof', 'correct', 'bien', 'super']) {
      const fit = await page.getByRole('button', { name: `Humeur ${l}`, exact: true }).first().evaluate((e) => {
        const t = e.lastElementChild;
        return { text: Math.ceil(t.scrollWidth), box: Math.floor(t.clientWidth) };
      });
      if (fit.text > fit.box) report(where.current, 'humeur coupée', `« ${l} » : texte ${fit.text} px dans ${fit.box} px`);
    }
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/journal-extreme.png` });
    await closeJournal(page);
    // Check-in déplié sous son rond : nuit et énergie notées ce jour-là, « Modifier ».
    where.current = `${data} · petit · dark · check-in déplié`;
    await openTile(page, 'Check-in');
    for (const text of ['Nuit', 'Énergie'])
      if (!(await page.getByText(text, { exact: true }).count())) report(where.current, 'texte absent', `« ${text} » absent du check-in déplié`);
    await closeCheckIn(page);
    // Habitudes et cases : au moins 44 px de haut.
    for (const chip of await page.getByRole('checkbox').all()) {
      const box = await chip.boundingBox();
      const name = await chip.getAttribute('aria-label');
      if (box && box.height < 44 && !/^Marquer /.test(name ?? '')) report(where.current, 'cible trop petite', `habitude « ${name} » : ${Math.round(box.height)} px de haut`);
    }
    if (await page.getByText('Bloc retiré juste aujourd’hui', { exact: false }).count()) report(where.current, 'bloc retiré affiché', '« Bloc retiré juste aujourd’hui » est revenu dans le planning');
    // Lot 8 : carte « Ce matin » en modification : nuit (coucher, lever, réveils) puis énergie en cinq batteries.
    where.current = `${data} · petit · dark · matin en modification`;
    await openCheckInEdit(page);
    for (const text of ['Nuit', 'Réveils dans la nuit', 'Énergie', 'Vide', 'Basse', 'Moyenne', 'Bonne', 'Pleine'])
      if (!(await page.getByText(text, { exact: true }).count())) report(where.current, 'texte absent', `« ${text} » absent de la saisie du matin`);
    if (!(await page.getByText(/^Lever · \d+ h/).count())) report(where.current, 'texte absent', '« Lever · … h » (durée de la nuit) absent de la saisie du matin');
    for (const text of ['Qualité', 'Mon énergie', 'Ressenti au réveil', 'Ma priorité du jour', 'Ce qui pourrait faire dérailler ma journée', 'Ma parade', 'Ce qui me motive aujourd’hui', 'Humeur notée ce matin : bien', 'Priorité', 'Pas choisie'])
      if (await page.getByText(text, { exact: true }).count()) report(where.current, 'ancien champ', `« ${text} » encore affiché (retiré au lot 8)`);
    if ((await page.getByRole('button', { name: 'Énergie bonne', exact: true }).first().getAttribute('aria-selected')) !== 'true')
      report(where.current, 'énergie non reprise', 'l’énergie notée (« Bonne ») n’est pas choisie dans la saisie');
    const order = await page.evaluate(() => {
      const labels = ['Nuit', 'Réveils dans la nuit', 'Énergie', 'Enregistrer'];
      const all = [...document.querySelectorAll('div')].filter((e) => e.childElementCount === 0);
      return labels.map((l) => all.findIndex((e) => e.textContent === l));
    });
    if (order.some((x) => x < 0) || order.some((x, i) => i && x < order[i - 1])) report(where.current, 'ordre du matin', `positions lues : ${order.join(', ')}`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${data}-matin-modification.png` });
    // Nuit pas encore notée ce jour-là (données de test) : la saisie est ouverte d'office, sans « Annuler ».
    const cancel = page.getByRole('button', { name: 'Annuler', exact: true }).filter({ visible: true });
    if (await cancel.count()) await cancel.last().click();
    else if (!(await page.getByRole('button', { name: 'Enregistrer', exact: true }).filter({ visible: true }).count())) report(where.current, 'bouton absent', 'ni « Annuler » ni « Enregistrer » dans la saisie du matin');
    await page.waitForTimeout(300);
    if ((await page.getByText('Nuit', { exact: true }).filter({ visible: true }).count()) === 0) report(`${data} · petit · dark · check-in déplié`, 'check-in vide', 'le check-in déplié ne montre plus la nuit');
    if (await page.getByRole('button', { name: 'Quitter le check-in' }).count()) await closeCheckIn(page);

    // Bloc Séance répété avec des mesures à noter : elle se prépare au toucher, puis la ligne du jour ouvre l'éditeur, avec tout son contenu.
    where.current = `${data} · petit · dark · éditeur « Séance du soir »`;
    await page.getByRole('button', { name: /^Séance du soir, / }).click();
    const dayLine = page.getByRole('button', { name: /^Mercredi 25 novembre, / }).filter({ visible: true });
    await dayLine.waitFor({ timeout: 30_000 });
    // La préparation reprend la description de la répétition (texte propre à ce bloc : aucun autre écran ne l'affiche).
    if (!(await page.getByText('Gourde et serviette', { exact: true }).count())) report(where.current, 'description absente', 'la description du bloc n’est pas dans la préparation');
    await dayLine.click();
    await fiche(page).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(600);
    // Lot 15 : la même fiche que « Nouveau bloc », type Séance choisi, une ligne par réglage avec sa valeur.
    if (!(await btn(page, 'Type : Séance').count())) report(where.current, 'type non repris', 'ligne « Type : Séance » absente');
    for (const [name, what] of [['Répétition : Chaque jour', 'répétition'], ['Rappel : 30 min avant', 'rappel']])
      if (!(await page.getByRole('button', { name, exact: true }).count())) report(where.current, 'réglage non repris', `${what} : ligne « ${name} » absente`);
    if ((await page.getByLabel('Description', { exact: true }).inputValue()) !== 'Gourde et serviette') report(where.current, 'description non reprise', 'la description de la répétition n’est pas affichée');
    // « À noter après » (mesures) n'est plus dans la fiche (les mesures déjà liées restent enregistrées).
    if (await page.getByText('À noter après').count()) report(where.current, 'mesures encore là', '« À noter après » encore dans la fiche (retiré au lot 15)');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${data}-editeur-bloc-repete.png` });
    // Enregistrer une occurrence répétée demande « cette occurrence » ou « toutes ».
    // Lot 55a : « Enregistrer » reste inactif tant que rien n'a changé.
    if (await btn(page, 'Enregistrer les modifications').isEnabled()) report(where.current, 'enregistrer actif', '« Enregistrer » actif alors que rien n’a changé');
    await page.getByLabel('Description', { exact: true }).fill('Gourde, serviette');
    await page.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    await page.waitForTimeout(300);
    for (const t of ['Cette occurrence', 'Toutes les suivantes'])
      if (!(await page.getByRole('button', { name: t }).count())) report(where.current, 'choix absent', `« ${t} » non proposé à l’enregistrement d’un bloc répété`);
    await check(page, `${where.current} · cette occurrence ou toutes`);
    await page.screenshot({ path: `${OUT}/bloc-repete-question.png` });
    await page.keyboard.press('Escape'); // referme le panneau, pas la fiche
    await page.waitForTimeout(500);
    // Date changée (ligne « Quand ») : l'occurrence quittera la répétition (texte affiché).
    await fiche(page).click();
    await pickLater(page, 1);
    await page.waitForTimeout(300);
    if (!(await page.getByText('Cette occurrence quitte la répétition et passe à ce jour.', { exact: true }).count())) report(where.current, 'texte absent', 'date changée : « Cette occurrence quitte la répétition… » absent');
    await check(page, `${where.current} · Quand`);
    await fiche(page).click();
    await page.waitForTimeout(300);
    // Supprimer : cette occurrence ou toutes (expliqué).
    await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await page.waitForTimeout(300);
    if (!(await page.getByText('« Toutes » arrête la répétition à partir de ce jour ; l’historique reste.', { exact: true }).count()) || !(await page.getByRole('button', { name: 'Toutes les suivantes' }).count()))
      report(where.current, 'suppression d’un bloc répété', '« Toutes les suivantes » ou son explication absents');
    await check(page, `${where.current} · supprimer`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await btn(page, 'Annuler et fermer la fiche').click(); // description et date changées : le retour poserait la question
    await gotoToday(page);

    // Ancien rappel (10 min, avant le lot 3) : gardé et affiché dans l'éditeur (RDV : il a une ligne Catégorie).
    where.current = `${data} · petit · dark · éditeur ancien rappel`;
    await longPress(page, page.getByRole('button', { name: /^Créneau 5 ?, 10:00/ }));
    await page.getByRole('button', { name: /^Modifier : Créneau 5/ }).click();
    await fiche(page).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(400);
    if (!(await page.getByRole('button', { name: 'Rappel : 10 min avant', exact: true }).count())) report(where.current, 'ancien rappel perdu', 'ligne « Rappel : 10 min avant » absente');
    // Choix du rappel, sous la ligne : l'ancien délai y est proposé et coché.
    await page.getByRole('button', { name: 'Rappel : 10 min avant', exact: true }).click();
    if ((await btn(page, 'Rappel : 10 min avant').getAttribute('aria-selected').catch(() => null)) !== 'true') report(where.current, 'ancien rappel perdu', '« 10 min avant » non coché dans le choix du rappel');
    await check(page, `${where.current} · choix du rappel`);
    await page.getByRole('button', { name: 'Rappel : 10 min avant', exact: true }).first().click(); // referme la ligne
    await page.waitForTimeout(300);
    // Catégorie : la catégorie archivée n'est plus proposée.
    await page.getByRole('button', { name: /^Catégorie : / }).filter({ visible: true }).last().click();
    await btn(page, 'Catégorie : Aucune').waitFor({ timeout: 10_000 });
    if (await page.getByRole('button', { name: /^Catégorie : Catégorie / }).count()) report(where.current, 'catégorie archivée proposée', 'une catégorie archivée est proposée');
    await check(page, `${where.current} · choix de la catégorie`);
    await page.keyboard.press('Escape'); // replie la ligne, la fiche reste
    await page.waitForTimeout(300);
    if (!(await fiche(page).count())) report(where.current, 'fiche fermée', 'le retour avec une ligne ouverte ferme la fiche au lieu de replier la ligne');
    await check(page, where.current);
    await page.keyboard.press('Escape');
    await gotoToday(page);

    // Tâche « à faire » (sans heure) : l'éditeur l'ouvre en « Toute la journée », sans heure vide.
    where.current = `${data} · petit · dark · éditeur « tâche sans heure »`;
    const untimed = page.getByRole('button', { name: /, sans horaire\. (Cocher|Ouvrir)$/ });
    if ((await untimed.count()) < 5) report(where.current, 'tâches absentes', `${await untimed.count()} tâche(s) dans « À faire » (au moins 5 attendues)`);
    if (await untimed.count()) {
      await editTask(page, untimed.first());
      await fiche(page).waitFor({ timeout: 30_000 });
      await page.waitForTimeout(500);
      if (!(await page.getByRole('button', { name: /^Quand : .* · Sans heure$/ }).count())) report(where.current, 'sans heure', '« Quand » ne dit pas « Sans heure » pour une tâche sans heure');
      if (await page.getByRole('button', { name: /^Début, / }).count()) report(where.current, 'heure affichée', 'une heure est proposée pour une tâche « toute la journée »');
      // Lot 8 : plus d'étoile « priorité du jour » dans l'éditeur.
      if (await page.getByRole('button', { name: 'Épingler comme priorité du jour' }).count()) report(where.current, 'étoile restée', '« Épingler comme priorité du jour » encore dans l’éditeur (retiré au lot 8)');
      await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
      await page.waitForTimeout(300);
      if (!(await page.getByRole('button', { name: 'Oui, supprimer' }).count())) report(where.current, 'confirmation absente', 'supprimer un bloc ne demande pas de confirmation');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/${data}-editeur-tache.png` });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      if (!(await fiche(page).count())) report(where.current, 'fiche fermée', 'le retour sur « Supprimer ce bloc ? » a fermé la fiche en plus du panneau');
      await page.keyboard.press('Escape');
      await gotoToday(page);
    }

    // Réglages : catégories (renommer, couleur), la catégorie archivée n'y est plus.
    where.current = `${data} · petit · dark · Réglages catégories`;
    await page.goto(`${BASE}/reglages/categories`);
    await page.getByRole('button', { name: 'Modifier la catégorie Travail' }).waitFor({ timeout: 60_000 });
    if (await page.getByRole('button', { name: /^Modifier la catégorie Catégorie / }).count()) report(where.current, 'catégorie archivée', 'la catégorie archivée est listée dans Réglages');
    await page.getByRole('button', { name: 'Modifier la catégorie Travail' }).click();
    await page.waitForTimeout(400);
    if (!(await page.getByLabel('Nom de la catégorie').count()) || !(await page.getByRole('button', { name: 'Couleur #4F8EF7' }).and(page.locator('[aria-selected="true"]')).count())) report(where.current, 'éditeur de catégorie', 'nom ou couleur actuelle absents');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${data}-reglages-categories.png` });
    // Toutes archivées : « Aucune catégorie. » (fin de la passe : les données sont recréées ensuite).
    await page.getByRole('button', { name: 'Annuler', exact: true }).click();
    for (const name of ['Travail', 'Sport', 'Perso', 'TSSR']) {
      await page.getByRole('button', { name: `Modifier la catégorie ${name}` }).click();
      await page.getByRole('button', { name: 'Archiver', exact: true }).click();
      await page.waitForTimeout(700);
    }
    if (!(await page.getByText('Aucune catégorie.', { exact: true }).count())) report(where.current, 'texte absent', 'toutes archivées : « Aucune catégorie. » absent');
    await check(page, `${where.current} · aucune`);

    // Recherche : la description d'un bloc sans heure est étiquetée « Journée », pas par une heure vide.
    where.current = `${data} · petit · dark · recherche bloc sans heure`;
    await page.goto(`${BASE}/journal`);
    await openJournalSearch(page);
    await page.getByLabel(JOURNAL_SEARCH).fill('serrurier');
    await page.waitForTimeout(800);
    if (!(await page.getByText(/^Journée · .+ · description$/).count())) report(where.current, 'texte absent', '« Journée · … · description » absent des résultats de recherche');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${data}-recherche-bloc-sans-heure.png` });
  }
  await context.close();
}
