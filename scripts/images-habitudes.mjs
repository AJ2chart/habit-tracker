// Tire de la maquette (docs/maquettes/lot-56-habitudes.html) les images de l'écran Habitudes : collines, chemin,
// randonneur et drapeau. À relancer seulement si la maquette change : `node scripts/images-habitudes.mjs`.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('..', import.meta.url).pathname;
const html = readFileSync(`${root}docs/maquettes/lot-56-habitudes.html`, 'utf8');
/** Le dessin d'un seul tenant qui commence par `from` dans la maquette. */
const pick = (from, to) => {
  const a = html.indexOf(from);
  const b = html.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`Dessin introuvable dans la maquette : ${from}`);
  return html.slice(a, b + to.length);
};
const road = Array.from({ length: 61 }, (_, i) => `${(34 + (i / 60) * 318).toFixed(1)} ${(138 - 86 * (i / 60) ** 1.25).toFixed(1)}`).join('L');
const limbs = (inner) => `<g transform="scale(.7)" fill="none" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`;
const flag = '<path d="M352 52V20" stroke="#F4F2EC" stroke-width="2.2" stroke-linecap="round"/><path d="M353 20C360 16 364 24 373 21V34C364 37 360 29 353 33z" fill="#E5484D"/>';

// Colline du fond de la semaine : moins creusée que dans la maquette, pour que tous les soleils se lèvent à la même hauteur
// (choix de l'utilisateur, 27 déc. 2026).
/** Nom, cadre (x y largeur hauteur, en points), dessin. */
const images = [
  ['ciel/habitudes-fond', '0 0 400 110', '<path d="M0 34C60 20 112 20 168 30S290 42 400 20V110H0z" fill="#2B2216"/><path d="M0 58C80 36 150 60 214 52S330 24 400 42V110H0z" fill="#191612"/>'],
  ['ciel/habitudes-avant', '0 0 400 110', '<path d="M0 72C90 58 160 74 240 69S350 58 400 66V110H0z" fill="#0B0B0C"/>'],
  ['ciel/chemin-fond', '0 0 400 200', '<path d="M0 104C60 84 120 92 180 98S300 74 400 22V200H0z" fill="#4A351A"/>'],
  ['ciel/chemin-colline', '0 0 400 200', `<path d="M0 142L${road}C372 62 386 74 400 78V200H0z" fill="#1D1812"/><path d="M0 172C90 160 160 174 240 169S350 160 400 166V200H0z" fill="#0B0B0C"/><path d="M${road}" fill="none" stroke="#8d8370" stroke-width="2" stroke-dasharray="1 6" stroke-linecap="round"/>`],
  ['ciel/chemin-fait', '0 0 400 200', `<path d="M${road}" fill="none" stroke="#FFD23F" stroke-width="3" stroke-linecap="round"/>`],
  ['ciel/randonneur', '-14 -30 28 34', `<g transform="rotate(4)">${limbs(pick('<path d="M11 -24L13 -1"', 'stroke-width="1.7"/>'))}</g>`],
  ['ciel/randonneur-sommet', '-14 -46 40 50', limbs(pick('<path d="M-15 3L-12 -20"', 'stroke-width="1.7"/>'))],
  ['ciel/drapeau-sommet', '-2 -30 22 32', `<g transform="scale(.8) translate(-352 -52)">${flag}</g>`],
  ['icones/retour', '0 0 24 24', '<path d="M20 12H5M11 6l-6 6 6 6" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>'],
  ['icones/suite', '0 0 24 24', '<path d="M5 12h.01M12 12h.01M19 12h.01" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>'],
  ['icones/arret', '0 0 24 24', '<path d="M6 6h12v12H6z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>'],
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 4 });
for (const [name, box, drawing] of images) {
  const [, , w, h] = box.split(' ').map(Number);
  const k = name.startsWith('ciel/r') || name.startsWith('ciel/d') || name.startsWith('icones') ? 1 : 0.75; // grands décors : ×3
  await page.setViewportSize({ width: Math.ceil(w * k), height: Math.ceil(h * k) });
  await page.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" preserveAspectRatio="none" style="display:block;width:100vw;height:100vh">${drawing}</svg></body>`);
  await page.screenshot({ path: `${root}assets/images/${name}.png`, omitBackground: true });
}
await browser.close();
