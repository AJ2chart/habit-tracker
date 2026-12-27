// Tire de la maquette (docs/maquettes/lot-57-programmes.html) les icônes des types de séance (lot 57c). À relancer
// seulement si la maquette change : `node scripts/images-types.mjs`.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('..', import.meta.url).pathname;
const html = readFileSync(`${root}docs/maquettes/lot-57-programmes.html`, 'utf8');
const browser = await chromium.launch();
for (const name of ['Pull', 'Push', 'Legs', 'Hybride', 'Cardio']) {
  const path = new RegExp(`\\['${name}','[^']*','([^']+)'\\]`).exec(html)?.[1];
  if (!path) throw new Error(`Icône introuvable dans la maquette : ${name}`);
  for (const scale of [1, 2, 3]) {
    const page = await browser.newPage({ deviceScaleFactor: scale, viewport: { width: 24, height: 24 } });
    await page.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" style="display:block" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg></body>`);
    await page.screenshot({ path: `${root}assets/images/icones/type-${name.toLowerCase()}${scale > 1 ? `@${scale}x` : ''}.png`, omitBackground: true });
    await page.close();
  }
}
await browser.close();
