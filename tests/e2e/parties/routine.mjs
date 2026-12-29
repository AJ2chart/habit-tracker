import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, check, longPress, report, settledYellow, waitReady, watchConsole, yellowButtons } from '../outils.mjs';

/**
 * Lot 44a : la routine du matin. Réglages (ordre, retirer, ajouter, blocs en double), quatre étapes à la suite avec un
 * seul bouton, étape quittée en route qui reste à faire, ligne « 2 sur 4 » une fois au travail, appui long, jour passé,
 * séance absente de l'onglet Séances mais dans l'Historique, Analyse.
 */
export async function routinePass(browser) {
  await together(['maquette', 'petit'].map((vp) => routineAt(browser, vp)));
}

async function routineAt(browser, vp) {
  const width = VIEWPORTS[vp].width;
  const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: '' };
  const step = (name) => (where.current = `routine · ${name} · ${width} px`);
  step('chargement');
  watchConsole(page, where);
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
  const seen = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
  const wait = (loc, what) => loc.first().waitFor({ timeout: 20_000 }).then(() => true, () => (report(where.current, 'élément absent', what), false));
  const yellow = async (expected) => {
    if (!(await wait(button(expected), `bouton « ${expected} »`))) return;
    const y = await settledYellow(page, [expected]);
    if (y.length !== 1 || y[0] !== expected) report(where.current, 'bouton jaune', `« ${expected} » attendu seul, trouvé ${y.join(', ') || 'aucun'}`);
  };
  const shot = async (name) => {
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/routine-${name}-${width}.png`, fullPage: true });
  };
  const load = async (time, path, seed) => {
    await page.clock.setFixedTime(new Date(`2026-11-25T${time}:00`));
    if (seed) {
      await page.goto(`${BASE}/?seed=${seed}`);
      await waitReady(page);
    }
    await page.goto(`${BASE}${path}`);
  };
  const Water = 'Boire un verre d’eau';

  // a) Réglages : quatre étapes, ordre changé à la poignée sans ouvrir la feuille.
  step('réglages');
  await load('06:40', '/reglages/matin', 'routine');
  await wait(button(`Étape 4, ${Water}. Régler`), 'quatrième étape dans Réglages');
  await wait(seen('En double avec la routine'), 'carte des blocs en double');
  await shot('reglages');
  const grip = await page.getByLabel(`Déplacer l’étape ${Water}`, { exact: true }).boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  for (let k = 1; k <= 8; k++) {
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 - k * 9);
    await page.waitForTimeout(30);
  }
  await page.mouse.up();
  await wait(button(`Étape 3, ${Water}. Régler`), 'étape montée d’un cran après le glisser');
  if (await button('Retirer de la routine').count()) report(where.current, 'toucher au relâcher', 'relâcher le glisser a ouvert la feuille de l’étape');

  // Blocs en double : seulement ceux du matin ; « Le garder » et « Arrêter ce bloc » les font sortir de la liste.
  step('blocs en double');
  if (await button('Arrêter le bloc répété Méditation du soir').count()) report(where.current, 'faux double', 'un bloc du soir est proposé à l’arrêt');
  await button('Garder le bloc répété Respiration').click();
  await button('Garder le bloc répété Respiration').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'réglage', '« Le garder » ne retire pas le bloc de la liste'));
  await button('Arrêter le bloc répété Pompes du matin').click();
  await seen('En double avec la routine').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'réglage', 'la carte des doubles reste une fois tout tranché'));

  // Tout retirer puis tout remettre, dans l'ordre voulu.
  step('ajouter et retirer');
  await button(`Étape 3, ${Water}. Régler`).click();
  await wait(button(`Minuteur de ${Water} : 10 min`), 'minuteur dans la feuille d’une habitude');
  await page.waitForTimeout(400);
  await shot('etape');
  for (const name of [Water, 'Push ups', 'Respiration', 'Check-in']) {
    if (name !== Water) await button(new RegExp(`^Étape \\d, ${name}\\. Régler$`)).click();
    await button('Retirer de la routine').click();
    await button(new RegExp(`^Étape \\d, ${name}\\. Régler$`)).waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'réglage', `« ${name} » reste dans la routine`));
  }
  await wait(seen('Aucune étape : la routine ne s’affiche pas.'), 'texte de la routine vide');
  await shot('vide');
  for (const [i, name] of ['Check-in', 'Ajouter Méditation, Carré 4-4-4-4', 'Ajouter la séance Push ups', `Ajouter l’habitude ${Water}`].entries()) {
    await button('+ Ajouter une étape').click();
    await wait(button('Fermer Ajouter une étape'), 'écran « Ajouter une étape »');
    if (name.startsWith('Ajouter Méditation')) await button(/^Méditation, \d+ choix$/).click();
    await wait(button(name), `« ${name} » dans « Ajouter une étape »`);
    await page.waitForTimeout(400);
    if (i < 2) await shot(i ? 'ajouter-pratique' : 'ajouter');
    await button(name).click();
    await wait(button(new RegExp(`^Étape ${i + 1}, `)), `étape ${i + 1} ajoutée`);
    await page.waitForTimeout(500); // enregistrée avant de quitter la page
  }

  // b) Quatre étapes à la suite, toujours par le seul bouton jaune ; un bloc du Matin n'en a pas un deuxième.
  step('quatre étapes');
  await load('06:52', '/');
  await wait(seen('Routine du matin'), 'titre de la routine');
  await yellow('Commencer : Check-in');
  await shot('debut');
  await button('Commencer : Check-in').click();
  await yellow('Enregistrer');
  await button('Énergie bonne').click();
  await button('Enregistrer').click();
  await yellow('Continuer : Respiration');
  await wait(seen('Routine du matin, 1 sur 4'), '« Routine du matin, 1 sur 4 »');
  await wait(button('Check-in, fait'), 'check-in marqué fait');

  // Respiration quittée en route : reste à faire ; « Terminer » avant la fin : faite.
  step('respiration quittée');
  await button('Continuer : Respiration').click();
  await wait(button('Mettre en pause'), 'écran Respiration');
  await page.clock.setFixedTime(new Date('2026-11-25T06:52:40'));
  await page.goBack();
  await yellow('Continuer : Respiration');
  if (await button('Respiration, fait').count()) report(where.current, 'étape cochée', 'la respiration quittée en route est cochée');
  step('respiration terminée avant la fin');
  await button('Continuer : Respiration').click();
  await wait(button('Mettre en pause'), 'écran Respiration');
  await page.waitForTimeout(3500); // 3 s pour s'installer
  await page.clock.setFixedTime(new Date('2026-11-25T06:53:40'));
  await button('Terminer').click();
  await yellow('Continuer : Push ups');
  await wait(seen('Routine du matin, 2 sur 4'), '« Routine du matin, 2 sur 4 »');

  step('séance quittée');
  await button('Continuer : Push ups').click();
  await wait(button('Valider la série'), 'écran Séance');
  await button('Valider la série').click();
  await wait(button('Passer le repos'), 'repos');
  await page.goBack();
  await yellow('Continuer : Push ups');
  if (await button('Push ups, fait').count()) report(where.current, 'étape cochée', 'la séance quittée en route est cochée');
  // Elle n'est ni dans les tâches, ni dans l'onglet Séances (le bloc en double a été arrêté).
  if (await button(/^Push ups.*Ouvrir$/).count()) report(where.current, 'séance en double', 'la séance de la routine est aussi dans une liste du jour');
  await shot('milieu');
  step('séance finie');
  await button('Continuer : Push ups').click();
  if (await button('Passer le repos').waitFor({ timeout: 10_000 }).then(() => true, () => false)) await button('Passer le repos').click();
  await wait(seen(/série 2 sur 2$/), 'série notée gardée après avoir quitté');
  await page.clock.setFixedTime(new Date('2026-11-25T06:56:00'));
  await button('Valider la série').click();
  await wait(seen('Séance finie'), 'fin de séance');
  await button('Terminer').last().click();
  await yellow(`Fait : ${Water}`);
  await button(`Fait : ${Water}`).click();
  step('routine finie');
  await wait(button('Routine du matin, faite'), 'ligne « Routine du matin, faite »');
  await shot('finie');
  await button('Routine du matin, faite').click();
  await wait(button('Push ups, fait'), 'étapes dépliées');
  await button('Routine du matin, faite').click();
  await page.goto(`${BASE}/seances`);
  await page.getByText(/en 30 jours$/).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(500);
  if (await page.getByText(/Push ups|Pompes du matin/).filter({ visible: true }).count()) report(where.current, 'séance en trop', 'la séance de la routine est dans l’onglet Séances');
  await page.goto(`${BASE}/historique`);
  await wait(button(/^Mercredi 25 novembre, Push ups/), 'séance de la routine dans l’Historique');

  // c) Au travail à 09:30 : une ligne, avec ce qui reste ; un toucher ouvre la prochaine étape.
  step('ligne');
  await load('06:52', '/', 'routine');
  await button('Commencer : Check-in').click();
  await button('Énergie bonne').click();
  await button('Enregistrer').click();
  await yellow('Continuer : Respiration');
  await load('09:30', '/');
  const line = (n, left, next) => `Routine du matin, ${n} sur 4. Pas fait\u00a0: ${left}. Ouvrir ${next}`;
  await wait(button(line(1, `Respiration, Push ups, ${Water}`, 'Respiration')), 'ligne « 1 sur 4 »');
  await wait(seen('1 sur 4'), '« 1 sur 4 » au bout de la ligne');
  if ((await yellowButtons(page)).some((y) => /^(Commencer|Continuer|Fait) : (Respiration|Push ups|Boire)/.test(y ?? ''))) report(where.current, 'bouton jaune', 'la routine garde le bouton jaune pendant le travail');
  await shot('ligne');
  // Appui long : Fait puis Pas fait ; relâcher n'ouvre pas l'étape.
  step('appui long');
  await button('Voir les étapes').click();
  await longPress(page, button('Respiration'));
  if (page.url().includes('/respiration')) report(where.current, 'toucher au relâcher', 'relâcher l’appui long a ouvert l’étape');
  await wait(button('Fait : Respiration'), 'menu de l’appui long');
  await shot('appui-long');
  await button('Fait : Respiration').click();
  await wait(button(line(2, `Push ups, ${Water}`, 'Push ups')), 'ligne « 2 sur 4 »');
  await longPress(page, button('Respiration, fait'));
  await button('Pas fait : Respiration').click();
  await wait(button(line(1, `Respiration, Push ups, ${Water}`, 'Respiration')), 'étape redevenue à faire');
  step('ligne touchée');
  await button(line(1, `Respiration, Push ups, ${Water}`, 'Respiration')).click();
  await wait(button('Mettre en pause'), 'un toucher sur la ligne ouvre la prochaine étape');
  await page.goBack();
  await wait(button(line(1, `Respiration, Push ups, ${Water}`, 'Respiration')), 'étape quittée toujours à faire');

  // d) Hier : une étape sautée ; un toucher propose seulement « Fait ».
  step('jour passé');
  await button('Jour précédent').click();
  await wait(button(line(3, 'Respiration', 'Respiration')), 'ligne « 3 sur 4 » de la veille');
  await shot('veille');
  await button(line(3, 'Respiration', 'Respiration')).click();
  await button('Fait : Respiration').click();
  await wait(button('Routine du matin, faite'), 'routine de la veille complétée');

  // e) Analyse : 12 matins, respiration sautée les 4 nuits courtes qui restent, puis une base sans étape sautée, puis trop peu.
  step('Analyse');
  await page.goto(`${BASE}/analyse-habitudes`);
  await button(/Routine du matin/).first().click({ timeout: 30_000 });
  await page.waitForURL(/\/analyse-habitude\?/, { timeout: 15_000 });
  // Lot 56a : la routine se lit sans se modifier ; ce qu'elle saute le plus remplace les causes.
  for (const t of ['Routine du matin', '8 jours sur 66', 'Ce que tu sautes le plus', '4 fois sur 12']) await wait(seen(t), `« ${t} »`);
  if (await button(/ : (fait|échec|pas noté)$/).count()) report(where.current, 'routine modifiable', 'un jour de la routine se touche');
  await shot('analyse');
  step('Analyse · toujours tenue');
  await load('06:52', '/analyse-habitude?habitude=routine-du-matin', 'routine-tenue');
  await wait(page.getByText(/^Rien\s: 12 routines sur 12 complètes\.$/).filter({ visible: true }), '« Rien : 12 routines sur 12 complètes. »');
  await shot('analyse-tenue');
  step('Analyse · premier jour');
  await load('06:52', '/analyse-habitude?habitude=routine-du-matin', 'extreme');
  await wait(seen('Pas encore de routine finie ce mois-ci.'), '« Pas encore de routine finie ce mois-ci. »');
  await shot('analyse-debut');
  await context.close();
}
