// Test permanent (lot 64a) : une panne provoquée exprès dans une partie n'empêche pas les suivantes de tourner,
// et le rapport garde son nom, l'adresse de la page et sa capture. Joué par la partie « selftest » à chaque contrôle.
import { existsSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { followDatabase } from './base.mjs';
import { runParts, together } from './lanceur.mjs';

export async function isolationTest(report, out) {
  const server = createServer((_, res) => res.end('<p>Écran de la panne</p>'));
  await new Promise((ok) => server.listen(0, ok));
  const url = `http://localhost:${server.address().port}/ecran-de-la-panne`;
  const open = async (browser) => (await browser.newPage()).goto(url);
  const ran = [];
  const parts = [
    { name: 'avant', run: async () => ran.push('avant') },
    { name: 'plantee', run: (browser, rep) => together([
      open(browser).then(() => { throw new Error('panne provoquée exprès'); }),
      new Promise((ok) => setTimeout(ok, 300)).then(() => rep('jumelle', 'alerte de la jumelle', 'vue malgré la panne')),
    ]) },
    { name: 'bloquee', run: async (browser) => { await open(browser); await new Promise(() => {}); } },
    { name: 'perdue', run: async () => { void Promise.reject(new Error('erreur que personne n’attend')); await new Promise((ok) => setTimeout(ok, 100)); } },
    { name: 'navigateur', run: async (browser) => { await browser.close(); await browser.newPage(); } },
    { name: 'apres', run: async (browser) => { await open(browser); ran.push('apres'); } },
  ];
  const { parts: done, issues } = await runParts(parts, { launch: () => chromium.launch(), out, limit: 3000 });
  server.close();
  const expect = (ok, what) => { if (!ok) report('auto-test de l’isolement', 'isolement cassé', what); };
  const said = (name, ...texts) => issues.some((i) => i.where.startsWith(`${name} · `) && texts.every((t) => i.detail.includes(t)));
  expect(ran.join() === 'avant,apres' && done.length === parts.length, `parties jouées : ${ran.join()}, terminées : ${done.length}/${parts.length}`);
  expect(said('plantee', 'panne provoquée exprès'), 'la partie plantée n’est pas signalée à son nom');
  expect(said('plantee', 'vue malgré la panne'), 'les autres écrans de la partie plantée sont abandonnés');
  expect(said('bloquee', 'toujours pas finie'), 'une partie bloquée n’est pas arrêtée');
  expect(said('perdue', 'erreur que personne n’attend'), 'une erreur non attendue n’est pas signalée');
  expect(said('navigateur', 's\'est arrêtée'), 'un navigateur fermé n’est pas signalé');
  expect(!issues.some((i) => /^(avant|apres) · /.test(i.where)), 'une panne déborde sur une partie saine');
  for (const name of ['plantee', 'bloquee']) {
    const shot = join(out, `panne-${name}-1.png`);
    expect(said(name, url, `panne-${name}-1.png`) && existsSync(shot), `capture ou adresse absente pour « ${name} »`);
    rmSync(shot, { force: true }); // panne voulue : elle ne doit pas ressembler à une vraie dans le rapport
  }
}

/** Lot 64b : une page qui écrit encore n'est jamais quittée avant la réponse de la base (rechargement trop tôt). */
export async function databaseTest(report) {
  const asked = [];
  const worker = 'onmessage = (e) => setTimeout(() => { fetch("/ecrit").then(() => postMessage({ id: e.data.id })); }, 700)';
  const server = createServer((req, res) => {
    asked.push(req.url);
    res.setHeader('Content-Type', req.url === '/base.js' ? 'text/javascript' : 'text/html');
    res.end(req.url === '/base.js' ? worker : '<script>const w = new Worker("/base.js"); const ecrire = () => w.postMessage({ id: 1, isSync: false });</script>');
  });
  await new Promise((ok) => server.listen(0, ok));
  const browser = followDatabase(await chromium.launch());
  try {
    const page = await (await browser.newContext()).newPage();
    const url = `http://localhost:${server.address().port}`;
    await page.goto(`${url}/avant`);
    await page.evaluate('ecrire()');
    await page.goto(`${url}/apres`);
    const [written, left] = [asked.indexOf('/ecrit'), asked.indexOf('/apres')];
    if (written < 0 || written > left) report('auto-test de la base', 'page quittée trop tôt', `ordre des demandes : ${asked.join(', ')}`);
  } finally {
    await browser.close();
    server.close();
  }
}
