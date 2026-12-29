import { databaseIdle } from '../base.mjs';
import { BASE, OUT, VIEWPORTS, btn, report, waitReady, watchConsole } from '../outils.mjs';

/** Lot 64e : base lente. Aujourd'hui s'affiche d'un seul coup ; un toucher pendant un enregistrement est suivi d'effet. */
export async function lenteurPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Base lente · Aujourd’hui' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date('2026-11-25T08:00:00'));
  await page.goto(`${BASE}/?seed=programme-regle`);
  await waitReady(page);
  // Place de « Pull A » relevée à chaque image depuis l'ouverture : elle ne bouge plus une fois affichée.
  await context.addInitScript(() => {
    window.__lenteur = 100;
    window.__places = [];
    const look = () => {
      const row = [...document.querySelectorAll('[role=button]')].find((e) => /^Pull A, .*Ouvrir$/.test(e.getAttribute('aria-label') ?? ''));
      const y = row && Math.round(row.getBoundingClientRect().y);
      if (row && window.__places.at(-1) !== y) window.__places.push(y);
      requestAnimationFrame(look);
    };
    look();
  });
  await page.goto(`${BASE}/`);
  const row = page.getByRole('button', { name: /^Pull A, .*Ouvrir$/ }).filter({ visible: true }).first();
  await row.waitFor({ timeout: 60_000 });
  await page.getByText('Aucune sauvegarde pour l’instant ›').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'repère absent', 'pas de rappel de sauvegarde : ce test ne vérifie plus rien'));
  await page.waitForTimeout(500);
  const places = await page.evaluate(() => window.__places);
  if (places.length !== 1) report(where.current, 'liste qui bouge', `« Pull A » s’affiche puis change de place : ${places.join(' → ')} px`);

  /** Séance ouverte, une série notée, puis une autre encore en cours d'enregistrement quand le menu s'ouvre. */
  let clock = Date.parse('2026-11-25T08:00:00');
  const validate = btn(page, 'Valider la série');
  const saving = async () => {
    await page.evaluate(() => { window.__lenteur = 0; });
    await row.click();
    await btn(page, 'Commencer la séance').click();
    await validate.click();
    await btn(page, 'Passer le repos').click();
    await databaseIdle(page);
    await page.clock.setFixedTime(new Date((clock += 60_000))); // une série validée trop vite demande confirmation
    await page.evaluate(() => { window.__lenteur = 700; });
    await validate.click();
    await btn(page, 'Options de la séance').click();
  };

  // Première série d'une séance : le menu s'ouvre complet, sans ligne qui s'ajoute et pousse les autres sous le doigt.
  where.current = 'Base lente · menu de la séance';
  await page.evaluate(() => { window.__lenteur = 0; });
  await row.click();
  await btn(page, 'Commencer la séance').click();
  await validate.waitFor();
  await page.evaluate(() => {
    window.__lenteur = 700;
    window.__menus = [];
    const look = () => {
      const names = [...document.querySelectorAll('[role=button]')].map((e) => e.getAttribute('aria-label')).filter((n) => ['Modifier la séance', 'Finir maintenant', 'Annuler la séance'].includes(n)).join(', ');
      if (names && window.__menus.at(-1) !== names) window.__menus.push(names);
      requestAnimationFrame(look);
    };
    look();
  });
  await validate.click();
  await btn(page, 'Options de la séance').click();
  await btn(page, 'Finir maintenant').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'menu absent', '« ··· » touché pendant l’enregistrement n’ouvre pas le menu complet'));
  const menus = await page.evaluate(() => window.__menus);
  if (menus.length > 1) report(where.current, 'menu qui bouge', `lignes du menu : ${menus.join(' → ')}`);
  await btn(page, 'Annuler la séance').click();
  await btn(page, 'Annuler la séance').last().click();
  await row.waitFor({ timeout: 30_000 });
  await databaseIdle(page);
  await page.clock.setFixedTime(new Date((clock += 60_000)));

  where.current = 'Base lente · Annuler la séance';
  await saving();
  await btn(page, 'Annuler la séance').click();
  await btn(page, 'Annuler la séance').last().click();
  const back = await row.waitFor({ timeout: 30_000 }).then(() => true, () => false);
  if (!back) {
    report(where.current, 'toucher ignoré', '« Annuler la séance » touché pendant l’enregistrement d’une série n’annule pas la séance');
    return context.close();
  }
  await databaseIdle(page);

  where.current = 'Base lente · Finir maintenant';
  await saving(); // « Commencer la séance » : l'annulation a bien effacé les séries, dont celle qui s'enregistrait
  await btn(page, 'Finir maintenant').click();
  await page.getByText(/^Arrêtée à \d+ séries? sur 17/).or(page.getByText(/sur 10$/)).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'toucher ignoré', '« Finir maintenant » touché pendant l’enregistrement d’une série ne finit pas la séance'));
  await page.screenshot({ path: `${OUT}/lenteur-fin.png` });
  await context.close();
}
