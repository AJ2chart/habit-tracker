import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, check, habitName, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 56b (?seed=rampe) : gérer ses habitudes depuis leur écran. « N jours sans », ancrées en bas de la semaine, paliers du
 * chemin, « ··· », la même fiche pour créer, modifier et reprendre, « Trop haut ? », en 390 et 360 px.
 */
export async function rampePass(browser) {
  await together(['maquette', 'petit'].map(async (vp) => {
    const { width, height } = VIEWPORTS[vp];
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (t) => (where.current = `rampe · ${width} px · ${t}`);
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
    const wait = (loc, what) => loc.first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'absent', what));
    const gone = (loc, what) => loc.first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'resté', what));
    const name = habitName(page);
    const input = (label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
    const small = page.getByRole('switch', { name: 'Démarrer petit' }).filter({ visible: true });
    const shot = async (n) => {
      await page.waitForTimeout(1100); // fin de la marche du randonneur
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/rampe-${width}-${n}.png` });
    };
    /** Le bouton qui valide tient à l'écran ; `on` : il est actif. */
    const submit = async (label, on) => {
      await page.waitForTimeout(600); // fin de l'ouverture
      const b = await button(label).boundingBox();
      if (!b || b.y < 0 || b.y + b.height > height) report(where.current, 'bouton hors d’écran', `« ${label} » pas visible`);
      if ((await button(label).isEnabled()) !== on) report(where.current, 'bouton', `« ${label} » ${on ? 'éteint' : 'actif'}`);
    };
    const manage = async (habit, action) => {
      await button(`Gérer ${habit}`).click();
      await button(`${action} : ${habit}`).click();
    };
    const open = async (habit) => {
      await page.goto(`${BASE}/analyse-habitudes`);
      await button(new RegExp(`^${habit}(,| :)`)).click({ timeout: 60_000 });
    };

    await page.clock.setFixedTime(new Date('2026-11-29T20:30:00')); // dimanche
    await page.goto(`${BASE}/?seed=rampe`);
    await waitReady(page);

    step('semaine');
    await page.goto(`${BASE}/analyse-habitudes`);
    for (const t of ['Lever-tôt été comme hiver', '3 jours sans', 'Aujourd’hui, tu la fais.', 'Ancrées', 'Méditation', 'Écrire']) await wait(seen(t), `« ${t} »`);
    for (const h of ['Méditation', 'Écrire']) if (await button(`${h}. Ouvrir`).count()) report(where.current, 'ancrée', `« ${h} », ancrée, encore dans le ciel`);
    const color = (loc) => loc.first().evaluate((e) => getComputedStyle(e).color);
    if ((await color(seen('0 sur 7'))) === (await color(seen('6 sur 7').last()))) report(where.current, 'ancrée', 'l’ancrée qui n’est plus tenue n’est pas en rouge');
    await shot('semaine');

    step('paliers');
    await button(/^Lire : /).click();
    for (const t of ['Lire 5 pages, après le dîner', '21 jours sur 66', '5 pages', '10 pages', '20 pages', 'ancrée']) await wait(seen(t), `« ${t} »`);
    if ((await color(seen('5 pages'))) === (await color(seen('10 pages')))) report(where.current, 'paliers', 'le palier du moment ne ressort pas');
    await shot('lire');
    // 22e jour fait : le palier suivant.
    await button('Dimanche 29 novembre : pas noté').click();
    await button('Fait').click();
    await wait(seen('Lire 10 pages, après le dîner'), 'palier suivant à 22 jours');
    if ((await color(seen('5 pages'))) !== (await color(seen('20 pages')))) report(where.current, 'paliers', '« 5 pages » reste blanc au palier suivant');
    await shot('palier-2');
    await button('Fait').click();
    await wait(seen('21 jours sur 66'), 'jour effacé');

    step('menu');
    await button('Gérer Lire').click();
    await wait(button('Arrêter : Lire'), '« Arrêter »');
    // Panneau uni, sans dégradé gris ni poignée (« ancienne DA »).
    const panel = await button('Arrêter : Lire').evaluate((e) => {
      while (e && getComputedStyle(e).borderTopLeftRadius !== '22px') e = e.parentElement;
      return e && `${getComputedStyle(e).backgroundColor} ${getComputedStyle(e).backgroundImage}`;
    });
    if (panel !== 'rgb(20, 20, 22) none') report(where.current, 'ancien style', `panneau : ${panel}`);
    await shot('menu');
    await button('Arrêter : Lire').click();
    await wait(seen('Elle quitte tes habitudes. Son historique reste.'), 'explication avant d’arrêter');
    await shot('arreter');
    await button('Garder : Lire').click();
    await gone(button('Garder : Lire'), 'panneau après « Garder »');
    await wait(seen('21 jours sur 66'), '« Garder » laisse l’habitude');
    await manage('Lire', 'Planifier');
    await wait(page.getByLabel('Titre du bloc'), 'fiche du bloc');
    if ((await page.getByLabel('Titre du bloc').inputValue()) !== 'Lire') report(where.current, 'planifier', 'le nom n’est pas dans la fiche du bloc');
    await button('Annuler et fermer la fiche').click();
    await gone(page.getByLabel('Titre du bloc'), 'fiche du bloc');

    step('modifier');
    await manage('Lire', 'Modifier');
    await name.waitFor({ timeout: 15_000 });
    await wait(seen('Un palier de plus tous les 22 jours faits.'), 'rythme des paliers');
    for (const [l, v] of [['Après quoi ?', 'le dîner'], ['Je démarre à', '5'], ['Allure de croisière', '20'], ['Unité', 'pages']]) if ((await input(l).inputValue()) !== v) report(where.current, 'préremplissage', `« ${l} » : ${await input(l).inputValue()} au lieu de ${v}`);
    await submit('Enregistrer', false);
    await shot('modifier');
    await input('Je démarre à').fill('20');
    await wait(seen('Le départ doit être plus petit que l’allure de croisière.'), 'départ trop haut');
    await submit('Enregistrer', false);
    await shot('depart-trop-haut');
    await input('Unité').fill('');
    await input('Je démarre à').fill('5');
    await wait(seen('Il faut un départ, une allure et une unité (pages, min).'), 'unité manquante');
    await page.keyboard.press('Escape');
    await wait(seen(/^Abandonner les modifications/), 'question au retour');
    await button('Continuer').click();
    if ((await input('Unité').inputValue()) !== '') report(where.current, 'saisie perdue', '« Continuer » a perdu la saisie');
    await page.keyboard.press('Escape');
    await button('Abandonner').click();
    await gone(name, 'fiche après « Abandonner »');
    await wait(seen('10 pages'), 'paliers gardés après « Abandonner »');
    // Autres chiffres : le chemin continue ; paliers retirés : aussi ; remis : il repart à 0.
    await manage('Lire', 'Modifier');
    await input('Allure de croisière').fill('45');
    await button('Moins souvent').click();
    await wait(seen('6 par semaine'), 'objectif baissé');
    await button('Plus souvent').click();
    await submit('Enregistrer', true);
    await button('Enregistrer').click();
    await wait(seen('45 pages'), 'nouvelle allure');
    await wait(seen('21 jours sur 66'), 'chemin gardé avec d’autres chiffres');
    await manage('Lire', 'Modifier');
    await small.click();
    await button('Enregistrer').click();
    await gone(name, 'fiche');
    await wait(seen('Lire, après le dîner'), 'nom sans palier');
    if (await seen('45 pages').count()) report(where.current, 'paliers', 'paliers retirés encore affichés');
    await wait(seen('21 jours sur 66'), 'chemin gardé sans paliers');
    await manage('Lire', 'Modifier');
    await small.click();
    for (const [l, v] of [['Je démarre à', '5'], ['Allure de croisière', '20'], ['Unité', 'pages']]) await input(l).fill(v);
    await wait(seen('Le chemin repart à 0. Tes 21 jours faits restent au calendrier.'), 'chemin remis à 0, annoncé');
    // Ce qui va se passer se lit en entier au-dessus du bouton, sans défiler.
    const [told, go] = [await seen(/^Le chemin repart à 0/).boundingBox(), await button('Enregistrer').boundingBox()];
    if (!told || !go || told.y + told.height > go.y) report(where.current, 'texte caché', `« Le chemin repart à 0… » passe sous « Enregistrer » de ${Math.round(told.y + told.height - go.y)} px`);
    await shot('repart-a-0');
    await button('Enregistrer').click();
    await wait(seen('0 jour sur 66'), 'chemin remis à 0');
    await wait(button('Samedi 28 novembre : fait'), 'jours faits gardés au calendrier');
    await shot('zero');

    step('66 jours, pas ancrée');
    await open('Marcher');
    await wait(seen('66 jours sur 66'), '66 jours');
    await wait(seen(/^Pas encore ancrée\s: 1 jour fait sur les 30 derniers, il en faut 21\.$/), 'pourquoi elle n’est pas ancrée');
    await shot('pas-ancree');

    step('ancrée');
    await open('Méditation');
    await wait(seen('Ancrée'), '« Ancrée »');
    if (await seen('ancrée').count()) report(where.current, 'sommet', '« ancrée » encore à atteindre');
    await shot('ancree');

    step('reprendre');
    await page.goto(`${BASE}/analyse-habitudes`);
    await button('Nouvelle habitude').click({ timeout: 60_000 });
    await name.waitFor({ timeout: 15_000 });
    await submit('Commencer', false);
    await shot('fiche-vide');
    await name.fill('COURIR');
    await wait(seen('Tu la reprends avec tes 11 jours faits.'), 'reprise annoncée');
    await shot('reprise');
    await submit('Commencer', true);
    await button('Commencer').click();
    await button(/^COURIR : /).click();
    await wait(seen('11 jours sur 66'), 'historique repris');
    await shot('reprise-page');

    // Nom, moment et unité très longs : rien ne se touche, l'aperçu non plus.
    step('textes longs');
    await page.goto(`${BASE}/analyse-habitudes`);
    await button('Nouvelle habitude').click({ timeout: 60_000 });
    await name.fill('Anticonstitutionnellementpasdutout et une habitude au nom vraiment très long, 80');
    await input('Après quoi ?').fill('le petit-déjeuner pris à la maison le mat');
    await small.click();
    for (const [l, v] of [['Je démarre à', '1000'], ['Allure de croisière', '9999'], ['Unité', 'pompes sur les genoux']]) await input(l).fill(v);
    await submit('Commencer', true);
    await shot('long-fiche');
    await button('Commencer').click();
    await gone(name, 'fiche');
    await button(/^Anticonstitutionnellementpasdutout/).last().click();
    await wait(seen('0 jour sur 66'), 'page de l’habitude au nom long');
    await shot('long-page');
    await manage('Anticonstitutionnellementpasdutout et une habitude au nom vraiment très long, 80', 'Arrêter');
    await button(/^Oui, arrêter /).waitFor();
    await page.waitForTimeout(500); // le panneau finit de monter
    await shot('arreter');
    await button(/^Oui, arrêter /).click();
    await page.waitForURL(/\/analyse-habitudes$/, { timeout: 15_000 }).catch(() => report(where.current, 'arrêter', 'le retour à la semaine ne se fait pas'));
    await gone(button(/^Anticonstitutionnellementpasdutout/), 'habitude arrêtée dans la semaine');

    step('trop haut');
    await page.goto(`${BASE}/analyse-habitudes`);
    await button('Nouvelle habitude').click({ timeout: 60_000 });
    await name.fill('Boire 8 verres d’eau');
    await button('Commencer').click();
    await gone(name, 'fiche');
    await button(/^Boire 8 verres d’eau : /).click();
    const lower = seen(/^Trop haut\s\? Repartir à 2 verres d’eau$/);
    await wait(lower, '« Trop haut ? »');
    await lower.scrollIntoViewIfNeeded();
    await shot('trop-haut');
    await lower.click();
    await name.waitFor({ timeout: 15_000 });
    for (const [l, v] of [['Nom de l’habitude', 'Boire'], ['Je démarre à', '2'], ['Allure de croisière', '8'], ['Unité', 'verres d’eau']]) if ((await input(l).inputValue()) !== v) report(where.current, 'préremplissage', `« ${l} » : ${await input(l).inputValue()} au lieu de ${v}`);
    await submit('Enregistrer', true);
    await shot('trop-haut-fiche');
    await button('Annuler et fermer la fiche').click();
    await gone(name, 'fiche');
    await wait(seen('Boire 8 verres d’eau'), 'rien ne change avant « Enregistrer »');
    await lower.click();
    await button('Enregistrer').click();
    await wait(seen('Boire 2 verres d’eau'), 'premier palier');
    if (await lower.count()) report(where.current, 'trop haut', '« Trop haut ? » reste avec des paliers');
    await shot('trop-haut-apres');
    await context.close();
  }));
}
