import { BASE, OUT, VIEWPORTS, check, expectText, openTile, report, waitReady, watchConsole, yellowButtons } from '../outils.mjs';

/**
 * Écran Méditation (ouvert par Volt) : temps restant, Inspire / Expire, pause figée, fin, « Terminer ».
 * L'heure de la page est avancée à la main : c'est aussi la reprise après un passage en arrière-plan.
 */
async function meditationChecks(page, where) {
  const t0 = await page.evaluate(() => Date.now()); // heure à laquelle la méditation a été lancée
  const at = async (sec) => {
    await page.clock.setFixedTime(new Date(t0 + sec * 1000));
    await page.waitForTimeout(600);
  };
  where.current = 'Méditation · en cours';
  await at(0);
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 });
  await expectText(page, where, '10:00', 'au début du minuteur');
  await expectText(page, where, 'Inspire', 'au début');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/meditation-en-cours.png` });
  await at(5);
  await expectText(page, where, '09:55', 'après 5 s');
  await expectText(page, where, 'Expire', 'après 4 s');

  where.current = 'Méditation · pause';
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  await at(65); // une minute plus tard : le temps ne bouge pas en pause
  await expectText(page, where, '09:55', 'en pause, une minute plus tard');
  await expectText(page, where, 'En pause', 'en pause');
  if (!(await page.getByRole('button', { name: 'Reprendre' }).count())) report(where.current, 'bouton absent', '« Reprendre » absent en pause');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/meditation-pause.png` });

  where.current = 'Méditation · fin';
  await page.getByRole('button', { name: 'Reprendre' }).click();
  await at(65 + 300);
  await expectText(page, where, '04:55', 'reprise après la pause (5 min plus tard)');
  await at(65 + 700);
  await expectText(page, where, '00:00', 'à la fin');
  await expectText(page, where, 'Terminé', 'à la fin');
  if (await page.getByRole('button', { name: 'Mettre en pause' }).count()) report(where.current, 'bouton en trop', '« Mettre en pause » reste affiché une fois le minuteur fini');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/meditation-fin.png` });
  await page.getByRole('button', { name: 'Terminer' }).click();
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(700);
  where.current = 'Aujourd’hui · routine du matin';
}

/**
 * Étape de la routine avec un préréglage (Stretching 8 × 45 s) : décompte, intervalle en cours et suivant,
 * pause figée, « Passer » jusqu'au dernier, « Arrêter », puis « Enregistrer » coche l'étape.
 */
async function morningIntervalsChecks(page, where) {
  const base = await page.evaluate(() => Date.now());
  const at = async (sec) => {
    await page.clock.setFixedTime(new Date(base + sec * 1000));
    await page.waitForTimeout(600);
  };
  where.current = 'Intervalles · routine du matin';
  await page.getByText('PRÊT ?').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« PRÊT ? » absent au départ'));
  await expectText(page, where, /^D’abord : /, 'pendant le décompte');
  await check(page, `${where.current} · décompte`);
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 });
  await expectText(page, where, '0:45', 'au début');
  await expectText(page, where, /Intervalle 1 sur 8/, 'au début');
  await expectText(page, where, /^Ensuite : .+ · 45 s$/, 'au début');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/intervalles-routine.png` });
  await at(10);
  await expectText(page, where, '0:35', 'après 10 s');
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  await at(80);
  await expectText(page, where, '0:35', 'en pause, 70 s plus tard');
  await page.getByRole('button', { name: 'Reprendre' }).click();
  const next = page.getByRole('button', { name: 'Passer à l’intervalle suivant' });
  for (let n = 0; n < 7; n++) await next.click();
  await page.waitForTimeout(400);
  await expectText(page, where, /Intervalle 8 sur 8/, 'au dernier intervalle');
  await expectText(page, where, 'Ensuite : fin', 'au dernier intervalle');
  await page.getByRole('button', { name: 'Arrêter' }).click();
  await expectText(page, where, 'Séquence arrêtée', 'après « Arrêter »');
  await check(page, `${where.current} · arrêté`);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(700);
  where.current = 'Aujourd’hui · routine du matin';
}

// ——— Volt : la routine du matin jusqu'au bout (données extrêmes, la seule base où la routine est active sur le web) ———
export async function voltPass(browser) {
  // Routine du matin sous le ciel (lot 44b) ; le seul bouton jaune suit l'activité en cours (plus de Volt).
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const page = await context.newPage();
  const where = { current: 'Aujourd’hui · routine du matin' };
  watchConsole(page, where);
  // Avant le premier bloc de travail : la routine est l'action du moment.
  await page.clock.setFixedTime(new Date('2026-11-25T06:52:00'));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(500);
  let steps = 0;
  let meditationHabit = null;
  let sequenceSeen = false;
  const btn = (name, exact = true) => page.getByRole('button', { name, exact });
  while (steps < 20) {
    steps++;
    const yellow = await yellowButtons(page);
    if (yellow.length > 1) report(where.current, 'plusieurs boutons jaunes', yellow.join(', '));
    const label = yellow[0] ?? '';
    if (label === 'Enregistrer' || label === null) await btn('Enregistrer').first().click();
    else if (/^(Commencer|Continuer) : Check-in$/.test(label)) await btn(label).click();
    else if (/^(Commencer|Continuer) : /.test(label)) {
      await btn(label).click();
      await page.waitForTimeout(700);
      if (page.url().includes('/intervalles')) {
        sequenceSeen = true;
        await morningIntervalsChecks(page, where);
      } else {
        meditationHabit = new URL(page.url()).searchParams.get('habit');
        await meditationChecks(page, where);
      }
      continue;
    } else if (/^Fait : /.test(label)) {
      // Une étape de la routine (sans « Ouvrir ») se coche ; un bloc du planning marque la fin de la routine.
      const title = label.slice('Fait : '.length);
      const step = await page.getByRole('button', { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, en cours$`) }).count();
      if (!step) break;
      await btn(label).click();
    } else break;
    await page.waitForTimeout(900);
  }
  if (steps >= 20) report(where.current, 'routine sans fin', 'la routine du matin propose encore une étape après 20 actions');
  // Finie, la routine n'est plus qu'une ligne : ses étapes se déplient.
  await page.getByRole('button', { name: 'Routine du matin, faite' }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'routine non repliée', 'la routine finie n’est pas devenue une ligne'));
  await btn('Routine du matin, faite').click({ timeout: 10_000 });
  await page.waitForTimeout(300);
  if (!(await page.getByRole('button', { name: 'Check-in, fait', exact: true }).count())) report(where.current, 'check-in non coché', 'l’étape du check-in n’est pas marqué fait une fois la routine faite');
  if (!sequenceSeen) report(where.current, 'intervalles jamais ouverts', '« Lancer » sur l’étape avec préréglage (Stretching) n’a pas ouvert les intervalles');
  if (!meditationHabit) report(where.current, 'méditation jamais ouverte', '« Lancer » sur l’étape minutée n’a pas ouvert l’écran Méditation');
  // Lot 43 : plus de validation du planning, alors que le réglage de ces données contient encore l'étape « plan ».
  await openTile(page, 'Check-in');
  await btn('Modifier le check-in').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'check-in non déplié', '« Modifier » absent du check-in fait'));
  if (await page.getByText(/Ta journée te va|Planning validé/).count()) report(where.current, 'validation du planning', '« Ta journée te va ? » ou « Planning validé » est encore affiché');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/routine-faite.png` });

  // Minuteur retiré dans Réglages (feuille de l'étape) : l'étape n'a plus de minuteur, l'écran le dit.
  where.current = 'Aujourd’hui · étape sans minuteur';
  await page.goto(`${BASE}/reglages/matin`);
  const stepRow = (name) => page.getByRole('button', { name: new RegExp(`^Étape \\d+, ${name}.*Régler$`) }).filter({ visible: true });
  await stepRow('Méditation avec').waitFor({ timeout: 60_000 });
  if (await page.getByText('Planning validé').count()) report(where.current, 'réglage en trop', '« Planning validé » est encore proposé dans Réglages › Matin');
  await stepRow('Habitude numéro 6').click();
  const stretch = page.getByRole('button', { name: /^Séquence de Habitude numéro 6.*: Stretching 8 postures × 45 s$/ });
  await stretch.waitFor({ timeout: 15_000 });
  if ((await stretch.getAttribute('aria-selected')) !== 'true') report(where.current, 'réglage absent', 'le préréglage Stretching de l’étape 6 n’est pas affiché comme choisi dans Réglages');
  await page.waitForTimeout(600); // la feuille finit de s'ouvrir
  await page.keyboard.press('Escape');
  await stretch.waitFor({ state: 'detached', timeout: 10_000 });
  await stepRow('Méditation avec').click();
  const none = page.getByRole('button', { name: /^Minuteur de Méditation avec.*: aucun$/ });
  await none.waitFor({ timeout: 15_000 });
  const ten = page.getByRole('button', { name: /^Minuteur de Méditation avec.*: 10 min$/ });
  if ((await ten.getAttribute('aria-selected')) !== 'true') report(where.current, 'réglage absent', 'le minuteur de 10 min de l’étape n’est pas affiché comme choisi dans Réglages');
  await none.click();
  await page.waitForTimeout(800);
  if (meditationHabit) {
    await page.goto(`${BASE}/meditation?habit=${meditationHabit}`);
    await page.getByText('Cette étape n’a pas de minuteur.').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Cette étape n’a pas de minuteur. » absent'));
    await check(page, where.current);
  }
  await context.close();
}
