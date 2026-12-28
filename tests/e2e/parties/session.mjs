import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { BASE, MORNING, OUT, VIEWPORTS, btn, check, closePanel, expectText, feel, felt, fiche, gotoToday, numberIs, openPlanMenu, planMenu, report, waitReady, watchConsole } from '../outils.mjs';

/** P2b : classeur .xlsx « comme Excel » (textes en chaînes partagées, heures et durées en fractions de jour). */
function excelLikeXlsx(rows) {
  const col = (i) => String.fromCharCode(65 + i);
  const shared = [];
  const xmlText = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const data = rows
    .map((row, r) => `<row r="${r + 1}">${row
      .map((v, c) => {
        const ref = `${col(c)}${r + 1}`;
        if (v === null) return '';
        if (typeof v === 'number') return `<c r="${ref}" s="1"><v>${v}</v></c>`;
        shared.push(xmlText(v));
        return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`;
      })
      .join('')}</row>`)
    .join('');
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="Programme" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Type="w" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8(`<sst>${shared.map((t) => `<si><t>${t}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${data}</sheetData></worksheet>`),
  });
}

// ——— Séance : série, repos, durée, reprise, fin ; programmes dans Réglages ; lien dans Nouveau bloc ———
export async function sessionPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Séance · chargement' };
  watchConsole(page, where);
  const t0 = new Date(MORNING).getTime();
  // S5 : une série validée moins de 2 s après la précédente demande confirmation. L'horloge étant arrêtée, chaque
  // « Valider la série » décale toute la suite de 3 s (les durées vérifiées, relatives, ne changent pas).
  let shift = 0;
  let cur = 0;
  const at = async (sec) => {
    cur = sec;
    await page.clock.setFixedTime(new Date(t0 + (sec + shift) * 1000));
    await page.waitForTimeout(700);
  };
  await at(0);
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  const has = (text, what) => expectText(page, where, text, what);
  const number = (name, value, what) => numberIs(page, where, name, value, what);
  const validate = page.getByRole('button', { name: 'Valider la série' });
  const tap = async () => {
    shift += 3;
    await page.clock.setFixedTime(new Date(t0 + (cur + shift) * 1000));
    await validate.click();
  };
  const skip = page.getByRole('button', { name: 'Passer le repos' });
  const openBlock = async (title, button) => {
    await gotoToday(page);
    const row = page.getByRole('button', { name: new RegExp(`^${title}, sans horaire\\. Ouvrir$`) });
    // Lot 16b : une tâche faite est repliée dans « N faite(s) ».
    if (!(await row.count())) await page.getByRole('button', { name: /^\d+ faites?$/ }).click().catch(() => {});
    await row.click();
    await page.getByRole('button', { name: button }).waitFor({ timeout: 30_000 }).catch(async (e) => {
      await page.screenshot({ path: `${OUT}/echec-${title}.png` });
      throw e;
    });
  };

  // a) Fiche du bloc, puis série : nom, points, répétitions pré-remplies, − / +, « Ensuite ».
  where.current = 'Séance · fiche du bloc';
  await openBlock('Séance haut du corps', 'Commencer la séance');
  await has(/Modèle : Haut du corps/, 'de la fiche du bloc');
  // Fiche du bloc Séance : les exercices du modèle sont listés avant de commencer.
  for (const t of ['Pompes', 'Gainage', 'Tractions', '3 exercices · 10 séries', '4 × 15 · repos 1 min 30']) await has(t, 'dans la fiche de la séance (exercices)');
  await page.waitForTimeout(500); // la feuille finit de monter
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/feuille-seance.png` });
  // « Modifier le bloc » : la fiche laisse place à l'éditeur du bloc.
  where.current = 'Séance · fiche → modifier le bloc';
  await page.getByRole('button', { name: 'Modifier le bloc' }).click();
  await fiche(page).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'éditeur absent', '« Modifier le bloc » n’ouvre pas l’éditeur du bloc'));
  if (await page.getByRole('button', { name: 'Commencer la séance' }).count()) report(where.current, 'fiche restée ouverte', 'la fiche de la séance reste affichée derrière l’éditeur');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  // Lot 7 : séance sans heure (comme une séance importée sans heure) : « Choisir l'heure » ouvre l'éditeur du
  // même bloc avec une heure (plus besoin d'en recréer un, d'où le doublon). Fermé sans enregistrer : la séance
  // reste sans heure pour la suite du contrôle (la sauvegarde est vérifiée dans tests/db.test.ts).
  where.current = 'Séance · choisir l’heure';
  await openBlock('Séance haut du corps', 'Choisir l’heure');
  await page.getByRole('button', { name: 'Choisir l’heure' }).click();
  await fiche(page).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'éditeur absent', '« Choisir l’heure » n’ouvre pas l’éditeur du bloc'));
  await page.waitForTimeout(500);
  if (await page.getByRole('button', { name: /^Quand : .* · Sans heure$/ }).count()) report(where.current, 'choisir l’heure sans heure', '« Choisir l’heure » ouvre l’éditeur sans heure');
  // Lot 15 : une séance liée à un modèle montre la carte du modèle à la place du titre.
  if (!(await btn(page, 'Modèle : Haut du corps').count())) report(where.current, 'autre bloc', '« Choisir l’heure » n’ouvre pas le bloc de la séance (carte « Modèle : Haut du corps » absente)');
  if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'titre en double', 'séance liée à un modèle : le champ titre est encore affiché');
  await check(page, where.current);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  where.current = 'Séance · fiche du bloc';
  await openBlock('Séance haut du corps', 'Commencer la séance');
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await validate.waitFor({ timeout: 30_000 });
  where.current = 'Séance · série';
  for (const t of ['Pompes', 'Exercice 1 sur 3, série 1 sur 4', 'kg de lest', /^Ensuite\s+Gainage$/]) await has(t, 'en série');
  await number('Répétitions', '15', 'en série');
  // Liste des exercices pendant la séance (« Ensuite ») : l'exercice en cours est marqué.
  where.current = 'Séance · liste des exercices';
  await btn(page, 'Ensuite : Gainage. Changer d’exercice').click();
  await page.getByLabel('Pompes, en cours, 0 sur 4', { exact: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'repère absent', 'Pompes n’est pas marqué « en cours » dans la liste'));
  await page.getByLabel(/^Passer à Tractions, 3 × 8/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'repère absent', 'Tractions absent de la liste des exercices'));
  await page.waitForTimeout(500); // la feuille finit de monter
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/feuille-seance-liste.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  where.current = 'Séance · série';
  await page.getByRole('button', { name: 'Une répétition de plus' }).click();
  await number('Répétitions', '16', 'après +');
  await page.getByRole('button', { name: 'Une répétition de moins' }).click();
  await page.getByRole('button', { name: 'Une répétition de moins' }).click();
  await number('Répétitions', '14', 'après − −');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-serie.png` });

  // Lot 58a : au repos, la série notée se corrige sans arrêter le chrono. « Supprimer » (seule série notée) arrête le
  // repos et ramène la série avec ses valeurs ; la séance redevient « prévue ».
  where.current = 'Séance · corriger la série';
  const noted = page.getByRole('button', { name: /^Corriger la série 1 de Pompes, / }).filter({ visible: true });
  if (await noted.count()) report(where.current, 'ligne en trop', 'la correction est affichée hors du repos');
  await tap();
  await btn(page, 'Corriger la série 1 de Pompes, 14 reps').click({ timeout: 30_000 });
  await page.getByText('Série 1, pompes', { exact: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', '« Série 1, pompes » absent en titre de la correction'));
  if (await btn(page, 'Corriger').isEnabled()) report(where.current, 'bouton actif', '« Corriger » est jaune sans changement');
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/feuille-seance-corriger.png` });
  await btn(page, 'Une répétition de moins').click();
  await btn(page, 'Corriger').click();
  await btn(page, 'Corriger la série 1 de Pompes, 13 reps').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'correction perdue', 'la ligne du repos ne montre pas « 13 reps »'));
  await skip.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'repos arrêté', 'corriger une série arrête le repos'));
  await noted.click();
  await btn(page, 'Supprimer cette série').click();
  await validate.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'série absente', '« Valider la série » ne revient pas après « Supprimer cette série »'));
  await has(/série 1 sur 4$/, 'après la suppression');
  await number('Répétitions', '13', 'après la suppression (valeur notée)');
  await page.getByRole('button', { name: 'Retour' }).click();
  await openBlock('Séance haut du corps', 'Commencer la séance').catch(() => report(where.current, 'séance commencée', 'après la suppression de la seule série notée, la séance n’est pas revenue à « Commencer la séance »'));
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Une répétition de moins' }).click();
  await number('Répétitions', '14', 'après « Commencer » de nouveau');

  // b) Repos : chrono qui décompte depuis l'heure de fin, reprise après arrière-plan, +15 s, Passer.
  where.current = 'Séance · repos';
  // « Alarmes et rappels » refusée (simulée sur le web) : le lien qui la demande s'affiche pendant le repos.
  await page.evaluate(() => localStorage.setItem('aube-alarmes-refusees', '1'));
  await tap();
  await page.getByText('Repos', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  // La prochaine série suit la relecture de la série enregistrée, un peu après l'affichage du repos : on l'attend
  // (alerte instable vue au lot P2b quand le texte était cherché aussitôt).
  await page.getByText('Série 2 sur 4, pompes', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => {});
  for (const t of ['1:30', 'Série 2 sur 4, pompes', '+15 s', 'Passer']) await has(t, 'en repos');
  const alarmLink = page.getByText('Bip à l’heure même en veille : autoriser les alarmes', { exact: true }).filter({ visible: true });
  await alarmLink.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', 'lien « autoriser les alarmes » absent, autorisation refusée'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-repos.png` });
  await alarmLink.click();
  await page.waitForTimeout(400);
  if (await alarmLink.count()) report(where.current, 'lien resté', '« autoriser les alarmes » encore affiché une fois l’autorisation donnée');
  await at(43); // l'appli « revient » 43 s plus tard : le temps restant est recalculé
  await has('0:47', 'après 43 s de repos');
  await page.getByRole('button', { name: 'Ajouter 15 secondes de repos' }).click();
  await page.waitForTimeout(400);
  await has('1:02', 'après « +15 s »');
  await skip.click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 2 sur 4$/, 'après « Passer »');
  await number('Répétitions', '15', 'après « Passer » (objectif pré-rempli)');
  // Repos laissé jusqu'au bout sous les yeux (fin vue à la seconde près) : l'écran revient tout seul à la série suivante.
  await tap();
  await page.getByText('Repos', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await at(43 + 91);
  await page.waitForTimeout(600);
  if (await page.getByText('Repos', { exact: true }).filter({ visible: true }).count()) report(where.current, 'repos sans fin', 'le repos reste affiché une fois le chrono à 0');
  await has(/série 3 sur 4$/, 'après un repos laissé jusqu’au bout');

  // c) Reprise : quitter puis revenir reprend à la série suivante (séries déjà notées), repos compris (bug : le
  // chrono disparaissait en quittant l'écran et la série suivante passait toute seule).
  where.current = 'Séance · reprise';
  const seen = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
  const reopen = async () => {
    await page.getByRole('button', { name: 'Retour' }).click();
    await openBlock('Séance haut du corps', 'Reprendre la séance');
    await page.getByRole('button', { name: 'Reprendre la séance' }).click();
  };
  await tap(); // série 3 validée : repos avant la série 4
  await page.getByText('Repos', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await at(cur + 20);
  await reopen();
  await seen('Repos').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'repos perdu', 'le chrono de repos a disparu au retour sur la séance'));
  for (const t of ['1:10', 'Série 4 sur 4, pompes']) if (!(await seen(t).count())) report(where.current, 'texte absent', `« ${t} » absent au retour pendant le repos`);
  // Repos fini pendant qu'on était ailleurs : « Repos terminé », sans passer tout seul à la série suivante.
  await page.getByRole('button', { name: 'Retour' }).click();
  await at(343); // repos fini depuis longtemps ; même heure qu'avant ce scénario pour la suite du contrôle
  await openBlock('Séance haut du corps', 'Reprendre la séance');
  await page.getByRole('button', { name: 'Reprendre la séance' }).click();
  where.current = 'Séance · repos terminé';
  await seen('Repos terminé').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Repos terminé » absent au retour après la fin du repos'));
  if (await validate.count()) report(where.current, 'série passée seule', '« Valider la série » affiché alors que le repos fini n’a pas été confirmé');
  if (!(await seen('Série 4 sur 4, pompes').count())) report(where.current, 'texte absent', '« Série 4 sur 4, pompes » absent après le repos');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-repos-termine.png` });
  await page.getByRole('button', { name: 'Fin du repos : passer à la série suivante' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 4 sur 4$/, 'après « Série suivante »');
  // Revenir encore : le repos confirmé ne réapparaît pas.
  where.current = 'Séance · reprise';
  await reopen();
  await validate.waitFor({ timeout: 30_000 });
  if (await seen('Repos terminé').count()) report(where.current, 'repos revenu', '« Repos terminé » réaffiché après « Série suivante »');
  await has(/série 4 sur 4$/, 'à la reprise');

  // d) Exercice en durée : en secondes, pas de 5 s.
  await tap();
  await skip.click();
  where.current = 'Séance · durée';
  await page.getByText('Gainage', { exact: true }).waitFor({ timeout: 30_000 });
  for (const t of ['Exercice 2 sur 3, série 1 sur 3', /^Ensuite\s+Tractions$/]) await has(t, 'sur l’exercice en durée');
  await number('Secondes', '45', 'sur l’exercice en durée');
  await page.getByRole('button', { name: '5 secondes de plus' }).click();
  await number('Secondes', '50', 'après « 5 secondes de plus »');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-duree.png` });

  // e) Jusqu'au bout : « Dernier exercice », puis récapitulatif ; le bloc est coché.
  where.current = 'Séance · fin';
  let lastSeen = false;
  for (let i = 0; i < 12 && (await validate.count()); i++) {
    if (await page.getByText('Dernier exercice', { exact: true }).count()) lastSeen = true;
    await tap();
    await page.waitForTimeout(500);
    if (await skip.count()) await skip.click();
    await page.waitForTimeout(300);
  }
  if (!lastSeen) report(where.current, 'texte absent', '« Dernier exercice » jamais affiché');
  await page.getByText('Séance finie', { exact: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Séance finie » absent'));
  // S2 : durée et nombre de séries (le détail des séries est dans la carte du jour), ressenti, note pour la prochaine fois.
  await has(/, faite$/, 'en fin de séance');
  await has(/, 10 séries$/, 'en fin de séance');
  const NOTE = 'Forme au rowing · Ajouter des dips — 2 séries en plus';
  const nextField = page.getByLabel('Bien dormi ? Mal quelque part ?', { exact: true }).filter({ visible: true });
  await btn(page, 'Écrire une note de séance').click();
  await nextField.fill(NOTE);
  await btn(page, 'Enregistrer').click();
  await btn(page, `Note de séance : ${NOTE}`).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'note absente', 'la note enregistrée n’est pas affichée'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-fin.png` });
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await page.getByRole('button', { name: 'Écrire une note' }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'retour absent', '« Terminer » ne revient pas à Aujourd’hui (d’où la séance a été ouverte)'));
  await openBlock('Séance haut du corps', 'Voir la séance'); // bouton « Voir » : le bloc est coché
  await page.keyboard.press('Escape');

  // S2 : la note revient à l'ouverture de la prochaine séance du même modèle (Séance du soir = Haut du corps) ; elle ne se
  // recopie plus à la fin de celle-ci (lot 58d).
  where.current = 'Séance · note pour la prochaine fois';
  await page.goto(`${BASE}/seances`);
  await page.getByRole('button', { name: 'Commencer Séance du soir' }).waitFor({ timeout: 30_000 });
  await check(page, where.current);
  await page.getByRole('button', { name: 'Commencer Séance du soir' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/^Note de la dernière fois : .*Forme au rowing · Ajouter des dips — 2 séries en plus$/, 'à l’ouverture de la séance suivante du même modèle');
  for (let i = 0; i < 12 && (await validate.count()); i++) {
    await tap();
    await page.waitForTimeout(400);
    if (await skip.count()) await skip.click();
    await page.waitForTimeout(250);
  }
  await page.getByText('Séance finie', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Séance finie » absent (Séance du soir)'));
  await btn(page, 'Écrire une note de séance').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'note recopiée', 'la note de la dernière fois est recopiée dans la nouvelle séance'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-fin-sans-note.png` });
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/seances`);
  await page.getByRole('button', { name: 'Modifier la séance faite Séance du soir' }).filter({ visible: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'séance non faite', 'la Séance du soir n’est pas « faite » après « Terminer »'));

  // f) Programme extrême : nom très long, 20 séries (points), sans repos entre les séries.
  where.current = 'Séance · programme extrême';
  await openBlock('Séance extrême', 'Commencer la séance');
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 1 sur 20$/, 'sur le programme extrême');
  await number('Répétitions', '9999', 'sur le programme extrême');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-extreme.png` });
  await tap();
  await page.waitForTimeout(600);
  if (await skip.count()) report(where.current, 'repos en trop', 'un repos s’affiche alors que le programme n’en a pas');
  await has(/série 2 sur 20$/, 'après une série sans repos');

  // g) Modèle « Course et force » : charge et note, saisie au clavier (erreur), distance et allure, intervalles, fin et ressenti.
  where.current = 'Séance · charge';
  await openBlock('Séance course et force', 'Commencer la séance');
  await has(/Modèle : Course et force/, 'de la fiche du bloc');
  for (const t of ['Dos droit', '2 × 8 à 60 kg · repos 1 min']) await has(t, 'dans la fiche de la séance (charge, repos, note)');
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await validate.waitFor({ timeout: 30_000 });
  for (const t of ['Exercice 1 sur 3, série 1 sur 2', 'Dos droit']) await has(t, 'en série (note de l’exercice)');
  await number('Répétitions', '8', 'pré-remplies');
  // Lot 20 : la charge de la même série à la dernière « Course et force » (70 kg, données de test) remplace celle du
  // modèle (60 kg), et la ligne grise rappelle ce qui a été fait.
  await number('Kilos', '70', 'charge reprise de la dernière séance du même nom');
  await has('Dernière fois : 8 à 70 kg', 'en série (dernière séance du même nom)');
  await page.getByRole('button', { name: '2,5 kg de plus' }).click();
  await number('Kilos', '72,5', 'après « +2,5 kg »');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-charge.png` });
  await tap();
  await page.getByText('Repos', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await has('1:00', 'en repos (60 s)');
  await page.getByRole('button', { name: 'Retirer 15 secondes de repos' }).click();
  await page.waitForTimeout(400);
  await has('0:45', 'après « −15 s »');
  await skip.click();
  await validate.waitFor({ timeout: 30_000 });
  // Lot 20 : la charge réglée à la série 1 reste à la série 2 (elle repartait à celle du modèle et la série était notée sans).
  await number('Kilos', '72,5', 'à la série 2 (charge de la série 1 gardée)');
  if (await page.getByText(/^Dernière fois/).filter({ visible: true }).count()) report(where.current, 'texte en trop', '« Dernière fois » pour une série qui n’existait pas la dernière fois');

  where.current = 'Séance · saisie au clavier';
  await has('Pas fait la dernière fois', 'à une série de plus que la dernière fois');
  // Sur place : une saisie illisible s'efface en quittant le champ, la valeur d'avant reste.
  await page.getByLabel('Répétitions', { exact: true }).fill('7');
  await page.getByLabel('Kilos', { exact: true }).fill('abc');
  await page.getByLabel('Kilos', { exact: true }).blur();
  await number('Kilos', '72,5', 'après une charge illisible');
  await page.getByLabel('Kilos', { exact: true }).fill('62,5');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-saisie-clavier.png` });
  await number('Répétitions', '7', 'après la saisie au clavier');
  await tap();
  await page.waitForTimeout(600);
  if (await skip.count()) await skip.click();

  where.current = 'Séance · distance';
  await validate.waitFor({ timeout: 30_000 });
  await has('Footing', 'au 2e exercice');
  await number('Distance en km', '5', 'pré-remplie');
  await number('Temps en minutes', '', '(jamais prérempli)');
  await page.getByLabel('Distance en km', { exact: true }).fill('5,25');
  await page.getByLabel('Temps en minutes', { exact: true }).fill('27,18'); // le clavier des nombres n'a pas de « : »
  await page.getByLabel('Temps en minutes', { exact: true }).blur();
  await number('Temps en minutes', '27:18', 'une fois le champ quitté');
  await has(/Allure 5:12 \/km/, 'après la saisie du temps');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-distance.png` });
  await tap();

  where.current = 'Intervalles · décompte';
  const launch = page.getByRole('button', { name: 'Lancer les intervalles' });
  await launch.waitFor({ timeout: 30_000 });
  await has('Fractionné', 'au 3e exercice');
  await launch.click();
  await page.getByText('PRÊT ?').waitFor({ timeout: 30_000 });
  await has('D’abord : Échauffement', 'pendant le décompte');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/intervalles-decompte.png` });
  where.current = 'Intervalles · en cours';
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 });
  for (const t of ['Échauffement', '1:00', 'Ensuite : Effort · 20 s']) await has(t, 'au début');
  await has(/Intervalle 1 sur 6/, 'au début');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/intervalles-en-cours.png` });
  await at(353); // 10 s plus tard (le temps est recalculé depuis l'heure de fin)
  await has('0:50', 'après 10 s');
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  await at(423);
  await has('0:50', 'en pause, 70 s plus tard');
  await has('EN PAUSE', 'en pause');
  await check(page, `${where.current} · pause`);
  await page.getByRole('button', { name: 'Reprendre' }).click();
  const next = page.getByRole('button', { name: 'Passer à l’intervalle suivant' });
  await next.click();
  await page.waitForTimeout(400);
  await has('Effort', 'après « Passer »');
  await has('0:20', 'après « Passer »');
  await has(/1\/2 · Intervalle 2 sur 6/, 'après « Passer » (tour 1 sur 2)');
  for (let n = 0; n < 4; n++) await next.click();
  await page.waitForTimeout(400);
  await has('Retour au calme', 'au dernier intervalle');
  await has('Ensuite : fin', 'au dernier intervalle');
  await page.getByRole('button', { name: 'Arrêter' }).click();
  where.current = 'Intervalles · arrêté';
  await has('Séquence arrêtée', 'après « Arrêter »');
  await has(/Temps fait/, 'après « Arrêter »');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/intervalles-arrete.png` });
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();

  where.current = 'Séance · fin et ressenti';
  await page.getByText('Séance finie', { exact: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Séance finie » absent après les intervalles'));
  // Seulement un texte visible : l'écran précédent reste caché derrière dans la pile (règle des repères visibles).
  await page.getByText(/^\d+ (min|h)\b.*, \d+ séries?$/).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', '« durée, séries » absent en fin de séance'));
  await feel(page, 7);
  if ((await felt(page)) !== '7 sur 10') report(where.current, 'ressenti non noté', `ressenti à « ${await felt(page)} » après un toucher sur 7`);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-fin-ressenti.png` });
  // Le détail des séries a quitté la fin de séance : il est dans la carte de l'Historique (charges, distance et temps).
  await page.goto(`${BASE}/historique`);
  await page.getByRole('button', { name: /^mer\. 25 nov\., Séance course et force/ }).filter({ visible: true }).first().click({ timeout: 30_000 });
  await has(/^AUJOURD'HUI · FAITE$/, 'de la carte de l’Historique');
  await has(/^8, 7 à 72,5 kg$/, 'dans la carte de l’Historique (charges)');
  await has(/^5,25 km en 27:18$/, 'dans la carte de l’Historique (distance)');
  await has(/· ressenti 7\/10$/, 'dans la carte de l’Historique (ressenti)');

  // i) Modifier depuis l'écran Séance : « Juste aujourd'hui » (la séance reprend avec la copie ; le modèle ne change pas).
  where.current = 'Séance · modifier juste aujourd’hui';
  await openBlock('Séance extrême', 'Reprendre la séance');
  await page.getByRole('button', { name: 'Reprendre la séance' }).click();
  await (await openPlanMenu(page, 'Options de la séance', 'Modifier la séance')).click();
  await page.getByLabel('Nom du modèle').waitFor({ timeout: 30_000 });
  await page.getByText('Enregistrer pour…', { exact: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', '« Enregistrer pour… » absent depuis l’écran Séance'));
  await page.getByRole('button', { name: /^Modifier l’exercice 1, / }).click();
  await page.getByLabel('Répétitions de l’exercice 1').fill('12');
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/modele-depuis-seance.png` });
  await page.getByRole('button', { name: 'Juste aujourd’hui' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 2 sur 20$/, 'après « Juste aujourd’hui » (séries déjà faites gardées)');
  await number('Répétitions', '12', 'après « Juste aujourd’hui » (copie non appliquée)');
  await page.goto(`${BASE}/modeles`);
  const extremeModel = page.getByRole('button', { name: /^Modifier le modèle Programme / });
  await extremeModel.first().waitFor({ timeout: 60_000 });
  if ((await extremeModel.count()) !== 1) report(where.current, 'copie listée', 'la copie « juste aujourd’hui » apparaît dans la liste des modèles');
  // Lot 29 : la liste ne montre plus les séries ; on les lit en ouvrant le modèle.
  await extremeModel.first().click();
  await page.getByLabel('Nom du modèle').filter({ visible: true }).waitFor({ timeout: 30_000 });
  await has(/^20 × 9999/, 'dans le modèle : il reste à 9999 (modifié juste aujourd’hui)');

  // h) Éditeur de modèle (Séances › Modèles) : erreurs de saisie, modes, intervalles, glisser-déposer, archivage.
  where.current = 'Modèle · erreurs';
  await page.goto(`${BASE}/modeles`);
  await page.getByRole('button', { name: 'Modifier le modèle Haut du corps' }).click();
  await page.getByLabel('Nom du modèle').waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: '+ Nouvel exercice' }).click();
  await page.getByLabel('Nom de l’exercice 4').waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await page.waitForTimeout(400);
  await has('À compléter', 'sur un exercice sans nom');
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await has('Exercice 4 : donne-lui un nom.', 'pour un exercice sans nom');
  await page.getByLabel('Nom de l’exercice 4').fill('Dips');
  await page.getByRole('button', { name: 'Mode Durée' }).click();
  await page.getByLabel('Durée par série de l’exercice 4').fill('abc');
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  // L'erreur s'affiche dans la feuille rouverte (sinon la feuille la recouvre).
  if (!(await page.getByRole('alert').filter({ hasText: 'durée par série invalide' }).count())) report(where.current, 'erreur cachée', 'l’erreur de l’exercice n’est pas affichée dans sa feuille');
  await has('Exercice 4 : durée par série invalide (ex. 0:45 ou 45).', 'pour une durée illisible');
  await check(page, `${where.current} · feuille`);
  await page.screenshot({ path: `${OUT}/modele-feuille.png` });
  await page.getByLabel('Durée par série de l’exercice 4').fill('0:30');
  await page.getByLabel('Note de l’exercice 4').fill('Coudes serrés');

  where.current = 'Modèle · modes';
  await page.getByRole('button', { name: 'Mode Distance' }).click();
  await has('DISTANCE (KM)', 'en mode distance');
  await page.getByRole('button', { name: 'Mode Intervalles' }).click();
  await has('ÉCHAUFFEMENT (FACULTATIF)', 'en mode intervalles');
  await page.getByRole('button', { name: 'Fractionné 45/15 ×12' }).click();
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/modele-intervalles.png`, fullPage: true });
  await page.getByRole('button', { name: 'Mode Durée' }).click();
  await page.getByLabel('Durée par série de l’exercice 4').fill('0:30');
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await page.waitForTimeout(400);

  if (await page.getByRole('alert').filter({ visible: true }).count()) report(where.current, 'erreur restée', 'l’erreur reste affichée au-dessus du bouton une fois l’exercice corrigé');
  // Glisser-déposer : appui long sur ≡ de l'exercice 4 puis glisser d'une ligne vers le haut ; le relâcher n'ouvre pas la feuille.
  where.current = 'Modèle · glisser-déposer';
  const grip = page.getByLabel('Déplacer l’exercice 4, Dips', { exact: true });
  await page.getByLabel('Nom du modèle').scrollIntoViewIfNeeded(); // retour en haut : la liste est au-dessus des tuiles
  const box = await grip.boundingBox();
  if (!box) report(where.current, 'poignée absente', '≡ de l’exercice 4 introuvable');
  else {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    for (let k = 1; k <= 8; k++) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - k * 9);
      await page.waitForTimeout(30);
    }
    await page.screenshot({ path: `${OUT}/modele-souleve.png` });
    await page.mouse.up();
    await page.waitForTimeout(600);
    if (await page.getByLabel('Nom de l’exercice 3').count()) report(where.current, 'toucher au relâcher', 'relâcher le glisser a ouvert la feuille de l’exercice');
    if (!(await page.getByLabel('Déplacer l’exercice 3, Dips', { exact: true }).count())) report(where.current, 'ordre inchangé', 'Dips n’est pas monté d’un cran après le glisser');
  }
  await check(page, where.current);
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await page.waitForTimeout(1000);
  await has('Pompes · Gainage · Dips · Tractions', 'dans la carte après modification (Dips monté d’un cran)');
  await page.getByRole('button', { name: 'Modifier le modèle Haut du corps' }).filter({ visible: true }).click();
  await page.getByLabel('Déplacer l’exercice 3, Dips', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await has(/^3 × 30 s/, 'dans le modèle rouvert (durée de Dips gardée)');
  await page.goto(`${BASE}/modeles`);

  where.current = 'Modèle · archivage';
  await page.getByRole('button', { name: /^Modifier le modèle Programme / }).click();
  await page.getByRole('button', { name: 'Archiver le modèle' }).click();
  await has('Il ne sera plus proposé. Les séances déjà notées restent dans l’historique.', 'avant d’archiver');
  await page.getByRole('button', { name: 'Archiver', exact: true }).click();
  await page.waitForTimeout(1000);
  if (await page.getByRole('button', { name: /^Modifier le modèle Programme / }).count()) report(where.current, 'modèle non archivé', 'le modèle archivé est encore listé');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seances-modeles.png`, fullPage: true });

  // j) Import : erreurs avec la ligne, aperçu, import, puis « Retirer ce programme ».
  where.current = 'Import · erreurs';
  await page.goto(`${BASE}/import-programme`);
  const paste = page.getByLabel('Texte du programme');
  await paste.waitFor({ timeout: 30_000 });
  await paste.fill('{\n  "version": 1,\n  "nom": "Test",\n  "semaines": 0,\n  "modeles": [],\n  "seances": []\n}');
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await has('À corriger', 'pour un programme faux');
  await has(/^Ligne 4 : /, 'pour un nombre de semaines faux');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/import-erreurs.png`, fullPage: true });
  where.current = 'Import · aperçu';
  await paste.fill(JSON.stringify({ version: 1, nom: 'Prépa 10 km', semaines: 2, modeles: [{ id: 'eb', nom: 'Endurance', exercices: [{ nom: 'Footing', mode: 'distance', series: 1, distance: 6 }] }], seances: [{ semaine: 1, jour: 'mardi', modele: 'eb', heure: '18h30' }, { semaine: 2, jour: 'samedi', modele: 'eb' }, { semaine: 2, jour: 'samedi', modele: 'eb', heure: '17:00' }] }, null, 2));
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await has('LA SEMAINE 1 COMMENCE LE', 'dans l’aperçu');
  await page.getByRole('button', { name: 'Semaine suivante' }).click();
  // S4 : une heure par jour de la semaine, proposée d'après le fichier ; un jour à deux séances garde celles du fichier.
  await has('HEURE DES SÉANCES', 'dans l’aperçu');
  await has('Mardi · Endurance', 'dans les heures par jour');
  await has('heures du fichier', 'pour le samedi (deux séances)');
  await has('Laisse vide pour un jour sans heure fixe. Un jour à plusieurs séances garde les heures du fichier.', 'sous les heures par jour');
  const tuesday = page.getByLabel('Heure des séances du mardi');
  if ((await tuesday.inputValue().catch(() => '')) !== '18:30') report(where.current, 'heure non reprise', 'l’heure du mardi n’est pas reprise du fichier (18:30)');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/import-apercu.png`, fullPage: true });
  where.current = 'Import · heure fausse';
  await tuesday.fill('2500');
  await page.getByRole('button', { name: 'Importer 3 séances' }).click();
  await has('Heure du mardi invalide : écris-la comme 18:30 (ou laisse vide).', 'pour une heure fausse');
  await check(page, where.current);
  await tuesday.fill('0715');
  await page.getByRole('button', { name: 'Importer 3 séances' }).click();
  await planMenu(page, 'Options du programme Prépa 10 km').waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'programme absent', '« Prépa 10 km » non listé dans Programmes après import'));
  await has('2 semaines · du 7 déc. au 20 déc.', 'dans Programmes après import (semaine 1 décalée d’une semaine)');
  // L'heure choisie pour le mardi est appliquée : séance du mardi 8 déc. à 07:15 dans le planning.
  where.current = 'Import · heure appliquée';
  await page.goto(`${BASE}/?w=1&day=2026-12-08`);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(600);
  // Heure lue sur la séance « Endurance » elle-même : un autre bloc de test est aussi à 07:15 ce jour-là.
  const importedTime = await page.getByText('Endurance', { exact: true }).filter({ visible: true }).first().locator('xpath=ancestor::*[@role="button"][1]').innerText().catch(() => '');
  if (!/\b07:15\b/.test(importedTime)) report(where.current, 'heure non appliquée', `la séance importée du mardi 8 déc. n’est pas à 07:15 (lu : « ${importedTime.replace(/\s+/g, ' ')} »)`);
  const shown = async (text, what) => {
    if (!(await page.getByText(text, { exact: true }).filter({ visible: true }).count())) report(where.current, 'texte absent', `« ${text} » absent ${what}`);
  };
  // P2a : « Exporter en tableau » : un fichier .xlsx téléchargé (menu Partager sur le téléphone), lisible, une ligne
  // par exercice ; l'heure choisie à l'import y figure (le tableau suit les séances, pas le fichier d'import).
  where.current = 'Programmes · exporter en tableau';
  await page.goto(`${BASE}/programmes`);
  await planMenu(page, 'Options du programme Prépa 10 km').waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'bouton absent', '« ⋮ » absent du programme Prépa 10 km'));
  await check(page, `${where.current} · liste`);
  // Lot 39 : les actions sont dans le « ⋮ », plus en boutons empilés dans la carte.
  for (const name of ['Exporter en tableau', 'Importer un tableau', 'Retirer ce programme'])
    if (await page.getByRole('button', { name }).filter({ visible: true }).count()) report(where.current, 'bouton en trop', `« ${name} » visible hors du menu « ⋮ »`);
  await page.screenshot({ path: `${OUT}/programmes-liste.png`, fullPage: true });
  const exportBtn = await openPlanMenu(page, 'Options du programme Prépa 10 km', 'Exporter en tableau');
  // La feuille porte le nom du programme : on voit à quoi l'action s'applique (nom dans la carte + titre).
  if ((await page.getByText('Prépa 10 km', { exact: true }).filter({ visible: true }).count()) < 2) report(where.current, 'nom absent', 'le menu « ⋮ » ne porte pas le nom du programme');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/programmes-exporter.png`, fullPage: true });
  const download = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), exportBtn.click()]).then(([d]) => d).catch(() => null);
  if (!download) report(where.current, 'fichier absent', '« Exporter en tableau » ne produit aucun fichier');
  else {
    if (download.suggestedFilename() !== 'Prépa 10 km.xlsx') report(where.current, 'nom de fichier', `fichier nommé « ${download.suggestedFilename()} » au lieu de « Prépa 10 km.xlsx »`);
    const bytes = readFileSync(await download.path());
    let sheet = '';
    try {
      sheet = strFromU8(unzipSync(new Uint8Array(bytes))['xl/worksheets/sheet1.xml']);
    } catch (e) {
      report(where.current, 'fichier illisible', `le tableau exporté n’est pas un .xlsx lisible (${e.message})`);
    }
    const cells = [...sheet.matchAll(/<t xml:space="preserve">([^<]*)<\/t>/g)].map((m) => m[1]);
    for (const want of ['Semaine', 'Reps / durée / distance', 'Mardi', '07:15', 'Endurance', 'Footing', '6 km', 'Samedi'])
      if (!cells.includes(want)) report(where.current, 'tableau incomplet', `« ${want} » absent du tableau exporté`);
    const rows = (sheet.match(/<row /g) ?? []).length;
    if (rows !== 4) report(where.current, 'tableau incomplet', `${rows - 1} ligne(s) d’exercice au lieu de 3 (une par séance de Prépa 10 km)`);
  }
  if (await page.getByText('Le tableau n’a pas pu être créé ou partagé.').filter({ visible: true }).count()) report(where.current, 'erreur affichée', 'message d’erreur après « Exporter en tableau »');
  // P2b : « Importer un tableau » sur le programme de test (semaine 1 : lundi 30 nov. 18:30, mardi coché ; semaine 2 :
  // jeudi sans heure). Fichier « comme Excel » (chaînes partagées, heures et durées changées en nombres). D'abord un
  // tableau faux (erreur avec la ligne), puis le bon : aperçu (modèle modifié, variante « · S3 », nouveau modèle,
  // séance cochée ignorée, semaine en plus), remplacement, séance ajoutée visible dans le planning.
  where.current = 'Programmes · importer un tableau';
  await page.goto(`${BASE}/import-tableau?plan=inconnu`);
  await page.getByText('Ce programme n’existe plus.').filter({ visible: true }).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'texte absent', '« Ce programme n’existe plus. » absent pour un programme inconnu'));
  await page.goto(`${BASE}/programmes`);
  await planMenu(page, /^Options du programme Programme importé /).waitFor({ timeout: 60_000 });
  await (await openPlanMenu(page, /^Options du programme Programme importé /, 'Importer un tableau')).click();
  const chooseBtn = page.getByRole('button', { name: 'Choisir le fichier' }).filter({ visible: true }).first();
  await chooseBtn.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'écran absent', '« Importer un tableau » n’ouvre pas son écran'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/import-tableau.png`, fullPage: true });
  const H = ['Semaine', 'Jour', 'Heure', 'Séance', 'Exercice', 'Type', 'Séries', 'Reps / durée / distance', 'kg', 'Repos (s)', 'Note'];
  const pick = async (button, rows) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 30_000 }), button.click()]);
    await chooser.setFiles({ name: 'Programme modifié.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(excelLikeXlsx(rows)) });
  };
  where.current = 'Programmes · tableau faux';
  await pick(chooseBtn, [H, [1, 'Lundi', 0.770833333, 'Séance A importée', 'Fentes', null, 3, 10, null, 60, null], [2, 'Jeudo', null, 'Séance A importée', 'Fentes', null, 3, 10, null, 60, null]]);
  await page.getByText('À corriger').filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'erreur absente', '« À corriger » absent pour un tableau faux'));
  await shown('Ligne 3 : « Jour » doit être un jour de la semaine (Lundi … Dimanche).', 'pour un jour mal écrit');
  await shown('Corrige le tableau dans Excel, enregistre-le, puis choisis-le de nouveau.', 'sous les erreurs');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/import-tableau-erreurs.png`, fullPage: true });
  where.current = 'Programmes · tableau aperçu';
  await pick(page.getByRole('button', { name: 'Choisir un autre fichier' }).filter({ visible: true }).first(), [
    H,
    [1, 'Lundi', 0.770833333, 'Séance A importée', 'Fentes', null, 4, 12, null, 60, null],
    [1, 'Mardi', null, 'Séance A importée', 'Fentes', null, 4, 12, null, 60, null],
    [2, 'Jeudi', null, 'Séance A importée', 'Fentes', null, 4, 12, null, 60, null],
    [3, 'Lundi', 0.770833333, 'Séance A importée', 'Fentes', null, 3, 10, null, 60, null],
    [3, 'Samedi', 0.416666667, 'Gainage du samedi', 'Planche', 'Gainage', 3, 0.03125, null, 30, 'Bassin neutre'],
    [3, 'Samedi', 0.416666667, 'Gainage du samedi', 'Tractions', 'Gainage', 3, 8, null, 60, null],
  ]);
  const replaceBtn = page.getByRole('button', { name: 'Remplacer par 4 séances' }).filter({ visible: true }).first();
  await replaceBtn.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'aperçu absent', 'pas d’aperçu « Remplacer par 4 séances » pour le bon tableau'));
  await shown('Programme modifié.xlsx', 'sous « Choisir un autre fichier »');
  await shown('4 séances à venir (au lieu de 2)', 'dans l’aperçu');
  await shown('Nouveaux modèles', 'dans l’aperçu');
  await shown('Séance A importée · S3\nGainage du samedi', 'dans l’aperçu (variante et nouvelle séance, un par ligne)');
  await shown('Modèle modifié', 'dans l’aperçu');
  await shown('Séance A importée', 'dans l’aperçu (modèle modifié)');
  await shown('1 séance du tableau ignorée : passée, faite ou commencée.', 'dans l’aperçu (séance cochée)');
  await shown('Le programme passe de 2 à 3 semaines.', 'dans l’aperçu');
  // P3b : colonne Type, seulement ce qui change (Planche est déjà « Gainage »).
  await shown('Type d’exercice modifié', 'dans l’aperçu (Tractions passe de Pull à Gainage)');
  await shown('Tractions : Gainage', 'dans l’aperçu');
  if (await page.getByText('À corriger').filter({ visible: true }).count()) report(where.current, 'erreur restée', '« À corriger » reste affiché avec le bon tableau');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/import-tableau-apercu.png`, fullPage: true });
  where.current = 'Programmes · tableau importé';
  await replaceBtn.click();
  await page.getByText(/^3 semaines · du 30 nov\. au 20 déc\.$/).filter({ visible: true }).first().waitFor({ timeout: 30_000 })
    .catch(() => report(where.current, 'programme non mis à jour', 'après « Remplacer », le programme de test ne dure pas 3 semaines (30 nov. au 20 déc.)'));
  await page.goto(`${BASE}/?w=1&day=2026-12-19`);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(600);
  const saturday = await page.getByText('Gainage du samedi', { exact: true }).filter({ visible: true }).first().locator('xpath=ancestor::*[@role="button"][1]').innerText().catch(() => '');
  if (!/\b10:00\b/.test(saturday)) report(where.current, 'séance absente', `la séance « Gainage du samedi » n’est pas le samedi 19 déc. à 10:00 (lu : « ${saturday.replace(/\s+/g, ' ')} »)`);
  await page.screenshot({ path: `${OUT}/import-tableau-planning.png`, fullPage: true });
  await page.goto(`${BASE}/programmes`);
  await page.getByRole('button', { name: /^Options du programme / }).nth(1).waitFor({ timeout: 60_000 }).catch(() => {});
  where.current = 'Import · retirer';
  await has(/^Programme importé /, 'dans Programmes (données de test)');
  await (await openPlanMenu(page, /^Options du programme Programme importé /, 'Retirer ce programme')).click();
  await has('Ses séances à venir quittent le planning. Les séances déjà faites restent.', 'avant de retirer');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/programmes-retirer.png`, fullPage: true });
  // « Retour » revient au menu, sans rien retirer ; un second retour le ferme.
  await btn(page, 'Retour').click();
  await btn(page, 'Exporter en tableau').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'retour au menu', '« Retour » ne revient pas au menu du programme'));
  await closePanel(page, 'Exporter en tableau');
  if ((await page.getByRole('button', { name: /^Options du programme / }).filter({ visible: true }).count()) !== 2) report(where.current, 'programme retiré', 'fermer le menu a retiré le programme');
  await (await openPlanMenu(page, /^Options du programme Programme importé /, 'Retirer ce programme')).click();
  await btn(page, 'Retirer').click();
  await page.waitForTimeout(1000);
  if ((await page.getByRole('button', { name: /^Options du programme / }).filter({ visible: true }).count()) !== 1) report(where.current, 'programme non retiré', '« Retirer » n’a pas retiré le programme');

  // k) Nouveau bloc de type Séance : choix du modèle (ni archivé, ni copie du jour).
  where.current = 'Séance · Nouveau bloc';
  await gotoToday(page);
  await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
  await page.getByRole('button', { name: 'Type : Séance', exact: true }).click();
  await page.waitForTimeout(400);
  await btn(page, 'Modèle : aucun').click();
  await btn(page, 'Modèle : Haut du corps', false).waitFor({ timeout: 10_000 }).catch(() => {});
  if ((await page.getByRole('button', { name: /^Modèle : Haut du corps/ }).count()) !== 1) report(where.current, 'choix absent ou en double', '« Haut du corps » absent ou proposé deux fois (copie du jour) dans le choix du modèle');
  if (await page.getByRole('button', { name: /^Modèle : Programme / }).count()) report(where.current, 'modèle archivé proposé', 'le modèle archivé est proposé dans le choix du modèle');
  await has(/^\d+ exercices? · ~/, 'dans le choix du modèle (résumé : exercices et durée)');
  await check(page, `${where.current} · choix du modèle`);
  await page.getByRole('button', { name: /^Modèle : Haut du corps/ }).click();
  await page.waitForTimeout(300);
  // Le modèle choisi donne le titre et la catégorie Sport : plus de champ titre ni de ligne Catégorie.
  if (!(await btn(page, 'Modèle : Haut du corps').count())) report(where.current, 'modèle non choisi', 'carte « Modèle : Haut du corps » absente après le choix');
  if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'titre en double', 'le champ titre reste affiché une fois le modèle choisi');
  if ((await page.getByText('Haut du corps', { exact: true }).filter({ visible: true }).count()) > 1) report(where.current, 'nom en double', 'le nom du modèle est écrit deux fois dans la fiche');
  await has(/· Sport$/, 'sur la carte du modèle (catégorie)');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/feuille-nouveau-bloc-seance.png` });
  await page.keyboard.press('Escape');

  // l) Base vide : aucun modèle (message), bloc et étape introuvables.
  where.current = 'Séance · base vide';
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await gotoToday(page);
  await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
  await page.getByRole('button', { name: 'Type : Séance', exact: true }).click();
  await page.waitForTimeout(400);
  await btn(page, 'Modèle : aucun').click();
  await page.waitForTimeout(400);
  await has('Aucun modèle de séance pour l’instant : crée-le dans Séances › Modèles, puis choisis-le ici.', 'dans le choix du modèle, sans modèle');
  if (!(await btn(page, 'Séance libre').count())) report(where.current, 'choix absent', '« Séance libre » non proposée sans modèle');
  await check(page, where.current);
  await page.keyboard.press('Escape');
  await page.goto(`${BASE}/seance?slot=inconnu`);
  await page.getByText('Bloc introuvable.').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Bloc introuvable. » absent'));
  await page.goto(`${BASE}/meditation?habit=inconnue`);
  await page.getByText('Étape introuvable.').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Étape introuvable. » absent'));
  await check(page, where.current);
  await context.close();
}
