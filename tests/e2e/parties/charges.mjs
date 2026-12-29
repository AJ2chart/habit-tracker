import { together } from '../lanceur.mjs';
import { BASE, MORNING, OUT, VIEWPORTS, btn, check, feel, felt, longPress, numberIs, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 65a, à 360 et 393 px : la charge suit l'exercice, pas sa place ; « Poids du corps », lest, saisie au clavier ; une
 * charge changée reste (zéro compris, corrigée, séance quittée puis reprise) et dit d'où elle vient ; la préparation montre
 * ce que la séance proposera ; séance arrêtée ; séance du programme supprimée puis remise.
 */
export async function chargesPass(browser) {
  await together([{ width: 360, height: 640 }, VIEWPORTS.telephone].map(async (viewport) => {
    const context = await browser.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const where = { current: '' };
    const step = (t) => (where.current = `Charges · ${viewport.width} px · ${t}`);
    step('chargement');
    watchConsole(page, where);
    let clock = new Date(MORNING).getTime();
    const later = async (sec) => {
      clock += sec * 1000;
      await page.clock.setFixedTime(new Date(clock));
    };
    const shot = async (name) => {
      await page.waitForTimeout(400); // panneau ou écran posé
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/charges-${viewport.width}-${name}.png` });
    };
    const seen = (t) => (typeof t === 'string' ? page.getByText(t, { exact: true }) : page.getByText(t)).filter({ visible: true });
    const has = (t, what) => seen(t).last().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const row = (re) => page.getByRole('button', { name: re }).filter({ visible: true }).last();
    const kilos = (kg, what) => numberIs(page, where, 'Kilos', kg, what);
    const validate = btn(page, 'Valider la série');
    /** « Modifier la séance » pendant la séance : `job` règle, puis on revient à la série. */
    const modify = async (job) => {
      await btn(page, 'Options de la séance').click();
      await btn(page, 'Modifier la séance').click();
      await btn(page, 'Ajouter un exercice').waitFor();
      await job();
      await btn(page, 'Reprendre la séance').click();
      const only = btn(page, 'Juste celle-ci');
      await only.or(validate).first().waitFor();
      if (await only.count()) await only.click();
      await btn(page, 'Ajouter un exercice').waitFor({ state: 'detached' });
    };
    /** Données neuves, puis la séance du jour (ou seulement l'onglet). */
    const start = async (go = true) => {
      await later(0);
      await page.goto(`${BASE}/?seed=programme-regle`);
      await waitReady(page);
      await page.goto(`${BASE}/seances`);
      const b = btn(page, 'Commencer Pull A');
      await b.waitFor({ timeout: 60_000 });
      if (!go) return;
      await b.click();
      await validate.waitFor({ timeout: 30_000 });
    };
    await start();

    // Le 26 déc. 2026 : la charge du curl notée aux tractions. Un autre exercice prend la place de celui à l'écran.
    step('exercice retiré');
    await has('Exercice 1 sur 5, série 1 sur 4', 'aux tractions');
    // Une première modification donne à la séance sa propre liste ; la seconde remplace l'exercice à l'écran.
    await modify(async () => {
      await row(/^Curl, /).click();
      await btn(page, 'Repos plus').click();
    });
    await modify(async () => {
      await row(/^Tractions, /).click();
      await btn(page, 'Retirer l’exercice').click();
      await btn(page, 'Ajouter un exercice').click();
      await row(/^Tirage vertical, /).click();
      await btn(page, 'Ajouter 1 exercice').or(btn(page, 'Ajouter l’exercice')).or(btn(page, 'Ajouter')).last().click();
      await btn(page, 'Ajouter un exercice').waitFor();
    });
    await has('Exercice 1 sur 5, série 1 sur 4', 'une fois les tractions remplacées');
    await kilos('40', 'au rowing, à la place des tractions');
    await shot('remplace');

    await start();
    step('poids du corps');
    const body = btn(page, 'Poids du corps. Écrire une charge');
    const field = page.getByLabel('Kilos', { exact: true }).filter({ visible: true }).last();
    const free = (what) => body.waitFor().catch(() => report(where.current, 'poids du corps', `« Poids du corps » absent ${what}`));
    const origin = async (t, there, what) => {
      if (there) return has(t, what);
      if (await seen(t).count()) report(where.current, 'provenance en trop', `« ${t} » ${what}`);
    };
    const BEFORE = 'Ton poids de la série d’avant';
    await free('aux tractions, jamais lestées');
    await origin(BEFORE, false, 'avant toute série');
    await shot('poids-du-corps');
    await btn(page, '2,5 kg de plus').click();
    await kilos('2,5', 'après « + »');
    await has('de lest', 'aux tractions');
    await btn(page, '2,5 kg de moins').click();
    await free('après « − »');
    // Toucher le texte ouvre le champ, vide ; le quitter sans rien écrire remet « Poids du corps ».
    await body.click();
    await field.waitFor();
    if (!(await field.evaluate((e) => e === document.activeElement))) report(where.current, 'clavier', 'le champ ouvert n’a pas le clavier');
    await kilos('', 'champ tout juste ouvert');
    await field.press('Enter');
    await free('champ quitté sans rien écrire');
    await body.click();
    await field.fill('10');
    await field.press('Enter');
    await kilos('10', 'écrit au clavier');

    step('charge gardée');
    const next = async () => {
      await later(60);
      await validate.click();
      await btn(page, 'Passer le repos').click();
      await validate.waitFor();
    };
    await next();
    await has('Exercice 1 sur 5, série 2 sur 4', 'après une série');
    await kilos('10', 'à la série suivante');
    await origin(BEFORE, true, 'charge changée à la série d’avant');
    await shot('serie-d-avant');
    // Corrigée à zéro : un vrai choix, comme la dernière fois ; plus rien à expliquer.
    const fix = async (job) => {
      await btn(page, 'Options de la séance').click();
      await btn(page, 'Corriger la dernière série').click();
      await btn(page, 'Corriger').waitFor();
      await job();
      await btn(page, 'Corriger').click();
      await btn(page, 'Corriger').waitFor({ state: 'detached' });
    };
    await fix(async () => {
      for (let i = 0; i < 4; i++) await btn(page, '2,5 kg de moins').click();
      await shot('corriger');
    });
    await free('après la correction');
    await origin(BEFORE, false, 'une fois revenu au poids de la dernière fois');
    await fix(async () => {
      await btn(page, '2,5 kg de plus').click();
      await btn(page, '2,5 kg de plus').click();
    });
    await kilos('5', 'après la seconde correction');
    // Quittée, l'appli fermée, puis reprise : la même charge.
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Reprendre Pull A').click({ timeout: 60_000 });
    await has('Exercice 1 sur 5, série 2 sur 4', 'à la reprise');
    await kilos('5', 'à la reprise');
    await origin(BEFORE, true, 'à la reprise');

    step('séance arrêtée');
    await btn(page, '2,5 kg de plus').click();
    await next();
    await btn(page, 'Options de la séance').click();
    await btn(page, 'Finir maintenant').click();
    await has(/^Arrêtée à 2 séries sur 17/, 'à la fin');
    if (!(await page.locator('[data-pose="sit"]').filter({ visible: true }).count())) report(where.current, 'pose', 'le bonhomme n’est pas assis');
    await shot('arretee');
    await page.goto(`${BASE}/seances`);
    await has(/^Arrêtée à 2 séries sur 17\.\nProchaine\s: Push B, demain 07:00$/, 'dans l’onglet, au-dessus du titre');
    // Lots 65b3 et 65b4 : une ligne et « Reprendre la séance », tout tient sans défiler, la séance hors programme de ces données en plus.
    const box = (name) => btn(page, name).boundingBox();
    const line = row(/^Séance arrêtée, \d+ min/);
    await line.waitFor();
    const [last, extra] = await Promise.all(['Composer une séance', 'Commencer Séance libre du soir'].map(box));
    if (last.y + last.height - extra.height > 713) report(where.current, 'écran trop long', `« Composer une séance » finit à ${Math.round(last.y + last.height - extra.height)} px (713 au plus)`);
    if (await seen('Séance faite').or(seen('Tractions')).count()) report(where.current, 'texte en trop', '« Séance faite » ou un exercice pour une séance arrêtée');
    await shot('arretee-onglet');
    // Avec un ressenti et une note : la ligne la plus longue.
    await line.click();
    await row(/^Durée et ressenti/).click();
    // Le panneau peut encore monter au premier toucher (vu au ralenti : 10 noté au lieu de 7).
    for (let i = 0; i < 5 && (await felt(page)) !== '7 sur 10'; i++) await feel(page, 7);
    await btn(page, 'Enregistrer').click();
    await row(/^Durée et ressenti : .*ressenti 7 sur 10/).waitFor();
    await btn(page, 'Ajouter une note').click();
    await page.getByLabel('Bien dormi ? Mal quelque part ?', { exact: true }).filter({ visible: true }).fill('Épaule droite qui tire dès la deuxième série : arrêtée avant de me faire mal, reprendre plus léger la prochaine fois.');
    await btn(page, 'Enregistrer').click();
    await row(/^Note de séance : Épaule/).waitFor();
    await page.goto(`${BASE}/seances`);
    await has(/^Séance arrêtée, \d+ min$/, 'd’une séance arrêtée avec un ressenti');
    await has(/^Épaule droite/, 'd’une séance arrêtée');
    const [end, more] = await Promise.all(['Composer une séance', 'Commencer Séance libre du soir'].map(box));
    if (viewport.width === 393 && end.y + end.height - more.height > 713) report(where.current, 'écran trop long', `avec une note, « Composer une séance » finit à ${Math.round(end.y + end.height - more.height)} px (713 au plus)`);
    await shot('arretee-note');
    await btn(page, 'Reprendre la séance').click();
    await validate.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'séance non reprise', '« Reprendre la séance » n’ouvre pas la série'));

    await start(false);
    step('préparation');
    await row(/^Programme/).click();
    await row(/^Pull A, Mercredi 25 novembre/).click();
    await page.waitForURL(/programme-seance\?.*slot=/);
    await row(/^Rowing barre, .*40 kg/).waitFor();
    await row(/^Tractions, /).click();
    await shot('preparation');
    await btn(page, 'Charge (kg) plus').click();
    await btn(page, 'Enregistrer').click();
    const only = btn(page, 'Juste celle-ci');
    await only.or(btn(page, 'Enregistrer')).first().waitFor();
    if (await only.count()) await only.click();
    await btn(page, 'Enregistrer').waitFor({ state: 'detached' });
    if (!(await btn(page, 'Charge (kg) plus').count())) await row(/^Tractions, /).click();
    await has('Réglé dans ton programme', 'après un réglage dans la préparation');
    await shot('preparation-reglee');

    step('supprimer');
    await btn(page, 'Supprimer la séance').click();
    await has('Ton programme aura une séance de moins.', 'avant de supprimer');
    await shot('une-de-moins');
    await btn(page, 'Garder la séance').click();
    await btn(page, 'Garder la séance').waitFor({ state: 'detached' });
    await btn(page, 'Supprimer la séance').click();
    await btn(page, 'Oui, supprimer Pull A').click();
    await btn(page, 'Annuler : Supprimé').waitFor();
    await page.goto(`${BASE}/seances`);
    // Une autre séance reste à faire, hors programme : elle prend le titre, « Remettre » est une ligne.
    await btn(page, 'Commencer Séance libre du soir').waitFor({ timeout: 60_000 });
    await btn(page, 'Remettre Pull A').waitFor();
    const rested = async () => {
      if (await seen(/Repos aujourd’hui/).count()) report(where.current, 'repos', '« Repos aujourd’hui » alors qu’une séance est à faire ou à remettre');
    };
    await rested();
    await shot('supprimee-autre');
    // Elle partie aussi, sans question (hors programme) : « Remettre » devient le bouton jaune.
    await longPress(page, btn(page, 'Séance libre du soir'));
    await btn(page, 'Supprimer : Séance libre du soir').click();
    const back = btn(page, 'Remettre Pull A');
    await back.waitFor();
    // « Supprimé » se lit dans le bandeau, qui garde « Annuler » : le titre et la ligne ne le redisent pas (lot 65b3).
    await btn(page, 'Annuler : Supprimé').waitFor();
    await has('Pas de séance', 'dans l’onglet');
    await has(/^Prochaine\s: /, 'au-dessus du titre');
    if (await seen(/supprimée/i).count()) report(where.current, 'dit deux fois', '« supprimée » dans l’onglet, en plus du bandeau');
    await rested();
    await shot('supprimee');
    // La séance revient avec son réglage.
    await back.click();
    await btn(page, 'Commencer Pull A').click();
    await validate.waitFor();
    await origin('Réglé dans ton programme', true, 'dans la séance remise');
    await has('de lest', 'aux tractions, poids réglé en préparant (lot 65b3)');
    await shot('programme');
    await context.close();
  }));
}
