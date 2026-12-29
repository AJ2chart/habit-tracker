import { BASE, MORNING, OUT, VIEWPORTS, btn, check, gotoToday, longPress, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * S5 : garde-fous séances. Retirer une séance déjà notée demande quoi faire des séries (supprimées : la séance
 * ne compte plus ; gardées : elle reste dans l'Historique, « retirée du planning », et se supprime de là) ;
 * ajouter une séance à heure fixe un jour qui en a une sans heure propose de planifier celle-ci ; une série
 * validée moins de 2 s après la précédente demande confirmation.
 */
export async function gardesPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Garde-fous · chargement' };
  watchConsole(page, where);
  const t0 = new Date(MORNING).getTime();
  await page.clock.setFixedTime(new Date(t0));
  const visible = (text) => (typeof text === 'string' ? page.getByText(text, { exact: true }) : page.getByText(text)).filter({ visible: true });
  const expect = async (text, what) => {
    await visible(text).first().waitFor({ timeout: 10_000 }).catch(() => {});
    if (!(await visible(text).count())) report(where.current, 'texte absent', `« ${text} » absent ${what}`);
  };
  const historyCount = async () => {
    await page.goto(`${BASE}/historique`);
    const sub = visible(/^\d+ séances? faites?$/).first();
    await sub.waitFor({ timeout: 60_000 });
    await page.waitForTimeout(300);
    return Number((await sub.textContent()).split(' ')[0]);
  };
  const day = async (k) => {
    await page.goto(`${BASE}/?w=1&day=${k}`);
    await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
    await page.waitForTimeout(600);
  };
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  const n0 = await historyCount();

  // a) Retirer une séance notée (lundi 23 nov.) : « Supprimer aussi les séries » → elle ne compte plus nulle part.
  where.current = 'Garde-fous · retirer une séance notée';
  await day('2026-11-23');
  const row23 = page.getByRole('button', { name: /^Séance course et force, 18:00 à 18:45(, [a-zé0-9 ,]+)?\. Ouvrir$/ });
  await longPress(page, row23);
  await page.getByRole('button', { name: 'Supprimer : Séance course et force' }).click();
  await expect('Séance déjà notée', 'du titre de la question');
  await expect('« Séance course et force » a 1 série notée et la durée de la séance. Gardées, elles restent dans l’Analyse et l’Historique. Supprimées, la séance ne compte plus nulle part.', 'de la question');
  if (!(await row23.count())) report(where.current, 'retiré trop tôt', 'le bloc a été retiré avant la réponse à la question');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/garde-retirer.png` });
  await page.getByRole('button', { name: 'Supprimer aussi les séries' }).click();
  await page.waitForTimeout(1000);
  if (await row23.count()) report(where.current, 'bloc non retiré', 'la séance est encore au planning après « Supprimer aussi les séries »');
  const n1 = await historyCount();
  if (n1 !== n0 - 1) report(where.current, 'séance encore comptée', `Historique : ${n1} séances au lieu de ${n0 - 1} après « Supprimer aussi les séries »`);

  // b) « Garder les séries » (vendredi 20 nov.) : listée « retirée du planning », puis supprimée depuis l'Historique.
  where.current = 'Garde-fous · garder les séries';
  await day('2026-11-20');
  const row20 = page.getByRole('button', { name: /^Séance course et force, 18:00 à 18:45(, [a-zé0-9 ,]+)?\. Ouvrir$/ });
  await longPress(page, row20);
  await page.getByRole('button', { name: 'Supprimer : Séance course et force' }).click();
  await page.getByRole('button', { name: 'Garder les séries' }).click();
  await page.waitForTimeout(1000);
  if (await row20.count()) report(where.current, 'bloc non retiré', 'la séance est encore au planning après « Garder les séries »');
  const n2 = await historyCount();
  if (n2 !== n1) report(where.current, 'séance perdue', `Historique : ${n2} séances au lieu de ${n1} après « Garder les séries »`);
  where.current = 'Garde-fous · historique, bloc retiré';
  const removedRow = page.getByRole('button', { name: /^Vendredi 20 novembre, .*retirée du planning$/ });
  if (!(await removedRow.count())) report(where.current, 'séance absente', 'la séance gardée n’est pas listée « retirée du planning »');
  await check(page, where.current);
  await removedRow.first().click();
  await expect('Retirée du planning, elle compte encore dans l’Analyse.', 'de la séance');
  // « Garder les séries » les garde avec elle : elles se relisent (elles étaient détachées avant le lot 65b2).
  await btn(page, /^Squat, 1 × 8 à /, false).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séries perdues', 'la séance gardée avec ses séries se relit sans elles'));
  await check(page, `${where.current} · séance`);
  await btn(page, 'Options de la séance faite').click();
  await btn(page, 'Supprimer la séance').waitFor({ timeout: 10_000 });
  if (await btn(page, 'Modifier les exercices').count()) report(where.current, 'ligne en trop', '« Modifier les exercices » pour une séance qui n’est plus au planning');
  await btn(page, 'Supprimer la séance').click();
  await expect('1 série effacée, pour de bon.', 'avant de supprimer');
  await page.waitForTimeout(400);
  await check(page, `${where.current} · confirmation`);
  await page.screenshot({ path: `${OUT}/garde-historique.png` });
  await btn(page, 'Oui, supprimer Course et force').click();
  await visible(/^\d+ séances? faites?$/).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'retour absent', 'une fois supprimée, la séance ne revient pas à l’Historique'));
  const n3 = Number((await visible(/^\d+ séances? faites?$/).first().textContent()).split(' ')[0]);
  if (n3 !== n1 - 1) report(where.current, 'séance non supprimée', `Historique : ${n3} séances au lieu de ${n1 - 1} après « Supprimer »`);

  // c) Nouvelle séance à heure fixe aujourd'hui, qui a déjà des séances sans heure : proposer de planifier l'existante.
  where.current = 'Garde-fous · séance déjà prévue';
  await gotoToday(page);
  const addSession = async (title) => {
    await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
    await page.getByLabel('Titre du bloc').waitFor({ timeout: 30_000 });
    await page.getByLabel('Titre du bloc').fill(title);
    await page.getByRole('button', { name: 'Type : Séance', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer', exact: true }).click();
  };
  const untimedRows = () => page.getByRole('button', { name: /, sans horaire\. (Cocher|Ouvrir)$/ }).count();
  const untimedBefore = await untimedRows();
  await addSession('Séance en double');
  await expect('Séance déjà prévue', 'du titre de la question');
  await expect(/^« [\s\S]+ » est déjà prévue ce jour-là, sans heure\. La planifier à \d\d:\d\d plutôt que d’ajouter une 2ᵉ séance \?$/, 'de la question');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/garde-deja-prevue.png` });
  await page.getByRole('button', { name: /^Planifier « [\s\S]+ » à \d\d:\d\d$/ }).click();
  await page.waitForTimeout(1200);
  if (await page.getByRole('button', { name: /^Séance en double, / }).count()) report(where.current, 'séance ajoutée', '« Planifier » a ajouté une 2ᵉ séance');
  if ((await untimedRows()) !== untimedBefore - 1) report(where.current, 'non planifiée', 'la séance sans heure n’a pas reçu l’heure choisie');
  // « Ajouter quand même » : la 2ᵉ séance est bien ajoutée.
  await addSession('Séance en double');
  await page.getByRole('button', { name: 'Ajouter quand même' }).click();
  await page.waitForTimeout(1200);
  if (!(await page.getByRole('button', { name: /^Séance en double, \d\d:\d\d à \d\d:\d\d(, [a-zé0-9 ,]+)?\. Ouvrir$/ }).count())) report(where.current, 'séance non ajoutée', '« Ajouter quand même » n’ajoute pas la séance');

  // d) Double toucher sur « Valider la série » (pas de repos entre les deux) : confirmation demandée.
  where.current = 'Garde-fous · double toucher';
  await page.getByRole('button', { name: /^Séance haut du corps, / }).first().click();
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  const validate = page.getByRole('button', { name: 'Valider la série' });
  await validate.waitFor({ timeout: 30_000 });
  await validate.click();
  await page.getByRole('button', { name: 'Passer le repos' }).click();
  await validate.click(); // horloge arrêtée : moins de 2 s après la précédente
  await expect('Une série vient d’être validée. Valider aussi celle-ci ?', 'après un double toucher');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/garde-double.png` });
  await page.getByRole('button', { name: 'Ne pas valider la série' }).click();
  await expect(/série 2 sur 4$/, 'après « Annuler » (aucune série en plus)');
  await page.clock.setFixedTime(new Date(t0 + 3_000));
  await page.waitForTimeout(300);
  await validate.click();
  await page.getByRole('button', { name: 'Passer le repos' }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'question en trop', 'la série validée 3 s après la précédente demande encore confirmation'));
  await context.close();
}
