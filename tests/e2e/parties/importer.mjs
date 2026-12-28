import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, check, report, waitReady, watchConsole, yellowCountOnce } from '../outils.mjs';

/** Lot 57d1 : un programme collé depuis Claude, ses heures, ses erreurs renvoyées, et la demande faite à Claude. */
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
    for (const t of ['Tu importes quoi\u00a0?', 'Un tableau Excel', 'Pour changer les séances à venir de Force', 'Tu le colles, Aube le lit']) await has(t, 'du panneau');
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

  // Aucun programme : pas de tableau proposé, 18:00 partout, et rien à dire des exercices.
  const none_ = async (vp) => {
    const { context, page, where, has, none, hasRow, tap, shot, field, shared } = await open(vp, 'sans programme', 'empty');
    await page.goto(`${BASE}/nouveau-programme`);
    await tap('Importer un programme');
    await has('Un texte de Claude', 'du panneau');
    await none('Un tableau Excel', 'sans programme en cours');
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
  const jobs = [];
  for (const vp of [VIEWPORTS.telephone, VIEWPORTS.petit])
    for (const [name, f] of Object.entries({ text, none_ })) jobs.push(f(vp).catch((e) => report(`Importer · ${name} · ${vp.width}`, 'arrêt', e.message.split('\n').slice(0, 4).join(' '))));
  await together(jobs);
}
