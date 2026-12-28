import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, check, closePanel, longPress, report, settledYellow, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 54b : « En retard » dans « Prépare ta journée ». Trois tâches au plus, jamais répétées dans « Tâches » ; toucher la
 * ligne ouvre le panneau, la case coche ; après 3 reports, plus de « Demain » ; le bandeau « Annuler », sans boîte, ne
 * cache aucune ligne ; « C'est parti » sans rien décider garde les tâches ; rien en retard, la partie n'apparaît pas.
 */
export async function enRetardPass(browser) {
  await together(['telephone', 'petit'].map(async (vp) => {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (s) => (where.current = `En retard · ${VIEWPORTS[vp].width} px · ${s}`);
    step('chargement');
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const wait = (loc, what) => loc.first().waitFor({ timeout: 20_000 }).catch(() => report(where.current, 'absent', what));
    const gone = (loc, what) => loc.first().waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => report(where.current, 'en trop', what));
    const close = button('Fermer Prépare ta journée');
    const dialog = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Fermer Prépare ta journée' }) });
    const rows = (action) => dialog.getByRole('button', { name: new RegExp(`, sans horaire\\. ${action}$`) }).filter({ visible: true });
    const names = (loc) => loc.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').replace(/, sans horaire.*$/, '')).join(' | '));
    const [GARAGE, CAVE, ASSURANCE, CANTINE] = ['Ranger le garage, 9 jours de retard', 'Vider la cave, 5 jours de retard', 'Appeler l’assurance habitation pour le dégât des eaux, 4 jours de retard', 'Payer la cantine, 1 jour de retard'];
    const LOOSE = ['Acheter des piles', 'Répondre à Paul', 'Prendre rendez-vous chez le garagiste'];
    const lateRow = (title) => button(`${title}, sans horaire. Choisir quand la faire`);
    /** Les deux listes, une fois l'écran à jour. */
    const listsAre = async (late, tasks, what) => {
      let got = [];
      for (let i = 0; i < 60; i++) {
        got = [await names(rows('Choisir quand la faire')), await names(rows('Cocher'))];
        if (got[0] === late.join(' | ') && got[1] === tasks.join(' | ')) break;
        await page.waitForTimeout(150);
      }
      if (got[0] !== late.join(' | ')) report(where.current, 'En retard', `${what} : ${got[0]} (attendu : ${late.join(' | ')})`);
      if (got[1] !== tasks.join(' | ')) report(where.current, 'Tâches', `${what} : ${got[1]} (attendu : ${tasks.join(' | ')})`);
      const title = await dialog.getByText('En retard', { exact: true }).filter({ visible: true }).count();
      if (title !== (late.length ? 1 : 0)) report(where.current, 'titre « En retard »', `${what} : vu ${title} fois`);
    };
    const shot = async (name) => {
      await page.waitForTimeout(400);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/enretard-${name}-${VIEWPORTS[vp].width}.png` });
    };
    const panelIs = async (row, title, wanted) => {
      await row.first().click();
      await wait(button(`Supprimer : ${title}`), `panneau de « ${title} »`);
      const got = await page.getByRole('button', { name: new RegExp(` : ${title}$`) }).filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').split(' : ')[0]).join());
      if (got !== wanted.join()) report(where.current, 'actions du panneau', `« ${title} » : ${got} (attendu : ${wanted.join()})`);
    };
    /** Le bandeau est sous la page et au-dessus de « C'est parti », sans boîte. */
    const undoIs = async (text) => {
      const undo = button(`Annuler : ${text}`);
      await wait(undo, `bandeau « ${text} »`);
      await gone(button(/^Supprimer : /), 'panneau encore ouvert');
      const [bar, go] = [await undo.boundingBox(), await button('C’est parti').boundingBox()];
      const alert = await dialog.getByRole('alert').filter({ hasText: text }).evaluate((e) => {
        const s = getComputedStyle(e);
        // La zone qui défile s'arrête au-dessus du bandeau : aucune ligne dessous.
        const scroll = [...e.closest('[role=dialog]').querySelectorAll('*')].find((x) => /auto|scroll/.test(getComputedStyle(x).overflowY));
        return { back: s.backgroundColor, border: s.borderTopWidth, top: e.getBoundingClientRect().top, end: scroll?.getBoundingClientRect().bottom };
      });
      if (!bar || !go || bar.y + bar.height > go.y + 1) report(where.current, 'bandeau', 'il recouvre « C’est parti »');
      if (alert.back !== 'rgba(0, 0, 0, 0)' || alert.border !== '0px') report(where.current, 'boîte du bandeau', `${alert.back}, trait ${alert.border}`);
      if (alert.end == null || alert.end > alert.top + 1) report(where.current, 'ligne cachée', `la page finit à ${alert.end}, le bandeau commence à ${alert.top}`);
      return undo;
    };
    const load = async (time, seed = '') => {
      await page.clock.setFixedTime(new Date(`${time}:00+01:00`));
      await page.goto(`${BASE}/${seed}`);
      if (seed) await waitReady(page);
      await button('Écrire une note').waitFor({ timeout: 120_000 });
    };
    const open = async () => {
      await button(/^(Commencer|Continuer) : Prépare ta journée$/).click();
      await wait(close, 'écran ouvert');
    };
    const ALL = ['Aujourd’hui', 'Ce soir', 'Demain', 'Choisir un moment', 'Supprimer'];

    step('quatre en retard');
    await load('2026-11-25T07:50', '?seed=en-retard');
    await open();
    await listsAre([GARAGE, CAVE, ASSURANCE], [CANTINE, ...LOOSE], 'à l’ouverture');
    if (await dialog.getByRole('button', { name: 'Nouvelle tâche' }).filter({ visible: true }).count() !== 1) report(where.current, '« + »', 'un seul attendu, celui de « Tâches »');
    const y = await settledYellow(page, ['C’est parti']);
    if (y.join() !== 'C’est parti') report(where.current, 'bouton jaune', y.join(', '));
    await shot('1-liste');

    step('panneau');
    await panelIs(lateRow(ASSURANCE), 'Appeler l’assurance habitation pour le dégât des eaux', ALL); // reportée 2 fois
    if (await page.getByText(/^Reportée/).filter({ visible: true }).count()) report(where.current, 'phrase en trop', 'deux reports seulement');
    await shot('2-panneau');
    await closePanel(page, 'Supprimer : Appeler l’assurance habitation pour le dégât des eaux');
    await panelIs(lateRow(GARAGE), 'Ranger le garage', ['Aujourd’hui', 'Ce soir', 'Supprimer']);
    await wait(page.getByText('Reportée 3 fois. Tu la fais ou tu la supprimes.', { exact: true }).filter({ visible: true }), 'phrase des 3 reports');
    await shot('3-reportee');
    await closePanel(page, 'Supprimer : Ranger le garage');
    await longPress(page, lateRow(CAVE));
    await wait(button('Aujourd’hui : Vider la cave'), 'même panneau par l’appui long');
    await closePanel(page, 'Supprimer : Vider la cave');

    step('aujourd’hui');
    await lateRow(GARAGE).click();
    await button('Aujourd’hui : Ranger le garage').click();
    let undo = await undoIs('Dans tes tâches du jour');
    await listsAre([CAVE, ASSURANCE, CANTINE], [GARAGE, ...LOOSE], 'gardée pour aujourd’hui');
    await shot('4-aujourdhui');
    await undo.click();
    await listsAre([GARAGE, CAVE, ASSURANCE], [CANTINE, ...LOOSE], 'après « Annuler »');
    await lateRow(GARAGE).click();
    await button('Aujourd’hui : Ranger le garage').click();
    await listsAre([CAVE, ASSURANCE, CANTINE], [GARAGE, ...LOOSE], 'gardée à nouveau');

    step('ce soir');
    await lateRow(CAVE).click();
    await button('Ce soir : Vider la cave').click();
    undo = await undoIs('Déplacé à ce soir, 19:00');
    await wait(dialog.getByRole('button', { name: /^Vider la cave, 19:00 à 20:00/ }), 'dans le planning à 19:00');
    await listsAre([ASSURANCE, CANTINE], [GARAGE, ...LOOSE], 'envoyée à ce soir');
    await undo.click();
    await listsAre([CAVE, ASSURANCE, CANTINE], [GARAGE, ...LOOSE], '« Ce soir » annulé');

    step('demain, puis supprimer');
    await lateRow(CAVE).click();
    await button('Demain : Vider la cave').click();
    await undoIs('Déplacé à demain');
    await listsAre([ASSURANCE, CANTINE], [GARAGE, ...LOOSE], 'repoussée à demain');
    // Une tâche ajoutée pendant que le bandeau est là, clavier ouvert : le champ reste au-dessus du bandeau.
    await page.setViewportSize({ ...VIEWPORTS[vp], height: Math.round(VIEWPORTS[vp].height * 0.6) });
    await dialog.getByRole('button', { name: 'Nouvelle tâche' }).filter({ visible: true }).click();
    const field = dialog.getByLabel('Ajouter une tâche', { exact: true }).filter({ visible: true });
    await field.waitFor({ timeout: 10_000 });
    await field.pressSequentially('Pain');
    const [fb, ub] = [await field.boundingBox(), await dialog.getByRole('alert').filter({ hasText: 'Déplacé à demain' }).boundingBox({ timeout: 2000 }).catch(() => null)];
    if (ub && (fb.y < 0 || fb.y + fb.height > ub.y + 1)) report(where.current, 'champ sous le bandeau', `champ jusqu’à ${fb.y + fb.height}, bandeau à ${ub.y}`);
    await field.fill('');
    await field.evaluate((e) => e.blur());
    await gone(field, 'champ vide quitté');
    await page.setViewportSize(VIEWPORTS[vp]);
    await lateRow(ASSURANCE).click();
    await button('Supprimer : Appeler l’assurance habitation pour le dégât des eaux').click();
    await listsAre([CANTINE], [GARAGE, ...LOOSE], 'supprimée');
    undo = await undoIs('Supprimé');
    await undo.click();
    await listsAre([ASSURANCE, CANTINE], [GARAGE, ...LOOSE], 'revenue');

    step('choisir un moment');
    await lateRow(CANTINE).click();
    await button('Choisir un moment : Payer la cantine').click();
    await wait(page.getByLabel('Titre du bloc'), 'fiche ouverte, avec une heure');
    await shot('5-moment');
    await page.keyboard.press('Escape');
    await gone(page.getByLabel('Titre du bloc'), 'fiche refermée');

    step('c’est parti sans décider');
    await button('C’est parti').click();
    await gone(close, 'écran fermé');
    await wait(button(`${GARAGE}, sans horaire. Cocher`), 'les retards restent en haut des tâches du jour');
    await wait(button(`${CANTINE}, sans horaire. Cocher`), 'la tâche non décidée aussi');
    // Aujourd'hui : le bandeau s'arrête aux onglets, et la règle des 3 reports tient dans l'appui long.
    await longPress(page, button(`${GARAGE}, sans horaire. Cocher`));
    await wait(button('Modifier : Ranger le garage'), 'menu d’Aujourd’hui');
    if (await button(/^(Demain|Choisir un moment) : Ranger le garage$/).count()) report(where.current, 'repoussée encore', 'l’appui long d’Aujourd’hui contourne les 3 reports');
    await button('Supprimer : Ranger le garage').click();
    await wait(button('Annuler : Supprimé'), 'bandeau dans Aujourd’hui');
    await gone(button('Supprimer : Ranger le garage'), 'menu fermé');
    await shot('6-aujourdhui-bandeau');

    step('tout coché');
    await load('2026-11-25T07:50', '?seed=en-retard');
    await open();
    await listsAre([GARAGE, CAVE, ASSURANCE], [CANTINE, ...LOOSE], 'données reprises');
    // La case coche sans ouvrir de panneau ; à la dernière, la partie disparaît.
    for (let i = 0; i < 12 && (await rows('Choisir quand la faire').count()); i++) {
      const title = (await names(rows('Choisir quand la faire').first())).split(',')[0];
      await dialog.getByRole('checkbox', { name: `Marquer ${title} comme fait` }).filter({ visible: true }).click();
      await gone(dialog.getByRole('button', { name: new RegExp(`^${title}, .*Choisir quand la faire$`) }), `« ${title} » cochée`);
      if (await button(/^Supprimer : /).count()) report(where.current, 'panneau ouvert', 'la case a ouvert le panneau');
      await page.waitForTimeout(450); // délai voulu entre deux coches
    }
    await gone(dialog.getByText('En retard', { exact: true }), '« En retard » sans rien en retard');
    await listsAre([], LOOSE, 'plus rien en retard');
    await shot('7-vide');
    await context.close();
  }));
}
