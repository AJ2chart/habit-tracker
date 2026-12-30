import { together } from '../lanceur.mjs';
import { BASE, OUT, VIEWPORTS, btn, check, numberIs, report, waitReady, watchConsole, yellowCountOnce } from '../outils.mjs';

/**
 * Lot 57a : le programme en cours (`?seed=programme-regle`, mercredi 25 nov. 2026, semaine 3 sur 4). La semaine en sept
 * jours, une séance réglée sur place (nombres, clavier, ordre, ajout, création), « Tu changes quoi ? » et ses séances à
 * part, l'abandon, la suppression annulable, le même écran depuis Séances, Aujourd'hui et la séance en cours.
 */
export async function reglagePass(browser) {
  const open = async (vp, name) => {
    const where = { current: name };
    const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date('2026-11-25T08:00:00'));
    await page.goto(`${BASE}/?seed=programme-regle`);
    await waitReady(page);
    const seen = (t) => (typeof t === 'string' ? page.getByText(t, { exact: true }) : page.getByText(t)).filter({ visible: true });
    const has = (t, what) => seen(t).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const none = async (t, what) => (await seen(t).count()) && report(where.current, 'texte en trop', `« ${t} » affiché ${what}`);
    const row = (re) => page.getByRole('button', { name: re }).filter({ visible: true });
    const shot = async (file) => {
      await page.waitForTimeout(500); // panneau ou écran posé
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/reglage-${file}-${vp.width}.png` });
    };
    const week = async () => {
      await page.goto(`${BASE}/seances`);
      await row(/^Programme, semaine 3 sur 4$/).click({ timeout: 60_000 });
      await has('Semaine 3 sur 4', 'en ouvrant « Programme »');
    };
    const yellow = async (n) => {
      const got = await yellowCountOnce(page, n);
      if (got !== n) report(where.current, 'boutons jaunes', `${got} bouton(s) jaune(s) (attendu : ${n})`);
    };
    return { context, page, where, has, none, row, shot, week, yellow };
  };
  const value = (page, label) => page.getByLabel(label, { exact: true }).filter({ visible: true });

  const sizes = [VIEWPORTS.telephone, VIEWPORTS.petit].map(async (vp) => {
    const { context, page, where, has, none, row, shot, week, yellow } = await open(vp, `Réglage · semaine · ${vp.width}`);
    await week();
    for (const t of ['23 – 29 nov., 7 séances', 'Mer.', '25', 'Repos', 'Semaine allégée', '5 exercices, 17 séries']) await has(t, 'de la semaine 3');
    const names = await row(/^(Push|Jambes|Pull|Sortie).*novembre/).evaluateAll((l) => l.map((x) => x.getAttribute('aria-label')));
    const saturday = names.filter((n) => n.includes('Samedi 28'));
    if (names.length !== 7 || !/^Sortie.*10:00/.test(saturday[0]) || !/^Pull A.*18:00/.test(saturday[1] ?? '')) report(where.current, 'séances de la semaine', names.join(' | '));
    if (!names[0].endsWith(', faite') || !names[1].endsWith(', pas faite')) report(where.current, 'séances passées', `${names[0]} | ${names[1]}`);
    await yellow(0);
    await shot('semaine');

    where.current = `Réglage · semaine finie et suivante · ${vp.width}`;
    await btn(page, 'Semaine précédente').click();
    await has('Semaine 2 sur 4', 'après ‹');
    await none('Semaine allégée', 'dans une semaine finie');
    await btn(page, 'Semaine suivante').click();
    await btn(page, 'Semaine suivante').click();
    await has('Semaine 4 sur 4', 'après ›');
    for (const t of ['5 exercices, 12 séries', /modifiée$/]) await has(t, 'de la semaine allégée');
    if (!(await btn(page, 'Semaine suivante').isDisabled())) report(where.current, 'bouton', '« › » reste actif sur la dernière semaine');
    const light = page.getByRole('switch', { name: 'Semaine allégée' }).filter({ visible: true });
    if ((await light.getAttribute('aria-checked')) !== 'true') report(where.current, 'interrupteur', 'la semaine 4 n’est pas allégée');
    await shot('semaine-allegee');
    await light.click();
    await has('5 exercices, 17 séries', 'une fois la semaine normale');
    await light.click();
    await has('5 exercices, 12 séries', 'une fois la semaine de nouveau allégée');

    where.current = `Réglage · séance · ${vp.width}`;
    await row(/^Pull A, Mercredi 2 décembre/).click();
    for (const t of ['Mercredi 2 décembre', '07:00', 'Tractions', '3 × 10 à 40 kg', 'Ajouter un exercice', 'Supprimer la séance', 'Semaine allégée : une série de moins, déjà comptée.']) await has(t, 'de la séance');
    await yellow(0);
    await shot('seance');
    await row(/^Rowing barre, /).click();
    for (const t of [/^Dernière fois : /, 'Semaine normale : 4 séries', 'Séries', 'Répétitions', 'Charge (kg)', 'Repos', 'Retirer l’exercice']) await has(t, 'de l’exercice déplié');
    await btn(page, 'Charge (kg) plus').click();
    await has('3 × 10 à 42,5 kg', 'après « + »');
    await yellow(1);
    // Clavier : valeur tapée, valeur impossible remise en quittant le champ.
    await value(page, 'Répétitions').fill('12');
    await has('3 × 12 à 42,5 kg', 'après une valeur tapée');
    await value(page, 'Séries').fill('0');
    await value(page, 'Repos').click();
    if ((await value(page, 'Séries').inputValue()) !== '3') report(where.current, 'saisie impossible', `« ${await value(page, 'Séries').inputValue()} » séries gardées`);
    await value(page, 'Note pour Rowing barre').fill('Coudes serrés');
    await shot('exercice');
    await btn(page, 'Enregistrer').click();
    for (const t of ['Tu changes quoi ?', '3 séances', 'mer. 2 déc.', '2 séances réglées à part ne changent pas.']) await has(t, 'de la question');
    await none(/^Semaine allégée : le nombre de séries/, 'alors que les séries n’ont pas changé');
    await shot('question');
    await btn(page, 'Toutes les Pull A à venir, 3 séances').click();
    await has('3 × 12 à 42,5 kg', 'une fois enregistrée');
    await btn(page, 'Enregistré').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'écran quitté', 'enregistrer ne laisse pas sur la séance'));
    await yellow(0);
    await btn(page, 'Retour').click();
    await has('Semaine 4 sur 4', 'après l’enregistrement');
    for (const [day, w] of [['Mercredi 25 novembre', 3], ['Samedi 28 novembre', 3]]) {
      while (!(await page.getByText(`Semaine ${w} sur 4`).filter({ visible: true }).count())) await btn(page, 'Semaine précédente').click();
      await row(new RegExp(`^Pull A, ${day}`)).click();
      await has('4 × 12 à 42,5 kg', `de la Pull A du ${day}`);
      await btn(page, 'Retour').click();
      await has('Semaine 3 sur 4', 'au retour');
    }
    await btn(page, 'Semaine suivante').click();
    for (const day of ['Dimanche 6 décembre', 'Vendredi 4 décembre']) {
      await row(new RegExp(`^Pull A.*${day} à 18:00`)).click();
      await has('3 × 10 à 40 kg', `de la séance à part du ${day}`);
      await btn(page, 'Retour').click();
      await has('Semaine 4 sur 4', 'au retour');
    }

    where.current = `Réglage · ajouter · ${vp.width}`;
    await row(/^Pull A, Mercredi 2 décembre/).click();
    await btn(page, 'Ajouter un exercice').click();
    for (const t of ['Pull', 'Choisis dans l’ordre, règle ensuite.', 'déjà dans la séance']) await has(t, 'de l’ajout');
    await row(/^Tirage vertical, /).click();
    await has('6', 'devant le premier choix (cinq exercices déjà là)');
    const search = page.getByLabel('Chercher ou créer un exercice').filter({ visible: true });
    await search.fill('squat');
    await none(/^Créer/, 'alors que Squat existe');
    await row(/^Squat, /).click();
    await has('7', 'devant l’exercice d’un autre type');
    await search.fill('écarté-poulie');
    await shot('creer');
    await row(/^Créer « Écarté-poulie »$/).click();
    await has('8', 'devant l’exercice créé');
    await shot('ajouter');
    await btn(page, 'Ajouter 3 exercices').click();
    for (const t of ['Reps', 'Durée', 'Distance', '2 × 10', 'Semaine normale : 3 séries']) await has(t, 'de l’exercice créé, déplié (une série de moins)');
    const last = await page.getByRole('tab', { name: 'Intervalles' }).filter({ visible: true }).boundingBox();
    if (!last || last.x + last.width > vp.width - 23) report(where.current, 'hors de la marge', '« Intervalles » dépasse la marge de droite');
    await page.getByRole('tab', { name: 'Durée' }).filter({ visible: true }).click();
    await has('2 × 45 s', 'une fois compté en durée');
    await shot('cree');
    await btn(page, 'Retirer l’exercice').click();
    await none('Écarté-poulie', 'après « Retirer l’exercice »');

    where.current = `Réglage · glisser · ${vp.width}`;
    const order = () => page.getByLabel(/^Déplacer /).filter({ visible: true }).evaluateAll((l) => l.map((x) => x.getAttribute('aria-label').slice(9)));
    await page.getByLabel('Déplacer Tractions').filter({ visible: true }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const grip = await page.getByLabel('Déplacer Tractions').filter({ visible: true }).boundingBox();
    const next = await page.getByLabel('Déplacer Curl').filter({ visible: true }).boundingBox();
    if (grip.width < 44 || grip.height < 44) report(where.current, 'poignée trop petite', `${Math.round(grip.width)} × ${Math.round(grip.height)}`);
    const x = grip.x + grip.width / 2;
    await page.mouse.move(x, grip.y + grip.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x, grip.y + grip.height / 2 + ((next.y - grip.y) * i) / 8);
    await page.waitForTimeout(100);
    await page.screenshot({ path: `${OUT}/reglage-glisser-${vp.width}.png` });
    await page.mouse.up();
    await page.waitForTimeout(300);
    if ((await order()).slice(0, 3).join() !== 'Rowing barre,Curl,Tractions') report(where.current, 'ordre', (await order()).join(', '));
    if (await page.getByRole('button', { expanded: true }).filter({ visible: true }).count()) report(where.current, 'toucher au relâcher', 'relâcher le glisser a déplié un exercice');

    where.current = `Réglage · abandonner · ${vp.width}`;
    await btn(page, 'Retour').click();
    await has(/^Abandonner les modifications\s\?$/, 'en quittant une séance changée');
    await shot('abandonner');
    await btn(page, 'Continuer').click();
    await has('Mercredi 2 décembre', 'après « Continuer »');
    await page.waitForTimeout(500);
    await btn(page, 'Enregistrer').click();
    await btn(page, 'Juste celle-ci').click();
    await btn(page, 'Enregistré').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'écran quitté', 'enregistrer ne laisse pas sur la séance'));
    await yellow(0);
    await btn(page, 'Retour').click();
    await has('Semaine 4 sur 4', 'après l’enregistrement');
    await has(/^7 exercices, \d+ séries, modifiée$/, 'de la séance réglée seule');
    await row(/^Pull B, Vendredi 4 décembre/).click();
    await btn(page, 'Ajouter un exercice').click();
    await row(/^Tractions, /).click();
    await btn(page, 'Retour').click();
    await btn(page, 'Abandonner').click();
    await has('Vendredi 4 décembre', 'après l’abandon de l’ajout');
    await yellow(0);

    // Supprimée depuis son écran : la semaine la retire, « Annuler » la remet.
    where.current = `Réglage · supprimer · ${vp.width}`;
    await btn(page, 'Supprimer la séance').click();
    await has('Ton programme aura une séance de moins.', 'avant de supprimer');
    await btn(page, 'Oui, supprimer Pull B').click();
    await has('Supprimé', 'après la suppression');
    if (await row(/^Pull B, Vendredi 4 décembre/).count()) report(where.current, 'séance gardée', 'la séance supprimée est encore dans la semaine');
    await shot('supprimer');
    await btn(page, 'Annuler : Supprimé').click();
    await row(/^Pull B, Vendredi 4 décembre/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'annulation', '« Annuler » ne remet pas la séance'));

    where.current = `Réglage · séances passées · ${vp.width}`;
    await btn(page, 'Semaine précédente').click();
    await row(/^Jambes, .*pas faite$/).click();
    await has('Faire maintenant', 'd’une séance ratée');
    await shot('ratee');
    await btn(page, 'Déplacer : Jambes').click();
    await page.getByLabel('Activité', { exact: true }).or(row(/^Enregistrer/)).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'fiche absente', '« Déplacer » n’ouvre pas la fiche'));
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/reglage-deplacer-${vp.width}.png` });
    await context.close();
  });

  const links = (async () => {
    const { context, page, where, has, none, row, shot, yellow } = await open(VIEWPORTS.telephone, 'Réglage · depuis Aujourd’hui');
    await page.goto(`${BASE}/`);
    await row(/^Pull A, .*Ouvrir$/).first().click({ timeout: 60_000 });
    // Sans fiche : son écran s'ouvre directement, « Commencer » en bas le jour même.
    // Attendre l'adresse : « Mercredi 25 novembre » est déjà écrit dans Aujourd'hui, et l'adresse lue trop tôt était vide.
    await page.waitForURL(/programme-seance\?.*slot=/, { timeout: 15_000 });
    await has('Mercredi 25 novembre', 'depuis Aujourd’hui');
    const sessionUrl = page.url();
    // Touchée dans le widget : le même écran, et le retour ramène à Aujourd'hui.
    await page.goto(`${BASE}/?w=1&t=1&day=2026-11-25&block=${new URL(sessionUrl).searchParams.get('slot')}`);
    await btn(page, 'Commencer la séance').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'widget', 'la séance touchée dans le widget ne s’ouvre pas'));
    await btn(page, 'Retour').click();
    await row(/^Pull A, .*Ouvrir$/).first().click({ timeout: 15_000 });
    await btn(page, 'Commencer la séance').waitFor({ timeout: 15_000 }); // sinon les vérifications suivantes liraient encore Aujourd'hui
    await none(/modèle/i, 'dans l’écran d’une séance');
    await none('Modifier le bloc', 'l’ancienne fiche ne s’ouvre plus');
    await yellow(1);
    await shot('commencer');
    await row(/^Curl, /).click();
    await btn(page, 'Repos plus').click();
    await none('Commencer la séance', 'tant qu’un changement n’est pas enregistré');
    await btn(page, 'Enregistrer').click();
    await btn(page, 'Juste celle-ci').click();
    // Un second toucher juste après ne lance pas la séance.
    await btn(page, 'Enregistré').click({ force: true, timeout: 10_000 }).catch(() => report(where.current, 'enregistré absent', '« Enregistré » ne s’affiche pas'));
    await none('Valider la série', 'après un second toucher sur « Enregistrer »');
    await btn(page, 'Commencer la séance').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'commencer absent', '« Commencer la séance » ne revient pas après l’enregistrement'));
    // Lancée d'ici, la quitter ramène à l'onglet Séances (lot 65b1), pas à la préparation, et elle attend.
    await btn(page, 'Commencer la séance').click();
    await btn(page, 'Valider la série').waitFor({ timeout: 15_000 });
    await btn(page, 'Retour').click();
    await btn(page, 'Commencer Pull A').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'retour', 'quitter la séance ne ramène pas à l’onglet Séances'));
    where.current = 'Réglage · séance en cours';
    await page.goto(`${BASE}/`);
    await row(/^Pull A, .*Ouvrir$/).first().click({ timeout: 60_000 });
    await btn(page, 'Commencer la séance').click();
    await btn(page, 'Valider la série').click({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await row(/^(Menu|Plus|Options)/).last().click();
    await btn(page, 'Modifier la séance').click();
    await has('Modifier Pull A', 'depuis la séance en cours');
    await none('Supprimer la séance', 'pendant la séance');
    await row(/^Curl, /).click();
    await btn(page, 'Séries plus').click();
    await btn(page, 'Reprendre la séance').click();
    await has('3 séances', 'depuis la séance en cours (celle-ci comprise)');
    await shot('en-cours');
    await btn(page, 'Juste celle-ci').click();
    await row(/^Corriger la série 1/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'écran absent', 'la séance en cours ne revient pas'));

    // Déjà notée : supprimer sa séance demande quoi faire des séries.
    where.current = 'Réglage · supprimer une séance notée';
    await page.goto(`${BASE}/`);
    await row(/^Pull A, .*Ouvrir$/).first().click({ timeout: 60_000 });
    // Reprise en plein repos, ou sur la série suivante : c'est l'écran de la séance dans les deux cas.
    await page.waitForURL(/\/seance\?slot=/, { timeout: 15_000 }).catch(() => report(where.current, 'reprise', `une séance commencée ne se rouvre pas directement (${page.url()})`));
    await btn(page, 'Passer le repos').or(btn(page, 'Valider la série')).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'reprise', 'écran de la séance absent'));
    await page.goto(sessionUrl);
    await btn(page, 'Supprimer la séance').click();
    for (const t of ['Garder ses séries\u00a0?', 'Garder les séries', 'Supprimer aussi les séries', /Ton programme aura une séance de moins\./]) await has(t, 'd’une séance déjà notée');
    await shot('notee');
    await context.close();
  })();

  // Lot 57b : jour et heure sur place, puis une charge préparée retrouvée à la salle.
  const moves = [VIEWPORTS.telephone, VIEWPORTS.petit].map(async (vp) => {
    const { context, page, where, has, none, row, shot, week, yellow } = await open(vp, `Réglage · jour · ${vp.width}`);
    await week();
    await row(/^Pull A, Samedi 28 novembre/).click();
    const when = row(/^Samedi 28 novembre, 18:00$/);
    await when.click();
    for (const t of ['Lun.', 'Dim.', '28', 'Heure']) await has(t, 'du jour et de l’heure');
    for (const [day, off] of [['Lundi 23 novembre', true], ['Mardi 24 novembre', true], ['Mercredi 25 novembre', false], ['Dimanche 29 novembre', false]])
      if ((await btn(page, day).isDisabled()) !== off) report(where.current, 'jour proposé', `« ${day} » ${off ? 'proposé alors qu’il est passé' : 'pas proposé'}`);
    await yellow(0);
    await shot('jour');
    await btn(page, 'Vendredi 27 novembre').click();
    await has(/^Ce jour-là, tu as déjà /, 'd’un jour déjà pris');
    await has('Déplacer à vendredi', 'une fois le jour choisi');
    await yellow(1);
    await shot('jour-pris');
    await btn(page, 'Dimanche 29 novembre').click();
    await has('Rien d’autre ce jour-là.', 'd’un jour libre');
    // Retour du jour d'origine : plus rien à enregistrer.
    await btn(page, 'Samedi 28 novembre').click();
    await yellow(0);
    await btn(page, 'Dimanche 29 novembre').click();
    await btn(page, 'Déplacer à dimanche').click();
    await btn(page, 'Enregistré').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'écran quitté', 'enregistrer ne laisse pas sur la séance'));
    await yellow(0);
    await btn(page, 'Retour').click();
    await has('Semaine 3 sur 4', 'après « Déplacer » (sans question)');
    await none('Tu changes quoi ?', 'pour un simple changement de jour');
    await row(/^Pull A, Dimanche 29 novembre à 18:00$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance non déplacée', 'Pull A absente du dimanche 29'));
    if (await row(/^Pull A, Samedi 28 novembre/).count()) report(where.current, 'séance en double', 'Pull A est restée le samedi 28');

    where.current = `Réglage · heure · ${vp.width}`;
    await row(/^Pull A, Mercredi 25 novembre à 07:00$/).click();
    await row(/^Mercredi 25 novembre, 07:00$/).click();
    await btn(page, 'Heure : 07:00').click();
    await btn(page, 'Heure, heure 08').click();
    await row(/^Mercredi 25 novembre, 08:00$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'heure', 'la ligne du jour ne suit pas la roue'));
    await shot('heure');
    await btn(page, 'Enregistrer').click();
    // La Pull A du dimanche est à 18:00 : elle garde son heure, et c'est dit.
    for (const t of ['2 séances', /1 séance à une autre heure garde la sienne\./]) await has(t, 'de la question');
    await shot('heure-question');
    await btn(page, 'Toutes les Pull A à venir, 2 séances').click();
    await btn(page, 'Enregistré').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'écran quitté', 'enregistrer ne laisse pas sur la séance'));
    await yellow(0);
    await btn(page, 'Retour').click();
    await has('Semaine 3 sur 4', 'après l’enregistrement');
    for (const re of [/^Pull A, Mercredi 25 novembre à 08:00$/, /^Pull A, Dimanche 29 novembre à 18:00$/]) await row(re).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'heure', `${re} absent`));
    await none(/modifiée$/, 'pour un simple changement d’heure');
    await btn(page, 'Semaine suivante').click();
    await row(/^Pull A, Mercredi 2 décembre à 08:00$/).click();
    await row(/^Mercredi 2 décembre, 08:00$/).click();
    await btn(page, 'Heure : 08:00').click();
    await btn(page, 'Sans heure').click();
    await row(/^Mercredi 2 décembre, sans heure$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'heure', '« Sans heure » ne retire pas l’heure'));
    await btn(page, 'Heure : sans heure').click();
    await btn(page, /^Heure : \d\d:\d\d$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'heure', 'une séance sans heure ne reçoit pas d’heure proposée'));
    await btn(page, 'Sans heure').click();
    await btn(page, 'Retour').click();
    await btn(page, 'Abandonner').click();
    await row(/^Pull A, Mercredi 2 décembre à 08:00$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'abandon', 'l’heure abandonnée a été enregistrée'));

    where.current = `Réglage · charge préparée · ${vp.width}`;
    await btn(page, 'Semaine précédente').click();
    await row(/^Pull A, Mercredi 25 novembre/).click();
    await row(/^Tractions, /).click();
    await value(page, 'Charge (kg)').fill('62,5');
    await btn(page, 'Enregistrer').click();
    await btn(page, 'Juste celle-ci').click();
    await btn(page, 'Enregistré').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'écran quitté', 'enregistrer ne laisse pas sur la séance'));
    await yellow(0);
    await btn(page, 'Retour').click();
    await has('Semaine 3 sur 4', 'après l’enregistrement');
    await page.goto(`${BASE}/`);
    await row(/^Pull A, .*Ouvrir$/).first().click({ timeout: 60_000 });
    await btn(page, 'Commencer la séance').click();
    const load = async (kg, what) => numberIs(page, where, 'Kilos', kg, what);
    await load('62,5', 'à la salle (préparée la veille)');
    await has(/^Dernière fois : /, 'sous la charge préparée');
    await shot('salle');
    await btn(page, 'Valider la série').click();
    await page.waitForTimeout(800);
    // Changée pendant la séance : la série suivante la prend.
    await row(/^(Menu|Plus|Options)/).last().click();
    await btn(page, 'Modifier la séance').click();
    await has('Modifier Pull A', 'depuis la séance en cours');
    if (await page.getByLabel(/^Mercredi 25 novembre, /).filter({ visible: true }).count()) report(where.current, 'jour réglable', 'le jour d’une séance commencée s’affiche encore');
    await row(/^Tractions, /).click();
    await value(page, 'Charge (kg)').fill('65');
    await btn(page, 'Reprendre la séance').click();
    await btn(page, 'Juste celle-ci').click();
    await btn(page, 'Passer le repos').click();
    await load('65', 'après un changement pendant la séance');

    // Une séance d'un autre jour, faite aujourd'hui : elle change de jour avant de commencer.
    where.current = `Réglage · faire maintenant · ${vp.width}`;
    await week();
    await row(/^Pull A, Dimanche 29 novembre/).click();
    await btn(page, 'Faire maintenant').waitFor({ timeout: 15_000 }); // l'écran de la séance est bien affiché
    await none('Commencer la séance', 'd’une séance d’un autre jour');
    await btn(page, 'Faire maintenant').click();
    await btn(page, 'Valider la série').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'séance absente', '« Faire maintenant » n’ouvre pas la séance'));
    await week();
    await row(/^Pull A, Mercredi 25 novembre à 18:00/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'jour', 'la séance n’est pas passée à aujourd’hui'));
    if (await row(/^Pull A, Dimanche 29 novembre/).count()) report(where.current, 'séance en double', 'Pull A est restée le dimanche 29');
    await context.close();
  });

  // Lot 57f : semaine 4, allégée. Des séries réglées sont faites telles quelles, sans toucher à une semaine normale.
  const lights = [VIEWPORTS.telephone, VIEWPORTS.petit].map(async (vp) => {
    const { context, page, where, has, none, row, shot, week, yellow } = await open(vp, `Réglage · séries allégées · ${vp.width}`);
    const saved = () => btn(page, 'Enregistré').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'enregistré absent', '« Enregistré » ne s’affiche pas'));
    const pullA = () => row(/^Pull A, Mercredi 2 décembre/).click();
    const back = async (n) => {
      await btn(page, 'Retour').click();
      await has(`Semaine ${n} sur 4`, 'au retour');
    };
    await week();
    await btn(page, 'Semaine suivante').click();
    await pullA();
    for (const t of ['3 × 8', 'Semaine allégée : une série de moins, déjà comptée.']) await has(t, 'd’une séance pas encore réglée');
    await row(/^Tractions, /).click();
    await btn(page, 'Séries plus').click();
    for (const t of ['4 × 8', 'Semaine normale : 4 séries', 'Semaine allégée, mais tu as réglé certaines séries.']) await has(t, 'après « + » sur les séries');
    await yellow(1);
    await shot('allegee-series');
    await btn(page, 'Enregistrer').click();
    await saved();
    await none('Tu changes quoi ?', 'pour des séries seules');
    await yellow(0);
    await back(4);
    await has('5 exercices, 13 séries, modifiée', 'de la séance réglée');
    const toggle = page.getByRole('switch', { name: 'Semaine allégée' }).filter({ visible: true });
    await toggle.click();
    await has('5 exercices, 17 séries, modifiée', 'une fois la semaine normale');
    await toggle.click();
    await has('5 exercices, 13 séries, modifiée', 'une fois la semaine de nouveau allégée');

    // Remises au nombre allégé : le réglage disparaît.
    where.current = `Réglage · séries allégées remises · ${vp.width}`;
    await pullA();
    await row(/^Tractions, /).click();
    await btn(page, 'Séries moins').click();
    await has('Semaine allégée : une série de moins, déjà comptée.', 'une fois le nombre allégé remis');
    await btn(page, 'Enregistrer').click();
    await saved();
    await back(4);
    await row(/^Pull A, Mercredi 2 décembre à 07:00$/).waitFor({ timeout: 10_000 });
    await has('5 exercices, 12 séries', 'du nombre allégé remis');

    // Séries et kilos, pour toutes : les kilos seulement passent aux autres.
    where.current = `Réglage · séries et kilos · ${vp.width}`;
    await pullA();
    await row(/^Tractions, /).click();
    await btn(page, 'Séries plus').click();
    await btn(page, 'Charge (kg) plus').click();
    await btn(page, 'Enregistrer').click();
    for (const t of ['Tu changes quoi ?', /^Semaine allégée : le nombre de séries ne change que pour celle-ci\./]) await has(t, 'de la question');
    await shot('allegee-question');
    await btn(page, 'Toutes les Pull A à venir, 3 séances').click();
    await saved();
    await has('4 × 8 à 2,5 kg', 'de la séance réglée');
    await back(4);
    await btn(page, 'Semaine précédente').click();
    await row(/^Pull A, Samedi 28 novembre/).click();
    await has('4 × 8 à 2,5 kg', 'd’une semaine normale (ses 4 séries, les nouveaux kilos)');
    await none(/^Semaine allégée/, 'dans une semaine normale');

    // Le jour venu, à la salle : le même nombre.
    where.current = `Réglage · séries allégées à la salle · ${vp.width}`;
    await page.clock.setFixedTime(new Date('2026-12-02T08:00:00'));
    await page.goto(`${BASE}/`);
    await row(/^Pull A, .*Ouvrir$/).first().click({ timeout: 60_000 });
    await btn(page, 'Commencer la séance').click({ timeout: 15_000 });
    await btn(page, 'Valider la série').waitFor({ timeout: 15_000 });
    await has(/série 1 sur 4$/, 'à la salle');
    await shot('allegee-salle');
    await context.close();
  });

  await together([...sizes, links, ...moves, ...lights]);
}
