// Tire de la maquette (docs/maquettes/lot-62-objectifs.html) les images de l'écran Objectifs : poussière d'étoiles, collines,
// guetteur et son télescope, éclat et lueur d'une étoile. À relancer seulement si la maquette change : `node scripts/images-objectifs.mjs`.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('..', import.meta.url).pathname;
const browser = await chromium.launch();
const mock = await browser.newPage();
await mock.route(/^https?:/, (r) => r.abort());
await mock.setContent(readFileSync(`${root}docs/maquettes/lot-62-objectifs.html`, 'utf8'), { waitUntil: 'domcontentloaded' });
/** Morceaux du ciel de l'écran 1 : les points, la Voie lactée, les collines, le guetteur. */
const sky = await mock.evaluate(() => {
  const svg = document.querySelector('.sky svg');
  const html = (els) => els.map((e) => e.outerHTML).join('');
  const kids = [...svg.children];
  return {
    defs: svg.querySelector('defs').outerHTML,
    milky: svg.querySelector('ellipse').parentElement.outerHTML,
    dust: html(kids.filter((e) => e.tagName === 'circle')),
    hills: kids.find((e) => e.getAttribute('transform') === 'translate(0 -63)').outerHTML,
    watcher: kids.at(-1).innerHTML,
  };
});
const glow = '<defs><radialGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><circle cx="20" cy="20" r="20" fill="url(#g)"/>';
/** Nom, cadre (x y largeur hauteur, en points), dessin. */
const images = [
  ['etoiles-fond', '0 0 400 300', `${sky.defs}${sky.milky}${sky.dust}`],
  ['etoiles-collines', '0 228 400 80', sky.hills],
  ['guetteur', '-46 -56 88 62', `<g fill="none" stroke-linecap="round" stroke-linejoin="round">${sky.watcher}</g>`],
  ['etoile-lueur', '0 0 40 40', glow],
  ['etoile-eclat', '0 0 40 40', '<path d="M20 0L23 17L40 20L23 23L20 40L17 23L0 20L17 17z" fill="#fff"/>'],
];
const page = await browser.newPage({ deviceScaleFactor: 2 });
for (const [name, box, drawing] of images) {
  const [, , width, height] = box.split(' ').map(Number);
  await page.setViewportSize({ width, height });
  await page.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" preserveAspectRatio="none" style="display:block;width:100vw;height:100vh">${drawing}</svg></body>`);
  await page.screenshot({ path: `${root}assets/images/ciel/${name}.png`, omitBackground: true });
}
await browser.close();
