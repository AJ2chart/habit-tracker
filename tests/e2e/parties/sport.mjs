import { BASE, MORNING, OUT, VIEWPORTS, check, openAnalysis, report, waitReady, watchConsole } from '../outils.mjs';

/** Lot 32 : progression par exercice (séries × reps, charge, écart en clair), 5 puis « Tous les exercices ». */
export async function sportPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.maquette, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'lot 32 · Sport' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=sport`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse`);
  await openAnalysis(page, where, 'Sport', '30 derniers jours');
  const visible = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
  const button = (name) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
  // « Dips », fait 2 fois sur 3, est le moins fréquent ; « Tractions » est le 6ᵉ par ordre alphabétique à égalité.
  const top = [
    ['Tirage vertical', '4 × 8 → 4 × 10 à 39 kg', '+2 rép.'],
    ['Développé incliné avec haltères, prise neutre et tempo très lent', '4 × 10 à 37,5 kg → 4 × 8 à 44 kg', '+6,5 kg · −2 rép.'],
    ['Pompes', '3 × 15', 'stable'],
    ['Gainage', '3 × 45 s → 3 × 1 min', '+15 s'],
    ['Course', '5 km → 6 km', '+1 km'],
  ];
  const rest = [['Tractions', '4 × 5–8 → 4 × 8–10', '+9 rép. au total'], ['Dips', '3 × 10 → 3 × 8', '−2 rép.']];
  const rows = async (list, size) => {
    for (const [name, line, delta] of list) {
      const row = visible(name).locator('../..');
      const text = (await row.count()) === 1 ? await row.innerText() : 'absent';
      if (!text.includes(line) || !text.includes(delta)) report(where.current, 'progression', `« ${name} » : « ${line} » et « ${delta} » attendus en ${size} px, trouvé « ${text} »`);
    }
  };
  const color = (text) => visible(text).evaluate((el) => getComputedStyle(el).color);
  for (const [size, vp] of [['390', VIEWPORTS.maquette], ['360', VIEWPORTS.petit]]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(400);
    await rows(top, size);
    for (const [name] of rest) if (await visible(name).count()) report(where.current, 'exercice en trop', `« ${name} » affiché avant « Tous les exercices » en ${size} px`);
    await check(page, `${where.current} · ${size} px`);
    await button('Tous les exercices (7)').click();
    await visible('Dips').waitFor({ timeout: 5000 }).catch(() => report(where.current, 'sans effet', '« Tous les exercices » ne montre pas la suite'));
    await rows([...top, ...rest], size);
    await check(page, `${where.current} · tous · ${size} px`);
    await page.screenshot({ path: `${OUT}/sport-progression-${size}.png`, fullPage: true });
    // Progrès, baisse et « on ne conclut pas » se distinguent par la couleur.
    const [up, down, mixed, stable] = await Promise.all(['+2 rép.', '−2 rép.', '+6,5 kg · −2 rép.', 'stable'].map(color));
    if (up === down || up === stable || down === stable || mixed !== stable) report(where.current, 'couleurs', `progrès ${up}, baisse ${down}, mitigé ${mixed}, stable ${stable}`);
    await button('Les plus fréquents').click();
    await page.waitForTimeout(300);
    if (await visible('Dips').count()) report(where.current, 'sans effet', '« Les plus fréquents » ne replie pas la liste');
  }
  // Lot 33 : un toucher ouvre le détail (record, courbe, prévu et fait), sur la même période.
  const openExercise = async (name) => {
    where.current = `lot 33 · ${name}`;
    await page.getByRole('button', { name: new RegExp(`^${name}.* : .+\\. Voir le détail$`) }).filter({ visible: true }).click();
    await visible('RECORD').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'sans effet', 'toucher la ligne n’ouvre pas le détail'));
    await page.waitForTimeout(400);
  };
  const expectAll = async (texts) => {
    for (const [text, n] of texts) if ((await visible(text).count()) !== n) report(where.current, 'détail', `« ${text} » attendu ${n} fois, trouvé ${await visible(text).count()} fois`);
  };
  const back = async () => {
    await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
    await visible('PROGRESSION').waitFor({ timeout: 15_000 });
  };
  for (const [size, vp] of [['390', VIEWPORTS.maquette], ['360', VIEWPORTS.petit]]) {
    await page.setViewportSize(vp);
    await openExercise('Tirage vertical');
    // Le modèle demande maintenant 5 × 12 : le prévu des séances faites reste 4 × 10 ; la plus ancienne n'en a pas.
    await expectAll([['30 derniers jours', 1], ['10 rép. à 39 kg', 1], ['VOLUME PAR SÉANCE', 1], ['Prévu : 4 × 10 à 39 kg', 2], ['Fait : 4 × 8 à 39 kg', 1], ['Fait : 4 × 10 à 39 kg', 1]]);
    if (!(await page.getByText(/^Prévu inconnu pour certaines séances/).filter({ visible: true }).count())) report(where.current, 'texte absent', 'rien ne dit pourquoi la plus ancienne séance n’a pas de prévu');
    const chart = page.getByLabel(/^Volume par séance : 1.248 kg au début, 1.560 kg à la fin/).filter({ visible: true });
    const box = (await chart.count()) ? await chart.boundingBox() : null;
    if (!box || box.y + box.height > vp.height) report(where.current, 'courbe', `courbe absente ou hors du premier écran en ${size} px (${JSON.stringify(box)})`);
    await check(page, `${where.current} · ${size} px`);
    await page.screenshot({ path: `${OUT}/sport-exercice-${size}.png`, fullPage: true });
    await back();
    await openExercise('Développé incliné');
    await expectAll([['8 rép. à 44 kg', 1], ['Prévu : 4 × 8 à 44 kg', 2]]);
    await check(page, `${where.current} · ${size} px`);
    await back();
  }
  for (const [name, record, title] of [['Pompes', '15 rép.', 'RÉPÉTITIONS PAR SÉANCE'], ['Gainage', '1 min', 'DURÉE PAR SÉANCE'], ['Course', '6 km', 'DISTANCE PAR SÉANCE']]) {
    await openExercise(name);
    await expectAll([[title, 1]]);
    if (!(await visible(record).count())) report(where.current, 'record', `« ${record} » absent`);
    await check(page, where.current);
    await back();
  }
  // Exercice inconnu (lien ancien) : un texte, pas un écran vide.
  where.current = 'lot 33 · exercice inconnu';
  await page.goto(`${BASE}/analyse-exercice?exercice=inconnu`);
  await visible('Cet exercice n’a pas encore de séance finie.').waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'texte absent', 'exercice inconnu : phrase absente'));
  await check(page, where.current);
  await context.close();
}
