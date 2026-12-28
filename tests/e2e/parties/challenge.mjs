import { BASE, MORNING, OUT, VIEWPORTS, check, expectText, report, waitReady, watchConsole } from '../outils.mjs';

// ——— Lot 45c : bilan de challenge, chacune de ses phrases ———
export async function challengePass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'challenge' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=challenge`);
  await waitReady(page);
  await page.goto(`${BASE}/objectifs`);
  const reviews = {
    'Méditer 5 fois': ['Tu as lâché vers la fin.', 'Ce que tu changes', /^Échec : moins d'une semaine sur deux réussie\. Repars sur 4 fois/, 'Tu manques le mardi : 4 fois sur 4. Bloque un créneau ce jour-là.', 'Les jours manqués, ton énergie est plus basse. Fais-la plus tôt dans la journée.', 'Tes nuits sont plus courtes avant les jours manqués. Fixe une heure de coucher et tiens-la.', "Tu lâches l'habitude après une journée difficile. Fixe une version courte et tiens-la.", '#fatigue revient les jours manqués. Décide maintenant ce que tu fais ces jours-là.', 'Tu as lâché en fin de challenge. Repars sur un challenge plus court et va au bout.'],
    'Lire 5 fois': ['Même rythme du début à la fin.', 'Habitude tenue à 100 %. Continue, sans date de fin.', 'Tes journées sont plus souvent difficiles après un jour manqué. Fais au moins la version courte.'],
    'Marcher 5 fois': ['Tu as fini plus fort que tu n’as commencé.'],
  };
  for (const [name, texts] of Object.entries(reviews)) {
    where.current = `challenge · ${name}`;
    await page.getByRole('button', { name: `Voir le bilan de ${name}`, exact: true }).filter({ visible: true }).click({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Terminé', exact: true }).filter({ visible: true }).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(800); // fin de la montée de la feuille
    for (const t of texts) await expectText(page, where, t, 'du bilan de challenge');
    for (const t of ['Qu’as-tu bien fait ?', 'Qu’aurais-tu pu faire mieux ?']) if (!(await page.getByPlaceholder(t).count())) report(where.current, 'texte absent', `« ${t} » absent du bilan de challenge`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/challenge-${name.split(' ')[0]}.png` });
    await page.getByRole('button', { name: 'Terminé', exact: true }).filter({ visible: true }).click();
    await page.waitForTimeout(600);
  }
  where.current = 'objectif sans habitude';
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await page.goto(`${BASE}/objectifs`);
  await page.getByRole('button', { name: '+ Nouvel objectif', exact: true }).click({ timeout: 60_000 });
  await page.getByText('Avec une de mes habitudes', { exact: true }).click();
  await page.waitForTimeout(400);
  await expectText(page, where, 'Crée d’abord une habitude, dans l’écran Habitudes.', 'de la fiche d’objectif');
  await check(page, where.current);
  await context.close();
}
