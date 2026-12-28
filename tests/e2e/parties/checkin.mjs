import { BASE, OUT, VIEWPORTS, check, closeCheckIn, openCheckInEdit, report, rowMark, settledYellow, waitReady, watchConsole, yellowButtons } from '../outils.mjs';

/**
 * Lot 37 : check-in oublié. Le matin passé, son icône devient un « ! » cerclé rouge clair (lot 51) et sa ligne ouvre la saisie
 * d'un seul toucher ; un jour passé aussi. Aucun texte en rouge clair, sauf « Pas fait : … » (lot 45c). Pendant une saisie, « Enregistrer » est le seul bouton jaune, puis il revient.
 */
export async function checkInOubliePass(browser) {
  for (const vp of ['maquette', 'petit']) {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    watchConsole(page, where);
    const fold = () => page.getByRole('button', { name: /^Check-in, \d\d:\d\d, pas fait$/ }).filter({ visible: true });
    const nights = () => page.getByRole('button', { name: 'Réveils : 0', exact: true }).filter({ visible: true });
    const line = async () => {
      const m = await rowMark(fold());
      if (m.icon !== 'pas-fait' || m.color.toUpperCase() !== '#FF8A75') report(where.current, 'check-in oublié', `« ! » cerclé rouge clair attendu à la place de l’icône, lu ${JSON.stringify(m)}`);
      if (!/^\d\d:\d\d$/.test(m.right)) report(where.current, 'check-in oublié', `heure seule attendue à droite, lu « ${m.right} »`);
    };
    /** Aucun « ! » écrit ni texte rouge clair dans l'écran (lot 43), sauf la ligne « Pas fait : … » de la routine, qui doit l'être (lot 45c), et le retard d'une tâche, « (4 j) » (lot 53). */
    const calm = async () => {
      const loud = await page.locator('div, span').evaluateAll((els) =>
        els
          .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && e.checkVisibility())
          .filter((e) => e.textContent.trim() === '!' || getComputedStyle(e).color === 'rgb(255, 138, 117)')
          .map((e) => e.textContent.trim().slice(0, 40))
          .filter((x) => !/^\(\d+\sj\)$/.test(x)),
      );
      const missed = loud.findIndex((x) => /^Pas fait\s:/.test(x));
      const wanted = await page.getByText(/^Pas fait\s:/).filter({ visible: true }).count();
      if (missed >= 0) loud.splice(missed, 1);
      else if (wanted) report(where.current, 'routine', '« Pas fait : … » n’est pas en rouge clair');
      for (const x of loud) report(where.current, 'oubli marqué', `« ${x} » en rouge ou pastille « ! »`);
    };
    const opened = async () => {
      await fold().click();
      await nights().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'saisie fermée', 'un toucher sur la ligne n’ouvre pas la saisie du check-in'));
      await calm();
      const y = await settledYellow(page, ['Enregistrer']);
      if (y.length !== 1 || y[0] !== 'Enregistrer') report(where.current, 'bouton jaune', `« Enregistrer » attendu seul : ${y.join(', ') || 'aucun'}`);
    };

    // a) Base vide, un mercredi à 10:42 : check-in oublié, puis la veille, aussi avec d'autres activités manquées.
    where.current = `check-in oublié · ${VIEWPORTS[vp].width} px`;
    await page.clock.setFixedTime(new Date('2026-11-25T10:42:00'));
    await page.goto(`${BASE}/?seed=empty`);
    await waitReady(page);
    await fold().waitFor({ timeout: 60_000 });
    await line();
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/checkin-oublie-${VIEWPORTS[vp].width}.png` });
    await opened();
    await check(page, `${where.current} · saisie`);
    await page.screenshot({ path: `${OUT}/checkin-oublie-saisie-${VIEWPORTS[vp].width}.png` });
    await page.getByRole('button', { name: 'Énergie bonne', exact: true }).click();
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.getByRole('button', { name: /^Check-in, \d\d:\d\d, fait$/ }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'check-in non fait', 'le check-in reste « pas fait » une fois enregistré'));
    where.current = `check-in oublié la veille · ${VIEWPORTS[vp].width} px`;
    await page.getByRole('button', { name: 'Jour précédent' }).click();
    await fold().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'check-in oublié', 'rien ne le dit sur un jour passé'));
    await line();
    await opened();

    // b) Données extrêmes, sans routine (avec, le check-in est une étape : partie b2) : d'autres activités manquées le Matin ; le bouton de l'activité en cours s'efface pendant la saisie.
    where.current = `check-in oublié · données extrêmes · ${VIEWPORTS[vp].width} px`;
    await page.goto(`${BASE}/?seed=sans-routine`);
    await waitReady(page);
    await fold().waitFor({ timeout: 60_000 });
    await line();
    if ((await page.locator('[role=button] img[src*="/icones/pas-fait"]').evaluateAll((els) => els.filter((e) => e.closest('[role=button]').checkVisibility()).length)) < 2) report(where.current, 'activités manquées', 'les autres activités manquées n’ont pas leur « ! »');
    const now = await yellowButtons(page);
    if (now.length !== 1) report(where.current, 'bouton jaune', `un seul attendu : ${now.join(', ') || 'aucun'}`);
    const only = async (name, when) => {
      const y = await settledYellow(page, [name]);
      if (y.length !== 1 || y[0] !== name) report(where.current, 'bouton jaune', `${when} : « ${name} » attendu seul, trouvé ${y.join(', ') || 'aucun'}`);
    };
    await openCheckInEdit(page);
    await page.waitForTimeout(400);
    await only('Enregistrer', 'pendant la saisie');
    await check(page, `${where.current} · saisie`);
    await page.screenshot({ path: `${OUT}/checkin-saisie-extreme-${VIEWPORTS[vp].width}.png`, fullPage: true });
    // Quitté pendant la saisie : rien d'enregistré, le bouton jaune du ciel revient.
    await closeCheckIn(page);
    await only(now[0], 'check-in quitté');
    if (!(await fold().count())) report(where.current, 'check-in coché à tort', '« Quitter » a enregistré le check-in');
    await openCheckInEdit(page);
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.waitForTimeout(1000);
    // Lot 43 : nuit et énergie notées, le check-in est fait et se referme, même si le réglage contient encore « plan ».
    await only(now[0], 'check-in fini');
    await page.getByRole('button', { name: /^Check-in, \d\d:\d\d, fait$/ }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'check-in non fait', 'nuit et énergie notées, le check-in n’est pas fait'));
    await calm(); // d'autres activités sont manquées
    await check(page, `${where.current} · oublis en rouge clair`);
    await page.screenshot({ path: `${OUT}/oublis-${VIEWPORTS[vp].width}.png`, fullPage: true });

    // b2) Lot 44a : mêmes données avec la routine : la ligne dit ce qui reste, la toucher ouvre la saisie du check-in.
    where.current = `check-in de la routine · données extrêmes · ${VIEWPORTS[vp].width} px`;
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    const routine = page.getByRole('button', { name: /^Routine du matin, 1 sur 9\. (?:Reste|Pas fait\s:) Check-in, .*\. Ouvrir Check-in$/ }).filter({ visible: true });
    if (await routine.waitFor({ timeout: 60_000 }).then(() => true, () => (report(where.current, 'routine', 'ligne « 1 sur 9 · Reste Check-in… » absente'), false))) {
      await calm();
      if (await fold().count()) report(where.current, 'check-in en double', 'une ligne « Check-in, pas fait » s’ajoute à la routine');
      await routine.click();
      await nights().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'saisie fermée', 'toucher la ligne n’ouvre pas la saisie du check-in'));
      await page.waitForTimeout(400);
      const y = await settledYellow(page, ['Enregistrer']);
      if (y.length !== 1 || y[0] !== 'Enregistrer') report(where.current, 'bouton jaune', `« Enregistrer » attendu seul : ${y.join(', ') || 'aucun'}`);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/checkin-routine-extreme-${VIEWPORTS[vp].width}.png`, fullPage: true });
    }

    // c) Le soir (vu sur le téléphone le 25 déc. 2026 à 21:23) : check-in noté, plus de « ! », « Écrire » seul bouton jaune.
    where.current = `check-in noté, le soir · ${VIEWPORTS[vp].width} px`;
    await page.clock.setFixedTime(new Date('2026-11-25T21:23:00'));
    await page.goto(`${BASE}/?seed=empty`);
    await waitReady(page);
    await fold().waitFor({ timeout: 60_000 });
    const evening = async (when) => {
      const y = await settledYellow(page, ['Écrire : Journal']);
      if (y.length !== 1 || y[0] !== 'Écrire : Journal') report(where.current, 'bouton jaune', `${when} : « Écrire » attendu seul, trouvé ${y.join(', ') || 'aucun'}`);
    };
    await evening('check-in oublié');
    await opened();
    await page.getByRole('button', { name: 'Énergie bonne', exact: true }).click();
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.getByRole('button', { name: /^Check-in, \d\d:\d\d, fait$/ }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'check-in non fait', 'le check-in reste « pas fait » une fois enregistré'));
    await page.waitForTimeout(600);
    await evening('check-in noté');
    if (await page.getByRole('button', { name: /, pas fait/ }).filter({ visible: true }).count()) report(where.current, 'oubli à tort', '« pas fait » affiché alors que nuit et énergie sont notées');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/checkin-note-soir-${VIEWPORTS[vp].width}.png` });
    await context.close();
  }
}
