import { BASE, MORNING, OUT, VIEWPORTS, check, gotoToday, numberIs, report, watchConsole } from '../outils.mjs';
import { together } from '../lanceur.mjs';

/**
 * Objectifs (lot 62a) : le ciel étoilé, une composante à la fois, la page d'un objectif et ses trois sortes, la fiche.
 * Chaque texte qui n'apparaît que dans certains cas est affiché une fois : arrêté, trop lent, date passée, atteint, à découper, vide.
 */
async function open(browser, viewport, seed, where) {
  const context = await browser.newContext({ viewport, colorScheme: 'dark', locale: 'fr-FR' });
  const page = await context.newPage();
  watchConsole(page, where);
  await page.clock.install({ time: new Date(MORNING) });
  await page.goto(`${BASE}/objectifs?seed=${seed}`);
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
  await button('Nouvel objectif').first().waitFor({ timeout: 180_000 });
  // Rouvert sans les données de test : c'est là seulement que BASE_LENTE ralentit la base.
  await page.goto(`${BASE}/objectifs`);
  await button('Nouvel objectif').first().waitFor({ timeout: 60_000 });
  const title = async (name) => page.getByRole('heading', { name, exact: true }).filter({ visible: true }).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'ciel', `titre « ${name} » absent`));
  /** Texte attendu à l'écran visible, une fois les données arrivées. */
  const see = async (text, what) => {
    const found = typeof text === 'string' ? page.getByText(text, { exact: true }) : page.getByText(text);
    await found.filter({ visible: true }).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${text} » absent ${what}`));
  };
  const shot = async (name) => { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/objectifs-${viewport.width}-${name}.png` }); };
  /** Tout tient sans défiler (téléphone de l'utilisateur). */
  const fits = async (name) => {
    const over = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter((e) => e.checkVisibility() && e.clientHeight > innerHeight / 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight - e.clientHeight)));
    if (over > 1) report(where.current, 'écran qui défile', `${name} : ${over} px de trop, tout doit tenir sans défiler`);
  };
  return { context, page, button, title, see, shot, fits };
}

async function main(browser, viewport) {
  const where = { current: `objectifs · ${viewport.width}` };
  const step = (s) => { where.current = `objectifs · ${viewport.width} · ${s}`; };
  const { context, page, button, title, see, shot, fits } = await open(browser, viewport, 'objectifs', where);
  const phone = viewport.width >= 390 && viewport.width < 800;
  const texts = async (list, what) => { for (const x of list) await see(x, what); };
  const stars = () => page.getByTestId(/^etoile-\d$/).filter({ visible: true }).count();
  const back = async (name) => { await button('Retour').click(); await button('Nouvel objectif').first().waitFor({ timeout: 15_000 }); await button(name).first().waitFor({ timeout: 15_000 }); };

  step('Sport');
  await title('40 sur 50\u00a0kg');
  await texts(['N’avance plus\u00a0: Dips lestés', '5 semaines au même poids', '12 sur 42\u00a0km', '14 sur 20'], 'du ciel de Sport');
  if ((await stars()) !== 7) report(where.current, 'étoiles', `${await stars()} étoiles au lieu de 7`);
  if (phone) await fits('Sport, 7 objectifs');
  await check(page, where.current);
  await shot('sport');

  step('autres composantes');
  // Par son nom sous le ciel, puis par sa petite constellation.
  await button('Travail').click();
  await title('0 sur 3');
  await texts(['Le moins avancé\u00a0: VAE', 'Pour juin 2027', '1 sur 3 étapes'], 'du ciel de Travail');
  if ((await stars()) !== 2) report(where.current, 'étoiles', `${await stars()} étoiles au lieu de 2`);
  await check(page, where.current);
  await shot('tssr');
  await page.getByTestId('composante-Finances').click();
  await title('1\u00a0500 sur 10\u00a0000\u00a0€');
  await texts(['Trop lent\u00a0: Épargner 10 000 €', 'À ce rythme : 7 350 € fin 2027'], 'du ciel de Finances');
  await check(page, where.current);
  await shot('argent');

  step('mesuré par les séances');
  await button('Sport').click();
  await title('40 sur 50\u00a0kg');
  // Une étoile s'ouvre comme sa ligne.
  await page.getByTestId('etoile-2').click();
  await button('Modifier l’objectif').waitFor({ timeout: 15_000 });
  await texts(['Meilleure charge', 'Dernier progrès', 'il y a 5 semaines', 'aujourd’hui, Push A', 'Mesuré par tes séances. Rien à noter.'], 'de la page Dips lestés');
  if (await page.getByRole('textbox').filter({ visible: true }).count()) report(where.current, 'champ', 'un objectif mesuré par les séances ne se note pas à la main');
  if (phone) await fits('page Dips lestés');
  await check(page, where.current);
  await shot('dips');
  await back('Travail');
  await button(/^Marathon, /).click();
  await button('Modifier l’objectif').waitFor({ timeout: 15_000 });
  await texts(['Plus longue sortie', 'Pour mars 2027', '+7 km par mois', '+2 km par mois', '20 km fin mars'], 'de la page Marathon');
  await check(page, where.current);
  await shot('marathon');
  await back('Travail');

  step('étapes');
  await button('Travail').click();
  await button(/^VAE, /).click();
  const box = (name) => page.getByRole('checkbox', { name, exact: true }).filter({ visible: true });
  await box('Dossier accepté').click();
  await title('1 sur 3 étapes');
  await page.getByLabel('Ajouter une étape', { exact: true }).filter({ visible: true }).fill('Oral-blanc à l’école');
  await page.keyboard.press('Enter');
  await box('Oral-blanc à l’école').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'étape', 'l’étape ajoutée avec Entrée n’apparaît pas'));
  await title('1 sur 4 étapes');
  await check(page, where.current);
  await shot('etapes');
  await box('Dossier accepté').click();
  await title('0 sur 4 étapes');

  step('étapes retirées dans la fiche');
  await button('Modifier l’objectif').click();
  await button('Retirer Oral-blanc à l’école').click();
  await check(page, where.current);
  await shot('modifier');
  await button('Enregistrer').click();
  await title('0 sur 3 étapes');
  await back('Finances');

  step('chiffre noté à la main');
  await button('Finances').click();
  await button(/^Épargner 10 000 €, /).click();
  const amount = page.getByLabel('Ajouter, en €', { exact: true }).filter({ visible: true });
  await amount.fill('abc');
  await button('Ajouter').click();
  await see('Écris un nombre, par exemple 200.', 'd’un montant illisible');
  await check(page, where.current);
  await amount.fill('200');
  await button('Ajouter').click();
  await title('1\u00a0700 sur 10\u00a0000\u00a0€');
  await see('Noté : 200\u00a0€', 'du bandeau');
  await check(page, where.current);
  await shot('montant');
  await button(/^Annuler : /).click();
  await title('1\u00a0500 sur 10\u00a0000\u00a0€');
  await back('Finances');

  step('huitième objectif');
  await button('Nouvel objectif').click();
  const field = (name) => page.getByLabel(name, { exact: true }).filter({ visible: true });
  const what = field('Quoi ?');
  await what.fill('Dips lestés');
  await field('Jusqu’où ? Vide si ça avance par étapes').fill('60 kg');
  await see('7 objectifs dans Sport, c’est le maximum.', 'de la fiche');
  if (await button('Créer').isEnabled()) report(where.current, 'maximum', '« Créer » reste possible au huitième objectif');
  await check(page, where.current);
  await shot('maximum');
  await button('Annuler et fermer la fiche').click();
  await button('Fermer sans enregistrer').or(button('Abandonner')).first().click({ timeout: 3_000 }).catch(() => {});
  await what.waitFor({ state: 'detached', timeout: 15_000 });

  step('retirer, puis annuler');
  await button('Sport').click();
  // Deux fois de suite : le bandeau revient à chaque retrait.
  for (const time of ['1re', '2e']) {
    where.current = `objectifs · ${viewport.width} · retirer, ${time} fois`;
    await button(/^Squat, /).click();
    await button('Modifier l’objectif').click();
    await button('Retirer cet objectif').click();
    await see('Squat retiré', 'du bandeau');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="etoile-"]')].filter((e) => e.checkVisibility()).length === 6, null, { timeout: 15_000 }).catch(() => report(where.current, 'retrait', 'l’étoile de l’objectif retiré reste là'));
    await check(page, where.current);
    await shot('retire');
    await button(/^Annuler : /).click();
    await button(/^Squat, /).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'annuler', 'l’objectif retiré ne revient pas'));
  }
  await context.close();
}

/** Fin du lot : « Dips lestés, 50 kg », rien d'autre à taper, et la charge des anciennes séances est déjà là. */
async function create(browser, viewport) {
  const where = { current: `objectifs · ${viewport.width} · créer` };
  const { context, page, button, title, see, shot } = await open(browser, viewport, 'objectifs-2', where);
  const field = (name) => page.getByLabel(name, { exact: true }).filter({ visible: true });
  await button('Nouvel objectif').click();
  await field('Quoi ?').fill('Dips lestés');
  await see('Tu coches des étapes.', 'de la fiche sans chiffre');
  await field('Jusqu’où ? Vide si ça avance par étapes').fill('50 kg');
  await see('Mesuré par tes séances. Rien à noter.', 'de la fiche');
  await check(page, where.current);
  await shot('fiche');
  // L'exercice reconnu se change, et « Aucun » passe à la main.
  await button('Exercice qui le mesure : Dips').click();
  await check(page, `${where.current} · exercices`);
  await shot('exercices');
  await button('Aucun, je note').last().click();
  await see('Tu notes tes résultats toi-même.', 'de la fiche');
  await button('Exercice qui le mesure : aucun').click();
  await button('Dips').click();
  await field('Pour quand ? Facultatif').fill('bientôt');
  await see('Date pas comprise. Écris par exemple « juin 2027 ».', 'de la fiche');
  await field('Pour quand ? Facultatif').fill('mars 2020');
  await see('Cette date est déjà passée.', 'de la fiche');
  await field('Jusqu’où ? Vide si ça avance par étapes').fill('beaucoup');
  await see('Écris un nombre, par exemple « 50 kg », ou laisse vide pour avancer par étapes.', 'de la fiche');
  await check(page, where.current);
  await shot('erreur');
  await field('Jusqu’où ? Vide si ça avance par étapes').fill('50 kg');
  await field('Pour quand ? Facultatif').fill('');
  await button('Créer').click();
  await title('40 sur 50\u00a0kg');
  await see('Meilleure charge', 'de la page ouverte après « Créer »');
  await button('Retour').click();
  await button(/^Dips lestés, /).waitFor({ timeout: 15_000 });
  await title('40 sur 50\u00a0kg');
  // Sans chiffre : pas encore d'étape. Une composante neuve s'ouvre sur le nouvel objectif.
  await button('Nouvel objectif').click();
  await field('Quoi ?').fill('Apprendre le piano');
  await button('Créer').click();
  await title('À découper');
  await check(page, `${where.current} · sans étape`);
  await button('Retour').click();
  await title('À découper');
  await check(page, `${where.current} · Perso`);
  await shot('autre');
  // Résultat noté à la main dans Sport : le meilleur compte.
  await button('Nouvel objectif').click();
  await field('Quoi ?').fill('Curl-marteau');
  await field('Jusqu’où ? Vide si ça avance par étapes').fill('30 kg');
  await button('Sport').last().click();
  const known = button(/^Exercice qui le mesure : (?!aucun)/);
  if (await known.count()) {
    await known.click();
    await button('Aucun, je note').last().click();
  }
  await button('Créer').click();
  await field('Ton résultat, en kg').fill('22,5');
  await button('Noter').click();
  await title('22,5 sur 30\u00a0kg');
  await see('Meilleur résultat', 'de la page');
  await check(page, `${where.current} · résultat`);
  await shot('resultat');
  await context.close();
}

/** Lot 62b bis : les cinq composantes tiennent sur une ligne, et quatre petites constellations dans le ciel. */
async function five(browser, viewport) {
  const where = { current: `objectifs · ${viewport.width} · cinq composantes` };
  const { context, page, button, title, see, shot } = await open(browser, viewport, 'objectifs-cinq', where);
  const names = ['Sport', 'Santé', 'Travail', 'Finances', 'Perso'];
  const oneLine = async () => {
    // Lues d'un coup : une par une, elles changent pendant que la fiche glisse à l'ouverture (fausse alerte vue sur appareil ralenti).
    for (const n of names) await button(n).last().waitFor();
    const tops = await page.evaluate((all) => {
      const seen = [...document.querySelectorAll('[role="button"]')].filter((e) => e.checkVisibility({ visibilityProperty: true }));
      return all.map((n) => Math.round(seen.filter((e) => e.textContent.trim() === n).at(-1)?.getBoundingClientRect().top ?? -1));
    }, names);
    if (new Set(tops).size !== 1) report(where.current, 'composantes sur deux lignes', JSON.stringify(tops));
  };
  await see('Santé', 'du ciel');
  await oneLine();
  await check(page, where.current);
  await shot('cinq');
  for (const [name, heading] of [['Santé', 'Encore 7 kg'], ['Perso', 'À découper']]) {
    await page.getByTestId(`composante-${name}`).filter({ visible: true }).click();
    await title(heading);
    await check(page, `${where.current} · ${name}`);
    await shot(`cinq-${name === 'Santé' ? 'sante' : 'perso'}`);
  }
  await button('Nouvel objectif').click();
  await see('Dans quoi ?', 'de la fiche');
  await oneLine();
  await context.close();
}

/** Lot 62b bis : un chiffre qui baisse, depuis un point de départ. */
async function weight(browser, viewport) {
  const where = { current: `objectifs · ${viewport.width} · santé` };
  const { context, page, button, title, see, shot } = await open(browser, viewport, 'objectifs-sante', where);
  const field = (name) => page.getByLabel(name, { exact: true }).filter({ visible: true });
  await see('Atteint', 'du tour de taille');
  await check(page, where.current);
  await shot('sante');
  await button(/^Peser 75 kg, /).click();
  await title('Encore 3,6 kg');
  await see('Dernier chiffre : 78,6 kg', 'de la page');
  await check(page, `${where.current} · page`);
  await shot('poids');
  await field('Où tu en es, en kg').fill('-2');
  await button('Noter').click();
  await see('Écris le chiffre du jour, pas ce que tu as gagné ou perdu.', 'd’un écart noté à la place du poids');
  await field('Où tu en es, en kg').fill('82');
  await button('Noter').click();
  await title('Encore 7 kg');
  await field('Où tu en es, en kg').fill('75');
  await button('Noter').click();
  await title('Atteint');
  await check(page, `${where.current} · atteint`);
  await shot('poids-atteint');
  await button('Retour').click();
  await button(/^Tour de bras, /).click();
  await title('Encore 2,5 cm');
  await check(page, `${where.current} · qui monte`);
  await shot('bras');
  await button('Retour').click();

  where.current = `objectifs · ${viewport.width} · créer un poids`;
  await button('Nouvel objectif').click();
  await field('Quoi ?').fill('Perdre du poids');
  await field('Jusqu’où ? Vide si ça avance par étapes').fill('75 kg');
  await see('Écris d’où tu pars.', 'de la fiche');
  if (await button('Créer').isEnabled()) report(where.current, 'départ', '« Créer » possible sans point de départ');
  await check(page, where.current);
  const from = field('Tu pars de combien ? Vide si ça s’ajoute');
  await from.fill('75');
  await see('Le départ et l’arrivée sont les mêmes.', 'de la fiche');
  await from.fill('lourd');
  await see('Départ pas compris. Écris par exemple « 75 kg ».', 'de la fiche');
  await from.fill('82');
  await see('De 82 à 75 kg. Tu notes où tu en es.', 'de la fiche');
  // Lot 62d1 : trop vite, puis la date plus sage d'un toucher.
  await field('Pour quand ? Facultatif').fill('janvier 2027');
  await see('Trop rapide : tu perdrais aussi du muscle.', 'de la fiche');
  if (!(await button('Créer').isEnabled())) report(where.current, 'fiche', 'une perte trop rapide empêche « Créer »');
  await check(page, `${where.current} · trop rapide`);
  await shot('fiche-trop-rapide');
  await button('Viser février 2027').click();
  await page.getByText('Trop rapide : tu perdrais aussi du muscle.', { exact: true }).waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'fiche', 'la date plus sage laisse « Trop rapide »'));
  if ((await field('Pour quand ? Facultatif').inputValue()) !== 'février 2027') report(where.current, 'fiche', '« Viser février 2027 » ne change pas la date');
  await field('Pour quand ? Facultatif').fill('');
  await see('De 82 à 75 kg. Tu notes où tu en es.', 'de la fiche');
  await check(page, where.current);
  await shot('fiche-poids');
  await button('Créer').click();
  await title('Encore 7 kg');
  await see('Départ : 82 kg', 'de la page neuve');
  await check(page, `${where.current} · page neuve`);
  await context.close();
}

/** Lot 62d1 : chaque phrase du rythme et du mois, puis la fiche qui répond, clavier ouvert. */
async function pace(browser, viewport) {
  const where = { current: `objectifs · ${viewport.width} · rythme` };
  const { context, page, button, title, see, shot, fits } = await open(browser, viewport, 'objectifs-rythme', where);
  const field = (name) => page.getByLabel(name, { exact: true }).filter({ visible: true });
  await title('60 sur 80\u00a0kg');
  await see('N’avance plus : Développé couché', 'du ciel');
  await check(page, where.current);
  await shot('rythme');
  const pages = {
    Sport: [
      [/^Tractions lestées, /, ['Pour mars 2027', '+6 kg par mois', '+3,5 kg par mois', '49 kg fin mars', 'vendredi, Pull A']],
      [/^Squat, /, ['Pour juin 2027', '+2 kg par mois', '+5 kg par mois', 'tu y es à temps']],
      [/^Dips lestés, /, ['+1,5 kg par mois', 'Dernier progrès', 'il y a 5 semaines']],
      [/^Soulevé de terre, /, ['Il te reste', '5 kg et 9 jours']],
      [/^Développé couché, /, ['+3 kg par mois', 'pas fait depuis 5 semaines']],
    ],
    Santé: [[/^Poids, /, ['−1 kg par mois', 'à voir le 18 décembre']]],
    Finances: [
      [/^Épargne en retard, /, ['300 sur 650 €', '25 € de plus : il manquait 350 € depuis septembre.']],
      [/^Épargne avec prime, /, ['300 sur 625 €', 'Octobre', '200 sur 625 €', 'En avance de', '450 €']],
      [/^Épargne arrêtée, /, ['0 sur 625 €', '0 sur 625 €', '250 €']],
      [/^Épargne neuve, /, ['Il te faut', '770 € par mois, dès décembre']],
    ],
    Perso: [[/^Lire trois gros livres, /, ['1 livre tous les 5 mois']]],
  };
  for (const [area, list] of Object.entries(pages)) {
    await button(area).click();
    for (const [i, [row, texts]] of list.entries()) {
      where.current = `objectifs · ${viewport.width} · rythme · ${row.source.slice(1, -2)}`;
      await button(row).click();
      await button('Modifier l’objectif').waitFor({ timeout: 15_000 });
      for (const x of texts) await see(x, 'de la page');
      if (viewport.width > 400) await fits('page');
      await check(page, where.current);
      await shot(`rythme-${area === 'Santé' ? 'sante' : area.toLowerCase()}-${i + 1}`);
      await button('Retour').click();
      await button('Nouvel objectif').first().waitFor({ timeout: 15_000 });
      await button(row).waitFor({ timeout: 15_000 });
    }
  }

  // Le web n'a pas de clavier : on retire 45 % de la hauteur, comme `clavier`.
  const low = Math.round(viewport.height * 0.55);
  const overKeyboard = async (name, lines) => {
    await page.setViewportSize({ width: viewport.width, height: low });
    const due = field('Pour quand ? Facultatif');
    await due.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await shot(name);
    for (const [what, item] of [...lines.map((x) => [x, page.getByText(x, { exact: true }).filter({ visible: true })]), ['Créer', button('Créer')], ['Pour quand ?', due]]) {
      // Visible : dans l'écran, et rien ne le recouvre en son milieu.
      const seen = await item.evaluate((e, h) => {
        const r = e.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + 8, r.top + r.height / 2);
        return r.top >= 0 && r.bottom <= h + 2 && !!top && (e.contains(top) || top.contains(e));
      }, low);
      if (!seen) report(where.current, 'caché par le clavier', `« ${what} » n'est pas visible clavier ouvert (${low} px)`);
    }
    await page.setViewportSize(viewport);
  };
  where.current = `objectifs · ${viewport.width} · fiche, clavier ouvert`;
  await button('Nouvel objectif').click();
  await field('Quoi ?').waitFor({ timeout: 15_000 });
  await shot('fiche-vide');
  await field('Quoi ?').fill('Tractions lestées');
  await field('Jusqu’où ? Vide si ça avance par étapes').fill('60 kg');
  await field('Pour quand ? Facultatif').fill('mars 2027');
  const answer = ['Il te faut +6 kg par mois. Tu fais +3,5.', 'À ce rythme : 49 kg fin mars 2027.'];
  for (const x of answer) await see(x, 'de la fiche');
  await check(page, where.current);
  await shot('fiche-rythme');
  await overKeyboard('fiche-clavier', answer);
  await field('Quoi ?').fill('Épargne');
  await field('Jusqu’où ? Vide si ça avance par étapes').fill('10 000 €');
  await field('Pour quand ? Facultatif').fill('fin 2027');
  await see('Il te faut 770 € par mois, dès décembre.', 'de la fiche');
  await check(page, `${where.current} · épargne`);
  await shot('fiche-epargne');
  await field('Quoi ?').fill('Squat');
  await field('Jusqu’où ? Vide si ça avance par étapes').fill('80 kg');
  await see('Déjà atteint : meilleure charge, 85 kg.', 'de la fiche');
  // Le cas le plus haut : quatre champs et trois lignes de réponse.
  await field('Quoi ?').fill('Perdre du poids');
  await field('Jusqu’où ? Vide si ça avance par étapes').fill('75 kg');
  await field('Tu pars de combien ? Vide si ça s’ajoute').fill('82');
  await field('Pour quand ? Facultatif').fill('janvier 2027');
  await see('Trop rapide : tu perdrais aussi du muscle.', 'de la fiche');
  await overKeyboard('fiche-clavier-poids', ['Il te faut −3 kg par mois.', 'Trop rapide : tu perdrais aussi du muscle.', 'Viser février 2027']);
  await context.close();
}

/** Lot 62b : en séance, l'objectif sur la ligne de la dernière fois, puis l'étoile quand la série réglée l'atteint. */
async function inSession(browser, viewport) {
  const where = { current: `objectifs · ${viewport.width} · en séance` };
  const { context, page, button, see, shot } = await open(browser, viewport, 'objectifs', where);
  await gotoToday(page);
  await button(/^Push A, .*Ouvrir$/).first().click();
  await button('Commencer la séance').click();
  const more = button('2,5 kg de plus');
  await more.waitFor({ timeout: 30_000 });
  const line = 'Dernière fois : 6 à 40 kg (objectif : 50)';
  /** Sur une seule ligne, en entier. */
  const whole = async (text) => {
    await see(text, 'en série');
    const cut = await page.getByText(text, { exact: true }).filter({ visible: true }).first().evaluate((e) => e.scrollWidth > e.clientWidth || e.clientHeight > 24).catch(() => false);
    if (cut) report(where.current, 'ligne coupée', `« ${text} » ne tient pas sur une ligne`);
  };
  await whole(line);
  await check(page, where.current);
  await shot('seance');
  // Une série de plus que la dernière fois : la ligne la plus longue, au repos puis en série.
  const longest = 'Pas fait la dernière fois (objectif : 50 kg)';
  await button('Valider la série').click();
  await button('Passer le repos').waitFor({ timeout: 30_000 });
  await whole(longest);
  await check(page, `${where.current} · repos`);
  await shot('seance-repos');
  await button('Passer le repos').click();
  await more.waitFor({ timeout: 30_000 });
  await whole(longest);
  await check(page, `${where.current} · série 2`);
  await shot('seance-longue');
  const reached = 'Objectif atteint avec cette série';
  for (const kg of ['42,5', '45', '47,5', '50']) {
    if (await page.getByText(reached, { exact: true }).filter({ visible: true }).count()) report(where.current, 'étoile trop tôt', `avant ${kg} kg`);
    await more.click();
    await numberIs(page, where, 'Kilos', kg, 'après « + »');
  }
  await whole(reached);
  if (await page.getByText(/objectif : 50/).filter({ visible: true }).count()) report(where.current, 'texte en trop', 'la dernière fois reste à côté de l’étoile');
  await check(page, where.current);
  await shot('seance-atteint');
  // Notée : l'objectif est atteint, la ligne redevient celle d'avant.
  await button('Valider la série').click();
  await button('Valider quand même la série').click({ timeout: 1_500 }).catch(() => {}); // deux séries dans la même minute
  await button('Passer le repos').waitFor({ timeout: 30_000 });
  await see('Pas fait la dernière fois', 'au repos, objectif atteint');
  await check(page, where.current);
  await page.goto(`${BASE}/objectifs`);
  await button(/^Dips lestés, Atteint$/).waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'objectif', 'la série à 50 kg n’atteint pas l’objectif'));
  await context.close();
}

/** Les ciels qu'on ne voit pas tous les jours : vide, tout atteint, date passée, et chaque nombre d'objectifs. */
async function rare(browser, viewport, seed, name, texts, run = async () => {}) {
  const where = { current: `objectifs · ${viewport.width} · ${seed}` };
  const { context, page, button, title, see, shot } = await open(browser, viewport, seed, where);
  await title(name);
  for (const x of texts) await see(x, `(${seed})`);
  await check(page, where.current);
  await shot(seed);
  await run({ page, button, see, where });
  await context.close();
}

export async function objectifsPass(browser) {
  const { petit, telephone, tablette } = VIEWPORTS;
  /** Écran du téléphone de l'utilisateur, barres du système comprises */
  const sien = { width: 409, height: 828 };
  await together([main(browser, sien), main(browser, petit), create(browser, sien), create(browser, petit)]);
  await together([
    main(browser, tablette),
    rare(browser, petit, 'empty', 'Aucun objectif', ['Rien à atteindre pour l’instant', 'Fixer un objectif']),
    rare(browser, telephone, 'objectifs-atteints', '2 sur 2', ['Sport, tous atteints', 'Vise plus haut.', 'Atteint'], async ({ page, button, see, where }) => {
      await button(/^Squat, /).click();
      await see('Meilleure charge\u00a0: 85\u00a0kg', 'd’un objectif atteint');
      await check(page, `${where.current} · page`);
      await page.screenshot({ path: `${OUT}/objectifs-393-atteint-page.png` });
    }),
    rare(browser, telephone, 'objectifs-dates', '0 sur 12\u00a0livres', ['Date passée\u00a0: Lire douze livres', 'C’était pour le 15 novembre 2026'], async ({ page, button, see, where }) => {
      await button(/^Lire douze livres, /).click();
      await see('Déjà fait', 'd’un chiffre noté hors de Sport');
      await check(page, `${where.current} · page`);
    }),
  ]);
  // Les noms et les nombres les plus longs, dans les quatre composantes, puis la page de chaque sorte.
  const where = { current: 'objectifs · extrême' };
  const { context, page, button, shot } = await open(browser, petit, 'extreme', where);
  for (const [area, row] of [['Finances', /^Épargne /], ['Travail', /^Étapes /], ['Santé', /^Poids /], ['Sport', /^Record /]]) {
    where.current = `objectifs · extrême · ${area}`;
    await button(area).click();
    await button(row).waitFor({ timeout: 15_000 });
    await check(page, where.current);
    await shot(`extreme-${area}`);
    await button(row).click();
    await button('Modifier l’objectif').waitFor({ timeout: 15_000 });
    await check(page, `${where.current} · page`);
    await shot(`extreme-${area}-page`);
    await button('Modifier l’objectif').click();
    await button('Enregistrer').waitFor({ timeout: 15_000 });
    await check(page, `${where.current} · fiche`);
    await button('Annuler et fermer la fiche').click();
    await button('Enregistrer').waitFor({ state: 'detached', timeout: 15_000 });
    await button('Retour').click();
    await button('Nouvel objectif').first().waitFor({ timeout: 15_000 });
  }
  await context.close();
  await together([inSession(browser, sien), inSession(browser, petit), weight(browser, sien), weight(browser, petit), five(browser, sien), five(browser, petit), pace(browser, sien), pace(browser, petit)]);
  await together([1, 3, 4, 5, 6].map((n) => rare(browser, petit, `objectifs-${n}`, n < 3 ? '12 sur 42\u00a0km' : '40 sur 50\u00a0kg', [])));
}
