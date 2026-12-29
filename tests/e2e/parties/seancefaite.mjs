import { BASE, MORNING, OUT, btn, check, feel, felt, report, waitReady, watchConsole, yellowButtons } from '../outils.mjs';
import { together } from '../lanceur.mjs';

/**
 * Lot 65b2 : une séance faite se relit et se corrige sans ancien écran, depuis l'Historique, en 360 et 393 px utiles. Note
 * en entier, série corrigée, ajoutée, supprimée, durée et ressenti, note écrite clavier ouvert et abandonnée, retour d'un
 * pas, exercices, « Refaire », suppression confirmée. Puis le voile sous l'heure quand un ciel défile.
 */
export async function seanceFaitePass(browser) {
  const passes = [{ width: 393, height: 713 }, { width: 360, height: 672 }].map(async (viewport) => {
    const context = await browser.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (name) => (where.current = `Séance faite · ${name} · ${viewport.width}`);
    step('chargement');
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(MORNING));
    const seen = (text) => (typeof text === 'string' ? page.getByText(text, { exact: true }) : page.getByText(text)).filter({ visible: true }).first();
    const see = (text, what) => seen(text).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${text} » absent ${what}`));
    const there = (name, what) => btn(page, name).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'bouton absent', `« ${name} » absent ${what}`));
    const gone = (what, detail) => what.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'élément en trop', detail));
    const shot = (name) => page.screenshot({ path: `${OUT}/seancefaite-${name}-${viewport.width}.png` });
    const menu = btn(page, 'Options de la séance faite');
    const settle = () => page.waitForTimeout(450); // fin de la montée du panneau
    const noYellow = async (what) => {
      const yellow = await yellowButtons(page);
      if (yellow.length) report(where.current, 'bouton jaune', `${yellow.join(', ')} ${what}`);
    };

    await page.goto(`${BASE}/?seed=programme-fait`);
    await waitReady(page);
    step('Historique');
    await page.goto(`${BASE}/historique`);
    await see('Mercredi 25 novembre', 'de l’Historique');
    const count = Number((await seen(/^\d+ séances faites$/).textContent()).split(' ')[0]);
    await noYellow('dans l’Historique');
    await check(page, where.current);
    await shot('historique');

    step('relire');
    await btn(page, 'Mercredi 25 novembre, Pull A, 35 min').click();
    await menu.waitFor({ timeout: 15_000 });
    // La note en entier, sans rien toucher.
    for (const t of ['Pull A', 'Mercredi 25 novembre', 'Prise plus large aux tractions.', 'Tractions', '4 × 9 à 40 kg', 'Gainage']) await see(t, 'de la séance faite');
    for (const t of ['Commencer la séance', 'Reprendre la séance', 'Supprimer la séance']) if (await btn(page, t).count()) report(where.current, 'bouton en trop', `« ${t} » sur une séance finie`);
    await noYellow('pour relire');
    await check(page, where.current);
    await shot('relire');

    step('corriger une série');
    await btn(page, /^Rowing barre, /, false).click();
    await btn(page, 'Corriger Rowing barre, série 2, 9 à 40 kg').waitFor({ timeout: 10_000 });
    await settle();
    await check(page, `${where.current} · séries`);
    await shot('series');
    await btn(page, 'Corriger Rowing barre, série 2, 9 à 40 kg').click();
    await see('Série 2, rowing barre', 'en titre de la correction');
    if (await btn(page, 'Corriger').isEnabled()) report(where.current, 'bouton actif', '« Corriger » est jaune sans changement');
    await btn(page, 'Une répétition de moins').click();
    await btn(page, '2,5 kg de plus').click();
    await settle();
    await check(page, where.current);
    await shot('corriger');
    await btn(page, 'Corriger').click();
    await there('Corriger Rowing barre, série 2, 8 à 42,5 kg', 'après la correction');
    await there('Corriger Rowing barre, série 1, 9 à 40 kg', '(les autres séries ne bougent pas)');

    step('ajouter et supprimer une série');
    await btn(page, 'Ajouter une série à Rowing barre').click();
    await there('Corriger Rowing barre, série 5, 9 à 40 kg', 'après « Ajouter une série » (copie de la dernière)');
    await btn(page, 'Corriger Rowing barre, série 5, 9 à 40 kg').click();
    await btn(page, 'Supprimer cette série').click();
    await gone(btn(page, 'Corriger Rowing barre, série 5, 9 à 40 kg'), 'la série supprimée est encore là');
    await gone(btn(page, 'Supprimer cette série'), 'le panneau reste ouvert après « Supprimer cette série »');
    await btn(page, /^Rowing barre, /, false).click();

    step('durée et ressenti');
    await btn(page, /^Durée et ressenti : 35 min/, false).click();
    await see('Durée et ressenti', 'en titre du panneau');
    await settle();
    if (await btn(page, 'Enregistrer').isEnabled()) report(where.current, 'bouton actif', '« Enregistrer » est jaune sans changement');
    await feel(page, 7);
    if ((await felt(page)) !== '7 sur 10') report(where.current, 'ressenti non noté', `ressenti à « ${await felt(page)} » après un toucher sur 7`);
    await page.getByLabel('Minutes', { exact: true }).filter({ visible: true }).last().fill('48');
    // Clavier ouvert : la durée et le bouton restent visibles.
    const keyboard = Math.round(viewport.height * 0.55);
    await page.setViewportSize({ width: viewport.width, height: keyboard });
    await settle();
    const save = await btn(page, 'Enregistrer').boundingBox();
    if (!save || save.y < 0 || save.y + save.height > keyboard) report(where.current, 'bouton sous le clavier', '« Enregistrer » est caché par le clavier simulé');
    await shot('duree-clavier');
    await page.setViewportSize(viewport);
    await page.getByLabel('Minutes', { exact: true }).filter({ visible: true }).last().press('Enter');
    await settle();
    await check(page, where.current);
    await shot('duree');
    await btn(page, 'Enregistrer').click();
    await there('Durée et ressenti : 48 min, ressenti 7 sur 10', 'après « Enregistrer »');

    step('note');
    await btn(page, 'Note de séance : Prise plus large aux tractions.').click();
    const note = page.getByLabel('Bien dormi ? Mal quelque part ?', { exact: true }).filter({ visible: true });
    await note.fill('Épaule droite qui tire en fin de séance, la même qu’en octobre : prise plus serrée au rowing, et pas de charge en plus tant que ça ne passe pas.');
    await page.setViewportSize({ width: viewport.width, height: keyboard });
    await settle();
    const [field, button] = [await note.boundingBox(), await btn(page, 'Enregistrer').boundingBox()];
    if (!field || !button || field.y < 0 || field.y + field.height > button.y || button.y + button.height > keyboard) report(where.current, 'caché par le clavier', 'la note ou « Enregistrer » passe sous le clavier simulé');
    await check(page, where.current);
    await shot('note-clavier');
    await page.setViewportSize(viewport);
    // Un pas en arrière, avec la question : la séance, pas l'Historique.
    await btn(page, 'Retour').click();
    await see('Abandonner les modifications\u00a0?', 'en quittant une note changée');
    await settle();
    await check(page, `${where.current} · abandonner`);
    await btn(page, 'Continuer').click();
    await btn(page, 'Retour').click();
    await btn(page, 'Abandonner').click();
    await there('Note de séance : Prise plus large aux tractions.', 'après « Abandonner »');
    await btn(page, 'Note de séance : Prise plus large aux tractions.').click();
    await note.fill('Épaule droite qui tire en fin de séance, la même qu’en octobre : prise plus serrée au rowing.');
    await btn(page, 'Enregistrer').click();
    await menu.waitFor({ timeout: 15_000 });
    await see('Épaule droite qui tire en fin de séance, la même qu’en octobre : prise plus serrée au rowing.', 'en entier dans la séance');
    await check(page, `${where.current} · relue`);
    await shot('note');

    step('après avoir rouvert');
    await page.reload();
    await there('Durée et ressenti : 48 min, ressenti 7 sur 10', 'une fois l’appli rouverte');
    await btn(page, /^Rowing barre, /, false).click();
    await there('Corriger Rowing barre, série 2, 8 à 42,5 kg', 'une fois l’appli rouverte');

    step('menu');
    await menu.click();
    await btn(page, 'Modifier les exercices').waitFor({ timeout: 10_000 });
    await settle();
    await check(page, where.current);
    await shot('menu');
    await btn(page, 'Modifier les exercices').click();
    await btn(page, 'Ajouter un exercice').waitFor({ timeout: 15_000 });
    // Faite, elle se supprime depuis son menu, pas d'ici.
    if (await btn(page, 'Supprimer la séance').count()) report(where.current, 'bouton en trop', '« Supprimer la séance » dans les exercices d’une séance faite');
    if (await btn(page, 'Commencer la séance').count()) report(where.current, 'bouton en trop', '« Commencer la séance » pour une séance faite');
    await check(page, `${where.current} · exercices`);
    await btn(page, 'Retour').click();
    await menu.waitFor({ timeout: 15_000 });
    await menu.click();
    await btn(page, 'Refaire cette séance').click();
    await see('Commencer · 5 exercices', 'de la séance à refaire');
    await btn(page, 'Retour').click(); // rien de changé : pas de question
    await menu.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'retour', 'quitter « Refaire » sans rien changer ne revient pas à la séance'));

    step('supprimer');
    await menu.click();
    await btn(page, 'Supprimer la séance').click();
    await see('17 séries effacées, pour de bon. Ton programme aura une séance de moins.', 'avant de supprimer');
    await settle();
    await check(page, where.current);
    await shot('supprimer');
    await btn(page, 'Garder la séance').click();
    await gone(btn(page, 'Garder la séance'), 'le panneau reste ouvert après « Garder »');
    await menu.click();
    await btn(page, 'Supprimer la séance').click();
    await btn(page, 'Oui, supprimer Pull A').click();
    await gone(menu, 'la séance supprimée reste affichée');
    await page.goto(`${BASE}/historique`);
    await see(`${count - 1} séances faites`, 'une fois la séance supprimée');
    if (await btn(page, /^Mercredi 25 novembre, /, false).count()) report(where.current, 'séance restée', 'la séance supprimée est encore dans l’Historique');

    // Un ciel qui défile passait sous l'heure et la caméra : un voile noir y vient dès que la page bouge.
    step('voile sous l’heure');
    await page.goto(`${BASE}/seances`);
    const veil = page.getByTestId('voile-heure').filter({ visible: true }).last();
    await veil.waitFor({ state: 'attached', timeout: 30_000 });
    const opacity = () => veil.evaluate((e) => [getComputedStyle(e).opacity, getComputedStyle(e).pointerEvents].join(' '));
    if ((await opacity()) !== '0 none') report(where.current, 'voile', `en haut de la page : ${await opacity()} (attendu : invisible, sans gêner les touchers)`);
    await page.mouse.move(viewport.width / 2, viewport.height / 2);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(500);
    if ((await opacity()) !== '1 none') report(where.current, 'voile', `page défilée : ${await opacity()} (attendu : plein)`);
    await context.close();
  });
  await together(passes);
}
