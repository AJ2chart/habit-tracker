import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, check, report, trailXs, waitReady, watchConsole, yellowButtons, yellowCountOnce } from '../outils.mjs';

/**
 * Lot 48a : onglet Séances avec programme (`?seed=programme`, mercredi 25 nov. 2026, séance 15 sur 24) : montagne parcourue
 * au doigt sans que le détail bouge pendant le geste, échecs avec cause et décision, séances du même type, jour de repos,
 * programme long en points de semaine, soleil qui monte une fois la séance faite.
 */
export async function programmePass(browser) {
  const open = async (vp, seed, day, name) => {
    const where = { current: name };
    const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(`${day}T08:00:00`));
    await page.goto(`${BASE}/?seed=${seed}`);
    await waitReady(page);
    const visible = (t) => (typeof t === 'string' ? page.getByText(t, { exact: true }) : page.getByText(t)).filter({ visible: true });
    const has = (t, what) => visible(t).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const none = async (t, what) => (await visible(t).count()) && report(where.current, 'texte en trop', `« ${t} » affiché ${what}`);
    const tab = async () => {
      await page.goto(`${BASE}/seances`);
      await visible(/^séance \d+ sur \d+$/).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'montagne absente', 'pas de « séance n sur N »'));
      await page.waitForTimeout(1100); // le soleil a fini de se poser
    };
    await tab();
    return { context, page, has, none, tab, where };
  };
  const trail = (page) => page.getByRole('slider', { name: /^Ton programme/ }).filter({ visible: true });
  const today = async (vp) => {
    const { context, page, has, none, tab, where } = await open(vp, 'programme', '2026-11-25', `Programme · aujourd’hui · ${vp.width}`);
    for (const t of ['séance 15 sur 24', 'Pull A', '07:00, 35 min, 5 exercices', 'Commencer', 'S1', 'S4', 'Stretching', 'Méditation', 'Fractionné', 'Séance libre du soir', '18:20', 'Tractions', 'Dernière fois 4 × 7', 'vise 4 × 8', 'semaine 3 sur 4', 'Push A, lundi', 'Séance libre']) await has(t, 'de l’onglet Séances');
    await none('Modèles', '(rangé dans Programmes)');
    await none('Revenir à aujourd’hui', 'alors que le soleil est à sa place');
    if ((await yellowCountOnce(page, 1)) !== 1) report(where.current, 'boutons jaunes', `${(await yellowButtons(page)).length} bouton(s) jaune(s) (attendu : 1)`);
    const free = await btn(page, 'Séance libre').boundingBox();
    if (vp === VIEWPORTS.telephone && free.y + free.height > 713) report(where.current, 'écran trop long', `« Séance libre » finit à ${Math.round(free.y + free.height)} px (713 au plus)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-${vp.width}.png` });

    // Glisser de la séance 14 à la 4 : titre et soleil suivent, le détail attend l'arrêt, rien ne s'ouvre au relâcher.
    where.current = `Programme · glisser · ${vp.width}`;
    const box = await trail(page).boundingBox();
    const x = trailXs(24, vp.width);
    const y = box.y + 185;
    await page.evaluate(() => {
      window.__vibrations = 0;
      navigator.vibrate = () => ++window.__vibrations > 0;
    });
    await page.mouse.move(x[14], y);
    await page.mouse.down();
    for (let i = 13; i >= 3; i--) {
      await page.mouse.move((x[i] + x[i + 1]) / 2, y);
      await page.mouse.move(x[i], y);
    }
    await has('séance 4 sur 24', 'pendant le geste');
    await page.mouse.up();
    await has('Push B', 'pour la séance 4');
    await has('Jeudi 12 novembre, échec', 'pour la séance 4');
    for (const t of ['Cause', 'téléphone, fatigue', 'Ta décision', 'Couché avant 23 h, téléphone hors de la chambre.', 'Faire maintenant', 'Déplacer', 'Revenir à aujourd’hui']) await has(t, 'd’un échec');
    await none('Commencer', 'pendant qu’une autre séance est montrée');
    const notches = await page.evaluate(() => window.__vibrations);
    if (notches !== 11) report(where.current, 'vibrations', `${notches} vibration(s) pour 11 crans`);
    if (!page.url().includes('/seances')) report(where.current, 'toucher au relâcher', `relâcher le glisser a ouvert ${page.url()}`);
    await page.waitForTimeout(900);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-echec-${vp.width}.png` });

    // Le détail ne change pas pendant un geste continu : la page garde sa mise en page tant que le doigt bouge.
    await page.evaluate(() => {
      let [left, last, pause] = [false, performance.now(), 0];
      const shown = () => [...document.querySelectorAll('*')].some((e) => !e.children.length && e.textContent === 'Couché avant 23 h, téléphone hors de la chambre.' && e.checkVisibility());
      document.addEventListener('pointermove', () => { [pause, last] = [Math.max(pause, Math.round(performance.now() - last)), performance.now()]; }, true);
      const look = () => { left ||= !shown(); if (window.__detail) requestAnimationFrame(look); };
      window.__detail = () => { window.__detail = null; return { left, pause }; };
      look();
    });
    await page.mouse.move(x[3], y);
    await page.mouse.down();
    for (let i = 4; i <= 9; i++) {
      await page.mouse.move(x[i], y);
      await page.waitForTimeout(40);
    }
    // Lu dans la page à chaque image, puis une fois le geste fini : le lire d'ici entre deux crans ralentissait le doigt, et
    // l'appli le croyait arrêté sur une machine lente (vu au lot 64b).
    const seen = await page.evaluate(() => window.__detail());
    if (seen.left) report(where.current, 'détail trop tôt', `le détail a changé pendant le geste (plus long arrêt du doigt : ${seen.pause} ms)`);
    await page.mouse.up();
    await has('Développé militaire', 'une fois le doigt arrêté (séance 10)');

    // Toucher : séances faite, à venir, échec sans cause ; un glisser vers le bas ou un toucher dans le ciel ne compte pas.
    where.current = `Programme · toucher · ${vp.width}`;
    const touch = async (i) => {
      // Un clic plus bas a pu faire défiler la page : la montagne revient à l'écran, sa place est relue.
      await trail(page).scrollIntoViewIfNeeded();
      await page.mouse.click(x[i], (await trail(page).boundingBox()).y + 185);
      await has(`séance ${i + 1} sur 24`, 'après un toucher sur le sentier');
      await page.waitForTimeout(500);
    };
    await touch(1);
    for (const t of ['Jambes', 'Mardi 10 novembre, faite', '35 min', 'Squat', '4 × 7 à 60 kg']) await has(t, 'd’une séance faite');
    await check(page, `${where.current} · faite`);
    await page.getByRole('button', { name: 'Modifier la séance faite Jambes' }).filter({ visible: true }).click();
    await has('Modifier la séance', 'après « Modifier »');
    await page.waitForTimeout(600); // la feuille est montée
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    await touch(13);
    if ((await page.getByText('pas notée', { exact: true }).filter({ visible: true }).count()) !== 2) report(where.current, 'échec sans cause', '« pas notée » attendu pour la cause et la décision');
    await none('Voir la séance', 'sur un échec jamais commencé');
    await touch(10);
    await has('Voir la séance', 'sur un échec commencé puis laissé (lot 41)');
    await check(page, `${where.current} · échec commencé`);
    await touch(18);
    for (const t of ['Lundi 30 novembre, à venir', 'Développé couché', '3 × 8 à 50 kg', 'Voir la séance']) await has(t, 'd’une séance à venir en deload');
    await check(page, `${where.current} · à venir`);
    await btn(page, 'Voir la séance').click();
    // Séance du programme à venir : son écran, sans fiche ; ses séries ne se notent pas au jour prévu.
    await has('Faire maintenant', 'd’une séance d’un autre jour');
    await none('Commencer la séance', 'd’une séance d’un autre jour');
    await btn(page, 'Retour').click();
    await page.waitForTimeout(600);
    await trail(page).scrollIntoViewIfNeeded();
    await page.mouse.click(vp.width * 0.4, (await trail(page).boundingBox()).y + 30);
    await page.waitForTimeout(300);
    await has('séance 19 sur 24', 'après un toucher dans le ciel, qui ne doit rien changer');

    // Séances du même type : ressortent au toucher seulement, annulé en repartant sur le sentier.
    where.current = `Programme · même type · ${vp.width}`;
    const others = page.getByRole('button', { name: /^Montrer les autres/ }).filter({ visible: true });
    const area = await others.boundingBox();
    if (area.width < 44 || area.height < 44) report(where.current, 'zone de toucher', `${area.width} × ${area.height} (44 au moins)`);
    const faded = () => page.evaluate(() => [...document.querySelectorAll('div')].filter((n) => n.offsetWidth === 8 && Math.abs(getComputedStyle(n).opacity - 0.4) < 0.01).length);
    if (await faded()) report(where.current, 'points estompés', 'des points sont estompés avant tout toucher');
    await others.click();
    await page.waitForTimeout(600);
    if ((await faded()) !== 20) report(where.current, 'points estompés', `${await faded()} point(s) estompé(s) (attendu : 20 sur 24)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-type-${vp.width}.png` });
    await touch(12);
    await page.waitForTimeout(600);
    if (await faded()) report(where.current, 'points estompés', 'repartir sur le sentier n’annule pas');
    await btn(page, 'Revenir à aujourd’hui').click();
    for (const t of ['séance 15 sur 24', 'Commencer', 'Programme']) await has(t, 'après « Revenir à aujourd’hui »');

    if (vp === VIEWPORTS.telephone) {
      // Programmes : Modèles et Exercices ; note de la dernière fois avant la première série ; « Faire maintenant ».
      where.current = 'Programme · écran Programmes';
      await btn(page, /^Programme, /, false).click();
      await btn(page, 'Options du programme').click(); // « ··· » de la semaine, jusqu'au lot 57e
      await btn(page, 'Tous les programmes').click();
      await btn(page, /^Modèles, \d+$/, false).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'ligne absente', '« Modèles » absent de Programmes'));
      await btn(page, /^Exercices, /, false).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'ligne absente', '« Exercices » absent de Programmes'));
      await check(page, where.current);
      where.current = 'Programme · séance du jour';
      await tab();
      await btn(page, 'Commencer Pull A').click();
      await has(/^Note de la dernière fois : Prise plus large aux tractions\.$/, 'à l’ouverture de la séance');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/programme-note.png` });
      await btn(page, 'Valider la série').click();
      await page.waitForTimeout(800);
      await none(/^Note de la dernière fois/, 'après la première série');
      await tab();
      await has('Reprendre', 'd’une séance commencée');
      where.current = 'Programme · faire maintenant';
      await touch(13);
      await btn(page, 'Faire maintenant').click();
      await btn(page, 'Valider la série').waitFor({ timeout: 20_000 }).catch(() => report(where.current, 'séance non ouverte', '« Faire maintenant » n’ouvre pas la séance'));
    }
    await context.close();
  };

  // Jour de repos : la prochaine séance, sans bouton jaune.
  const restDay = async () => {
    const rest = await open(VIEWPORTS.petit, 'programme', '2026-11-29', 'Programme · repos');
    for (const t of ['Push A', 'Repos aujourd’hui. Demain 07:00', 'séance 19 sur 24', 'Développé couché', 'Dernière fois 4 × 7 à 50 kg', 'deload\u00a0: 3 × 8', 'Historique']) await rest.has(t, 'un jour de repos');
    if ((await yellowButtons(rest.page)).length) report(rest.where.current, 'boutons jaunes', 'un bouton jaune un jour de repos');
    await check(rest.page, rest.where.current);
    await rest.page.screenshot({ path: `${OUT}/programme-repos.png` });
    await rest.context.close();
  };

  // Programme de 72 séances : un point par semaine, mais le doigt passe toujours de séance en séance ; nom long.
  const longPlan = async () => {
    const long = await open(VIEWPORTS.petit, 'programme-long', '2026-11-28', 'Programme · long');
    for (const t of ['Sortie longue et renforcement', 'séance 18 sur 72', 'semaine 3 sur 12']) await long.has(t, 'd’un programme long');
    await check(long.page, long.where.current);
    await long.page.screenshot({ path: `${OUT}/programme-long.png` });
    const x72 = trailXs(72, VIEWPORTS.petit.width);
    await long.page.mouse.click(x72[40], (await trail(long.page).boundingBox()).y + 185);
    await long.has(/^séance 4[012] sur 72$/, 'après un toucher');
    await long.context.close();
  };
  // Lot 48d : séance du jour faite. Titre, compteur et soleil parlent d'elle, son détail est là sans toucher le sentier.
  const doneToday = async (vp) => {
    const { context, page, has, none, where } = await open(vp, 'programme-fait', '2026-11-25', `Programme · séance faite · ${vp.width}`);
    const home = async (after) => {
      for (const t of ['séance 15 sur 24', 'Pull A', '35 min', 'Tractions', '3 × 11 à 12 kg', 'Prochaine\u00a0: Push B', 'demain 07:00', 'Programme', 'Historique', 'Séance libre']) await has(t, after);
      await none('Revenir à aujourd’hui', after);
      await none('Commencer', after);
    };
    await home('une fois la séance du jour faite');
    await btn(page, 'Modifier la séance faite Pull A').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'bouton absent', '« Modifier » absent du détail'));
    if ((await yellowButtons(page)).length) report(where.current, 'boutons jaunes', 'un bouton jaune une fois la séance faite');
    const sky = async () => (await btn(page, /^Lancer Stretching/, false).boundingBox()).y;
    const before = await sky();
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-fait-${vp.width}.png` });
    await page.mouse.click(trailXs(24, vp.width)[3], (await trail(page).boundingBox()).y + 165);
    await has('séance 4 sur 24', 'après un toucher sur le sentier');
    await page.waitForTimeout(1100);
    if (Math.abs((await sky()) - before) > 1) report(where.current, 'page qui bouge', 'choisir une séance change la hauteur du ciel');
    const back = btn(page, 'Revenir à aujourd’hui');
    const area = await back.boundingBox();
    if (area.height < 44) report(where.current, 'zone de toucher', `« Revenir à aujourd’hui » : ${area.height} px de haut (44 au moins)`);
    if ((await back.evaluate((n) => getComputedStyle(n).backgroundColor)) !== 'rgba(0, 0, 0, 0)') report(where.current, 'fond en trop', '« Revenir à aujourd’hui » a un fond');
    await check(page, `${where.current} · autre séance`);
    await page.screenshot({ path: `${OUT}/programme-fait-autre-${vp.width}.png` });
    await back.click();
    await home('après « Revenir à aujourd’hui »');
    await btn(page, /^Prochaine/, false).click();
    await has('séance 16 sur 24', 'après avoir touché « Prochaine »');
    await context.close();
  };
  // Quatre appareils séparés, en même temps : le contrôle reste court.
  await together([today(VIEWPORTS.telephone), today(VIEWPORTS.petit), restDay(), longPlan()]);
  await together([doneToday(VIEWPORTS.telephone), doneToday(VIEWPORTS.petit)]);
}
