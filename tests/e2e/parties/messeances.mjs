import { together } from '../lanceur.mjs';
import { BASE, MORNING, OUT, VIEWPORTS, btn, check, report, waitReady, watchConsole, yellowButtons } from '../outils.mjs';

/**
 * Lot 57e2 : « Mes séances » (liste, nom et exercices changés, ne plus proposer puis annuler, création), « Nouvelle
 * séance » depuis la fiche d'un bloc et depuis la routine du matin, semaines d'un programme fini depuis son bilan.
 */
export async function mesSeancesPass(browser) {
  await together(['petit', 'telephone'].flatMap((vp) => [listAt(browser, VIEWPORTS[vp]), entriesAt(browser, VIEWPORTS[vp])]));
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
  /** Type, exercices touchés, réglages : jusqu'au nom à changer. */
  const compose = async (kind, exercises) => {
    await button(new RegExp(`^${kind}, `)).first().click({ timeout: 20_000 });
    for (const e of exercises) await button(e).first().click({ timeout: 20_000 });
  };
  const name = page.getByLabel('Nom de la séance', { exact: true }).filter({ visible: true });
  return { context, page, step, where, seen, button, wait, gone, shot, seed, compose, name };
}

async function listAt(browser, vp) {
  const { context, page, step, where, seen, button, wait, gone, shot, seed, compose, name } = await open(browser, vp, 'messeances');
  step('liste');
  await seed('seances-libres');
  await page.goto(`${BASE}/mes-seances`);
  await wait(button(/^Pull A, 2 exercices/), 'séance « Pull A »');
  if ((await yellowButtons(page)).length) report(where.current, 'bouton jaune', 'un bouton jaune dans une liste sans action principale');
  await shot('liste');

  step('séance');
  await button(/^Pull A, /).first().click();
  await wait(name, 'nom de la séance');
  await shot('seance');
  await name.fill('Push B');
  // Clavier ouvert : le nom et le bouton restent à l'écran.
  await name.click();
  await page.setViewportSize({ ...vp, height: vp.height - 300 });
  await page.waitForTimeout(300);
  const field = await name.boundingBox();
  const save = await btn(page, 'Enregistrer').boundingBox();
  if (!field || !save || field.y < 0 || field.y + field.height > save.y || save.y + save.height > vp.height - 300) report(where.current, 'clavier', 'le nom ou « Enregistrer » est caché');
  await shot('clavier');
  await page.setViewportSize(vp);
  await btn(page, 'Enregistrer').click();
  await wait(seen('Tu as déjà une séance « Push B ».'), 'nom déjà pris');
  await shot('nom-pris');
  await name.fill('Dos léger');
  await btn(page, 'Retour').click();
  await wait(seen('Abandonner les modifications\u00a0?'), 'question avant de quitter');
  await btn(page, 'Continuer').click();
  await btn(page, 'Enregistrer').click();
  await wait(button(/^Dos léger, 2 exercices/), 'nouveau nom dans la liste');
  if (await button(/^Pull A, /).count()) report(where.current, 'nom', 'l’ancien nom est encore dans la liste');

  step('ne plus proposer');
  await button(/^Dos léger, /).first().click();
  await btn(page, 'Ne plus proposer').click({ timeout: 20_000 });
  await wait(seen('Dos léger n’est plus proposée'), 'bandeau');
  await gone(button(/^Dos léger, /), 'la séance est encore dans la liste');
  await shot('masquee');
  await btn(page, 'Annuler : Dos léger n’est plus proposée').click();
  await wait(button(/^Dos léger, /), 'séance revenue après « Annuler »');

  step('créer');
  await btn(page, 'Nouvelle séance').click();
  await wait(seen('Quel type de séance ?'), 'choix du type');
  await shot('type');
  await compose('Push', [/^Pompes/]);
  await shot('exercices');
  await btn(page, /^Ajouter/, false).last().click();
  await wait(name, 'nom à changer');
  await shot('nouvelle');
  await name.fill('Morning push ups');
  await btn(page, 'Créer la séance').click();
  await wait(button(/^Morning push ups, Pompes, 3 × 20$/), 'séance créée');
  await shot('creee');

  // Ce que seul l'ancien éditeur savait faire : un exercice créé en intervalles, l'erreur au-dessus du bouton.
  step('intervalles');
  await btn(page, 'Nouvelle séance').click();
  await compose('Cardio', []);
  await page.getByLabel('Chercher ou créer un exercice').filter({ visible: true }).fill('Côtes');
  await btn(page, 'Créer « Côtes »').click();
  await btn(page, 'Ajouter 1 exercice').click();
  await page.getByRole('tab', { name: 'Intervalles' }).filter({ visible: true }).click();
  await btn(page, 'Fractionné 45/15 ×12').click();
  await name.scrollIntoViewIfNeeded();
  await shot('intervalles');
  const effort = page.getByLabel('Durée de l’intervalle 1 du groupe 1', { exact: true }).filter({ visible: true });
  await effort.fill('abc');
  await btn(page, 'Créer la séance').click();
  const alert = page.getByRole('alert').filter({ visible: true });
  await wait(alert, 'erreur d’une durée illisible');
  const [told, create] = [await alert.first().boundingBox(), await btn(page, 'Créer la séance').boundingBox()];
  if (!told || !create || told.y < 0 || told.y + told.height > create.y + 1) report(where.current, 'erreur cachée', 'l’erreur n’est pas entière au-dessus du bouton');
  await shot('intervalles-erreur');
  await effort.fill('0:50');
  await btn(page, 'Ajouter un groupe').click();
  await page.getByRole('tab', { name: 'Son : bip' }).filter({ visible: true }).scrollIntoViewIfNeeded();
  await shot('intervalles-bas');
  await btn(page, 'Retirer le groupe 2').click();
  await btn(page, 'Créer la séance').click();
  await wait(button(/^Cardio.*, Côtes, /), 'séance en intervalles créée');

  step('vide');
  await page.goto(`${BASE}/ma-seance?id=inconnue`);
  await wait(seen('Cette séance n’est plus dans ta liste.'), 'séance inconnue');
  await seed('empty');
  await page.goto(`${BASE}/mes-seances`);
  await wait(seen(/^Aucune pour l’instant/), 'liste vide');
  await shot('vide');
  step('noms très longs');
  await seed('extreme');
  await page.goto(`${BASE}/mes-seances`);
  await wait(button(/^Haut du corps, /), 'séance « Haut du corps »');
  await shot('longs');
  await context.close();
}

async function entriesAt(browser, vp) {
  const { context, page, step, wait, seen, button, shot, seed, compose, name } = await open(browser, vp, 'creerseance');
  step('fiche du bloc');
  await seed('seances-libres');
  await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
  await btn(page, 'Type : Séance').click();
  await btn(page, 'Séance : aucune').click();
  await wait(button('Nouvelle séance'), '« Nouvelle séance » dans le choix');
  await shot('bloc');
  await btn(page, 'Nouvelle séance').click();
  await compose('Push', [/^Dips/]);
  await btn(page, /^Ajouter/, false).last().click();
  await name.fill('Dips du midi');
  await btn(page, 'Créer la séance').click();
  await wait(seen('Dips du midi'), 'bloc créé avec sa séance');
  await shot('bloc-cree');

  step('routine du matin');
  await seed('routine');
  await page.goto(`${BASE}/reglages/matin`);
  await btn(page, '+ Ajouter une étape').click({ timeout: 60_000 });
  await btn(page, 'Nouvelle séance').scrollIntoViewIfNeeded();
  await shot('etape');
  await btn(page, 'Nouvelle séance').click();
  await compose('Push', [/^Pompes/]);
  await btn(page, /^Ajouter/, false).last().click();
  await name.fill('Pompes serrées');
  await btn(page, 'Créer la séance').click();
  await wait(button(/^Étape 5, Pompes serrées/), 'étape ajoutée à la fin');
  await shot('etape-creee');

  step('menu');
  await seed('programme');
  await page.goto(`${BASE}/seances`);
  await btn(page, /^Programme, semaine/, false).click({ timeout: 60_000 });
  await btn(page, 'Options du programme').click();
  await wait(button('Mes séances'), '« Mes séances » dans le menu');
  await shot('menu');

  step('programme fini');
  await seed('programme-fini');
  await page.clock.setFixedTime(new Date('2026-12-04T08:00:00'));
  await page.goto(`${BASE}/programmes-finis`);
  await button(/^Bilan de Force, /).first().click({ timeout: 60_000 });
  await wait(button('Semaine par semaine'), 'semaines depuis le bilan');
  await shot('bilan');
  await btn(page, 'Semaine par semaine').click();
  await wait(button('Options du programme'), 'semaines du programme fini');
  await shot('semaine-finie');
  await btn(page, 'Options du programme').click();
  await btn(page, 'Retirer ce programme').click();
  await btn(page, 'Oui, retirer Force').click();
  await wait(seen('Programmes finis'), 'retour à la liste après « Retirer »');
  await wait(seen(/^Aucun pour l’instant/), 'liste vide une fois retiré');
  await shot('retire');
  await context.close();
}
