import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, check, closeCheckIn, closePanel, gotoToday, longPress, report, rowMark, settledYellow, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 44b : le ciel. Le soleil monte à chaque étape faite (et tout de suite si Android réduit les animations), un seul
 * bouton jaune ou aucun, le soir et la routine finie tiennent sans défiler sur le téléphone (393 × 713 utiles), le soleil
 * est du côté d'aujourd'hui les autres jours, chaque activité reste à sa place et se coche d'un appui (lot 51), le check-in s'ouvre en plein écran.
 */
export async function cielPass(browser) {
  const phone = { width: 393, height: 763 }; // 713 utiles + 50 de barre d'onglets
  await together([phone, VIEWPORTS.petit].map(async (viewport) => {
    const context = await browser.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const step = (s) => (where.current = `ciel · ${viewport.width} px · ${s}`);
    const load = async (time, seed) => {
      await page.clock.setFixedTime(new Date(`2026-11-25T${time}:00+01:00`));
      await page.goto(`${BASE}/${seed ? `?seed=${seed}` : ''}`);
      if (seed) await waitReady(page);
      await button('Écrire une note').first().waitFor({ timeout: 120_000 });
      await page.waitForTimeout(1200);
    };
    /** Titre, ligne au-dessus et bouton jaune du ciel. */
    const hero = async (title, sub, yellow) => {
      const h = page.getByRole('heading').filter({ visible: true }).first();
      const ok = (r) => r[0] === title && (typeof sub === 'string' ? r[1] === sub : sub.test(r[1]));
      let read = [];
      for (let i = 0; i < 40 && !ok(read); i++) {
        if (i) await page.waitForTimeout(250);
        read = await h.evaluate((e) => [e.textContent, e.previousElementSibling?.textContent ?? '']);
      }
      if (!ok(read)) report(where.current, 'titre du ciel', `« ${sub} / ${title} » attendu, lu « ${read[1]} / ${read[0]} »`);
      const y = await settledYellow(page, yellow ? [yellow] : []);
      if (y.length !== (yellow ? 1 : 0) || (yellow && y[0] !== yellow)) report(where.current, 'bouton jaune', `${yellow ? `« ${yellow} » attendu seul` : 'aucun attendu'}, trouvé ${y.join(', ') || 'aucun'}`);
    };
    /** Centre du soleil ou de la lune à l'écran. */
    const sun = () => page.locator('[data-decor="ciel"]').filter({ visible: true }).first().evaluate((sky) => {
      const disc = [...sky.children].find((e) => e.offsetWidth === 0 && e.offsetHeight === 0);
      const [r, box] = [disc.getBoundingClientRect(), sky.getBoundingClientRect()]; // l'écran a pu défiler
      return { x: Math.round(r.left - box.left), y: Math.round(r.top - box.top) };
    });
    const fits = async () => {
      const slack = await button('Écrire une note').first().evaluate((e) => {
        const tabs = document.querySelector('[role=tablist], nav')?.getBoundingClientRect().top ?? innerHeight;
        // La ligne du rappel de sauvegarde (44 px) n'est là que dans ces données : elle ne compte pas.
        const backup = [...document.querySelectorAll('[aria-label$=": ouvrir Sauvegarde"]')].filter((x) => x.checkVisibility()).length * 52;
        return Math.round(tabs + backup - e.getBoundingClientRect().bottom);
      });
      if (viewport === phone && slack < 0) report(where.current, 'écran qui défile', `les notes dépassent de ${-slack} px : tout doit tenir sans défiler`);
    };
    /** Lot 44f : lignes éclairées (texte jaune sur la lumière rasante, d'un bord à l'autre de l'écran) ; `null` : aucune. */
    const lit = async (text) => {
      const rows = await page.getByRole('button').filter({ visible: true }).evaluateAll((els) =>
        els.filter((e) => /90deg/.test(getComputedStyle(e).backgroundImage)).map((e) => {
          const r = e.getBoundingClientRect();
          const colors = new Set([...e.querySelectorAll('*')].filter((x) => [...x.childNodes].some((n) => n.nodeType === 3)).map((x) => getComputedStyle(x).color));
          return { text: e.innerText.replace(/\s+/g, ' ').trim(), full: r.left <= 0 && r.right >= innerWidth, tall: Math.round(r.height), colors: [...colors].join('/') };
        }),
      );
      if (rows.map((r) => r.text).join(' | ') !== (text ?? '')) report(where.current, 'ligne éclairée', `« ${text ?? 'aucune'} » attendu, lu « ${rows.map((r) => r.text).join(' | ') || 'aucune'} »`);
      for (const r of rows) if (!r.full || r.tall !== 44 || r.colors !== 'rgb(255, 210, 63)') report(where.current, 'ligne éclairée', `bord à bord : ${r.full}, hauteur ${r.tall}, couleurs ${r.colors}`);
    };
    const shot = async (name) => {
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/ciel-${viewport.width}-${name}.png` });
    };

    /** Lot 51b : aucune étoile à hauteur de la date, des boutons du haut ou du titre, même sur deux lignes ; ni hors du ciel. */
    const stars = async () => {
      const bad = await page.locator('[data-decor="ciel"]').filter({ visible: true }).first().evaluate((sky) => {
        const title = [...document.querySelectorAll('[role=heading], h1, h2')].find((e) => e.checkVisibility()).getBoundingClientRect();
        const all = [...sky.querySelectorAll('div')].filter((e) => e.offsetWidth > 0 && e.offsetWidth <= 3).map((e) => e.getBoundingClientRect());
        const bottom = Math.max(title.bottom, title.top + 68);
        return all.length === 8 ? all.filter((r) => r.top < bottom || r.bottom > sky.getBoundingClientRect().bottom).map((r) => `${Math.round(r.left)}, ${Math.round(r.top)} (titre jusqu’à ${Math.round(bottom)})`) : [`${all.length} étoiles au lieu de 8`];
      });
      for (const b of bad) report(where.current, 'étoile mal placée', b);
    };
    /** Lot 51b : rangée des étapes dans les marges, faites en coche grise, une seule en jaune (`on`), nom inconnu en rond vide. */
    const stepsRow = async (on) => {
      const row = page.getByRole('button', { name: /^(Check-in|Respiration|Push ups|Boire un verre d’eau)(, fait|, en cours)?$/ }).filter({ visible: true });
      // L'image d'une icône arrive un instant après son bouton ; si elle manque vraiment, la lecture qui suit le signale.
      for (let i = 0; i < 25 && (await row.filter({ has: page.locator('img') }).count()) < 4; i++) await page.waitForTimeout(200);
      const cells = await row.evaluateAll((els) =>
        els.map((e) => ({
          name: e.getAttribute('aria-label'),
          icon: /\/icones\/([a-z-]+)/.exec(e.querySelector('img')?.src ?? '')?.[1],
          color: e.querySelector('feFlood')?.getAttribute('flood-color')?.toUpperCase(),
          left: e.getBoundingClientRect().left,
          right: e.getBoundingClientRect().right,
          // Largeur du plus long mot, comparée à celle de la case.
          cut: e.lastElementChild.scrollWidth > e.lastElementChild.clientWidth + 1 || e.lastElementChild.scrollHeight > e.lastElementChild.clientHeight + 1,
        })),
      );
      if (cells.length !== 4) return report(where.current, 'étapes', `${cells.length} étapes lues au lieu de 4`);
      const yellow = cells.filter((x) => x.color === '#FFD23F').map((x) => x.name).join(', ');
      if (yellow !== on) report(where.current, 'étape en jaune', `« ${on} » attendu seul, lu « ${yellow} »`);
      for (const x of cells) {
        if (x.name.endsWith(', fait') && x.icon !== 'coche') report(where.current, 'étape faite', `« ${x.name} » : icône « ${x.icon} »`);
        if (x.name.startsWith('Boire') && !x.name.endsWith(', fait') && x.icon !== 'rond') report(where.current, 'icône par défaut', `« ${x.name} » : « ${x.icon} » (rond vide attendu)`);
        if (x.left < 23.5 || x.right > viewport.width - 23.5) report(where.current, 'étapes hors des marges', `« ${x.name} » de ${Math.round(x.left)} à ${Math.round(x.right)}`);
        if (x.cut) report(where.current, 'nom d’étape coupé', x.name);
      }
    };

    // a) La routine, étape par étape : le soleil monte à chaque fois.
    step('lever');
    await load('06:40', 'routine');
    await hero('Check-in', 'Routine du matin', 'Commencer : Check-in');
    await stars();
    await stepsRow('Check-in, en cours');
    await shot('nuit');
    const heights = [(await sun()).y];
    await button('Commencer : Check-in').click();
    step('check-in en plein écran');
    await button('Quitter le check-in').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(500);
    if (await page.locator('[role=dialog]').locator('input, textarea').count()) report(where.current, 'champ de saisie', 'un champ ouvrirait le clavier sur le check-in');
    if (viewport === phone && !(await page.getByRole('button', { name: 'Enregistrer', exact: true }).evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight))) report(where.current, 'bouton hors écran', '« Enregistrer » n’est pas visible sans défiler');
    await shot('check-in');
    await closeCheckIn(page);
    await hero('Check-in', 'Routine du matin', 'Commencer : Check-in');
    await button('Commencer : Check-in').click();
    await button('Énergie bonne').click();
    await button('Enregistrer').click();
    step('lever');
    for (const [i, name] of ['Respiration', 'Push ups', 'Boire un verre d’eau'].entries()) {
      await hero(name, `Routine du matin, ${i + 1} sur 4`, `${i === 2 ? 'Fait' : 'Continuer'} : ${name}`);
      await page.waitForTimeout(1200);
      heights.push((await sun()).y);
      await stepsRow(`${name}, en cours`);
      if (i === 1) await shot('milieu');
      await longPress(page, button(new RegExp(`^${name}(, en cours)?$`)));
      await button(`Fait : ${name}`).last().click();
    }
    await button('Routine du matin, faite').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'routine finie', 'ligne « Routine du matin, faite » absente'));
    await page.waitForTimeout(1200);
    heights.push((await sun()).y);
    if (heights.length !== 5 || heights.some((h, i) => i && h > heights[i - 1] - 10)) report(where.current, 'soleil', `il ne monte pas à chaque étape : ${heights.join(', ')}`);
    step('routine finie');
    await hero('Respiration', 'Routine faite, à 07:00', 'Fait : Respiration');
    await lit('Respiration 07:00');
    await fits();
    await shot('plein-jour');

    // b) L'activité du moment est dans le ciel et, éclairée, dans la liste (lot 44f) ; les deux l'ouvrent ; appui long : ses actions, une fois.
    step('activité du moment');
    await load('10:00');
    await hero('Travail au bureau', 'Jusqu’à 17:00', 'Terminé : Travail au bureau');
    const work = button(/^Travail au bureau, 09:00 à 17:00/);
    if ((await work.count()) !== 1) report(where.current, 'activité en double', `ligne « Travail au bureau » ${await work.count()} fois (une seule)`);
    await lit('Travail au bureau en cours');
    await fits();
    const title = button('Activité du moment : Travail au bureau. Ouvrir');
    await longPress(page, title);
    if ((await button('Modifier : Travail au bureau').count()) !== 1) report(where.current, 'menu en double', `${await button('Modifier : Travail au bureau').count()} menu(s) après l’appui long sur le titre du ciel (1 attendu)`);
    await closePanel(page, 'Modifier : Travail au bureau');
    await longPress(page, work);
    await button('Modifier : Travail au bureau').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'menu absent', 'l’appui long sur la ligne ne montre pas ses actions'));
    if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'toucher au relâcher', 'relâcher l’appui long a ouvert la fiche');
    await shot('actions');
    await closePanel(page, 'Modifier : Travail au bureau');
    await title.click();
    await page.getByLabel('Titre du bloc').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'fiche fermée', 'toucher le titre n’ouvre pas l’activité'));
    await page.waitForTimeout(600); // la feuille finit de s'ouvrir
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    // c) Lot 51 : chaque activité reste à sa place ; un appui la coche, un second l'annule, même très rapprochés.
    step('appui simple');
    const names = () => page.getByRole('button', { name: /^(Respiration|Pompes du matin|Travail au bureau|Journal|Méditation du soir), \d\d:/ }).filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').split(',')[0]).join());
    const mark = async (row, icon, color, titleColor, right) => {
      await row.first().waitFor({ timeout: 10_000 }).catch(() => {});
      if ((await row.count()) !== 1) return report(where.current, 'ligne absente', `${row} : ${await row.count()} fois (une attendue)`);
      const m = await rowMark(row);
      if (m.icon !== icon || m.color.toUpperCase() !== color || (titleColor && m.title !== titleColor) || m.right !== right) report(where.current, 'signe de la ligne', `${icon} ${color} ${titleColor} « ${right} » attendu, lu ${JSON.stringify(m)}`);
    };
    const [GREY, WHITE, MISS] = await page.evaluate(() => {
      const row = [...document.querySelectorAll('[role=button]')].find((e) => /^Journal, 21:00$/.test(e.getAttribute('aria-label') ?? '') && e.checkVisibility());
      return [getComputedStyle(row.children[2]).color, getComputedStyle(row.children[1].firstElementChild).color, '#FF8A75'];
    });
    const hex = (rgb) => '#' + rgb.match(/\d+/g).slice(0, 3).map((x) => Number(x).toString(16).padStart(2, '0')).join('').toUpperCase();
    const order = await names();
    const before = await work.boundingBox();
    await work.click();
    await mark(button('Travail au bureau, 09:00 à 17:00, fait. Décocher'), 'coche', hex(GREY), GREY, '');
    await shot('faites');
    if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'fiche ouverte', 'un appui simple a ouvert la fiche au lieu de cocher');
    if ((await names()) !== order) report(where.current, 'activité déplacée', `« ${order} » attendu, lu « ${await names()} »`);
    // Le bouton jaune vient de disparaître : la ligne ne bouge pas, un second appui tombe sur elle.
    const after = await work.boundingBox();
    if (Math.abs(after.y - before.y) > 1) report(where.current, 'liste qui saute', `la ligne cochée a bougé de ${Math.round(after.y - before.y)} px`);
    await work.click();
    await button('Travail au bureau, 09:00 à 17:00, en cours. Cocher').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'appui non annulé', 'un second appui ne décoche pas'));
    await work.evaluate((e) => (e.click(), e.click()));
    await page.waitForTimeout(1000);
    if (!(await button('Travail au bureau, 09:00 à 17:00, en cours. Cocher').count())) report(where.current, 'appui non annulé', 'deux appuis très rapprochés laissent l’activité cochée');
    // Séance et pratique : l'appui ouvre, sans rien cocher.
    await button('Pompes du matin, 07:30 à 07:45, pas fait. Ouvrir').click();
    // Lot 65b2 : elle s'ouvre dans son écran, plus dans une fiche ; la flèche ramène ici.
    await button('Retour').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance fermée', 'toucher une séance ne l’ouvre pas'));
    if (!page.url().includes('/programme-seance?slot=')) report(where.current, 'mauvais écran', `toucher une séance mène à ${new URL(page.url()).pathname}`);
    await button('Retour').click();
    await button('Pompes du matin, 07:30 à 07:45, pas fait. Ouvrir').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance cochée', 'toucher une séance a changé son état'));

    // La routine finie : une ligne grise, sans « faite » ni flèche.
    step('routine finie, repliée');
    await mark(button('Routine du matin, faite'), 'coche', hex(GREY), GREY, '');
    await button('Routine du matin, faite').click();
    await button('Push ups, fait').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'étapes absentes', 'toucher la routine finie ne montre pas ses étapes'));
    await stepsRow('');
    await shot('etapes');
    await button('Routine du matin, faite').click();
    await button('Push ups, fait').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'étapes restées', 'toucher de nouveau ne les replie pas'));

    // d) Pas fait : « ! » et titre du ciel, le plus ancien d'abord ; tout fait : temps libre.
    step('pas fait');
    await load('17:45');
    await hero('Respiration', 'Pas fait. Journal à 21:00', null);
    await lit(null);
    await mark(button('Respiration, 07:00 à 07:10, pas fait. Cocher'), 'pas-fait', MISS, WHITE, '07:00');
    for (const old of ['non fait', 'fait', 'Replier']) if (await page.getByText(old, { exact: true }).filter({ visible: true }).count()) report(where.current, 'reste de l’ancienne liste', `« ${old} » encore écrit`);
    await fits();
    await shot('pas-fait');
    await button('Respiration, 07:00 à 07:10, pas fait. Cocher').click();
    await hero('Pompes du matin', 'Pas fait. Journal à 21:00', null);
    await longPress(page, button(/^Pompes du matin, /));
    await button('Fait : Pompes du matin').click();
    await hero('Travail au bureau', 'Pas fait. Journal à 21:00', null);
    await work.click();
    step('temps libre');
    await hero('Temps libre', 'Journal à 21:00', null);
    await lit(null);
    await fits();
    await shot('temps-libre');
    step('soir');
    await load('21:10');
    await hero('Journal', 'Fais le point sur ta journée.', 'Écrire : Journal');
    await lit('Journal 21:00');
    await fits();
    await stars();
    await shot('soir');
    // Lot 51b : au-dessus de « Bonne nuit », ce qui n'est pas fait d'abord.
    step('bonne nuit');
    await load('21:45'); // la méditation de 21:30 est passée, pas faite
    await button('Écrire : Journal').click();
    await button('Humeur bien').click();
    await button('Enregistrer ce soir').click();
    await hero('Bonne nuit', 'Pas fait\u00a0: Méditation du soir', null);
    await stars();
    await shot('bonne-nuit-pas-fait');
    await work.click();
    await hero('Bonne nuit', '2 activités pas faites', null);
    await work.click();
    await longPress(page, button(/^Méditation du soir, /));
    await button('Fait : Méditation du soir').click();
    await hero('Bonne nuit', /^Planning tenu(, habitudes \d+ sur \d+)?$/, null);
    await shot('bonne-nuit');

    // e) Autres jours : le soleil est du côté d'aujourd'hui.
    step('hier');
    await button('Jour précédent').click();
    await page.waitForTimeout(1300);
    await hero('Hier', 'Routine 3 sur 4', null);
    await lit(null);
    if ((await sun()).x < viewport.width * 0.8) report(where.current, 'soleil', `pas au bord droit (${(await sun()).x} px)`);
    await shot('hier');
    await button('Jour précédent').click();
    await hero('Lundi', 'Routine 3 sur 4', null);
    step('demain');
    await button("Revenir à aujourd'hui").click();
    await button('Jour suivant').click();
    await page.waitForTimeout(1300);
    await hero('Demain', '5 activités prévues', 'Ajouter une activité : Demain');
    await stars();
    await lit(null);
    if ((await sun()).x > viewport.width * 0.2) report(where.current, 'soleil', `pas au bord gauche (${(await sun()).x} px)`);
    if (!(await page.getByText('4 étapes', { exact: true }).filter({ visible: true }).count())) report(where.current, 'texte absent', '« Routine du matin · 4 étapes » absent de demain');
    await shot('demain');
    await button('Ajouter une activité : Demain').click();
    await page.getByLabel('Titre du bloc').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'fiche fermée', '« Ajouter une activité » n’ouvre pas « Nouveau bloc »'));

    // f) Base vide : rien de noté, rien de prévu, journal écrit avant l'heure.
    step('base vide');
    await load('18:30', 'empty');
    await button(/^Journal, 21:00$/).click();
    await button('Humeur bien').click();
    await button('Enregistrer ce soir').click();
    await hero('Check-in', 'Pas fait.', null); // lot 51 : oublié, et plus rien de prévu
    await button(/^Check-in, \d\d:\d\d, pas fait$/).click();
    await button('Énergie bonne').click();
    await button('Enregistrer').click();
    await hero('Temps libre', 'Rien d’autre de prévu', null);
    await shot('rien');
    await button('Jour précédent').click();
    await hero('Hier', 'Rien de noté', null);
    await button("Revenir à aujourd'hui").click();
    await button('Jour suivant').click();
    await hero('Demain', 'Rien de prévu', 'Ajouter une activité : Demain');
    step('hier avec humeur');
    await page.clock.setFixedTime(new Date('2026-11-26T10:00:00+01:00'));
    await page.goto(`${BASE}/`);
    await button('Écrire une note').first().waitFor({ timeout: 60_000 });
    await button('Jour précédent').click();
    await hero('Hier', '2 activités faites, humeur bien', null);
    await shot('hier-humeur');
    await context.close();
  }));

  // g) Jour de vacances (date abrégée), et animations réduites : le soleil est en place tout de suite.
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark', reducedMotion: 'reduce' });
  const page = await context.newPage();
  const where = { current: 'ciel · vacances' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date('2026-11-25T10:00:00+01:00'));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Jour suivant' }).click();
  for (const t of [/^Mar(di 1 décembre|\. 1 déc\.)$/, 'Vacances'])
    await page.getByText(t, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent de l’en-tête`));
  await check(page, where.current);
  where.current = 'ciel · animations réduites';
  const x = () => page.locator('[data-decor="ciel"]').filter({ visible: true }).first().evaluate((sky) => [...sky.children].find((e) => e.offsetWidth === 0 && e.offsetHeight === 0).getBoundingClientRect().left);
  const future = await x();
  await page.getByRole('button', { name: "Revenir à aujourd'hui" }).click();
  await page.getByRole('button', { name: "Revenir à aujourd'hui" }).waitFor({ state: 'detached' });
  await page.waitForTimeout(100);
  const now = await x();
  if (!(future < 60) || Math.abs(now - VIEWPORTS.petit.width / 2) > 2) report(where.current, 'animation', `le soleil bouge encore (de ${Math.round(future)} à ${Math.round(now)} px, ${VIEWPORTS.petit.width / 2} attendus aussitôt)`);
  await context.close();
}
