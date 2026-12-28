import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, addHabits, check, closeJournal, gotoToday, longPress, openTile, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 45a1 : journal du soir en plein écran. Une habitude passe de ✓ à ✕ à vide, même en deux appuis rapides, sans
 * changer de place ; son état est retrouvé après fermeture de l'appli ; le texte gris de la note suit les échecs et
 * l'humeur ; « Enregistrer » reste en bas de l'écran même quand la liste défile ; un jour passé s'ouvre de même.
 * Lot 45a2 : causes sous une croix (choisie, écrite, réglée, réécrite, retrouvées), et séances pas faites.
 */
export async function journalPass(browser) {
  await together(['telephone', 'petit'].map(async (vp) => {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (t) => (where.current = `journal du soir · ${VIEWPORTS[vp].width} px · ${t}`);
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
    const note = page.getByLabel('Ce soir : note', { exact: true });
    /** Habitudes affichées dans le journal, dans l'ordre : « Lire, échec ». */
    const states = () => page.getByRole('checkbox', { name: /, (fait|échec|pas noté)$/ }).filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const expectStates = async (list) => {
      let read = [];
      for (let i = 0; i < 20 && read.join('|') !== list.join('|'); i++) {
        if (i) await page.waitForTimeout(200);
        read = await states();
      }
      if (read.join('|') !== list.join('|')) report(where.current, 'état des habitudes', `lu « ${read.join(' | ')} », attendu « ${list.join(' | ')} »`);
    };
    const expectPrompt = async (text) => {
      const read = (await note.getAttribute('placeholder'))?.replace(/\u00a0/g, ' ');
      if (read !== text) report(where.current, 'texte gris de la note', `lu « ${read} », attendu « ${text} »`);
      const cut = await note.evaluate((e) => e.scrollHeight - e.clientHeight);
      if (cut > 1) report(where.current, 'texte gris coupé', `« ${text} » dépasse de ${cut} px`);
    };
    const tap = (name) => page.getByRole('checkbox', { name: new RegExp(`^${name}, (fait|échec|pas noté)$`) }).filter({ visible: true }).click();
    const footer = async () => {
      const b = await button('Enregistrer ce soir').boundingBox();
      if (!b || b.y + b.height > VIEWPORTS[vp].height || b.y < VIEWPORTS[vp].height - 100) report(where.current, 'enregistrer hors d’atteinte', `« Enregistrer » à ${Math.round(b?.y ?? -1)} px sur ${VIEWPORTS[vp].height}`);
    };

    await page.clock.setFixedTime(new Date('2026-11-25T21:10:00+01:00'));
    await page.goto(`${BASE}/?seed=empty`);
    await waitReady(page);
    await gotoToday(page);
    step('sans habitude');
    await openTile(page, 'Journal');
    await expectPrompt('Une note sur ta journée…');
    await footer();
    await check(page, where.current);
    await closeJournal(page);
    await openTile(page, 'Journal');
    await addHabits(page, ['Lire', 'NFP', 'Marcher']);

    step('trois états');
    await expectStates(['Lire, pas noté', 'NFP, pas noté', 'Marcher, pas noté']);
    await tap('Lire');
    await expectStates(['Lire, fait', 'NFP, pas noté', 'Marcher, pas noté']);
    await expectPrompt('Une note sur ta journée…');
    // Deux appuis rapides : fait puis échec, sans attendre l'enregistrement.
    await page.getByRole('checkbox', { name: /^NFP, / }).filter({ visible: true }).dblclick();
    await expectStates(['Lire, fait', 'NFP, échec', 'Marcher, pas noté']);
    await expectPrompt('NFP : pourquoi as-tu échoué ?\nQue changes-tu demain ?');
    await button('Humeur bien').click();
    await expectPrompt('NFP : pourquoi as-tu échoué ?\nQue changes-tu demain ?'); // l'échec passe avant l'humeur
    if (await page.getByText(/^échec$/i).filter({ visible: true }).count()) report(where.current, 'texte en trop', 'la croix d’un échec est accompagnée d’un texte');
    if (await page.getByText(/^faite à/).filter({ visible: true }).count()) report(where.current, 'heure en trop', 'une habitude cochée à la main affiche une heure');
    await footer();
    await check(page, where.current);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/journal-${VIEWPORTS[vp].width}.png` });

    // Lot 45a2 : une rangée de causes sous la seule croix ; plusieurs possibles ; la note ne demande plus que demain.
    step('causes');
    /** Causes proposées pour `line`, dans l'ordre, « * » si choisie. */
    const causes = (line) => page.getByRole('button', { name: new RegExp(`^${line}, cause : `) }).filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').split(' : ')[1] + (e.getAttribute('aria-selected') === 'true' ? '*' : '')));
    const expectCauses = async (line, list) => {
      let read = [];
      for (let i = 0; i < 20 && read.join('|') !== list.join('|'); i++) {
        if (i) await page.waitForTimeout(200);
        read = await causes(line);
      }
      if (read.join('|') !== list.join('|')) report(where.current, 'causes', `${line} : lu « ${read.join(' | ')} », attendu « ${list.join(' | ')} »`);
    };
    await expectCauses('NFP', ['téléphone', 'fatigue', 'flemme', 'mal organisé']);
    await expectCauses('Lire', []);
    await button('NFP, cause : téléphone').click();
    await button('NFP, cause : fatigue').click();
    await expectCauses('NFP', ['téléphone*', 'fatigue*', 'flemme', 'mal organisé']);
    await expectPrompt('Que changes-tu demain ?');
    await button('NFP, cause : fatigue').click();
    await button('NFP : ajouter une cause').click();
    const field = page.getByLabel('Nouvelle cause', { exact: true });
    await field.fill('Écran-tard (22 h) + thé');
    await check(page, `${where.current} · écrire`);
    await button('Valider la cause').click();
    await field.waitFor({ state: 'detached', timeout: 10_000 });
    await expectCauses('NFP', ['écran-tard (22 h) + thé*', 'téléphone*', 'fatigue', 'flemme', 'mal organisé']);
    const written = await button('NFP, cause : écran-tard (22 h) + thé').boundingBox();
    if (!written || written.x < 0 || written.x + written.width > VIEWPORTS[vp].width) report(where.current, 'cause écrite cachée', `la cause écrite est à ${Math.round(written?.x ?? -1)} px, hors de l’écran`);
    await button('NFP : ajouter une cause').click(); // un champ vide n'ajoute rien
    await button('Valider la cause').click();
    await expectCauses('NFP', ['écran-tard (22 h) + thé*', 'téléphone*', 'fatigue', 'flemme', 'mal organisé']);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/journal-causes-${VIEWPORTS[vp].width}.png` });
    // Appui long : « Réglée », sans choisir la cause au relâcher ; elle quitte la liste, et la réécrire la ramène.
    step('cause réglée');
    await button('NFP, cause : fatigue').scrollIntoViewIfNeeded();
    await longPress(page, button('NFP, cause : fatigue'));
    await expectCauses('NFP', ['écran-tard (22 h) + thé*', 'téléphone*', 'fatigue', 'flemme', 'mal organisé']);
    await check(page, `${where.current} · menu`);
    await page.screenshot({ path: `${OUT}/journal-reglee-${VIEWPORTS[vp].width}.png` });
    await button('Réglée : fatigue').click();
    await expectCauses('NFP', ['écran-tard (22 h) + thé*', 'téléphone*', 'flemme', 'mal organisé']);
    await button('NFP : ajouter une cause').click();
    await field.fill('FATIGUÉ');
    await field.fill('FATIGUE');
    // Le panneau « Réglée » qui finit de se fermer reprend le focus (piège propre à la version web) : Entrée partirait dedans.
    for (let i = 0; i < 40 && !(await field.evaluate((e) => (e.focus(), document.activeElement === e))); i++) await page.waitForTimeout(100);
    await field.press('Enter');
    await expectCauses('NFP', ['écran-tard (22 h) + thé*', 'téléphone*', 'fatigue*', 'flemme', 'mal organisé']);
    if (await page.getByText('Séance du jour', { exact: true }).filter({ visible: true }).count()) report(where.current, 'titre en trop', '« Séance du jour » affiché sans séance');

    step('état gardé');
    await page.goto(`${BASE}/`); // appli fermée puis rouverte, sans « Enregistrer »
    await button('Écrire une note').first().waitFor({ timeout: 60_000 });
    await openTile(page, 'Journal');
    await expectStates(['Lire, fait', 'NFP, échec', 'Marcher, pas noté']);
    await expectCauses('NFP', ['écran-tard (22 h) + thé*', 'téléphone*', 'fatigue*', 'flemme', 'mal organisé']);
    if ((await button('Humeur bien').getAttribute('aria-selected')) === 'true') report(where.current, 'humeur enregistrée', 'l’humeur est gardée sans « Enregistrer »');
    await tap('NFP');
    await expectStates(['Lire, fait', 'NFP, pas noté', 'Marcher, pas noté']);
    await button('Humeur bof').click();
    await expectPrompt('Qu’aurais-tu pu faire mieux ?');
    await button('Humeur super').click();
    await expectPrompt('Qu’as-tu bien fait ?');

    step('enregistré');
    await button('Enregistrer ce soir').click();
    await page.getByRole('heading', { name: 'Bonne nuit' }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'fin de journée', '« Bonne nuit » absent une fois le journal enregistré'));
    // Lot 51b : ce qui manque, jamais l'humeur.
    const line = await page.getByRole('heading', { name: 'Bonne nuit' }).evaluate((e) => e.previousElementSibling?.textContent);
    if (line !== 'Pas fait\u00a0: Check-in') report(where.current, 'résumé du soir', `lu « ${line} » au-dessus de « Bonne nuit »`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/journal-bonne-nuit-${VIEWPORTS[vp].width}.png` });

    step('jour passé');
    await button('Jour précédent').click();
    await openTile(page, 'Journal');
    await expectStates(['Lire, pas noté', 'NFP, pas noté', 'Marcher, pas noté']);
    await closeJournal(page);

    // Longue liste : « Enregistrer » reste en bas, la note s'atteint en défilant ; noms trop longs remplacés par leur nombre.
    step('longue liste');
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    await button('Écrire une note').first().waitFor({ timeout: 120_000 });
    await openTile(page, 'Journal');
    await footer();
    await note.scrollIntoViewIfNeeded();
    // Un échec a ses causes, l'autre non : seul le second est nommé. Une cause réglée depuis y reste lisible.
    await expectPrompt('Habitude numéro 11 au nom assez long : pourquoi as-tu échoué ?\nQue changes-tu demain ?');
    const settled = page.getByRole('button', { name: /, cause : flemme, réglée$/ }).filter({ visible: true });
    if ((await settled.count()) !== 1) report(where.current, 'cause réglée', `« flemme, réglée » ${await settled.count()} fois (1 attendue : là où elle est choisie)`);
    const [n, b] = [await note.boundingBox(), await button('Enregistrer ce soir').boundingBox()];
    if (n && b && n.y + n.height > b.y) report(where.current, 'note recouverte', 'la note reste sous « Enregistrer » en bas de la liste');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/journal-longue-liste-${VIEWPORTS[vp].width}.png` });

    // Lot 45a2 : séance prévue et pas faite, mêmes états et mêmes causes ; cochée, elle quitte le journal suivant.
    step('séances');
    const session = 'Séance du soir';
    await page.getByText('Séances du jour', { exact: true }).filter({ visible: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séances absentes', '« Séances du jour » absent'));
    await page.getByRole('checkbox', { name: new RegExp(`^${session}, `) }).filter({ visible: true }).dblclick();
    await button(`${session}, cause : téléphone`).click();
    await expectPrompt('Habitude numéro 11 au nom assez long : pourquoi as-tu échoué ?\nQue changes-tu demain ?');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/journal-seances-${VIEWPORTS[vp].width}.png` });
    /** Journal fermé puis rouvert jusqu'à montrer ce qui est enregistré (`ok`), puis appli relancée : rien d'autre ne le garde. */
    const reopen = async (ok) => {
      for (let i = 0; i < 20; i++) {
        await closeJournal(page);
        await openTile(page, 'Journal');
        if (await ok()) break;
        await page.waitForTimeout(500);
      }
      await page.goto(`${BASE}/`);
      await button('Écrire une note').first().waitFor({ timeout: 120_000 });
      await openTile(page, 'Journal');
    };
    await reopen(async () => (await button(`${session}, cause : téléphone`).getAttribute('aria-selected', { timeout: 500 }).catch(() => null)) === 'true');
    if (!(await states()).includes(`${session}, échec`)) report(where.current, 'séance oubliée', `« ${session}, échec » absent après réouverture`);
    if ((await button(`${session}, cause : téléphone`).getAttribute('aria-selected')) !== 'true') report(where.current, 'cause oubliée', 'la cause de la séance n’est pas retrouvée');
    await tap(session); // pas noté
    await tap(session); // fait : la ligne reste sous le doigt
    if (!(await states()).includes(`${session}, fait`)) report(where.current, 'séance cochée', `« ${session}, fait » absent juste après l’appui`);
    await reopen(async () => !(await states()).some((s) => s.startsWith(session)));
    if ((await states()).some((s) => s.startsWith(session))) report(where.current, 'séance faite', `« ${session} » encore dans le journal une fois faite`);
    await context.close();
  }));
}
