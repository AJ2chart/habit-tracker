// Dessine les icônes Stretching et Méditation (lot 65b3), que la collection Tabler n'a pas : quelqu'un qui s'étire sur le
// côté, quelqu'un assis en tailleur. Et Réunir et Séparer (lot 57e1), deux
// chemins qui n'en font qu'un, et l'inverse. Même grille (24) et même trait (2) que les autres. `node scripts/images-icones.mjs`.
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('..', import.meta.url).pathname;
/** Nom, centre de la tête (null : pas de tête), tracé */
const ICONS = [
  ['etirements', [7.5, 6], 'M9 21l3-7l3.5 7M12 14l-.5-4.5M11.5 9.5l2-5l-5-2.5M11.5 9.5l5 1.5'],
  ['meditation', [12, 4], 'M12 8v6M12 8q-4 .5-5 4l-2 3M12 8q4 .5 5 4l2 3M12 14l-7 3.5a1 1 0 0 0 .5 2h13a1 1 0 0 0 .5-2z'],
  ['reunir', null, 'M6 4v3c0 4 6 4 6 8v5M18 4v3c0 4-6 4-6 8M9 17l3 3l3-3'],
  ['separer', null, 'M12 4v5c0 4-6 4-6 8v3M12 9c0 4 6 4 6 8v3M3 17l3 3l3-3M15 17l3 3l3-3'],
];

const browser = await chromium.launch();
for (const [name, head, path] of ICONS)
  for (const scale of [1, 2, 3]) {
    const page = await browser.newPage({ deviceScaleFactor: scale, viewport: { width: 24, height: 24 } });
    await page.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:block">${head ? `<circle cx="${head[0]}" cy="${head[1]}" r="1" fill="#fff"/>` : ''}<path d="${path}"/></svg></body>`);
    await page.screenshot({ path: `${root}assets/images/icones/${name}${scale > 1 ? `@${scale}x` : ''}.png`, omitBackground: true });
    await page.close();
  }
await browser.close();
