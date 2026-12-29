import { together } from '../lanceur.mjs';
import { BASE, MORNING, OUT, VIEWPORTS, btn, check, report, waitReady, watchConsole, yellowButtons } from '../outils.mjs';

/**
 * Lot 57e1 : menu de la semaine (Programmes finis, tableau, Mes exercices, Retirer), liste des exercices (type, recherche,
 * doublons), fiche (nom sur place, type, progression, réunir, séparer), et les mêmes accès sans programme en cours.
 */
export async function mesExercicesPass(browser) {
  await together(['petit', 'telephone'].flatMap((vp) => [exercisesAt(browser, VIEWPORTS[vp]), menuAt(browser, VIEWPORTS[vp])]));
}

async function open(browser, vp, part) {
  const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: '' };
  const step = (name) => (where.current = `${part} · ${name} · ${vp.width} px`);
  step('chargement');
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  const seen = (text) => page.getByText(text, { exact: typeof text === 'string' }).filter({ visible: true });
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
  const wait = (loc, what) => loc.first().waitFor({ timeout: 20_000 }).then(() => true, () => (report(where.current, 'élément absent', what), false));
  const gone = (loc, what) => loc.first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'élément de trop', what));
  const shot = async (name) => {
    await page.waitForTimeout(500); // panneau ou bandeau arrivé en place
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${part}-${name}-${vp.width}.png` });
  };
  const seed = async (name) => {
    await page.goto(`${BASE}/?seed=${name}`);
    await waitReady(page);
  };
  return { context, page, step, where, seen, button, wait, gone, shot, seed };
}

async function exercisesAt(browser, vp) {
  const { context, page, step, where, seen, button, wait, gone, shot, seed } = await open(browser, vp, 'mesexercices');
  const field = page.getByLabel('Chercher un exercice', { exact: true }).filter({ visible: true });
  const name = page.getByLabel('Nom de l’exercice', { exact: true }).filter({ visible: true });
  const named = async (text) => {
    await wait(name, 'fiche de l’exercice');
    for (let i = 0; i < 40 && (await name.inputValue()) !== text; i++) await page.waitForTimeout(100);
    if ((await name.inputValue()) !== text) report(where.current, 'nom', `« ${await name.inputValue()} » au lieu de « ${text} »`);
  };
  const search = async (text, row) => {
    await field.fill(text);
    await wait(button(row), `« ${row} » en cherchant « ${text} »`);
  };

  // Liste : doublons en haut, un type à la fois ; la recherche porte sur tous les types.
  step('liste');
  await seed('extreme');
  await page.goto(`${BASE}/mes-exercices`);
  await wait(button('Réunir Face pull et Face pull poulie'), 'doublon « Face pull »');
  await wait(button('Réunir Pull ups et Pull-ups'), 'doublon « Pull ups »');
  if (await button(/^Réunir .*Vertical/).count()) report(where.current, 'doublon deviné', 'une traduction est proposée comme doublon');
  if ((await yellowButtons(page)).length) report(where.current, 'bouton jaune', 'un bouton jaune dans une liste sans action principale');
  await shot('liste');
  await page.getByRole('tab', { name: 'Gainage', exact: true }).filter({ visible: true }).click();
  await wait(button(/^Gainage, /), 'exercices de gainage');
  if (await button(/^Pull-ups, /).count()) report(where.current, 'type', 'un exercice de tirage est rangé en gainage');
  await search('VERTICAL', /^Vertical Pull, /);
  await shot('recherche');
  await field.fill('zzz');
  await wait(seen('Aucun exercice de ce nom.'), 'recherche sans résultat');
  await btn(page, 'Effacer la recherche').click();

  // Doublon réuni depuis la liste, puis annulé.
  step('réunir un doublon');
  await btn(page, 'Réunir Pull ups et Pull-ups').click();
  await wait(seen('Tu gardes quel nom\u00a0?'), 'question du nom');
  await shot('garder');
  await btn(page, 'Garder Pull-ups').click();
  await wait(seen('Réunis dans Pull-ups'), 'bandeau après la réunion');
  await gone(button('Réunir Pull ups et Pull-ups'), 'le doublon reste après la réunion');
  await shot('reunis');
  await btn(page, 'Annuler : Réunis dans Pull-ups').click();
  await wait(button('Réunir Pull ups et Pull-ups'), 'doublon revenu après « Annuler »');

  // Fiche : nom sur place, enregistré en quittant le champ ou la fiche ; vide, l'ancien revient.
  step('fiche');
  await search('vertical pull', /^Vertical Pull, /);
  await button(/^Vertical Pull, /).first().click();
  await named('Vertical Pull');
  await shot('fiche');
  await name.fill('   ');
  await name.blur();
  await named('Vertical Pull');
  await name.fill('Tirage prise neutre');
  await name.blur();
  await named('Tirage prise neutre');
  await btn(page, 'Retour').click();
  await search('neutre', /^Tirage prise neutre, /);
  await button(/^Tirage prise neutre, /).first().click();
  await named('Tirage prise neutre');
  // Nom tapé puis fiche quittée d'un même geste.
  await name.fill('Vertical Pull');
  await btn(page, 'Retour').click();
  await search('vertical pull', /^Vertical Pull, /);
  await button(/^Vertical Pull, /).first().click();
  await named('Vertical Pull');

  step('type');
  await btn(page, 'Type, Pull').click();
  await shot('type');
  await btn(page, 'Gainage').click();
  await wait(button('Type, Gainage'), 'type changé');
  await btn(page, 'Type, Gainage').click();
  await btn(page, 'Pull').click();
  await wait(button('Type, Pull'), 'type remis');

  // Nom déjà pris : réunir ; refusé, l'ancien nom revient.
  step('nom déjà pris');
  await name.fill('tirage-vertical');
  await name.blur();
  await wait(seen('Réunir avec Tirage vertical\u00a0?'), 'question du nom déjà pris');
  await shot('nom-pris');
  await btn(page, 'Garder les deux').click();
  await named('Vertical Pull');

  // Réunir à la main : pas d'exercice compté autrement ; retour d'une vue à l'autre ; séparer plus tard, depuis la fiche.
  step('réunir');
  await btn(page, 'Réunir avec un autre').click();
  await wait(button(/^Tirage vertical, /), '« Tirage vertical » proposé');
  if (await button(/^Gainage, /).count()) report(where.current, 'genre mêlé', 'un exercice en durée est proposé pour un exercice en répétitions');
  await shot('reunir');
  await btn(page, 'Retour').click();
  await named('Vertical Pull');
  await btn(page, 'Réunir avec un autre').click();
  await button(/^Tirage vertical, /).first().click();
  await btn(page, 'Garder Tirage vertical').click();
  await wait(seen('Réunis dans Tirage vertical'), 'bandeau de retour dans la liste');
  step('séparer');
  await search('tirage vertical', /^Tirage vertical, /);
  await button(/^Tirage vertical, /).first().click();
  await named('Tirage vertical');
  await wait(button('Séparer Vertical Pull'), '« Séparer » dans la fiche');
  if (await button('Séparer Lat pull-down').count()) report(where.current, 'ligne de trop', 'séparation proposée pour une fusion sans trace');
  await shot('separer');
  await btn(page, 'Séparer Vertical Pull').click();
  await wait(seen('Séparer Vertical Pull\u00a0?'), 'question avant de séparer');
  await shot('separer-question');
  await btn(page, 'Oui, séparer Vertical Pull').click();
  await gone(button('Séparer Vertical Pull'), '« Séparer » reste après avoir séparé');
  await btn(page, 'Retour').click();
  await search('vertical', /^Vertical Pull, /);

  step('introuvable, vide');
  await page.goto(`${BASE}/exercice?id=inconnu`);
  await wait(seen('Cet exercice n’est plus dans ta liste.'), 'exercice inconnu');
  await seed('empty');
  await page.goto(`${BASE}/mes-exercices`);
  await wait(seen(/^Aucun exercice pour l’instant/), 'liste vide');
  await shot('vide');
  await page.goto(`${BASE}/programmes-finis`);
  await wait(seen(/^Aucun pour l’instant/), 'aucun programme fini');
  await shot('finis-vide');
  await context.close();
}

async function menuAt(browser, vp) {
  const { context, page, step, where, seen, button, wait, gone, shot, seed } = await open(browser, vp, 'menuprogramme');
  const week = async () => {
    await page.goto(`${BASE}/seances`);
    await btn(page, /^Programme, semaine/, false).click({ timeout: 60_000 });
    await btn(page, 'Options du programme').click();
  };
  step('menu');
  await seed('programme');
  await week();
  for (const t of ['Nouveau programme', 'Programmes finis', 'Exporter en tableau Excel', 'Mes exercices', 'Retirer ce programme']) await wait(button(t), `« ${t} » dans le menu`);
  await shot('menu');
  const file = page.waitForEvent('download', { timeout: 20_000 }).catch(() => null);
  await btn(page, 'Exporter en tableau Excel').click();
  if (!(await file)?.suggestedFilename().endsWith('.xlsx')) report(where.current, 'tableau', 'aucun fichier .xlsx');

  // Un exercice noté : ses séries, et sa progression dans l'Analyse.
  step('progression');
  await btn(page, 'Options du programme').click();
  await btn(page, 'Mes exercices').click();
  await button(/^Tractions, /).first().click({ timeout: 20_000 });
  await wait(seen(/\d+ séries notées$/), 'nombre de séries notées');
  await shot('fiche-notee');
  await btn(page, 'Progression').click();
  await wait(seen('Exercice'), 'écran de progression');
  await page.waitForURL(/analyse-exercice/);
  await page.goBack();
  await wait(button('Progression'), 'fiche retrouvée');

  step('retirer');
  await week();
  await btn(page, 'Retirer ce programme').click();
  await wait(seen('Retirer ce programme\u00a0?'), 'question avant de retirer');
  await wait(seen(/^\d+ séances à venir en moins\. Celles déjà faites restent\.$/), 'nombre de séances à venir');
  await shot('retirer');
  await btn(page, 'Garder le programme').click();
  await gone(button('Garder le programme'), 'panneau resté ouvert');
  await wait(seen(/^Semaine \d+$/).or(seen(/^Semaine \d+ sur \d+$/)), 'semaine toujours là après « Garder »');
  await btn(page, 'Options du programme').click();
  await btn(page, 'Retirer ce programme').click();
  await btn(page, 'Oui, retirer Force').click();
  await wait(button('Lancer un programme'), 'onglet Séances sans programme');
  await shot('retire');

  // Sans programme en cours : mêmes accès depuis « Nouveau programme ».
  step('programme fini');
  await seed('programme-fini');
  await page.clock.setFixedTime(new Date('2026-12-04T08:00:00'));
  await page.goto(`${BASE}/nouveau-programme`);
  await btn(page, 'Programmes et exercices').click({ timeout: 60_000 });
  await shot('sans-programme');
  await btn(page, 'Programmes finis').click();
  const row = button(/^Bilan de Force, \d+ .* – \d+ .*, 20 sur 24 séances tenues$/);
  await wait(row, 'programme fini, ses dates et ses séances');
  await shot('finis');
  await row.click();
  await wait(seen('Programme fini, séances tenues'), 'bilan');
  await btn(page, 'Retour').click();
  await wait(row, '« Retour » du bilan');
  await context.close();
}
