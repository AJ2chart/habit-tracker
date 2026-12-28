import { together } from '../lanceur.mjs';
import { ANALYSIS_ALL, BASE, MORNING, OUT, VIEWPORTS, check, habitName, report, waitReady, watchConsole } from '../outils.mjs';

/** Lot 56a : la semaine des habitudes, puis une habitude (chemin, mois à compléter, causes), et la limite de 5 dans la routine. */
export async function suiviPass(browser) {
  await together(['maquette', 'petit'].map(async (vp) => {
    const { width } = VIEWPORTS[vp];
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (t) => (where.current = `suivi · ${width} px · ${t}`);
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
    const wait = (loc, what) => loc.first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'absent', what));
    const shot = async (name) => {
      await page.waitForTimeout(1100); // fin de la marche du randonneur
      const flag = await seen('ancrée').first().boundingBox({ timeout: 100 }).catch(() => null);
      if (flag && flag.height > 20) report(where.current, 'drapeau', '« ancrée » passe sur deux lignes');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/suivi-${width}-${name}.png`, fullPage: true });
    };
    /** Noms côte à côte (sous les soleils ou sous la colline) : aucun ne touche son voisin. */
    const namesApart = async () => {
      const boxes = await seen(/^(Routine|Lire|Push ups|NFP|Boire|Écrire)$/).evaluateAll((els) => els.map((e) => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return { t: e.innerText, l: b.left, r: b.right, y: b.top + scrollY }; }).filter((b) => b.y < 365).sort((x, y) => x.l - y.l));
      if (boxes.length !== 6) report(where.current, 'noms', `${boxes.length} noms courts (6 attendus)`);
      boxes.slice(1).forEach((b, i) => b.l - boxes[i].r < 6 && report(where.current, 'noms', `« ${boxes[i].t} » et « ${b.t} » se touchent`));
    };
    await page.clock.setFixedTime(new Date('2026-11-29T20:30:00')); // dimanche
    await page.goto(`${BASE}/?seed=cinq`);
    await waitReady(page);
    await page.goto(`${BASE}/analyse`);
    await page.getByRole('button', { name: ANALYSIS_ALL.Habitudes }).filter({ visible: true }).click({ timeout: 60_000 });

    step('semaine');
    for (const t of ['Aujourd’hui, tu la fais.', '4 sur 4']) await wait(seen(t), `« ${t} »`);
    await namesApart();
    await shot('semaine');
    // Du soleil le plus haut au plus bas : l'ordre des semaines les mieux tenues ; le plus bas est à moitié caché.
    const suns = await page.locator('[data-decor="ciel"] div').filter({ visible: true }).evaluateAll((els) => els.filter((e) => e.offsetWidth === 34 && e.offsetHeight === 34 && getComputedStyle(e).borderRadius === '17px').map((e) => ({ y: Math.round(e.getBoundingClientRect().top + scrollY), color: getComputedStyle(e).backgroundColor })));
    // Routine 4/7, Boire 6/7, Lire 1/7, Push ups 5/7, NFP 4/4, Écrire 1/3.
    const rank = suns.map((_, i) => i).sort((a, b) => suns[a].y - suns[b].y).join();
    if (rank !== '4,1,3,0,5,2') report(where.current, 'soleils', `ordre de hauteur ${rank} (4,1,3,0,5,2 attendu)`);
    if (suns[4]?.color !== 'rgb(255, 210, 63)' || suns[2]?.color === suns[4]?.color) report(where.current, 'soleils', `éclat : ${suns.map((x) => x.color).join(' ')}`);
    if (await button('Semaine suivante').isEnabled()) report(where.current, 'semaine', 'on peut aller dans une semaine à venir');
    // Écrire n'est pas encore suivie la semaine d'avant : son nom reste, sans ligne.
    step('semaine d’avant');
    await button('Semaine précédente').click();
    await wait(seen('16 – 22 nov.'), 'semaine d’avant');
    if (await button(/^Écrire : /).count()) report(where.current, 'ligne en trop', 'Écrire a une ligne avant son début');
    await wait(button('Écrire. Ouvrir'), 'nom d’Écrire sous le ciel');
    await shot('semaine-avant');
    await button('Semaine suivante').click();

    step('une habitude');
    await button(/^Lire 20 pages : /).click();
    await page.waitForURL(/\/analyse-habitude\?/, { timeout: 15_000 });
    await wait(seen('12 jours sur 66'), '« 12 jours sur 66 »');
    await wait(seen(/^Novembre\s: 8 sur 29, 5 échecs, 16 pas notés$/), 'faits du mois');
    await wait(seen('5 jours entourés à compléter. Touche-les.'), 'jours à compléter');
    for (const t of ['téléphone : 3 échecs', 'fatigue : 2 échecs', 'sans cause : 1 échec']) await wait(page.getByLabel(t, { exact: true }).filter({ visible: true }), t);
    await namesApart();
    await shot('lire');

    // Chaque jour sous sa lettre, dimanche compris (vu sur le téléphone : la colonne du dimanche était vide).
    const off = await page.getByLabel(/^\S+ \S+ novembre : /).filter({ visible: true }).evaluateAll((els) => {
      const mid = (e) => { const b = e.getBoundingClientRect(); return b.left + b.width / 2; };
      const letters = [...document.querySelectorAll('div')].filter((e) => !e.children.length && /^[LMJVSD]$/.test(e.textContent) && e.checkVisibility() && e.getBoundingClientRect().width > 0).slice(-7).map(mid);
      const names = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
      const wrong = els.filter((e) => !(Math.abs(mid(e) - letters[names.indexOf(e.getAttribute('aria-label').split(' ')[0].toLowerCase())]) < 2)).map((e) => e.getAttribute('aria-label'));
      return els.length === 30 ? wrong : [`${els.length} jours lus au lieu de 30`];
    });
    if (off.length) report(where.current, 'calendrier', `jours pas sous leur lettre : ${off.join(', ')}`);

    // Le 7e jour se complète, le 8e se lit.
    step('compléter');
    if (!(await button('Lundi 23 novembre : fait').count())) report(where.current, 'jour fermé', 'le 7e jour ne se touche pas');
    if (await button(/^Dimanche 22 novembre : /).count()) report(where.current, 'jour ouvert', 'le 8e jour se touche');
    await button('Vendredi 27 novembre : pas noté').click();
    await button('Échec').click();
    await button('Lire 20 pages, cause : fatigue').click();
    await wait(seen('échec, fatigue'), '« échec, fatigue »');
    await wait(page.getByLabel('fatigue : 3 échecs', { exact: true }).filter({ visible: true }), 'cause comptée tout de suite');
    await shot('echec');
    await button('Lire 20 pages : ajouter une cause').click();
    const cause = page.getByLabel('Nouvelle cause', { exact: true }).filter({ visible: true });
    await cause.fill('Rentré-très tard');
    await button('Valider la cause').click();
    await wait(seen('échec, fatigue, rentré-très tard'), 'cause écrite à la main');
    await shot('cause');
    // Fait : le chemin avance d'un jour et les causes partent ; un second appui efface.
    await button('Fait').click();
    await wait(seen('13 jours sur 66'), 'un jour de plus sur le chemin');
    if (await button(/^Lire 20 pages, cause : /).count()) report(where.current, 'causes restées', 'causes montrées sous un jour fait');
    await button('Fait').click();
    await wait(seen('12 jours sur 66'), 'jour effacé');
    await wait(button('Vendredi 27 novembre : pas noté'), 'jour redevenu pas noté');

    // Glisser sur la colline : l'habitude voisine ; de haut en bas ou d'un petit geste, rien.
    step('glisser');
    const hill = page.getByRole('img', { name: /^Chemin : / }).filter({ visible: true });
    const drag = async (dx, dy) => {
      await hill.scrollIntoViewIfNeeded();
      const box = await hill.boundingBox();
      const y = box.y + 30;
      await page.mouse.move(width / 2, y);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(width / 2 + (dx * i) / 8, y + (dy * i) / 8);
      await page.mouse.up();
      await page.waitForTimeout(400);
    };
    const chosen = async () => (await page.locator('[role=button][aria-selected=true]').filter({ hasText: /^(Routine|Lire|Push ups|NFP|Boire|Écrire)$/, visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).join();
    const order = await page.locator('[role=button][aria-selected]').filter({ hasText: /^(Routine|Lire|Push ups|NFP|Boire|Écrire)$/, visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const lire = order.indexOf('Lire 20 pages');
    for (const [dx, dy, want] of [[-30, 0, lire], [0, 90, lire], [-120, 0, lire + 1], [120, 0, lire], [120, 0, lire - 1]]) {
      await drag(dx, dy);
      if ((await chosen()) !== order[want]) report(where.current, 'glisser', `${dx}, ${dy} : « ${await chosen()} » au lieu de « ${order[want]} »`);
    }

    step('visée 4 fois');
    await button('NFP').click();
    await wait(seen(/^Novembre\s: 13 sur 14, visé 4 par semaine$/), '« 13 sur 14, visé 4 par semaine »');
    await wait(seen('Aucun échec noté ce mois-ci.'), '« Aucun échec noté ce mois-ci. »');
    await shot('nfp');

    // 65 jours : le dernier pas mène au sommet.
    step('sommet');
    await button('Boire 2 L d’eau').click();
    await wait(seen('65 jours sur 66'), '« 65 jours sur 66 »');
    await wait(seen('ancrée'), 'drapeau à atteindre');
    await shot('65');
    await button('Dimanche 29 novembre : pas noté').click();
    await button('Fait').click();
    await wait(seen('Ancrée'), '« Ancrée » à 66 jours, 21 des 30 derniers faits');
    if (await seen('ancrée').count()) report(where.current, 'sommet', '« ancrée » encore à atteindre à 66 jours');
    if (await seen(/^Trop haut/).count()) report(where.current, 'trop haut', 'une habitude ancrée propose de repartir plus bas');
    if (await button('NFP').count()) report(where.current, 'ancrée', 'une habitude à ancrer reste à côté d’une ancrée');
    await shot('66');
    // Mois d'avant, en lecture seule, jusqu'au début (20 septembre).
    for (const m of ['Octobre', 'Septembre']) {
      await button('Mois précédent').click();
      await wait(seen(m), m);
    }
    if (await button('Mois précédent').isEnabled()) report(where.current, 'calendrier', 'on peut remonter avant le début');
    await wait(seen('Aucun échec noté en septembre.'), '« en septembre »');
    await shot('septembre');

    step('retour');
    await button('Retour').click();
    await page.waitForURL(/\/analyse-habitudes$/, { timeout: 15_000 }).catch(() => report(where.current, 'retour', 'le retour ne ramène pas à la semaine'));
    await wait(seen('23 – 29 nov.'), 'la semaine');

    step('menu de la routine');
    await button(/^Routine du matin : /).click();
    await button('Gérer Routine du matin').click();
    await button('Modifier les étapes : Routine du matin').waitFor({ timeout: 15_000 }); // le menu est bien ouvert
    if (await button(/^(Planifier|Arrêter) : /).count()) report(where.current, 'menu', 'la routine se planifie ou s’arrête comme une habitude');
    await button('Modifier les étapes : Routine du matin').click();
    await page.waitForURL(/\/reglages\/matin$/, { timeout: 15_000 }).catch(() => report(where.current, 'menu', '« Modifier les étapes » n’ouvre pas la routine'));

    step('sixième, dans la routine');
    await page.goto(`${BASE}/reglages/matin`);
    await button('+ Ajouter une étape').click({ timeout: 60_000 });
    // Boire est ancrée : elle a rendu sa place, la question ne vient qu'à la suivante.
    await button('Nouvelle habitude').click();
    await habitName(page).fill('Marcher');
    await button('Commencer').click();
    await wait(button(/^Étape \d, Marcher\. Régler$/), '« Marcher » dans la routine');
    await button('+ Ajouter une étape').click();
    await button('Nouvelle habitude').click();
    await wait(seen('5 habitudes, c’est le max.'), 'question de la 6e habitude');
    await shot('max-routine');
    await button('Arrêter NFP').click();
    await habitName(page).fill('Courir');
    await button('Commencer').click();
    await wait(button(/^Étape \d, Courir\. Régler$/), '« Courir » dans la routine');
    await page.goto(`${BASE}/analyse-habitudes`);
    await wait(button('Marcher. Ouvrir'), '« Marcher » suivie');
    if (await button('NFP. Ouvrir').count()) report(where.current, 'limite', '« NFP » encore suivie');
    await context.close();
  }));

  // Causes à régler (?seed=habitudes), nom de 65 lettres, habitude inconnue, puis données extrêmes (18 habitudes déjà là).
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'suivi · cause à régler' };
  watchConsole(page, where);
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
  const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
  const wait = (loc, what) => loc.first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'absent', what));
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=habitudes`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse-habitudes`);
  await wait(button(/^Lecture/), 'habitudes');
  if (await button(/^Ancienne/).count()) report(where.current, 'habitude en trop', 'une habitude archivée est listée');
  await check(page, where.current);
  await button(/^Méditation : /).click();
  await wait(seen('mal organisé, absente depuis 32 jours'), 'cause à régler');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/suivi-reglee.png`, fullPage: true });
  await button('mal organisé : réglée ?').click();
  await seen('mal organisé, absente depuis 32 jours').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'sans effet', '« Réglée ? » ne règle pas la cause'));
  await button(/^Lecture/).click();
  await page.waitForTimeout(1100);
  await check(page, `${where.current} · nom long`);
  where.current = 'suivi · habitude inconnue';
  await page.goto(`${BASE}/analyse-habitude?habitude=inconnue`);
  await wait(seen('Cette habitude n’est plus suivie.'), 'phrase d’une habitude inconnue');
  await check(page, where.current);
  where.current = 'suivi · données extrêmes';
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse-habitudes`);
  await wait(button(/^Habitude numéro 10.* : /), 'semaine extrême');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/suivi-extreme-semaine.png`, fullPage: true });
  await button(/^Habitude numéro 10.* : /).click();
  await wait(page.getByLabel(/^anticonstitutionnellemen : 1 échec$/).filter({ visible: true }), 'cause de 24 lettres');
  await page.waitForTimeout(1100);
  await check(page, `${where.current} · causes`);
  await page.screenshot({ path: `${OUT}/suivi-extreme-causes.png`, fullPage: true });
  where.current = 'suivi · sans habitude';
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse-habitudes`);
  await wait(seen('Aucune habitude'), '« Aucune habitude »');
  await check(page, where.current);
  await context.close();
}
