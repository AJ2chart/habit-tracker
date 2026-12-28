import { readFileSync } from 'node:fs';
import { BASE, MORNING, OUT, VIEWPORTS, check, report, waitReady, watchConsole } from '../outils.mjs';

/**
 * Lot 38 : icônes au trait. Chaque icône attendue est dessinée par la police de la collection (chargée, servie par
 * l'appli elle-même, jamais par internet), jaune dans Réglages et grise ailleurs ; plus aucun ancien caractère.
 */
export async function iconesPass(browser) {
  const symbols = JSON.parse(readFileSync('node_modules/expo-symbols/build/android/symbols.json', 'utf8'));
  const YELLOW = 'rgb(255, 210, 63)'; // `accent` du thème
  const screens = [
    ['Réglages', '/reglages', ['wb_twilight', 'bedtime', 'palette', 'repeat', 'download', 'lock'], true],
    ['Aujourd’hui', '/', [], false], // images au trait (lot 44d), vérifiées par ONLY=matin
    ['Journal', '/journal', ['search'], false],
    ['Bloc-notes', '/bloc-notes', ['search'], false],
  ];
  for (const vp of ['telephone', 'petit']) {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: `icônes · ${vp}` };
    watchConsole(page, where);
    page.on('request', (r) => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith(BASE)) report(where.current, 'demande à internet', r.url());
    });
    await page.clock.setFixedTime(new Date(MORNING));
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    for (const [name, url, icons, yellow] of screens) {
      where.current = `icônes · ${name} · ${vp}`;
      await page.goto(`${BASE}${url}`); // repère de chargement : les icônes attendues juste après
      for (const icon of icons) {
        const el = page.getByText(String.fromCodePoint(symbols[icon]), { exact: true }).filter({ visible: true }).first();
        if (!(await el.waitFor({ timeout: 30_000 }).then(() => true, () => false))) {
          report(where.current, 'icône absente', icon);
          continue;
        }
        const s = await el.evaluate((e) => {
          const cs = getComputedStyle(e);
          return { color: cs.color, loaded: [...document.fonts].some((f) => f.status === 'loaded' && cs.fontFamily.includes(f.family.replace(/["']/g, ''))) };
        });
        if (!s.loaded) report(where.current, 'icône non dessinée', `${icon} : police des icônes non chargée`);
        if ((s.color === YELLOW) !== yellow) report(where.current, 'couleur d’icône', `${icon} : ${s.color}`);
      }
      await page.waitForTimeout(600);
      const old = await page.evaluate(() => document.body.innerText.match(/[⚙☀☾◉↻⇩⌕✎]/gu));
      if (old) report(where.current, 'caractère à la place d’une icône', old.join(' '));
      if (name === 'Réglages' && (await page.getByText('✓', { exact: true }).filter({ visible: true }).count())) report(where.current, 'caractère à la place d’une icône', '✓');
      if (name === 'Aujourd’hui') {
        const box = await page.getByRole('button', { name: 'Réglages', exact: true }).filter({ visible: true }).first().boundingBox();
        if (!box || box.width < 40 || box.height < 44) report(where.current, 'zone de toucher', `roue dentée : ${box?.width}×${box?.height} (40×44 attendus)`);
      }
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/icones-${url.replace('/', '') || 'aujourdhui'}-${vp}.png` });
    }
    await context.close();
  }
}
