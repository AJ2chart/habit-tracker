// Tire de la maquette (docs/maquettes/lot-63-semaine.html) les images de l'écran Semaine : la vallée, et le marcheur de dos.
// Affiche ses sept places, recopiées dans `src/components/week/week-sky.tsx`. À relancer seulement si la maquette change :
// `node scripts/images-semaine.mjs`.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('..', import.meta.url).pathname;
const browser = await chromium.launch();
const mock = await browser.newPage();
await mock.route(/^https?:/, (r) => r.abort());
const html = readFileSync(`${root}docs/maquettes/lot-63-semaine.html`, 'utf8');
await mock.setContent(html.replace('}</script>', ';globalThis.lot63={vallee:S.vallee(""),dos:dos(0,0,1),places:PT_.map((u)=>[cx(u),cy(u)+1])}}</script>'), { waitUntil: 'domcontentloaded' });
const { vallee, dos, places } = await mock.evaluate(() => globalThis.lot63);
console.log(places.map((p) => p.map((n) => Math.round(n * 10) / 10)));
const page = await browser.newPage({ deviceScaleFactor: 3 });
/** Le fondu du bas (dernier rectangle) reste dans l'appli : il passe aussi sur le marcheur. */
const scene = vallee.slice(vallee.indexOf('>') + 1, vallee.lastIndexOf('<rect'));
for (const [file, box, drawing] of [['semaine-vallee.jpg', '0 0 400 308', scene], ['marcheur-dos.png', '-14 -48 30 66', dos]]) {
  const [, , width, height] = box.split(' ').map(Number);
  await page.setViewportSize({ width, height });
  await page.setContent(`<body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" style="display:block;width:100vw;height:100vh">${drawing}</svg></body>`);
  await page.screenshot({ path: `${root}assets/images/ciel/${file}`, ...(file.endsWith('jpg') ? { type: 'jpeg', quality: 92 } : { omitBackground: true }) });
}
await browser.close();
