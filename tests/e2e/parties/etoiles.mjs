import { BASE, EVENING, JOURNAL_SEARCH, OUT, VIEWPORTS, check, loupe, openJournalSearch, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 50 : onglet Journal. Un point par soir sur 30 jours, à la couleur de l'humeur, cercle vide si pas écrit ; une
 * entrée par jour, soirs oubliés compris ; recherche et filtres derrière la loupe, refermés sans rien laisser.
 */
export async function etoilesPass(browser) {
  for (const vp of ['telephone', 'petit']) {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (t) => (where.current = `Journal · ${VIEWPORTS[vp].width} px · ${t}`);
    const shot = (name) => page.screenshot({ path: `${OUT}/etoiles-${name}-${VIEWPORTS[vp].width}.png` });
    const button = (name) => page.getByRole('button', { name }).filter({ visible: true });
    const need = async (loc, what) => {
      if (!(await loc.first().waitFor({ timeout: 10_000 }).then(() => true, () => false))) report(where.current, 'absent', what);
    };
    const sky = page.getByRole('img', { name: /^Un point par soir/ });
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(EVENING));
    step('ciel');
    await page.goto(`${BASE}/?seed=etoiles`);
    await waitReady(page);
    await page.goto(`${BASE}/journal`);
    await loupe(page).waitFor({ timeout: 60_000 });
    await need(page.getByText('28 sur 30', { exact: true }), '« 28 sur 30 » (deux soirs oubliés, ce soir pas encore compté)');
    // Les points, dans l'ordre : dix par rangée, du plus ancien au plus récent.
    const dots = await sky.evaluate((el) =>
      [...el.querySelectorAll('*')].filter((e) => !e.children.length).map((e) => {
        const [s, r] = [getComputedStyle(e), e.getBoundingClientRect()];
        return { color: s.backgroundColor, empty: parseFloat(s.borderTopWidth) > 0, x: Math.round(r.x), y: Math.round(r.y), size: r.width };
      }),
    );
    const lines = new Set(dots.map((d) => d.y)).size;
    if (dots.length !== 30 || lines !== 3) report(where.current, 'points', `${dots.length} points sur ${lines} rangées (attendu : 30 sur 3)`);
    const ago = (i) => dots[30 - i];
    if (dots.map((d, i) => (d.empty ? 30 - i : null)).filter(Boolean).join() !== '11,5') report(where.current, 'cercles vides', 'attendus il y a 11 et 5 jours');
    for (const [i, color] of [[1, 'rgb(143, 203, 90)'], [2, 'rgb(229, 72, 77)'], [3, 'rgb(213, 209, 199)'], [4, 'rgb(61, 190, 110)']])
      if (ago(i)?.color !== color) report(where.current, 'couleur du soir', `il y a ${i} j : ${ago(i)?.color} au lieu de ${color}`);
    // Les points restent au-dessus des collines (96 px en bas d'un ciel de 300).
    if (Math.max(...dots.map((d) => d.y + d.size)) > 300 - 96 + 12) report(where.current, 'points sur les collines', `bas des points : ${Math.max(...dots.map((d) => d.y + d.size))} px`);
    if (await page.getByLabel(JOURNAL_SEARCH).count()) report(where.current, 'recherche visible', 'le champ de recherche doit attendre la loupe');
    await need(button(/^Mardi 24 novembre, humeur bien, habitudes 2 sur 3, Lire 20 pages : échec/), 'entrée d’hier : humeur, habitudes, note');
    await need(button(/^Lundi 23 novembre, humeur difficile, habitudes 0 sur 3, /), 'entrée d’un soir d’échec');
    await need(button(/^Vendredi 20 novembre, Pas écrit\. Déplier$/), 'soir oublié « Pas écrit »');
    await need(page.getByText('Pas écrit.', { exact: true }), '« Pas écrit. »');
    if (await button(/^Mercredi 25 novembre/).count()) report(where.current, 'jour en trop', 'aujourd’hui, rien de noté : pas d’entrée');
    await check(page, where.current);
    await shot('ciel');

    step('entrée dépliée');
    await button(/^Jeudi 19 novembre, .* Déplier$/).click();
    await need(page.getByText('CHECK-IN DU MATIN', { exact: true }), 'détail du jour');
    await check(page, where.current);
    await shot('detail');
    await button(/^Jeudi 19 novembre, .* Replier$/).click();

    step('recherche');
    const box = await loupe(page).boundingBox();
    if (!box || box.width < 44 || box.height < 44) report(where.current, 'zone de toucher', `loupe : ${box?.width}×${box?.height}`);
    await openJournalSearch(page);
    const field = page.getByLabel(JOURNAL_SEARCH);
    if (!(await field.evaluate((e) => e === document.activeElement))) report(where.current, 'champ inactif', 'la loupe n’ouvre pas le clavier');
    await field.fill('TÉLÉPHONE');
    await need(page.getByText('1 jour trouvé pour « TÉLÉPHONE »', { exact: true }), 'résultat de la recherche');
    await check(page, where.current);
    await shot('recherche');
    await field.fill('');
    await button('Jours difficiles').click();
    await need(page.getByText(/^\d+ jours trouvés$/), 'filtre « Jours difficiles »');
    if (await page.getByText('Pas écrit.', { exact: true }).filter({ visible: true }).count()) report(where.current, 'jour vide filtré', 'un soir pas écrit passe le filtre « Jours difficiles »');

    step('recherche fermée');
    await button('Fermer la recherche').click();
    await need(sky, 'ciel revenu');
    await need(page.getByText('Pas écrit.', { exact: true }), 'liste complète revenue');
    await openJournalSearch(page);
    if ((await field.inputValue()) || (await page.getByText(/trouvés?/).count())) report(where.current, 'recherche gardée', 'l’ancienne recherche est encore là');
    await button('Fermer la recherche').click();

    // Étiquette touchée dans un jour déplié : recherche ouverte dessus, sans sortir le clavier.
    step('étiquette');
    await button(/^Mardi 24 novembre, .* Déplier$/).click();
    await page.getByText('#téléphone', { exact: true }).last().click();
    await need(page.getByText('1 jour trouvé pour « #téléphone »', { exact: true }), 'recherche de l’étiquette');
    if (await field.evaluate((e) => e === document.activeElement)) report(where.current, 'clavier sorti', 'une étiquette ne doit pas ouvrir le clavier');

    // Ce soir : check-in fait mais journal pas écrit, puis journal écrit.
    step('ce soir');
    await page.goto(`${BASE}/`);
    await button('Écrire une note').first().click();
    await page.getByLabel('Nouvelle note', { exact: true }).fill('Une note du jour');
    await button('Ajouter la note').click();
    await button('Une note du jour').first().waitFor({ timeout: 30_000 });
    await page.goto(`${BASE}/journal`);
    await loupe(page).waitFor({ timeout: 60_000 });
    await need(page.getByText('Pas encore écrit.', { exact: true }), '« Pas encore écrit. » aujourd’hui');
    await need(page.getByText('28 sur 30', { exact: true }), 'ce soir pas compté comme oublié');
    await check(page, where.current);
    await context.close();
  }
}
