import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, check, report, trailXs, waitReady, watchConsole, yellowButtons, yellowCountOnce } from '../outils.mjs';

/**
 * Lot 48c : programme fini (`?seed=programme-fini`, fini samedi dernier) : bilan sur un écran, listes, retour du soleil au
 * sommet, ligne « Bilan » de Programmes, encore là après les 7 jours. `?seed=programme-dernier`, un samedi : la dernière
 * séance se termine, et le soleil se lève derrière le sommet.
 */
export async function bilanPass(browser) {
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
    const tab = async (mark) => {
      await page.goto(`${BASE}/seances`);
      await visible(mark).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'écran absent', `pas de « ${mark} » dans Séances`));
      await page.waitForTimeout(1500); // le soleil a fini de se lever
    };
    return { context, page, has, none, tab, where };
  };
  const trail = (page) => page.getByRole('slider', { name: /^Ton programme/ }).filter({ visible: true });
  /** Transparence totale du grand soleil (disque de 72 px) : 1 levé, 0 caché. */
  const bigSun = (page) =>
    page.evaluate(() => {
      const el = [...document.querySelectorAll('[data-decor="ciel"] div')].find((n) => n.offsetWidth === 72 && n.offsetHeight === 72 && n.getClientRects().length);
      let o = el ? 1 : -1;
      for (let n = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
      return Math.round(o * 100) / 100;
    });

  const done = async (vp) => {
    const { context, page, has, none, tab, where } = await open(vp, 'programme-fini', '2026-11-25', `Bilan · ${vp.width}`);
    await tab('20 sur 24');
    for (const t of ['4 semaines', 'Programme fini, séances tenues', 'Choisir la suite', 'S1', 'S4', 'Stretching', '4 échecs', 'Tractions', 'Plus gros progrès', '4 × 7 → 4 × 11', 'Sans progrès', '1 en baisse', 'Tous les exercices', /^\d en progrès sur \d+$/, 'Composer une séance']) await has(t, 'du bilan');
    for (const t of ['Historique', 'Programme']) await none(t, 'dans le bilan');
    if ((await yellowCountOnce(page, 1)) !== 1) report(where.current, 'boutons jaunes', `${(await yellowButtons(page)).length} bouton(s) jaune(s) (attendu : 1)`);
    if ((await bigSun(page)) !== 1) report(where.current, 'soleil', `grand soleil à ${await bigSun(page)} au bilan (attendu : 1)`);
    const free = await btn(page, 'Composer une séance').boundingBox();
    if (vp === VIEWPORTS.telephone && free.y + free.height > 713) report(where.current, 'écran trop long', `« Composer une séance » finit à ${Math.round(free.y + free.height)} px (713 au plus)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-${vp.width}.png` });

    where.current = `Bilan · échecs · ${vp.width}`;
    await btn(page, /^4 échecs, /, false).click();
    for (const t of ['Bilan', 'Jeudi 29 octobre', 'téléphone, fatigue', 'flemme', 'pas notée']) await has(t, 'de la liste des échecs');
    await none('Tous les exercices', 'dans la liste des échecs');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-echecs-${vp.width}.png` });
    await btn(page, 'Revenir au bilan').click();

    where.current = `Bilan · exercices · ${vp.width}`;
    await btn(page, /^Tous les exercices/, false).click();
    for (const t of ['Développé couché', '4 × 7 à 50 kg → 4 × 7 à 55 kg', 'En baisse', 'Sans progrès', 'Fait une seule fois', 'Face pull']) await has(t, 'de la liste des exercices');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-exercices-${vp.width}.png`, fullPage: true });
    await btn(page, 'Revenir au bilan').click();
    await has('Tous les exercices', 'après « Bilan »');

    // Le sentier se parcourt comme pendant le programme ; le bouton ou le doigt au sommet ramène au bilan.
    where.current = `Bilan · sentier · ${vp.width}`;
    const x = trailXs(24, vp.width);
    const y = async () => (await trail(page).boundingBox()).y + 185;
    await page.mouse.click(x[1], await y());
    for (const t of ['séance 2 sur 24', 'Jambes', 'Squat', 'Revenir au bilan']) await has(t, 'd’une séance touchée');
    await none('Choisir la suite', 'pendant qu’une séance est montrée');
    await page.waitForTimeout(1000);
    if ((await bigSun(page)) !== 0) report(where.current, 'soleil', 'le grand soleil reste levé pendant qu’une séance est montrée');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-seance-${vp.width}.png` });
    await btn(page, 'Revenir au bilan').click();
    await has('20 sur 24', 'après « Revenir au bilan »');
    await page.mouse.click(x[3], await y());
    await has('séance 4 sur 24', 'après un toucher');
    await page.mouse.move(x[3], await y());
    await page.mouse.down();
    for (const at of [x[8], x[15], x[23], (322 * vp.width) / 400]) await page.mouse.move(at, await y(), { steps: 3 });
    await page.mouse.up();
    await has('20 sur 24', 'une fois le doigt au sommet');

    where.current = `Bilan · Programmes · ${vp.width}`;
    await btn(page, 'Choisir la suite').click();
    await btn(page, 'Programmes et exercices').click();
    await btn(page, 'Programmes finis').click();
    await has('20 sur 24', 'dans Programmes finis');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-programmes-${vp.width}.png` });
    // Huit jours après la dernière séance : l'écran sans programme revient, le bilan reste dans Programmes finis.
    where.current = `Bilan · 8 jours après · ${vp.width}`;
    await page.clock.setFixedTime(new Date('2026-11-28T08:00:00'));
    await tab('20 sur 24');
    await page.clock.setFixedTime(new Date('2026-11-29T08:00:00'));
    await tab('Aucun programme en cours');
    await btn(page, 'Lancer un programme').click();
    await btn(page, 'Programmes et exercices').click();
    await btn(page, 'Programmes finis').click();
    await btn(page, /^Bilan de Force, /, false).click();
    for (const t of ['Force', '4 semaines', 'Programme fini, séances tenues', 'Plus gros progrès']) await has(t, 'du bilan ouvert depuis Programmes finis');
    await none('Stretching', 'dans le bilan ouvert depuis Programmes finis');
    await page.waitForTimeout(600);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-ouvert-${vp.width}.png` });
    await btn(page, 'Retour').click();
    await has('Programmes finis', 'après « Retour »');
    await page.goto(`${BASE}/bilan?plan=inconnu`);
    await has('Ce programme n’existe plus.', 'pour un programme inconnu');
    await context.close();
  };

  // La dernière séance se termine : sans quitter l'appli, le soleil se lève derrière le sommet.
  const last = async () => {
    const { context, page, has, tab, where } = await open(VIEWPORTS.telephone, 'programme-dernier', '2026-11-28', 'Bilan · dernière séance');
    await tab('séance 24 sur 24');
    if ((await bigSun(page)) !== 0) report(where.current, 'soleil', 'le grand soleil est levé avant la dernière séance');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-avant.png` });
    await btn(page, 'Commencer Sortie longue et renforcement').click();
    for (let i = 0; i < 2; i++) {
      await page.clock.setFixedTime(new Date(new Date('2026-11-28T08:00:00').getTime() + (i + 1) * 60_000));
      await btn(page, 'Valider la série').click({ timeout: 30_000 });
      await page.waitForTimeout(500);
    }
    await btn(page, 'Terminer').click({ timeout: 30_000 });
    where.current = 'Bilan · dernière séance finie';
    await page.waitForTimeout(800);
    if (!page.url().includes('/seances')) await page.goBack();
    await has('20 sur 24', 'une fois la dernière séance finie');
    await has('Séance libre du soir', '(séance hors programme du jour)');
    await page.waitForTimeout(1600);
    if ((await bigSun(page)) !== 1) report(where.current, 'soleil', 'le soleil ne se lève pas après la dernière séance');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-apres.png` });
    await context.close();
  };
  await together([done(VIEWPORTS.telephone), done(VIEWPORTS.petit), last()]);
}
