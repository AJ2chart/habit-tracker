import { BASE, MORNING, OUT, VIEWPORTS, check, expectText, openAnalysis, report, waitReady, watchConsole } from '../outils.mjs';

/** Lot 31 : points communs des jours difficiles (30 j), rien en commun (90 j), extrait de la note du soir sur deux lignes au plus. */
export async function humeurPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.maquette, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'lot 31 · Humeur' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=humeur`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse`);
  await openAnalysis(page, where, 'Humeur', '30 derniers jours');
  const visible = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
  const title = 'Points communs de tes jours difficiles';
  for (const [size, vp] of [['390', VIEWPORTS.maquette], ['360', VIEWPORTS.petit]]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(400);
    // Chaque point commun et son nombre sont sur la même ligne.
    for (const [label, count] of [['Nuit de moins de 6 h', '3 sur 3'], ['#mal-de-tête', '3 sur 4'], ['Séance sautée la veille ou le jour même', '2 sur 4']]) {
      const row = visible(label).locator('..');
      const text = (await row.count()) === 1 ? await row.innerText() : 'absent';
      if (!text.includes(count)) report(where.current, 'point commun', `« ${label} » : « ${count} » attendu en ${size} px, trouvé « ${text} »`);
    }
    const [top, list] = await Promise.all([visible(title).boundingBox(), visible('Jours difficiles').boundingBox()]);
    if (!top || !list || top.y >= list.y) report(where.current, 'ordre', 'les points communs ne sont pas au-dessus des jours difficiles');
    // Extraits : la raison se lit sans ouvrir le jour, deux lignes au plus ; des étiquettes seules ne sont pas répétées.
    await expectText(page, where, 'Réunion interminable, puis dispute au téléphone. #Mal-de-tête', 'des jours difficiles');
    const long = await page.getByText(/^Rien avancé de la journée\. Je me suis couché/).filter({ visible: true }).boundingBox();
    if (!long || long.height > 41 || long.height < 39) report(where.current, 'extrait', `la longue note devrait tenir sur deux lignes (${long?.height} px) en ${size} px`);
    if (await visible('#mal-de-tête #été').count()) report(where.current, 'extrait en trop', 'une note faite d’étiquettes seules est répétée');
    await check(page, `${where.current} · ${size} px`);
    await page.screenshot({ path: `${OUT}/humeur-points-communs-${size}.png`, fullPage: true });
  }
  await page.goto(`${BASE}/analyse-humeur?periode=90`);
  await page.getByText(/^Rien ne revient au moins un jour sur deux/).filter({ visible: true }).waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'texte absent', 'rien en commun sur 90 jours : phrase absente'));
  await check(page, `${where.current} · 90 j`);
  await context.close();
}
