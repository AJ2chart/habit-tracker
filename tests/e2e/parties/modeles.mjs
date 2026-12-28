import { together } from '../lanceur.mjs';
import { BASE, MORNING, OUT, VIEWPORTS, btn, check, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 29 : écran Modèles rangé par programme, en 390 et 360 px. Sans programme : « Mes modèles » et « + Nouveau modèle » ;
 * puis 9 modèles (6 du programme en cours, 3 à soi) qui tiennent sur un écran ; puis un programme à venir, rangé entre les deux.
 */
export async function modelesPass(browser) {
  const exercises = ['Développé couché', 'Développé incliné haltères', 'Élévations latérales', 'Extensions triceps'].map((nom) => ({ nom, mode: 'reps', series: 3, reps: 10, repos: 60 }));
  const program = (nom, names) =>
    JSON.stringify({ version: 1, nom, semaines: 2, modeles: names.map((n, i) => ({ id: `m${i}`, nom: n, exercices: exercises })), seances: names.map((_, i) => ({ semaine: 1, jour: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][i], modele: `m${i}` })) });
  const ppl = ['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B'];
  const own = ['Full body', 'Mobilité', 'Gainage court'];
  await together(
    ['maquette', 'petit'].map(async (vp) => {
      const size = VIEWPORTS[vp];
      const context = await browser.newContext({ viewport: size, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
      const page = await context.newPage();
      const where = { current: `Modèles · ${size.width} px` };
      watchConsole(page, where);
      const add = btn(page, '+ Nouveau modèle');
      const text = (t) => page.getByText(t, { exact: true }).filter({ visible: true });
      /** Titres des groupes et modèles, de haut en bas ; la liste entière doit correspondre. */
      const expectList = async (want) => {
        await page.goto(`${BASE}/modeles`);
        await add.waitFor({ timeout: 60_000 });
        const got = [];
        for (const t of ['PPL HIVER', 'FORCE', 'MES MODÈLES']) for (const l of await text(t).all()) got.push([t, (await l.boundingBox()).y]);
        for (const l of await page.getByRole('button', { name: /^Modifier le modèle |^\+ Nouveau modèle$/ }).filter({ visible: true }).all())
          got.push([((await l.getAttribute('aria-label')) ?? '+').replace('Modifier le modèle ', ''), (await l.boundingBox()).y]);
        const names = got.sort((a, b) => a[1] - b[1]).map((x) => x[0]);
        if (names.join(' | ') !== want.join(' | ')) report(where.current, 'ordre', `« ${names.join(' | ')} » au lieu de « ${want.join(' | ')} »`);
        if (await page.getByText(/^Un modèle se lie/).count()) report(where.current, 'texte en trop', '« Un modèle se lie à un bloc Séance… » encore affiché');
        await check(page, where.current);
      };
      const importPlan = async (json, back) => {
        await page.goto(`${BASE}/import-programme`);
        await page.getByLabel('Texte du programme').fill(json, { timeout: 60_000 });
        await btn(page, 'Vérifier').click();
        if (back) await btn(page, 'Semaine précédente').click(); // commencé lundi : programme en cours
        await btn(page, /^Importer \d+ séances?$/, false).click();
        await btn(page, /^Options du programme /, false).waitFor({ timeout: 60_000 });
      };

      await page.clock.setFixedTime(new Date(MORNING));
      await page.goto(`${BASE}/?seed=empty`);
      await waitReady(page);
      where.current = `Modèles · ${size.width} px · sans programme`;
      await expectList(['MES MODÈLES', '+']);
      await page.screenshot({ path: `${OUT}/modeles-${size.width}-vide.png` });

      where.current = `Modèles · ${size.width} px · 9 modèles`;
      await importPlan(program('PPL hiver', ppl), true);
      for (const name of own) {
        await page.goto(`${BASE}/modeles`);
        await add.click();
        await page.getByLabel('Nom du modèle').filter({ visible: true }).fill(name);
        await page.getByRole('button', { name: /^Ajouter Développé couché, / }).filter({ visible: true }).last().click();
        await btn(page, 'Enregistrer le modèle').click();
        await btn(page, `Modifier le modèle ${name}`).waitFor({ timeout: 30_000 });
      }
      await expectList(['PPL HIVER', ...ppl, 'MES MODÈLES', ...own, '+']);
      // 9 modèles sur un écran, sans défiler ; 48 px gardés pour la barre d'état et la barre du bas du téléphone.
      const last = await btn(page, `Modifier le modèle ${own.at(-1)}`).boundingBox();
      if (last.y + last.height > size.height - 48) report(where.current, 'écran trop long', `le 9e modèle finit à ${Math.round(last.y + last.height)} px (écran de ${size.height} px)`);
      // Exercices sur une seule ligne, sans séries ni charges.
      const line = text('Développé couché · Développé incliné haltères · Élévations latérales · Extensions triceps').first();
      const h = (await line.boundingBox().catch(() => null))?.height;
      if (!h || h > 22) report(where.current, 'ligne d’exercices', `exercices absents ou sur plusieurs lignes (${h} px)`);
      await page.screenshot({ path: `${OUT}/modeles-${size.width}-9.png` });

      where.current = `Modèles · ${size.width} px · programme à venir`;
      await importPlan(program('Force', ['Force A']), false);
      await expectList(['PPL HIVER', ...ppl, 'FORCE', 'Force A', 'MES MODÈLES', ...own, '+']);
      await btn(page, 'Modifier le modèle Pull A').click();
      await page.getByLabel('Nom du modèle').filter({ visible: true }).waitFor({ timeout: 30_000 });
      if ((await page.getByLabel('Nom du modèle').filter({ visible: true }).inputValue()) !== 'Pull A') report(where.current, 'mauvais modèle', 'toucher « Pull A » n’ouvre pas ce modèle');
      await context.close();
    }),
  );
}
