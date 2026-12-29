import { together } from '../lanceur.mjs';
import { BASE, MORNING, OUT, VIEWPORTS, btn, check, expectText, gotoToday, numberIs, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Séance en cours (lot 58a), à 360 et 393 px : pose du bonhomme à chaque exercice et au repos, soleil qui monte, kilos et
 * répétitions visibles avec « Valider la série » clavier ouvert, correction en haut de l'écran clavier ouvert, dernière
 * série d'un exercice corrigée pendant que la suite est annoncée, « À venir » au complet, repos fini pendant la correction.
 */
export async function enCoursPass(browser) {
  await together([{ width: 360, height: 640 }, VIEWPORTS.telephone].map(async (full) => {
    const context = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (t) => (where.current = `Séance en cours · ${full.width} px · ${t}`);
    step('chargement');
    watchConsole(page, where);
    let clock = new Date(MORNING).getTime();
    const later = async (sec) => {
      clock += sec * 1000;
      await page.clock.setFixedTime(new Date(clock));
      await page.waitForTimeout(500);
    };
    // Petit téléphone : clavier de 288 et barre d'état de 24 (absente de la version web).
    const kb = { width: full.width, height: full.height === 640 ? 328 : Math.round(full.height * 0.55) };
    const shot = (name) => page.screenshot({ path: `${OUT}/encours-${full.width}-${name}.png` });
    const has = (text, what) => expectText(page, where, text, what);
    const validate = btn(page, 'Valider la série');
    const skip = btn(page, 'Passer le repos');
    const pose = async (want) => {
      const got = await page.locator('[data-pose]').filter({ visible: true }).last().getAttribute('data-pose');
      if (got !== want) report(where.current, 'pose', `le bonhomme est en « ${got} » au lieu de « ${want} »`);
    };
    /** Entièrement visible, et rien posé dessus. */
    const reachable = async (loc, what) => {
      const b = await loc.boundingBox();
      const h = page.viewportSize().height;
      if (!b || b.y < 0 || b.y + b.height > h + 1) return report(where.current, 'caché', `${what} hors de l’écran (${b ? `${Math.round(b.y)}→${Math.round(b.y + b.height)}` : 'absent'} pour ${h})`);
      const free = await loc.evaluate((e) => [0.15, 0.5, 0.85].every((f) => {
        const r = e.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height * f);
        return e.contains(hit);
      }));
      if (!free) report(where.current, 'caché', `${what} recouvert`);
    };
    // Tractions sans charge (lot 65a) : « Poids du corps » tient la place des kilos, et ouvre le champ au toucher.
    const kilos = () => field('Kilos').or(btn(page, 'Poids du corps. Écrire une charge'));
    const field = (name) => page.getByLabel(name, { exact: true }).filter({ visible: true }).last();
    const discY = () => page.locator('[data-pose]').filter({ visible: true }).last().evaluate((e) => {
      const disc = [...e.parentElement.children].find((x) => getComputedStyle(x).backgroundColor === 'rgb(255, 210, 63)');
      return disc?.getBoundingClientRect().top ?? null;
    });
    await later(0);
    await page.goto(`${BASE}/?seed=programme-regle`);
    await waitReady(page);
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Commencer Pull A').click({ timeout: 60_000 });
    await validate.waitFor({ timeout: 30_000 });

    step('série');
    await pose('pull');
    await has('Exercice 1 sur 5, série 1 sur 4', 'en série');
    await check(page, where.current);
    await reachable(validate, '« Valider la série »');
    await shot('serie');

    step('clavier');
    for (const name of ['Kilos', 'Répétitions']) {
      await (name === 'Kilos' ? kilos() : field(name)).click();
      await page.setViewportSize(kb);
      await page.waitForTimeout(400);
      if (!(await field(name).evaluate((e) => e === document.activeElement))) report(where.current, 'clavier', `le champ « ${name} » n’a pas le clavier`);
      for (const n of ['Kilos', 'Répétitions']) await reachable(n === 'Kilos' ? kilos() : field(n), `« ${n} », champ « ${name} » ouvert`);
      await reachable(validate, `« Valider la série », champ « ${name} » ouvert`);
      await check(page, where.current);
    }
    await shot('clavier');
    await page.keyboard.type('7');
    // Clavier encore ouvert : un seul toucher suffit, et la valeur tapée est notée.
    await validate.click();
    await page.setViewportSize(full);

    step('repos');
    await skip.waitFor({ timeout: 15_000 });
    await pose('sit');
    const fix = (name) => btn(page, name);
    await fix('Corriger la série 1 de Tractions, 7 reps').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'série absente', 'la série tapée au clavier n’est pas notée à 7'));
    const low = await discY();
    await later(30);
    if (!((await discY()) < low - 5)) report(where.current, 'soleil', 'le soleil ne monte pas pendant le repos');
    await has('Série 2 sur 4, tractions', 'au repos');
    await check(page, where.current);
    await shot('repos');
    await btn(page, 'Voir tous les exercices à venir').click();
    await btn(page, 'Réduire les exercices à venir').waitFor({ timeout: 10_000 });
    const rows = await page.getByText(/^\d+ × \d+/).filter({ visible: true }).count();
    if (rows !== 4) report(where.current, 'suite', `${rows} exercices à venir au complet (4 attendus)`);
    await page.waitForTimeout(500);
    await reachable(page.getByText('Gainage', { exact: true }).filter({ visible: true }).last(), 'le dernier exercice à venir');
    await check(page, `${where.current} · à venir`);
    await shot('a-venir');

    step('correction');
    // Liste dépliée : la série notée revient en repliant (lot 65b1).
    await btn(page, 'Réduire les exercices à venir').click();
    await fix('Corriger la série 1 de Tractions, 7 reps').click();
    await page.waitForTimeout(400);
    await field('Répétitions').click();
    await page.setViewportSize(kb);
    await page.waitForTimeout(400);
    await page.keyboard.type('6');
    for (const n of ['Kilos', 'Répétitions']) await reachable(n === 'Kilos' ? kilos() : field(n), `« ${n} »`);
    await reachable(btn(page, 'Corriger'), '« Corriger »');
    await check(page, where.current);
    await shot('correction');
    // Repos fini pendant la saisie : elle reste, et se corrige quand même.
    await later(120);
    await numberIs(page, where, 'Répétitions', '6', 'une fois le repos fini');
    await btn(page, 'Corriger').click();
    await page.setViewportSize(full);
    await page.waitForTimeout(500);
    if (await btn(page, 'Fin du repos : passer à la série suivante').count()) await btn(page, 'Fin du repos : passer à la série suivante').click();
    await validate.waitFor({ timeout: 15_000 });

    step('dernière série d’un exercice');
    for (let i = 0; i < 3; i++) {
      await later(5);
      await validate.click();
      await skip.waitFor({ timeout: 15_000 });
      if (i < 2) await skip.click();
    }
    await has('Série 1 sur 4, rowing barre', 'au repos (la suite est annoncée)');
    await fix('Corriger la série 4 de Tractions, 8 reps').click();
    await btn(page, 'Une répétition de plus').click();
    await btn(page, 'Corriger').click();
    await fix('Corriger la série 4 de Tractions, 9 reps').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'correction perdue', 'la 4e série de tractions n’est pas corrigée à 9'));
    await has('Série 1 sur 4, rowing barre', 'après la correction');
    await check(page, where.current);
    await fix('Corriger la série 4 de Tractions, 9 reps').click();
    await btn(page, 'Supprimer cette série').click();
    await validate.waitFor({ timeout: 15_000 });
    await has('Exercice 1 sur 5, série 4 sur 4', 'après la suppression (on revient à cette série)');
    await numberIs(page, where, 'Répétitions', '9', 'après la suppression (valeur notée)');
    await pose('pull');
    await later(5);
    await validate.click();
    await skip.click({ timeout: 15_000 });
    await has('Rowing barre', 'à l’exercice suivant');
    await pose('row');
    await check(page, `${where.current} · suivant`);
    await shot('suivant');

    // Lot 65b3 : chaque exercice d'une Pull A à la poulie a sa pose, et la lumière est derrière le bonhomme.
    step('poses');
    await page.goto(`${BASE}/?seed=programme-machines`);
    await waitReady(page);
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Commencer Pull A').click({ timeout: 60_000 });
    await validate.waitFor({ timeout: 30_000 });
    for (const [i, [name, want]] of [['Tractions', 'pull'], ['Tirage vertical', 'pulley'], ['Tirage horizontal', 'rameur'], ['Curl', 'curl'], ['Back extension', 'lombaire']].entries()) {
      if (i) {
        await btn(page, /Changer d’exercice$/, false).click();
        await page.waitForTimeout(500);
        await btn(page, new RegExp(`^Passer à ${name}, `), false).click();
      }
      await has(new RegExp(`^Exercice ${i + 1} sur 5, `), `pour ${name}`);
      await page.waitForTimeout(500);
      await pose(want);
      const off = await page.locator('[data-pose]').filter({ visible: true }).last().evaluate((e) => {
        const [man, light] = [e, e.parentElement.firstElementChild].map((x) => x.getBoundingClientRect());
        return Math.abs(man.left + man.width / 2 - light.left - light.width / 2);
      });
      if (off > 30) report(where.current, 'lumière', `${name} : la lumière est à ${Math.round(off)} px du bonhomme`);
      await check(page, `${where.current} · ${name}`);
      await shot(`pose-${want}`);
    }
    await context.close();
  }));

  // Nom très long, clavier ouvert.
  const context = await browser.newContext({ viewport: { width: 360, height: 640 }, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Séance en cours · nom long' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  await page.getByRole('button', { name: /^Séance extrême, sans horaire\. Ouvrir$/ }).click();
  await btn(page, 'Commencer la séance').click();
  await btn(page, 'Valider la série').waitFor({ timeout: 30_000 });
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/encours-long.png` });
  await page.getByLabel('Répétitions', { exact: true }).click();
  await page.setViewportSize({ width: 360, height: 328 });
  await page.waitForTimeout(400);
  const words = await page.getByText(/^Exercice 1 sur 2, série 1 sur 20$/).filter({ visible: true }).last().evaluate((e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    return range.getBoundingClientRect().right;
  });
  // L'image a une marge vide de 10 % de chaque côté.
  const man = await page.locator('[data-pose]').filter({ visible: true }).last().boundingBox();
  const ground = await page.locator('[data-pose]').filter({ visible: true }).last().evaluate((e) => {
    const r = e.previousElementSibling.getBoundingClientRect();
    return [r.left, r.right];
  });
  if (ground[0] > 0.5) report(where.current, 'colline coupée', `clavier ouvert, le décor commence à ${Math.round(ground[0])}`);
  if (man && man.x + man.width * 0.1 < words) report(where.current, 'bonhomme sur le texte', `clavier ouvert, le bonhomme commence à ${Math.round(man.x)}, le texte finit à ${Math.round(words)}`);
  await check(page, `${where.current} · clavier`);
  await page.screenshot({ path: `${OUT}/encours-long-clavier.png` });
  await context.close();
}
