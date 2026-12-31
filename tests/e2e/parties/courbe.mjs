import { VIEWPORTS, check, openGoals, report } from '../outils.mjs';
import { together } from '../lanceur.mjs';

/** Courbe d'un objectif avec une date (lot 62d2) : les quatre « Dips » et les trois « Épargne » de la maquette 62d, puis les durées extrêmes. */
const PAGES = {
  Sport: [
    [/^Dips en retard, /, 'retard', /À ce rythme : \d+ kg /],
    [/^Dips presque à l’heure, /, 'presque', /À ce rythme : \d+ kg /],
    [/^Dips tout neufs, /, 'neuf', /^Aujourd’hui : 20 kg\. Objectif : 50 kg$/],
    [/^Fentes, /, 'absent', /Objectif : 50 kg$/],
    [/^Dips en trois semaines, /, 'trois-semaines', /Objectif : 32,5 kg/],
  ],
  Finances: [
    [/^Épargne avec prime, /, 'prime', /Objectif : 10 000 €/],
    [/^Épargne, mois raté, /, 'rate', /Objectif : 10 000 €/],
    [/^Épargne en retard, /, 'epargne-retard', /À ce rythme : [\d ]+ € fin /],
    [/^Épargne atteinte, /, 'atteinte', /Objectif : 1 500 €$/],
  ],
  Santé: [[/^Poids en trois ans, /, 'trois-ans', /Objectif : 75 kg/]],
};

async function curves(browser, viewport) {
  const where = { current: `courbe · ${viewport.width}` };
  const { context, page, button, shot, fits } = await openGoals(browser, viewport, 'objectifs-courbe', where);
  for (const [area, list] of Object.entries(PAGES)) {
    await button(area).last().click();
    for (const [row, name, spoken] of list) {
      where.current = `courbe · ${viewport.width} · ${name}`;
      await button(row).click();
      await button('Modifier l’objectif').waitFor({ timeout: 15_000 });
      const curve = page.getByTestId('courbe').filter({ visible: true });
      const said = ((await curve.getAttribute('aria-label')) ?? '').replace(/[\u00a0\u202f]/g, ' ');
      if (!spoken.test(said)) report(where.current, 'lecture d’écran', said);
      if (await page.getByText(/^À ce rythme/).filter({ visible: true }).count()) report(where.current, 'dit deux fois', '« À ce rythme » reste sous la courbe');
      // Le calcul des places compte 8 px par caractère (`goal-curve.ts`) : la vraie police ne doit pas dépasser.
      const texts = await curve.evaluate((e) => [...e.querySelectorAll('*')].filter((x) => !x.children.length && x.textContent).map((x) => { const r = document.createRange(); r.selectNodeContents(x); const b = r.getBoundingClientRect(); return { t: x.textContent, x: b.left, y: b.top, r: b.right, b: b.bottom }; }));
      for (const [i, a] of texts.entries()) {
        if (a.r - a.x > a.t.length * 8) report(where.current, 'texte plus large que prévu', `« ${a.t} » : ${Math.round(a.r - a.x)} px`);
        for (const b of texts.slice(i + 1)) if (a.x < b.r && b.x < a.r && a.y < b.b - 2 && b.y < a.b - 2) report(where.current, 'textes l’un sur l’autre', `« ${a.t} » et « ${b.t} »`);
      }
      if (viewport.width > 400) await fits(`page ${name}`);
      await check(page, where.current);
      await shot(`courbe-${name}`);
      await button('Retour').click();
      await button('Nouvel objectif').first().waitFor({ timeout: 15_000 });
      await button(row).waitFor({ timeout: 15_000 });
    }
  }
  await context.close();
}

export async function courbePass(browser) {
  // 409 px : l'écran du téléphone de l'utilisateur, barres du système comprises.
  await together([{ width: 409, height: 828 }, VIEWPORTS.telephone, VIEWPORTS.petit].map((v) => curves(browser, v)));
}
