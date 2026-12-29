import { readdirSync } from 'node:fs';
import { BASE, EVENING, VIEWPORTS, gotoToday, report, waitReady, watchConsole } from '../outils.mjs';

/** Toutes les adresses de l'appli, lues dans src/app : un nouvel écran est ouvert sans rien ajouter ici. */
const ROUTES = readdirSync('src/app', { recursive: true })
  .map(String)
  .filter((f) => f.endsWith('.tsx') && !/(^|\/)[_+]/.test(f))
  .map((f) => `/${f.replace(/\.tsx$/, '').replace(/\([^)]+\)\//g, '').replace(/(^|\/)index$/, '')}`)
  .sort();

// ——— Lot 66b1 : chaque écran s'ouvre, sans erreur ni page blanche. Joué à chaque contrôle, même partiel ———
export async function tourPass(browser) {
  if (ROUTES.length < 35) report('tour', 'écrans introuvables', `${ROUTES.length} adresses lues dans src/app`);
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'tour · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(EVENING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  for (const route of ROUTES) {
    where.current = `tour · ${route}`;
    await page.goto(`${BASE}${route}`);
    // Un écran ouvert affiche au moins un texte et un bouton (retour, onglets) ; planté, il reste vide.
    const shown = await page
      .waitForFunction(() => {
        const visible = (e) => e.checkVisibility();
        return document.body.innerText.trim().length > 2 && [...document.querySelectorAll('[role=button], [role=tab], a, button')].some(visible);
      }, null, { timeout: 20_000 })
      .then(() => true, () => false);
    if (!shown) report(where.current, 'écran vide', 'rien ne s’affiche');
    if (await page.getByText(/Unmatched Route|This screen doesn.t exist|Something went wrong/i).count()) report(where.current, 'écran introuvable', 'page d’erreur à la place de l’écran');
    await page.waitForTimeout(400); // une erreur d'affichage arrive juste après le premier rendu
  }
  await context.close();
}
