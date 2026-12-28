import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, check, expectText, gotoToday, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 47 : onglet Semaine, sur la semaine de la maquette (vendredi). Hauteur et couleur des soleils, lignes alignées sous
 * eux, jour en deux lignes, liens, bilan ouvert depuis Aujourd'hui le dimanche ; tout tient sans défiler en 393 × 713 utiles.
 */
export async function semainePass(browser) {
  const phone = { width: 393, height: 763 }; // 713 utiles + 50 de barre d'onglets
  await together([phone, VIEWPORTS.petit].map(async (viewport) => {
    const context = await browser.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: `semaine · ${viewport.width} px` };
    watchConsole(page, where);
    const step = (s) => (where.current = `semaine · ${viewport.width} px · ${s}`);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const shot = (name) => page.screenshot({ path: `${OUT}/semaine-${viewport.width}-${name}.png` });
    const same = (what, got, want) => JSON.stringify(got) !== JSON.stringify(want) && report(where.current, what, `${JSON.stringify(want)} attendu, lu ${JSON.stringify(got)}`);
    const clean = (s) => s.replace(/\u00a0/g, ' ');
    const title = async (want) => {
      const h = page.getByRole('heading', { name: want, exact: true }).filter({ visible: true });
      await h.waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'titre', `« ${want} » attendu dans le ciel`));
    };
    const fact = async (name, want) => {
      await button(new RegExp(`^${name} : `)).click();
      const read = await button(/Ouvrir le détail du jour$/).innerText();
      same('jour en deux lignes', clean(read).split('\n').filter(Boolean), want);
    };

    step('vendredi');
    await page.clock.setFixedTime(new Date('2026-11-27T17:00:00+01:00'));
    await page.goto(`${BASE}/?seed=semaine`);
    await waitReady(page);
    await page.goto(`${BASE}/semaine`);
    await title('63\u00a0%'); // 5 faites sur 8, vendredi pas compté
    await page.waitForTimeout(500);
    await check(page, where.current);
    await shot('vendredi');
    // Soleils : [libellé, centre x, bas, couleur du fond]. Le disque est le dernier élément de la case.
    const suns = await button(/^\S+ \d+ novembre : /).evaluateAll((els) => els.map((e) => {
      const box = e.firstElementChild;
      const disc = box.lastElementChild;
      const r = disc.getBoundingClientRect();
      return { label: e.getAttribute('aria-label').replace(/\u00a0/g, ' '), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), size: Math.round(r.width), bg: getComputedStyle(disc).backgroundColor, ring: box.childElementCount > 1 };
    }));
    same('soleils', suns.map((s) => s.label.replace(/ novembre/, '')), ['Lundi 23 : planning tenu à 67 %', 'Mardi 24 : planning tenu à 100 %', 'Mercredi 25 : rien de prévu', 'Jeudi 26 : planning tenu à 0 %', 'Vendredi 27 : planning tenu à 50 % pour l’instant', 'Samedi 28 : à venir', 'Dimanche 29 : à venir']);
    const [YELLOW, RED, NONE] = ['rgb(255, 210, 63)', 'rgb(255, 138, 117)', 'rgba(0, 0, 0, 0)'];
    same('couleur des soleils', suns.map((s) => s.bg), [YELLOW, YELLOW, NONE, RED, YELLOW, NONE, NONE]);
    same('taille des soleils', suns.map((s) => s.size), [28, 28, 14, 28, 28, 28, 28]);
    if (!(suns[1].y < suns[0].y && suns[0].y < suns[4].y && suns[4].y < suns[3].y)) report(where.current, 'hauteur des soleils', suns.map((s) => s.y).join(', '));
    // Lignes : une case par jour, alignée sous son soleil (à 1 px près). Une case vide n'a pas de hauteur : tri sur la largeur.
    const rows = await page.locator('[aria-label*=" novembre : "]:not([role=button])').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().width).map((e) => {
      const r = e.getBoundingClientRect();
      return { text: e.getAttribute('aria-label').split(' : ')[1], shown: e.innerText.trim(), x: r.left + r.width / 2 };
    }));
    if (rows.length !== 28) report(where.current, 'lignes', `${rows.length} cases au lieu de 28`);
    rows.forEach((r, i) => Math.abs(r.x - suns[i % 7].x) > 1 && report(where.current, 'alignement', `case ${i} à ${Math.round(r.x)} px, soleil à ${suns[i % 7].x}`));
    same('séances', rows.slice(0, 7).map((r) => r.text), ['séance faite', 'séance aucune', 'séance aucune', 'séance échec', 'séance prévue', 'séance prévue', 'séance aucune']);
    same('nuits', rows.slice(7, 14).map((r) => r.shown), ['6:50', '7:10', '7:20', '5:10', '6:40', '', '']);
    same('habitudes', rows.slice(14, 21).map((r) => r.shown), ['3/3', '2/3', '3/3', '1/3', '–', '', '']);
    same('humeurs', rows.slice(21).map((r) => r.text), ['humeur bien', 'humeur bien', 'humeur super', 'humeur difficile', 'soir pas écrit', 'à venir', 'à venir']);
    const slack = await button('Objectifs').evaluate((e) => Math.round((document.querySelector('[role=tablist], nav')?.getBoundingClientRect().top ?? innerHeight) - e.getBoundingClientRect().bottom));
    if (viewport === phone && slack < 0) report(where.current, 'écran qui défile', `« Objectifs » dépasse de ${-slack} px : tout doit tenir sans défiler`);

    step('jours');
    await fact('Lundi 23 novembre', ['Lundi, 67 %', '1 activité pas faite.']);
    await fact('Mardi 24 novembre', ['Mardi, 100 %', 'Bonne nuit (7 h 10) et une soirée bien.']);
    await fact('Mercredi 25 novembre', ['Mercredi', 'Rien de prévu.']);
    await fact('Jeudi 26 novembre', ['Jeudi, 0 %', 'Push B : échec. 2 habitudes en échec.']);
    await check(page, where.current);
    await shot('jeudi');
    await fact('Vendredi 27 novembre', ['Vendredi, 50 %', '1 sur 2 pour l’instant.']);
    await fact('Samedi 28 novembre', ['Samedi', '1 activité prévue.']);

    step('bilan');
    await button('Bilan à écrire').click();
    const change = page.getByLabel('Que changes-tu la semaine prochaine ?', { exact: true });
    await change.waitFor({ timeout: 15_000 });
    await page.waitForTimeout(600);
    await expectText(page, where, 'Téléphone hors de la chambre', 'du bilan (engagement de la semaine dernière)');
    await check(page, where.current);
    await shot('bilan');
    await change.fill('Couché avant 23 h');
    await page.mouse.click(20, 20);
    await button('Bilan écrit').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'bilan', '« Bilan écrit » attendu après la réponse'));

    step('liens');
    for (const [name, path, back] of [['Habitudes. Ouvrir le suivi', '/analyse-habitudes', 'Habitudes'], ['Objectifs', '/objectifs', 'Objectifs']]) {
      await button(name).click();
      await page.waitForURL(new RegExp(`${path}`), { timeout: 15_000 }).catch(() => report(where.current, 'lien', `« ${name} » n’ouvre pas ${path}`));
      await page.getByText(back, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15_000 });
      if (back === 'Habitudes') {
        // Ouvert sur la semaine ; jeudi, l'échec de Méditation et de NFP est un ✕.
        const cross = page.locator('[aria-label="Jeudi 26 novembre : échec"], [aria-label="jeudi 26 novembre : échec"]').filter({ visible: true });
        await cross.first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'échec', 'l’échec de jeudi n’est pas montré dans la vue Semaine'));
        if ((await cross.count()) !== 2) report(where.current, 'échec', `${await cross.count()} échecs jeudi (2 attendus)`);
        else if (!(await cross.first().locator('img').count())) report(where.current, 'échec', 'pas de ✕ pour l’échec');
        await check(page, `${where.current} · Habitudes`);
        await shot('habitudes');
      }
      await button('Retour').click();
      await page.waitForURL(/\/semaine/, { timeout: 15_000 }).catch(() => report(where.current, 'retour', `le retour depuis ${path} ne ramène pas à Semaine`));
    }

    step('semaine dernière');
    await button('Semaine précédente').click();
    await title('50\u00a0%');
    await expectText(page, where, 'Planning tenu, semaine dernière', 'du ciel');
    await check(page, where.current);
    await button(/Revenir à cette semaine$/).click();
    await title('63\u00a0%');

    // Dimanche : « Faire », sur Aujourd'hui, ouvre directement le bilan (celui de cette semaine est vidé d'abord).
    step('dimanche');
    await button('Bilan écrit').click();
    await change.waitFor({ timeout: 15_000 });
    await page.waitForTimeout(500);
    await change.fill('');
    await page.mouse.click(20, 20);
    await button('Bilan à écrire').waitFor({ timeout: 15_000 });
    await page.clock.setFixedTime(new Date('2026-11-29T18:00:00+01:00'));
    await gotoToday(page);
    await button('Faire le bilan de la semaine').click();
    await change.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'bilan', '« Faire » n’ouvre pas le bilan'));
    await context.close();
  }));
}
