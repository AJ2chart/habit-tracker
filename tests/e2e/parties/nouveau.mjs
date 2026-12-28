import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, check, report, waitReady, watchConsole, yellowCountOnce } from '../outils.mjs';

/** Lot 57c : créer un programme (de zéro sans rien taper, ou d'après le dernier) et ajouter une séance un jour vide. */
export async function nouveauPass(browser) {
  const open = async (vp, name, seed, at = '2026-11-25T08:00:00') => {
    const where = { current: `Nouveau · ${name} · ${vp.width}` };
    const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(at));
    await page.goto(`${BASE}/?seed=${seed}`);
    await waitReady(page);
    const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
    const has = (t, what) => seen(t).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const none = async (t, what) => (await seen(t).count()) && report(where.current, 'texte en trop', `« ${t} » affiché ${what}`);
    const row = (re) => page.getByRole('button', { name: re }).filter({ visible: true });
    const tap = (re) => (typeof re === 'string' ? btn(page, re) : row(re).first()).click({ timeout: 15_000 });
    const shot = async (file) => {
      await page.waitForTimeout(500); // panneau ou écran posé
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/nouveau-${file}-${vp.width}.png` });
    };
    const yellow = async (n) => {
      const got = await yellowCountOnce(page, n);
      if (got !== n) report(where.current, 'boutons jaunes', `${got} bouton(s) jaune(s) (attendu : ${n})`);
    };
    const tab = async (link) => {
      await page.goto(`${BASE}/seances`);
      await row(link).first().click({ timeout: 60_000 });
    };
    return { context, page, where, has, none, row, tap, shot, yellow, tab, step: (s) => (where.current = `Nouveau · ${name} · ${s} · ${vp.width}`) };
  };
  const week = /^Programme, semaine 3 sur 4$/;

  const zero = async (vp) => {
    const o = await open(vp, 'de zéro', 'programme-regle');
    const { context, page, where, has, none, row, tap, shot, yellow, tab, step } = o;
    await tab(week);
    await tap('Options du programme');
    await has('Force', 'en titre du menu');
    await none('Prochain programme', 'sans programme à venir');
    await shot('menu');
    await tap('Nouveau programme');
    for (const t of ['Tu pars de quoi ?', 'Force, 4 semaines. Tes charges à jour', 'Importer un programme', 'Tu composes ta semaine']) await has(t, 'des trois départs');
    await yellow(0);
    await shot('depart');

    step('semaine vide');
    await tap('De zéro');
    await has('Touche un jour pour ajouter une séance.', 'd’une semaine vide');
    if (!(await btn(page, 'Continuer').isDisabled())) report(where.current, 'bouton', '« Continuer » actif sans séance');
    await yellow(0);
    await shot('vide');

    step('type');
    await tap('Lundi, ajouter une séance');
    for (const t of ['Lundi', 'Quel type de séance ?', 'Dos, biceps', 'Legs', 'Hybride', 'Cardio']) await has(t, 'des types');
    await none('Ou la même qu’un autre jour', 'pour la première séance');
    await shot('type');
    await tap('Pull, Dos, biceps');
    await tap(/^Tractions, /);
    await tap(/^Rowing barre, /);
    await has('Ajouter 2 exercices', 'une fois deux exercices choisis');
    await shot('choix');
    // Retour avec des choix : question, puis rien n'est perdu.
    await tap('Retour');
    await has('Abandonner cette séance\u00a0?', 'en quittant des choix');
    await tap('Continuer');
    await tap('Ajouter 2 exercices');

    step('séance');
    for (const t of ['Pull A', 'Lundi', 'Tractions', 'Rowing barre', '18:00']) await (t === '18:00' ? row(/^Lundi : \d\d:\d\d$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'heure', 'heure proposée absente'))
      : has(t, 'de la séance composée'));
    await yellow(1);
    await shot('seance');
    await tap(/^Rowing barre, /);
    await has(/^Dernière fois : /, 'de l’exercice déplié');
    await tap('Charge (kg) plus');
    await shot('seance-reglage');
    await tap('Retour');
    await has('Abandonner les modifications\u00a0?', 'en quittant un réglage');
    await tap('Continuer');
    await tap('Ajouter à lundi');
    await has('1 séance', 'après la première séance');

    step('la même, hybride, cardio');
    await tap('Jeudi, ajouter une séance');
    await has('Ou la même qu’un autre jour', 'une fois une séance posée');
    await shot('type-meme');
    await tap('Reprendre Pull A');
    await has('2 séances', 'après « la même »');
    await tap('Mardi, ajouter une séance');
    await tap('Hybride, Un peu de tout');
    await has('Hybride', 'en titre de la liste');
    await tap(/^Tractions, /);
    await page.getByRole('tab', { name: 'Push' }).filter({ visible: true }).click();
    await tap(/^Dips, /);
    await row(/^Dips, .*numéro 2$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'numéro', 'la numérotation ne continue pas d’un type à l’autre'));
    await shot('hybride');
    await tap('Ajouter 2 exercices');
    await tap('Ajouter à mardi');
    await tap('Samedi, ajouter une séance');
    await tap('Pull, Dos, biceps');
    await tap(/^Curl, /);
    await tap('Ajouter 1 exercice');
    await has('Pull B', 'd’une deuxième séance Pull (Pull A est pris)');
    await tap('Ajouter à samedi');
    await has('4 séances', 'd’une semaine composée');
    await yellow(1);
    await shot('semaine');

    step('modifier, supprimer');
    await tap(/^Pull A, Jeudi/);
    await has('Lundi et jeudi', 'd’une séance posée deux jours');
    await yellow(0);
    await tap(/^Lundi et jeudi : /);
    await tap('Lundi et jeudi, heure 19');
    await tap('Enregistrer');
    for (const re of [/^Pull A, Lundi à 19:/, /^Pull A, Jeudi à 19:/]) await row(re).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'heure', `${re} absent`));
    await tap(/^Pull B, Samedi/);
    await tap('Supprimer la séance');
    await has('3 séances', 'après « Supprimer »');
    await shot('supprimee');
    await tap('Annuler : Pull B supprimée');
    await has('4 séances', 'après « Annuler »');
    await tap('Retour');
    await has('Abandonner ce programme\u00a0?', 'en quittant en pleine création');
    await shot('abandon');
    await tap('Continuer');
    await has('4 séances', 'après « Continuer »');

    step('début');
    await page.waitForTimeout(500);
    await tap('Continuer');
    for (const t of ['Tu commences quand ?', 'lun. 7 déc.', '4 semaines', 'Du lundi 7 décembre au dimanche 3 janvier', 'Créer 16 séances']) await has(t, 'du panneau');
    await none(/se chevauchent/, 'au lundi qui suit la fin du programme');
    await shot('debut');
    await tap('Début moins');
    await has('Force finit le 6 décembre\u00a0: les deux programmes se chevauchent.', 'si on commence plus tôt');
    if (!(await btn(page, 'Début moins').isDisabled())) report(where.current, 'début passé', 'un lundi déjà passé est proposé');
    await shot('debut-chevauche');
    await tap('Début plus');
    await tap('Pendant plus');
    await has('Créer 20 séances', 'pour 5 semaines');
    await tap('Créer 20 séances');

    step('créé');
    await has('Semaine 1 sur 5', 'une fois créé');
    await has(/^7 – 13 déc\., 4 séances$/, 'une fois créé');
    await row(/^Pull A, Lundi 7 décembre à 19:/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance absente', 'Pull A du lundi absente'));
    await shot('cree');
    await tap('Retour');
    await has('Semaine 3 sur 4', 'en revenant au programme en cours');
    await tap('Options du programme');
    await tap('Prochain programme');
    await has(/^7 – 13 déc\./, 'par « Prochain programme »');
    await tap('Options du programme');
    await has('Programme du 7 décembre', 'nom donné par Aube');
    await context.close();
  };

  // Le dernier programme repris tel quel : ni la semaine 4 (allégée), ni la variante ne comptent.
  const last = async (vp) => {
    const { context, page, where, has, none, row, tap, shot, tab, step } = await open(vp, 'le dernier', 'programme');
    await tab(week);
    await tap('Options du programme');
    await tap('Nouveau programme');
    await tap('Mon dernier programme');
    await has('6 séances', 'de la semaine reprise');
    await row(/^Sortie longue et renforcement, Samedi à 10:00$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance', 'samedi 10:00 absent'));
    await shot('dernier');
    // Rien changé : le retour ne demande rien.
    await tap('Retour');
    await has('Tu pars de quoi ?', 'en revenant sans rien changer');
    await none('Abandonner', 'sans rien avoir changé');
    await tap('Mon dernier programme');
    await tap('Continuer');
    await tap('Créer 24 séances');
    await has(/^7 – 13 déc\., 6 séances$/, 'une fois créé');
    // Un seul onglet Séances : celui en cours reste devant.
    await page.goto(`${BASE}/seances`);
    await row(week).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'programme en cours', 'le programme en cours n’est plus dans l’onglet Séances'));
    step('importer');
    await tab(week);
    await tap('Options du programme');
    await tap('Nouveau programme');
    await tap('Importer un programme');
    const json = { version: 1, nom: 'Collé', semaines: 1, modeles: [{ id: 'a', nom: 'Push Z', exercices: [{ nom: 'Dips', mode: 'reps', series: 3, reps: 8 }] }], seances: [{ semaine: 1, jour: 'lundi', modele: 'a' }] };
    await page.getByLabel('Texte du programme').filter({ visible: true }).fill(JSON.stringify(json));
    await tap('Vérifier');
    await tap(/^Importer .*séance/);
    await has('Semaine 1 sur 1', 'une fois importé (la semaine du programme s’ouvre)');
    await context.close();
  };

  // « + » d'un jour vide : seulement aujourd'hui ou plus tard, avec la question du rattrapage.
  const add = async (vp) => {
    const { context, page, where, has, none, row, tap, shot, tab, step } = await open(vp, 'ajouter', 'programme-regle');
    await tab(week);
    const plus = row(/novembre, ajouter une séance$/);
    await plus.first().waitFor({ timeout: 15_000 });
    if ((await plus.count()) !== 1) report(where.current, 'jours vides', `${await plus.count()} « + » (attendu : dimanche seul)`);
    await tap('Dimanche 29 novembre, ajouter une séance');
    for (const t of ['Dimanche', 'Ou la même qu’un autre jour', 'Push A']) await has(t, 'du jour touché');
    await none(/·/, 'parmi les séances à reprendre (variante)');
    await shot('ajout-type');
    await tap('Pull, Dos, biceps');
    await tap(/^Curl, /);
    await tap('Ajouter 1 exercice');
    await has('Pull C', 'nom libre (Pull A et Pull B sont pris)');
    await shot('ajout-seance');
    await tap('Ajouter à dimanche');
    await row(/^Pull C, Dimanche 29 novembre à 07:00$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance absente', 'Pull C absente du dimanche'));
    await has('23 – 29 nov., 8 séances', 'après l’ajout');
    await tap('Semaine suivante');
    if (await row(/^Pull C, /).count()) report(where.current, 'séance en trop', 'Pull C ajoutée aussi la semaine suivante');

    step('rattraper');
    await tap('Semaine précédente');
    await tap(/^Pull C, /);
    await tap('Supprimer la séance');
    await tap('Dimanche 29 novembre, ajouter une séance');
    await tap('Reprendre Jambes');
    await has('Jambes d’hier n’est pas faite. Tu la rattrapes\u00a0?', 'avant d’ajouter');
    await shot('rattraper');
    await tap('Annuler');
    await has('Quel type de séance ?', 'après « Annuler »');
    await page.waitForTimeout(500);
    await tap('Reprendre Jambes');
    await tap('Oui, la rattraper');
    await row(/^Jambes, Dimanche 29 novembre à 07:00$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'non rattrapée', 'Jambes absente du dimanche'));
    if (await row(/^Jambes, Mardi 24/).count()) report(where.current, 'séance en double', 'Jambes est restée le mardi');
    await has('23 – 29 nov., 7 séances', 'une séance rattrapée n’en ajoute pas');
    await page.goto(`${BASE}/programme-ajout?plan=inconnu&jour=2026-11-29`);
    await has('Ce programme n’existe plus.', 'pour un programme inconnu');
    await check(page, where.current);
    await context.close();
  };

  // Sans aucun programme, puis à la fin d'un programme : « Voir la suite » une fois le suivant créé.
  const doors = async (vp) => {
    const a = await open(vp, 'sans programme', 'empty');
    await a.tab(/^Lancer un programme$/);
    await a.has('Tu pars de quoi ?', 'depuis « Lancer un programme »');
    await a.none('Mon dernier programme', 'sans aucun programme');
    await a.shot('sans-programme');
    // Aucun exercice connu : on en crée un, en l'écrivant.
    await a.tap('De zéro');
    await a.tap('Lundi, ajouter une séance');
    await a.tap('Cardio, Course, vélo, fractionné');
    await a.has('Aucun exercice de ce type. Écris un nom pour le créer.', 'sans aucun exercice');
    await a.page.getByLabel('Chercher ou créer un exercice').filter({ visible: true }).fill('vélo-élliptique');
    await a.tap('Créer « Vélo-élliptique »');
    await a.tap('Ajouter 1 exercice');
    await a.has('Cardio A', 'd’une séance de cardio');
    await a.tap('Ajouter à lundi');
    // Créé pour lundi, il est déjà proposé vendredi.
    await a.tap('Vendredi, ajouter une séance');
    await a.tap('Cardio, Course, vélo, fractionné');
    await a.row(/^Vélo-élliptique, /).waitFor({ timeout: 10_000 }).catch(() => report(a.where.current, 'exercice absent', 'un exercice créé pour lundi n’est pas proposé vendredi'));
    await a.context.close();
    const b = await open(vp, 'la suite', 'programme-fini');
    await b.tab(/^Choisir la suite$/);
    await b.tap('Mon dernier programme');
    await b.has('6 séances', 'du programme fini');
    await b.tap('Continuer');
    await b.has('lun. 30 nov.', 'lundi suivant, le programme est fini');
    await b.tap(/^Créer \d+ séances$/);
    await b.has('Semaine 1 sur 4', 'une fois créé');
    await b.page.goto(`${BASE}/seances`);
    await b.has('Voir la suite', 'une fois la suite créée');
    await b.page.waitForTimeout(1100);
    await b.shot('suite');
    await b.tap(/^Voir la suite, commence /);
    await b.has(/^30 nov\. – 6 déc\., 6 séances$/, 'par « Voir la suite »');
    await b.context.close();
  };
  const jobs = [];
  for (const vp of [VIEWPORTS.telephone, VIEWPORTS.petit])
    for (const [name, f] of Object.entries({ zero, last, add, doors })) jobs.push(f(vp).catch((e) => report(`Nouveau · ${name} · ${vp.width}`, 'arrêt', e.message.split('\n').slice(0, 4).join(' '))));
  await together(jobs);
}
