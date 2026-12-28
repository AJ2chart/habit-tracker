import { together } from '../lanceur.mjs';
import { BASE, MORNING, OUT, VIEWPORTS, btn, check, longPress, report, waitReady, watchConsole, yellowCountOnce } from '../outils.mjs';

/**
 * Lot 48b : onglet Séances sans programme (`?seed=seances-libres`, mercredi 25 nov. 2026, 13 séances en 30 jours) : relief
 * parcouru au doigt, séances du même type, « Composer », « Refaire la dernière » (liste préremplie, rien d'écrit avant
 * « Commencer ») ; séance prévue aujourd'hui (`seances-prevue`) : c'est elle le titre, puis « Séance libre » une fois faite.
 */
export async function reliefPass(browser) {
  const open = async (vp, seed, name) => {
    const where = { current: name };
    const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(MORNING));
    await page.goto(`${BASE}/?seed=${seed}`);
    await waitReady(page);
    const visible = (t) => (typeof t === 'string' ? page.getByText(t, { exact: true }) : page.getByText(t)).filter({ visible: true });
    const has = (t, what) => visible(t).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const none = async (t, what) => (await visible(t).count()) && report(where.current, 'texte en trop', `« ${t} » affiché ${what}`);
    const tab = async () => {
      await page.goto(`${BASE}/seances`);
      await visible(/en 30 jours$/).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'relief absent', 'pas de « n séances en 30 jours »'));
      await page.waitForTimeout(1100); // le soleil a fini de se poser
    };
    await tab();
    return { context, page, has, none, tab, where };
  };
  const AGO = [29, 28, 26, 24, 23, 21, 19, 10, 8, 6, 5, 3, 1];
  const free = async (vp) => {
    const { context, page, has, none, tab, where } = await open(vp, 'seances-libres', `Sans programme · ${vp.width}`);
    const yellow = async (n) => {
      const got = await yellowCountOnce(page, n);
      if (got !== n) report(where.current, 'boutons jaunes', `${got} bouton(s) jaune(s) (attendu : ${n})`);
    };
    for (const t of ['13 séances en 30 jours', 'Aucun programme en cours', 'Séance libre', 'il y a 30 jours', 'aujourd’hui', 'Composer', 'Refaire la dernière', 'Pull B, hier', 'Lancer un programme', '13 en 30 jours']) await has(t, 'de l’onglet Séances');
    await none('Revenir à aujourd’hui', 'alors que le soleil est à sa place');
    await yellow(1);
    if (await btn(page, /^Montrer les autres/, false).count()) report(where.current, 'bouton en trop', '« Montrer les autres » sans séance montrée');
    const end = await btn(page, /^Historique, /, false).boundingBox();
    if (vp === VIEWPORTS.telephone && end.y + end.height > 713) report(where.current, 'écran trop long', `« Historique » finit à ${Math.round(end.y + end.height)} px (713 au plus)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/relief-${vp.width}.png` });

    // Glisser d'aujourd'hui à la 6e séance : une vibration par cran, rien ne s'ouvre au relâcher.
    where.current = `Sans programme · glisser · ${vp.width}`;
    const zone = page.getByRole('slider', { name: /^Tes séances/ }).filter({ visible: true });
    const x = AGO.map((ago) => ((16 + (29 - ago) * 11.4) * vp.width) / 400);
    const y = (await zone.boundingBox()).y + 185;
    await page.evaluate(() => {
      window.__vibrations = 0;
      navigator.vibrate = () => ++window.__vibrations > 0;
    });
    await page.mouse.move((366 * vp.width) / 400, y);
    await page.mouse.down();
    for (let i = 12; i >= 5; i--) await page.mouse.move(x[i], y, { steps: 2 });
    await has('Mercredi 4 novembre, faite', 'pendant le geste');
    await page.mouse.up();
    for (const t of ['Jambes', 'Squat', '4 × 8 à 60 kg', '40 min', 'Modifier', 'Revenir à aujourd’hui', '13 séances en 30 jours']) await has(t, 'de la 6e séance');
    await none('Composer', 'pendant qu’une séance est montrée');
    await yellow(0);
    const notches = await page.evaluate(() => window.__vibrations);
    if (notches < 7 || notches > 8) report(where.current, 'vibrations', `${notches} vibration(s) pour 8 crans`);
    if (!page.url().includes('/seances')) report(where.current, 'toucher au relâcher', `relâcher le glisser a ouvert ${page.url()}`);
    await page.waitForTimeout(700);
    await check(page, where.current);

    // Même type : 3 « Jambes » sur 13, les autres s'estompent.
    where.current = `Sans programme · même type · ${vp.width}`;
    await btn(page, 'Montrer les autres Jambes').click();
    await page.waitForTimeout(600);
    const faded = await page.evaluate(() => [...document.querySelectorAll('div')].filter((n) => n.offsetWidth === 8 && Math.abs(getComputedStyle(n).opacity - 0.4) < 0.01).length);
    if (faded !== 10) report(where.current, 'points estompés', `${faded} point(s) estompé(s) (attendu : 10 sur 13)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/relief-type-${vp.width}.png` });
    // Ramener le doigt à droite : aujourd'hui, comme le bouton.
    await page.mouse.click((375 * vp.width) / 400, (await zone.boundingBox()).y + 185);
    await has('Composer', 'après un toucher sur aujourd’hui');
    await page.mouse.click(x[0], (await zone.boundingBox()).y + 185);
    await has('Mardi 27 octobre, faite', 'pour la première séance');
    await btn(page, 'Revenir à aujourd’hui').click();
    await has('Refaire la dernière', 'après « Revenir à aujourd’hui »');

    // Refaire la dernière : liste préremplie ; revenir en arrière n'écrit rien ; « Commencer » garde le nom.
    where.current = `Sans programme · refaire · ${vp.width}`;
    await btn(page, 'Refaire la dernière, Pull B, hier').click();
    for (const t of ['Commencer · 2 exercices', 'Tirage vertical', '4 × 10 à 45 kg', 'Curl']) await has(t, 'de la séance à refaire');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/relief-refaire-${vp.width}.png` });
    await tab();
    await has('13 séances en 30 jours', 'après être revenu sans commencer');
    await none('Pull B', 'après être revenu sans commencer');
    await btn(page, 'Refaire la dernière, Pull B, hier').click();
    await btn(page, 'Commencer · 2 exercices').click();
    await btn(page, 'Valider la série').click({ timeout: 30_000 });
    await page.waitForTimeout(600);
    await tab();
    for (const t of ['Pull B', 'Reprendre', 'Composer une séance']) await has(t, 'une fois la séance refaite commencée');
    await check(page, `${where.current} · commencée`);
    await context.close();
  };
  const planned = async () => {
    const { context, page, has, none, tab, where } = await open(VIEWPORTS.telephone, 'seances-prevue', 'Sans programme · séance prévue');
    for (const t of ['Push A', '18:00, 40 min, 2 exercices', 'Commencer', 'Composer une séance', 'Course', 'échec', 'Refaire la dernière']) await has(t, 'd’un jour avec une séance prévue');
    await none('Composer', 'alors qu’une séance est prévue');
    if ((await yellowCountOnce(page, 1)) !== 1) report(where.current, 'boutons jaunes', 'un seul bouton jaune attendu');
    const end = await btn(page, /^Historique, /, false).boundingBox();
    if (end.y + end.height > 713) report(where.current, 'écran trop long', `« Historique » finit à ${Math.round(end.y + end.height)} px (713 au plus)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/relief-prevue.png` });
    // Appui long sur une séance du jour, sans programme non plus (lot 61).
    await longPress(page, page.getByRole('button', { name: 'Commencer Course' }).or(page.getByRole('button', { name: 'Modifier le bloc Course' })).filter({ visible: true }));
    await btn(page, 'Supprimer : Course').click();
    await btn(page, 'Annuler : Supprimé').click();
    await has('Course', 'après « Annuler »');
    // La séance du grand titre aussi : supprimée, le titre redevient « Séance libre », puis « Annuler » la remet.
    await longPress(page, btn(page, 'Push A'));
    await btn(page, 'Supprimer : Push A').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    await check(page, `${where.current} · menu du titre`);
    await page.screenshot({ path: `${OUT}/relief-titre-menu.png` });
    await btn(page, 'Supprimer : Push A').click();
    await btn(page, 'Commencer Push A').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'séance en trop', 'Push A est encore là après « Supprimer »'));
    await has('Séance libre', 'une fois la séance du titre supprimée');
    await btn(page, 'Annuler : Supprimé').click();
    await btn(page, 'Commencer Push A').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance absente', '« Annuler » ne remet pas Push A'));
    await btn(page, 'Composer une séance').click();
    await has('Touche les exercices à faire : ils s’ajoutent ici avec leurs derniers réglages.', 'après « Composer une séance »');
    // Faite : le titre redevient « Séance libre », un point de plus, sa ligne dit « faite ».
    where.current = 'Sans programme · séance prévue faite';
    await tab();
    await btn(page, 'Commencer Push A').click();
    const validate = btn(page, 'Valider la série');
    const skip = btn(page, 'Passer le repos');
    for (let i = 0; i < 7; i++) {
      // Une minute par série : sans cela, l'appli demande « Valider quand même ? » (double appui).
      await page.clock.setFixedTime(new Date(new Date(MORNING).getTime() + (i + 1) * 60_000));
      await validate.click({ timeout: 30_000 });
      if (i < 6) await skip.click({ timeout: 10_000 });
    }
    await btn(page, 'Terminer').click({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await tab();
    for (const t of ['14 séances en 30 jours', 'Composer', 'faite', 'Push A, aujourd’hui']) await has(t, 'une fois la séance prévue faite');
    await check(page, where.current);
    await context.close();
  };
  await together([free(VIEWPORTS.telephone), free(VIEWPORTS.petit), planned()]);
}
