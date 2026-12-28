import { readFileSync } from 'node:fs';
import { BASE, MORNING, OUT, VIEWPORTS, addHabits, btn, check, closeJournal, gotoToday, openTile, report, waitReady, watchConsole } from '../outils.mjs';

/** « Lecture du soir » (partie secours) est dans le journal du soir, ouvert puis refermé. */
async function habitBack(page) {
  await openTile(page, 'Journal');
  const ok = await page.getByRole('checkbox', { name: /^Lecture du soir, / }).filter({ visible: true }).waitFor({ timeout: 15_000 }).then(() => true, () => false);
  await closeJournal(page);
  return ok;
}

/**
 * Lot 36a : sauvegarde et écran de secours. Annuler le choix du dossier ou répondre « Non » ne note rien ; « Oui » note la
 * date et retire le rappel d'Aujourd'hui, qui revient 14 jours plus tard. Puis la base ne s'ouvre pas (`?panne=…`) :
 * explication, « Réessayer » (toujours en panne, puis panne passagère), et restauration du fichier exporté juste avant.
 */
export async function secoursPass(browser) {
  const PASSWORD = 'mot de passe é1';
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark', acceptDownloads: true });
  const page = await context.newPage();
  const where = { current: 'Sauvegarde · rappel' };
  watchConsole(page, where);
  // Choix du dossier : annulé comme sur Android (`annule`), ou impossible (partage, ici un téléchargement).
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () => {
      throw window.dossier === 'annule' ? new DOMException('The user aborted a request.', 'AbortError') : new Error('dossier inutilisable');
    };
  });
  const text = (t) => page.getByText(t, { exact: true }).filter({ visible: true });
  const expectSeen = async (t, what) => {
    if (!(await text(t).first().waitFor({ timeout: 30_000 }).then(() => true, () => false))) report(where.current, 'texte absent', `« ${t} » : ${what}`);
  };
  const field = (label) => text(label).locator('xpath=following::*[self::input or self::textarea][1]');
  const reminder = () => page.getByRole('button', { name: /: ouvrir Sauvegarde$/ }).filter({ visible: true });
  const shot = (n) => page.screenshot({ path: `${OUT}/secours-${n}.png`, fullPage: true });

  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await gotoToday(page);
  await openTile(page, 'Journal');
  await addHabits(page, ['Lecture du soir']);
  await closeJournal(page);

  await expectSeen('Aucune sauvegarde pour l’instant ›', 'rappel absent d’Aujourd’hui sans aucune sauvegarde');
  await check(page, where.current);
  await shot('rappel-aucune');
  await reminder().click();
  await btn(page, 'Exporter').waitFor({ timeout: 15_000 });

  const exporter = async () => {
    await btn(page, 'Exporter').click();
    await field('Mot de passe (8 caractères minimum)').fill(PASSWORD);
    await field('Confirmer le mot de passe').fill(PASSWORD);
    await btn(page, 'Enregistrer').click();
  };
  const NEVER = 'Aucune sauvegarde. Tes données n’existent que sur ce téléphone. Fais-en une maintenant.';

  where.current = 'Sauvegarde · dossier annulé';
  await page.evaluate(() => { window.dossier = 'annule'; });
  await exporter();
  await expectSeen('Sauvegarde annulée : rien n’a été enregistré.', 'message d’annulation');
  if (!(await text(NEVER).count())) report(where.current, 'date changée', 'une sauvegarde annulée est notée comme faite');
  if (await text('Le fichier est bien arrivé ?').count()) report(where.current, 'partage ouvert', 'annuler le dossier ouvre encore le partage');
  await check(page, where.current);
  await shot('annulee');
  await btn(page, 'Annuler').click();

  where.current = 'Sauvegarde · partage sans arrivée';
  await page.evaluate(() => { window.dossier = 'inutilisable'; });
  await exporter();
  await expectSeen('Le fichier est bien arrivé ?', 'question après un partage');
  if (!(await text(NEVER).count())) report(where.current, 'date changée', 'la date est notée avant la réponse');
  await check(page, where.current);
  await shot('question');
  await btn(page, 'Non').click();
  await expectSeen('Sauvegarde non notée. Refais-la.', 'réponse « Non »');
  if (!(await text(NEVER).count())) report(where.current, 'date changée', '« Non » note quand même la sauvegarde');
  await check(page, where.current);

  where.current = 'Sauvegarde · partage arrivé';
  const download = page.waitForEvent('download', { timeout: 30_000 });
  await exporter();
  const file = readFileSync(await (await download).path(), 'utf8');
  await expectSeen('Le fichier est bien arrivé ?', 'question après un partage');
  await btn(page, 'Oui').click();
  await expectSeen("Dernière sauvegarde : il y a moins d'un jour.", 'date notée après « Oui »');
  await check(page, where.current);
  // Restauration ordinaire, jusqu'à la confirmation (jamais affichée par le contrôle avant ce lot).
  where.current = 'Sauvegarde · restaurer';
  await btn(page, 'Restaurer').click();
  await field('Ou colle ici le contenu de la sauvegarde').fill(file);
  await field('Mot de passe de la sauvegarde').fill(PASSWORD);
  await btn(page, 'Ouvrir').click();
  await btn(page, 'Remplacer').waitFor({ timeout: 30_000 });
  await check(page, where.current);
  await shot('remplacer');
  await btn(page, 'Remplacer').click();
  await expectSeen('Données restaurées.', 'fin de la restauration');
  await check(page, where.current);
  await btn(page, 'Retour').click();
  if (!(await habitBack(page))) report(where.current, 'restauration', 'l’habitude sauvegardée n’est pas revenue');
  await reminder().waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'rappel resté', 'le rappel reste sur Aujourd’hui après la sauvegarde'));

  for (const [date, shown] of [['2026-12-08T08:00:00', false], ['2026-12-09T09:00:00', true]]) {
    where.current = `Sauvegarde · rappel le ${date.slice(0, 10)}`;
    await page.clock.setFixedTime(new Date(date));
    await gotoToday(page);
    if (shown) await expectSeen('Dernière sauvegarde il y a 14 jours ›', 'rappel absent après 14 jours');
    else if (await reminder().count()) report(where.current, 'rappel trop tôt', 'rappel affiché avant 14 jours');
    await check(page, where.current);
  }
  await shot('rappel-14-jours');

  for (const [panne, why] of [
    ['autre', 'Quelque chose empêche d’ouvrir tes données. C’est peut-être passager.'],
    ['cle', 'La clé qui déverrouille tes données n’est plus dans ce téléphone. Sans elle, personne ne peut les relire.'],
    ['fichier', 'Le fichier de tes données est illisible : il est abîmé, ou sa clé a changé.'],
  ]) {
    where.current = `Écran de secours · ${panne}`;
    await page.goto(`${BASE}/?panne=${panne}`);
    await expectSeen(why, 'explication');
    await page.waitForTimeout(900); // fin de l'animation de lancement
    await check(page, where.current);
    await shot(panne);
  }
  await btn(page, 'Réessayer').click();
  await expectSeen('Toujours impossible à ouvrir.', 'nouvel essai raté');

  where.current = 'Écran de secours · restauration';
  await btn(page, 'Restaurer une sauvegarde').click();
  const pw = field('Mot de passe de la sauvegarde');
  await field('Ou colle ici le contenu de la sauvegarde').fill(file);
  await pw.fill('mauvais mot de passe');
  await btn(page, 'Ouvrir').click();
  await page.getByText(/^Mot de passe incorrect/).filter({ visible: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', 'mauvais mot de passe non signalé'));
  await check(page, where.current);
  await shot('mot-de-passe');
  await pw.fill(PASSWORD);
  await btn(page, 'Ouvrir').click();
  await btn(page, 'Restaurer').waitFor({ timeout: 30_000 });
  await check(page, where.current);
  await shot('confirmation');
  await btn(page, 'Restaurer').click();
  // L'appli s'ouvre sur les données de la sauvegarde.
  if (!(await habitBack(page)))
    report(where.current, 'restauration', 'l’habitude sauvegardée n’est pas revenue après la restauration');
  if (await text('Données inaccessibles').count()) report(where.current, 'écran resté', 'l’écran de secours reste après la restauration');
  await check(page, where.current);
  await shot('restauree');

  where.current = 'Écran de secours · panne passagère';
  await page.goto(`${BASE}/?panne=passagere`);
  await btn(page, 'Réessayer').waitFor({ timeout: 60_000 });
  await btn(page, 'Réessayer').click();
  if (!(await habitBack(page)))
    report(where.current, 'réessayer', '« Réessayer » ne rouvre pas l’appli après une panne passagère');
  await context.close();
}
