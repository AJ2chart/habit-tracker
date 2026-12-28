import { BASE, MORNING, OUT, VIEWPORTS, btn, check, gotoToday, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * P3a : écran « Semaines » d'un programme. Semaine passée en deload d'un geste (une série de moins), séance modifiée
 * (heure fausse, jour, heure) et ajoutée, modèle « deload » en double absent de Modèles ; puis, une fois la semaine
 * venue : séance allégée à l'écran Séance, séances commencée, faite et passée non modifiables.
 */
export async function semainesPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Semaines · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
  const expect = async (t, what) => seen(t).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
  const openWeeks = async () => {
    await page.goto(`${BASE}/programmes`);
    await page.getByRole('button', { name: /^Semaines du programme Programme importé / }).filter({ visible: true }).first().click();
    await btn(page, 'Semaine 1').waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'écran absent', '« Semaines » n’ouvre pas les pastilles de semaine'));
    await page.waitForTimeout(500); // fin du passage d'un écran à l'autre
  };

  where.current = 'Semaines · semaine 1';
  await openWeeks();
  if ((await btn(page, 'Semaine 1').getAttribute('aria-selected')) !== 'true') report(where.current, 'semaine choisie', 'programme pas commencé : la semaine 1 n’est pas choisie');
  await expect('lun. 30 nov. · 18:30', 'de la séance du lundi');
  await expect('faite ✓', 'de la séance cochée du mardi');
  // Un nom de programme très long ne passe pas sous le bouton retour (vu au lot P3a, nom en sous-titre).
  const [backBox, nameBox] = [await btn(page, 'Retour').boundingBox(), await seen(/^Programme importé /).last().boundingBox()];
  if (!backBox || !nameBox || nameBox.y < backBox.y + backBox.height) report(where.current, 'textes superposés', 'le nom du programme passe sous le bouton retour');
  await expect('1 exercice · 3 séries', 'de la semaine normale');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/semaines.png`, fullPage: true });

  where.current = 'Semaines · deload';
  await btn(page, 'Semaine 2').click();
  const toggle = page.getByRole('switch', { name: 'Semaine deload' }).filter({ visible: true });
  if ((await toggle.getAttribute('aria-checked')) !== 'false') report(where.current, 'interrupteur', 'la semaine 2 est déjà en deload');
  await toggle.click();
  await btn(page, 'Semaine 2, deload').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'pastille', '« deload » absent de la pastille S2'));
  await expect('1 exercice · 2 séries', 'après le passage en deload (une série de moins)');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/semaines-deload.png`, fullPage: true });

  where.current = 'Semaines · séance modifiée';
  await btn(page, 'Modifier Séance A importée, jeu. 10 déc. · sans heure').click();
  const save = btn(page, 'Enregistrer la séance');
  await save.waitFor({ timeout: 15_000 });
  await page.waitForTimeout(600); // fin de la montée de la feuille
  const box = await save.boundingBox();
  if (!box || box.y > VIEWPORTS.petit.height / 3) report(where.current, 'Enregistrer hors d’atteinte', '« Enregistrer » n’est pas en haut de la feuille');
  const hour = page.getByLabel('Heure de la séance', { exact: true }).filter({ visible: true });
  await hour.fill('2500');
  await save.click();
  await expect('Heure invalide : écris-la comme 18:30 (ou laisse vide).', 'pour une heure fausse');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/semaines-seance.png` });
  await hour.fill('1015');
  await btn(page, 'Jour : sam. 12 déc.').click();
  await save.click();
  await expect('sam. 12 déc. · 10:15', 'après le changement de jour et d’heure');
  await expect('1 exercice · 2 séries', 'après le déplacement dans la semaine deload');

  where.current = 'Semaines · séance ajoutée';
  await btn(page, '+ Ajouter une séance').click();
  await save.waitFor({ timeout: 15_000 });
  await page.waitForTimeout(600);
  await save.click();
  await expect('Choisis un modèle de séance.', 'sans modèle choisi');
  await check(page, where.current);
  await btn(page, 'Modèle : Haut du corps').click();
  await save.click();
  await expect('lun. 7 déc. · sans heure', 'de la séance ajoutée');
  await expect('3 exercices · 7 séries', 'de la séance ajoutée en semaine deload (10 séries d’habitude)');
  await check(page, `${where.current} · après`);

  where.current = 'Semaines · Programmes et Modèles';
  await page.goto(`${BASE}/programmes`);
  await expect('Deload : S2', 'de la ligne « Semaines »');
  await check(page, where.current);
  await page.goto(`${BASE}/modeles`);
  await btn(page, 'Modifier le modèle Séance A importée').waitFor({ timeout: 60_000 });
  if (await btn(page, 'Modifier le modèle Séance A importée – Déload').count()) report(where.current, 'doublon deload', 'le modèle deload en double est encore listé dans Modèles');
  if (!(await btn(page, 'Modifier le modèle Semaine légère – Déload').count())) report(where.current, 'modèle perdu', 'un modèle deload sans version normale a disparu');

  // Le samedi venu : la séance se fait avec une série de moins.
  where.current = 'Semaines · fiche de la séance deload';
  await page.clock.setFixedTime(new Date('2026-12-12T09:00:00'));
  await gotoToday(page);
  await page.getByRole('button', { name: /^Séance A importée, .*Ouvrir$/ }).filter({ visible: true }).first().click();
  await expect('Semaine allégée : une série de moins par exercice aujourd’hui.', 'de l’écran de la séance');
  await page.waitForTimeout(500);
  await check(page, where.current);

  where.current = 'Semaines · séance deload commencée';
  await gotoToday(page);
  await page.getByRole('button', { name: /^Séance A importée, .*Ouvrir$/ }).filter({ visible: true }).first().click();
  await btn(page, 'Commencer la séance').click();
  await expect(/sur 2$|\/2/, 'de l’écran Séance (2 séries au lieu de 3)');
  await btn(page, 'Valider la série').click();
  await page.waitForTimeout(800);
  await openWeeks();
  if ((await btn(page, 'Semaine 2, deload').getAttribute('aria-selected').catch(() => null)) !== 'true') report(where.current, 'semaine choisie', 'la semaine en cours (S2) n’est pas choisie');
  await expect('commencée', 'de la séance commencée');
  await expect('passée', 'de la séance du lundi pas faite');
  if (await page.getByRole('button', { name: /^Modifier / }).filter({ visible: true }).count()) report(where.current, 'séance modifiable', 'une séance commencée ou passée est encore modifiable');
  // Retirer le deload ne change pas la séance commencée.
  await toggle.click();
  await btn(page, 'Semaine 2').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'pastille', '« deload » reste sur la pastille S2'));
  await expect('1 exercice · 2 séries', 'de la séance commencée après le retrait du deload');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/semaines-commencee.png`, fullPage: true });
  await toggle.click();
  await btn(page, 'Semaine 2, deload').waitFor({ timeout: 15_000 });

  where.current = 'Semaines · semaine finie';
  await btn(page, 'Semaine 1').click();
  await page.waitForTimeout(300);
  if ((await toggle.count()) || (await btn(page, '+ Ajouter une séance').count())) report(where.current, 'semaine modifiable', 'une semaine finie propose encore le deload ou l’ajout');
  await check(page, where.current);
  await page.clock.setFixedTime(new Date('2026-12-22T09:00:00'));
  await openWeeks();
  await expect('Semaine deload.', 'd’une semaine deload finie');
  await check(page, `${where.current} · deload`);

  where.current = 'Semaines · programme inconnu';
  await page.goto(`${BASE}/programme?plan=inconnu`);
  await expect('Ce programme n’existe plus.', 'pour un programme inconnu');
  await check(page, where.current);
  await context.close();
}
