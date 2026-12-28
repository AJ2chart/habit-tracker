import { BASE, MORNING, OUT, VIEWPORTS, btn, check, expectText, fiche, gotoToday, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 18 : bloc avec pratique. Demain (données extrêmes), toucher le rond de « Méditation guidée » (icône de sa
 * tuile : testée dans tests/logic.test.ts) ouvre son détail (pratique, « Lancer », « Modifier le bloc ») ; « Lancer » ouvre le minuteur du
 * préréglage ; quitter sans terminer ne coche rien ; « Terminer » coche le bloc et la pratique compte dans l'Analyse.
 * « Souffle du soir » (préréglage supprimé) montre le préréglage par défaut de sa tuile.
 */
export async function pratiquePass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Pratique · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  const tomorrow = async () => {
    await gotoToday(page);
    await btn(page, 'Jour suivant').click();
    await page.getByRole('button', { name: /^Méditation guidée, 07:00 à 07:10/ }).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(400);
  };
  const ring = () => page.getByRole('button', { name: /^Méditation guidée, 07:00 à 07:10/ }).filter({ visible: true }).first();

  where.current = 'Pratique · rond du bloc';
  await tomorrow().catch(() => report(where.current, 'bloc absent', '« Méditation guidée » absent de demain'));
  if (!(await ring().count())) return context.close();
  await check(page, where.current);

  where.current = 'Pratique · détail du bloc';
  await ring().click();
  const launch = btn(page, 'Lancer : Méditation · 10 min');
  await launch.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'lancer absent', 'le détail du bloc n’affiche pas « Lancer »'));
  await expectText(page, where, 'Méditation · 10 min', 'dans le détail du bloc (durée pas répétée)');
  if (!(await btn(page, 'Modifier le bloc').count())) report(where.current, 'modifier absent', '« Modifier le bloc » absent du détail');
  await page.waitForTimeout(500); // fiche ouverte en entier
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/pratique-detail.png` });
  // « Modifier le bloc » ouvre la fiche, avec sa pratique.
  await btn(page, 'Modifier le bloc').click();
  await fiche(page).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'fiche absente', '« Modifier le bloc » n’ouvre pas la fiche'));
  if (!(await page.getByRole('button', { name: /^Habitude ou pratique : Méditation · 10 min/ }).count())) report(where.current, 'pratique absente', 'la fiche du bloc ne reprend pas sa pratique');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);

  // Quitter sans terminer : rien de coché.
  where.current = 'Pratique · quitter sans terminer';
  await tomorrow();
  await ring().click();
  await launch.click();
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'minuteur absent', '« Lancer » n’ouvre pas le minuteur de méditation'));
  if (!/\/meditation\?.*bloc=/.test(page.url())) report(where.current, 'bloc non transmis', `le minuteur ne sait pas quel bloc cocher (${page.url()})`);
  await check(page, where.current);
  await page.goBack();
  await tomorrow();
  if (/, fait\. Ouvrir$/.test((await ring().getAttribute('aria-label')) ?? '')) report(where.current, 'coché sans terminer', 'quitter le minuteur sans « Terminer » a coché le bloc');

  // Terminer : bloc coché, pratique dans l'Analyse.
  where.current = 'Pratique · terminer';
  await ring().click();
  await launch.click();
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 });
  const t0 = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(new Date(t0 + 601_000));
  await page.getByRole('button', { name: 'Terminer', exact: true }).waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await page.waitForTimeout(800);
  await page.clock.setFixedTime(new Date(MORNING));
  await tomorrow();
  if (!/, fait\. Ouvrir$/.test((await ring().getAttribute('aria-label')) ?? '')) report(where.current, 'bloc non coché', '« Terminer » n’a pas coché le bloc « Méditation guidée »');
  await check(page, where.current);
  await page.goto(`${BASE}/analyse-sport`);
  await page.getByText('Pratiques chronométrées', { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'pratique absente', '« Pratiques chronométrées » absent de l’Analyse après la pratique'));

  // Préréglage supprimé : le bloc prend le préréglage par défaut de sa tuile.
  where.current = 'Pratique · préréglage supprimé';
  await tomorrow();
  await page.getByRole('button', { name: /^Souffle du soir, 21:00 à 21:10/ }).filter({ visible: true }).first().click();
  await btn(page, 'Lancer : Fractionné · 30/30 × 10').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'défaut absent', 'un préréglage supprimé ne laisse pas place au préréglage par défaut de la tuile'));
  await check(page, where.current);
  await context.close();
}
