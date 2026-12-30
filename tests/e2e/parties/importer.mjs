import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, check, excelLikeXlsx, report, waitReady, watchConsole, yellowCountOnce } from '../outils.mjs';

/** Lots 57d1 et 57d2 : un programme collé depuis Claude ou lu dans un tableau Excel, ses heures, ses erreurs, et la demande faite à Claude. */
export async function importerPass(browser) {
  const open = async (vp, name, seed) => {
    const where = { current: `Importer · ${name} · ${vp.width}` };
    const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    watchConsole(page, where);
    // Menu Partager du téléphone : on garde ce qui lui est donné.
    await page.addInitScript(() => {
      window.shared = [];
      Object.defineProperty(navigator, 'share', { configurable: true, value: async (x) => void window.shared.push(x.text) });
    });
    await page.clock.setFixedTime(new Date('2026-11-25T08:00:00'));
    await page.goto(`${BASE}/?seed=${seed}`);
    await waitReady(page);
    const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
    const has = (t, what) => seen(t).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const none = async (t, what) => (await seen(t).count()) && report(where.current, 'texte en trop', `« ${t} » affiché ${what}`);
    const row = (re) => page.getByRole('button', { name: re }).filter({ visible: true });
    const hasRow = (re, what) => row(re).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'ligne absente', `${re} absente ${what}`));
    const tap = (re) => (typeof re === 'string' ? btn(page, re) : row(re).first()).click({ timeout: 15_000 });
    const shot = async (file) => {
      await page.waitForTimeout(500); // panneau ou écran posé
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/importer-${file}-${vp.width}.png` });
    };
    const yellow = async (n) => {
      const got = await yellowCountOnce(page, n);
      if (got !== n) report(where.current, 'boutons jaunes', `${got} bouton(s) jaune(s) (attendu : ${n})`);
    };
    const field = page.getByLabel('Texte du programme').filter({ visible: true });
    const shared = async (n) => {
      await page.waitForFunction((k) => window.shared.length === k, n, { timeout: 10_000 }).catch(() => report(where.current, 'partage', 'le menu Partager n’a rien reçu'));
      return (await page.evaluate(() => window.shared.at(-1))) ?? '';
    };
    return { context, page, where, has, none, row, hasRow, tap, shot, yellow, field, shared, step: (s) => (where.current = `Importer · ${name} · ${s} · ${vp.width}`) };
  };
  const ex = (nom, plus) => ({ nom, mode: 'reps', series: 3, reps: 8, repos: 90, ...plus });
  const program = {
    version: 1,
    nom: 'Force d’hiver',
    semaines: 4,
    modeles: [
      { id: 'push', nom: 'Push A', exercices: [ex('Dips'), ex('Développé couché', { charge: 60 })] },
      { id: 'push3', nom: 'Push A · S3', exercices: [ex('Dips'), ex('Développé couché', { charge: 65 })] },
      { id: 'pushd', nom: 'Push A deload', exercices: [ex('Dips'), ex('Développé couché', { charge: 60 })] },
      { id: 'pull', nom: 'Pull A', exercices: [ex('Tractions'), ex('Rowing barre', { charge: 45 }), ex('Curl', { charge: 12 })] },
      { id: 'course', nom: 'Sortie longue au bord de l’eau', exercices: [{ nom: 'Footing', mode: 'distance', distance: 8 }] },
    ],
    seances: [
      ...['push', 'push', 'push3', 'pushd'].map((modele, i) => ({ semaine: i + 1, jour: 'lundi', modele })),
      ...[1, 2, 3, 4].flatMap((semaine) => [{ semaine, jour: 'jeudi', modele: 'pull', heure: '19:30' }, { semaine, jour: 'samedi', modele: 'course' }, { semaine, jour: 'samedi', modele: 'pull' }]),
    ],
  };
  const reply = (p) => `Voici ton programme, dis-moi ce que tu en penses :\n\n\`\`\`json\n${JSON.stringify(p, null, 2)}\n\`\`\`\n\nBonne séance !`;

  const text = async (vp) => {
    const { context, page, where, has, none, hasRow, tap, shot, yellow, field, shared, step } = await open(vp, 'texte', 'programme-regle');
    await page.goto(`${BASE}/nouveau-programme`);
    await tap('Importer un programme');
    for (const t of ['Tu importes quoi\u00a0?', 'Un tableau Excel', 'Celui d’Aube, modifié', 'Tu le colles, Aube le lit']) await has(t, 'du panneau');
    await shot('panneau');
    await tap('Un texte de Claude');
    await has('Colle le texte', 'une fois le texte choisi');
    await yellow(0);
    await shot('coller');

    step('demande');
    await tap('Demander un programme à Claude');
    const ask = await shared(1);
    for (const t of ['pose-moi tes questions', 'Mes exercices', '- Tractions', '## Un exercice']) if (!ask.includes(t)) report(where.current, 'demande incomplète', `« ${t} » absent du message`);

    step('erreurs');
    await field.fill('Bonjour, quel est ton objectif ?');
    await has('Il n’y a pas de programme dans ce texte.', 'pour une question de Claude');
    await has('Demander un programme à Claude', 'sans programme dans le texte');
    await shot('rien');
    await field.fill(reply(program).slice(0, 700));
    await has('Il manque un bout du texte.', 'pour un texte coupé');
    await shot('coupe');
    await field.fill(reply({ ...program, seances: [{ semaine: 1, jour: 'jeudis', modele: 'push' }, { semaine: 9, jour: 'lundi', modele: 'push' }] }));
    await has('2 choses à corriger', 'pour deux erreurs');
    await has(/^Ligne \d+ : séance 1 : « jour »/, 'pour un jour mal écrit');
    await shot('erreurs');
    await tap('Envoyer à Claude');
    if (!/- Ligne \d+ : séance 1/.test(await shared(2))) report(where.current, 'erreurs', 'les erreurs ne sont pas dans le message');

    step('récapitulatif');
    await field.fill(reply(program));
    await has('Force d’hiver', 'lu dès qu’il est collé');
    await hasRow(/^Jeudi, Pull A : 19:30$/, 'avec l’heure du fichier');
    await hasRow(/^Lundi, Push A : \d\d:\d\d$/, 'avec une heure proposée');
    for (const t of ['Semaine 4 allégée.', 'Push A change en semaine 3.', 'lun. 7 déc.', 'Du lundi 7 décembre au dimanche 3 janvier']) await has(t, 'du récapitulatif');
    await has('Importer 16 séances', 'du bouton');
    await yellow(1);
    await shot('recap');
    // Rien touché : le retour ne demande rien.
    await tap('Retour');
    await has('Colle le texte', 'en revenant sans rien changer');
    await none(/Abandonner/, 'sans rien avoir changé');
    await field.fill(reply(program));
    await tap(/^Lundi, Push A : /);
    await tap('Lundi, Push A, heure 23');
    await tap('Lundi, Push A, minutes 30');
    await has('Elle finirait après minuit. Choisis plus tôt.', 'à 23:30');
    if (!(await btn(page, 'Importer 16 séances').isDisabled())) report(where.current, 'bouton', 'import possible avec une séance après minuit');
    await shot('minuit');
    await tap('Lundi, Push A, heure 06');
    await hasRow(/^Lundi, Push A : 06:30$/, 'une fois réglée');
    await shot('heure');
    await tap(/^Lundi, Push A : /);
    await tap(/^Samedi, Pull A : /);
    await tap('Sans heure');
    await hasRow(/^Samedi, Pull A : sans heure$/, 'une fois l’heure retirée');
    // La roue vient de se replier : son dernier défilement ne doit pas remettre une heure (00:00).
    await page.waitForTimeout(600);
    await hasRow(/^Samedi, Pull A : sans heure$/, 'un instant après l’avoir retirée');
    await tap('Début moins');
    await has('Force finit le 6 décembre\u00a0: les deux programmes se chevauchent.', 'si on commence plus tôt');
    await shot('chevauche');
    await tap('Retour');
    await has('Abandonner les modifications\u00a0?', 'après un réglage');
    await shot('abandon');
    await tap('Continuer');
    await tap('Début plus');
    await page.waitForTimeout(500); // panneau refermé
    await tap('Importer 16 séances');

    step('importé');
    await has('Semaine 1 sur 4', 'une fois importé');
    await hasRow(/^Push A, Lundi 7 décembre à 06:30/, 'à l’heure choisie');
    await hasRow(/^Pull A, Jeudi 10 décembre à 19:30/, 'à l’heure du fichier');
    await shot('importe');
    for (let i = 0; i < 3; i++) await tap('Semaine suivante');
    await has('Semaine 4 sur 4', 'en dernière semaine');
    await hasRow(/^Push A, Lundi 28 décembre à 06:30/, 'toutes les semaines');
    if ((await page.getByRole('switch', { name: /Semaine allégée/ }).filter({ visible: true }).getAttribute('aria-checked')) !== 'true') report(where.current, 'semaine allégée', 'la semaine 4 n’est pas allégée');
    await context.close();
  };

  // Aucun programme : 18:00 partout, et rien à dire des exercices.
  const none_ = async (vp) => {
    const { context, page, where, has, hasRow, tap, shot, field, shared } = await open(vp, 'sans programme', 'empty');
    await page.goto(`${BASE}/nouveau-programme`);
    await tap('Importer un programme');
    await has('Un texte de Claude', 'du panneau');
    await has('Un tableau Excel', 'sans programme en cours');
    await tap('Un texte de Claude');
    await tap('Demander un programme à Claude');
    if ((await shared(1)).includes('Mes exercices')) report(where.current, 'demande', 'liste d’exercices annoncée alors qu’il n’y en a pas');
    await field.fill(reply({ ...program, semaines: 1, modeles: program.modeles.slice(0, 1), seances: [{ semaine: 1, jour: 'lundi', modele: 'push' }] }));
    await hasRow(/^Lundi, Push A : 18:00$/, 'sans aucune habitude connue');
    await has('Importer 1 séance', 'au singulier');
    await shot('sans-programme');
    await tap('Importer 1 séance');
    await has('Semaine 1 sur 1', 'une fois importé');
    await context.close();
  };
  // Un tableau Excel (lot 57d2) : celui que l'appli exporte vraiment, relu tel quel puis modifié.
  const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const give = async (page, name, bytes, open_) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 30_000 }), open_()]);
    await chooser.setFiles({ name, mimeType: XLSX, buffer: Buffer.from(bytes) });
  };
  const choose = async ({ page, tap }, name, bytes) => {
    await tap('Importer un programme');
    await page.waitForTimeout(500); // panneau monté
    await give(page, name, bytes, () => tap('Un tableau Excel'));
  };
  const head = ['Semaine', 'Jour', 'Heure', 'Séance', 'Exercice', 'Type', 'Séries', 'Reps / durée / distance', 'kg', 'Repos (s)', 'Note'];

  const excel = async (vp) => {
    const x = await open(vp, 'tableau', 'programme-regle');
    const { context, page, where, has, none, hasRow, tap, shot, yellow, step } = x;
    const start = () => page.goto(`${BASE}/nouveau-programme`);
    step('exporté');
    await page.goto(`${BASE}/seances`);
    await btn(page, /^Programme, semaine/, false).click({ timeout: 60_000 });
    await btn(page, 'Options du programme').click({ timeout: 60_000 });
    const line = btn(page, 'Exporter en tableau Excel');
    await line.waitFor({ timeout: 20_000 });
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), line.click()]);
    const bytes = new Uint8Array(readFileSync(await file.path()));

    step('erreurs');
    await start();
    await choose(x, 'Force.xlsx', excelLikeXlsx([head, [1, 'Lundi', 0.75, 'Push A', 'Dips', null, 3, 10, null, 60, null], [2, 'Jeudo', null, 'Push A', 'Dips', null, 30, 10, null, 60, null]]));
    await has('Tableau à corriger', 'pour un tableau faux');
    await has('Ligne 3 : « Jour » doit être un jour de la semaine (Lundi … Dimanche).', 'pour un jour mal écrit');
    await yellow(1);
    await shot('tableau-erreurs');
    // L'heure changée sur une seule des lignes de la séance ne la coupe pas en deux.
    await give(page, 'Force.xlsx', excelLikeXlsx([head, [1, 'Lundi', '08:15', 'Push A', 'Dips', null, 3, 10, null, 60, null], [1, 'Lundi', '07:00', 'Push A', 'Pompes', null, 3, 10, null, 60, null]]), () => tap('Choisir un autre fichier'));
    await has('Ligne 3 : « Push A » n’a pas la même heure qu’à la ligne 2. Mets la même heure sur toutes ses lignes.', 'pour une heure changée sur une seule ligne');
    await shot('tableau-heure');

    step('remplacer');
    await give(page, 'Force.xlsx', bytes, () => tap('Choisir un autre fichier'));
    await has(/^Remplace tes \d+ séances à venir, celles déjà faites restent\. Touche une séance/, 'pour le tableau du programme en cours');
    // Le choix se voit sans défiler, même avec une semaine pleine : sinon seul « Remplacer » se verrait.
    if (((await btn(page, 'En faire un nouveau programme').boundingBox())?.y ?? 9999) > vp.height / 3) report(where.current, 'choix trop bas', '« En faire un nouveau programme » n’est pas dans le premier tiers de l’écran');
    await hasRow(/^Remplacer par \d+ séances$/, 'en bas');
    await has('Semaine 4 allégée.', 'du récapitulatif');
    await none(/^Lundi\u00a0: /, 'pour des jours seulement passés');
    await yellow(1);
    await shot('tableau-remplacer');
    await tap(/^Jeudi, Push B : 07:00$/);
    await tap('Jeudi, Push B, heure 06');
    await tap(/^Jeudi, Push B : 06:00$/);

    step('nouveau');
    await tap('En faire un nouveau programme');
    await has('lun. 7 déc.', 'pour un nouveau programme');
    await hasRow(/^Jeudi, Push B : 06:00$/, 'l’heure déjà changée');
    await hasRow(/^Importer \d+ séances$/, 'en bas');
    await has('Semaine 4 allégée.', 'reprise du programme en cours');
    await yellow(1);
    await shot('tableau-nouveau');
    await tap('Changer plutôt Force');
    await has(/^Remplace tes \d+ séances à venir/, 'de retour sur « Remplacer »');
    await tap('Retour');
    await has('Abandonner les modifications\u00a0?', 'après une heure changée');
    await tap('Continuer');
    await page.waitForTimeout(500); // panneau refermé
    await tap(/^Remplacer par \d+ séances$/);
    await has('Semaine 3 sur 4', 'une fois remplacé');
    await hasRow(/^Push B, Jeudi 26 novembre à 06:00/, 'à l’heure changée');
    await shot('tableau-remplace');

    // Le même tableau, l'heure de la première Push A (3 exercices, 3 lignes) modifiée dans Excel, et sans son numéro : un nouveau programme, celui en cours ne bouge pas.
    step('sans numéro');
    const files = unzipSync(bytes);
    delete files['xl/worksheets/sheet3.xml'];
    files['xl/worksheets/sheet1.xml'] = strToU8(strFromU8(files['xl/worksheets/sheet1.xml']).split('>07:00<').reduce((a, b, i) => a + (i <= 3 ? '>08:15<' : '>07:00<') + b));
    await start();
    await choose(x, 'Force hiver (1).xlsx', zipSync(files));
    await has('Force hiver', 'le nom du fichier');
    await has(/^Lundi, Push A\u00a0: 08:15 en semaine 1\.$/, 'pour une heure changée une seule semaine');
    await hasRow(/^Importer \d+ séances$/, 'par défaut sans numéro');
    await tap(/^Importer \d+ séances$/);
    await has('Semaine 1 sur 4', 'une fois importé');
    await hasRow(/^Push A, Lundi 7 décembre à 08:15/, 'à l’heure de cette semaine');
    await tap('Semaine suivante');
    await hasRow(/^Push A, Lundi 14 décembre à 07:00/, 'à l’heure des autres semaines');
    // Lot 57e2 : deux programmes à la fois ; le menu de l'un mène à l'autre.
    step('deux programmes');
    await page.goto(`${BASE}/seances`);
    await btn(page, /^Programme, semaine/, false).click({ timeout: 60_000 });
    await btn(page, 'Options du programme').click({ timeout: 60_000 });
    await btn(page, /^Prochain programme/, false).waitFor({ timeout: 20_000 }).catch(() => report(where.current, 'programme absent', 'le nouveau programme n’est pas dans le menu de celui en cours'));
    await shot('deux-programmes');
    await btn(page, /^Prochain programme/, false).click();
    await hasRow(/^Push A, Lundi 7 décembre à 08:15/, 'du programme ouvert par le menu');
    await context.close();
  };

  // Sans programme en cours, un tableau est aussi proposé et rien n'est à remplacer.
  const excelSeul = async (vp) => {
    const x = await open(vp, 'tableau sans programme', 'empty');
    const { context, page, has, none, hasRow, tap, shot } = x;
    await page.goto(`${BASE}/nouveau-programme`);
    await choose(x, 'Reprise.xlsx', excelLikeXlsx([head, [1, 'Lundi', 0.75, 'Push A', 'Dips', 'Gainage', 3, 10, null, 60, null], [1, 'Jeudi', null, 'Push A', 'Dips', null, 3, 10, null, 60, null]]));
    await has('Reprise', 'le nom du fichier');
    await hasRow(/^Jeudi, Push A : sans heure$/, 'pour une case Heure vide');
    await has('Dips passe en Gainage, dans toute l’appli.', 'pour un type changé');
    await none(/^Changer plutôt/, 'sans programme en cours');
    await shot('tableau-seul');
    await tap('Importer 2 séances');
    await has('Semaine 1 sur 1', 'une fois importé');
    await context.close();
  };
  const jobs = [];
  for (const vp of [VIEWPORTS.telephone, VIEWPORTS.petit])
    for (const [name, f] of Object.entries({ text, none_, excel, excelSeul })) jobs.push(f(vp).catch((e) => report(`Importer · ${name} · ${vp.width}`, 'arrêt', e.message.split('\n').slice(0, 4).join(' '))));
  await together(jobs);
}
