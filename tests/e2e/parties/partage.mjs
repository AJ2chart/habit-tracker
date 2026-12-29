import { ANALYSIS, BASE, JOURNAL_SEARCH, VIEWPORTS, check, gotoToday, loupe, openJournalSearch, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Données partagées (chantier « fluidité ») : changer d'onglet ne relit plus la base, et ce qu'on enregistre
 * sur un écran apparaît aussitôt sur les autres, déjà ouverts, sans relancer l'appli. Repères : éléments propres
 * à chaque écran (les écrans quittés restent en mémoire, cachés), jamais une pause fixe seule.
 */
export async function partagePass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'données partagées' };
  watchConsole(page, where);
  // Pas d'horloge figée ici : elle remplace l'outil de mesure du navigateur et les repères « aube:loadData » manqueraient.
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await gotoToday(page);
  const tab = (href) => page.locator(`a[href="${href}"]`);
  const journalSearch = page.getByLabel(JOURNAL_SEARCH);
  // Journal ouvert une première fois, puis retour sur Aujourd'hui : il reste en mémoire, caché.
  await tab('/journal').click();
  await loupe(page).waitFor({ timeout: 60_000 });
  await tab('/').click();
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(800);

  // a) Changer d'onglet ne relit pas la base.
  const loads = () => page.evaluate(() => performance.getEntriesByName('aube:loadData').length);
  const before = await loads();
  if (!before) report(where.current, 'mesure absente', 'aucun repère « aube:loadData » : le test des relectures ne vérifierait rien');
  for (const [href, ready] of [
    ['/semaine', page.getByText(/^(Planning tenu|En plus du quotidien)$/)],
    ['/analyse', page.getByText(ANALYSIS, { exact: true })],
    ['/journal', loupe(page)],
    ['/', page.getByRole('button', { name: 'Écrire une note' }).first()],
  ]) {
    await tab(href).click();
    await ready.waitFor({ timeout: 60_000 });
  }
  await page.waitForTimeout(800);
  if ((await loads()) !== before) report(where.current, 'relecture au changement d’onglet', `${(await loads()) - before} relecture(s) complète(s) de la base en passant d’un onglet à l’autre`);

  // b) Une note ajoutée sur Aujourd'hui (tiret, accent, majuscules) : trouvée par la recherche du Journal déjà ouvert.
  await page.getByRole('button', { name: 'Écrire une note' }).click();
  await page.getByLabel('Nouvelle note', { exact: true }).fill('Partage Éclair #mal-de-tête');
  await page.getByRole('button', { name: 'Ajouter la note' }).click();
  await page.getByRole('button', { name: 'Partage Éclair #mal-de-tête', exact: true }).waitFor({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  // Notes repliées en bas d'Aujourd'hui (lot 16) : on les déplie.
  const notesRow = page.getByRole('button', { name: /^Notes( : \d+)?$/ }).filter({ visible: true }).first();
  if ((await notesRow.getAttribute('aria-expanded')) !== 'true') await notesRow.click();
  await page.getByRole('button', { name: /^Note de \d\d:\d\d : Partage Éclair #mal-de-tête\. Modifier$/ }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'note absente', 'la note ajoutée n’apparaît pas dans les notes dépliées d’Aujourd’hui'));
  await tab('/journal').click();
  await openJournalSearch(page);
  // L'onglet caché se réveille un court instant après être réapparu : un texte tapé avant est perdu (trop rapide pour
  // un humain). On retape jusqu'à ce que le champ garde la recherche, plutôt qu'une pause fixe.
  for (let i = 0; i < 20; i++) {
    await journalSearch.fill('ÉCLAIR');
    await page.waitForTimeout(250);
    if ((await journalSearch.inputValue()) === 'ÉCLAIR') break;
  }
  await page.getByText(/^1 jour trouvé pour « ÉCLAIR »$/).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'enregistrement absent', 'la note ajoutée sur Aujourd’hui n’est pas trouvée par le Journal sans relancer l’appli'));
  await check(page, `${where.current} · Journal après une note`);
  await journalSearch.fill('');
  await context.close();
}
