import { ANALYSIS, BASE, MORNING, OUT, VIEWPORTS, check, openAnalysis, report, waitReady, watchConsole } from '../outils.mjs';

/** Lot 35 : écran Sommeil (un toucher depuis l'Analyse) et « Séances, nuits et énergie » de l'écran Sport, avec puis sans assez de jours. */
export async function sommeilPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.maquette, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'lot 35 · Sommeil' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=sommeil`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse`);
  const visible = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
  const expectAll = async (texts) => {
    for (const text of texts) if ((await visible(text).count()) !== 1) report(where.current, 'texte', `« ${text} » attendu 1 fois, trouvé ${await visible(text).count()} fois`);
  };
  // Chaque libellé et sa valeur sont sur la même ligne.
  const expectLines = async (lines) => {
    for (const [label, value] of lines) {
      const row = visible(label).locator('..');
      const text = (await row.count()) === 1 ? await row.innerText() : 'absent';
      if (!text.endsWith(value)) report(where.current, 'comparaison', `« ${label} » : « ${value} » attendu, trouvé « ${text} »`);
    }
  };
  // Une barre est rouge, et sous la ligne pointillée, exactement quand la durée est de moins de 6 h.
  const checkBars = async (prefix, count, short) => {
    const bars = await page.locator(`[aria-label^="${prefix}"]`).filter({ visible: true }).evaluateAll((els) =>
      els.map((e) => ({ label: e.getAttribute('aria-label'), top: e.firstElementChild.getBoundingClientRect().top, color: getComputedStyle(e.firstElementChild).backgroundColor })));
    const line = await page.getByTestId('six-heures').filter({ visible: true }).evaluate((e) => e.getBoundingClientRect().bottom);
    if (bars.length !== count) report(where.current, 'barres', `${bars.length} barres (${count} attendues)`);
    const red = bars.filter((b) => b.color === 'rgb(224, 122, 99)');
    if (red.length !== short) report(where.current, 'barres', `${red.length} barres rouges (${short} attendues)`);
    for (const b of bars) {
      const less = Number(b.label.match(/ : (\d+) h/)?.[1]) < 6;
      if (red.includes(b) !== less || b.top > line + 1 !== less) report(where.current, 'ligne des 6 h', `« ${b.label} » : haut à ${b.top}, ligne à ${line}, ${b.color}`);
    }
  };
  const back = async () => {
    await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
    await visible(ANALYSIS).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(400);
  };
  const LINK = 'Un lien, pas forcément une cause.';
  for (const [size, vp] of [['390', VIEWPORTS.maquette], ['360', VIEWPORTS.petit]]) {
    await page.setViewportSize(vp);
    where.current = `lot 35 · ${size} px`;
    const label = await openAnalysis(page, where, 'Sommeil', '30 derniers jours');
    if (!label.replace(/\u00a0/g, ' ').startsWith('Sommeil : 7 h 27 par nuit · 5 nuits de moins de 6 h. · Humeur du soir : 2,0/5 après moins de 6 h, 3,8/5 sinon.')) report(where.current, 'ligne', `ligne Sommeil inattendue : « ${label} »`);
    await expectAll(['7 h 27', '0,5 réveil par nuit · 27 nuits notées', 'aujourd’hui', LINK]);
    await checkBars('Nuit, réveil le', 27, 5);
    await expectLines([['Nuit de 6 h ou plus (21 jours)', '3,8/5'], ['Nuit de moins de 6 h (5 jours)', '2,0/5'], ['0 ou 1 réveil (21 jours)', '3,5/5'], ['2 réveils ou plus (4 jours)', '3,0/5']]);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/sommeil-${size}.png`, fullPage: true });
    await back();
    await openAnalysis(page, where, 'Sport', '30 derniers jours');
    await expectAll(['Séances, nuits et énergie', LINK]);
    // La nuit qui compte est celle qui suit la séance ; la séance d'aujourd'hui, pas encore faite, ne compte pas.
    await expectLines([['Séance la veille (6 jours)', '6 h 30'], ['Pas de séance la veille (21 jours)', '7 h 43'], ['Séance la veille (4 jours)', '2,0/5'], ['Pas de séance la veille (4 jours)', '4,0/5'], ['Après 6 h ou plus (6 jours)', '5 sur 6'], ['Après moins de 6 h (3 jours)', '1 sur 3']]);
    await check(page, `${where.current} · Sport`);
    await page.screenshot({ path: `${OUT}/sommeil-sport-${size}.png`, fullPage: true });
    await back();
  }
  where.current = 'lot 35 · 90 j';
  await page.getByRole('button', { name: 'Période : 90 jours' }).click();
  await page.waitForTimeout(400);
  await openAnalysis(page, where, 'Sommeil', '90 derniers jours');
  await expectAll(['en cours']);
  await checkBars('Semaine du', 7, 1);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/sommeil-90j.png`, fullPage: true });

  // Pas assez de jours : une phrase dit ce qui manque, aucune moyenne.
  where.current = 'lot 35 · pas assez de jours';
  await page.goto(`${BASE}/?seed=humeur`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse-sommeil`);
  await visible('Tes nuits').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(400);
  await expectAll(['Pas encore de quoi comparer\u00a0: il manque 1 soir après une nuit de 6 h ou plus et 1 soir après une nuit de moins de 6 h.', 'Pas encore de quoi comparer\u00a0: il manque 2 soirs après 2 réveils ou plus.']);
  if (await page.getByText(/\/5$/).filter({ visible: true }).count()) report(where.current, 'chiffre en trop', 'une moyenne est affichée sans assez de jours');
  if (await visible(LINK).count()) report(where.current, 'texte en trop', `« ${LINK} » sans comparaison`);
  await expectAll(['0 réveil par nuit · 4 nuits notées']);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/sommeil-manque.png`, fullPage: true });
  await context.close();
}
