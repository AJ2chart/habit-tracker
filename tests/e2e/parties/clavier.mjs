import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, habitName, openNewHabitFull, openTile, report, taskField, waitReady, watchConsole } from '../outils.mjs';

// ——— Lot 16c : clavier sur Aujourd'hui (« Ajouter une tâche », note du journal, saisie du check-in) ———
/**
 * Le web n'a pas de clavier à l'écran : on le simule en retirant 45 % de la hauteur de la fenêtre, puis on donne le
 * focus au champ (ce que fait le défilement natif de Screen sur Android). Le champ doit alors tenir entièrement dans la
 * partie visible : il vit dans la zone qui défile, pas dans un bandeau fixe ni derrière un autre élément.
 */
export async function clavierPass(browser) {
  const full = VIEWPORTS.petit;
  const kb = { width: full.width, height: Math.round(full.height * 0.55) };
  const visibleIn = async (loc) => {
    const box = await loc.boundingBox();
    // 2 px de tolérance : le navigateur s'arrête au ras du champ (bilan, lot 47) ; sur Android, l'appli laisse 16 px.
    return box && box.y >= 0 && box.y + box.height <= kb.height + 2;
  };
  const cases = [
    ['Ajouter une tâche', '2026-11-25T09:42:00', null, (page) => taskField(page)],
    ['note du journal', '2026-11-25T20:10:00', 'Journal', async (page) => page.getByLabel('Ce soir : note', { exact: true })],
    ['saisie du check-in', '2026-11-25T05:52:00', 'Check-in', async (page) => page.getByRole('button', { name: /^Lever, heure / }).and(page.locator('[aria-selected="true"]'))],
    // Lot 45a2 : champ qui apparaît sous un échec.
    ['nouvelle cause', '2026-11-25T20:10:00', 'Journal', async (page) => {
      await page.getByRole('button', { name: / : ajouter une cause$/ }).filter({ visible: true }).last().click();
      return page.getByLabel('Nouvelle cause', { exact: true });
    }],
    // Lot 57e2 : dernier champ d'un exercice en intervalles, dans une séance qu'on crée.
    ['retour au calme d’un exercice en intervalles', '2026-11-25T09:42:00', null, async (page) => {
      await page.goto(`${BASE}/ma-seance`);
      await btn(page, /^Cardio, /, false).click({ timeout: 60_000 });
      await page.getByLabel('Chercher ou créer un exercice').filter({ visible: true }).fill('Côtes');
      await btn(page, 'Créer « Côtes »').click();
      await btn(page, 'Ajouter 1 exercice').click();
      await page.getByRole('tab', { name: 'Intervalles' }).filter({ visible: true }).click();
      return page.getByLabel('Retour au calme de Côtes', { exact: true });
    }],
    // Lot 57a : dernier champ d'un exercice déplié ; « Enregistrer » reste au-dessus du clavier.
    ['note d’un exercice', '2026-11-25T09:42:00', null, async (page) => {
      await page.goto(`${BASE}/?seed=programme-regle`);
      await waitReady(page);
      await page.goto(`${BASE}/seances`);
      await page.getByRole('button', { name: 'Programme, semaine 3 sur 4' }).filter({ visible: true }).click({ timeout: 60_000 });
      await page.getByRole('button', { name: /^Pull A, Mercredi/ }).filter({ visible: true }).click();
      await page.getByRole('button', { name: /^Gainage, / }).filter({ visible: true }).click();
      return page.getByLabel('Note pour Gainage', { exact: true });
    }],
    // Lot 58a : les répétitions sur place ; « Valider la série » reste au-dessus du clavier.
    ['répétitions de la série en cours', '2026-11-25T09:42:00', null, async (page) => {
      await page.goto(`${BASE}/?seed=programme-regle`);
      await waitReady(page);
      await page.goto(`${BASE}/seances`);
      await btn(page, 'Commencer Pull A').click({ timeout: 60_000 });
      return page.getByLabel('Répétitions', { exact: true });
    }],
    // Dernier champ du bilan, dans sa feuille (onglet Semaine), ouverte comme depuis Aujourd'hui.
    ['bilan de la semaine', '2026-11-25T20:10:00', null, async (page) => {
      await page.goto(`${BASE}/semaine?bilan=1&t=1`);
      return page.getByLabel('Que changes-tu la semaine prochaine ?', { exact: true });
    }],
    // Lot 63b : le champ de « À caler », entre l'image et les jours ; « Ajouter » reste au-dessus du clavier.
    ['tâche de la semaine', '2026-11-25T20:10:00', null, async (page) => {
      await page.goto(`${BASE}/semaine`);
      await btn(page, 'Ajouter une tâche de la semaine').click({ timeout: 60_000 });
      return page.getByLabel('Nouvelle tâche de la semaine', { exact: true });
    }],
    // Lot 24 : fiche ouverte par le « + » des habitudes, par-dessus le journal ; le champ et « Ajouter » restent au-dessus du clavier.
    ['Nouvelle habitude', '2026-11-25T20:10:00', 'Journal', async (page) => {
      await openNewHabitFull(page);
      return habitName(page);
    }],
    // Lot 56b : les derniers champs de la fiche, « Démarrer petit » allumé.
    ['Allure d’une habitude', '2026-11-25T20:10:00', null, async (page) => {
      await page.goto(`${BASE}/analyse-habitudes`);
      await page.getByRole('button', { name: /^Lecture 20 pages : / }).filter({ visible: true }).click({ timeout: 60_000 });
      await btn(page, 'Gérer Lecture 20 pages').click();
      await btn(page, 'Modifier : Lecture 20 pages').click();
      await page.getByRole('switch', { name: 'Démarrer petit' }).filter({ visible: true }).click();
      return page.getByLabel('Unité', { exact: true });
    }],
  ];
  const one = async ([name, time, open, field]) => {
    const context = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: `clavier · ${name}` };
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(time));
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
    if (open) await openTile(page, open);
    const loc = (await field(page)).filter({ visible: true }).first();
    await loc.waitFor({ timeout: 30_000 });
    await page.setViewportSize(kb);
    await page.waitForTimeout(300);
    await loc.scrollIntoViewIfNeeded();
    await loc.click();
    await loc.focus();
    await page.waitForTimeout(800);
    if (!(await visibleIn(loc))) report(where.current, 'champ sous le clavier', `« ${name} » est caché par le clavier simulé (${kb.height} px visibles, bas du champ à ${(await loc.boundingBox().then((b) => b && b.y + b.height))?.toFixed(1)} px)`);
    if (name === 'Nouvelle habitude' && !(await visibleIn(btn(page, 'Commencer'))))
      report(where.current, 'bouton sous le clavier', `« Commencer » est caché par le clavier simulé (${kb.height} px visibles)`);
    if (name === 'tâche de la semaine' && !(await visibleIn(btn(page, 'Ajouter')))) report(where.current, 'bouton sous le clavier', '« Ajouter » est caché par le clavier simulé');
    // Lot 45a1 : « Enregistrer » reste sous la note, au-dessus du clavier, sans la recouvrir.
    if (name === 'note du journal') {
      const save = page.getByRole('button', { name: 'Enregistrer ce soir', exact: true });
      if (!(await visibleIn(save))) report(where.current, 'bouton sous le clavier', '« Enregistrer » du journal est caché par le clavier simulé');
      const [n, b] = [await loc.boundingBox(), await save.boundingBox()];
      if (n && b && n.y + n.height > b.y) report(where.current, 'note recouverte', `« Enregistrer » recouvre la note de ${Math.round(n.y + n.height - b.y)} px`);
    }
    if (name === 'note d’un exercice') {
      // Rien d'écrit : le bouton propose encore de commencer. Il devient « Enregistrer » dès la première lettre.
      await loc.fill('Coudes serrés');
      await btn(page, 'Enregistrer').waitFor({ timeout: 10_000 });
      const [n, b] = [await loc.boundingBox(), await btn(page, 'Enregistrer').boundingBox()];
      if (!b || b.y + b.height > kb.height + 2) report(where.current, 'bouton sous le clavier', '« Enregistrer » de la séance est caché par le clavier simulé');
      else if (n && n.y + n.height > b.y) report(where.current, 'note recouverte', '« Enregistrer » recouvre la note de l’exercice');
    }
    await page.screenshot({ path: `${OUT}/clavier-${name.replace(/ /g, '-')}.png` });
    await context.close();
  };
  // Cas indépendants (chacun sa page et sa base) : trois à la fois.
  await together([0, 1, 2].map(async (n) => {
    for (let i = n; i < cases.length; i += 3) await one(cases[i]);
  }));
}
