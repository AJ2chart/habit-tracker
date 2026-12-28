import { BASE, MORNING, OUT, VIEWPORTS, btn, check, gotoToday, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 23c : notes du bloc-notes du jour dans « Notes du jour » (icône carnet, toucher = ouvrir la note) ; widget
 * « Note » : bascule « Du jour / Bloc-notes » dans la saisie, le texte déjà tapé passe dans la note du bloc-notes,
 * qui apparaît ensuite dans « Notes du jour » sans créer de note du jour.
 */
export async function notesDuJourChecks(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const page = await context.newPage();
  const where = { current: 'Notes du jour · bloc-notes' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  const openNotes = async () => {
    const fold = page.getByRole('button', { name: /^Notes/ }).filter({ visible: true }).first();
    if ((await fold.getAttribute('aria-expanded')) !== 'true') await fold.click();
    await page.waitForTimeout(300);
  };
  await openNotes();
  // « Courses » modifiée aujourd'hui à 09:30 ; 12 notes du jour + 1 du bloc-notes.
  const pad = page.getByRole('button', { name: /^Bloc-notes, 09:30 : Courses\. Ouvrir$/ }).filter({ visible: true });
  if (!(await pad.count())) report(where.current, 'note absente', '« Courses » (bloc-notes, 09:30) absente de « Notes du jour »');
  if (!(await page.getByRole('button', { name: 'Notes : 13' }).filter({ visible: true }).count())) report(where.current, 'nombre', '« Notes : 13 » attendu (12 du jour + 1 du bloc-notes)');
  // Rangée par heure parmi les notes du jour : entre 09:1x et 10:1x.
  const y = async (loc) => (await loc.boundingBox())?.y ?? -1;
  const y9 = await y(page.getByRole('button', { name: /^Note de 09:\d\d : / }).filter({ visible: true }).first());
  const y10 = await y(page.getByRole('button', { name: /^Note de 10:\d\d : / }).filter({ visible: true }).first());
  const yPad = await y(pad.first());
  if (!(yPad < y9 && yPad > y10)) report(where.current, 'ordre', 'la note du bloc-notes n’est pas rangée à son heure parmi les notes du jour');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/notes-du-jour-bloc-notes.png`, fullPage: true });
  await pad.first().click();
  const title = page.getByLabel('Titre de la note').filter({ visible: true });
  await title.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'ouverture', 'toucher la note du bloc-notes ne l’ouvre pas'));
  if ((await title.count()) && (await title.inputValue()) !== 'Courses') report(where.current, 'ouverture', 'ce n’est pas la note « Courses » qui s’ouvre');
  if (!(await page.getByText('Créée le 23 nov. · modifiée à 09:30 · épinglée', { exact: true }).filter({ visible: true }).count())) report(where.current, 'dates', '« Créée le 23 nov. · modifiée à 09:30 · épinglée » absent sous le titre de « Courses »');
  // Note supprimée entre-temps (lien ancien) : message, pas d'écran vide.
  await page.goto(`${BASE}/note?id=disparue`);
  await page.getByText('Cette note n’existe plus.', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Cette note n’existe plus. » absent pour une note supprimée'));
  await check(page, `${where.current} · note supprimée`);

  // Widget « Note » : bascule vers le bloc-notes, texte déjà tapé repris.
  where.current = 'Notes du jour · widget vers le bloc-notes';
  await page.goto(`${BASE}/?w=1&note=1`);
  await page.getByText('Notes du jour', { exact: true }).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(600);
  const dayChip = btn(page, 'Note du jour');
  const padChip = btn(page, 'Écrire dans le bloc-notes');
  if (!(await dayChip.count()) || (await dayChip.getAttribute('aria-selected')) !== 'true') report(where.current, 'bascule', '« Du jour » n’est pas choisi par défaut');
  if (!(await padChip.count())) report(where.current, 'bascule', '« Bloc-notes » absent de la saisie');
  // Visible avec le champ actif, même avec beaucoup de notes du jour (vu : bascule en haut de la feuille, hors écran).
  const box = await padChip.boundingBox();
  const vh = page.viewportSize().height;
  if (!box || box.y < 0 || box.y + box.height > vh) report(where.current, 'bascule hors écran', 'la bascule « Du jour / Bloc-notes » n’est pas visible avec le champ de saisie');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/widget-note-bascule.png` });
  await page.getByLabel('Nouvelle note', { exact: true }).fill('Lait demi-écrémé');
  await padChip.click();
  await title.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'ouverture', '« Bloc-notes » n’ouvre pas une note du bloc-notes'));
  const body = page.getByLabel('Texte de la note').filter({ visible: true }).first();
  if ((await body.count()) && (await body.inputValue()) !== 'Lait demi-écrémé') report(where.current, 'texte perdu', 'le texte tapé dans la saisie n’est pas repris dans la note');
  await title.fill('Courses du widget');
  await btn(page, 'Case à cocher').click();
  await page.keyboard.type('Pain');
  await page.waitForTimeout(700);
  await check(page, where.current);
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).last().click();
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(800);
  await openNotes();
  if (!(await page.getByRole('button', { name: /^Bloc-notes, \d\d:\d\d : Courses du widget\. Ouvrir$/ }).filter({ visible: true }).count())) report(where.current, 'note absente', 'la note créée depuis le widget n’apparaît pas dans « Notes du jour »');
  if (await page.getByRole('button', { name: /^Note de .* : Lait demi-écrémé/ }).count()) report(where.current, 'note en double', 'le texte basculé vers le bloc-notes a aussi créé une note du jour');
  await check(page, `${where.current} · retour`);
  // Et dans le Bloc-notes.
  await btn(page, 'Tout le bloc-notes').click();
  await page.getByLabel(/^Note : Courses du widget, /).filter({ visible: true }).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'tuile absente', 'la note du widget n’est pas dans le Bloc-notes'));
  await context.close();
}
