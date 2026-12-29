import { together } from '../lanceur.mjs';
import { BASE, MORNING, OUT, btn, check, gotoToday, report, waitReady, watchConsole } from '../outils.mjs';

const RETEX = 'Coudes serrés, pause en bas, et reste à 62,5 kg tant que la quatrième ne passe pas à huit.';
/** Écrans utiles : petit téléphone, celui de l'utilisateur, et un grand. */
const SIZES = [{ width: 360, height: 640 }, { width: 393, height: 713 }, { width: 393, height: 852 }];

/**
 * En pleine séance (lot 65b1) : série et repos tiennent sans défiler, même avec un long retex ; chiffres centrés l'un sous
 * l'autre, unités sur leur ligne ; « Modifier » ouvre l'écran de la préparation, hors programme aussi ; la flèche ramène
 * à Séances et la séance continue ; un réglage pas enregistré demande avant d'être perdu.
 */
export async function pleineSeancePass(browser) {
  await together(SIZES.map(async (viewport) => {
    const context = await browser.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const size = `${viewport.width}x${viewport.height}`;
    const step = (t) => (where.current = `En pleine séance · ${size} · ${t}`);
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
      await page.screenshot({ path: `${OUT}/pleine-${size}-${name}.png` });
    };
    const seen = (t) => (typeof t === 'string' ? page.getByText(t, { exact: true }) : page.getByText(t)).filter({ visible: true });
    const has = (t, what) => seen(t).last().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const none = async (t, what) => {
      if (await seen(t).count()) report(where.current, 'texte en trop', `« ${t} » affiché ${what}`);
    };
    const row = (re) => page.getByRole('button', { name: re }).filter({ visible: true }).last();
    const validate = btn(page, 'Valider la série');
    const skip = btn(page, 'Passer le repos');
    const resume = btn(page, 'Reprendre la séance');
    /** Rien à faire défiler autour de `loc`, une fois le ciel posé : il cède sa place juste après l'arrivée du texte. */
    const still = async (loc, what) => {
      let over;
      for (let i = 0; i < 20; i++) {
        over = await loc.evaluate((e) => {
          for (let p = e.parentElement; p; p = p.parentElement) if (['auto', 'scroll'].includes(getComputedStyle(p).overflowY)) return p.scrollHeight - p.clientHeight;
          return null;
        });
        if (over !== null && over <= 1) break;
        await page.waitForTimeout(250);
      }
      if (over === null) report(where.current, 'contrôle', `${what} : zone à défiler introuvable`);
      else if (over > 1) report(where.current, 'écran qui défile', `${what} : ${over} px de trop`);
    };
    const modify = async () => {
      await btn(page, 'Options de la séance').click();
      await btn(page, 'Modifier la séance').click();
      await resume.waitFor({ timeout: 15_000 });
    };

    await later(0);
    await page.goto(`${BASE}/?seed=programme-regle`);
    await waitReady(page);
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Commencer Pull A').click({ timeout: 60_000 });
    await validate.waitFor({ timeout: 30_000 });

    step('série');
    await btn(page, 'Ajouter un retex').waitFor().catch(() => report(where.current, 'retex caché', '« Ajouter un retex » absent sous l’exercice'));
    await still(btn(page, 'Une répétition de plus'), 'la série');
    await shot('serie');

    step('chiffres');
    for (let i = 0; i < 5; i++) await btn(page, '2,5 kg de plus').click();
    const place = (label, unit) =>
      page.getByLabel(label, { exact: true }).filter({ visible: true }).last().evaluate((e, u) => {
        const box = e.getBoundingClientRect();
        const text = [...e.parentElement.querySelectorAll('*')].find((x) => !x.children.length && x.textContent === u);
        // Ligne d'écriture : un repère de hauteur nulle posé dans le texte ; pour le champ, dans une copie de son texte.
        const base = (node) => {
          const mark = document.createElement('span');
          mark.style.cssText = 'display:inline-block;width:0;height:0';
          node.append(mark);
          const y = mark.getBoundingClientRect().bottom;
          mark.remove();
          return y;
        };
        const css = getComputedStyle(e);
        const copy = document.createElement('div');
        copy.style.cssText = `position:fixed;left:0;top:0;font:${css.font};line-height:normal;white-space:nowrap`;
        copy.textContent = e.value;
        document.body.append(copy);
        const r = copy.getBoundingClientRect();
        const inner = base(copy) - r.top - r.height / 2;
        copy.remove();
        const border = parseFloat(css.borderBottomWidth) || 0;
        return { center: box.left + box.width / 2, digits: box.top + (box.height - border) / 2 + inner, unit: text ? base(text) : null, right: text?.getBoundingClientRect().right ?? 0 };
      }, unit);
    const kilos = await place('Kilos', 'kg');
    const reps = await place('Répétitions', 'reps');
    if (Math.abs(kilos.center - reps.center) > 1 || Math.abs(kilos.center - viewport.width / 2) > 1) report(where.current, 'chiffres décalés', `milieu des kilos à ${kilos.center}, des répétitions à ${reps.center}`);
    for (const [name, p] of [['kg', kilos], ['reps', reps]]) if (p.unit === null || Math.abs(p.unit - p.digits) > 2) report(where.current, 'unité décalée', `« ${name} » à ${p.unit}, chiffre à ${p.digits}`);
    await still(btn(page, 'Une répétition de plus'), 'la série avec du lest');
    await shot('lest');
    await validate.click();
    await skip.waitFor({ timeout: 15_000 });

    step('repos');
    await has('Série 2 sur 4, tractions', 'au repos');
    await still(seen('Série 2 sur 4, tractions').last(), 'le repos');
    await btn(page, 'Voir tous les exercices à venir').waitFor().catch(() => report(where.current, 'suite absente', 'la suite de la séance n’est pas annoncée'));
    await shot('repos');
    // « Alarmes et rappels » refusée : une ligne de plus, la suite se raccourcit au lieu de sortir de l'écran.
    await btn(page, 'Retour').click();
    await btn(page, 'Reprendre Pull A').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'retour', 'la flèche ne ramène pas à Séances'));
    await page.evaluate(() => localStorage.setItem('aube-alarmes-refusees', '1'));
    await btn(page, 'Reprendre Pull A').click();
    await skip.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'repos perdu', 'le repos ne continue pas pendant qu’on est dans Séances'));
    await has('Bip à l’heure même en veille : autoriser les alarmes', 'au repos');
    await still(seen('Série 2 sur 4, tractions').last(), 'le repos avec la ligne des alarmes');
    await shot('repos-serre');
    await btn(page, 'Voir tous les exercices à venir').click();
    await has('Gainage', 'dans la suite dépliée');
    // Tout tient, le ciel se réduit. Avant, la prochaine série était coupée en deux sous le ciel, ou le chrono par elle.
    await still(seen('Série 2 sur 4, tractions').last(), 'la suite dépliée');
    const clockBox = await seen(/^\d:\d\d$/).first().boundingBox();
    const nextBox = await seen('Série 2 sur 4, tractions').last().boundingBox();
    if (!clockBox || !nextBox || clockBox.y + clockBox.height > nextBox.y + 1) report(where.current, 'chrono coupé', `le chrono finit à ${clockBox && Math.round(clockBox.y + clockBox.height)}, la prochaine série commence à ${nextBox && Math.round(nextBox.y)}`);
    await none('Retex, tractions', 'dans la suite dépliée');
    await shot('suite-depliee');
    await page.evaluate(() => localStorage.removeItem('aube-alarmes-refusees'));
    await skip.click();

    step('long retex');
    await btn(page, 'Ajouter un retex').click();
    await page.getByLabel('Une phrase pour la prochaine fois', { exact: true }).fill(RETEX);
    await btn(page, 'Enregistrer').click();
    await has(RETEX, 'sous l’exercice');
    await still(btn(page, 'Une répétition de plus'), 'la série avec un long retex');
    await shot('long-retex');

    step('modifier');
    await modify();
    for (const t of ['Séance en cours', 'Modifier Pull A', 'Tes séries notées restent, quel que soit l’ordre.', '1 sur 4 faites']) await has(t, 'pendant la séance');
    for (const t of ['Séance du bloc', 'Mercredi 25 novembre', 'Supprimer la séance']) await none(t, 'pendant la séance');
    await shot('modifier');
    // Le dernier exercice, ouvert : tous ses réglages au-dessus du bouton.
    await row(/^Gainage, /).click();
    await page.waitForTimeout(700); // la page remonte
    const last = await btn(page, 'Retirer l’exercice').boundingBox();
    const foot = await resume.boundingBox();
    if (!last || last.y + last.height > foot.y + 1) report(where.current, 'réglages cachés', `« Retirer l’exercice » finit à ${last && Math.round(last.y + last.height)}, le bouton commence à ${Math.round(foot.y)}`);
    await shot('modifier-ouvert');
    await btn(page, 'Séries moins').click();
    await btn(page, 'Retour').click();
    await btn(page, 'Continuer').click();
    await btn(page, 'Continuer').waitFor({ state: 'detached' });
    await btn(page, 'Retour').click();
    await btn(page, 'Abandonner').click();
    await validate.waitFor({ timeout: 15_000 });
    await has('Exercice 1 sur 5, série 2 sur 4', 'après « Abandonner »');
    // Rien de changé : ni question, ni enregistrement.
    await modify();
    await resume.click();
    await validate.waitFor({ timeout: 15_000 });
    await none('Tu changes quoi ?', 'sans rien changer');

    // Hors programme : la même fiche, vue sur le téléphone de l'utilisateur seulement (gros jeu de données, long à poser).
    if (viewport.height !== 713) return context.close();
    step('hors programme');
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    const open = async (action) => {
      await gotoToday(page);
      await page.getByRole('button', { name: /^Séance haut du corps, sans horaire\. Ouvrir$/ }).click();
      await btn(page, action).click({ timeout: 15_000 });
    };
    await open('Modifier les exercices');
    await has('Séance haut du corps', 'en préparant');
    for (const t of ['Séance du bloc', 'Supprimer la séance']) await none(t, 'hors programme');
    await row(/^Pompes, /).click();
    await btn(page, 'Répétitions plus').click();
    await shot('hors-programme');
    await btn(page, 'Enregistrer').click();
    await btn(page, 'Les prochaines fois aussi').waitFor();
    await shot('hors-programme-question');
    await btn(page, 'Les prochaines fois aussi').click();
    await btn(page, 'Commencer la séance').click({ timeout: 15_000 });
    await validate.waitFor({ timeout: 15_000 });
    const got = await page.getByLabel('Répétitions', { exact: true }).filter({ visible: true }).last().inputValue();
    if (got !== '16') report(where.current, 'réglage perdu', `${got} répétitions au lieu de 16`);
    // L'autre séance de la même liste a changé aussi.
    await page.goto(`${BASE}/modeles`);
    await btn(page, 'Modifier le modèle Haut du corps').click({ timeout: 60_000 });
    await has(/^4 × 16/, 'dans la liste des prochaines fois');
    await context.close();
  }));
}
