// Planche du check cash DA : toutes les captures d'un contrôle visuel, nommées, en pages lisibles.
// node scripts/planche.mjs e2e-out planche [filtre] → planche/1.png, 2.png… : à regarder une par une avant tout envoi.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { chromium } from 'playwright';

const [from = 'e2e-out', to = 'planche', filter = ''] = process.argv.slice(2);
const PER_PAGE = 8;
const files = readdirSync(from, { recursive: true }).map(String).filter((f) => f.endsWith('.png') && new RegExp(filter).test(f)).sort();
if (!files.length) throw new Error(`Aucune capture dans ${from}${filter ? ` pour « ${filter} »` : ''}`);
mkdirSync(to, { recursive: true });
for (const f of readdirSync(to)) if (/^\d+\.(png|html)$/.test(f)) rmSync(join(to, f));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1640, height: 800 } });
const blank = join(to, '0.html');
for (let i = 0; i < files.length; i += PER_PAGE) {
  const cells = files.slice(i, i + PER_PAGE).map((f) => `<figure><figcaption>${f}</figcaption><img src="${pathToFileURL(resolve(from, f))}"></figure>`);
  writeFileSync(blank, `<meta charset="utf-8"><style>body{margin:12px;background:#4a4a55;color:#fff;font:14px sans-serif;display:grid;grid-template-columns:repeat(4,393px);gap:12px;align-items:start}figure{margin:0}figcaption{margin-bottom:4px;overflow-wrap:anywhere}img{max-width:393px;display:block}</style>${cells.join('')}`);
  await page.goto(pathToFileURL(resolve(blank)).href);
  await page.screenshot({ path: join(to, `${i / PER_PAGE + 1}.png`), fullPage: true });
}
await browser.close();
rmSync(blank);
console.log(`${files.length} captures, ${Math.ceil(files.length / PER_PAGE)} planche(s) dans ${to}/`);
