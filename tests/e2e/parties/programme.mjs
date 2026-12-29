import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, check, longPress, report, trailXs, waitReady, watchConsole, yellowButtons, yellowCountOnce } from '../outils.mjs';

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
    for (const t of ['séance 15 sur 24', 'Pull A', '07:00, 35 min, 5 exercices', 'Commencer', 'S1', 'S4', 'Stretching', 'Méditation', 'Fractionné', 'Séance libre du soir', '18:20', 'Prise plus large aux tractions.', 'Ta note du 11 novembre', 'semaine 3 sur 4', 'Push A, lundi', 'Composer une séance']) await has(t, 'de l’onglet Séances');
    await none('Modèles', '(rangé dans Programmes)');
    await none('vise 4 × 8', 'alors que la note prend sa place');
    await none('Revenir à aujourd’hui', 'alors que le soleil est à sa place');
    if ((await yellowCountOnce(page, 1)) !== 1) report(where.current, 'boutons jaunes', `${(await yellowButtons(page)).length} bouton(s) jaune(s) (attendu : 1)`);
    const free = await btn(page, 'Composer une séance').boundingBox();
    if (vp === VIEWPORTS.telephone && free.y + free.height > 713) report(where.current, 'écran trop long', `« Composer une séance » finit à ${Math.round(free.y + free.height)} px (713 au plus)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-${vp.width}.png` });

    // Lot 61 : le jour d'une séance, toucher le soleil ne change rien.
    await page.mouse.click(trailXs(24, vp.width)[14], (await trail(page).boundingBox()).y + 185);
    await page.waitForTimeout(500);
    await has('Commencer', 'après un toucher sur le soleil');
    await none('Revenir à aujourd’hui', 'après un toucher sur le soleil, un jour de séance');
    await none('Exercices prévus', 'un jour de séance');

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
    // Doigt simulé arrêté 200 ms ou plus (`REST_MS`, sessions-home.tsx) sur une machine très lente : montrer le détail est alors normal (lot 65b3).
    if (seen.left && seen.pause < 200) report(where.current, 'détail trop tôt', `le détail a changé pendant le geste (plus long arrêt du doigt : ${seen.pause} ms)`);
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
    await none('Stretching', 'au milieu du détail d’une autre séance (lot 65b3)');
    for (const t of ['Jambes', 'Mardi 10 novembre, faite', '35 min', 'Squat', '4 × 7 à 60 kg']) await has(t, 'd’une séance faite');
    await check(page, `${where.current} · faite`);
    await page.screenshot({ path: `${OUT}/programme-ancienne-${vp.width}.png` });
    // Lot 65b4 : « Modifier » à droite, à sa taille (sur Android, il s'étirait sur toute la ligne).
    const edit = await btn(page, 'Modifier la séance faite Jambes').boundingBox();
    if (edit.width > 140 || Math.abs(edit.x + edit.width - (vp.width - 24)) > 1) report(where.current, 'bouton mal placé', `« Modifier » : ${Math.round(edit.width)} px de large, finit à ${Math.round(edit.x + edit.width)} px sur ${vp.width}`);
    await page.getByRole('button', { name: 'Modifier la séance faite Jambes' }).filter({ visible: true }).click();
    await btn(page, 'Options de la séance faite').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'écran absent', '« Modifier » n’ouvre pas la séance faite'));
    await btn(page, 'Retour').click();
    await btn(page, 'Modifier la séance faite Jambes').waitFor({ timeout: 15_000 });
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
      await btn(page, 'Valider la série').waitFor({ timeout: 20_000 });
      await none('Prise plus large aux tractions.', 'sous le premier exercice (elle se lit en préparant, lot 65b1)');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/programme-note.png` });
      await btn(page, 'Valider la série').click();
      await page.waitForTimeout(800);
      await tab();
      await has('Reprendre', 'd’une séance commencée');
      where.current = 'Programme · faire maintenant';
      await touch(13);
      await btn(page, 'Faire maintenant').click();
      await btn(page, 'Valider la série').waitFor({ timeout: 20_000 }).catch(() => report(where.current, 'séance non ouverte', '« Faire maintenant » n’ouvre pas la séance'));
    }
    await context.close();
  };

  // Jour de repos (lot 61) : pas de bouton jaune ; la prochaine séance s'ouvre par le soleil, au doigt ou par sa ligne.
  const restDay = async (vp, seed, count, hint) => {
    const { context, page, has, none, where } = await open(vp, seed, '2026-11-29', `Programme · repos · ${seed} · ${vp.width}`);
    const home = async (after) => {
      for (const t of ['Push A', 'Repos aujourd’hui. Demain 07:00', 'séance 19 sur 24', 'Exercices prévus', count, hint, 'Historique', 'Composer une séance']) await has(t, after);
      for (const t of [/^Dernière fois/, 'Revenir à aujourd’hui']) await none(t, after);
    };
    const opened = async (after) => {
      for (const t of ['Lundi 30 novembre, à venir', 'Pompes', 'Voir la séance', 'Revenir à aujourd’hui', 'séance 19 sur 24']) await has(t, after);
      await none('Exercices prévus', after);
    };
    const back = async (after) => {
      await btn(page, 'Revenir à aujourd’hui').click();
      await home(after);
    };
    // Une séance hors programme reste à faire (lot 65a) : elle a le titre et le bouton, jamais « Repos aujourd'hui ».
    for (const t of ['Séance libre du soir', '18:20, 10 min, 1 exercice', 'Commencer', 'séance 19 sur 24', 'Prochaine\u00a0: Push A', 'demain 07:00']) await has(t, 'avec une séance hors programme');
    await none(/Repos aujourd’hui/, 'avec une séance à faire');
    await none('Exercices prévus', 'avec une séance à faire');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${seed}-hors-programme-${vp.width}.png` });

    // Appui long sur son titre : le menu d'Aujourd'hui, « Supprimer » et son « Annuler ».
    where.current = `Programme · supprimer une séance du jour · ${seed} · ${vp.width}`;
    const evening = btn(page, /^(Commencer|Reprendre) Séance libre du soir$/, false);
    const title = btn(page, 'Séance libre du soir');
    const gone = async (after) => evening.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'séance en trop', `la séance est encore là ${after}`));
    const del = btn(page, 'Supprimer : Séance libre du soir');
    await longPress(page, title);
    await del.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'menu absent', 'l’appui long n’ouvre pas le menu'));
    for (const t of ['Fait', 'Choisir un moment', 'Modifier', 'Supprimer']) await has(t, 'du menu');
    if (!page.url().includes('/seances')) report(where.current, 'toucher au relâcher', `relâcher l’appui long a ouvert ${page.url()}`);
    await page.waitForTimeout(400);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${seed}-repos-menu-${vp.width}.png` });
    await del.click();
    await btn(page, 'Annuler : Supprimé').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'bandeau absent', 'pas de « Annuler » après « Supprimer »'));
    await gone('après « Supprimer »');
    await check(page, `${where.current} · bandeau`);
    await btn(page, 'Annuler : Supprimé').click();
    await evening.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance absente', '« Annuler » ne la remet pas'));
    // L'appui simple ouvre toujours la séance. Une série notée : la question avant de supprimer.
    await evening.click();
    await btn(page, 'Valider la série').click({ timeout: 30_000 });
    await btn(page, 'Passer le repos').waitFor({ timeout: 20_000 });
    await page.goto(`${BASE}/seances`);
    await evening.waitFor({ timeout: 60_000 });
    await longPress(page, title);
    await del.click();
    await has('Garder ses séries\u00a0?', 'avant de supprimer une séance commencée');
    await page.waitForTimeout(400);
    await check(page, `${where.current} · question`);
    await btn(page, 'Supprimer aussi les séries').click();
    await gone('après « Supprimer aussi les séries »');
    await page.waitForTimeout(400);

    // Plus rien aujourd'hui : un vrai jour de repos.
    where.current = `Programme · repos · ${seed} · ${vp.width}`;
    await home('un jour de repos');
    if ((await yellowButtons(page)).length) report(where.current, 'boutons jaunes', 'un bouton jaune un jour de repos');
    const last = await btn(page, 'Composer une séance').boundingBox();
    if (vp === VIEWPORTS.telephone && last.y + last.height > 713) report(where.current, 'écran trop long', `« Composer une séance » finit à ${Math.round(last.y + last.height)} px (713 au plus)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${seed}-repos-${vp.width}.png` });

    const x = trailXs(24, vp.width);
    await page.mouse.click(x[18], (await trail(page).boundingBox()).y + 165);
    await opened('après un toucher sur le soleil');
    // Même avec sept exercices, « Voir la séance » se touche sans défiler.
    const see = await btn(page, 'Voir la séance').boundingBox();
    if (see.y + see.height > vp.height - 80) report(where.current, 'bouton hors de l’écran', `« Voir la séance » finit à ${Math.round(see.y + see.height)} px`);
    await page.waitForTimeout(1100);
    await check(page, `${where.current} · détail`);
    await page.screenshot({ path: `${OUT}/${seed}-repos-detail-${vp.width}.png` });
    await btn(page, 'Voir la séance').click();
    await has('Faire maintenant', 'dans la séance du lendemain');
    await btn(page, 'Retour').click();
    await opened('en revenant de la séance');
    await back('après « Revenir à aujourd’hui »');
    // Au doigt, depuis une autre séance jusqu'au soleil.
    // Avec sept exercices, « Voir la séance » a fait défiler la page : la montagne revient à l'écran, sa place est relue.
    await trail(page).scrollIntoViewIfNeeded();
    const y = (await trail(page).boundingBox()).y + 165;
    await page.mouse.move(x[15], y);
    await page.mouse.down();
    for (const i of [16, 17]) await page.mouse.move(x[i], y);
    await has('séance 18 sur 24', 'pendant le geste');
    await page.mouse.move(x[18], y);
    await page.mouse.up();
    await opened('en glissant jusqu’au soleil');
    await back('après le glisser');
    await btn(page, /^Exercices prévus, /, false).click();
    await opened('après « Exercices prévus »');
    await back('après la ligne');

    await context.close();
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
  // Lot 65b3 : la note de la dernière séance du même nom, longue, sur une ligne ; toucher la montre en entier. Sans note, l'exercice à viser.
  const noteLine = async (vp) => {
    const { context, page, has, none, tab, where } = await open(vp, 'programme', '2026-11-25', `Programme · note · ${vp.width}`);
    const height = async (name) => (await btn(page, name, false).boundingBox())?.height;
    const short = await height(/^Prise plus large/);
    const long = 'Épaule droite qui tire en fin de séance, la même qu’en octobre : prise plus serrée au rowing.';
    await page.goto(`${BASE}/historique`);
    await btn(page, /^Mercredi 11 novembre, Pull A/, false).click({ timeout: 60_000 });
    await btn(page, 'Note de séance : Prise plus large aux tractions.').click();
    await page.getByLabel('Bien dormi ? Mal quelque part ?', { exact: true }).filter({ visible: true }).fill(long);
    await btn(page, 'Enregistrer').click();
    await btn(page, `Note de séance : ${long}`).waitFor({ timeout: 15_000 });
    await tab();
    await has('Ta note du 11 novembre', 'sous une note longue');
    if ((await height(/^Épaule droite/)) !== short) report(where.current, 'note sur plusieurs lignes', `${await height(/^Épaule droite/)} px de haut au lieu de ${short}`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-note-longue-${vp.width}.png` });
    await btn(page, /^Épaule droite/, false).click();
    await btn(page, 'Commencer la séance').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'écran absent', 'toucher la note n’ouvre pas la préparation'));
    await has(long, 'en entier dans la préparation');
    await page.waitForTimeout(400);
    await check(page, `${where.current} · préparation`);
    await context.close();

    const other = await open(vp, 'programme', '2026-11-26', `Programme · sans note · ${vp.width}`);
    for (const t of ['Push B', 'Développé militaire', /^Dernière fois/, /^vise 4 × 8/]) await other.has(t, 'sans note la dernière fois');
    await other.none(/^Ta note du/, 'sans note');
    if ((await btn(other.page, /^Développé militaire, Dernière fois/, false).boundingBox()).height !== short) report(other.where.current, 'hauteur', 'la ligne de la note n’a pas la hauteur de celle de l’exercice');
    await check(other.page, other.where.current);
    await other.page.screenshot({ path: `${OUT}/programme-sans-note-${vp.width}.png` });
    await other.context.close();
  };
  // Lots 65b3 et 65b4 : la séance la plus chargée (ressenti, longue note) tient aussi en une ligne, sans défiler.
  const loadedToday = async (vp) => {
    const { context, page, has, where } = await open(vp, 'programme-machines-fait', '2026-11-25', `Programme · séance faite chargée · ${vp.width}`);
    for (const t of ['53 min, ressenti 8 sur 10', /^Dos bien engagé/]) await has(t, 'd’une séance faite chargée');
    const [last, extra] = [await btn(page, 'Composer une séance').boundingBox(), await btn(page, 'Commencer Séance libre du soir').boundingBox()];
    const said = await page.getByText(/^Dos bien engagé/).filter({ visible: true }).boundingBox();
    if (said.height > 40) report(where.current, 'note trop longue', `la note prend ${Math.round(said.height)} px de haut (deux lignes au plus)`);
    const end = Math.round(last.y + last.height - extra.height);
    if (vp === VIEWPORTS.telephone && end > 713) report(where.current, 'écran trop long', `« Composer une séance » finit à ${end} px (713 au plus)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-fait-charge-${vp.width}.png` });
    await context.close();
  };
  // Séance cochée dans Aujourd'hui, sans chrono (lot 65b4) : ni durée, ni ressenti, ni note.
  const tickedToday = async (vp) => {
    const { context, page, has, none, tab, where } = await open(vp, 'programme', '2026-11-25', `Programme · séance cochée · ${vp.width}`);
    await page.goto(`${BASE}/`);
    await waitReady(page);
    await longPress(page, page.getByRole('button', { name: /Pull A/ }).filter({ visible: true }).first());
    await btn(page, 'Fait : Pull A').click();
    await btn(page, 'Fait : Pull A').waitFor({ state: 'detached' });
    await tab();
    await has('Séance faite', 'd’une séance cochée sans durée');
    await btn(page, 'Séance faite').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'ligne', 'la ligne dit autre chose que « Séance faite »'));
    await none('Reprendre la séance', 'd’une séance cochée');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-cochee-${vp.width}.png` });
    await btn(page, 'Séance faite').click();
    await btn(page, 'Options de la séance faite').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'écran absent', 'la ligne n’ouvre pas la séance cochée'));
    await context.close();
  };
  // Lots 48d et 65b4 : séance du jour faite. Titre, compteur et soleil parlent d'elle ; elle tient en une ligne, qui l'ouvre.
  const doneToday = async (vp) => {
    const { context, page, has, none, where } = await open(vp, 'programme-fait', '2026-11-25', `Programme · séance faite · ${vp.width}`);
    const home = async (after) => {
      for (const t of ['séance 15 sur 24', 'Pull A', 'Séance faite, 35 min', 'Prise plus large aux tractions.', 'Faite. Prochaine\u00a0: Push B, demain 07:00', 'Stretching', 'Méditation', 'Fractionné', 'Programme', 'Historique', 'Composer une séance']) await has(t, after);
      await none('Revenir à aujourd’hui', after);
      for (const t of ['Commencer', 'Tractions', 'Modifier', 'Reprendre la séance']) await none(t, after);
    };
    await home('une fois la séance du jour faite');
    if ((await yellowButtons(page)).length) report(where.current, 'boutons jaunes', 'un bouton jaune une fois la séance faite');
    // Lot 65b3 : avec une note, tout tient sans défiler (la séance hors programme de ces données en plus).
    const [last, extra] = [await btn(page, 'Composer une séance').boundingBox(), await btn(page, 'Commencer Séance libre du soir').boundingBox()];
    const end = Math.round(last.y + last.height - extra.height);
    if (vp === VIEWPORTS.telephone && end > 713) report(where.current, 'écran trop long', `« Composer une séance » finit à ${end} px (713 au plus)`);
    if (await page.getByText(/Prochaine/).filter({ visible: true }).count() !== 1) report(where.current, 'dit deux fois', '« Prochaine » n’est pas écrite une seule fois');
    const sky = async () => page.locator('[data-decor="ciel"]').filter({ visible: true }).last().evaluate((e) => Math.round(e.parentElement.getBoundingClientRect().height));
    const before = await sky();
    await page.mouse.click(trailXs(24, vp.width)[14], (await trail(page).boundingBox()).y + 165);
    await page.waitForTimeout(500);
    await home('après un toucher sur le soleil, séance faite');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-fait-${vp.width}.png` });
    await page.mouse.click(trailXs(24, vp.width)[3], (await trail(page).boundingBox()).y + 165);
    await has('séance 4 sur 24', 'après un toucher sur le sentier');
    await page.waitForTimeout(1100);
    if (Math.abs((await sky()) - before) > 1) report(where.current, 'page qui bouge', 'choisir une séance change la hauteur du ciel');
    const back = btn(page, 'Revenir à aujourd’hui');
    const area = await back.boundingBox();
    // Ciel raccourci : il reste à l'écart des noms des semaines (vu au lot 65b3 : à 7 px de S2).
    const word = await page.getByText('Revenir à aujourd’hui', { exact: true }).filter({ visible: true }).boundingBox();
    for (const w of await page.getByText(/^S\d+$/).filter({ visible: true }).all()) {
      const b = await w.boundingBox();
      if (b.x < word.x + word.width + 8 && b.x + b.width + 8 > word.x && b.y < word.y + word.height && b.y + b.height > word.y) report(where.current, 'collé', `« Revenir à aujourd’hui » touche « ${await w.innerText()} »`);
    }
    if (area.height < 44) report(where.current, 'zone de toucher', `« Revenir à aujourd’hui » : ${area.height} px de haut (44 au moins)`);
    if ((await back.evaluate((n) => getComputedStyle(n).backgroundColor)) !== 'rgba(0, 0, 0, 0)') report(where.current, 'fond en trop', '« Revenir à aujourd’hui » a un fond');
    await check(page, `${where.current} · autre séance`);
    await page.screenshot({ path: `${OUT}/programme-fait-autre-${vp.width}.png` });
    await back.click();
    await home('après « Revenir à aujourd’hui »');
    await page.mouse.click(trailXs(24, vp.width)[15], (await trail(page).boundingBox()).y + 165);
    await has('séance 16 sur 24', 'en touchant la prochaine sur le sentier');
    // Toute la ligne ouvre la séance faite, note comprise ; le retour ramène à l'onglet (lot 65b4).
    await back.click();
    for (const t of ['Séance faite, 35 min', 'Prise plus large aux tractions.']) {
      await page.getByText(t, { exact: true }).filter({ visible: true }).click();
      await btn(page, 'Options de la séance faite').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'écran absent', `toucher « ${t} » n’ouvre pas la séance faite`));
      await has('Tractions', 'de la séance ouverte');
      await btn(page, 'Retour').click();
      await btn(page, 'Options de la séance faite').waitFor({ state: 'hidden', timeout: 15_000 });
      await home(`de retour après « ${t} »`);
    }
    await context.close();
  };
  // Appareils séparés, en même temps : le contrôle reste court.
  await together([tickedToday(VIEWPORTS.petit), today(VIEWPORTS.telephone), today(VIEWPORTS.petit), longPlan(), noteLine(VIEWPORTS.telephone), noteLine(VIEWPORTS.petit)]);
  await together([restDay(VIEWPORTS.telephone, 'programme', '3', 'Développé couché, deload\u00a0: 3 × 8'), restDay(VIEWPORTS.petit, 'programme-sept', '7', 'Développé couché aux haltères sur banc incliné, deload\u00a0: 3 × 8'), doneToday(VIEWPORTS.telephone), doneToday(VIEWPORTS.petit), loadedToday(VIEWPORTS.telephone), loadedToday(VIEWPORTS.petit)]);
}
