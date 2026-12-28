import { BASE, MORNING, OUT, VIEWPORTS, btn, check, fiche, gotoToday, habitName, openNewHabitFull, openTile, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 25 : le retour d'Android dans une feuille (Échap sur le web, qui appelle le même `onRequestClose`).
 * Fiche non modifiée : se ferme. Sous-page : retour à la fiche, choix gardé. Fiche modifiée : « Abandonner les
 * modifications ? », Continuer garde tout, un second retour vaut Continuer, le voile pose la même question,
 * Abandonner ferme sans rien créer. « Annuler » de l'en-tête ferme sans question. Même règle sur « Nouvelle habitude ».
 */
export async function retourPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Retour · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  const retour = async () => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);
  };
  const question = () => page.getByText(/^Abandonner les modifications\s\?$/).filter({ visible: true });
  const open = async () => {
    await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
    await fiche(page).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(600);
  };
  const quand = async () => (await fiche(page).getAttribute('aria-label')) ?? '';
  const closed = async (what) => {
    await page.waitForTimeout(300);
    if (await fiche(page).count()) report(where.current, 'feuille restée ouverte', `${what} : la fiche ne s’est pas fermée`);
  };

  where.current = 'Retour · fiche non modifiée';
  await open();
  const first = await quand();
  await retour();
  if (await question().count()) report(where.current, 'question en trop', 'fiche non modifiée : le retour pose la question');
  await closed('fiche non modifiée');

  where.current = 'Retour · Quand, puis sous-page';
  await open();
  await fiche(page).click();
  const later = btn(page, 'Début, minutes 15');
  await later.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'réglage absent', '« Début, minutes 15 » absent de « Quand »'));
  await later.click();
  await page.waitForTimeout(300);
  await retour();
  if (!(await fiche(page).count()) || (await later.count())) report(where.current, 'retour', 'le premier retour ne replie pas « Quand » en gardant la fiche');
  await page.getByRole('button', { name: /^Habitude ou pratique : / }).filter({ visible: true }).last().click();
  await btn(page, 'Retour').waitFor({ timeout: 10_000 });
  await retour();
  await fiche(page).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'retour', 'le retour depuis « Habitude ou pratique » ne ramène pas à la fiche'));
  if (await question().count()) report(where.current, 'question en trop', 'le retour depuis une sous-page pose la question au lieu de revenir à la fiche');
  const moved = await quand();
  if (moved === first) report(where.current, 'heure perdue', `l’heure réglée n’est pas gardée au retour (« ${moved} »)`);
  await check(page, where.current);

  where.current = 'Retour · fiche modifiée';
  await retour();
  await question().waitFor({ timeout: 5000 }).catch(() => report(where.current, 'question absente', 'fiche modifiée : le retour ne demande pas « Abandonner les modifications ? »'));
  for (const b of ['Abandonner', 'Continuer']) if (!(await btn(page, b).count())) report(where.current, 'bouton absent', `« ${b} » absent de la question`);
  await page.waitForTimeout(400); // montée du panneau
  // Même panneau du bas que les menus (lot 56b), plus une carte grise au milieu.
  const asked = await page.getByRole('alert').filter({ visible: true }).evaluate((e) => ({ color: getComputedStyle(e).backgroundColor, gap: Math.round(innerHeight - e.getBoundingClientRect().bottom) }));
  if (asked.color !== 'rgb(20, 20, 22)' || asked.gap) report(where.current, 'ancien style', `question : ${JSON.stringify(asked)}`);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/retour-question.png` });
  await btn(page, 'Continuer').click();
  await page.waitForTimeout(300);
  if (await question().count()) report(where.current, 'question restée', '« Continuer » ne referme pas la question');
  if ((await quand()) !== moved) report(where.current, 'saisie perdue', `« Continuer » n’a pas gardé l’heure (« ${await quand()} »)`);

  where.current = 'Retour · question puis retour';
  await retour();
  await question().waitFor({ timeout: 5000 }).catch(() => report(where.current, 'question absente', 'second retour sur la fiche modifiée : pas de question'));
  await retour();
  if (await question().count()) report(where.current, 'question restée', 'un retour sur la question ne vaut pas « Continuer »');
  if (!(await fiche(page).count()) || (await quand()) !== moved) report(where.current, 'saisie perdue', 'un retour sur la question a fermé la fiche ou perdu l’heure');

  // Lot 55a : la fiche prend tout l'écran, plus de voile à toucher ; la glisser vers le bas depuis le ciel pose la question.
  where.current = 'Retour · glisser une fiche modifiée';
  await page.mouse.move(180, 90);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(180, 90 + i * 20);
    await page.waitForTimeout(25);
  }
  await page.mouse.up();
  await page.waitForTimeout(500);
  await question().waitFor({ timeout: 5000 }).catch(() => report(where.current, 'question absente', 'glisser vers le bas une fiche modifiée ne pose pas la question'));
  await btn(page, 'Abandonner').click();
  await closed('« Abandonner »');
  await open();
  if ((await quand()) !== first) report(where.current, 'enregistré', `« Abandonner » a gardé l’heure (« ${await quand()} » au lieu de « ${first} »)`);

  where.current = 'Retour · Annuler de l’en-tête';
  await page.getByLabel('Titre du bloc').fill('Essai retour');
  await btn(page, 'Annuler et fermer la fiche').click();
  await page.waitForTimeout(500);
  if (await question().count()) report(where.current, 'question en trop', '« Annuler » pose la question (il ferme directement)');
  await closed('« Annuler »');
  if (await page.getByText('Essai retour', { exact: true }).count()) report(where.current, 'enregistré', '« Annuler » a créé le bloc');

  where.current = 'Retour · Nouvelle habitude';
  await openTile(page, 'Journal');
  await openNewHabitFull(page);
  const field = habitName(page);
  await field.waitFor({ timeout: 10_000 });
  await field.fill('Lecture-été ÉTÉ');
  await page.waitForTimeout(300); // sur le web, la fenêtre reprend son « retour » à jour juste après le rendu
  await retour();
  await question().waitFor({ timeout: 5000 }).catch(() => report(where.current, 'question absente', 'nom tapé : le retour ne demande pas « Abandonner les modifications ? »'));
  await btn(page, 'Continuer').click();
  if ((await field.inputValue().catch(() => '')) !== 'Lecture-été ÉTÉ') report(where.current, 'saisie perdue', '« Continuer » n’a pas gardé le nom');
  await retour();
  await btn(page, 'Abandonner').click();
  await page.waitForTimeout(500);
  if (await field.count()) report(where.current, 'feuille restée ouverte', '« Abandonner » ne ferme pas « Nouvelle habitude »');
  if (await page.getByText('Lecture-été ÉTÉ', { exact: true }).count()) report(where.current, 'enregistré', '« Abandonner » a créé l’habitude');
  if (!(await page.getByRole('button', { name: 'Quitter le journal' }).count())) report(where.current, 'journal fermé', 'le retour a fermé le journal en plus de la fiche');
  await check(page, where.current);
  await context.close();
}
