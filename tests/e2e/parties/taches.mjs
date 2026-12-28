import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, check, closePanel, editTask, longPress, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 53 : les tâches en retard en haut de la même liste, « (9 j) » en rouge après le titre. Un appui coche (jamais deux
 * tâches d'un double appui), l'appui long ouvre le menu ; reporter ne remet pas le compteur à zéro ; une activité ratée
 * hier revient en une seule copie, et hier garde son « ! ».
 */
export async function tachesPass(browser) {
  await together(['telephone', 'petit'].map(async (vp) => {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (s) => (where.current = `Tâches en retard · ${VIEWPORTS[vp].width} px · ${s}`);
    step('chargement');
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const wait = (loc, what) => loc.first().waitFor({ timeout: 20_000 }).catch(() => report(where.current, 'absent', what));
    const gone = (loc, what) => loc.first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'en trop', what));
    const rows = button(/, sans horaire\. (Cocher|Ouvrir)$/);
    const names = () => rows.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').replace(/, sans horaire.*$/, '')));
    /** Liste attendue, une fois l'écran à jour. */
    const listIs = async (wanted, what, sorted = false) => {
      let got = [];
      for (let i = 0; i < 60; i++) {
        got = await names();
        if (sorted) got.sort();
        if (got.join('|') === wanted.join('|')) return;
        await page.waitForTimeout(150);
      }
      report(where.current, 'liste des tâches', `${what} : ${got.join(' / ')} (attendu : ${wanted.join(' / ')})`);
    };
    const shot = async (name) => {
      await page.waitForTimeout(400);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/taches-${name}-${VIEWPORTS[vp].width}.png`, fullPage: true });
    };
    const load = async (time, seed = '') => {
      await page.clock.setFixedTime(new Date(`${time}:00+01:00`));
      await page.goto(`${BASE}/${seed}`);
      if (seed) await waitReady(page);
      await button('Écrire une note').waitFor({ timeout: 120_000 });
    };
    const [GARAGE, ASSURANCE, CANTINE] = ['Ranger le garage, 9 jours de retard', 'Appeler l’assurance habitation pour le dégât des eaux, 4 jours de retard', 'Payer la cantine, 1 jour de retard'];
    const LOOSE = ['Acheter des piles', 'Répondre à Paul', 'Prendre rendez-vous chez le garagiste'];

    step('retards en haut');
    await load('2026-11-25T17:20', '?seed=retards');
    await listIs([GARAGE, ASSURANCE, CANTINE, ...LOOSE], 'à l’ouverture');
    const reds = await rows.evaluateAll((els) => els.map((e) => e.firstElementChild.firstElementChild).filter(Boolean).map((e) => ({ text: e.textContent.trim(), color: getComputedStyle(e).color, lines: e.getClientRects().length })));
    if (reds.map((x) => x.text).join('|') !== '(9\u00a0j)|(4\u00a0j)|(1\u00a0j)') report(where.current, 'retards affichés', reds.map((x) => x.text).join(' / '));
    if (new Set(reds.map((x) => x.color)).size !== 3) report(where.current, 'rouge', `trois niveaux attendus : ${reds.map((x) => x.color).join(' / ')}`);
    if (reds.some((x) => x.lines > 1)) report(where.current, 'retard coupé', 'un retard passe sur deux lignes');
    if (await page.getByText('Prioritaire', { exact: true }).count()) report(where.current, 'titre en trop', '« Prioritaire »');
    await shot('liste');

    step('titre du ciel');
    await btn(page, /^Travail, .*Cocher$/, false).click();
    await wait(page.getByRole('heading', { name: 'Ranger le garage' }), 'la tâche la plus en retard, à la place de « Temps libre »');
    await wait(page.getByText('9\u00a0j de retard. TSSR à 18:30', { exact: true }), 'son retard et la suite');
    await shot('ciel');

    step('double appui');
    await rows.first().dblclick();
    await page.waitForTimeout(900);
    const left = await names();
    // Deux appuis sur la même ligne s'annulent ; s'ils touchent deux tâches, la seconde ne bouge pas.
    if (left.length < 5 || left[0] !== GARAGE && left[0] !== ASSURANCE) report(where.current, 'double appui', left.join(' / '));
    if (left[0] !== GARAGE) {
      await button('1 faite').click();
      await button('Ranger le garage, sans horaire. Décocher').click();
    }
    await listIs([GARAGE, ASSURANCE, CANTINE, ...LOOSE], 'après deux appuis');

    step('cocher en touchant la ligne');
    await page.waitForTimeout(500);
    await button(`${GARAGE}, sans horaire. Cocher`).click();
    await listIs([ASSURANCE, CANTINE, ...LOOSE], 'une fois cochée');
    if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'fiche ouverte', 'toucher une tâche a ouvert sa fiche');
    await button('1 faite').click();
    await wait(button('Ranger le garage, sans horaire. Décocher'), 'tâche faite, sans son retard');
    await shot('faite');

    step('reporter');
    await longPress(page, button(`${ASSURANCE}, sans horaire. Cocher`));
    await btn(page, /^Demain : Appeler/, false).click();
    await listIs([CANTINE, ...LOOSE], 'une fois reportée');
    await button('Jour suivant').click();
    await listIs([ASSURANCE.split(',')[0], 'Trier les photos'], 'demain, sans retard affiché', true);
    await load('2026-11-26T17:20');
    await listIs(['Trier les photos, 7 jours de retard', ASSURANCE.replace('4', '5'), LOOSE[1] + ', 3 jours de retard', CANTINE.replace('1 jour', '2 jours'), 'TSSR, 1 jour de retard', LOOSE[0], LOOSE[2]], 'le lendemain, comptés depuis le départ');
    await shot('lendemain');

    step('ratée hier, une seule copie');
    await load('2026-11-25T17:20', '?seed=retards');
    await listIs([GARAGE, ASSURANCE, CANTINE, ...LOOSE], 'données reprises');
    await load('2026-11-25T17:25');
    await listIs([GARAGE, ASSURANCE, CANTINE, ...LOOSE], 'appli rouverte');
    await editTask(page, button(`${CANTINE}, sans horaire. Cocher`));
    if (!(await page.getByText('Avant midi', { exact: true }).count()) && !(await page.locator('textarea').evaluateAll((els) => els.some((e) => e.value === 'Avant midi')))) report(where.current, 'description', 'la copie a perdu sa description');
    await page.keyboard.press('Escape');
    await gone(page.getByLabel('Titre du bloc'), 'fiche refermée');
    await button('Jour précédent').click();
    const missed = button('Payer la cantine, 18:00 à 18:15, pas fait. Cocher');
    await wait(missed, 'la veille garde son « ! »');
    await wait(button(/^Dentiste, 14:00 à 15:00, pas fait/), 'rendez-vous raté, resté à sa place');
    await shot('veille');
    // Cochée après coup la veille : sa copie disparaît ; décochée, elle revient.
    await missed.click();
    await wait(button('Payer la cantine, 18:00 à 18:15, fait. Décocher'), 'cochée la veille');
    await page.getByRole('button', { name: "Revenir à aujourd'hui" }).click();
    await listIs([GARAGE, ASSURANCE, ...LOOSE], 'faite hier, plus rien à faire');
    await button('Jour précédent').click();
    await button('Payer la cantine, 18:00 à 18:15, fait. Décocher').click();
    await wait(missed, 'décochée la veille');
    await page.getByRole('button', { name: "Revenir à aujourd'hui" }).click();
    await listIs([GARAGE, ASSURANCE, CANTINE, ...LOOSE], 'la copie revient');
    await longPress(page, button(`${CANTINE}, sans horaire. Cocher`));
    await wait(button('Supprimer : Payer la cantine'), 'menu de la copie');
    await shot('menu');
    await closePanel(page, 'Supprimer : Payer la cantine');
    await context.close();
  }));
}
