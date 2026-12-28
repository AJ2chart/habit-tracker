import { BASE, MORNING, VIEWPORTS, check, loupe, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Journal en liste (chantier « fluidité », lot F4) : avec un an de jours affichés, seules les cartes de mois
 * proches de l'écran sont dessinées ; en défilant jusqu'en bas, la plus ancienne apparaît.
 */
export async function listePass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Journal en liste' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await page.goto(`${BASE}/journal`);
  await loupe(page).waitFor({ timeout: 60_000 });
  const more = page.getByRole('button', { name: /^Afficher plus \(\d+\)$/ });
  for (let i = 0; i < 20 && (await more.count()); i++) {
    await more.click();
    await page.waitForTimeout(400);
  }
  if (await more.count()) report(where.current, 'afficher plus', '« Afficher plus » encore là après 20 appuis');
  const months = () => page.getByText(/^[A-ZÉ][a-zéû]+ \d{4}$/).count();
  const drawn = await months();
  if (drawn >= 12) report(where.current, 'liste non allégée', `${drawn} cartes de mois dessinées d’un coup (attendu : seulement celles près de l’écran)`);
  // Défile jusqu'en bas (défilement de la liste, ancêtre de la loupe) : le mois le plus ancien apparaît.
  const oldest = 'Novembre 2025';
  for (let i = 0; i < 40 && !(await page.getByText(oldest, { exact: true }).count()); i++) {
    await loupe(page).evaluate((el) => {
      for (let p = el.parentElement; p; p = p.parentElement)
        if (p.scrollHeight > p.clientHeight + 1 && getComputedStyle(p).overflowY !== 'visible') return void (p.scrollTop += 2000);
    });
    await page.waitForTimeout(300);
  }
  if (!(await page.getByText(oldest, { exact: true }).count())) report(where.current, 'fin de liste absente', `« ${oldest} » jamais affiché en défilant jusqu’en bas`);
  else await check(page, `${where.current} · bas de la liste`);
  await context.close();
}
