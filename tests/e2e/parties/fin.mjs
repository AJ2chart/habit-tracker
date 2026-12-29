import { together } from '../lanceur.mjs';
import { BASE, MORNING, OUT, VIEWPORTS, btn, check, effort, feel, feelAt, felt, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Fin de séance (lot 58d) : bras levés ou assis, ce qui a bougé depuis la dernière fois, ressenti jamais noté sans toucher
 * puis réglé en glissant, note écrite clavier ouvert et pas recopiée la fois d'après.
 */
export async function finPass(browser) {
  await together([{ width: 360, height: 640 }, VIEWPORTS.telephone].map(async (full) => {
    const context = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const where = { current: '' };
    const step = (t) => (where.current = `Fin de séance · ${full.width} px · ${t}`);
    step('chargement');
    watchConsole(page, where);
    let clock = new Date(MORNING).getTime();
    const later = async (sec) => {
      clock += sec * 1000;
      await page.clock.setFixedTime(new Date(clock));
      await page.waitForTimeout(300);
    };
    const kb = { width: full.width, height: full.height === 640 ? 328 : Math.round(full.height * 0.55) };
    const shot = (name) => page.screenshot({ path: `${OUT}/fin-${full.width}-${name}.png` });
    const see = (text, what) => page.getByText(text, { exact: true }).filter({ visible: true }).last().waitFor().catch(() => report(where.current, 'texte absent', `« ${text} » absent ${what}`));
    const gone = async (loc, what) => {
      if (await loc.filter({ visible: true }).count()) report(where.current, 'élément en trop', what);
    };
    const pose = async (name) => {
      if (!(await page.locator(`[data-pose="${name}"]`).filter({ visible: true }).count())) report(where.current, 'pose', `le bonhomme n’a pas la pose « ${name} »`);
    };
    const validate = btn(page, 'Valider la série');
    const skip = btn(page, 'Passer le repos');
    /** Toutes les séries d'un exercice ; `set` : [champ, valeur] à changer à la première. */
    const exercise = async (sets, last, set) => {
      for (let i = 0; i < sets; i++) {
        await later(60);
        await validate.waitFor();
        if (set && (!i || set[0] === 'Répétitions')) {
          const field = page.getByLabel(set[0], { exact: true }).filter({ visible: true }).last();
          await field.fill(set[1]);
          await field.press('Enter');
          await page.waitForTimeout(200);
        }
        await validate.click();
        if (!last || i < sets - 1) await skip.click();
      }
    };
    await later(0);
    await page.goto(`${BASE}/?seed=programme-regle`);
    await waitReady(page);
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Commencer Pull A').click({ timeout: 60_000 });
    await validate.waitFor({ timeout: 30_000 });

    // La dernière fois : une répétition de moins que prévu partout (7 tractions), rowing à 40 kg, curl et face pull.
    step('complète');
    await exercise(4);
    await exercise(4, false, ['Kilos', '42,5']);
    await exercise(3, false, ['Répétitions', '6']);
    await exercise(3);
    await exercise(3, true);
    await see('Pull A, faite', 'à la fin');
    await see('16 min, 17 séries', 'au-dessus du titre');
    await see('Depuis la dernière fois', 'à la fin');
    for (const t of ['Curl, moins bien, −\u00a015 reps', 'Tractions, mieux, +\u00a04 reps', 'Rowing barre, mieux, +\u00a02,5 kg'])
      if (!(await page.getByLabel(t, { exact: true }).filter({ visible: true }).count())) report(where.current, 'écart absent', `« ${t} » absent`);
    await pose('win');
    await page.waitForTimeout(400);
    await check(page, where.current);
    await shot('complete');
    await gone(page.getByRole('button', { name: 'Reprendre la séance' }), '« Reprendre » proposé alors que tout est fait');

    step('ressenti');
    if ((await felt(page)) !== '– sur 10') report(where.current, 'ressenti', `« ${await felt(page)} » avant tout toucher`);
    // Défiler en passant sur la barre ne note rien.
    await effort(page).scrollIntoViewIfNeeded();
    let b = await effort(page).boundingBox();
    await page.mouse.move(feelAt(b, 8), b.y + 22);
    await page.mouse.down();
    await page.mouse.move(feelAt(b, 8) + 2, b.y - 40, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    if ((await felt(page)) !== '– sur 10') report(where.current, 'ressenti', 'un geste de haut en bas note un ressenti');
    b = await effort(page).boundingBox();
    await page.mouse.move(feelAt(b, 5), b.y + 22);
    await page.mouse.down();
    await page.mouse.move(feelAt(b, 9), b.y + 24, { steps: 8 });
    await page.mouse.move(feelAt(b, 7), b.y + 24, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(600);
    if ((await felt(page)) !== '7 sur 10') report(where.current, 'ressenti', `glisser jusqu’à 7 donne « ${await felt(page)} »`);
    for (const n of [1, 10, 7]) {
      await feel(page, n);
      if ((await felt(page)) !== `${n} sur 10`) report(where.current, 'ressenti', `toucher ${n} donne « ${await felt(page)} »`);
    }
    await check(page, where.current);
    await shot('ressenti');

    step('note');
    const field = page.getByLabel('Bien dormi ? Mal quelque part ?', { exact: true }).filter({ visible: true });
    const save = btn(page, 'Enregistrer');
    await btn(page, 'Écrire une note de séance').click();
    await field.waitFor();
    if (await save.isEnabled()) report(where.current, 'bouton', '« Enregistrer » est actif sans changement');
    await page.setViewportSize(kb);
    await field.fill('Mal dormi, épaule droite qui tire sur le rowing. '.repeat(6).trim());
    await page.waitForTimeout(400);
    const box = await save.boundingBox();
    if (!box || box.y < 0 || box.y + box.height > kb.height + 1) report(where.current, 'caché', '« Enregistrer » sous le clavier avec une note longue');
    await field.fill('Mal dormi, épaule droite qui tire.');
    await page.waitForTimeout(400);
    await check(page, where.current);
    await shot('note');
    await btn(page, 'Fermer la note').click();
    await btn(page, 'Continuer').waitFor();
    await page.waitForTimeout(500);
    await btn(page, 'Continuer').click();
    await btn(page, 'Continuer').waitFor({ state: 'detached' });
    await save.click();
    await page.setViewportSize(full);
    await btn(page, 'Note de séance : Mal dormi, épaule droite qui tire.').waitFor().catch(() => report(where.current, 'note absente', 'la note enregistrée n’est pas affichée'));
    await page.waitForTimeout(400);
    await check(page, `${where.current} · enregistrée`);
    await shot('note-gardee');
    await btn(page, 'Terminer').click();
    await effort(page).waitFor({ state: 'detached' }).catch(() => {});

    step('finie avant la fin');
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Programme, semaine 3 sur 4').click({ timeout: 60_000 });
    await page.getByRole('button', { name: /^Pull A, Samedi 28 novembre/ }).filter({ visible: true }).last().click({ timeout: 60_000 });
    // Lot 65b1 : la note de la dernière fois se lit dans la préparation, datée.
    for (const t of ['Mal dormi, épaule droite qui tire.', 'Ta note du 25 novembre']) await see(t, 'dans la préparation');
    await check(page, `${where.current} · préparation`);
    await shot('preparation');
    await btn(page, 'Faire maintenant').click();
    await validate.waitFor();
    await exercise(4);
    await btn(page, 'Options de la séance').click();
    await btn(page, 'Finir maintenant').click();
    await see(/^Arrêtée à \d+ séries? sur 17/, 'à la fin');
    await see('Pareil. Ni mieux, ni moins bien.', 'quand rien n’a bougé');
    await pose('sit');
    await gone(page.locator('[data-pose="win"]'), 'bras levés pour une séance pas finie');
    await btn(page, 'Écrire une note de séance').waitFor().catch(() => report(where.current, 'note recopiée', 'la note de la dernière fois est recopiée'));
    if ((await felt(page)) !== '– sur 10') report(where.current, 'ressenti', 'le ressenti d’une autre séance est repris');
    await btn(page, 'Reprendre la séance').waitFor();
    await page.waitForTimeout(400);
    await check(page, where.current);
    await shot('avant-la-fin');
    // Retour à la semaine du programme, d'où elle a été ouverte : elle ne s'y dit pas « faite » tout court.
    await btn(page, 'Terminer').click();
    await btn(page, 'Pull A, Mercredi 25 novembre à 18:00, 1 sur 5').waitFor().catch(() => report(where.current, 'séance', '« 1 sur 5 » absent de la semaine du programme'));

    step('Historique');
    await page.goto(`${BASE}/historique`);
    const lines = page.getByRole('button', { name: /Pull A/ }).filter({ visible: true });
    await lines.first().waitFor({ timeout: 60_000 });
    const names = await lines.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    if (!names.some((n) => n.includes('1 sur 5'))) report(where.current, 'séance', `« 1 sur 5 » absent : ${names.join(' | ')}`);
    await page.getByRole('button', { name: /Pull A(?!, 1 sur 5)/ }).filter({ visible: true }).first().click();
    await page.getByText(/ressenti 7 sur 10$/).filter({ visible: true }).first().waitFor().catch(() => report(where.current, 'ressenti absent', '« ressenti 7 sur 10 » absent de l’Historique'));

    await context.close();
  }));
}
