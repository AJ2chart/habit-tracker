import { BASE, MORNING, OUT, VIEWPORTS, check, report, waitReady, watchConsole } from '../outils.mjs';

// ——— Lot 14 : Réglages rangés (accueil en liste, un sous-écran par réglage) ———
/** Vrai si la page ou un de ses panneaux défile en hauteur (contenu plus haut que l'écran). */
const scrollsVertically = (page) =>
  page.evaluate(() =>
    [document.scrollingElement, ...document.querySelectorAll('*')].some((e) => {
      if (!e || e.scrollHeight <= e.clientHeight + 1) return false;
      if (e === document.scrollingElement) return true;
      const st = getComputedStyle(e);
      return (st.overflowY === 'auto' || st.overflowY === 'scroll') && e.getBoundingClientRect().height > 0 && e.checkVisibility();
    }),
  );

export async function reglagesPass(browser) {
  for (const data of ['extreme', 'empty']) {
    const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
    const page = await context.newPage();
    const where = { current: `Réglages · ${data} · chargement` };
    watchConsole(page, where);
    await page.addInitScript(() => localStorage.setItem('aube-rappels-autorises', '1'));
    await page.clock.setFixedTime(new Date(MORNING));
    await page.goto(`${BASE}/?seed=${data}`);
    await waitReady(page);
    const row = (re) => page.getByRole('button', { name: re }).filter({ visible: true });
    const home = async () => {
      await row(/^Matin : (\d\d:\d\d|Désactivé)$/).waitFor({ timeout: 30_000 });
      await page.waitForTimeout(400);
    };
    await page.goto(`${BASE}/reglages`);
    await home();

    // L'accueil tient sur un écran sans défiler, au petit écran comme au téléphone ; plus de carte « Compte ».
    for (const [vp, size] of [['petit', VIEWPORTS.petit], ['telephone', VIEWPORTS.telephone]]) {
      where.current = `Réglages · ${data} · ${vp} · accueil`;
      await page.setViewportSize(size);
      await page.waitForTimeout(300);
      if (await scrollsVertically(page)) report(where.current, 'accueil qui défile', 'l’accueil de Réglages ne tient pas sur un écran');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/reglages-${data}-${vp}.png` });
    }
    await page.setViewportSize(VIEWPORTS.petit);
    for (const t of ['MA JOURNÉE', 'MES DONNÉES', 'À PROPOS', 'Confidentialité', 'Version', 'Dernière mise à jour'])
      if (!(await page.getByText(t, { exact: true }).filter({ visible: true }).count())) report(`Réglages · ${data}`, 'texte absent', `« ${t} » absent de l’accueil de Réglages`);
    if (await page.getByText(/Compte|synchronisation chiffrée/).filter({ visible: true }).count()) report(`Réglages · ${data}`, 'carte en trop', 'la carte « Compte (bientôt) » est encore là');
    // Confidentialité : une ligne d'information, sans sous-écran.
    if (await row(/^Confidentialité/).count()) report(`Réglages · ${data}`, 'ligne en trop', 'Confidentialité ouvre un sous-écran (simple ligne d’information attendue)');

    // État à droite des lignes : données de test (sauvegarde datée) ou base vide (Aucun, Jamais, 0).
    const states = data === 'extreme'
      ? ['Matin : 08:00', 'Sauvegarde : 23 nov.']
      : ['Matin : Désactivé', 'Soir : Désactivé', 'Sauvegarde : Jamais', 'Tâches répétées : 0'];
    for (const st of states) if (!(await row(new RegExp(`^${st.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)).count())) report(`Réglages · ${data}`, 'état absent', `ligne « ${st} » absente de l’accueil de Réglages`);

    // Chaque ligne ouvre son sous-écran (repère propre à ce sous-écran), puis « Retour » revient à l'accueil.
    const subs = [
      [/^Matin : (\d\d:\d\d|Désactivé)$/, 'Matin', () => page.getByText('Rappel du matin', { exact: true })],
      [/^Soir : /, 'Soir', () => page.getByText('Rappel du soir', { exact: true })],
      [/^Catégories$/, 'Catégories', () => (data === 'extreme' ? page.getByRole('button', { name: 'Modifier la catégorie Travail' }) : page.getByRole('button', { name: 'Nouvelle catégorie' }))],
      [/^Tâches répétées : /, 'Tâches répétées', () => (data === 'extreme' ? page.getByRole('button', { name: /^Arrêter la répétition de / }) : page.getByText(/^Aucune tâche répétée en cours/))],
      [/^Sauvegarde : /, 'Sauvegarde', () => page.getByRole('button', { name: 'Exporter', exact: true })],
    ];
    for (const [re, name, mark] of subs) {
      where.current = `Réglages · ${data} · ${name}`;
      await row(re).click();
      const found = await mark().filter({ visible: true }).first().waitFor({ timeout: 15_000 }).then(() => true, () => false);
      if (!found) report(where.current, 'sous-écran', `la ligne « ${name} » n’ouvre pas son sous-écran`);
      await page.waitForTimeout(300);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/reglages-${data}-${name}.png`, fullPage: true });
      // Rappels activés (autorisation simulée) : l'heure est une ligne, ses roues s'ouvrent en la touchant et la changent.
      if (data === 'extreme' && (name === 'Matin' || name === 'Soir')) {
        await page.getByRole('button', { name: 'Activé', exact: true }).filter({ visible: true }).click();
        if (name === 'Soir') await page.getByRole('button', { name: 'Toutes les 30 min', exact: true }).filter({ visible: true }).click();
        for (const label of name === 'Soir' ? ['Heure du rappel', 'Dernière relance'] : ['Heure du rappel']) {
          const line = row(new RegExp(`^${label} : \\d\\d:\\d\\d$`));
          await line.click();
          const want = `${label}, minutes ${(await line.getAttribute('aria-label')).endsWith('10') ? '05' : '10'}`;
          await page.getByRole('button', { name: want, exact: true }).click();
          await page.waitForTimeout(500);
          if ((await line.getAttribute('aria-label')).slice(-2) !== want.slice(-2)) report(where.current, 'roue sans effet', `« ${want} » touché, ligne « ${await line.getAttribute('aria-label')} »`);
          await check(page, `${where.current} · ${label}`);
          await page.screenshot({ path: `${OUT}/reglages-${name}-${label.replace(/ /g, '-')}.png`, fullPage: true });
          await line.click();
        }
      }
      // Tâches répétées : le nombre de la ligne est celui des répétitions listées.
      if (name === 'Tâches répétées' && data === 'extreme') {
        const stops = page.getByRole('button', { name: /^Arrêter la répétition de / }).filter({ visible: true });
        // Lot 37 : « Arrêter » explique d'abord ce qui disparaît ; « Annuler » ne change rien, le second « Arrêter » arrête.
        const before = await stops.count();
        const phrase = page.getByText('Elle disparaît d’aujourd’hui et des jours à venir. Ce qui est déjà fait, ou qui a sa propre description, reste.', { exact: true }).filter({ visible: true });
        await stops.first().click();
        await phrase.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', '« Arrêter » n’explique pas ce qui disparaît'));
        await check(page, `${where.current} · arrêter`);
        await page.screenshot({ path: `${OUT}/reglages-repetition-arreter.png` });
        await page.getByRole('button', { name: /^Annuler : garder la répétition de / }).click();
        await phrase.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'annuler', '« Annuler » laisse la question affichée'));
        if ((await stops.count()) !== before) report(where.current, 'annuler', '« Annuler » a changé la liste des répétitions');
        await stops.first().click();
        await page.getByRole('button', { name: /^Arrêter pour de bon : / }).click();
        await phrase.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {});
        await page.waitForTimeout(600);
        const n = await stops.count();
        if (n !== before - 1) report(where.current, 'répétition non arrêtée', `${n} répétition(s) après « Arrêter » (${before - 1} attendues)`);
        await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
        await home();
        if (!(await row(new RegExp(`^Tâches répétées : ${n}$`)).count())) report(where.current, 'nombre faux', `la ligne « Tâches répétées » n’indique pas ${n}`);
        continue;
      }
      await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
      await home();
    }

    // Lot 16 : le prénom n'est plus affiché nulle part, son réglage est retiré.
    if (await row(/^Prénom/).count()) report(`Réglages · ${data}`, 'ligne en trop', 'la ligne « Prénom » est encore dans Réglages (retirée au lot 16)');
    await context.close();
  }
}
