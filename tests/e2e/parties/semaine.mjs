import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, check, expectText, loupe, fiche, gotoToday, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 63a : onglet Semaine. La semaine chargée de la maquette (un jeudi) : sept lignes sans défiler, panneau du jour, activité
 * recalée en deux touches, « C'était fait », supprimer, « Annuler », activités qui ne bougent pas. Puis la semaine du lot 47 :
 * semaines passée et suivante, bilan écrit, relu, et ouvert depuis Aujourd'hui le dimanche. Lot 63b : « À caler », une tâche
 * ou un raté calé en deux touches, fait, reporté, supprimé, le champ « + » et ses six tâches au plus.
 */
export async function semainePass(browser) {
  const phone = { width: 393, height: 763 }; // 713 utiles + 50 de barre d'onglets
  const open = async (viewport, name) => {
    const context = await browser.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    watchConsole(page, where);
    const step = (s) => (where.current = `${name} · ${viewport.width} px · ${s}`);
    const button = (n) => page.getByRole('button', { name: n, exact: typeof n === 'string' }).filter({ visible: true });
    const shown = (locator, what) => locator.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'absent', what));
    const gone = (locator, what) => locator.first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'encore là', what));
    const same = (what, got, want) => JSON.stringify(got) !== JSON.stringify(want) && report(where.current, what, `${JSON.stringify(want)} attendu, lu ${JSON.stringify(got)}`);
    return {
      context, page, where, step, button, shown, gone, same,
      shot: (n) => page.screenshot({ path: `${OUT}/${name}-${viewport.width}-${n}.png` }),
      title: (want) => shown(page.getByRole('heading', { name: want, exact: true }).filter({ visible: true }), `« ${want} » dans le ciel`),
      /** La ligne d'un jour (« Mardi 29 »), sous le panneau ou non. */
      row: (day) => page.locator(`[role=button][aria-label^="${day} "][aria-label$="Ouvrir le jour"]`),
      start: async (at, seed) => {
        await page.clock.setFixedTime(new Date(at));
        await page.goto(`${BASE}/?seed=${seed}`);
        await waitReady(page);
        await page.goto(`${BASE}/semaine`);
      },
    };
  };

  const loaded = async (viewport) => {
    const { context, page, where, step, button, shown, gone, same, shot, title, row, start } = await open(viewport, 'semaine');
    const says = async (day) => (await row(day).getAttribute('aria-label')).split(' : ').slice(1).join(' : ').replace(/\. Ouvrir le jour$/, '');
    const until = async (day, test, what) => {
      for (let i = 0; i < 50; i++) {
        if (test(await says(day))) return;
        await page.waitForTimeout(100);
      }
      report(where.current, what, `${day} : ${await says(day)}`);
    };
    const day = async (name) => {
      await row(name).click();
      await shown(button('Voir toute la journée'), `le panneau de ${name}`);
    };
    const item = async (name) => {
      await button(name).click();
      await shown(button('Retour'), `la vue de ${name}`);
      await page.waitForTimeout(400);
    };
    const close = async () => {
      await page.mouse.click(20, 20);
      await gone(button('Voir toute la journée'), 'le panneau, voile touché');
    };
    const undo = async (text) => {
      await button(`Annuler : ${text}`).click({ timeout: 15_000 }).catch(() => report(where.current, 'annuler', `« Annuler : ${text} » absent`));
      await gone(button(`Annuler : ${text}`), 'la ligne « Annuler »');
    };

    step('jeudi');
    await start('2026-12-31T17:30:00+01:00', 'semaine-chargee');
    await title('47\u00a0%');
    await page.waitForTimeout(500);
    await check(page, where.current);
    await shot('jeudi');
    const rows = await page.locator('[role=button][aria-label$="Ouvrir le jour"]').evaluateAll((els) => els.map((e) => ({
      name: e.getAttribute('aria-label').split(' : ')[0],
      bottom: e.getBoundingClientRect().bottom,
      height: Math.round(e.getBoundingClientRect().height),
      // Chaque nom tient sur une seule ligne, et reste dans la sienne.
      broken: [...e.querySelectorAll('*')].filter((x) => !x.childElementCount && x.textContent.trim() && (x.getBoundingClientRect().height > 26 || x.getBoundingClientRect().bottom > e.getBoundingClientRect().bottom)).map((x) => x.textContent),
      cut: [...e.querySelectorAll('*')].filter((x) => !x.childElementCount && x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent),
    })));
    same('jours', rows.map((r) => r.name), ['Lundi 28 décembre', 'Mardi 29 décembre', 'Mercredi 30 décembre', 'Jeudi 31 décembre', 'Vendredi 1 janvier', 'Samedi 2 janvier', 'Dimanche 3 janvier'].map((x) => x.replace('Vendredi 1 ', rows[4]?.name.includes('1er') ? 'Vendredi 1er ' : 'Vendredi 1 ')));
    same('noms sur deux lignes', rows.flatMap((r) => r.broken), []);
    // Seul un nom plus large que l'écran se coupe, jamais les voisins (vu en faisant le lot : « Push… Dîn… Appeler P… »).
    same('noms coupés', rows.flatMap((r) => r.cut).filter((x) => x !== 'Renouveler l’assurance habitation'), []);
    const tabs = await page.evaluate(() => document.querySelector('[role=tablist], nav')?.getBoundingClientRect().top ?? innerHeight);
    if (rows.at(-1).bottom > tabs + 1) report(where.current, 'écran qui défile', `dimanche dépasse de ${Math.round(rows.at(-1).bottom - tabs)} px : tout doit tenir sans défiler`);
    if (rows.some((r) => r.height < 48)) report(where.current, 'zone de toucher', `lignes de ${rows.map((r) => r.height)} px`);
    // La routine quotidienne n'est pas dans les lignes ; une séance recalée laisse sa trace.
    for (const d of ['Lundi 28', 'Jeudi 31']) if ((await says(d)).includes('Méditation')) report(where.current, 'routine', `« Méditation » dans la ligne de ${d}`);
    await until('Mercredi 30', (t) => t.includes('Pull B, 10:00, recalé à dimanche 3 janvier'), 'trace de la séance recalée');

    step('panneau de mardi');
    await day('Mardi 29');
    await page.waitForTimeout(500);
    for (const t of ['Mardi 29', '50\u00a0%', 'Ce qui revient chaque jour', '0 sur 1']) await expectText(page, where, t, 'du panneau de mardi');
    if (await button('Ajouter').count()) report(where.current, 'ajouter', 'un jour passé propose « Ajouter »');
    await check(page, where.current);
    await shot('mardi');
    await button('Jour suivant').click();
    await expectText(page, where, 'Mercredi 30', 'après « Jour suivant »');
    await expectText(page, where, '→ dim.', 'pour Pull B recalée');
    await button('Jour précédent').click();
    await item('Pull A, 18:00, pas fait');
    await expectText(page, where, ', pas fait', 'de la séance ratée');
    if (await button('Semaine prochaine').count()) report(where.current, 'séance', 'une séance ne change pas de semaine');
    if (!(await button(/^Mettre à lundi/).isDisabled())) report(where.current, 'jour passé', 'lundi est proposé');
    await check(page, `${where.current} · Pull A`);
    await shot('pull-a');
    await button('Retour').click();
    await shown(button('Voir toute la journée'), 'le jour après « Retour »');

    step('recaler');
    await item('Pull A, 18:00, pas fait');
    await button(/^Mettre à samedi/).click();
    await shown(button('Annuler : Pull A\u00a0: samedi'), 'la ligne « Annuler »');
    await until('Samedi 2', (t) => t.includes('Pull A, 18:00'), 'Pull A pas à samedi');
    await until('Mardi 29', (t) => t.includes('Pull A, 18:00, recalé à samedi 2 janvier'), 'pas de trace mardi');
    await gone(button('Retour'), 'le panneau, jour touché');
    await page.waitForTimeout(400);
    if (await button(/^(Retour|Voir toute la journée|Enregistrer)$/).count()) report(where.current, 'relâcher', 'toucher un jour a aussi ouvert autre chose');
    await title('47\u00a0%'); // recaler n'efface pas l'échec
    await check(page, where.current);
    await shot('annuler');
    await undo('Pull A\u00a0: samedi');
    await until('Mardi 29', (t) => t.includes('Pull A, 18:00, pas fait'), 'annuler ne remet pas Pull A');
    await until('Samedi 2', (t) => !t.includes('Pull A'), 'Pull A encore à samedi');

    step('c’était fait');
    await day('Mardi 29');
    await item('Pull A, 18:00, pas fait');
    await button('C’était fait').click();
    await until('Mardi 29', (t) => t.includes('Pull A, 18:00, fait'), 'Pull A pas faite');
    await undo('Pull A\u00a0: fait');
    await until('Mardi 29', (t) => t.includes('Pull A, 18:00, pas fait'), 'annuler ne remet pas Pull A');

    step('supprimer');
    await day('Samedi 2');
    await item('Vidange, sans heure');
    await button('Supprimer').click();
    await until('Samedi 2', (t) => !t.includes('Vidange'), 'Vidange encore là');
    await undo('Vidange\u00a0: supprimé');
    await until('Samedi 2', (t) => t.includes('Vidange'), 'annuler ne remet pas Vidange');

    step('répétition');
    await day('Vendredi 1');
    await item(/^Point d’équipe, 9:00/);
    await shown(button('Supprimer ce jour-là'), '« Supprimer ce jour-là »');
    await button(/^Mettre à dimanche/).click();
    await until('Dimanche 3', (t) => t.includes('Point d’équipe'), 'Point d’équipe pas à dimanche');
    await until('Vendredi 1', (t) => !t.includes('Point d’équipe'), 'Point d’équipe en double');
    await undo('Point d’équipe\u00a0: dimanche');
    await until('Vendredi 1', (t) => t.includes('Point d’équipe'), 'annuler ne remet pas Point d’équipe');

    step('semaine prochaine');
    await day('Samedi 2');
    await item('Vidange, sans heure');
    await button('Semaine prochaine').click();
    await shown(button('Cette semaine'), '« Cette semaine »');
    await check(page, where.current);
    await shot('semaine-prochaine');
    await button(/^Mettre à mardi/).click();
    await until('Samedi 2', (t) => !t.includes('Vidange'), 'Vidange encore à samedi');
    await undo('Vidange\u00a0: mardi prochain');
    await until('Samedi 2', (t) => t.includes('Vidange'), 'annuler ne remet pas Vidange');

    step('ce qui ne bouge pas');
    await day('Jeudi 31');
    await expectText(page, where, 'aujourd’hui', 'du panneau de jeudi');
    await check(page, where.current);
    await shot('jour');
    await item('Push B, 17:00');
    await expectText(page, where, 'Des séries sont déjà notées : elle reste à ce jour.', 'de la séance commencée');
    if (await button(/^Mettre à/).count()) report(where.current, 'séance commencée', 'elle peut changer de jour');
    await check(page, `${where.current} · séance commencée`);
    await button('Retour').click();
    await item('Renouveler l’assurance habitation, sans heure');
    await expectText(page, where, 'Reportée 3 fois. Tu la fais ou tu la supprimes.', 'de la tâche reportée 3 fois');
    await shown(button('C’est fait'), '« C’est fait »');
    await check(page, `${where.current} · reportée`);
    await shot('reportee');
    await button('Retour').click();
    await close();

    step('fiche et journée');
    await day('Vendredi 1');
    await item('Famille, 14:00');
    await button('Changer l’heure').click();
    await shown(fiche(page), 'la fiche');
    await page.waitForTimeout(500);
    await check(page, where.current);
    await shot('fiche');
    await button('Annuler et fermer la fiche').click();
    await gone(fiche(page), 'la fiche');
    await day('Vendredi 1');
    await button('Ajouter').click();
    await shown(fiche(page), 'la fiche d’un nouveau bloc');
    await page.waitForTimeout(500);
    await button('Annuler et fermer la fiche').click();
    await gone(fiche(page), 'la fiche');
    await day('Vendredi 1');
    await button('Voir toute la journée').click();
    await page.waitForURL(/day=2027-01-01/, { timeout: 15_000 }).catch(() => report(where.current, 'lien', '« Voir toute la journée » n’ouvre pas vendredi'));
    await context.close();
  };

  const review = async (viewport) => {
    const { context, page, where, step, button, shown, gone, same, shot, title, row, start } = await open(viewport, 'semaine-bilan');
    const change = page.getByLabel('Que changes-tu la semaine prochaine ?', { exact: true });
    const closeReview = async () => {
      await page.waitForTimeout(600);
      await page.mouse.click(20, 20);
      await gone(page.getByText('Bilan de la semaine', { exact: true }).filter({ visible: true }), 'le bilan');
    };

    step('vendredi');
    await start('2026-11-27T17:00:00+01:00', 'semaine');
    await title('63\u00a0%'); // 5 faites sur 8, vendredi pas compté
    await page.waitForTimeout(500);
    await check(page, where.current);
    await shot('vendredi');
    await shown(page.getByText('Rien de spécial', { exact: true }).filter({ visible: true }).first(), 'le jour sans rien de prévu');
    if (await button('Bilan écrit').count()) report(where.current, 'bilan', '« Bilan écrit » avant de l’avoir écrit');
    await row('Lundi 23').click();
    await shown(page.getByText('Nuit 6 h 50', { exact: true }), 'la nuit de lundi');
    for (const t of ['Humeur bien', 'Habitudes 3 sur 3']) await expectText(page, where, t, 'du panneau de lundi');
    await page.waitForTimeout(500);
    await check(page, `${where.current} · lundi`);
    await shot('lundi');
    await page.mouse.click(20, 20);
    await gone(button('Voir toute la journée'), 'le panneau');

    step('objectifs');
    await button('Objectifs').click();
    await page.waitForURL(/\/objectifs/, { timeout: 15_000 }).catch(() => report(where.current, 'lien', '« Objectifs » n’ouvre pas les objectifs'));
    await btn(page, 'Retour').click();
    await page.waitForURL(/\/semaine/, { timeout: 15_000 }).catch(() => report(where.current, 'retour', 'le retour ne ramène pas à Semaine'));

    step('autres semaines');
    await button('Semaine suivante').click();
    await title('Rien de prévu');
    await expectText(page, where, 'En plus du quotidien, semaine prochaine', 'du ciel');
    await check(page, `${where.current} · suivante`);
    await shot('suivante');
    await button(/Revenir à cette semaine$/).click();
    await title('63\u00a0%');
    await button('Semaine précédente').click();
    await title('50\u00a0%');
    await expectText(page, where, 'Planning tenu, semaine dernière', 'du ciel');
    // Son bilan, écrit : une ligne sous l'image, et l'écran tient toujours. Il se relit, sans champ.
    await check(page, `${where.current} · précédente`);
    await shot('precedente');
    await button('Bilan écrit').click();
    await shown(page.getByText('Téléphone hors de la chambre', { exact: true }).filter({ visible: true }), 'le bilan de la semaine dernière');
    if (await change.count()) report(where.current, 'bilan', 'le bilan d’une semaine passée se modifie');
    await page.waitForTimeout(600);
    await check(page, `${where.current} · bilan relu`);
    await shot('bilan-relu');
    await closeReview();

    // Dimanche : « Faire », sur Aujourd'hui, ouvre directement le bilan.
    step('dimanche');
    await page.clock.setFixedTime(new Date('2026-11-29T18:00:00+01:00'));
    await gotoToday(page);
    await button('Faire le bilan de la semaine').click();
    await change.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'bilan', '« Faire » n’ouvre pas le bilan'));
    await expectText(page, where, 'Téléphone hors de la chambre', 'du bilan (engagement de la semaine dernière)');
    await page.waitForTimeout(600);
    await check(page, where.current);
    await shot('bilan');
    await change.fill('Couché avant 23 h');
    await closeReview();
    await shown(button('Bilan écrit'), '« Bilan écrit » après la réponse');
    await check(page, `${where.current} · écrit`);
    const over = await row('Dimanche 29').evaluate((e) => Math.round(e.getBoundingClientRect().bottom - (document.querySelector('[role=tablist], nav')?.getBoundingClientRect().top ?? innerHeight)));
    if (over > 1) report(where.current, 'écran qui défile', `dimanche dépasse de ${over} px avec « Bilan écrit »`);
    await shot('bilan-ecrit');
    await button('Bilan écrit').click();
    await change.waitFor({ timeout: 15_000 });
    same('bilan gardé', await change.inputValue(), 'Couché avant 23 h');
    await context.close();
  };

  const list = async (viewport) => {
    const { context, page, where, step, button, shown, gone, same, shot, title, row, start } = await open(viewport, 'semaine-liste');
    const until = async (name, test, what) => {
      for (let i = 0; i < 50; i++) {
        if (test((await row(name).getAttribute('aria-label').catch(() => '')) ?? '')) return;
        await page.waitForTimeout(100);
      }
      report(where.current, what, `${name} : ${await row(name).getAttribute('aria-label').catch(() => 'absent')}`);
    };
    const whole = button(/de plus\. Voir toute la liste$/);
    /** Touche une tâche, dans la liste ou dans la liste entière. */
    const take = async (name) => {
      const it = button(new RegExp(`^Caler ${name}`));
      if (!(await it.count())) await whole.click();
      await it.last().click();
      await shown(button('Ne rien changer'), `« quel jour ? » pour ${name}`);
      await gone(page.getByRole('heading', { name: /^À caler/ }), 'la liste entière');
    };
    const undo = async (text) => {
      await button(`Annuler : ${text}`).click({ timeout: 15_000 }).catch(() => report(where.current, 'annuler', `« Annuler : ${text} » absent`));
      await shown(page.getByText('À caler cette semaine', { exact: true }).filter({ visible: true }), 'le titre de la liste après « Annuler »');
    };
    /** Toutes les tâches de la liste, dans l'ordre. */
    const all = async () => {
      const more = await whole.count();
      if (more) {
        await whole.click();
        await page.waitForTimeout(500);
      }
      const names = await button(/^Caler /).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').slice(6)));
      if (more) {
        await page.mouse.click(20, 20);
        await page.waitForTimeout(500);
      }
      return [...new Set(names)];
    };
    /** La liste se relit un instant après l'action : on attend qu'elle dise ce qui est attendu. */
    const listIs = async (what, want) => {
      let got;
      for (let i = 0; i < 10; i++) {
        got = await all();
        if (JSON.stringify(got) === JSON.stringify(want)) return;
        await page.waitForTimeout(300);
      }
      same(what, got, want);
    };
    const place = (day) => button(new RegExp(`^Caler à ${day}`)).click();
    const fits = async () => {
      const measure = () => page.evaluate(() => Math.round(Math.max(...[...document.querySelectorAll('[role=button][aria-label$="Ouvrir le jour"], [role=button][aria-label^="Caler à"]')].map((e) => e.getBoundingClientRect().bottom)) - (document.querySelector('[role=tablist], nav')?.getBoundingClientRect().top ?? innerHeight)));
      let over = await measure();
      for (let i = 0; over > 1 && i < 20; i++) {
        await page.waitForTimeout(100);
        over = await measure();
      }
      if (over > 1) report(where.current, 'écran qui défile', `dimanche dépasse de ${over} px`);
    };
    const start4 = ['Banque, pas fait', 'Appeler Paul, pas fait', 'Pull A, pas fait', 'Cadeau Paul', 'Trier photos', 'Résilier box', 'Comparer les assurances de la voiture et de la moto'];

    step('liste');
    await start('2026-12-31T17:30:00+01:00', 'semaine-chargee');
    await title('47\u00a0%');
    await shown(page.getByText('À caler cette semaine', { exact: true }).filter({ visible: true }), 'le titre de la liste');
    await fits();
    await whole.click();
    await shown(page.getByText('raté mardi', { exact: true }), '« raté mardi » dans la liste entière');
    await page.waitForTimeout(500);
    await check(page, where.current);
    await shot('entiere');
    await page.mouse.click(20, 20);
    await gone(page.getByText('raté mardi', { exact: true }), 'la liste entière');
    await listIs('tâches', start4);

    // Toucher la tâche puis le jour : rien ne bouge sous le doigt, les jours passés sont éteints.
    step('caler');
    const top = async (l) => Math.round((await l.boundingBox())?.y ?? 0);
    const before = await top(row('Samedi 2'));
    await take('Cadeau Paul');
    await expectText(page, where, 'Cadeau Paul', 'de la tâche touchée');
    await expectText(page, where, ': quel jour ?', 'de la tâche touchée');
    if (!(await button(/^Caler à mercredi 30/).isDisabled())) report(where.current, 'jour passé', 'mercredi peut recevoir une tâche');
    if (Math.abs((await top(button(/^Caler à samedi 2/))) - before) > 1) report(where.current, 'lignes qui bougent', `samedi passe de ${before} à ${await top(button(/^Caler à samedi 2/))} px`);
    await fits();
    await check(page, where.current);
    await shot('quel-jour');
    await button('Ne rien changer').click();
    await listIs('rien changé', start4);
    await take('Cadeau Paul');
    await place('samedi 2');
    await until('Samedi 2', (t) => t.includes('Cadeau Paul'), 'Cadeau Paul pas à samedi');
    if (await button('Voir toute la journée').count()) report(where.current, 'panneau', 'caler une tâche a aussi ouvert le jour');
    await shown(button('Annuler : Cadeau Paul\u00a0: samedi'), '« Annuler » à la place du titre');
    await check(page, `${where.current} · fait`);
    await shot('annuler');
    await listIs('calée, elle quitte la liste', start4.filter((x) => x !== 'Cadeau Paul'));
    // Quitter l'onglet oublie la tâche touchée.
    await take('Trier photos');
    await page.getByRole('link', { name: 'Journal' }).filter({ visible: true }).first().click();
    await page.waitForURL(/\/journal/, { timeout: 15_000 });
    await shown(loupe(page).filter({ visible: true }), 'le Journal'); // l'adresse change avant l'écran
    await page.getByRole('link', { name: 'Semaine' }).filter({ visible: true }).first().click();
    await shown(button(/^Caler Banque/), 'la liste au retour dans l’onglet');
    if (await button('Ne rien changer').count()) report(where.current, 'onglet quitté', '« quel jour ? » est encore là au retour');
    // Un raté garde son heure et sa trace.
    await take('Pull A');
    if (await button('Semaine prochaine').count()) report(where.current, 'séance', 'une séance ne change pas de semaine');
    await place('dimanche 3');
    await until('Dimanche 3', (t) => t.includes('Pull A, 18:00'), 'Pull A pas à dimanche');
    await undo('Pull A\u00a0: dimanche');
    await until('Dimanche 3', (t) => !t.includes('Pull A'), 'Pull A encore à dimanche');

    step('actions');
    await take('Trier photos');
    await button('C’est fait').click();
    await until('Jeudi 31', (t) => t.includes('Trier photos, fait'), 'Trier photos pas faite aujourd’hui');
    await undo('Trier photos\u00a0: fait');
    await until('Jeudi 31', (t) => !t.includes('Trier photos'), 'Trier photos encore à jeudi');
    await take('Appeler Paul');
    await expectText(page, where, ': reportée 3 fois', 'd’une tâche qui ne se reporte plus');
    if (await button('Semaine prochaine').count()) report(where.current, 'reportée 3 fois', 'elle peut encore changer de semaine');
    if (!(await button(/^Caler à samedi 2/).isDisabled())) report(where.current, 'reportée 3 fois', 'elle peut encore changer de jour');
    await check(page, `${where.current} · reportée 3 fois`);
    await button('C’est fait').click();
    await until('Jeudi 31', (t) => t.includes('Appeler Paul, fait'), 'Appeler Paul pas faite aujourd’hui');
    await undo('Appeler Paul\u00a0: fait');
    await until('Jeudi 31', (t) => t.includes('Appeler Paul') && !t.includes('Appeler Paul, fait'), 'Appeler Paul encore faite');
    await take('Résilier box');
    await button('Supprimer').click();
    await undo('Résilier box\u00a0: supprimé');
    await listIs('annuler', start4.filter((x) => x !== 'Cadeau Paul'));
    // Un raté passe à la semaine prochaine sur un jour ; une tâche sans jour, telle quelle.
    await take('Banque');
    await button('Semaine prochaine').click();
    await expectText(page, where, 'En plus du quotidien, semaine prochaine', 'pour choisir le jour');
    await shown(button('Cette semaine'), '« Cette semaine »');
    await fits();
    await check(page, `${where.current} · semaine prochaine`);
    await shot('semaine-prochaine');
    await place('mardi 5');
    await undo('Banque\u00a0: mardi prochain');
    await until('Lundi 28', (t) => t.includes('Banque, pas fait'), 'Banque pas revenue');
    await take('Trier photos');
    await button('Semaine prochaine').click();
    await shown(button('Annuler : Trier photos\u00a0: semaine prochaine'), '« Annuler »');
    await button('Semaine suivante').click();
    await shown(button('Caler Trier photos'), 'Trier photos dans la semaine prochaine');
    await fits();
    await check(page, `${where.current} · suivante`);
    await shot('suivante');

    step('ajouter');
    await button('Semaine suivante').click();
    await shown(page.getByText('Tout est calé', { exact: true }).filter({ visible: true }), '« Tout est calé »');
    await button('Ajouter une tâche de la semaine').click();
    const field = page.getByLabel('Nouvelle tâche de la semaine', { exact: true });
    await shown(field, 'le champ');
    await field.press('Enter'); // vide : il se ferme
    await gone(field, 'le champ vide après Entrée');
    await button('Ajouter une tâche de la semaine').click();
    for (const [i, name] of ['Mal-de-tête #été', 'Vidange', 'Colis', 'Banque', 'Lampe', 'Vélo'].entries()) {
      await field.fill(name);
      if (i % 2) await button('Ajouter').click();
      else await field.press('Enter');
      if (i < 5) await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Nouvelle tâche de la semaine' && !document.activeElement.value, null, { timeout: 15_000 }).catch(() => report(where.current, 'champ', `il ne reste pas ouvert et vide après « ${name} »`));
      if (i === 2) {
        await check(page, `${where.current} · champ`);
        await shot('champ');
      }
    }
    await gone(field, 'le champ après la sixième tâche');
    await button('Ajouter une tâche de la semaine').click();
    await expectText(page, where, '6 au plus. Cale ou supprime d’abord.', 'à la septième tâche');
    await check(page, `${where.current} · six`);
    await shot('six');
    await listIs('six tâches', ['Mal-de-tête #été', 'Vidange', 'Colis', 'Banque', 'Lampe', 'Vélo']);
    await fits();

    // Une semaine passée n'a pas de liste.
    step('semaine passée');
    await button(/Revenir à cette semaine$/).click();
    await shown(button(/^Caler Banque/), 'la liste de cette semaine');
    await button('Semaine précédente').click();
    await expectText(page, where, 'Planning tenu, semaine dernière', 'du ciel');
    if (await button('Ajouter une tâche de la semaine').count()) report(where.current, 'liste', 'une semaine passée a une liste à caler');

    // Vu sur le téléphone : ratée lundi, calée aujourd'hui à son heure, elle restait à caler.
    step('calée aujourd’hui');
    await start('2026-12-31T08:30:00+01:00', 'semaine-ratee');
    await shown(button('Caler Relire contrat, pas fait'), 'la tâche ratée dans la liste');
    // Sans heure, reportée depuis lundi, puis mise à 10:00 aujourd'hui : déjà calée.
    await listIs('déjà calée', ['Relire contrat, pas fait']);
    await expectText(page, where, 'Relancer Léa → jeu.', 'de la ligne de lundi');
    await take('Relire contrat');
    await place('jeudi 31');
    await until('Jeudi 31', (t) => t.includes('Relire contrat, 14:00'), 'Relire contrat pas à jeudi, à son heure');
    await gone(button(/^Caler Relire contrat/), 'la tâche calée aujourd’hui');
    await expectText(page, where, 'Relire contrat → jeu.', 'de la ligne de lundi');
    await check(page, where.current);
    await shot('calee-aujourdhui');
    await undo('Relire contrat\u00a0: jeudi');
    await shown(button('Caler Relire contrat, pas fait'), 'la tâche après « Annuler »');
    await context.close();
  };

  await together([phone, VIEWPORTS.petit].flatMap((v) => [loaded(v), review(v), list(v)]));
}
