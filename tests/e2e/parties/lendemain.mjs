import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, addHabits, check, closeCheckIn, closeJournal, openCheckInEdit, openTile, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 45b1 : le lendemain matin. Journal de la veille vide : « Hier soir » s'ouvre après le check-in, une seule fois, et
 * s'enregistre sur la veille ; « Passer » ne note rien ; rien si la veille est remplie. Échec et note la veille : la note
 * est en haut du check-in.
 */
export async function lendemainPass(browser) {
  await together(['telephone', 'petit'].map(async (vp) => {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (t) => (where.current = `lendemain · ${VIEWPORTS[vp].width} px · ${t}`);
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const seen = (t) => page.getByText(t, { exact: true }).filter({ visible: true });
    const box = (name, state) => page.getByRole('checkbox', { name: `${name}, ${state}`, exact: true }).filter({ visible: true });
    const pass = button('Passer le journal d’hier soir');
    const note = (label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
    const expect = (loc, what) => loc.first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'élément absent', what));
    const shot = async (name) => {
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/lendemain-${VIEWPORTS[vp].width}-${name}.png` });
    };
    const at = async (time, query = '') => {
      await page.clock.setFixedTime(new Date(`${time}:00+01:00`));
      await page.goto(`${BASE}/${query}`);
      if (query) await waitReady(page);
      await button('Écrire une note').first().waitFor({ timeout: 60_000 });
    };
    /** Check-in rempli et enregistré. */
    const checkIn = async () => {
      await openTile(page, 'Check-in');
      await button('Énergie bonne').click();
      await button('Enregistrer').click();
    };
    /** Rien ne s'ouvre après le check-in : Aujourd'hui est là, sans « Hier soir ». */
    const nothing = async (why) => {
      await page.getByRole('button', { name: 'Quitter le check-in' }).waitFor({ state: 'detached', timeout: 10_000 });
      await page.waitForTimeout(800);
      if (await pass.count()) report(where.current, '« Hier soir » en trop', why);
    };

    step('appli neuve');
    await at('2026-11-23T06:30', '?seed=empty');
    await checkIn();
    await nothing('aucun journal n’a encore été écrit');
    await at('2026-11-23T21:10');
    await openTile(page, 'Journal');
    await addHabits(page, ['Lire', 'NFP']);
    await button('Humeur bien').click();
    await button('Enregistrer ce soir').click();
    await seen('Bonne nuit').waitFor({ timeout: 10_000 });

    step('veille remplie');
    await at('2026-11-24T06:30');
    await checkIn();
    await nothing('le journal de la veille est rempli');

    // Le 24 au soir est oublié ; le 25, il se rattrape.
    step('soir oublié');
    await at('2026-11-25T06:30');
    await openTile(page, 'Check-in');
    if (await button(/^Ta note d’hier soir/).count()) report(where.current, 'note en trop', 'aucune note la veille');
    await closeCheckIn(page);
    await checkIn();
    await expect(pass, '« Passer », après le check-in');
    for (const t of ['Hier soir', 'Pas rempli. Fais-le maintenant.', 'Habitudes d’hier', 'Passer']) await expect(seen(t), t);
    if (await seen('Habitudes du jour').count()) report(where.current, 'mauvais jour', '« Habitudes du jour » pour la veille');
    await box('NFP', 'pas noté').dblclick();
    await button('NFP, cause : téléphone').click();
    const ask = (await note('Hier soir : note').getAttribute('placeholder'))?.replace(/\u00a0/g, ' ');
    if (ask !== 'Que changes-tu aujourd’hui ?') report(where.current, 'texte gris de la note', `lu « ${ask} »`);
    await button('Humeur bof').click();
    const long = 'Téléphone au lit jusqu’à minuit, donc pas de lecture. Aujourd’hui : téléphone dans la cuisine à 21 h, livre posé sur l’oreiller, réveil à part. Si je rate, je note pourquoi tout de suite, sans attendre le lendemain ni me raconter d’histoires.';
    await note('Hier soir : note').fill(long);
    const save = await button('Enregistrer hier soir').boundingBox();
    if (!save || save.y + save.height > VIEWPORTS[vp].height) report(where.current, 'enregistrer hors d’atteinte', '« Enregistrer » sous le bord de l’écran');
    await shot('hier-soir');
    await button('Enregistrer hier soir').click();
    await page.getByRole('button', { name: 'Passer le journal d’hier soir' }).waitFor({ state: 'detached', timeout: 10_000 });

    step('enregistré sur la veille');
    // Humeur visible sur la veille avant de relancer : recharger plus tôt coupait l'écriture sur une machine chargée (lot 45c).
    await button('Jour précédent').click();
    await expect(page.getByText(/humeur bof$/).filter({ visible: true }), '« humeur bof » sur la veille, avant de relancer');
    await at('2026-11-25T06:40'); // appli relancée
    await openTile(page, 'Journal');
    await expect(box('NFP', 'pas noté'), 'NFP pas noté aujourd’hui');
    if (await note('Ce soir : note').inputValue()) report(where.current, 'mauvais jour', 'la note de la veille est sur aujourd’hui');
    await closeJournal(page);
    await button('Jour précédent').click();
    await expect(seen('Hier'), 'le ciel d’hier');
    await expect(page.getByText(/humeur bof$/).filter({ visible: true }), '« humeur bof » sur la veille');
    await openTile(page, 'Journal');
    await expect(box('NFP', 'échec'), 'NFP en échec sur la veille');
    if ((await note('Hier soir : note').inputValue()) !== long) report(where.current, 'note perdue', 'la note n’est pas sur la veille');
    await closeJournal(page);

    // Même matin : la note d'un soir d'échec est en haut du check-in, trois lignes, en entier au toucher.
    step('note de la veille');
    await at('2026-11-25T06:40');
    await openTile(page, 'Check-in');
    const last = button(`Ta note d’hier soir : ${long}`);
    await expect(last, 'la note de la veille au check-in');
    const height = async () => Math.round((await last.boundingBox())?.height ?? 0);
    const folded = await height();
    await button('Modifier le check-in').click();
    await expect(last, 'la note de la veille pendant la saisie');
    await shot('note');
    await last.click();
    await page.waitForTimeout(300);
    if (!((await height()) > folded)) report(where.current, 'note coupée', `la toucher ne la montre pas en entier (${folded} → ${await height()} px)`);
    await shot('note-ouverte');
    await button('Enregistrer').click();
    await nothing('check-in seulement modifié');

    step('passer');
    await at('2026-11-26T06:30');
    await openTile(page, 'Check-in');
    if (await button(/^Ta note d’hier soir/).count()) report(where.current, 'note en trop', 'la note d’avant-hier est rappelée');
    await closeCheckIn(page);
    await checkIn();
    await expect(pass, '« Passer »');
    await pass.click();
    await page.getByRole('button', { name: 'Passer le journal d’hier soir' }).waitFor({ state: 'detached', timeout: 10_000 });
    await page.getByRole('button', { name: 'Quitter le check-in' }).waitFor({ state: 'detached', timeout: 10_000 }); // fin de son fondu
    await expect(button(/^Check-in, \d\d:\d\d, fait$/), 'check-in enregistré');
    await openCheckInEdit(page);
    await button('Enregistrer').click();
    await nothing('déjà passé');
    await button('Jour précédent').click();
    await expect(seen('Hier'), 'le ciel d’hier');
    if (await page.getByText(/humeur/).filter({ visible: true }).count()) report(where.current, 'journal écrit', '« Passer » a noté une humeur');
    await context.close();
  }));
}
