import { ANALYSIS, BASE, JOURNAL_SEARCH, MORNING, OUT, VIEWPORTS, check, expectText, gotoToday, loupe, openAnalysis, openJournalSearch, report, unfoldAnalysis, waitReady, watchConsole } from '../outils.mjs';

// ——— Lot 5 : Semaine, Analyse, Journal (détail du jour, filtres, curseur, recherche) ———
const DETAIL_BTN = /\. Ouvrir le détail du jour$/;

/** Ouvre une fenêtre de détail du jour, vérifie son contenu, puis la ferme. */
async function checkDaySheet(page, where, what, texts = []) {
  await page.getByText('CHECK-IN DU MATIN', { exact: true }).last().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'détail absent', `${what} : le détail du jour ne s’ouvre pas`));
  // La fenêtre monte en glissant : attendre qu'elle soit en place avant de vérifier et de toucher le voile.
  await page.waitForTimeout(800);
  for (const t of ['SOIR', 'SÉANCE ET HABITUDES', 'Ouvrir cette journée ›', ...texts]) await expectText(page, where, t, `du détail du jour (${what})`);
  await check(page, `${where.current} · détail (${what})`);
  // Fermer : toucher le voile au-dessus de la fenêtre (Échap ne ferme pas une fenêtre Modal sur le web).
  await page.mouse.click(20, 20);
  await page.waitForTimeout(600);
  if (await page.getByText('CHECK-IN DU MATIN', { exact: true }).count()) report(where.current, 'fenêtre restée ouverte', `${what} : le détail du jour ne se ferme pas en touchant le voile`);
}

export async function lot5Pass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'lot 5 · base vide' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));

  // a) Base vide : les textes « rien à montrer » des trois écrans.
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await page.goto(`${BASE}/semaine`);
  await page.getByText('Planning tenu', { exact: true }).waitFor({ timeout: 60_000 });
  for (const t of ['Pas encore', 'Rien de prévu.', 'Bilan à écrire', 'Objectifs']) await expectText(page, where, t, 'de la Semaine vide');
  await check(page, `${where.current} · Semaine`);
  await page.goto(`${BASE}/analyse`);
  await page.getByText(ANALYSIS, { exact: true }).waitFor({ timeout: 60_000 });
  // Lot 49 : rien de noté se dit « pas noté », jamais comme un zéro ou un échec ; pas de relief inventé.
  for (const t of ['Les tendances se fiabilisent après 3–4 semaines.', 'Trop peu de soirs notés', 'Note ton humeur chaque soir', '0 soir noté', 'aucune suivie', 'aucune séance', 'pas noté', 'pas notée'])
    await expectText(page, where, t, 'de l’Analyse vide');
  if (await page.getByLabel(/^Ton humeur en relief/).count()) report(where.current, 'relief en trop', 'un relief est dessiné sans aucun soir noté');
  await page.screenshot({ path: `${OUT}/analyse-vide.png` });
  await openAnalysis(page, where, 'Humeur', '30 derniers jours');
  for (const t of [/^Pas encore assez de jours notés/, /^Aucun jour difficile/, /^Rien de noté depuis 30 jours\. Remplis/]) await expectText(page, where, t, 'de l’écran Humeur vide');
  if (await page.getByText('Points communs de tes jours difficiles', { exact: true }).count()) report(where.current, 'carte en trop', 'points communs affichés avec moins de 4 jours difficiles');
  await check(page, `${where.current} · Humeur`);
  await page.goto(`${BASE}/analyse`);
  await openAnalysis(page, where, 'Sport', '30 derniers jours');
  await expectText(page, where, 'Aucune séance enregistrée sur la période.', 'de l’écran Sport vide');
  await expectText(page, where, 'Pas encore de quoi comparer\u00a0: il manque 4 nuits avec séance la veille et 2 nuits sans séance la veille.', 'de l’écran Sport vide');
  await check(page, `${where.current} · Sport`);
  await page.goto(`${BASE}/analyse`);
  const noHabit = await openAnalysis(page, where, 'Habitudes', 'Habitudes');
  if (!noHabit.startsWith('Habitudes : aucune suivie · Ajoute une habitude')) report(where.current, 'ligne', `ligne Habitudes vide : « ${noHabit} »`);
  await expectText(page, where, /^Aucune habitude$/, 'de l’écran Habitudes vide');
  await check(page, `${where.current} · Habitudes`);
  await page.goto(`${BASE}/analyse`);
  const noNight = await openAnalysis(page, where, 'Sommeil', '30 derniers jours');
  if (!noNight.startsWith('Sommeil : pas noté · La nuit se note le matin')) report(where.current, 'ligne', `ligne Sommeil vide : « ${noNight} »`);
  await expectText(page, where, /^Aucune nuit notée sur la période/, 'de l’écran Sommeil vide');
  await check(page, `${where.current} · Sommeil`);
  await page.goto(`${BASE}/journal`);
  await loupe(page).waitFor({ timeout: 60_000 });
  await expectText(page, where, /^Remplis le check-in du matin/, 'du Journal vide');
  await expectText(page, where, '0 sur 30', 'du ciel du Journal vide');
  await check(page, `${where.current} · Journal`);

  // b) Données extrêmes. Semaine : soleil → deux lignes → détail (aujourd'hui, jour à venir, semaines suivante et précédentes).
  where.current = 'lot 5 · Semaine';
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  await page.goto(`${BASE}/semaine`);
  await page.getByText('Planning tenu', { exact: true }).waitFor({ timeout: 60_000 });
  const openDay = async (name) => {
    await page.getByRole('button', { name: new RegExp(`^${name} : `) }).filter({ visible: true }).click();
    await page.getByRole('button', { name: new RegExp(`^${name}\\. .*Ouvrir le détail du jour$`) }).filter({ visible: true }).click();
  };
  await openDay('Mercredi 25 novembre');
  await checkDaySheet(page, where, 'aujourd’hui', ['Journal non rempli.', 'Prévue, pas faite']);
  await openDay('Dimanche 29 novembre');
  await checkDaySheet(page, where, 'jour à venir', ['Pas de check-in ce jour-là.', 'Aucune']);
  await page.getByRole('button', { name: 'Semaine suivante' }).click();
  await page.getByText('Planning tenu, semaine prochaine', { exact: true }).waitFor({ timeout: 15_000 });
  for (const t of ['À venir', 'Bilan à venir']) await expectText(page, where, t, 'de la semaine suivante');
  await check(page, `${where.current} suivante`);
  await openDay('Lundi 30 novembre');
  await checkDaySheet(page, where, 'séance prévue à venir', ['Prévue']);
  await page.getByRole('button', { name: /Revenir à cette semaine$/ }).click();
  await page.getByText('Planning tenu', { exact: true }).waitFor({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Semaine précédente' }).click();
  await page.getByText('Planning tenu, semaine dernière', { exact: true }).waitFor({ timeout: 15_000 });
  where.current = 'lot 5 · Semaine précédente';
  // Lot 37 : l'énergie du soir (plus demandée) ne reste que dans le détail d'un jour. Lot 47 : l'énergie du matin aussi.
  if (await page.getByText(/Énergie/).filter({ visible: true }).count()) report(where.current, 'reste de l’énergie', 'l’énergie est encore affichée dans la Semaine');
  await check(page, where.current);
  await openDay('Lundi 16 novembre');
  await page.getByText('CHECK-IN DU MATIN', { exact: true }).last().waitFor({ timeout: 15_000 }).catch(() => {});
  if ((await page.getByText('Énergie', { exact: true }).filter({ visible: true }).count()) < 2) report(where.current, 'énergie du soir perdue', 'l’énergie du soir déjà notée n’est plus dans le détail du jour');
  await checkDaySheet(page, where, 'jour avec énergie du soir');
  await page.getByRole('button', { name: 'Semaine précédente' }).click();
  await page.getByText('Planning tenu, il y a 2 semaines', { exact: true }).waitFor({ timeout: 15_000 });
  where.current = 'lot 5 · Semaine d’il y a 2 semaines';
  // Les constats de l'ancienne carte sont dans la ligne du jour : chaque jour est touché.
  const facts = [];
  for (const sun of await page.getByRole('button', { name: /^\S+ \d+ novembre : / }).filter({ visible: true }).all()) {
    await sun.click();
    facts.push(await page.getByRole('button', { name: /Ouvrir le détail du jour$/ }).filter({ visible: true }).getAttribute('aria-label'));
    await check(page, `${where.current} · ${facts.at(-1).split('.')[0]}`);
  }
  if (facts.length !== 7) report(where.current, 'soleils', `${facts.length} jours à toucher au lieu de 7`);
  for (const f of [/Nuit de .+, puis une soirée difficile\./, /Bonne nuit \(.+\) et une soirée (super|bien)\./]) if (!facts.some((x) => f.test(x))) report(where.current, 'texte absent', `« ${f} » absent des jours : ${facts.join(' | ')}`);
  // Une étiquette touchée dans le détail ouvre le Journal sur sa recherche.
  await openDay('Lundi 9 novembre');
  await page.getByText('ÉTIQUETTES', { exact: true }).waitFor({ timeout: 15_000 });
  await page.getByText('#travail', { exact: true }).last().click();
  await page.waitForTimeout(1200);
  if ((await page.getByLabel(JOURNAL_SEARCH).inputValue().catch(() => '')) !== '#travail') report(where.current, 'étiquette sans effet', 'toucher #travail dans le détail du jour n’ouvre pas le Journal sur « #travail »');

  // c) Analyse : ciel et facteurs, périodes, lignes (lot 49), jours difficiles, curseur glissé (sans toucher au relâcher), sport.
  where.current = 'lot 5 · Analyse';
  await page.goto(`${BASE}/analyse`);
  await page.getByText(ANALYSIS, { exact: true }).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(500);
  if (await page.getByText('Les tendances se fiabilisent après 3–4 semaines.').count()) report(where.current, 'phrase en trop', '« 3–4 semaines » affiché avec un an de données');
  // Lot 49 : toucher le titre du ciel montre tous les écarts ; le premier est celui du ciel ; un écart déplié montre ses jours.
  const sky = page.getByRole('button', { name: /^Le plus gros écart d’humeur : .+\. Humeur [+−]\d,\d .+\. Voir tous les écarts$/ });
  const gap = ((await sky.getAttribute('aria-label', { timeout: 10_000 }).catch(() => '')) ?? '').match(/Humeur ([+−]\d,\d)/)?.[1];
  if (!gap) report(where.current, 'écart absent', 'le ciel ne dit pas ce qui pèse le plus');
  await sky.click();
  await page.waitForURL(/\/analyse-humeur/, { timeout: 15_000 });
  await page.getByText('Tes écarts d’humeur', { exact: true }).filter({ visible: true }).waitFor({ timeout: 15_000 });
  await page.waitForTimeout(500);
  const factor = page.getByRole('button', { name: /sur l'humeur du soir, .*Voir les jours$/ }).filter({ visible: true }).first();
  if (!((await factor.getAttribute('aria-label')) ?? '').includes(` : ${gap} `)) report(where.current, 'écart différent', `le ciel annonce ${gap}, pas le premier écart de la liste`);
  const before = await page.getByRole('button', { name: DETAIL_BTN }).filter({ visible: true }).count();
  await factor.click();
  await page.waitForTimeout(500);
  const chips = page.getByRole('button', { name: /^[A-ZÉ][a-zé]+ \d+ [a-zéû]+\. Ouvrir le détail du jour$/ }).filter({ visible: true });
  if ((await page.getByRole('button', { name: DETAIL_BTN }).filter({ visible: true }).count()) <= before || !(await chips.count())) report(where.current, 'jours absents', 'toucher un facteur n’affiche pas ses jours');
  await check(page, `${where.current} · facteur déplié`);
  if (await chips.count()) {
    await chips.first().click();
    await checkDaySheet(page, where, 'jour d’un facteur');
  }
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
  await page.waitForURL(/\/analyse$/, { timeout: 15_000 });
  // Chaque période redessine le relief ; chaque ligne s'ouvre seule.
  const relief = page.getByLabel(/^Ton humeur en relief/).filter({ visible: true });
  const shapes = new Set();
  for (const p of ['90 jours', 'Tout', '30 jours']) {
    await page.getByRole('button', { name: `Période : ${p}` }).click();
    await page.waitForTimeout(600);
    shapes.add(await relief.innerHTML({ timeout: 10_000 }).catch(() => 'absent'));
    await check(page, `${where.current} · période ${p}`);
  }
  if (shapes.size !== 3 || shapes.has('absent')) report(where.current, 'relief', `${shapes.size} reliefs différents pour 3 périodes`);
  for (const t of ['Matin → soir', 'Priorité du jour', 'Jours difficiles', '30 jours en un coup d’œil', 'PROGRESSION'])
    if (await page.getByText(t, { exact: true }).filter({ visible: true }).count()) report(where.current, 'carte en trop', `« ${t} » encore sur l’accueil Analyse`);
  for (const [size, vp] of [['393', { width: 393, height: 713 }], ['360', VIEWPORTS.petit]]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(400);
    for (const n of ['Sport', 'Sommeil', 'Humeur', 'Habitudes']) {
      const { value } = await unfoldAnalysis(page, where, n);
      if (n === 'Habitudes' && !/^\d+ échecs?$/.test(value)) report(where.current, 'échecs absents', `la ligne Habitudes dit « ${value} »`);
      await check(page, `${where.current} · ${n} ouvert, ${size} px`);
      await page.screenshot({ path: `${OUT}/analyse-accueil-${n}-${size}.png`, fullPage: true });
    }
    // Lignes repliées : tout tient au-dessus de la barre d'onglets, sans défiler.
    await page.getByRole('button', { name: /^Habitudes : / }).filter({ visible: true }).click();
    await page.waitForTimeout(300);
    if (await page.locator('[aria-expanded="true"]').filter({ visible: true }).count()) report(where.current, 'ligne restée ouverte', 'toucher la ligne ouverte ne la replie pas');
    const last = await page.getByRole('button', { name: /^Humeur : / }).filter({ visible: true }).boundingBox();
    const tabs = await page.locator('a[href="/journal"]').filter({ visible: true }).first().boundingBox();
    if (!last || !tabs || last.y + last.height > tabs.y) report(where.current, 'accueil trop long', `bas des lignes à ${Math.round(last?.y + last?.height)} px, barre d’onglets à ${Math.round(tabs?.y)} px en ${size} px`);
    await check(page, `${where.current} · accueil ${size} px`);
    await page.screenshot({ path: `${OUT}/analyse-accueil-${size}.png` });
  }
  // Même période dans l'écran ouvert, même nombre que sur la ligne ; retour à l'accueil par la flèche.
  await page.getByRole('button', { name: 'Période : 90 jours' }).click();
  await page.waitForTimeout(400);
  const sportLabel = await openAnalysis(page, where, 'Sport', '90 derniers jours');
  const sessions = sportLabel.match(/^Sport : (\d+) /)?.[1];
  if (!(await page.getByText(sessions ?? '?', { exact: true }).filter({ visible: true }).count())) report(where.current, 'nombre différent', `« ${sportLabel} » : ce nombre n’est pas sur l’écran Sport`);
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
  await page.waitForURL(/\/analyse$/, { timeout: 15_000 }).catch(() => report(where.current, 'retour', 'la flèche de l’écran Sport ne revient pas à l’Analyse'));
  await page.getByRole('button', { name: 'Période : 30 jours' }).click();
  await page.waitForTimeout(400);
  await openAnalysis(page, where, 'Sport', '30 derniers jours');
  where.current = 'lot 30 · Sport';
  for (const t of ['SÉANCES PAR SEMAINE', 'PROGRESSION', 'Séances, nuits et énergie', 'NUIT SUIVANTE', 'ÉNERGIE DU LENDEMAIN MATIN', 'SÉANCES FAITES SUR PRÉVUES', /la période précédente/]) await expectText(page, where, t, 'de l’écran Sport');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/analyse-sport.png`, fullPage: true });
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
  const moodLabel = await openAnalysis(page, where, 'Humeur', '30 derniers jours');
  where.current = 'lot 30 · Humeur';
  const hard = moodLabel.match(/^Humeur : (\d+ jours?) /)?.[1];
  await expectText(page, where, hard ?? '?', 'de l’écran Humeur (même nombre que la ligne)');
  if (!/Le dernier : /.test(moodLabel)) report(where.current, 'dernier absent', `la ligne ne dit pas le dernier jour difficile (« ${moodLabel} »)`);
  for (const t of [/séance sautée la veille/, /séance sautée ce jour/, 'Nuit non notée, aucune séance sautée', /^Veille : #/, /^Ce jour : #/, /^Et \d+ autres jours/]) await expectText(page, where, t, 'de l’écran Humeur');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/analyse-humeur.png`, fullPage: true });
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
  await openAnalysis(page, where, 'Humeur', '30 derniers jours');
  where.current = 'lot 30 · Humeur';
  await page.getByRole('button', { name: /^Jour difficile, / }).first().click();
  await checkDaySheet(page, where, 'jour difficile');
  // Curseur : glisser de droite à gauche change le jour lu, sans ouvrir le détail au relâcher.
  const chart = page.getByLabel("Courbes de l'humeur et du sommeil. Glisse pour choisir un jour");
  await chart.scrollIntoViewIfNeeded();
  const readout = page.getByRole('button', { name: /^.+ : .+\. Ouvrir le détail du jour$/ }).filter({ hasText: /Humeur|Nuit/ }).first();
  const readName = async () => (await readout.getAttribute('aria-label')) ?? '';
  const startName = await readName();
  if (!startName.startsWith('Mercredi 25 novembre')) report(where.current, 'curseur', `le curseur ne part pas d’aujourd’hui (${startName})`);
  const box = await chart.boundingBox();
  await page.mouse.move(box.x + box.width - 4, box.y + 40);
  await page.mouse.down();
  for (let s = 1; s <= 12; s++) await page.mouse.move(box.x + box.width - 4 - (s * (box.width - 10)) / 12, box.y + 40 + (s % 2));
  await page.mouse.up();
  await page.waitForTimeout(500);
  const dragged = await readName();
  if (dragged === startName) report(where.current, 'glisser sans effet', 'glisser le curseur des 30 jours ne change pas le jour lu');
  if (await page.getByText('CHECK-IN DU MATIN', { exact: true }).count()) report(where.current, 'toucher au relâcher', 'relâcher le curseur glissé ouvre le détail du jour');
  await page.mouse.click(box.x + box.width / 2, box.y + 40);
  await page.waitForTimeout(500);
  if ((await readName()) === dragged) report(where.current, 'toucher sans effet', 'toucher la courbe ne place pas le curseur');
  if (await page.getByText('CHECK-IN DU MATIN', { exact: true }).count()) report(where.current, 'toucher en trop', 'toucher la courbe ouvre le détail du jour');
  await check(page, `${where.current} · curseur déplacé`);
  await readout.click();
  await checkDaySheet(page, where, 'jour du curseur');

  // d) Journal : pastilles, afficher plus, ligne dépliée, étiquette, recherche (tirets, accents, majuscules).
  where.current = 'lot 5 · Journal';
  await page.goto(`${BASE}/journal`);
  await loupe(page).waitFor({ timeout: 60_000 });
  await expectText(page, where, '30 sur 30', 'du ciel du Journal');
  // Un groupe par mois : titre « Décembre 2026 » et résumé « 8 jours · 3 difficiles · 2 avec sport ».
  await expectText(page, where, /^[A-ZÉ][a-zéû]+ \d{4}$/, 'du Journal (titre du mois)');
  await expectText(page, where, /^\d+ jours? · \d+ difficiles? · \d+ avec sport$/, 'du Journal (résumé du mois)');
  await check(page, `${where.current} · ciel`);
  const rows = () => page.getByRole('button', { name: /\. (Déplier|Replier)$/ }).count();
  const n0 = await rows();
  await page.getByRole('button', { name: /^Afficher plus \(\d+\)$/ }).click();
  await page.waitForTimeout(600);
  if ((await rows()) <= n0) report(where.current, 'afficher plus', '« Afficher plus » n’ajoute pas de jours');
  await openJournalSearch(page);
  // Lot 37 : l'exemple de recherche tient en entier dans le champ à 360 px (le détecteur ne voit pas les indications de champ).
  const hint = await page.getByLabel(JOURNAL_SEARCH).evaluate((e) => {
    const st = getComputedStyle(e);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    return { text: Math.ceil(ctx.measureText(e.placeholder).width), box: Math.floor(e.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight)) };
  });
  if (!hint.text || hint.text > hint.box) report(where.current, 'exemple coupé', `exemple de recherche : ${hint.text} px dans ${hint.box} px`);
  for (const pill of ['Jours difficiles', 'Avec sport', 'Filtrer : #travail', 'Tous']) {
    await page.getByRole('button', { name: pill, exact: true }).click();
    await page.waitForTimeout(600);
    if (pill !== 'Tous') await expectText(page, where, /^\d+ jours? trouvés?$/, `après la pastille « ${pill} »`);
    await check(page, `${where.current} · pastille ${pill}`);
  }
  await page.getByRole('button', { name: /\. Déplier$/ }).nth(1).click();
  await page.waitForTimeout(500);
  await expectText(page, where, 'Ouvrir cette journée ›', 'de la ligne dépliée');
  await expectText(page, where, 'CHECK-IN DU MATIN', 'de la ligne dépliée');
  await check(page, `${where.current} · ligne dépliée`);
  await page.getByText('#travail', { exact: true }).last().click();
  await page.waitForTimeout(600);
  if ((await page.getByLabel(JOURNAL_SEARCH).inputValue()) !== '#travail') report(where.current, 'étiquette sans effet', 'toucher #travail dans une ligne dépliée ne lance pas la recherche');
  const searches = [
    ['#mal-de-tete', /^1 jour trouvé pour « #mal-de-tete »$/],
    ['#MAL-DE-TÊTE', /^1 jour trouvé pour « #MAL-DE-TÊTE »$/],
    ['RÉUNIONS', /^\d+ jours trouvés pour « RÉUNIONS »$/],
    ['importée', /^à venir$/],
    ['zzqxw', /^Aucun résultat\./],
  ];
  for (const [q, expected] of searches) {
    await page.getByLabel(JOURNAL_SEARCH).fill(q);
    await page.waitForTimeout(800);
    await expectText(page, where, expected, `pour la recherche « ${q} »`);
    await check(page, `${where.current} · recherche ${q}`);
  }
  await page.screenshot({ path: `${OUT}/lot5-journal-recherche.png` });
  await context.close();
}
