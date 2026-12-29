import { together } from '../lanceur.mjs';
import { BASE, MORNING, OUT, VIEWPORTS, btn, check, gotoToday, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 58c, à 360 et 393 px : pas de retex proposé pendant la série tant qu'il n'y en a pas (sauf dans « ··· »), écrit au
 * repos clavier ouvert, chrono visible, repos fini pendant l'écriture, abandon, remplacé, vidé, et retrouvé dès la
 * première série d'une autre séance.
 */
export async function retexPass(browser) {
  await together([{ width: 360, height: 640 }, VIEWPORTS.telephone].map(async (full) => {
    const context = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const where = { current: '' };
    const step = (t) => (where.current = `Retex · ${full.width} px · ${t}`);
    step('chargement');
    watchConsole(page, where);
    let clock = new Date(MORNING).getTime();
    const later = async (sec) => {
      clock += sec * 1000;
      await page.clock.setFixedTime(new Date(clock));
      await page.waitForTimeout(400);
    };
    // Mêmes claviers que « Séance en cours ».
    const kb = { width: full.width, height: full.height === 640 ? 328 : Math.round(full.height * 0.55) };
    const shot = (name) => page.screenshot({ path: `${OUT}/retex-${full.width}-${name}.png` });
    const see = (text, what) => page.getByText(text, { exact: true }).filter({ visible: true }).last().waitFor().catch(() => report(where.current, 'texte absent', `« ${text} » absent ${what}`));
    const gone = async (loc, what) => {
      if (await loc.filter({ visible: true }).count()) report(where.current, 'élément en trop', what);
    };
    const validate = btn(page, 'Valider la série');
    const skip = btn(page, 'Passer le repos');
    const field = page.getByLabel('Une phrase pour la prochaine fois', { exact: true }).filter({ visible: true });
    const save = btn(page, 'Enregistrer');
    const shown = (text) => btn(page, `Ton retex, pour tout l’exercice : ${text}`);
    const note = async () => {
      await later(5);
      await validate.click();
      await skip.waitFor();
    };
    const whole = async (loc, what) => {
      const b = await loc.boundingBox();
      const h = page.viewportSize().height;
      if (!b || b.y < 0 || b.y + b.height > h + 1) report(where.current, 'caché', `${what} hors de l’écran (${b ? `${Math.round(b.y)}→${Math.round(b.y + b.height)}` : 'absent'} pour ${h})`);
    };
    const LONG = 'Coudes serrés, pause en bas, et reste à 62,5 kg tant que la quatrième ne passe pas à huit.';
    await later(0);
    await page.goto(`${BASE}/?seed=programme-regle`);
    await waitReady(page);
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Commencer Pull A').click({ timeout: 60_000 });
    await validate.waitFor({ timeout: 30_000 });

    step('sans retex');
    await gone(page.getByText('Ton retex, pour tout l’exercice'), 'une ligne de retex alors qu’il n’y en a pas');
    await btn(page, 'Options de la séance').click();
    await btn(page, 'Écrire un retex').waitFor();
    await page.waitForTimeout(500);
    await check(page, `${where.current} · menu`);
    await btn(page, 'Écrire un retex').click();
    await field.waitFor();
    await see('Retex, tractions', 'dans l’écriture');
    await btn(page, 'Fermer le retex').click();
    await validate.waitFor().catch(() => report(where.current, 'question en trop', 'fermer sans rien écrire ne revient pas à la série'));

    step('écriture au repos');
    await note();
    await page.waitForTimeout(400);
    await check(page, `${where.current} · repos`);
    await shot('repos');
    await btn(page, 'Retex, tractions').click();
    await field.waitFor();
    if (!(await field.evaluate((e) => document.activeElement === e))) report(where.current, 'clavier', 'le champ du retex n’est pas prêt à écrire');
    if (await save.isEnabled()) report(where.current, 'bouton', '« Enregistrer » est actif sans changement');
    await check(page, where.current);
    await shot('vide');
    await page.setViewportSize(kb);
    await field.pressSequentially(`${LONG} et la suite est coupée`);
    if ((await field.inputValue()).length !== 90) report(where.current, 'longueur', `le retex fait ${(await field.inputValue()).length} caractères au lieu de 90`);
    await field.fill(LONG);
    await page.waitForTimeout(400);
    await whole(save, '« Enregistrer »');
    await whole(field, 'le champ du retex');
    await whole(page.getByText('Retex, tractions', { exact: true }).filter({ visible: true }).last(), 'le nom de l’exercice');
    const cut = await field.evaluate((e) => {
      const page = e.closest('[data-testid]') ?? e.parentElement.parentElement.parentElement.parentElement;
      return [e.scrollHeight - e.clientHeight, page.scrollTop];
    });
    if (cut[0] > 1 || cut[1] > 1) report(where.current, 'texte coupé', `retex de 90 caractères : ${cut[0]} px cachés dans le champ, écran défilé de ${cut[1]} px`);
    await whole(page.getByRole('timer').filter({ visible: true }).last(), 'le chrono');
    await check(page, `${where.current} · clavier`);
    await shot('clavier');

    step('repos fini pendant l’écriture');
    const time = () => page.getByRole('timer').filter({ visible: true }).last().innerText();
    const before = await time();
    await later(20);
    if ((await time()) === before) report(where.current, 'chrono arrêté', `le chrono reste à ${before} pendant l’écriture`);
    await later(71);
    await see('Repos terminé', 'une fois le repos fini');
    if ((await field.inputValue()) !== LONG) report(where.current, 'saisie perdue', 'la fin du repos efface le retex en cours');
    await save.click();
    await page.setViewportSize(full);
    await validate.waitFor().catch(() => report(where.current, 'série absente', 'après l’écriture, on ne revient pas à la série'));
    await see('Retex gardé pour la prochaine fois.', 'après « Enregistrer »');
    await shown(LONG).waitFor().catch(() => report(where.current, 'retex absent', 'le retex n’est pas sous la scène'));
    await page.waitForTimeout(400);
    await check(page, `${where.current} · série`);
    await shot('serie');
    await page.getByText('Retex gardé pour la prochaine fois.').waitFor({ state: 'detached' }).catch(() => report(where.current, 'message', 'le message ne s’efface pas'));
    await btn(page, 'Options de la séance').click();
    await btn(page, 'Modifier la séance').waitFor();
    await gone(page.getByRole('button', { name: 'Écrire un retex' }), '« Écrire un retex » proposé alors qu’il y en a un');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await btn(page, 'Modifier la séance').waitFor({ state: 'detached' });

    step('abandon');
    await shown(LONG).click();
    await field.fill('Autre chose');
    await btn(page, 'Retour').click();
    await btn(page, 'Continuer').waitFor();
    await page.waitForTimeout(500);
    await check(page, where.current);
    await shot('abandon');
    await btn(page, 'Continuer').click();
    await btn(page, 'Continuer').waitFor({ state: 'detached' });
    if ((await field.inputValue()) !== 'Autre chose') report(where.current, 'saisie perdue', '« Continuer » efface le retex en cours');
    await btn(page, 'Fermer le retex').click();
    await btn(page, 'Abandonner').waitFor();
    await page.waitForTimeout(500);
    await btn(page, 'Abandonner').click();
    await shown(LONG).waitFor().catch(() => report(where.current, 'retex changé', '« Abandonner » ne garde pas l’ancien retex'));

    step('exercice suivant annoncé');
    for (let i = 0; i < 3; i++) {
      await note();
      if (i < 2) await skip.click();
    }
    await see('Série 1 sur 4, rowing barre', 'au repos');
    await btn(page, 'Retex, tractions').click();
    await btn(page, 'Effacer le retex').click();
    if (await field.inputValue()) report(where.current, 'croix', 'la croix ne vide pas le champ');
    await field.fill('Pause en bas');
    await save.click();
    await see('Retex gardé pour la prochaine fois.', 'au repos');
    await skip.waitFor().catch(() => report(where.current, 'repos arrêté', 'enregistrer un retex arrête le repos'));
    await check(page, where.current);
    await shot('message');
    await skip.click();
    await see('Exercice 2 sur 5, série 1 sur 4', 'après le repos');
    await gone(page.getByText('Ton retex, pour tout l’exercice'), 'le retex des tractions s’affiche au rowing');
    await btn(page, 'Options de la séance').click();
    await btn(page, 'Finir maintenant').click();
    await see(/^Arrêtée à \d+ séries? sur 17/, 'à la fin');
    await btn(page, 'Terminer').click();

    step('séance suivante');
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Programme, semaine 3 sur 4').click({ timeout: 60_000 });
    await page.getByRole('button', { name: /^Pull A, Samedi 28 novembre/ }).filter({ visible: true }).last().click({ timeout: 60_000 });
    await btn(page, 'Faire maintenant').click();
    await see('Exercice 1 sur 5, série 1 sur 4', 'dans la séance suivante');
    await shown('Pause en bas').waitFor().catch(() => report(where.current, 'retex absent', 'le retex n’est pas retrouvé dès la première série'));
    await check(page, where.current);
    await shot('suivante');

    step('vidé');
    await shown('Pause en bas').click();
    await btn(page, 'Effacer le retex').click();
    await save.click();
    await see('Retex effacé.', 'après l’avoir vidé');
    await gone(page.getByText('Ton retex, pour tout l’exercice'), 'le retex vidé reste affiché');

    step('à la place de la note réglée en préparant');
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    await gotoToday(page);
    await page.getByRole('button', { name: /^Séance course et force, .*Ouvrir$/ }).filter({ visible: true }).last().click();
    await btn(page, 'Commencer la séance').click();
    await validate.waitFor({ timeout: 30_000 });
    await see('Dos droit', 'sans retex');
    await btn(page, 'Options de la séance').click();
    await btn(page, 'Écrire un retex').click();
    await field.fill('Descendre plus bas');
    await save.click();
    await shown('Descendre plus bas').waitFor().catch(() => report(where.current, 'retex absent', 'le retex écrit depuis le menu n’est pas affiché'));
    const both = await page.locator('[role="button"], div').evaluateAll((els) => els.filter((e) => !e.children.length && e.textContent === 'Dos droit' && e.checkVisibility()).map((e) => e.getBoundingClientRect()).filter((r) => r.width && document.elementFromPoint(r.left + 2, r.top + 2)?.textContent === 'Dos droit').length);
    if (both) report(where.current, 'note en trop', 'la note réglée s’affiche en même temps que le retex');
    await check(page, where.current);
    await context.close();
  }));
}
