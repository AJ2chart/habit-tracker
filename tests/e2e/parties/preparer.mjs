import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, check, fiche, habitName, longPress, openTile, report, settledYellow, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 54a : « Prépare ta journée ». Le ciel le propose une fois la routine finie, le texte s'écrit en plein écran (800 mots,
 * clavier simulé), une ligne devient une tâche, les étiquettes, « C'est parti », la note qui rouvre l'écran, la recherche,
 * puis « Nouvelle habitude » dans la routine. Enfin « C'est parti » sans texte : une ligne dans Notes permet encore de l'écrire.
 */
export async function preparerPass(browser) {
  await together(['maquette', 'petit'].map(async (vp) => {
    const full = VIEWPORTS[vp];
    const kb = { width: full.width, height: Math.round(full.height * 0.6) };
    const context = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (name) => (where.current = `préparer · ${name} · ${full.width} px`);
    step('chargement');
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const seen = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
    const wait = (loc, what) => loc.first().waitFor({ timeout: 20_000 }).then(() => true, () => (report(where.current, 'élément absent', what), false));
    const gone = (loc, what) => loc.first().waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => report(where.current, 'élément de trop', what));
    const shot = async (name) => {
      await page.waitForTimeout(350); // fondu de la fenêtre
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/preparer-${name}-${full.width}.png` });
    };
    const yellow = async (name) => {
      const y = await settledYellow(page, [name]);
      if (y.join() !== name) report(where.current, 'bouton jaune', `« ${name} » attendu seul, trouvé ${y.join(', ') || 'aucun'}`);
    };
    const field = page.getByLabel('Texte du matin', { exact: true }).filter({ visible: true });
    const close = button('Fermer Prépare ta journée');
    const today = async (time, seed) => {
      await page.clock.setFixedTime(new Date(`2026-11-25T${time}:00+01:00`));
      await page.goto(`${BASE}/${seed ? `?seed=${seed}` : ''}`);
      if (seed) await waitReady(page);
      await button('Écrire une note').first().waitFor({ timeout: 120_000 });
    };
    /** Une étape cochée par l'appui long, sans la faire. */
    const tick = async (name) => {
      await longPress(page, button(new RegExp(`^${name}(, en cours)?$`)));
      await button(`Fait : ${name}`).click();
      await wait(button(`${name}, fait`).or(button('Routine du matin, faite')), `« ${name} » cochée`);
    };

    step('proposé après la routine');
    await today('06:40', 'preparer');
    await tick('Étirements');
    await tick('Push ups');
    if (await seen('Prépare ta journée').count()) report(where.current, 'proposé trop tôt', 'le check-in reste à faire');
    await openTile(page, 'Check-in');
    await button('Énergie bonne').click();
    await button('Enregistrer').click();
    await wait(seen('Routine faite'), 'ligne « Routine faite »');
    await yellow('Commencer : Prépare ta journée');
    if (await button(/^Prépare ta journée/).count()) report(where.current, 'ligne de trop', 'ce n’est ni une étape ni une activité');
    await shot('1-ciel');

    step('avant d’écrire');
    await button('Commencer : Prépare ta journée').click();
    await wait(close, 'écran ouvert');
    await wait(seen('Ton corps, tes rêves, ta journée…'), 'invitation à écrire');
    await yellow('C’est parti');
    if (await page.locator('[role=dialog] textarea').count()) report(where.current, 'clavier', 'un champ est ouvert avant de toucher le texte');
    const [tasks, planning] = [await button('Nouvelle tâche').last().boundingBox(), await button('Nouveau bloc').boundingBox()];
    if (!tasks || !planning || tasks.y >= planning.y) report(where.current, 'ordre', 'les tâches ne sont pas avant le planning');
    await shot('2-avant');
    // Toucher une ligne ouvre sa fiche, sans la cocher ; « + » ouvre « Nouveau bloc ».
    await button('Tests du scanner, 17:30 à 18:00. Ouvrir').click();
    await wait(fiche(page), 'fiche du bloc par-dessus l’écran');
    await shot('fiche');
    await page.keyboard.press('Escape');
    await gone(page.getByRole('button', { name: /^Quand : / }).filter({ visible: true }), 'fiche refermée');
    await wait(close, 'écran toujours là sous la fiche');

    step('écrire');
    await button('Écrire le texte du matin').click();
    await field.waitFor({ timeout: 10_000 });
    if (!(await field.evaluate((e) => e === document.activeElement))) report(where.current, 'curseur', 'texte vide : le curseur n’est pas dans le champ');
    if (await seen('Planning').count()) report(where.current, 'plein écran', 'le planning reste visible pendant l’écriture');
    await wait(seen('0 mot'), 'nombre de mots');
    if (await button(/^Ajouter la tâche/).count()) report(where.current, 'ligne vide', 'une tâche est proposée sans texte');
    await page.setViewportSize(kb);
    const long = Array.from({ length: 80 }, (_, i) => `Ligne ${i + 1} du matin, jambes lourdes et tête claire aujourd’hui.`).join('\n');
    await field.fill(`${long}\nIl faut appeler le garage`);
    await field.press('Control+End');
    await field.pressSequentially(' à 14 h');
    await wait(button(/^Étiquette /), 'étiquettes sans sélection');
    if (await button(/^Ajouter la tâche/).count()) report(where.current, 'tâche de trop', 'proposée sans sélection');
    await shot('3-ecrire');
    const words = 'appeler le garage à 14 h'.length;
    await page.keyboard.down('Shift');
    for (let i = 0; i < words; i++) await page.keyboard.press('ArrowLeft');
    await page.keyboard.up('Shift');
    await wait(button('Ajouter la tâche : Appeler le garage à 14 h'), '« + Tâche » avec le texte sélectionné');
    if (await button(/^Étiquette /).count()) report(where.current, 'deux rangées', 'les étiquettes restent sous « + Tâche »');
    await shot('3-selection');
    const view = await field.evaluate((e) => ({ under: e.scrollHeight - e.clientHeight - e.scrollTop, scrolls: e.scrollHeight > e.clientHeight, bottom: e.getBoundingClientRect().bottom }));
    if (!view.scrolls || view.under > 30) report(where.current, 'curseur caché', `la dernière ligne est ${Math.round(view.under)} px sous le champ`);
    for (const loc of [button(/^Ajouter la tâche/), button('Terminé')]) {
      const b = await loc.boundingBox();
      if (!b || b.y < 0 || b.y + b.height > kb.height + 1) report(where.current, 'sous le clavier', `« ${await loc.getAttribute('aria-label')} »`);
      if (b && b.height < 44) report(where.current, 'zone de toucher', `« ${await loc.getAttribute('aria-label')} » : ${b.height} px`);
      if (b && b.y > 100 && b.y < view.bottom - 1) report(where.current, 'texte recouvert', `« ${await loc.getAttribute('aria-label')} »`);
    }
    await button(/^Ajouter la tâche/).dblclick();
    await gone(button(/^Ajouter la tâche/), 'la tâche déjà ajoutée se propose encore');
    await wait(seen('Dans ta journée'), 'retour après l’ajout');
    if (!(await field.inputValue()).endsWith('Il faut appeler le garage à 14 h')) report(where.current, 'texte changé', 'la sélection a quitté le texte');
    await field.press('Control+End');
    await wait(button(/^Étiquette /), 'étiquettes revenues, sélection quittée');
    const tagBox = await button(/^Étiquette /).first().boundingBox();
    if (!tagBox || tagBox.height < 44 || tagBox.y + tagBox.height > kb.height + 1) report(where.current, 'étiquettes sous le clavier', JSON.stringify(tagBox));

    step('étiquettes');
    const names = () => button(/^Étiquette /).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const before = await names();
    await button('Étiquette fatigue').click();
    await page.waitForTimeout(600);
    if ((await button('Étiquette fatigue').getAttribute('aria-selected')) !== 'true') report(where.current, 'étiquette', '« fatigue » pas choisie');
    if ((await names()).join() !== before.join()) report(where.current, 'étiquettes déplacées', 'l’ordre a changé sous le doigt');
    if ((await field.inputValue()).includes('#')) report(where.current, 'texte changé', 'l’étiquette s’est écrite dans le texte');
    await shot('etiquettes');
    await button('Ajouter une étiquette').click();
    const own = page.getByLabel('Nouvelle étiquette', { exact: true }).filter({ visible: true });
    await own.fill('Mal de tête');
    await shot('etiquette');
    await own.press('Enter');
    await wait(button('Étiquette mal-de-tête'), 'étiquette créée');
    if (!(await field.evaluate((e) => e === document.activeElement))) report(where.current, 'curseur', 'le texte n’a pas repris le curseur après l’étiquette');
    await page.setViewportSize(full);

    step('terminé');
    await page.keyboard.press('Escape'); // retour d'Android : comme « Terminé », l'écran reste
    await wait(close, 'écran après le retour');
    if (await field.count()) report(where.current, 'retour', 'le texte est resté en plein écran');
    const preview = button(/^Texte du matin : /);
    await wait(preview, 'texte replié');
    const h = await preview.locator('div').first().evaluate((e) => e.getBoundingClientRect().height);
    if (Math.abs(h - 104) > 2) report(where.current, 'texte replié', `${h} px au lieu de 4 lignes (104)`);
    await wait(page.getByText(/^\d+ mots\s+#fatigue #mal-de-tête$/).filter({ visible: true }), 'nombre de mots et étiquettes choisies');
    if (await button(/^Étiquette /).count()) report(where.current, 'étiquettes', 'la rangée reste affichée une fois le texte terminé');
    const twins = await page.locator('[role=dialog]').getByRole('button', { name: /^Appeler le garage à 14 h, sans horaire\. Cocher$/ }).filter({ visible: true }).count();
    if (twins !== 1) report(where.current, 'tâche', `« Appeler le garage à 14 h » ${twins} fois (attendu : 1)`);
    await shot('4-termine');
    await preview.click();
    await field.waitFor({ timeout: 10_000 });
    if (await field.evaluate((e) => e === document.activeElement)) report(where.current, 'clavier', 'relire un texte ouvre le clavier');
    // Étiquette en cours de frappe : le retour d'Android la garde, comme « Terminé ».
    await button('Ajouter une étiquette').click();
    await own.fill('réveil dur');
    await page.keyboard.press('Escape');
    await wait(page.getByText(/#mal-de-tête #réveil-dur$/).filter({ visible: true }), 'étiquette en cours de frappe gardée par le retour');
    // Champ de tâche en bas de l'écran, clavier ouvert.
    await page.setViewportSize(kb);
    await button('Nouvelle tâche').last().click();
    const task = page.getByLabel('Ajouter une tâche', { exact: true }).filter({ visible: true }).last();
    await task.fill('Acheter du pain');
    const [tb, gb] = [await task.boundingBox(), await button('C’est parti').boundingBox()];
    if (!tb || !gb || tb.y < 0 || tb.y + tb.height > gb.y + 1) report(where.current, 'champ sous le clavier', '« Ajouter une tâche » est caché par « C’est parti »');
    await task.press('Enter');
    await wait(button('Acheter du pain, sans horaire. Cocher'), 'tâche ajoutée par « + »');
    await page.setViewportSize(full);

    step('fermer puis c’est parti');
    await close.click();
    await gone(close, 'écran fermé');
    await yellow('Continuer : Prépare ta journée');
    await button('Continuer : Prépare ta journée').click();
    await button('C’est parti').click();
    await gone(close, 'écran fermé par « C’est parti »');
    await wait(seen('Routine faite, à 07:00'), 'l’activité suivante reprend le ciel');
    const note = button(/^Texte du matin, 06:40 : Ligne 1 du matin/);
    await wait(note, 'texte dans les notes du jour, avec son heure');
    await note.scrollIntoViewIfNeeded();
    await shot('5-notes');
    await today('06:50');
    await wait(seen('Routine faite, à 07:00'), 'plus proposé après « C’est parti », appli rouverte');
    await note.click();
    await wait(close, 'écran rouvert par la note');
    await wait(button(/^Texte du matin : .*Ligne 80 du matin/s), 'texte de la base, en entier');
    // Une séance lancée d'ici s'ouvre devant, pas derrière la fenêtre.
    step('séance lancée d’ici');
    await button('Pull A, 07:00 à 08:00. Ouvrir').last().click();
    await btn(page, 'Commencer la séance').click();
    await wait(button('Valider la série'), 'séance ouverte');
    await gone(close, 'l’écran cache la séance');

    step('recherche');
    for (const q of ['garage à 14 h', '#mal-de-tête']) {
      await page.goto(`${BASE}/journal?q=${encodeURIComponent(q)}&t=1`);
      await wait(page.getByText(/25/).filter({ visible: true }), `jour trouvé par « ${q} »`);
      if (await page.getByText(/Aucun (résultat|jour)/).filter({ visible: true }).count()) report(where.current, 'recherche', `« ${q} » ne trouve rien`);
      await shot(q.startsWith('#') ? 'recherche-etiquette' : 'recherche-mot');
    }

    step('nouvelle habitude dans la routine');
    await page.goto(`${BASE}/reglages/matin`);
    await button('+ Ajouter une étape').click();
    await wait(button('Fermer Ajouter une étape'), 'écran « Ajouter une étape »');
    await button('Nouvelle habitude').click();
    const name = habitName(page);
    await name.waitFor({ timeout: 10_000 });
    await page.setViewportSize(kb);
    await name.scrollIntoViewIfNeeded();
    await name.fill('Boire de l’eau');
    // La fiche monte encore quand le champ apparaît : sa place finale est attendue (3 s au plus), un champ vraiment caché reste signalé.
    let hidden = true;
    for (let i = 0; i < 20 && hidden; i++) {
      if (i) await page.waitForTimeout(150);
      const [nb, ab] = [await name.boundingBox(), await button('Commencer').boundingBox()];
      hidden = !nb || !ab || nb.y < 0 || nb.y + nb.height > ab.y + 1 || ab.y + ab.height > kb.height;
    }
    if (hidden) report(where.current, 'champ sous le clavier', 'nom de l’habitude ou « Commencer »');
    await page.setViewportSize(full);
    await yellow('Commencer');
    await shot('6-etape');
    await button('Commencer').click();
    await wait(button('Étape 5, Boire de l’eau. Régler'), 'habitude créée et ajoutée d’un coup');

    step('c’est parti sans texte');
    await today('06:40', 'preparer');
    await tick('Étirements');
    await tick('Push ups');
    await openTile(page, 'Check-in');
    await button('Énergie bonne').click();
    await button('Enregistrer').click();
    await wait(button('Commencer : Prépare ta journée'), '« Prépare ta journée » dans le ciel');
    const toWrite = button('Écrire le texte du matin');
    if (await toWrite.count()) report(where.current, 'ligne trop tôt', '« Écrire le texte du matin » avant « C’est parti »');
    await button('Commencer : Prépare ta journée').click();
    await button('C’est parti').click();
    await gone(close, 'écran fermé par « C’est parti »');
    await wait(toWrite, 'ligne « Écrire le texte du matin » dans Notes repliées');
    if ((await button('Notes').getAttribute('aria-expanded')) !== 'false') report(where.current, 'notes', 'elles ne sont pas repliées');
    if (await button(/ : Prépare ta journée$/).count()) report(where.current, 'reproposé', 'le ciel propose encore « Prépare ta journée »');
    await toWrite.scrollIntoViewIfNeeded();
    await shot('7-a-ecrire');
    for (const [go, back] of [['Jour précédent', 'Jour suivant'], ['Jour suivant', 'Jour précédent']]) {
      await button(go).click();
      await wait(button('Revenir à aujourd\'hui'), 'autre jour affiché');
      if (await toWrite.count()) report(where.current, 'ligne de trop', `« Écrire le texte du matin » après « ${go} »`);
      await button(back).click();
      await gone(button('Revenir à aujourd\'hui'), 'retour au jour même');
    }
    await today('09:20'); // appli rouverte plus tard
    await wait(toWrite, 'ligne gardée, appli rouverte');
    await toWrite.click();
    await wait(close, 'écran ouvert par la ligne');
    await page.locator('[role=dialog]').getByRole('button', { name: 'Écrire le texte du matin', exact: true }).click();
    await field.fill('Bien dormi, jambes légères.');
    await button('Terminé').click();
    await close.click();
    await gone(close, 'écran fermé');
    const late = button('Texte du matin, 09:20 : Bien dormi, jambes légères.. Ouvrir');
    await wait(late, 'texte écrit, dans Notes');
    await gone(toWrite, 'la ligne grise reste sous le texte écrit');
    await late.scrollIntoViewIfNeeded();
    await shot('8-ecrit');
    await today('09:30');
    await wait(late, 'texte enregistré, appli rouverte');
    if (await toWrite.count()) report(where.current, 'ligne de trop', 'la ligne grise revient malgré le texte');
    await context.close();
  }));
}
