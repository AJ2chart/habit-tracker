import { BASE, OUT, VIEWPORTS, check, openGoals, report } from '../outils.mjs';
import { together } from '../lanceur.mjs';

/** Écran du téléphone de l'utilisateur, barres du système comprises */
const SIEN = { width: 409, height: 828 };

/** L'habitude qui mène à l'objectif (lot 62e2) : le plan de lecture, une habitude déjà là, la 6e, et les deux pages reliées. */
async function start(browser, viewport, name, seed) {
  const where = { current: '' };
  const step = (s) => { where.current = `lecture · ${viewport.width} · ${name} · ${s}`; };
  step('ouverture');
  const g = await openGoals(browser, viewport, seed, where);
  const { page, button } = g;
  const field = (label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
  const pick = async (label) => {
    const choice = page.getByRole('radio', { name: label }).filter({ visible: true });
    await choice.click();
    if ((await choice.getAttribute('aria-checked')) !== 'true') report(where.current, 'choix', `« ${label} » n’est pas coché après un toucher`);
  };
  const shot = async (n) => { await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/lecture-${viewport.width}-${n}.png` }); };
  const onPage = () => button('Modifier l’objectif').waitFor({ timeout: 15_000 });
  /** Nouvel objectif jusqu'à la question de « Ton plan ». */
  const create = async (title, aim, due) => {
    await button('Nouvel objectif').first().click();
    await field('Quoi ?').fill(title);
    await field('Jusqu’où ? Vide si ça avance par étapes').fill(aim);
    await field('Pour quand ? Facultatif').fill(due);
    await button('Voir mon plan').click();
    await button('Plus tard').waitFor({ timeout: 15_000 });
  };
  const locked = async (why) => { if (!(await button('C’est parti').isDisabled())) report(where.current, 'bouton', `« C’est parti » possible ${why}`); };
  const absent = async (text, what) => { if (await page.getByText(text).filter({ visible: true }).count()) report(where.current, 'en trop', `« ${text} » ${what}`); };
  /** Page d'une habitude déjà planifiée : « ··· », « Changer l'heure », 20 h pour toutes les suivantes. */
  const changeHour = async (name) => {
    await button(`Gérer ${name}`).click();
    const change = button(`Changer l’heure : ${name}`);
    // Version web : la fenêtre est posée transparente, puis glisse ; ouverte pour de bon, elle prend le rôle « dialog ». Lu avant, son texte sort à 1,00 de contraste.
    await page.getByRole('dialog').filter({ has: change }).waitFor({ timeout: 15_000 });
    if (await button(`Planifier : ${name}`).count()) report(where.current, 'menu', '« Planifier » ajouterait une deuxième activité');
    await check(page, `${where.current} · menu`);
    await shot('heure-menu');
    await change.click();
    await page.getByLabel('Titre du bloc').waitFor({ timeout: 15_000 });
    await button('Début, heure 20').click();
    await page.waitForTimeout(500);
    await check(page, `${where.current} · fiche`);
    await shot('heure-fiche');
    await button('Enregistrer les modifications').click();
    await button('Toutes les suivantes').click();
    await page.getByLabel('Titre du bloc').waitFor({ state: 'detached', timeout: 15_000 });
  };
  return { ...g, where, step, field, pick, shot, onPage, create, locked, absent, changeHour };
}

/** Fin du lot : « Lire, 20 livres, fin 2027 » met « Lire 5 pages » à 21:00 dans le planning du jour ; la cocher avance d'un jour. */
async function fresh(browser, viewport) {
  const { context, page, button, see, fits, where, step, field, pick, shot, onPage, create, locked, absent, changeHour } = await start(browser, viewport, 'première habitude', 'objectifs-plan');
  const big = viewport.width > 400;
  step('la question');
  await create('Lire', '20 livres', 'fin 2027');
  await see('Tu lis combien, en ce moment ?', 'de « Ton plan »');
  await locked('avant d’avoir répondu');
  await check(page, where.current);
  await shot('question');

  step('l’escalier');
  await pick('5 ou moins');
  await see('En lisant 9 jours sur 10, tu finis 20 livres de 300 pages.', 'sous l’escalier');
  for (const x of ['20 pages par jour', '20 déc.', '10 min', '20 min', '40 min']) await see(x, 'de l’escalier');
  if (big) await fits('escalier');
  await check(page, where.current);
  await shot('escalier');

  step('le départ suffit');
  await pick('20 ou plus');
  await see('20 pages par jour suffisent, environ 40 min.', 'sans escalier');
  if (await page.getByTestId('escalier').count()) report(where.current, 'escalier', 'dessiné alors que le départ suffit');
  await check(page, where.current);
  await shot('suffit');

  step('heure réglée sur place');
  await pick('5 ou moins');
  await button('Lire 5 pages, tous les jours : 21:00').click();
  await button('Lire 5 pages, tous les jours, heure 20').click();
  await button('Lire 5 pages, tous les jours : 20:00').waitFor({ timeout: 10_000 });
  await check(page, where.current);
  await shot('heure');
  await button('Lire 5 pages, tous les jours, heure 21').click();
  await button('Lire 5 pages, tous les jours : 21:00').click();

  step('page de l’objectif');
  await button('C’est parti').click();
  await onPage();
  await see('Lire 5 pages, à 21:00', 'de la page de l’objectif');
  await see('dès aujourd’hui', 'de la page de l’objectif');
  await see(/^Premier livre fini/, 'de la page de l’objectif');
  if (await button('Faire mon plan').count()) report(where.current, 'plan', '« Faire mon plan » reste après « C’est parti »');
  if (big) await fits('page de l’objectif');
  await check(page, where.current);
  await shot('page');

  step('dans le planning du jour');
  await page.goto(`${BASE}/`);
  const block = page.getByText('Lire 5 pages').filter({ visible: true }).first();
  await block.waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'planning', '« Lire 5 pages » absent aujourd’hui'));
  await check(page, where.current);
  await shot('aujourdhui');
  await button(/^Lire 5 pages, 21:00 à 21:10.*Cocher$/).click();
  await button(/^Lire 5 pages, 21:00 à 21:10.*Décocher$/).waitFor({ timeout: 10_000 });
  await page.goto(`${BASE}/objectifs`);
  await button('Perso').click();
  await button(/^Lire, /).click();
  await onPage();
  await see('1 jour sur 1', 'une fois la tâche cochée');
  await button(/^Lire 5 pages, à 21:00/).click();
  await button(/^Mène à 20\s?livres/).waitFor({ timeout: 15_000 });
  await see('aucun fini', 'de la page de l’habitude');
  await see('1 jour sur 66', 'de la montagne, un jour plus loin');
  await check(page, `${where.current} · habitude`);
  await shot('habitude');

  // Déjà faite aujourd'hui : c'est celle de demain qui s'ouvre, et ses 10 min restent.
  step('changer l’heure');
  await changeHour('Lire');
  await page.goto(`${BASE}/?day=2026-11-26`);
  await button(/^Lire 5 pages, 20:00 à 20:10/).waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'planning', '« Lire 5 pages » pas à 20:00, 10 min, le lendemain'));

  step('trop de livres');
  await page.goto(`${BASE}/objectifs`);
  await create('Lire', '100 livres', 'fin 2027');
  await pick('5 ou moins');
  await see(/^Il faudrait (plus de )?\d+ pages par jour\. Baisse le but ou repousse la date\.$/, 'de « Ton plan »');
  await locked('alors qu’il faudrait trop de pages');
  await absent('C’est assez.', 'alors que c’est trop');
  await check(page, where.current);
  await shot('trop');

  step('un autre chiffre');
  await button('Plus tard').click();
  await onPage();
  await page.goto(`${BASE}/objectifs`);
  await create('Candidatures', '60 candidatures', 'fin 2027');
  await see('Quelle habitude t’y mène ?', 'de « Ton plan »');
  await pick(/^Lire 5 pages/);
  await absent('Chaque jour dans ton planning', 'alors que l’habitude y est déjà');
  await pick(/^Une nouvelle habitude/);
  await see('Chaque jour dans ton planning', 'de « Ton plan »');
  await check(page, where.current);
  await shot('autre');
  await button('C’est parti').click();
  await field('Nom de l’habitude').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'fiche', 'nom de l’habitude absent'));
  if (await field('Nom de l’habitude').inputValue()) report(where.current, 'fiche', 'le nom devrait être vide');
  if ((await page.getByRole('switch', { name: 'Démarrer petit' }).filter({ visible: true }).getAttribute('aria-checked')) !== 'true') report(where.current, 'fiche', '« Démarrer petit » devrait être allumé');
  await check(page, `${where.current} · fiche`);
  await shot('autre-fiche');
  await field('Nom de l’habitude').fill('Chercher une offre');
  await field('Je démarre à').fill('10');
  await field('Allure de croisière').fill('30');
  await field('Unité').fill('min');
  await button('Commencer').click();
  await onPage();
  await see('Chercher une offre 10 min, à 18:00', 'de la page de l’objectif');
  await check(page, `${where.current} · page`);
  await shot('autre-page');
  await page.goto(`${BASE}/?day=2026-11-26`);
  await button(/^Chercher une offre 10 min, 18:00 à 18:30/).waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'planning', '« Chercher une offre 10 min » absent le lendemain'));
  await context.close();
}

/** Une habitude de lecture déjà là (`cinq`) : reprise, jamais doublée. */
async function known(browser, viewport) {
  const { context, page, button, see, fits, where, step, pick, shot, onPage, create } = await start(browser, viewport, 'déjà là', 'cinq');
  step('la question');
  await create('Lire', '20 livres', 'fin 2027');
  await see(/^Tu as déjà « Lire 20 pages », faite \d jours? sur\s7\.$/, 'de « Ton plan »');
  await pick('5 ou moins');
  await see(/Tu repars à 0, ton historique\s?reste\.$/, 'sous l’escalier');
  await fits('habitude déjà là');
  const rows = await page.getByRole('radio').filter({ visible: true }).evaluateAll((l) => new Set(l.map((e) => Math.round(e.getBoundingClientRect().top))).size);
  if (rows !== 1) report(where.current, 'réponses', `les trois réponses prennent ${rows} lignes`);
  await check(page, where.current);
  await shot('deja');
  await button('C’est parti').click();
  await onPage();
  await see('Lire 5 pages, à 21:00', 'de la page de l’objectif');
  await check(page, `${where.current} · page`);
  await shot('deja-page');
  await context.close();
}

/** Cinq habitudes : une à arrêter, ou l'objectif reste sans habitude ; puis les deux sens du lien, à temps et en retard. */
async function linked(browser, viewport) {
  const { context, page, button, see, fits, where, step, pick, shot, onPage, create, changeHour } = await start(browser, viewport, 'reliés', 'objectifs-habitude');
  const big = viewport.width > 400;
  const openRow = async (row) => {
    await button('Perso').click();
    await button(row).click();
    await onPage();
  };
  const back = async () => { await button('Retour').click(); await button('Nouvel objectif').first().waitFor({ timeout: 15_000 }); };
  step('tenue');
  await openRow(/^Lire plus, /);
  await see('Bouquiner 20 pages, à 21:00', 'de la page de l’objectif');
  await see('27 jours sur 30', 'de la page de l’objectif');
  if (big) await fits('objectif relié');
  await check(page, where.current);
  await shot('relie');
  await button(/^Bouquiner 20 pages, à 21:00/).click();
  await button(/^Mène à 12\s?livres/).waitFor({ timeout: 15_000 });
  await see('1 fini', 'de la page de l’habitude');
  await check(page, `${where.current} · habitude`);
  await shot('relie-habitude');

  step('changer l’heure');
  await changeHour('Bouquiner');
  await button(/^Mène à 12\s?livres/).click();
  await onPage();
  await see('Bouquiner 20 pages, à 20:00', 'de la page de l’objectif, une fois l’heure changée');

  step('en retard');
  await page.goto(`${BASE}/objectifs`);
  await openRow(/^Lire mes cours, /);
  await see('Cours 20 pages', 'de la page de l’objectif');
  await see('15 jours sur 30', 'de la page de l’objectif');
  await check(page, where.current);
  await shot('retard');
  await back();

  step('la 6e habitude, refusée');
  await create('Lire', '20 livres', 'fin 2027');
  await pick('10 pages par jour');
  await button('C’est parti').click();
  await see('5 habitudes, c’est le max.', 'du panneau');
  await page.waitForTimeout(400);
  await check(page, where.current);
  await shot('six');
  await button('Aucune, je garde ces 5').click();
  await onPage();
  await button('Faire mon plan').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'plan', 'l’objectif sans habitude ne propose plus de plan'));

  step('la 6e habitude, une arrêtée');
  await button('Faire mon plan').click();
  await pick('10 pages par jour');
  await button('C’est parti').click();
  await button('Arrêter Marcher').click();
  await button('Lire 10 pages, à 21:00').or(button(/^Lire 10 pages, à 21:00/)).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'habitude', '« Lire 10 pages » absente de la page'));
  await check(page, where.current);
  await shot('six-page');
  await context.close();
}

export async function lecturePass(browser) {
  // 393 px : entre les deux, là où les trois réponses tiennent de justesse.
  await together([...[SIEN, VIEWPORTS.petit].flatMap((v) => [fresh(browser, v), known(browser, v), linked(browser, v)]), known(browser, { width: 393, height: 851 })]);
}
