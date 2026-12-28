import { BASE, OUT, VIEWPORTS, check, openTile, report, waitReady, watchConsole, yellowButtons } from '../outils.mjs';

// ——— Lot 44b : Aujourd'hui sous le ciel, à plusieurs moments de la journée ———
export async function aujourdhuiPass(browser) {
  const moments = [
    ['matin avant check-in', 'extreme', '2026-11-25T06:52:00', null],
    ['journée', 'extreme', '2026-11-25T10:42:00', null],
    ['soir', 'extreme', '2026-11-25T21:10:00+01:00', null], // heure de Paris fixée : « Règle… » (21:00 – 22:00) en cours
    ['soir, journal ouvert', 'extreme', '2026-11-25T21:10:00', 'Journal'],
    ['journée vide', 'empty', '2026-11-28T10:42:00', null],
  ];
  for (const vp of ['maquette', 'petit'])
    for (const [name, seed, time, open] of moments) {
      const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
      const page = await context.newPage();
      const where = { current: `aujourdhui · ${VIEWPORTS[vp].width} px · ${name}` };
      watchConsole(page, where);
      await page.clock.setFixedTime(new Date(time));
      await page.goto(`${BASE}/?seed=${seed}`);
      await waitReady(page);
      await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
      await page.waitForTimeout(600);
      if (open) await openTile(page, open);
      // Le ciel porte un titre et un seul.
      const titles = await page.getByRole('heading').filter({ visible: true }).allTextContents();
      // Journal ouvert en plein écran (lot 45a1) : son titre s'ajoute à celui du ciel, derrière lui.
      if (titles.length !== (open ? 2 : 1)) report(where.current, 'titre du ciel', `${titles.length} titres (${open ? 2 : 1} attendu) : ${titles.join(' / ')}`);
      // Un seul bouton jaune visible.
      const yellow = await yellowButtons(page);
      if (yellow.length > 1) report(where.current, 'plusieurs boutons jaunes', yellow.join(', '));
      if (!open && name !== 'journée vide' && yellow.length !== 1) report(where.current, 'bouton jaune absent', 'pas de bouton jaune pour l’activité en cours');
      // Une activité commencée dit jusqu'à quand elle dure, sans être coupée.
      const until = await page.getByText(/^Jusqu’à /).filter({ visible: true }).evaluateAll((els) => els.map((e) => ({ text: e.textContent, cut: e.scrollWidth > e.clientWidth + 1 })));
      if (['journée', 'soir'].includes(name) && until.length !== 1) report(where.current, 'heure de fin absente', '« Jusqu’à 11:00 » absent du ciel');
      for (const x of until) if (x.cut || !/^Jusqu’à \d\d:\d\d$/.test(x.text)) report(where.current, 'heure de fin coupée', `« ${x.text} »`);
      // Aucune tâche pas faite masquée : chacune visible en entier (pas de texte coupé, pas de « +N »).
      const hidden = await page.getByRole('button', { name: /, sans horaire\. (Cocher|Ouvrir)$/ }).evaluateAll((els) =>
        els.filter((e) => !e.checkVisibility() || [...e.querySelectorAll('div')].some((t) => t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1)).map((e) => e.getAttribute('aria-label')),
      );
      for (const h of hidden) report(where.current, 'tâche masquée', h);
      const unchecked = await page.getByRole('checkbox', { name: /^Marquer .* comme fait$/, checked: false }).count();
      const shown = await page.getByRole('button', { name: /, sans horaire\. (Cocher|Ouvrir)$/ }).count();
      if (shown < unchecked) report(where.current, 'tâche masquée', `${unchecked} tâches pas faites, ${shown} affichées`);
      // Tailles de texte : 11 à 16 px (titre du ciel excepté ; signes seuls et icônes au trait aussi : + ‹ ›).
      const sizes = await page.evaluate(() => {
        const out = [];
        for (const e of document.querySelectorAll('div, span')) {
          if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
          if (!e.checkVisibility() || e.closest('[role=tablist], nav, [role=dialog]')) continue;
          const r = e.getBoundingClientRect();
          if (r.bottom < 0 || r.top > innerHeight) continue;
          const t = e.textContent.trim();
          if (/^[+‹›⌄⌃✓!]$|^\p{Co}$/u.test(t)) continue; // \p{Co} : icône de la collection (lot 38)
          const f = parseFloat(getComputedStyle(e).fontSize);
          if (f < 11 || (f > 16 && !(e.closest('[role=heading], h1, h2') && (f === 40 || f === 26)))) out.push(`${t.slice(0, 30)} : ${f} px`);
        }
        return [...new Set(out)];
      });
      for (const z of sizes) report(where.current, 'taille de texte', z);
      // Aucun cadre dans un cadre (bordure complète ou aplat, au moins 60 × 40 px).
      const nested = await page.evaluate(() => {
        const framed = (e) => {
          const st = getComputedStyle(e);
          const r = e.getBoundingClientRect();
          if (r.width < 60 || r.height < 40 || !e.checkVisibility()) return false;
          const border = ['Top', 'Right', 'Bottom', 'Left'].every((k) => parseFloat(st[`border${k}Width`]) > 0 && !/rgba\(.*, 0\)|transparent/.test(st[`border${k}Color`]));
          const bg = st.backgroundColor !== 'rgba(0, 0, 0, 0)' && st.backgroundColor !== 'transparent' && st.backgroundColor !== 'rgb(11, 11, 12)';
          return border || (bg && parseFloat(st.borderTopLeftRadius) > 0);
        };
        const out = [];
        for (const e of document.querySelectorAll('div')) {
          if (!framed(e) || e.closest('nav, [role=dialog]')) continue;
          const parent = e.parentElement?.closest('div');
          let p = parent;
          while (p && p !== document.body) {
            if (framed(p) && p.getBoundingClientRect().height < innerHeight * 0.9) {
              out.push((e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 40));
              break;
            }
            p = p.parentElement;
          }
        }
        return [...new Set(out)];
      });
      for (const n of nested) report(where.current, 'cadre dans un cadre', n);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/aujourdhui-${VIEWPORTS[vp].width}-${name.replace(/[ ,]+/g, '-')}.png`, fullPage: true });
      await context.close();
    }
}
