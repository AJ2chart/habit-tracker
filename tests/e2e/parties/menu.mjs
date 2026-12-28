import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, check, closePanel, longPress, report, setUntimed, waitReady, watchConsole } from '../outils.mjs';

/**
 * Menu d'appui long (lot 52) : actions selon l'heure, « Ce soir » et « Demain » avec leur bandeau et « Annuler », copie
 * d'une activité déjà passée, bloc répété. L'appui long de la routine, des habitudes, des causes et de l'onglet Séances
 * est joué par leurs passages (`routine`, `habitudes`, `journal`, `seances`).
 */
export async function menuPass(browser) {
  await together(['petit', 'telephone'].map(async (vp) => {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (s) => (where.current = `Menu d’appui long · ${vp} · ${s}`);
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
    const wait = (loc, what) => loc.first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'absent', what));
    const gone = (loc, what) => loc.first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'en trop', what));
    const at = (hm) => page.clock.setFixedTime(new Date(`2026-11-25T${hm}:00+01:00`));
    const load = async (hm, url = '/') => {
      await at(hm);
      await page.goto(`${BASE}${url}`);
      await button('Écrire une note').waitFor({ timeout: 60_000 });
      await page.waitForTimeout(400);
    };
    /** Bloc à une heure, ou tâche sans heure, ajouté par la fiche. */
    const add = async (title, time) => {
      await button('Ajouter un bloc').click();
      const name = page.getByLabel('Titre du bloc');
      await name.waitFor({ timeout: 15_000 });
      await name.fill(title);
      if (!time) await setUntimed(page, true);
      await button('Enregistrer').click();
      await name.waitFor({ state: 'detached', timeout: 15_000 });
    };
    const timed = (title, start) => page.getByRole('button', { name: new RegExp(`^${title}, ${start} à `) }).filter({ visible: true });
    const task = (title) => page.getByRole('button', { name: new RegExp(`^${title}, sans horaire\\. (Cocher|Ouvrir)$`) }).filter({ visible: true }); // demain : « Ouvrir »
    /** Actions du menu, dans l'ordre ; le menu reste ouvert. */
    const menuIs = async (row, title, wanted) => {
      await longPress(page, row);
      await wait(button(`Supprimer : ${title}`), `menu de « ${title} »`);
      if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'toucher au relâcher', 'relâcher l’appui long a ouvert la fiche');
      const got = await page.getByRole('button', { name: new RegExp(` : ${title}$`) }).filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
      const list = got.filter((x) => !/^(Fait|Terminé|Commencer|Lancer|Reprendre) : /.test(x) || wanted.includes('Fait')).map((x) => x.split(' : ')[0]);
      if (list.join() !== wanted.join()) report(where.current, 'actions du menu', `« ${title} » : ${list.join(', ')} (attendu : ${wanted.join(', ')})`);
      if (await button(`Annuler : ${title}`).count()) report(where.current, 'bouton en trop', '« Annuler » dans le menu');
    };
    const shot = async (name) => {
      await page.waitForTimeout(400);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/menu-${VIEWPORTS[vp].width}-${name}.png` });
    };
    const ALL = ['Ce soir', 'Demain', 'Choisir un moment', 'Modifier', 'Supprimer'];

    step('avant son heure');
    await load('10:20', '/?seed=empty');
    await add('Courrier', true); // 11:00 à 12:00
    await menuIs(timed('Courrier', '11:00'), 'Courrier', ALL);
    await shot('bloc');
    // Toucher à côté ferme, sans rien faire.
    await page.mouse.click(VIEWPORTS[vp].width / 2, 40);
    await gone(button('Demain : Courrier'), 'menu encore ouvert après un toucher à côté');
    await wait(timed('Courrier', '11:00'), '« Courrier » toujours à 11:00');

    step('ce soir, puis annuler');
    await longPress(page, timed('Courrier', '11:00'));
    await button('Ce soir : Courrier').click();
    await wait(timed('Courrier', '19:00'), '« Courrier » à 19:00');
    await gone(timed('Courrier', '11:00'), '« Courrier » encore à 11:00 (déplacé, pas copié)');
    await wait(button('Annuler : Déplacé à ce soir, 19:00'), 'bandeau « Déplacé à ce soir, 19:00 »');
    await shot('bandeau');
    await button('Annuler : Déplacé à ce soir, 19:00').click();
    await wait(timed('Courrier', '11:00'), '« Courrier » revenu à 11:00');
    await gone(button('Annuler : Déplacé à ce soir, 19:00'), 'bandeau encore là après « Annuler »');

    step('supprimer, puis annuler');
    await longPress(page, timed('Courrier', '11:00'));
    await button('Supprimer : Courrier').click();
    await gone(timed('Courrier', '11:00'), '« Courrier » encore là après « Supprimer »');
    await button('Annuler : Supprimé').click();
    await wait(timed('Courrier', '11:00'), '« Courrier » revenu après « Annuler »');

    step('tâche sans heure');
    await add('Impôts', false);
    await menuIs(task('Impôts'), 'Impôts', ALL);
    await button('Demain : Impôts').click();
    await gone(task('Impôts'), '« Impôts » encore aujourd’hui');
    await wait(button('Annuler : Déplacé à demain'), 'bandeau « Déplacé à demain »');
    await button('Jour suivant').click();
    await wait(task('Impôts'), '« Impôts » demain, toujours sans heure');
    await menuIs(task('Impôts'), 'Impôts', ALL.filter((x) => x !== 'Demain'));
    await closePanel(page, 'Supprimer : Impôts');

    step('heure passée : copie');
    await load('13:00');
    await menuIs(timed('Courrier', '11:00'), 'Courrier', ALL);
    await button('Demain : Courrier').click();
    await wait(button('Annuler : Déplacé à demain'), 'bandeau « Déplacé à demain »');
    await wait(timed('Courrier', '11:00'), '« Courrier » pas fait, gardé à sa place');
    await button('Jour suivant').click();
    await wait(timed('Courrier', '11:00'), 'copie de « Courrier » demain, même heure');
    await button('Annuler : Déplacé à demain').click();
    await gone(timed('Courrier', '11:00'), 'copie encore là après « Annuler »');
    await page.getByRole('button', { name: "Revenir à aujourd'hui" }).click();
    await wait(timed('Courrier', '11:00'), '« Courrier » gardé après « Annuler »');
    // « Choisir un moment » : la fiche s'ouvre sur une copie, l'original reste.
    await longPress(page, timed('Courrier', '11:00'));
    await button('Choisir un moment : Courrier').click();
    await page.getByLabel('Titre du bloc').waitFor({ timeout: 15_000 });
    await page.waitForTimeout(500);
    if ((await page.getByLabel('Titre du bloc').inputValue()) !== 'Courrier') report(where.current, 'copie', 'la fiche ne reprend pas le titre');
    await button('Enregistrer').click();
    await wait(timed('Courrier', '14:00'), 'copie de « Courrier » à 14:00');
    await wait(timed('Courrier', '11:00'), '« Courrier » de 11:00 gardé');

    step('après 21:00');
    await load('21:30');
    await menuIs(timed('Courrier', '14:00'), 'Courrier', ALL.filter((x) => x !== 'Ce soir'));
    await closePanel(page, 'Supprimer : Courrier');

    // Données de test : titre long, séance (« Fait » en premier), bloc répété (la question dans le panneau).
    step('données de test');
    await at('08:00');
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    const menuOf = async (start) => {
      const row = page.getByRole('button', { name: new RegExp(`^${start}.*, \\d\\d:\\d\\d à .*(Ouvrir|Cocher|Décocher)$`) }).filter({ visible: true }).first();
      const title = (await row.getAttribute('aria-label')).replace(/, \d\d:\d\d à .*$/, '');
      await longPress(page, row);
      await wait(button(`Supprimer : ${title}`), `menu de « ${title} »`);
      return title;
    };
    const long = await menuOf('Créneau 2');
    await shot('titre-long');
    await closePanel(page, `Supprimer : ${long}`);
    const session = await menuOf('Séance du soir');
    await wait(button(`Fait : ${session}`), '« Fait » dans le menu d’une séance');
    if (await button(`Faire maintenant : ${session}`).count()) report(where.current, 'action en trop', '« Faire maintenant » pour une séance d’aujourd’hui');
    await shot('seance');
    await closePanel(page, `Supprimer : ${session}`);
    const work = await menuOf('Travail au bureau');
    if (await button(`Fait : ${work}`).count()) report(where.current, 'action en trop', '« Fait » dans le menu d’une activité ordinaire');
    await button(`Supprimer : ${work}`).click();
    for (const t of ['Juste aujourd’hui', 'Ne plus répéter']) await wait(button(`${t} : ${work}`), `« ${t} » pour un bloc répété`);
    await shot('repete');
    await button('Retour').click();
    await closePanel(page, `Supprimer : ${work}`);

    step('séance ratée hier');
    const evenings = page.getByRole('button', { name: /^Séance du soir, .*Ouvrir$/ }).filter({ visible: true });
    await button('Jour précédent').click();
    await evenings.first().waitFor({ timeout: 15_000 });
    await longPress(page, evenings);
    const now = button('Faire maintenant : Séance du soir');
    await wait(now, '« Faire maintenant » pour une séance ratée d’un jour passé');
    const [first, second] = [await now.boundingBox(), await button('Fait : Séance du soir').boundingBox()];
    if (!first || !second || first.y >= second.y) report(where.current, 'ordre du menu', '« Faire maintenant » n’est pas en premier');
    await shot('ratee');
    await now.click();
    await wait(button('Valider la série'), 'séance ouverte par « Faire maintenant »');
    await page.goto(`${BASE}/`);
    await button('Écrire une note').waitFor({ timeout: 60_000 });
    await evenings.nth(1).waitFor({ timeout: 15_000 }).catch(() => {});
    if ((await evenings.count()) !== 2) report(where.current, 'séance non déplacée', `« Séance du soir » ${await evenings.count()} fois aujourd’hui (attendu : 2, celle du jour et celle d’hier)`);
    await button('Jour précédent').click();
    await gone(evenings, 'séance encore à hier après « Faire maintenant » (déplacée, pas copiée)');
    await context.close();
  }));
}
