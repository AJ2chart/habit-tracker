import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, check, closePanel, longPress, numberIs, report, waitReady, watchConsole, yellowButtons } from '../outils.mjs';

/**
 * Lot 57e1 : « Modifier » une séance de la routine, depuis l'appui long de son étape. Avant, pendant et après la séance
 * du matin, un puis deux exercices, clavier ouvert, retour avec un changement, lendemain ; et « Modifier » du bloc d'une
 * séance hors programme, qui ouvre ses exercices.
 */
export async function modifierPass(browser) {
  await together(['petit', 'telephone'].map((vp) => modifierAt(browser, VIEWPORTS[vp])));
}

async function modifierAt(browser, vp) {
  const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: '' };
  const step = (name) => (where.current = `modifier · ${name} · ${vp.width} px`);
  step('chargement');
  watchConsole(page, where);
  const seen = (text) => page.getByText(text, { exact: typeof text === 'string' }).filter({ visible: true });
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
  const wait = (loc, what) => loc.first().waitFor({ timeout: 20_000 }).then(() => true, () => (report(where.current, 'élément absent', what), false));
  const none = async (loc, what) => {
    if (await loc.count()) report(where.current, 'élément de trop', what);
  };
  const shot = async (name) => {
    await page.waitForTimeout(500); // panneau ou bandeau arrivé en place
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/modifier-${name}-${vp.width}.png` });
  };
  const at = (day, time) => page.clock.setFixedTime(new Date(`2026-11-${day}T${time}:00`));
  const today = async (label) => {
    await page.goto(`${BASE}/`);
    await wait(button(label), `étape « ${label} » sur Aujourd’hui`);
  };
  const edit = async (label, sub) => {
    await longPress(page, button(label));
    if (new URL(page.url()).pathname !== '/') report(where.current, 'toucher au relâcher', 'relâcher l’appui long a ouvert l’étape');
    await btn(page, 'Modifier : Push ups').click();
    await wait(seen(sub), `« ${sub} »`);
  };
  const save = async (message) => {
    await btn(page, 'Enregistrer').click();
    await wait(seen(message), `message « ${message} » de retour sur Aujourd’hui`);
    if (new URL(page.url()).pathname !== '/') report(where.current, 'retour', '« Enregistrer » ne revient pas à Aujourd’hui');
  };
  const reps = async (n) => {
    const field = page.getByLabel('Répétitions', { exact: true }).filter({ visible: true });
    await field.fill(n);
    await field.blur();
  };

  await at('25', '07:00');
  await page.goto(`${BASE}/?seed=matin`);
  await waitReady(page);

  // Seulement pour une étape séance ; une pratique garde son menu d'une ligne.
  step('menu');
  await today('Push ups');
  await longPress(page, button('Étirements'));
  await wait(button('Fait : Étirements'), 'menu des étirements');
  await none(button('Modifier : Étirements'), '« Modifier » sur une pratique');
  await closePanel(page, 'Fait : Étirements');
  await longPress(page, button('Push ups'));
  await wait(button('Modifier : Push ups'), '« Modifier » dans le menu de la séance');
  await wait(button('Fait : Push ups'), '« Fait » dans le menu de la séance');
  await shot('menu');
  await closePanel(page, 'Modifier : Push ups');

  // Avant la séance : un seul exercice, déjà déplié, sans poignée ; ni jour, ni heure, ni suppression.
  step('avant');
  await edit('Push ups', 'Tes changements comptent dès ce matin.');
  await wait(seen('Routine du matin'), 'barre « Routine du matin »');
  await wait(page.getByLabel('Répétitions', { exact: true }).filter({ visible: true }), 'exercice seul déjà déplié');
  await none(page.getByLabel('Déplacer Pompes', { exact: true }).filter({ visible: true }), 'poignée d’un exercice seul');
  await none(button('Supprimer la séance'), '« Supprimer la séance »');
  if (!(await btn(page, 'Enregistrer').isDisabled())) report(where.current, 'bouton actif', '« Enregistrer » sans rien avoir changé');
  await shot('avant');
  // Quitter sans rien changer ne demande rien ; avec un changement, si.
  await btn(page, 'Retour').click();
  await wait(button('Push ups'), 'retour sans question');
  await edit('Push ups', 'Tes changements comptent dès ce matin.');
  await reps('12');
  const yellow = await yellowButtons(page);
  if (yellow.join() !== 'Enregistrer') report(where.current, 'bouton jaune', `« Enregistrer » attendu seul, trouvé ${yellow.join(', ') || 'aucun'}`);
  await shot('change');
  await btn(page, 'Retour').click();
  await wait(seen('Abandonner les modifications\u00a0?'), 'question en quittant');
  await shot('quitter');
  await btn(page, 'Continuer').click();
  await wait(button('Pompes, 2 × 12'), 'changement gardé après « Continuer »');
  // Clavier ouvert (hauteur réduite) : le dernier champ et « Enregistrer » restent visibles.
  step('clavier');
  const low = Math.round(vp.height * 0.55);
  await page.setViewportSize({ width: vp.width, height: low });
  const note = page.getByLabel('Note pour Pompes', { exact: true }).filter({ visible: true });
  await note.focus();
  await page.waitForTimeout(400);
  const [field, bottom] = [await note.boundingBox(), await btn(page, 'Enregistrer').boundingBox()];
  if (!field || !bottom || field.y < 0 || field.y + field.height > bottom.y + 2 || bottom.y + bottom.height > low + 2) report(where.current, 'champ sous le clavier', 'la note ou « Enregistrer » est caché');
  await page.screenshot({ path: `${OUT}/modifier-clavier-${vp.width}.png` });
  await note.blur();
  await page.setViewportSize(vp);
  step('avant · enregistré');
  await save('Push ups\u00a0: 2 × 12 dès ce matin');
  await shot('message');

  // Pendant : la séance de ce matin propose 12 ; commencée, elle garde son prévu.
  step('pendant');
  await button('Push ups').click();
  await wait(button('Valider la série'), 'écran de la séance');
  await numberIs(page, where, 'Répétitions', '12', 'dès ce matin');
  await btn(page, 'Valider la série').click();
  await wait(button('Passer le repos'), 'repos');
  await today('Push ups');
  await edit('Push ups', 'Déjà commencé : ça comptera dès demain.');
  await shot('pendant');
  await reps('15');
  await save('Push ups\u00a0: 2 × 15 dès demain');
  await button('Push ups').click();
  if (await button('Passer le repos').waitFor({ timeout: 5_000 }).then(() => true, () => false)) await btn(page, 'Passer le repos').click();
  await wait(seen(/série 2 sur 2$/), 'série déjà notée gardée');
  await numberIs(page, where, 'Répétitions', '12', 'pour la séance commencée avant le changement');

  // Après : cochée ; un deuxième exercice arrive, les poignées avec lui.
  step('après');
  await today('Push ups');
  await longPress(page, button('Push ups'));
  await btn(page, 'Fait : Push ups').click();
  await wait(button('Push ups, fait'), 'étape cochée');
  await edit('Push ups, fait', 'Déjà fait : ça comptera dès demain.');
  await btn(page, 'Ajouter un exercice').click();
  await page.getByLabel('Chercher ou créer un exercice', { exact: true }).filter({ visible: true }).fill('Dips');
  await btn(page, 'Créer « Dips »').click();
  await btn(page, 'Ajouter 1 exercice').click();
  await wait(page.getByLabel('Déplacer Pompes', { exact: true }).filter({ visible: true }), 'poignée dès qu’il y a deux exercices');
  await shot('deux');
  await save('Push ups\u00a0: changé dès demain');
  await shot('message-demain');
  await edit('Push ups, fait', 'Déjà fait : ça comptera dès demain.');
  if ((await button(/^(Pompes|Dips), /).count()) !== 2) report(where.current, 'exercices', 'les deux exercices ne sont pas là en rouvrant');
  await none(page.getByLabel('Répétitions', { exact: true }).filter({ visible: true }), 'exercice déplié alors qu’il y en a deux');
  await btn(page, 'Retour').click();

  // Hier garde le sien, sans « Modifier » ; demain propose la nouvelle liste.
  step('jours');
  await btn(page, 'Jour précédent').click();
  await wait(seen("Revenir à aujourd'hui"), 'la veille');
  await at('26', '07:00');
  await today('Push ups');
  await button('Push ups').click();
  await wait(seen(/série 1 sur 2$/), 'séance du lendemain');
  await numberIs(page, where, 'Répétitions', '15', 'le lendemain');

  // Le bloc d'une séance hors programme : « Modifier » ouvre ses exercices, l'heure se règle de là.
  step('bloc');
  await today('Push ups');
  await longPress(page, button(/^Pull A/));
  await btn(page, 'Modifier : Pull A').click();
  await wait(button('Pompes, 2 × 10'), 'exercices du bloc');
  await shot('bloc');
  // L'après-midi, « ce matin » serait faux.
  step('après-midi');
  await at('26', '14:00');
  await today(/^Routine du matin, .*Ouvrir/);
  await btn(page, 'Voir les étapes').click();
  await edit('Push ups', 'Tes changements comptent dès aujourd’hui.');
  await page.goto(`${BASE}/routine-seance?seance=inconnue&etape=x`);
  await wait(seen('Cette séance n’existe plus.'), 'séance inconnue');
  await check(page, where.current);
  await context.close();
}
