import { BASE, EVENING, OUT, VIEWPORTS, check, fiche, report, waitReady, watchConsole } from '../outils.mjs';

/** Valeur d'un champ affichée à l'écran (titre d'un bloc dans l'éditeur…). */
const hasFieldValue = (page, value) => page.evaluate((v) => [...document.querySelectorAll('input, textarea')].some((e) => e.value.trim() === v.trim()), value);

/**
 * Widgets Android (lot 6) : les widgets eux-mêmes ne sont vérifiables que sur le téléphone, mais les liens
 * qu'ils ouvrent sont lus par l'écran Aujourd'hui, comme sur le web. « + Note » (?w=1&note=1) ouvre la saisie
 * d'une note, champ actif (clavier sorti) ; un bloc (?w=1&day=…&block=…) ouvre ce bloc, y compris une répétition
 * pas encore créée ce jour-là. Lot 19 : « + Tâche » (?w=1&task=1) ramène au jour même, même si un autre jour était
 * affiché, curseur dans « Ajouter une tâche » ; la tâche est créée sans heure. Lot 19d (Journée étroit) : « + »
 * (?w=1&add=1) ouvre la fiche « Nouveau bloc » sur le jour même ; une habitude (?w=1&habits=1) ramène au jour même
 * et fait défiler jusqu'à la section Habitudes. Les paramètres du widget sont effacés une fois lus.
 */
export async function widgetPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'widget · + Note' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(EVENING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);

  // a) « + Note » : feuille des notes ouverte, champ actif.
  await page.goto(`${BASE}/?w=1&note=1`);
  await page.getByText('Notes du jour', { exact: true }).waitFor({ timeout: 120_000 });
  await page.waitForTimeout(800);
  const focused = await page.evaluate(() => ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName ?? ''));
  if (!focused) report(where.current, 'champ inactif', '« + Note » du widget : le champ de la note n’a pas le focus (clavier non sorti)');
  if (/[?&](note|w)=/.test(page.url())) report(where.current, 'lien non effacé', `paramètres du widget encore dans l’adresse : ${page.url()}`);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/widget-note.png` });

  // b) Bloc enregistré aujourd'hui.
  where.current = 'widget · bloc du jour';
  const today = '2026-11-25';
  await page.goto(`${BASE}/?w=1&day=${today}&block=bloc-widget`);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  let found = false;
  for (let i = 0; i < 40 && !found; i++) {
    found = await hasFieldValue(page, 'Créneau 1 ');
    if (!found) await page.waitForTimeout(250);
  }
  // Les puces du web ajustent leur taille juste après l'affichage : on laisse l'écran se poser avant de le vérifier.
  await page.waitForTimeout(600);
  if (!found) report(where.current, 'bloc non ouvert', 'toucher un bloc du widget n’ouvre pas ce bloc');
  if (/[?&](block|w)=/.test(page.url())) report(where.current, 'lien non effacé', `paramètres du widget encore dans l’adresse : ${page.url()}`);
  await check(page, where.current);

  // c) Répétition qui commence demain : créée au chargement du jour, puis ouverte.
  where.current = 'widget · répétition de demain';
  await page.goto(`${BASE}/?w=1&day=2026-11-26&block=regle-widget`);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  found = false;
  for (let i = 0; i < 40 && !found; i++) {
    found = await hasFieldValue(page, 'Bloc ouvert par le widget');
    if (!found) await page.waitForTimeout(250);
  }
  // Les puces du web ajustent leur taille juste après l'affichage : on laisse l'écran se poser avant de le vérifier.
  await page.waitForTimeout(600);
  if (!found) report(where.current, 'bloc non ouvert', 'toucher une répétition à venir dans le widget n’ouvre pas ce bloc');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/widget-bloc.png` });

  // e) « + Tâche » (widget Ajout rapide, lot 19), appli déjà ouverte sur un autre jour : le lien arrive par la
  // navigation (comme sur le téléphone, sans recharger), le jour même revient et le champ a le focus.
  where.current = 'widget · + Tâche';
  await page.goto(`${BASE}/?day=2026-11-27`);
  await page.getByRole('button', { name: 'Revenir à aujourd\'hui' }).filter({ visible: true }).first().waitFor({ timeout: 120_000 });
  await page.evaluate(() => {
    window.history.pushState(null, '', '/?w=1&task=1');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  let taskFocused = false;
  for (let i = 0; i < 40 && !taskFocused; i++) {
    taskFocused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Ajouter une tâche');
    if (!taskFocused) await page.waitForTimeout(250);
  }
  if (!taskFocused) report(where.current, 'champ inactif', '« + Tâche » du widget : « Ajouter une tâche » n’a pas le focus (clavier non sorti)');
  if (await page.getByRole('button', { name: 'Revenir à aujourd\'hui' }).filter({ visible: true }).count())
    report(where.current, 'mauvais jour', '« + Tâche » du widget n’est pas revenu au jour même');
  const field = page.getByLabel('Ajouter une tâche', { exact: true }).filter({ visible: true }).first();
  const box = await field.boundingBox();
  const vh = page.viewportSize()?.height ?? 0;
  if (!box || box.y < 0 || box.y + box.height > vh) report(where.current, 'champ hors écran', `« Ajouter une tâche » n’est pas à l’écran (${JSON.stringify(box)})`);
  if (/[?&](task|w)=/.test(page.url())) report(where.current, 'lien non effacé', `paramètres du widget encore dans l’adresse : ${page.url()}`);
  await page.keyboard.type('Tâche du widget');
  await page.keyboard.press('Enter');
  const added = page.getByRole('button', { name: 'Tâche du widget, sans horaire. Ouvrir' }).filter({ visible: true });
  try {
    await added.first().waitFor({ timeout: 10_000 });
  } catch {
    report(where.current, 'tâche non créée', '« + Tâche » du widget : la tâche saisie n’apparaît pas sans heure dans « Tâches »');
  }
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/widget-tache.png` });

  // f) « + » du widget Journée étroit (lot 19d), appli ouverte sur un autre jour : fiche « Nouveau bloc » du jour même.
  where.current = 'widget · + Nouveau bloc';
  const fromOtherDay = async (query) => {
    await page.goto(`${BASE}/?day=2026-11-27`);
    await page.getByRole('button', { name: 'Revenir à aujourd\'hui' }).filter({ visible: true }).first().waitFor({ timeout: 120_000 });
    await page.evaluate((q) => {
      window.history.pushState(null, '', `/?${q}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, query);
  };
  await fromOtherDay('w=1&add=1');
  let sheet = null;
  try {
    await page.getByText('Nouveau', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 10_000 });
    sheet = await fiche(page).getAttribute('aria-label');
  } catch {
    report(where.current, 'fiche non ouverte', '« + » du widget Journée : la fiche « Nouveau bloc » ne s’ouvre pas');
  }
  // Horloge du contrôle fixée au mercredi 25 nov. 2026 : la fiche doit être sur ce jour-là.
  if (sheet !== null && !/25 nov/.test(sheet ?? '')) report(where.current, 'mauvais jour', `la fiche « Nouveau bloc » n’est pas sur le jour même (${sheet})`);
  if (/[?&](add|w)=/.test(page.url())) report(where.current, 'lien non effacé', `paramètres du widget encore dans l’adresse : ${page.url()}`);
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/widget-nouveau-bloc.png` });

  // g) Habitude du widget Journée étroit, appli ouverte sur un autre jour : le journal du soir du jour même (lot 45a3).
  where.current = 'widget · habitudes';
  await fromOtherDay('w=1&habits=1');
  await page.getByRole('button', { name: 'Quitter le journal' }).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'journal fermé', 'une habitude du widget n’ouvre pas le journal du soir'));
  if (!(await page.getByText('Habitudes du jour', { exact: true }).filter({ visible: true }).count())) report(where.current, 'habitudes absentes', '« Habitudes du jour » absent du journal ouvert par le widget');
  if (!(await page.getByText('Fais le point sur ta journée.', { exact: true }).filter({ visible: true }).count())) report(where.current, 'mauvais jour', 'le journal ouvert par le widget n’est pas celui du jour même');
  if (/[?&](habits|w)=/.test(page.url())) report(where.current, 'lien non effacé', `paramètres du widget encore dans l’adresse : ${page.url()}`);
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/widget-habitudes.png` });

  // d) Bloc introuvable (supprimé depuis la dernière copie) : le jour s'ouvre, sans erreur ni fenêtre.
  where.current = 'widget · bloc supprimé';
  await page.goto(`${BASE}/?w=1&day=${today}&block=bloc-supprime`);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(1500);
  if (await hasFieldValue(page, 'Créneau 1 ')) report(where.current, 'mauvais bloc', 'un bloc introuvable a ouvert un autre bloc');
  await check(page, where.current);
  await context.close();
}
