import { BASE, OUT, VIEWPORTS, check, openGoals, report } from '../outils.mjs';
import { together } from '../lanceur.mjs';

/** Écran du téléphone de l'utilisateur, barres du système comprises */
const SIEN = { width: 409, height: 828 };

/** « Ton plan » (lot 62e1) : une question par sorte d'objectif, et la réponse retrouvée dans le planning. */
async function start(browser, viewport, name) {
  const where = { current: '' };
  const step = (s) => { where.current = `mon plan · ${viewport.width} · ${name} · ${s}`; };
  step('ouverture');
  const g = await openGoals(browser, viewport, 'objectifs-plan', where);
  const { page, button, see } = g;
  await page.evaluate(() => {
    window.shared = [];
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (x) => void window.shared.push(x.text) });
  });
  const field = (label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
  const choice = (label) => page.getByRole('radio', { name: label }).filter({ visible: true });
  const pick = async (label) => {
    await choice(label).click();
    if ((await choice(label).getAttribute('aria-checked')) !== 'true') report(where.current, 'choix', `« ${label} » n’est pas coché après un toucher`);
  };
  const shot = async (n) => { await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/monplan-${viewport.width}-${n}.png` }); };
  const question = (text) => see(text, 'de « Ton plan »');
  const onPage = () => button('Modifier l’objectif').waitFor({ timeout: 15_000 });
  const openRow = async (area, row) => {
    await button(area).click();
    await button(row).click();
    await onPage();
  };
  const toPlan = async () => {
    await button('Faire mon plan').click();
    await button('Plus tard').waitFor({ timeout: 15_000 });
    if (!(await button('C’est parti').isDisabled())) report(where.current, 'bouton', '« C’est parti » possible avant d’avoir choisi');
  };
  const list = async () => { await button('Retour').click(); await button('Nouvel objectif').first().waitFor({ timeout: 15_000 }); };
  /** Rien à refaire : la ligne « Faire mon plan » a quitté la page. */
  const planned = async () => {
    await onPage();
    await button('Faire mon plan').waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'plan', '« Faire mon plan » reste après « C’est parti »'));
  };
  /** Le jour ouvert dans Aujourd'hui : la tâche y est, ou n'y est plus. */
  const inPlanning = async (day, task, there = true) => {
    await page.goto(`${BASE}/?day=${day}`);
    const item = page.getByText(task).filter({ visible: true }).first();
    if (there) await item.waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'planning', `« ${task} » absent le ${day}`));
    else {
      await page.getByRole('button', { name: /Ajouter une tâche|Ajouter/ }).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
      if (await item.count()) report(where.current, 'planning', `« ${task} » toujours là le ${day}`);
    }
  };
  return { ...g, where, step, field, choice, pick, shot, question, onPage, openRow, toPlan, list, planned, inPlanning };
}

async function sessions(browser, viewport) {
  const { context, page, button, see, fits, where, step, pick, choice, shot, question, onPage, openRow, toPlan, list } = await start(browser, viewport, 'séances');
  const big = viewport.width > 400;

  step('trop lent');
  await openRow('Sport', /^Dips lestés, /);
  if (big) await fits('page avec « Faire mon plan »');
  await check(page, where.current);
  await shot('page');
  await toPlan();
  await question(/^Tu fais des dips 1 fois par semaine\. Tu gagnes 4\s?kg par mois\. Il en faut 5,5\.$/);
  await question('Tu changes quoi ?');
  await check(page, `${where.current} · rien de choisi`);
  await shot('dips');
  await pick(/^Une 2e séance de dips par semaine/);
  for (const x of ['Vendredi, Pull A', 'Samedi, Jambes', 'Lundi, Haut A']) await see(x, 'des séances à ouvrir');
  await page.getByTestId('reperes').waitFor({ timeout: 5_000 }).catch(() => report(where.current, 'repères', 'absents sous le choix'));
  if (big) await fits('une 2e séance');
  await check(page, `${where.current} · 2e séance`);
  await shot('dips-seance');
  await pick(/^Garder mes séances, viser /);
  if (big) await fits('viser plus tard');
  await check(page, `${where.current} · viser`);
  await shot('dips-viser');

  step('programme avec Claude');
  await pick(/^Un nouveau programme avec Claude/);
  await check(page, where.current);
  await shot('dips-claude');
  await button('Préparer le message').click();
  const text = await page.waitForFunction(() => window.shared.at(-1), null, { timeout: 10_000 }).then((h) => h.jsonValue()).catch(() => '');
  for (const x of [/80\s?kg/, /juin 2027/, /42,5\s?kg/]) if (!x.test(text)) report(where.current, 'message', `${x} absent du message à Claude`);

  step('ouvrir la séance');
  await pick(/^Une 2e séance de dips par semaine/);
  await button('Samedi, Jambes').click();
  await button('C’est parti').click();
  await page.waitForURL(/programme-seance/, { timeout: 15_000 });
  await see('Fentes', 'de la séance Jambes ouverte');
  await page.goBack();
  await onPage();
  await list();

  step('viser plus tard');
  await openRow('Sport', /^Marathon, /);
  await toPlan();
  await check(page, where.current);
  await pick(/^Garder mes séances, viser /);
  const aimed = (await choice(/^Garder mes séances, viser /).getAttribute('aria-label')).match(/viser ([^.]+)/)[1];
  await shot('marathon-viser');
  await button('C’est parti').click();
  await onPage();
  await see(new RegExp(`Pour ${aimed}`), 'de la page, date repoussée');
  await list();

  step('pas encore de recul');
  await openRow('Sport', /^Développé couché, /);
  await toPlan();
  await question('Tu commences comment ?');
  await pick(/^Garder mes séances/);
  if (big) await fits('pas encore de recul');
  await check(page, where.current);
  await shot('couche');
  // Le retour garde l'objectif sans plan, comme « Plus tard ».
  await button('Retour').click();
  await button('Faire mon plan').waitFor({ timeout: 15_000 });
  await list();

  step('assez rapide');
  await button('Nouvel objectif').click();
  await page.getByLabel('Quoi ?', { exact: true }).filter({ visible: true }).fill('Squat');
  await page.getByLabel('Jusqu’où ? Vide si ça avance par étapes', { exact: true }).filter({ visible: true }).fill('100 kg');
  await page.getByLabel('Pour quand ? Facultatif', { exact: true }).filter({ visible: true }).fill('juin 2027');
  await button('Voir mon plan').click();
  await question(/C’est assez\.$/);
  await pick(/^Garder mes séances/);
  await check(page, where.current);
  await shot('squat');
  await button('C’est parti').click();
  await onPage();
  if (await button('Faire mon plan').count()) report(where.current, 'plan', '« Faire mon plan » alors que le rythme suffit');
  await context.close();
}

/** Fin du lot : « Épargne, 10 000 €, fin 2027 », le 5, et la tâche du 5 janvier dans le planning. */
async function saving(browser, viewport) {
  const { context, page, button, see, fits, where, step, field, pick, shot, question, onPage, openRow, toPlan, planned, inPlanning } = await start(browser, viewport, 'épargne');
  step('créer, puis « Plus tard »');
  await button('Nouvel objectif').click();
  await field('Quoi ?').fill('Épargne');
  await field('Jusqu’où ? Vide si ça avance par étapes').fill('10 000 €');
  if (!(await button('Créer').count())) report(where.current, 'fiche', '« Créer » absent sans date');
  await field('Pour quand ? Facultatif').fill('fin 2027');
  await button('Voir mon plan').waitFor({ timeout: 15_000 });
  await check(page, `${where.current} · fiche`);
  await shot('fiche');
  await button('Voir mon plan').click();
  await question('Tu les mets de côté quel jour ?');
  await question(/^770\s€ par mois, de décembre 2026 à décembre 2027\.$/);
  await button('Plus tard').click();
  await onPage();

  step('le 5');
  await toPlan();
  await pick('Le 5');
  await see(/^« Mettre 770\s€ de côté » arrive dans tes tâches le 5 de chaque mois\.$/, 'de « Ton plan »');
  if (viewport.width > 400) await fits('épargne');
  const tall = await page.getByTestId('reperes').evaluate((e) => e.clientHeight);
  if (tall > 50) report(where.current, 'repères', `les quatre repères ne tiennent pas sur une rangée (${tall} px)`);
  await check(page, where.current);
  await shot('epargne');
  await button('C’est parti').click();
  await planned();
  await check(page, `${where.current} · page`);
  await shot('epargne-page');
  await inPlanning('2027-01-05', /^Mettre 770\s€ de côté$/);
  await check(page, `${where.current} · 5 janvier`);
  await shot('epargne-janvier');

  step('objectif retiré');
  await page.goto(`${BASE}/objectifs`);
  await openRow('Finances', /^Épargne, /);
  await button('Modifier l’objectif').click();
  await button('Retirer cet objectif').click();
  await see('Épargne retiré', 'du bandeau');
  await inPlanning('2027-01-05', /^Mettre 770\s€ de côté$/, false);

  step('gros montant');
  await page.goto(`${BASE}/objectifs`);
  await button('Nouvel objectif').first().click();
  await field('Quoi ?').fill('Acheter une maison au bord de la mer');
  await field('Jusqu’où ? Vide si ça avance par étapes').fill('1 000 000 €');
  await field('Pour quand ? Facultatif').fill('fin 2036');
  await button('Voir mon plan').click();
  await pick('Le 28');
  const lines = await page.getByTestId('reperes').evaluate((e) => [...e.querySelectorAll('div')].filter((x) => !x.children.length && x.clientHeight > 30).length);
  if (lines) report(where.current, 'repères', `${lines} repère(s) sur deux lignes`);
  await check(page, where.current);
  await shot('gros-montant');
  await context.close();
}

/** Un poids se pèse un jour fixe ; un objectif par étapes commence par une seule, clavier ouvert. */
async function others(browser, viewport) {
  const { context, page, button, see, fits, where, step, field, pick, choice, shot, question, openRow, toPlan, list, planned, inPlanning } = await start(browser, viewport, 'autres');
  const big = viewport.width > 400;
  step('poids');
  await openRow('Santé', /^Perdre du poids, /);
  await toPlan();
  await question('Tu te pèses quel jour ?');
  await pick('Lundi');
  await see('« Me peser » arrive chaque lundi dans ton planning.', 'de « Ton plan »');
  if (big) await fits('poids');
  await check(page, where.current);
  await shot('poids');
  await button('C’est parti').click();
  await planned();
  await list();

  step('étape connue');
  await openRow('Travail', /^VAE, /);
  await toPlan();
  await question('Par quoi tu commences ?');
  if ((await field('Première étape').inputValue()) !== 'Remplir le dossier') report(where.current, 'étape', 'la première étape à faire n’est pas proposée');
  await choice(/^Demain, 18:30 à 19:30/).click();
  if (big) await fits('étape');
  await check(page, where.current);
  await shot('etape');
  await button('C’est parti').click();
  await planned();
  await list();

  step('première étape, clavier ouvert');
  await openRow('Perso', /^Apprendre le piano, /);
  await toPlan();
  await choice(/^Demain, /).click();
  if (!(await button('C’est parti').isDisabled())) report(where.current, 'bouton', '« C’est parti » possible sans étape écrite');
  const first = field('Première étape');
  // Le web n'a pas de clavier : on retire 45 % de la hauteur, comme `clavier`.
  const low = Math.round(viewport.height * 0.55);
  await page.setViewportSize({ width: viewport.width, height: low });
  await first.click();
  await first.fill('Trouver un professeur près de la maison');
  await first.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await shot('etape-clavier');
  for (const [name, item] of [['Première étape', first], ['C’est parti', button('C’est parti')]]) {
    const seen = await item.evaluate((e, h) => {
      const r = e.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + 8, r.top + r.height / 2);
      return r.top >= 0 && r.bottom <= h + 2 && !!top && (e.contains(top) || top.contains(e));
    }, low);
    if (!seen) report(where.current, 'caché par le clavier', `« ${name} » n'est pas visible clavier ouvert (${low} px)`);
  }
  await page.setViewportSize(viewport);
  await check(page, where.current);
  await shot('etape-ecrite');
  await button('C’est parti').click();
  await planned();
  await see('Trouver un professeur près de la maison', 'des étapes de la page');

  step('dans le planning');
  await inPlanning('2026-11-26', 'Trouver un professeur près de la maison');
  await inPlanning('2026-11-26', 'Remplir le dossier');
  await check(page, where.current);
  await shot('demain');
  await inPlanning('2026-11-30', 'Me peser');
  await context.close();
}

export async function monPlanPass(browser) {
  await together([SIEN, VIEWPORTS.petit].flatMap((v) => [sessions(browser, v), saving(browser, v), others(browser, v)]));
}
