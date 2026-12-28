import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, addHabits, check, closeJournal, gotoToday, habitName, longPress, openTile, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 28 : « + » gris des habitudes dans l'titre « Habitudes du jour » du journal (lot 45a3), à droite, avec ou sans habitude : un seul,
 * jamais jaune, 44 px de toucher sans agrandir le titre ni recouvrir une habitude ou une humeur, aligné sur le titre.
 * Renvoie sa place par rapport au titre (elle ne doit pas changer avec le nombre d'habitudes).
 */
async function habitPlusChecks(page, where) {
  const plus = page.getByRole('button', { name: 'Nouvelle habitude', exact: true }).filter({ visible: true });
  if ((await plus.count()) !== 1) {
    report(where, 'bouton « + » des habitudes', `${await plus.count()} bouton(s) « Nouvelle habitude » dans le journal (attendu : 1)`);
    return null;
  }
  await plus.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const m = await plus.evaluate((e) => {
    const box = (x) => {
      const r = x.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    };
    const seen = (x) => x.checkVisibility() && x.getClientRects().length > 0;
    const title = [...document.querySelectorAll('div, span')].find((x) => !x.children.length && x.textContent === 'Habitudes du jour' && seen(x));
    const glyph = e.lastElementChild;
    const p = box(e);
    // Chaque coin de la zone de 44 px répond bien au « + » (rien par-dessus).
    const dead = [[p.left + 2, p.top + 2], [p.right - 2, p.top + 2], [p.left + 2, p.bottom - 2], [p.right - 2, p.bottom - 2]].filter(([x, y]) => !e.contains(document.elementFromPoint(x, y))).length;
    // Ni l'inverse : le « + » ne prend la place d'aucun autre élément à toucher.
    const covered = [...document.querySelectorAll('[role=checkbox], [role=button], input')]
      .filter((x) => x !== e && e.closest('[role=dialog]')?.contains(x) && !x.contains(e) && !e.contains(x) && seen(x) && !x.closest('[role=tablist], nav'))
      .filter((x) => { const r = box(x); return r.left < p.right - 0.5 && r.right > p.left + 0.5 && r.top < p.bottom - 0.5 && r.bottom > p.top + 0.5; })
      .map((x) => x.getAttribute('aria-label') ?? x.textContent);
    const head = title?.parentElement;
    return { p, src: glyph.querySelector('img')?.src ?? '', color: getComputedStyle(glyph.querySelector('feFlood')).floodColor, g: box(glyph), t: title && box(title), head: head && box(head), inHead: !!head?.contains(e), titleColor: title && getComputedStyle(title).color, dead, covered };
  });
  if (!m.t || !m.inHead) {
    report(where, 'place du « + »', '« + » des habitudes pas à côté de « Habitudes du jour »');
    return null;
  }
  if (m.p.w < 44 || m.p.h < 44) report(where, 'zone de toucher', `« + » des habitudes trop petit : ${Math.round(m.p.w)}×${Math.round(m.p.h)} (44 px attendus)`);
  if (m.dead) report(where, 'zone de toucher', `« + » des habitudes recouvert sur ${m.dead} coin(s)`);
  for (const l of m.covered) report(where, 'zone de toucher', `« + » des habitudes recouvre « ${l} »`);
  if (!/icones\/plus/.test(m.src) || m.g.w !== 18 || m.g.h !== 18) report(where, 'bouton « + » des habitudes', `image « ${m.src} » en ${m.g.w}×${m.g.h} (« + » en 18×18 attendu)`);
  if (m.color !== m.titleColor) report(where, 'couleur du « + »', `« + » des habitudes ${m.color}, pas du gris du titre (${m.titleColor})`);
  if (m.head.h > 24.5) report(where, 'en-tête agrandi', `titre « Habitudes du jour » de ${Math.round(m.head.h)} px (24 attendus)`);
  // Le signe est au bord droit du contenu ; sa zone de 44 px dépasse de 12 px dans la marge.
  if (Math.abs(m.p.right - m.head.right - 12) > 1) report(where, 'place du « + »', `« + » des habitudes pas au bord droit (${Math.round(m.p.right - m.head.right)} px de dépassement, 12 attendus)`);
  if (Math.abs(m.g.cy - m.t.cy) > 2) report(where, 'alignement des « + »', `« + » des habitudes décalé de ${Math.round(m.g.cy - m.t.cy)} px en hauteur par rapport au titre`);
  return { x: Math.round(m.p.left - m.t.left), y: Math.round(m.p.top - m.t.top) };
}

/**
 * Lots 28 et 45a3 : plus de colonne Habitudes sur Aujourd'hui ; dans le journal, le « + » ne prend pas de ligne et ne
 * bouge pas, avec 0, 3 et 5 habitudes, en 390 et 360 px. Créer, planifier et gérer se font sans quitter le journal :
 * l'humeur choisie reste.
 */
export async function habitudesPass(browser) {
  const names = ['Lecture', 'Training', 'Méditation', 'Marche', 'Boire de l’eau'];
  await together(
    ['maquette', 'petit'].map(async (vp) => {
      const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
      const page = await context.newPage();
      const where = { current: '' };
      const step = (t) => (where.current = `habitudes · ${VIEWPORTS[vp].width} px · ${t}`);
      watchConsole(page, where);
      const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
      const row = (name) => page.getByRole('checkbox', { name: new RegExp(`^${name}, `) }).filter({ visible: true });
      const seen = (t) => page.getByText(t, { exact: true }).filter({ visible: true });
      const gone = (loc) => loc.waitFor({ state: 'detached', timeout: 15_000 });
      const field = habitName(page);
      const mood = async () => {
        if ((await button('Humeur bien').getAttribute('aria-selected')) !== 'true') report(where.current, 'humeur perdue', 'l’humeur choisie avant d’ouvrir une fiche n’est plus là');
      };
      await page.clock.setFixedTime(new Date('2026-11-25T21:10:00+01:00'));
      await page.goto(`${BASE}/?seed=empty`);
      await waitReady(page);
      await gotoToday(page);
      step('Aujourd’hui sans habitudes');
      if (await seen('Habitudes').count()) report(where.current, 'colonne restée', '« Habitudes » encore sur Aujourd’hui');
      if (await button('Nouvelle habitude').count()) report(where.current, 'colonne restée', '« + » des habitudes encore sur Aujourd’hui');
      await openTile(page, 'Journal');
      await button('Humeur bien').click();
      let first = null;
      for (const [from, n] of [[0, 0], [0, 3], [3, 5]]) {
        await addHabits(page, names.slice(from, n));
        step(`${n} habitude(s)`);
        const place = await habitPlusChecks(page, where.current);
        first ??= place;
        if (place && (place.x !== first.x || place.y !== first.y)) report(where.current, 'place du « + »', `« + » des habitudes déplacé : ${JSON.stringify(place)} au lieu de ${JSON.stringify(first)}`);
        if ((await seen('Aucune habitude pour l’instant.').count()) !== (n ? 0 : 1)) report(where.current, 'texte vide', '« Aucune habitude pour l’instant. » attendu seulement sans habitude');
        await check(page, where.current);
        await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-${n}.png` });
      }
      await mood();

      // Lot 56b : à la 6e, « laquelle arrêter » vient avant la fiche ; rien n'est arrêté avant « Commencer ».
      step('sixième habitude');
      const full = seen('5 habitudes, c’est le max.');
      const openSixth = async () => {
        await button('Nouvelle habitude').click();
        await full.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'limite', 'la 6e habitude ne demande pas laquelle arrêter'));
      };
      await openSixth();
      if (await field.count()) report(where.current, 'limite', 'la fiche est ouverte en plus de la question');
      await page.waitForTimeout(500);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-max.png` });
      await button('Aucune, je garde ces 5').click();
      await gone(full);
      if (await field.count()) report(where.current, 'limite', '« Aucune » ouvre quand même la fiche');
      await openSixth();
      await button('Arrêter Boire de l’eau').click();
      await field.waitFor({ timeout: 10_000 });
      await seen(/Boire de l’eau s’arrête quand tu commences\./).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', 'la fiche ne dit pas laquelle s’arrête'));
      await page.waitForTimeout(500);
      await check(page, where.current);
      await button('Annuler et fermer la fiche').click();
      await gone(field);
      if (!(await row('Boire de l’eau').count())) report(where.current, 'limite', '« Annuler » a arrêté « Boire de l’eau »');
      await openSixth();
      await button('Arrêter Boire de l’eau').click();
      await field.fill('Étirements');
      await button('Commencer').click();
      await row('Étirements').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'limite', '« Étirements » pas créée'));
      await gone(row('Boire de l’eau')).catch(() => report(where.current, 'limite', '« Boire de l’eau » pas arrêtée'));
      await mood();

      step('fiche Nouvelle habitude');
      await openSixth();
      await button('Arrêter Étirements').click();
      await field.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(600);
      // Curseur à l'ouverture : invérifiable ici. react-native-web (ModalFocusTrap) le rend à la fenêtre du dessous tant que
      // la fiche glisse ; ce piège n'existe pas sur Android. Même champ `autoFocus` qu'avant le lot 45a3.
      const add = await button('Commencer').boundingBox();
      if (!add || add.y + add.height > VIEWPORTS[vp].height) report(where.current, 'Commencer hors d’écran', '« Commencer » pas visible');
      if (await button('Commencer').isEnabled()) report(where.current, 'fiche vide', '« Commencer » actif sans nom');
      await field.fill('lecture');
      await seen(/Tu suis déjà « Lecture »\./).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', 'le doublon n’est pas signalé'));
      if (await button('Commencer').isEnabled()) report(where.current, 'doublon', '« Commencer » actif pour une habitude déjà suivie');
      await check(page, where.current);
      await button('Annuler et fermer la fiche').click();
      await gone(field);

      // Appui long : ses actions, sans changer l'état au relâcher.
      step('appui long');
      await longPress(page, row('Lecture'));
      for (const t of ['Planifier : Lecture', 'Modifier : Lecture']) if (!(await button(t).count())) report(where.current, 'menu absent', `« ${t} » absent après un appui long`);
      if (!(await page.getByRole('checkbox', { name: 'Lecture, pas noté', exact: true }).count())) report(where.current, 'toucher en trop', 'l’appui long note aussi l’habitude');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-menu.png` });

      // « Modifier » ouvre la même fiche, préremplie ; le nom change dans le journal, l'humeur choisie reste.
      step('modifier');
      await button('Modifier : Lecture').click();
      await field.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(600);
      if ((await field.inputValue()) !== 'Lecture') report(where.current, 'préremplissage', 'le nom n’est pas dans la fiche');
      if (await button('Enregistrer').isEnabled()) report(where.current, 'fiche', '« Enregistrer » actif sans changement');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-modifier.png` });
      await field.fill('Lecture-été');
      await button('Enregistrer').click();
      await gone(field);
      await row('Lecture-été').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'sans effet', 'le nom n’a pas changé'));
      await mood();

      // Planifiée à une heure : elle quitte la liste du soir et devient une activité du jour.
      step('planifier');
      await longPress(page, row('Lecture-été'));
      await button('Planifier : Lecture-été').click();
      await page.getByLabel('Titre du bloc').waitFor({ timeout: 15_000 });
      await page.waitForTimeout(600);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-planifier.png` });
      await button(/^Enregistrer$|^Ajouter$/).last().click();
      await page.getByLabel('Titre du bloc').waitFor({ state: 'detached', timeout: 15_000 });
      await gone(row('Lecture-été')).catch(() => report(where.current, 'habitude planifiée', '« Lecture-été », planifiée, encore dans la liste du soir'));
      await mood();
      await closeJournal(page);
      if (!(await button(/^Lecture-été, \d\d:\d\d à /).count())) report(where.current, 'habitude planifiée', '« Lecture » absente des activités du jour');
      await check(page, `${where.current} · Aujourd’hui`);
      await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-aujourdhui.png` });

      // Toutes planifiées ou arrêtées (depuis leur page) : « Gérer les habitudes › » mène à l'écran Habitudes, l'humeur est gardée.
      step('rien à noter');
      await page.goto(`${BASE}/analyse-habitudes`);
      for (const n of ['Training', 'Méditation', 'Marche', 'Étirements']) {
        await button(new RegExp(`^${n} : `)).click();
        await button(`Gérer ${n}`).click();
        await button(`Arrêter : ${n}`).click();
        await button(`Oui, arrêter ${n}`).click();
        await page.waitForURL(/\/analyse-habitudes$/, { timeout: 15_000 });
        await gone(button(new RegExp(`^${n} : `)));
      }
      await gotoToday(page);
      await openTile(page, 'Journal');
      const manage = button('Gérer les habitudes');
      await manage.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'Gérer absent', '« Gérer les habitudes » inaccessible quand toutes sont à une heure'));
      await button('Humeur bien').click();
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-rien.png` });
      await manage.click();
      await page.waitForURL(/\/analyse-habitudes$/, { timeout: 15_000 }).catch(() => report(where.current, 'Gérer', '« Gérer les habitudes » n’ouvre pas l’écran Habitudes'));
      await button(/^Lecture-été : /).waitFor({ timeout: 15_000 });
      await button('Retour').click();
      await page.waitForTimeout(600);
      if (!(await button('Quitter le journal').count())) await openTile(page, 'Journal');
      await mood();
      await context.close();
    }),
  );
}
