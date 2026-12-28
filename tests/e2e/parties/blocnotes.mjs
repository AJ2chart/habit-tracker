import { BASE, MORNING, OUT, VIEWPORTS, btn, check, gotoToday, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 23a : écran Bloc-notes, ouvert depuis la section « Notes » d'Aujourd'hui (« Tout le bloc-notes »). Épinglées puis
 * récentes, tuiles sur deux colonnes, cases cochées absentes de l'aperçu, heure (aujourd'hui) ou date (année si autre),
 * recherche sans accents ni majuscules, avec tiret ; base vide : texte d'aide.
 */
/**
 * Lot 23b : la note. « + » → note vide, curseur dans le titre ; cases ajoutées par le bouton puis par Entrée ; cochée,
 * une case part en fin de liste, barrée ; case vide effacée ; icône choisie ; épinglée ; gardée au retour (au fil de
 * la frappe) ; rouverte intacte ; supprimée avec confirmation ; une note laissée vide n'est pas gardée ; clavier simulé.
 */
async function noteEditorChecks(page, where) {
  const tiles = () => page.getByLabel(/^Note : /).filter({ visible: true }).count();
  const cases = () => page.getByLabel(/^Case : /).filter({ visible: true });
  const caseTexts = async () => Promise.all((await cases().all()).map((l) => l.inputValue()));
  const backToList = async () => {
    await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).last().click();
    await page.getByLabel('Chercher dans le bloc-notes').filter({ visible: true }).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(600);
  };

  where.current = 'Note · nouvelle';
  await btn(page, 'Nouvelle note').click();
  const title = page.getByLabel('Titre de la note').filter({ visible: true });
  await title.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'écran absent', '« + » n’ouvre pas une note'));
  if (!(await title.evaluate((el) => el === document.activeElement))) report(where.current, 'curseur', 'le curseur n’est pas dans le titre d’une nouvelle note');
  if (!(await page.getByText('Nouvelle note', { exact: true }).filter({ visible: true }).count())) report(where.current, 'texte absent', '« Nouvelle note » absent sous le titre');
  await check(page, where.current);
  await title.fill('Liste de courses');
  await btn(page, 'Case à cocher').click();
  await page.waitForTimeout(200);
  await page.keyboard.type('Lait');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Pain');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Œufs');
  await page.waitForTimeout(200);
  if (JSON.stringify(await caseTexts()) !== JSON.stringify(['Lait', 'Pain', 'Œufs'])) report(where.current, 'cases', `cases créées par le bouton puis Entrée : ${JSON.stringify(await caseTexts())}`);
  // Entrée puis effacer dans la case vide : elle disparaît.
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  if ((await cases().count()) !== 4) report(where.current, 'cases', 'Entrée n’ajoute pas de case');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(200);
  if ((await cases().count()) !== 3) report(where.current, 'cases', 'effacer dans une case vide ne la retire pas');
  // Cocher « Lait » : en fin de liste, barrée.
  where.current = 'Note · cocher';
  await page.getByRole('checkbox', { name: 'Lait' }).filter({ visible: true }).click();
  await page.waitForTimeout(200);
  if (JSON.stringify(await caseTexts()) !== JSON.stringify(['Pain', 'Œufs', 'Lait'])) report(where.current, 'ordre', `la case cochée ne part pas en fin de liste : ${JSON.stringify(await caseTexts())}`);
  if ((await page.getByRole('checkbox', { name: 'Lait' }).getAttribute('aria-checked')) !== 'true') report(where.current, 'case', '« Lait » n’est pas cochée');
  const deco = await page.getByLabel('Case : Lait').evaluate((el) => getComputedStyle(el).textDecorationLine);
  if (!deco.includes('line-through')) report(where.current, 'barré', 'une case cochée n’est pas barrée');
  await check(page, where.current);

  // Icône : 17 + « Aucune », choisie en touchant l'icône à côté du titre.
  where.current = 'Note · icône';
  await btn(page, 'Choisir une icône').click();
  await page.getByText('Icône de la note', { exact: true }).filter({ visible: true }).waitFor({ timeout: 10_000 });
  const cells = await page.getByRole('button', { name: /^Icône |^Aucune icône$/ }).filter({ visible: true }).count();
  if (cells !== 18) report(where.current, 'icônes', `${cells} choix d’icône au lieu de 18 (17 + Aucune)`);
  await page.waitForTimeout(600); // police des icônes chargée
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/note-icones.png` });
  await btn(page, 'Icône Chariot').click();
  await btn(page, 'Icône : Chariot. Changer').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'icône', 'l’icône choisie n’est pas à côté du titre'));

  // Épingler (⋮), une fois la note enregistrée au fil de la frappe.
  where.current = 'Note · épingler';
  await btn(page, 'Options de la note').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'menu absent', '⋮ absent : la note ne s’enregistre pas au fil de la frappe'));
  await btn(page, 'Options de la note').click();
  await btn(page, 'Épingler').click();
  await page.getByText(/· épinglée$/).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'épingle', '« épinglée » absent sous le titre'));
  if (!(await page.getByText(/^Créée le \d+ \S+$|^Créée le \d+ \S+ · épinglée$/).filter({ visible: true }).count())) report(where.current, 'dates', '« Créée le … » absent sous le titre');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/note-liste.png` });

  // Retour : la note est dans les épinglées, avec son heure ; rouverte intacte.
  where.current = 'Note · retour au bloc-notes';
  await backToList();
  if ((await tiles()) !== 10) report(where.current, 'tuile', `${await tiles()} tuiles au lieu de 10 après la création`);
  const mine = page.getByLabel(/^Note : Liste de courses, \d\d:\d\d$/).filter({ visible: true });
  if (!(await mine.count())) report(where.current, 'tuile absente', 'tuile « Liste de courses » (avec son heure) absente');
  else {
    const yMine = (await mine.boundingBox()).y;
    const yRecent = (await page.getByText('RÉCENTES', { exact: true }).filter({ visible: true }).boundingBox()).y;
    if (yMine > yRecent) report(where.current, 'épingle', 'la note épinglée n’est pas dans « Épinglées »');
    // Aperçu : cases non cochées seulement.
    if (!(await mine.getByText('Pain', { exact: true }).count()) || (await mine.getByText('Lait', { exact: true }).count())) report(where.current, 'aperçu', 'l’aperçu ne montre pas seulement les cases non cochées');
  }
  await check(page, where.current);
  where.current = 'Note · rouverte';
  await mine.click();
  await page.getByLabel('Titre de la note').filter({ visible: true }).waitFor({ timeout: 10_000 });
  if ((await page.getByLabel('Titre de la note').filter({ visible: true }).inputValue()) !== 'Liste de courses') report(where.current, 'titre', 'titre perdu');
  if (JSON.stringify(await caseTexts()) !== JSON.stringify(['Pain', 'Œufs', 'Lait'])) report(where.current, 'cases', `cases perdues : ${JSON.stringify(await caseTexts())}`);
  if (!(await btn(page, 'Icône : Chariot. Changer').count())) report(where.current, 'icône', 'icône perdue');

  // Supprimer, avec confirmation.
  where.current = 'Note · supprimer';
  await btn(page, 'Options de la note').click();
  await btn(page, 'Supprimer').click();
  await page.getByText('Supprimer cette note ?', { exact: true }).filter({ visible: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'confirmation', 'pas de confirmation avant de supprimer'));
  await check(page, where.current);
  await btn(page, 'Supprimer').click();
  await page.getByLabel('Chercher dans le bloc-notes').filter({ visible: true }).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'retour', 'pas de retour au bloc-notes après la suppression'));
  await page.waitForTimeout(600);
  if ((await tiles()) !== 9 || (await page.getByLabel(/^Note : Liste de courses/).count())) report(where.current, 'suppression', 'la note supprimée est encore là');

  // Note laissée vide : pas gardée.
  where.current = 'Note · vide';
  await btn(page, 'Nouvelle note').click();
  await page.getByLabel('Titre de la note').filter({ visible: true }).waitFor({ timeout: 10_000 });
  await page.waitForTimeout(700);
  await backToList();
  if ((await tiles()) !== 9) report(where.current, 'note vide', 'une note laissée vide est gardée');

  // Clavier simulé : la case en cours de frappe reste visible, au bout d'un long brouillon.
  where.current = 'Note · clavier';
  await page.getByLabel(/^Note : Brouillon de lettre,/).filter({ visible: true }).click();
  await page.getByLabel('Titre de la note').filter({ visible: true }).waitFor({ timeout: 10_000 });
  if (!(await page.getByText('Créée le 19 nov. · modifiée le 24 nov.', { exact: true }).filter({ visible: true }).count())) report(where.current, 'dates', '« Créée le 19 nov. · modifiée le 24 nov. » absent sous le titre du brouillon');
  const full = page.viewportSize();
  const kb = { width: full.width, height: Math.round(full.height * 0.55) };
  await page.setViewportSize(kb);
  await page.waitForTimeout(300);
  const add = btn(page, 'Case à cocher');
  await add.scrollIntoViewIfNeeded();
  await add.click();
  for (const item of ['Un', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six']) {
    await page.keyboard.type(item);
    await page.waitForTimeout(250);
    const box = await page.getByLabel(`Case : ${item}`).filter({ visible: true }).boundingBox();
    if (!box || box.y < 0 || box.y + box.height > kb.height) report(where.current, 'champ sous le clavier', `la case « ${item} » en cours de frappe est cachée par le clavier simulé (${kb.height} px visibles)`);
    await page.keyboard.press('Enter');
  }
  await page.screenshot({ path: `${OUT}/note-clavier.png` });
  await page.setViewportSize(full);
}

export async function blocNotesPass(browser) {
  for (const [vp, size] of [['petit', VIEWPORTS.petit], ['telephone', VIEWPORTS.telephone]]) {
    const context = await browser.newContext({ viewport: size, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
    const page = await context.newPage();
    const where = { current: `Bloc-notes · ${vp} · chargement` };
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(MORNING));
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    await gotoToday(page);
    const visible = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
    const tile = (re) => page.getByLabel(re).filter({ visible: true });

    // Depuis Aujourd'hui : section « Notes » dépliée, lien en fin de section.
    where.current = `Bloc-notes · ${vp} · lien d'Aujourd'hui`;
    await page.getByRole('button', { name: /^Notes/ }).filter({ visible: true }).first().click();
    const link = btn(page, 'Tout le bloc-notes');
    await link.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'lien absent', '« Tout le bloc-notes » absent de la section Notes'));
    await check(page, where.current);
    await link.click();

    where.current = `Bloc-notes · ${vp} · écran`;
    const search = page.getByLabel('Chercher dans le bloc-notes').filter({ visible: true });
    await search.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'écran absent', 'le lien n’ouvre pas le Bloc-notes'));
    await tile(/^Note : Courses, /).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'tuile absente', 'tuile « Courses » absente'));
    for (const t of ['ÉPINGLÉES', 'RÉCENTES', 'Lait', 'Pain complet', 'Appeler le garagiste pour le contrôle technique', 'Passeport'])
      if (!(await visible(t).count())) report(where.current, 'texte absent', `« ${t} » absent`);
    // Cases cochées absentes de l'aperçu ; 4 lignes au plus (« Pommes », 5e case, absente).
    // Textes qui n'apparaissent que dans certains cas : liste toute cochée, note vide.
    for (const t of ['Tout est coché (3)', 'Tout est coché (2)', 'Note vide']) if (!(await visible(t).count())) report(where.current, 'texte absent', `« ${t} » absent`);
    for (const t of ['Riz', 'Chargeur', 'Pommes']) if (await visible(t).count()) report(where.current, 'aperçu', `« ${t} » ne devrait pas être dans l’aperçu`);
    // Heure pour la note modifiée aujourd'hui, date pour les autres, avec l'année si elle diffère.
    if (!(await tile(/^Note : Courses, 09:30$/).count())) report(where.current, 'heure', '« Courses » modifiée aujourd’hui ne montre pas « 09:30 »');
    if (!(await tile(/^Note : Liste finie, \d+ \S+ 2025$/).count())) report(where.current, 'date', 'la note d’une autre année ne montre pas l’année');
    if (!(await tile(/^Note : Appeler le garagiste/).count())) report(where.current, 'sans titre', 'la note sans titre n’est pas nommée par sa première ligne');
    // Épinglées avant récentes : « Courses » (épinglée, la plus récente) au-dessus de « Brouillon de lettre ».
    const y = async (re) => (await tile(re).first().boundingBox())?.y ?? -1;
    if ((await y(/^Note : Courses,/)) > (await y(/^Note : Brouillon de lettre,/))) report(where.current, 'ordre', 'les épinglées ne sont pas avant les récentes');
    // Deux colonnes : deux tuiles côte à côte.
    const xs = new Set();
    for (const b of await tile(/^Note : /).all()) xs.add(Math.round((await b.boundingBox())?.x ?? 0));
    if (xs.size !== 2) report(where.current, 'colonnes', `${xs.size} colonne(s) de tuiles au lieu de 2`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bloc-notes-${vp}.png`, fullPage: true });

    // Recherche : majuscules, accents et tiret ; aucun résultat ; effacer.
    where.current = `Bloc-notes · ${vp} · recherche`;
    await search.fill('#MAL-DE-TÊTE');
    await page.waitForTimeout(300);
    if ((await tile(/^Note : /).count()) !== 1 || !(await tile(/^Note : Idées /).count())) report(where.current, 'recherche', '« #MAL-DE-TÊTE » ne trouve pas la seule note « Idées »');
    await check(page, where.current);
    await search.fill('Œufs');
    await page.waitForTimeout(300);
    if ((await tile(/^Note : /).count()) !== 1) report(where.current, 'recherche', '« Œufs » ne trouve pas la seule note « Courses »');
    await search.fill('introuvable');
    await visible('Aucune note ne contient « introuvable ».').first().waitFor({ timeout: 5_000 }).catch(() => report(where.current, 'texte absent', '« Aucune note ne contient… » absent'));
    await check(page, `${where.current} · aucun résultat`);
    await btn(page, 'Effacer la recherche').click();
    await page.waitForTimeout(300);
    if ((await tile(/^Note : /).count()) !== 9) report(where.current, 'effacer', 'toutes les notes ne reviennent pas après « Effacer la recherche »');
    if (vp === 'telephone') await noteEditorChecks(page, where);
    await context.close();
  }

  // Base vide : texte d'aide.
  const empty = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const p2 = await empty.newPage();
  const where = { current: 'Bloc-notes · base vide' };
  watchConsole(p2, where);
  await p2.goto(`${BASE}/?seed=empty`);
  await waitReady(p2);
  await p2.goto(`${BASE}/bloc-notes`);
  await p2.getByText(/^Aucune note pour l’instant/).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'texte absent', '« Aucune note pour l’instant… » absent'));
  await check(p2, where.current);
  await empty.close();
}
