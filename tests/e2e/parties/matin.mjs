import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, check, closeJournal, openTile, report, settledYellow, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 44d : la matinée de la maquette, avec une respiration faite avant de régler la routine (vu sur le téléphone : la
 * routine cédait la place à Pull A), coches jaunes, icônes dessinées, habitude du même nom, heure qui avance seule.
 */
export async function matinPass(browser) {
  await together(['maquette', 'petit'].map(async (vp) => {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (name) => (where.current = `matin · ${name} · ${vp}`);
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const seen = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
    const wait = (loc, what) => loc.first().waitFor({ timeout: 20_000 }).then(() => true, () => (report(where.current, 'élément absent', what), false));
    const shot = async (name) => {
      await check(page, where.current);
      const broken = await page.evaluate(() => [...document.images].filter((i) => i.src.includes('icones') && !i.naturalWidth).map((i) => i.src));
      if (broken.length) report(where.current, 'icône non dessinée', broken.join(' '));
      if (!(await page.evaluate(() => [...document.images].some((i) => i.src.includes('icones'))))) report(where.current, 'icône absente', 'aucune icône au trait');
      await page.screenshot({ path: `${OUT}/matin-${name}-${vp}.png` });
    };
    step('réveil');
    await page.clock.setFixedTime(new Date('2026-11-25T06:19:00+01:00'));
    await page.goto(`${BASE}/?seed=matin`);
    await waitReady(page);
    await page.goto(`${BASE}/`);
    // La respiration faite en bloc est une étape faite ; plus de ligne à part, la routine garde la place.
    await wait(button('Respiration, fait'), 'respiration déjà faite comptée dans la routine');
    await wait(button('Continuer : Check-in'), 'routine dans le ciel, pas Pull A');
    await wait(seen('Routine du matin, 1 sur 4'), 'avancement de la routine');
    if (await seen('Respiration 🌬️').count()) report(where.current, 'activité en double', 'le bloc Respiration reste affiché à côté de la routine');
    for (const t of ['Étirements', 'Push ups']) await wait(seen(t), t);
    await shot('reveil');
    // Lot 45a3 : les habitudes sont dans le journal, sauf celle qui est une étape de la routine.
    await openTile(page, 'Journal');
    await wait(seen('Lire 20 pages'), 'Lire 20 pages, dans le journal');
    if (await seen('Morning push ups').count()) report(where.current, 'activité en double', '« Morning push ups », étape de la routine, est aussi dans le journal');
    await closeJournal(page);

    step('coche');
    const box = await button('Étirements').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await button(/^Fait : /).click();
    await wait(button('Étirements, fait'), 'étape cochée à la main');
    await shot('coche');

    // Toute la routine faite sauf le check-in, puis l'heure passe : l'écran suit sans qu'on y touche.
    step('heure');
    await button('Continuer : Check-in').click();
    await button('Énergie bonne').click();
    await button('Enregistrer').click();
    await wait(button('Continuer : Push ups'), 'dernière étape');
    await settledYellow(page, ['Continuer : Push ups']); // la fenêtre du check-in a fini de se fermer
    await shot('derniere');
    const last = await button('Push ups, en cours').boundingBox();
    await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await button(/^Fait : /).click();
    await wait(seen('Routine faite, à 07:00'), 'Pull A après la routine');
    await shot('faite');
    await page.clock.setFixedTime(new Date('2026-11-25T06:59:57+01:00'));
    await page.goto(`${BASE}/`);
    await wait(seen('Routine faite, à 07:00'), 'Pull A avant son heure');
    await page.clock.setFixedTime(new Date('2026-11-25T07:00:01+01:00'));
    await wait(seen('Jusqu’à 08:00'), 'heure qui avance sans toucher l’écran');

    // Lot 44e : pas commencée à 08:05, la séance garde la place ; une série validée, elle est « en cours ».
    step('séance en retard');
    await page.clock.setFixedTime(new Date('2026-11-25T08:05:00+01:00'));
    await page.goto(`${BASE}/`);
    await wait(seen('Pas faite, prévue à 07:00'), 'séance pas faite gardée après son heure de fin');
    await wait(button('Commencer : Pull A'), 'bouton de la séance pas commencée');
    await shot('retard');
    step('séance en cours');
    await button('Commencer : Pull A').click();
    await button('Valider la série').click();
    await wait(button(/^Passer|^\+15 s/), 'repos après la première série');
    await page.goBack();
    await wait(seen('Séance en cours'), '« Séance en cours » une fois la première série validée');
    await wait(button('Reprendre : Pull A'), 'bouton « Reprendre »');
    await shot('en-cours');
    step('activité suivante');
    await page.clock.setFixedTime(new Date('2026-11-25T08:31:00+01:00'));
    await page.goto(`${BASE}/`);
    await wait(seen('Jusqu’à 17:00'), 'le travail prend la place à son heure');
    await wait(button('Pull A, 07:00 à 08:00, en cours. Ouvrir'), 'séance laissée en route « en cours » dans la liste');
    await shot('suivante');
    await context.close();
  }));
}
