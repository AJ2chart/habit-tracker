// Tire des maquettes (docs/maquettes/lot-58-seance.html ; tirages et lombaires : lot-65-reparer-le-sport.html) les images de la
// séance en cours : la colline avec son portique, et le bonhomme dans chacune de ses poses. À relancer seulement si la maquette change : `node scripts/images-seance.mjs`.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('..', import.meta.url).pathname;
/** Le code de dessin d'une maquette, de ses couleurs jusqu'au portique (sans l'écran qui l'utilise). */
function drawings(file) {
  const html = readFileSync(`${root}docs/maquettes/${file}`, 'utf8');
  const from = html.indexOf('const $=i=>');
  const to = html.indexOf('const G=[');
  if (from < 0 || to < from) throw new Error(`Dessin introuvable dans ${file}`);
  return new Function(`${html.slice(from, to)};return{POSE,rack}`)();
}
const { POSE, rack } = drawings('lot-58-seance.html');
const { POSE: MACHINES } = drawings('lot-65-reparer-le-sport.html');

/** Colline, sol qui se perd dans le noir et portique ; plus large que l'écran, pour rester entier quand le décor rétrécit et glisse. */
const decor = `<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#15110D"/><stop offset=".36" stop-color="#0B0B0C"/></linearGradient></defs><path d="M-480 372V300L-420 280C-300 240 -120 296 0 276C60 252 120 258 190 276S320 290 405 256V372Z" fill="#2B2014"/><rect x="-480" y="304" width="890" height="110" fill="url(#f)"/><path d="M-480 304H405" stroke="#C98A35" stroke-opacity=".55" stroke-width="1.2"/>${rack}`;
/** Nom, cadre (x y largeur hauteur, dans le décor de 393 × 372), dessin, finesse. Cadres repris dans `live-sky.tsx`. */
const LEFT = '30 180 160 128';
/** Bras levés, la barre posée à côté. */
const WIN = '30 180 190 128';
const RIGHT = '206 180 160 128';
const images = [
  ['seance-decor', '-460 180 853 192', decor, 3],
  ...['couche', 'press', 'halt', 'curl', 'row', 'pompe', 'gainage', 'course', 'sit'].map((p) => [`pose-${p}`, LEFT, POSE[p](), 4]),
  ...['pulley', 'rameur', 'lombaire'].map((p) => [`pose-${p}`, LEFT, MACHINES[p](), 4]),
  ['pose-win', WIN, POSE.win(), 4],
  ...['pull', 'ring', 'squat'].map((p) => [`pose-${p}`, RIGHT, POSE[p](), 4]),
];

const browser = await chromium.launch();
for (const [name, box, drawing, scale] of images) {
  const [, , width, height] = box.split(' ').map(Number);
  const page = await browser.newPage({ deviceScaleFactor: scale, viewport: { width, height } });
  await page.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" style="display:block;width:100vw;height:100vh">${drawing}</svg></body>`);
  await page.screenshot({ path: `${root}assets/images/ciel/${name}.png`, omitBackground: true });
  await page.close();
}
await browser.close();
