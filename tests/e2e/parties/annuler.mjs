import { BASE, MORNING, OUT, VIEWPORTS, btn, check, gotoToday, numberIs, openPlanMenu, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 41 : menu « ··· » de l'écran Séance. Séries supprimées une à une (correction, lot 58a) jusqu'à la première, sur deux exercices, pendant et
 * hors du repos ; séance annulée après confirmation (« Garder » ne change rien) ; autre séance du jour intacte ;
 * séance commencée puis laissée un jour passé, rouverte depuis Aujourd'hui, annulée, puis « Faire maintenant ».
 */
export async function annulerPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Annuler · chargement' };
  watchConsole(page, where);
  let clock = new Date(MORNING).getTime();
  await page.clock.setFixedTime(new Date(clock));
  const seen = (text) => page.getByText(text, { exact: typeof text === 'string' }).filter({ visible: true }).first();
  const expect = (text, what) => seen(text).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${text} » absent ${what}`));
  const validate = btn(page, 'Valider la série');
  const skip = btn(page, 'Passer le repos');
  /** Valide la série affichée, 3 s après la précédente (sinon « valider encore ? »), et attend le repos. */
  const tap = async () => {
    clock += 3000;
    await page.clock.setFixedTime(new Date(clock));
    await validate.click();
    await skip.waitFor({ timeout: 15_000 });
  };
  const menu = (action) => openPlanMenu(page, 'Options de la séance', action);
  const closed = () => btn(page, 'Modifier la séance').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'menu resté ouvert', 'le menu « ⋮ » ne se referme pas'));
  /** Sans série notée : seule « Modifier la séance ». */
  const onlyEdit = async (what) => {
    await menu('Modifier la séance');
    for (const t of ['Corriger la dernière série', 'Annuler la séance']) if (await btn(page, t).count()) report(where.current, 'ligne en trop', `« ${t} » ${what}`);
    await check(page, `${where.current} · menu sans série`);
    await page.keyboard.press('Escape');
    await closed();
  };
  const openToday = async (title, button) => {
    await gotoToday(page);
    await page.getByRole('button', { name: new RegExp(`^${title}, sans horaire\\. Ouvrir$`) }).click();
    await btn(page, button).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'bouton absent', `« ${button} » absent de la fiche de « ${title} »`));
  };

  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);

  // a) Une autre séance du même jour, commencée : elle ne doit pas bouger.
  where.current = 'Annuler · autre séance';
  await openToday('Séance course et force', 'Commencer la séance');
  await btn(page, 'Commencer la séance').click();
  await tap();

  // b) Séries annulées une à une : 1 série de Gainage puis 4 de Pompes (16, 17, 18, 19 répétitions).
  where.current = 'Annuler · dernière série';
  await openToday('Séance haut du corps', 'Commencer la séance');
  await btn(page, 'Commencer la séance').click();
  await validate.waitFor({ timeout: 30_000 });
  await onlyEdit('proposé sans série notée');
  for (const plus of [1, 2, 3, 4]) {
    for (let i = 0; i < plus; i++) await btn(page, 'Une répétition de plus').click();
    await numberIs(page, where, 'Répétitions', String(15 + plus), 'après « + »');
    await tap();
    await skip.click();
  }
  await expect(/série 1 sur 3$/, 'au début du deuxième exercice');
  await btn(page, '5 secondes de plus').click();
  await tap();
  // Pendant le repos : la série se corrige depuis sa ligne, le menu ne le propose pas en double.
  await menu('Annuler la séance');
  if (!(await btn(page, 'Modifier la séance').count())) report(where.current, 'ligne absente', '« Modifier la séance » absent du menu pendant le repos');
  if (await btn(page, 'Corriger la dernière série').count()) report(where.current, 'ligne en trop', '« Corriger la dernière série » dans le menu pendant le repos');
  await check(page, `${where.current} · menu`);
  await page.screenshot({ path: `${OUT}/feuille-seance-menu.png` });
  await page.keyboard.press('Escape');
  await closed();
  await btn(page, 'Corriger la série 1 de Gainage, 50 s').click();
  await btn(page, 'Supprimer cette série').click();
  await validate.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'repos resté', 'le repos reste affiché après « Supprimer cette série »'));
  await expect('Gainage', 'après la première suppression');
  await numberIs(page, where, 'Secondes', '50', 'après la première suppression (valeur notée)');
  for (const [set, value] of [[4, '19'], [3, '18'], [2, '17'], [1, '16']]) {
    await (await menu('Corriger la dernière série')).click();
    await btn(page, 'Supprimer cette série').click();
    await expect(new RegExp(`série ${set} sur 4$`), 'après « Supprimer cette série »');
    await numberIs(page, where, 'Répétitions', value, `à la série ${set} (valeur notée)`);
  }
  await expect('Pompes', 'à la première série');
  await onlyEdit('encore proposé une fois tout annulé');

  // c) Toute la séance, pendant le repos : « Garder » ne change rien, puis retour à l'écran d'où l'on vient.
  where.current = 'Annuler · la séance';
  await tap();
  await (await menu('Annuler la séance')).click();
  await expect('1 série notée sera effacée. La séance redevient prévue.', 'de la confirmation');
  await btn(page, 'Garder la séance').click();
  await closed();
  await skip.click();
  await expect(/série 2 sur 4$/, 'après « Garder »');
  await tap();
  await (await menu('Annuler la séance')).click();
  await expect('2 séries notées seront effacées. La séance redevient prévue.', 'de la confirmation');
  await page.waitForTimeout(400);
  await check(page, `${where.current} · confirmation`);
  await page.screenshot({ path: `${OUT}/feuille-seance-annuler.png` });
  if (((await page.getByText('Annuler la séance', { exact: true }).filter({ visible: true }).last().boundingBox())?.height ?? 99) > 30) report(where.current, 'bouton sur deux lignes', '« Annuler la séance » passe sur deux lignes dans la confirmation');
  await btn(page, 'Annuler la séance').click();
  await btn(page, 'Écrire une note').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'retour absent', '« Annuler la séance » ne revient pas à Aujourd’hui'));
  await openToday('Séance haut du corps', 'Commencer la séance');
  await openToday('Séance course et force', 'Reprendre la séance');

  // d) Jour passé (mardi, séance pas faite) : commencée depuis Aujourd'hui, puis annulée, puis faite aujourd'hui (lot 48b).
  where.current = 'Annuler · jour passé';
  const tuesday = async (action) => {
    await page.goto(`${BASE}/?w=1&day=2026-11-24`);
    await page.getByRole('button', { name: /Séance du soir.*Ouvrir$/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
    await btn(page, action).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'bouton absent', `« ${action} » absent de la fiche de mardi`));
  };
  await tuesday('Commencer la séance');
  await btn(page, 'Commencer la séance').click();
  await tap();
  await tuesday('Reprendre la séance');
  await check(page, `${where.current} · fiche`);
  await page.screenshot({ path: `${OUT}/seances-manquee-commencee.png`, fullPage: true });
  await btn(page, 'Reprendre la séance').click();
  await (await menu('Annuler la séance')).click();
  await btn(page, 'Annuler la séance').click();
  await btn(page, 'Reprendre').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(600);
  await tuesday('Commencer la séance');
  await btn(page, 'Faire maintenant Séance du soir').click();
  await page.getByRole('button', { name: 'Valider la série' }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'séance non ouverte', '« Faire maintenant » n’ouvre pas la séance'));
  await page.goto(`${BASE}/?w=1&day=2026-11-24`);
  await btn(page, 'Écrire une note').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(500);
  if (await page.getByRole('button', { name: /Séance du soir.*Ouvrir$/ }).filter({ visible: true }).count()) report(where.current, 'séance non déplacée', 'la séance de mardi est encore à mardi après « Faire maintenant »');
  await context.close();
}
