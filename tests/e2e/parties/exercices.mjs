import { BASE, MORNING, OUT, VIEWPORTS, btn, check, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 15c : écran Exercices. Doublons proposés (noms proches, même nom écrit autrement), fusion en gardant l'un
 * des noms, fusion à la main d'une traduction, annoncée puis annulée, nom fusionné tapé dans un modèle (lot 31b) ; ligne de l'écran Programmes ; base vide.
 */
export async function exercicesPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Exercices · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  const visibleText = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
  // Ligne « Exercices » de l'écran Programmes : nombre et doublons.
  where.current = 'Exercices · écran Programmes';
  await page.goto(`${BASE}/programmes`);
  const link = page.getByRole('button', { name: /^Exercices, \d+ · 2 doublons$/ }).filter({ visible: true }).first();
  await link.waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'ligne absente', '« Exercices, N · 2 doublons » absent de Programmes'));
  await link.click();
  where.current = 'Exercices · liste';
  await visibleText('Doublons possibles').first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'carte absente', '« Doublons possibles » absent'));
  for (const pair of ['Doublon : Face pull et Face pull poulie', 'Doublon : Pull ups et Pull-ups'])
    if (!(await btn(page, pair).count())) report(where.current, 'doublon absent', `« ${pair} » non proposé`);
  if (await page.getByRole('button', { name: /^Doublon : .*Vertical/ }).count()) report(where.current, 'doublon deviné', 'une traduction est proposée comme doublon (fusion à la main seulement)');
  const rows = () => page.getByRole('button', { name: /^Pull ups, |^Pull-ups, / }).filter({ visible: true }).count();
  if ((await rows()) !== 2) report(where.current, 'liste', '« Pull ups » et « Pull-ups » attendus dans la liste');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/exercices.png` });

  // Fusion proposée : garder « Pull-ups » (le second nom), l'autre disparaît, la carte n'a plus qu'un doublon.
  where.current = 'Exercices · fusion proposée';
  await btn(page, 'Doublon : Pull ups et Pull-ups').click();
  // Lot 31b : la confirmation dit qui disparaît, les séries et les modèles, et change avec l'exercice gardé.
  const says = (t) => visibleText(t).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent de la confirmation`));
  await says('« Pull-ups » disparaît, « Pull ups » est gardé.');
  await btn(page, 'Garder « Pull-ups »').click();
  await says('« Pull ups » disparaît, « Pull-ups » est gardé.');
  await says('Aucune série à déplacer.');
  await says('Pull importé utilisera « Pull-ups ».');
  await page.waitForTimeout(600); // feuille arrivée en place
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/exercices-fusion.png` });
  await btn(page, 'Fusionner').click();
  await page.getByRole('button', { name: 'Doublon : Pull ups et Pull-ups' }).waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'fusion', 'le doublon reste proposé après la fusion'));
  if (await page.getByRole('button', { name: /^Pull ups, / }).count()) report(where.current, 'fusion', '« Pull ups » encore listé après la fusion');
  if (!(await page.getByRole('button', { name: /^Pull-ups, .*Pull importé, Pull importé bis|^Pull-ups, .*Pull importé bis, Pull importé/ }).count())) report(where.current, 'fusion', '« Pull-ups » ne réunit pas les deux modèles');

  // Fusion à la main : « Vertical Pull » dans « Tirage vertical ».
  where.current = 'Exercices · fusion à la main';
  await page.getByRole('button', { name: /^Vertical Pull, / }).filter({ visible: true }).first().click();
  await btn(page, 'Fusionner avec Tirage vertical').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'choix absent', '« Tirage vertical » non proposé'));
  // Un exercice en durée (Gainage) ne se fusionne pas avec des répétitions.
  if (await page.getByRole('button', { name: 'Fusionner avec Gainage' }).count()) report(where.current, 'genre mêlé', 'un exercice en durée est proposé pour un exercice en répétitions');
  await check(page, where.current);
  await btn(page, 'Fusionner avec Tirage vertical').click();
  await btn(page, 'Garder « Tirage vertical »').click();
  await says('« Vertical Pull » disparaît, « Tirage vertical » est gardé.');
  await btn(page, 'Fusionner').click();
  await page.getByRole('button', { name: /^Vertical Pull, / }).waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'fusion', '« Vertical Pull » encore listé après la fusion'));
  await check(page, `${where.current} · après`);

  // Lot 31b : un nom fusionné tapé dans un modèle prévient ; l'annulation n'est annoncée que si elle est possible.
  where.current = 'Exercices · nom fusionné dans un modèle';
  await page.goto(`${BASE}/modele`);
  await btn(page, '+ Nouvel exercice').click();
  const nameField = page.getByLabel('Nom de l’exercice 1', { exact: true }).filter({ visible: true });
  await nameField.fill('VERTICAL-pull');
  await says(/^«\sVERTICAL-pull\s» est fusionné avec «\sTirage vertical\s»\s: .*sa fiche dans «\sMes exercices\s»\.$/);
  await page.waitForTimeout(600); // feuille arrivée en place
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/exercices-nom-fusionne.png` });
  await nameField.fill('Lat pulldown');
  await says(/^«\sLat pulldown\s» est fusionné avec «\sTirage vertical\s»\s: .*seront notées\.$/);
  await nameField.fill('Tirage vertical');
  await visibleText(/est fusionné avec/).first().waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'alerte de trop', 'un exercice non fusionné prévient'));

  // Annuler la fusion : une ligne par exercice fusionné avec trace (pas « Lat pull-down », fusionné avant le lot).
  where.current = 'Exercices · annuler la fusion';
  await page.goto(`${BASE}/exercices`);
  await page.getByRole('button', { name: /^Tirage vertical, / }).filter({ visible: true }).first().click();
  const undo = btn(page, 'Annuler la fusion de Vertical Pull');
  await undo.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'bouton absent', '« Annuler la fusion » absent de la fiche'));
  if (await page.getByRole('button', { name: 'Annuler la fusion de Lat pull-down' }).count()) report(where.current, 'bouton de trop', 'annulation proposée pour une fusion sans trace');
  await page.waitForTimeout(600); // feuille arrivée en place
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/exercices-annuler-fusion.png` });
  await undo.click();
  await page.getByRole('button', { name: /^Vertical Pull, .*Pull importé bis/ }).filter({ visible: true }).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'annulation', '« Vertical Pull » ne revient pas avec son modèle'));
  await check(page, `${where.current} · après`);
  await context.close();

  // Base vide : texte d'aide.
  const empty = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const p2 = await empty.newPage();
  where.current = 'Exercices · base vide';
  watchConsole(p2, where);
  await p2.goto(`${BASE}/?seed=empty`);
  await waitReady(p2);
  await p2.goto(`${BASE}/exercices`);
  await p2.getByText(/^Aucun exercice pour l’instant/).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'texte absent', '« Aucun exercice pour l’instant… » absent'));
  await check(p2, where.current);
  await empty.close();
}
