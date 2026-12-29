import { together } from '../lanceur.mjs';
import { BASE, MORNING, OUT, VIEWPORTS, btn, check, numberIs, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 58b, à 360 et 393 px : banc pris, on passe à un autre exercice en deux touchers, appli fermée entre les deux, choix
 * pendant le repos sans l'arrêter, retour au premier exercice pas fini, « Finir maintenant » et « 1 sur 5 » partout, « Reprendre ».
 */
export async function changerPass(browser) {
  await together([{ width: 360, height: 640 }, VIEWPORTS.telephone].map(async (viewport) => {
    const context = await browser.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const where = { current: '' };
    const step = (t) => (where.current = `Changer d’exercice · ${viewport.width} px · ${t}`);
    step('chargement');
    watchConsole(page, where);
    let clock = new Date(MORNING).getTime();
    const later = async (sec) => {
      clock += sec * 1000;
      await page.clock.setFixedTime(new Date(clock));
      await page.waitForTimeout(400);
    };
    const shot = (name) => page.screenshot({ path: `${OUT}/changer-${viewport.width}-${name}.png` });
    /** Attend un texte visible : l'écran précédent, gardé derrière, peut avoir le même. */
    const see = (text, what) => page.getByText(text, { exact: true }).filter({ visible: true }).last().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${text} » absent ${what}`));
    const gone = async (loc, what) => {
      if (await loc.filter({ visible: true }).count()) report(where.current, 'élément en trop', what);
    };
    const validate = btn(page, 'Valider la série');
    const skip = btn(page, 'Passer le repos');
    const options = () => btn(page, 'Options de la séance').click();
    const note = async () => {
      await later(5);
      await validate.click();
      await skip.waitFor({ timeout: 15_000 });
    };
    await later(0);
    await page.goto(`${BASE}/?seed=programme-regle`);
    await waitReady(page);
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Commencer Pull A').click({ timeout: 60_000 });
    await validate.waitFor({ timeout: 30_000 });

    step('rien de noté');
    await options();
    await btn(page, 'Modifier la séance').waitFor({ timeout: 10_000 });
    await gone(page.getByRole('button', { name: 'Finir maintenant' }), '« Finir maintenant » proposé alors que rien n’est noté');
    await page.waitForTimeout(500); // le panneau finit de monter, sinon la touche ne le ferme pas
    await page.keyboard.press('Escape');
    await btn(page, 'Modifier la séance').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {});

    step('Tu fais quoi');
    await note();
    await skip.click();
    await btn(page, 'Ensuite : Rowing barre. Changer d’exercice').click();
    await see('Tu fais quoi ?', 'dans le panneau');
    await page.waitForTimeout(500);
    if (!(await page.getByLabel('Tractions, en cours, 1 sur 4', { exact: true }).count())) report(where.current, 'repère absent', 'tractions n’est pas montré « 1 sur 4 »');
    await check(page, where.current);
    await shot('panneau');
    await page.getByRole('button', { name: /^Passer à Rowing barre, / }).filter({ visible: true }).last().click();
    await see('Exercice 2 sur 5, série 1 sur 4', 'après deux touchers');
    await btn(page, 'Ensuite : Tractions, reste 3. Changer d’exercice').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'suite', '« Ensuite » n’annonce pas les tractions laissées en route'));
    await page.waitForTimeout(400);
    await check(page, `${where.current} · après`);
    await shot('laisse');

    step('appli fermée');
    await note();
    await skip.click();
    // L'arrêt du repos est enregistré avant de quitter la page (tests/e2e/base.mjs ; vu 1 fois sur 21 au lot 57c).
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Reprendre Pull A').click({ timeout: 60_000 });
    await see('Exercice 2 sur 5, série 2 sur 4', 'à la reprise');

    step('au repos');
    await note();
    await later(20);
    await btn(page, 'Voir tous les exercices à venir').click();
    await btn(page, 'Passer à Tractions, reste 3').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    await check(page, where.current);
    await shot('repos');
    await btn(page, 'Passer à Tractions, reste 3').click();
    await see('Série 2 sur 4, tractions', 'au repos, après le choix');
    if (!(await skip.count())) report(where.current, 'repos arrêté', 'changer d’exercice arrête le repos');
    // La correction porte toujours sur la dernière série notée, pas sur l'exercice annoncé.
    if (!(await page.getByRole('button', { name: /^Corriger la série 2 de Rowing barre, / }).filter({ visible: true }).count())) report(where.current, 'correction', 'la correction ne porte plus sur le rowing barre');
    await skip.click();
    await see('Exercice 1 sur 5, série 2 sur 4', 'après le repos');
    await numberIs(page, where, 'Répétitions', '8', 'de retour aux tractions');

    step('retour au premier pas fini');
    await btn(page, 'Ensuite : Rowing barre, reste 2. Changer d’exercice').click();
    await page.waitForTimeout(500);
    await btn(page, 'Passer à Rowing barre, reste 2').click();
    await note();
    await skip.click();
    await note();
    await see('Série 2 sur 4, tractions', 'une fois le rowing fini');

    step('finir maintenant');
    await options();
    await btn(page, 'Finir maintenant').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(500);
    await check(page, `${where.current} · menu`);
    await shot('menu');
    await btn(page, 'Finir maintenant').click();
    await see(/^Arrêtée à \d+ séries? sur 17/, 'à la fin');
    await gone(page.locator('[data-pose="win"]'), 'une séance pas finie est fêtée, bras levés');
    await page.waitForTimeout(400);
    await check(page, where.current);
    await shot('fin');

    step('reprendre');
    await btn(page, 'Reprendre la séance').click();
    await see('Exercice 1 sur 5, série 2 sur 4', 'après « Reprendre »');
    await note();
    // Repos fini sous les yeux (90 s) : la séance reprise continue, sans repasser par la fin.
    await later(91);
    await validate.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'fin affichée', 'à la fin du repos, la séance reprise ne revient pas à la série'));
    await options();
    await btn(page, 'Finir maintenant').click();
    await see(/^Arrêtée à \d+ séries? sur 17/, 'finie de nouveau');
    await btn(page, 'Terminer').click();

    step('Séances');
    await btn(page, /^Séance arrêtée/, false).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'ligne absente', '« Séance arrêtée » absent dans Séances'));
    await btn(page, 'Reprendre la séance').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'bouton absent', '« Reprendre la séance » absent dans Séances'));
    await see(/^Arrêtée à \d+ séries? sur 17/, 'dans Séances');
    await check(page, where.current);
    await shot('seances');
    await btn(page, 'Reprendre la séance').click();
    await see('Exercice 1 sur 5, série 3 sur 4', 'reprise depuis Séances');
    await page.goto(`${BASE}/historique`);
    step('Historique');
    await btn(page, /^Mercredi 25 novembre, Pull A, 1 sur 5/, false).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'séance', '« Pull A, 1 sur 5 » absent de l’Historique'));
    await check(page, where.current);
    await shot('historique');
    await page.getByRole('button', { name: /Pull A, 1 sur 5/ }).filter({ visible: true }).first().click();
    await btn(page, 'Options de la séance faite').waitFor({ timeout: 10_000 });
    await btn(page, 'Reprendre la séance').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'bouton absent', '« Reprendre la séance » absent d’une séance arrêtée aujourd’hui'));
    await page.waitForTimeout(400);
    await check(page, `${where.current} · séance`);
    await shot('historique-seance');
    await page.goto(`${BASE}/`);
    step('Aujourd’hui');
    await see('1 sur 5', 'dans Aujourd’hui');
    await check(page, where.current);
    await shot('aujourdhui');
    await context.close();
  }));
}
