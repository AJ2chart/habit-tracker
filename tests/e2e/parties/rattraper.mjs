import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, check, report, trailXs, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 48d : séances ratées (`?seed=programme`, mercredi 25 nov. 2026 ; Jambes d'hier ratée, Pull B de vendredi commencée puis
 * laissée). « Supprimer » et « Annuler », « Tu la rattrapes ? » depuis la fiche, l'écran du programme et la séance libre :
 * « Oui » garde 24 séances, « Non » en compte une de plus.
 */
export async function rattraperPass(browser) {
  const open = async (vp, name) => {
    const where = { current: `Rattraper · ${name} · ${vp.width}` };
    const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date('2026-11-25T08:00:00'));
    await page.goto(`${BASE}/?seed=programme`);
    await waitReady(page);
    const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
    const has = (t, what) => seen(t).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const tab = async (total, what) => {
      await page.goto(`${BASE}/seances`);
      await seen(/^séance \d+ sur \d+$/).first().waitFor({ timeout: 60_000 });
      await page.waitForTimeout(1100);
      await has(new RegExp(`^séance \\d+ sur ${total}$`), what);
    };
    const touch = async (i, n) => {
      const line = page.getByRole('slider', { name: /^Ton programme/ }).filter({ visible: true });
      await line.scrollIntoViewIfNeeded();
      await page.mouse.click(trailXs(n, vp.width)[i], (await line.boundingBox()).y + 165);
      await has(`séance ${i + 1} sur ${n}`, 'après un toucher sur le sentier');
      await page.waitForTimeout(500);
    };
    return { context, page, where, seen, has, tab, touch };
  };
  const ask = async ({ page, has, where }) => {
    await has('Jambes d’hier n’est pas faite. Tu la rattrapes\u00a0?', 'de la question');
    await page.waitForTimeout(500);
    await check(page, where.current);
    if (await btn(page, 'Ajouter quand même').count()) report(where.current, 'deux questions', '« Séance déjà prévue » posée en plus');
  };

  const remove = async (vp) => {
    const o = await open(vp, 'supprimer');
    const { page, where, has, tab, touch, seen } = o;
    await tab(24, 'au départ');
    await touch(13, 24);
    const del = btn(page, 'Supprimer Jambes');
    const area = await del.boundingBox({ timeout: 10_000 });
    if (area.height < 44 || area.width < 44) report(where.current, 'zone de toucher', `« Supprimer » : ${area.width} × ${area.height} (44 au moins)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/rattraper-supprimer-${vp.width}.png` });
    await del.click();
    await has('Ton programme aura une séance de moins.', 'avant de supprimer');
    await btn(page, 'Oui, supprimer Jambes').click();
    await has('séance 14 sur 23', 'après « Supprimer »');
    await btn(page, 'Annuler : Supprimé').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(1000); // le soleil a fini de bouger, le bandeau est là
    await check(page, `${where.current} · bandeau`);
    await page.screenshot({ path: `${OUT}/rattraper-annuler-${vp.width}.png` });
    await btn(page, 'Annuler : Supprimé').click();
    await has('séance 14 sur 24', 'après « Annuler » (elle revient, toujours choisie)');
    // Séries notées : la question existante d'abord, rien n'est retiré avant la réponse.
    await touch(10, 24);
    await btn(page, 'Supprimer Pull B').click();
    await has('Séance déjà notée', 'avant de supprimer une séance commencée');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape'); // retour : rien n'est fait
    await page.waitForTimeout(500);
    if (!(await seen('séance 11 sur 24').count())) report(where.current, 'retiré trop tôt', 'la séance a été retirée alors que la question a été refermée');
    // Commencée vendredi, faite maintenant : la série déjà notée suit.
    await btn(page, 'Faire maintenant').click();
    await btn(page, 'Valider la série').waitFor({ timeout: 20_000 });
    await has(/^Série 2 sur 4, |série 2 sur 4$/, 'd’une séance commencée puis rattrapée');
    // Une séance à venir ne se supprime pas d'ici.
    await tab(24, 'après « Faire maintenant »');
    await touch(18, 24);
    if (await btn(page, /^Supprimer /, false).count()) report(where.current, 'bouton en trop', '« Supprimer » sur une séance à venir');
    await o.context.close();
  };

  const block = async (yes) => {
    const o = await open(VIEWPORTS.petit, `fiche, ${yes ? 'oui' : 'non'}`);
    const { page, tab, where } = o;
    await btn(page, 'Ajouter un bloc').click();
    await page.getByLabel('Titre du bloc').waitFor({ timeout: 30_000 });
    await page.getByLabel('Titre du bloc').fill('Jambes');
    await btn(page, 'Type : Séance').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await ask(o);
    if (yes) await page.screenshot({ path: `${OUT}/rattraper-question.png` });
    await btn(page, yes ? 'Oui, la rattraper' : 'Non, une de plus').click();
    const row = page.getByRole('button', { name: /^Jambes, / }).filter({ visible: true });
    await row.first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'séance absente', 'Jambes absente d’Aujourd’hui'));
    if ((await row.count()) !== 1) report(where.current, 'séance en double', `${await row.count()} « Jambes » aujourd’hui`);
    await tab(24, 'après une séance hors programme ou rattrapée');
    const beside = await btn(page, 'Modifier le bloc Jambes').count();
    if (yes ? beside : beside !== 1) report(where.current, 'hors programme', `« Jambes » ${yes ? 'est' : 'n’est pas'} à côté du programme`);
    await o.context.close();
  };

  const plan = async (yes) => {
    const o = await open(VIEWPORTS.petit, `programme, ${yes ? 'oui' : 'non'}`);
    const { page, tab } = o;
    await page.goto(`${BASE}/programmes`);
    await btn(page, /^Semaines du programme Force/, false).click();
    await btn(page, '+ Ajouter une séance').click();
    await btn(page, 'Modèle : Jambes').click();
    await btn(page, 'Enregistrer la séance').click();
    await ask(o);
    await btn(page, yes ? 'Oui, la rattraper' : 'Non, une de plus').click();
    await page.waitForTimeout(1000);
    await tab(yes ? 24 : 25, `après « ${yes ? 'Oui' : 'Non'} »`);
    await o.context.close();
  };

  // Séance libre composée depuis la fiche, au titre d'une séance ratée : rattrapée avec les exercices choisis.
  const free = async () => {
    const o = await open(VIEWPORTS.petit, 'séance libre');
    const { page, has, tab, touch } = o;
    const bloc = { title: 'Jambes', date: '2026-11-25', untimed: true, start: '', end: '', repeat: 'once', days: [], note: '', categoryId: null, reminderMin: null, kind: 'seance', work: false, measureIds: [], habitId: null, programId: null, practice: null };
    await page.goto(`${BASE}/seance-libre?bloc=${encodeURIComponent(JSON.stringify(bloc))}`);
    await btn(page, /^Ajouter Dips/, false).first().click();
    await btn(page, 'Commencer · 1 exercice').click();
    await ask(o);
    await btn(page, 'Oui, la rattraper').click();
    await btn(page, 'Valider la série').waitFor({ timeout: 20_000 }).catch(() => report(o.where.current, 'séance non ouverte', 'la séance rattrapée ne s’ouvre pas'));
    await has('Dips', 'de la séance rattrapée');
    await tab(24, 'après une séance libre rattrapée');
    await touch(12, 24);
    await o.context.close();
  };
  await together([remove(VIEWPORTS.telephone), remove(VIEWPORTS.petit), block(true), block(false)]);
  await together([plan(true), plan(false), free()]);
}
