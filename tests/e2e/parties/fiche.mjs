import { BASE, MORNING, NIGHT, OUT, VIEWPORTS, btn, check, editTask, fiche, gotoToday, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 15 : fiche « Nouveau bloc » refaite. Elle tient sur un écran de téléphone sans défiler (tâche, séance
 * avec son modèle, séance modifiée avec Dupliquer et Supprimer), et chaque ligne ouvre son choix.
 */
export async function fichePass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Fiche · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  /** Capture de la fiche : images arrivées, sans le contour que le navigateur met au champ actif (absent sur Android). */
  const shot = async (name) => {
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-modal="true"] img')].every((i) => i.complete), null, { timeout: 10_000 });
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/${name}.png` });
  };
  /** La fiche ne défile pas : aucun panneau de la feuille plus haut que sa place, « Enregistrer » à l'écran. */
  const fits = async (what, { withSave = true } = {}) => {
    await page.waitForTimeout(500);
    const over = await page.evaluate(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].pop() ?? document.body;
      return [...dialog.querySelectorAll('*')]
        .filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 2)
        .map((e) => e.scrollHeight - e.clientHeight);
    });
    if (over.length) report(where.current, 'fiche qui défile', `${what} : la fiche défile de ${over.join(', ')} px (elle doit tenir sur un écran)`);
    if (!withSave) return;
    const save = page.getByRole('button', { name: /^Enregistrer/ }).filter({ visible: true }).first();
    const box = await save.boundingBox();
    if (!box || box.y + box.height > VIEWPORTS.petit.height) report(where.current, 'enregistrer caché', `${what} : « Enregistrer » sous le bord de l’écran`);
  };

  /** Lot 55a : tout ce qui est jaune dans la fiche (fond, trait, texte, icône) ; seul « Enregistrer » l'est, quand il sert. */
  const yellow = async (what, want) => {
    const got = await page.evaluate(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].pop();
      const own = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      return [...dialog.querySelectorAll('*')]
        .filter((e) => {
          const s = getComputedStyle(e);
          return s.backgroundColor === 'rgb(255, 210, 63)' || (parseFloat(s.borderTopWidth) > 0 && s.borderTopColor === 'rgb(255, 210, 63)') || (parseFloat(s.borderBottomWidth) > 0 && s.borderBottomColor === 'rgb(255, 210, 63)') || (own(e) && s.color === 'rgb(255, 210, 63)');
        })
        .map((e) => e.innerText.trim());
    });
    if (got.join() !== want.join()) report(where.current, 'jaune de la fiche', `${what} : attendu « ${want.join(', ')} », trouvé « ${got.join(', ')} »`);
  };

  // Tâche : titre en premier, puis le type (curseur dedans, en haut de l'écran : le clavier ne le cache pas).
  where.current = 'Fiche · nouvelle tâche';
  await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
  const title = page.getByLabel('Titre du bloc');
  await title.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(500);
  if ((await btn(page, 'Type : Tâche').getAttribute('aria-selected')) !== 'true') report(where.current, 'type par défaut', '« Tâche » n’est pas choisi par défaut');
  for (const k of ['Tâche', 'RDV', 'Séance']) if (!(await btn(page, `Type : ${k}`).count())) report(where.current, 'type absent', `tuile « ${k} » absente`);
  for (const k of ['TSSR', 'Routine']) if (await page.getByRole('button', { name: `Type : ${k}`, exact: true }).count()) report(where.current, 'type retiré encore là', `tuile « ${k} » encore proposée (retirée au lot 15)`);
  const yType = (await btn(page, 'Type : Tâche').boundingBox())?.y ?? 0;
  const tBox = await title.boundingBox();
  if (!tBox || tBox.y > yType) report(where.current, 'ordre de la fiche', 'le titre n’est pas au-dessus du choix du type');
  // Le clavier d'un téléphone prend environ la moitié basse de l'écran : le titre doit rester au-dessus.
  if (tBox && tBox.y + tBox.height > VIEWPORTS.petit.height * 0.5) report(where.current, 'titre sous le clavier', `le titre est trop bas (${Math.round(tBox.y)} px) : le clavier le cacherait`);
  // Titre vide : « Enregistrer » désactivé sans transparence et en texte clair, et indication du titre lisible.
  // Sur Android, « texte à contraste élevé » détoure un texte sombre posé sur un fond sombre (vu au lot 15d : fiche
  // avec « Ajouter un titre » et « Enregistrer » détourés, le bouton jaune étant estompé par transparence).
  const lum = (rgb) => { const [r, g, b] = (rgb.match(/[\d.]+/g) ?? ['0', '0', '0']).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const saveLook = await page.getByRole('button', { name: /^Enregistrer/ }).filter({ visible: true }).last().evaluate((e) => {
    let op = 1;
    for (let n = e; n && n !== document.body; n = n.parentElement) op *= Number(getComputedStyle(n).opacity);
    const t = e.querySelector('div[dir], span, div') ?? e;
    return { op, color: getComputedStyle(t).color };
  });
  if (saveLook.op < 0.99) report(where.current, 'bouton estompé', `« Enregistrer » désactivé rendu par transparence (${saveLook.op.toFixed(2)}) : texte détouré sur Android`);
  if (lum(saveLook.color) < 128) report(where.current, 'texte sombre sur fond sombre', `« Enregistrer » désactivé en texte sombre (${saveLook.color})`);
  const ph = await title.evaluate((e) => getComputedStyle(e, '::placeholder').color);
  if (lum(ph) < 128) report(where.current, 'indication illisible', `« Ajouter un titre » trop sombre (${ph}) : détouré sur Android`);
  if (!(await title.evaluate((e) => e === document.activeElement))) report(where.current, 'titre sans focus', 'le titre d’un nouveau bloc n’a pas le curseur');
  for (const name of [/^Quand : /, 'Répétition : Jamais', 'Rappel : Aucun', 'Catégorie : Aucune', 'Habitude ou pratique : Aucune'])
    if (!(await page.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }).count())) report(where.current, 'ligne absente', `« ${name} » absent de la fiche`);
  if (!(await page.getByPlaceholder('Ajouter une description', { exact: true }).count())) report(where.current, 'description absente', '« Ajouter une description » absent de la fiche');
  await yellow('nouvelle tâche sans titre', []);
  await title.fill('Essai');
  await yellow('nouvelle tâche avec un titre', ['Enregistrer']);
  // Titre long : en entier sur plusieurs lignes (il était coupé net), sans retour à la ligne possible.
  await title.fill('Appeler le garage pour la révision de la voiture\net demander un devis écrit');
  const cutBy = await title.evaluate((e) => e.scrollHeight - e.clientHeight);
  if (cutBy > 2 || (await title.inputValue()).includes('\n')) report(where.current, 'titre long', `titre coupé de ${cutBy} px, ou avec un retour à la ligne`);
  await title.fill('');
  await check(page, where.current);
  await fits('nouvelle tâche');
  await shot('fiche-tache');
  // Chaque ligne ouvre ses choix juste dessous, une seule à la fois ; « Habitude ou pratique » ouvre une page.
  for (const [row, marker] of [[/^Quand : /, 'Sans heure'], [/^Répétition : /, 'Répétition : Jours au choix'], [/^Rappel : /, 'Rappel : 30 min avant'], [/^Catégorie : /, 'Catégorie : Sport'], [/^Habitude ou pratique : /, 'Pratique : Méditation']]) {
    where.current = `Fiche · choix ${row.source.slice(1, -3)}`;
    await page.getByRole('button', { name: row }).filter({ visible: true }).first().click();
    const m = page.getByRole(marker === 'Sans heure' ? 'switch' : 'button', { name: marker, exact: true }).filter({ visible: true }).first();
    await m.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'choix absent', `« ${marker} » absent de la page de choix`));
    if (row.source.startsWith('^Quand')) {
      const at = async () => ((await fiche(page).getAttribute('aria-label')).match(/\d\d:\d\d/g) ?? []).map((t) => +t.slice(0, 2) * 60 + +t.slice(3));
      const [s0, e0] = await at();
      // On fait glisser la roue des minutes de deux crans : 10 minutes de plus, et la fin suit.
      await btn(page, 'Début, minutes 00').evaluate((e) => {
        let p = e.parentElement;
        while (!['auto', 'scroll'].includes(getComputedStyle(p).overflowY)) p = p.parentElement;
        p.scrollTop += 72;
      });
      await page.waitForTimeout(500);
      const [s1, e1] = await at();
      if (s1 !== s0 + 10 || e1 - s1 !== e0 - s0) report(where.current, 'roue sans effet', `début ${s0} → ${s1}, fin ${e0} → ${e1} (minutes) : 10 minutes de plus et la même durée attendues`);
    } // roues : ni boîte ni jaune
    if (row.source.startsWith('^Répétition')) {
      await m.click(); // jours au choix : les jours s'affichent
      if (!(await btn(page, 'mercredi').count())) report(where.current, 'jours absents', '« Jours au choix » ne montre pas les jours');
    }
    if (row.source.startsWith('^Répétition')) {
      await btn(page, 'mercredi').click(); // plus aucun jour : dit en clair
      if (!(await page.getByText('Choisis au moins un jour.', { exact: true }).count())) report(where.current, 'texte absent', '« Choisis au moins un jour. » absent');
      await btn(page, 'mercredi').click();
    }
    await yellow('ligne ouverte', []);
    await check(page, where.current);
    if (row.source.startsWith('^Habitude')) {
      await btn(page, 'Retour').click();
      await fiche(page).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'retour', '« Retour » ne ramène pas à la fiche'));
      continue;
    }
    if (row.source.startsWith('^Quand')) await shot('fiche-quand');
    if (!(await title.count())) report(where.current, 'fiche quittée', 'ouvrir la ligne fait quitter la fiche');
    const opened = await page.locator('[aria-modal="true"] [aria-expanded="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')).filter((l) => !/^(Début|Fin) : /.test(l)));
    if (opened.length !== 1 || !row.test(opened[0])) report(where.current, 'lignes ouvertes', `une seule ligne ouverte attendue, trouvé « ${opened.join(', ')} »`);
    // « Enregistrer » reste à l'écran, et la fin des choix est montrée au-dessus de lui sans défiler à la main.
    await page.waitForTimeout(500);
    const save = await page.getByRole('button', { name: /^Enregistrer/ }).filter({ visible: true }).first().boundingBox();
    if (!save || save.y + save.height > VIEWPORTS.petit.height) report(where.current, 'enregistrer caché', '« Enregistrer » sort de l’écran quand la ligne est ouverte');
    const last = { '^Répétition : ': 'dimanche', '^Rappel : ': 'Rappel : 30 min avant' }[row.source];
    const end = last && (await btn(page, last).boundingBox());
    if (save && last && (!end || end.y + end.height > save.y)) report(where.current, 'choix caché', `« ${last} » sous « Enregistrer » : la fiche n’a pas défilé`);
    if (row.source.startsWith('^Catégorie')) {
      await title.focus(); // écrire replie la ligne
      await page.waitForTimeout(200);
      if (await btn(page, 'Catégorie : Sport').count()) report(where.current, 'ligne restée ouverte', 'toucher le titre ne replie pas la ligne ouverte');
    }
  }
  // Lots 18 et 55a : une tâche choisit une pratique (tuile, puis préréglage) ou une habitude, jamais les deux.
  where.current = 'Fiche · habitude ou pratique d’une tâche';
  const link = page.getByRole('button', { name: /^Habitude ou pratique : / }).filter({ visible: true });
  await link.first().click();
  const habit = page.getByRole('button', { name: /^Habitude : / }).filter({ visible: true }).first();
  await habit.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'habitudes absentes', 'aucune habitude proposée'));
  for (const k of ['Pratique : Stretching', 'Pratique : Fractionné', 'Habitude ou pratique : Aucune']) if (!(await btn(page, k).count())) report(where.current, 'choix absent', `« ${k} » absent du choix`);
  await check(page, where.current);
  await shot('fiche-habitude-ou-pratique');
  const habitName = (await habit.getAttribute('aria-label')).replace('Habitude : ', '');
  await habit.click();
  if (!(await btn(page, `Habitude ou pratique : ${habitName}`).count())) report(where.current, 'habitude non gardée', `« ${habitName} » choisie mais pas affichée dans la fiche`);
  await link.first().click();
  where.current = 'Fiche · préréglages de la tuile';
  await btn(page, 'Pratique : Méditation').click();
  const med10 = btn(page, 'Pratique : Méditation · 10 min');
  await med10.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'préréglages absents', 'les préréglages de la tuile Méditation ne s’affichent pas'));
  if (!(await btn(page, 'Pratique : Méditation · Respiration 4-7-8').count())) report(where.current, 'préréglage absent', '« Respiration 4-7-8 » absent des préréglages de Méditation');
  if (!(await page.getByText('10 min · par défaut', { exact: true }).filter({ visible: true }).count())) report(where.current, 'défaut absent', '« 10 min · par défaut » absent sous le préréglage par défaut');
  await check(page, where.current);
  await fits('préréglages de la tuile', { withSave: false });
  await shot('fiche-pratique');
  where.current = 'Fiche · tâche avec pratique';
  await med10.click();
  await fiche(page).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'retour', 'choisir un préréglage ne ramène pas à la fiche'));
  if (!(await btn(page, 'Habitude ou pratique : Méditation · 10 min').count())) report(where.current, 'pratique non gardée', 'la pratique choisie (à la place de l’habitude) n’apparaît pas dans la fiche');
  if ((await title.inputValue()) !== 'Méditation') report(where.current, 'titre', `sans titre, la tâche devrait prendre le nom de la tuile (« ${await title.inputValue()} »)`);
  await check(page, where.current);
  await fits('tâche avec pratique');
  // Un RDV n'a pas de pratique.
  where.current = 'Fiche · habitude d’un RDV';
  await btn(page, 'Type : RDV').click();
  await link.first().click();
  await btn(page, 'Retour').waitFor({ timeout: 10_000 });
  if (await page.getByRole('button', { name: /^Pratique/ }).filter({ visible: true }).count()) report(where.current, 'pratique en trop', '« Pratique » proposée pour un RDV (Tâche seulement)');
  if (!(await habit.count())) report(where.current, 'habitude absente', 'aucune habitude proposée pour un RDV');
  await btn(page, 'Retour').click();
  await btn(page, 'Type : Tâche').click();

  // Répétition « Jours au choix » gardée : la ligne « Lié au travail » apparaît.
  where.current = 'Fiche · tâche répétée';
  if (!(await btn(page, 'Répétition : Mer').count())) report(where.current, 'jours en clair', 'la ligne « Répétition » ne dit pas les jours choisis');
  const work = page.getByRole('checkbox', { name: 'Lié au travail' });
  if ((await work.getAttribute('aria-checked').catch(() => null)) !== 'false') report(where.current, 'lié au travail', '« Lié au travail » absent pour un bloc répété');
  await page.getByLabel('Description', { exact: true }).fill('Une ligne\nDeux\nTrois\nQuatre\nCinq');
  await check(page, where.current);
  await shot('fiche-repetee');
  await btn(page, 'Annuler et fermer la fiche').click();
  await page.waitForTimeout(600);

  // Séance avec son modèle : ligne « Modèle », sans titre ni catégorie à saisir.
  where.current = 'Fiche · nouvelle séance';
  await gotoToday(page);
  await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
  await btn(page, 'Type : Séance').click();
  if (!(await page.getByRole('button', { name: 'Rappel : 15 min avant', exact: true }).count())) report(where.current, 'rappel par défaut', 'type Séance : le rappel 15 min n’est pas proposé par défaut');
  await btn(page, 'Modèle : aucun').click();
  // Lot 15b : modèles du programme importé d'abord (il commence lundi : « à venir »), Normal / Deload, puis les autres.
  where.current = 'Fiche · choix du modèle';
  await page.getByText(/^PROGRAMME À VENIR · PROGRAMME IMPORTÉ /).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'programme absent', '« PROGRAMME À VENIR · … » absent du choix du modèle'));
  if (!(await page.getByText('AUTRES MODÈLES', { exact: true }).count())) report(where.current, 'texte absent', '« AUTRES MODÈLES » absent du choix du modèle');
  if ((await btn(page, 'Versions : Normal').getAttribute('aria-selected').catch(() => null)) !== 'true') report(where.current, 'version par défaut', '« Normal » n’est pas choisi par défaut');
  const imported = (deload) => page.getByRole('button', { name: deload ? 'Modèle : Semaine légère – Déload' : 'Modèle : Séance A importée', exact: true }).filter({ visible: true });
  if (!(await imported(false).count()) || (await imported(true).count())) report(where.current, 'versions mêlées', 'en « Normal », la séance normale doit être listée, pas la deload');
  const yPlan = (await imported(false).first().boundingBox())?.y ?? 0;
  const yOther = (await btn(page, 'Modèle : Haut du corps', false).boundingBox())?.y ?? 0;
  if (!yPlan || !yOther || yPlan > yOther) report(where.current, 'ordre', 'les modèles du programme ne sont pas avant les autres modèles');
  await check(page, `${where.current} · Normal`);
  await btn(page, 'Versions : Deload').click();
  await page.waitForTimeout(300);
  if (!(await imported(true).count()) || (await imported(false).count())) report(where.current, 'versions mêlées', 'en « Deload », seule la séance deload doit être listée');
  await check(page, `${where.current} · Deload`);
  await shot('fiche-choix-modele');
  where.current = 'Fiche · nouvelle séance';
  await page.getByRole('button', { name: /^Modèle : Haut du corps/ }).filter({ visible: true }).first().click();
  await page.waitForTimeout(400);
  if (await page.getByRole('button', { name: /^Catégorie : / }).count()) report(where.current, 'catégorie en trop', 'une séance montre la ligne Catégorie (elle vient du modèle)');
  if (await page.getByLabel('Description', { exact: true }).count()) report(where.current, 'description en trop', 'description proposée pour une séance');
  if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'titre modifiable', 'le titre d’une séance avec modèle se modifie (il vient du modèle)');
  await check(page, where.current);
  await fits('nouvelle séance');
  await shot('fiche-seance');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);

  // Tâche existante modifiée : Dupliquer et Supprimer en plus, toujours sans défiler.
  where.current = 'Fiche · modifier une tâche';
  await gotoToday(page);
  await editTask(page, page.getByRole('button', { name: /^Sans heure tache ?(, \d+ jours? de retard)?, sans horaire\. Cocher$/ }).first());
  await fiche(page).waitFor({ timeout: 30_000 });
  await check(page, where.current);
  await fits('tâche modifiée');
  // Lot 55a : rien n'est jaune tant que rien n'a changé ; le type est une ligne qui ouvre son choix.
  await yellow('tâche pas modifiée', []);
  const before = await title.inputValue();
  await title.fill(`${before} !`);
  await yellow('tâche modifiée', ['Enregistrer']);
  await title.fill(before);
  await yellow('modification défaite', []);
  await btn(page, 'Type : Tâche').click();
  await page.waitForTimeout(300);
  await btn(page, 'Type : RDV').click();
  if (!(await btn(page, 'Type : RDV').count()) || !(await fiche(page).count())) report(where.current, 'type', 'choisir « RDV » ne revient pas à la fiche avec le nouveau type');
  await btn(page, 'Type : RDV').click();
  await check(page, `${where.current} · choix du type`);
  await btn(page, 'Type : Tâche').click();
  await shot('fiche-tache-modifier');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);

  // Séance existante modifiée : même fiche, Dupliquer et Supprimer en bas, toujours sans défiler.
  where.current = 'Fiche · modifier une séance';
  await gotoToday(page);
  await page.getByRole('button', { name: /^Séance haut du corps, sans horaire\. Ouvrir$/ }).click();
  await btn(page, 'Mercredi 25 novembre, sans heure').click();
  await fiche(page).waitFor({ timeout: 30_000 });
  for (const name of ['Dupliquer', 'Supprimer']) if (!(await btn(page, name).count())) report(where.current, 'bouton absent', `« ${name} » absent en bas de la fiche`);
  await check(page, where.current);
  await fits('séance modifiée');
  await shot('fiche-seance-modifier');
  await btn(page, 'Annuler et fermer la fiche').click();

  // Lot 55a : le bandeau suit le ciel du moment (nuit le soir), sans soleil ni lune, et ne prend que le haut de l'écran.
  where.current = 'Fiche · ciel du soir';
  const sky = async () => {
    await btn(page, 'Ajouter un bloc').click();
    await fiche(page).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(500);
    return page.evaluate(() => {
      const band = [...document.querySelectorAll('[role="dialog"] [data-decor="ciel"], [aria-modal="true"] [data-decor="ciel"]')].pop();
      if (!band) return null;
      return { height: band.getBoundingClientRect().height, night: getComputedStyle(band.children[3]).opacity, images: band.querySelectorAll('img').length };
    });
  };
  await gotoToday(page);
  const day = await sky();
  await page.clock.setFixedTime(new Date(NIGHT));
  await gotoToday(page);
  const night = await sky();
  await shot('fiche-soir');
  if (day?.night !== '0' || night?.night !== '1') report(where.current, 'ciel', `nuit attendue le soir seulement (matin ${day?.night}, soir ${night?.night})`);
  if (night && (night.height > 150 || night.images !== 1)) report(where.current, 'bandeau', `bandeau de ${night.height} px avec ${night.images} image(s) (collines seules, 145 px)`);
  await context.close();
}
