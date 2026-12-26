// Mesure de fluidité de la version web avec 3 ans de données (chantier « fluidité »).
// Lance : BASE=http://localhost:8081 node tests/e2e/mesure.mjs   (SEED=0 pour garder la base déjà remplie)
// Processeur ralenti ×6, comme les interactions minutées du Contrôle béton. Ne lit que des durées, jamais de donnée.
// Sortie : tableau en Markdown (à recopier dans docs/mesures-fluidite.md) et e2e-out/mesure.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:8081';
const RATE = Number(process.env.RATE ?? 6);
const ROUNDS = Number(process.env.ROUNDS ?? 3);
const OUT = 'e2e-out';
mkdirSync(OUT, { recursive: true });

// Repère de chaque onglet : un texte qui n'existe qu'une fois ses données chargées (jamais une pause fixe).
const TABS = [
  { name: 'Aujourd’hui', href: '/', ready: (p) => p.getByText('PLANNING DU JOUR').first() },
  { name: 'Semaine', href: '/semaine', ready: (p) => p.getByText('Ce que la semaine montre', { exact: true }).first() },
  { name: 'Analyse', href: '/analyse', ready: (p) => p.getByText('Ce qui pèse le plus sur tes journées', { exact: true }).first() },
  { name: 'Journal', href: '/journal', ready: (p) => p.getByRole('button', { name: 'Rechercher dans le Journal' }).first() },
];

// Tâches longues du navigateur (≥ 50 ms, le fil principal est bloqué : l'écran ne répond plus au doigt).
const observeBusy = () => {
  window.__busy = [];
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) window.__busy.push([e.startTime, e.duration]);
  }).observe({ type: 'longtask', buffered: true });
};

const now = (page) => page.evaluate(() => performance.now());
// Relectures : complètes (`aube:loadData`) ou partielles, seulement les tables changées (`aube:loadChanged`, lot F3).
const loads = (page) =>
  page.evaluate(() => performance.getEntriesByType('measure').filter((m) => m.name === 'aube:loadData' || m.name === 'aube:loadChanged').map((m) => [m.name === 'aube:loadData', m.duration]));

/** Attend que le fil principal soit libre (700 ms sans tâche longue), et renvoie le temps occupé depuis `t0`. */
async function settle(page, t0) {
  for (let i = 0; i < 200; i++) {
    const { end, t } = await page.evaluate(() => ({ end: Math.max(0, ...window.__busy.map(([s, d]) => s + d)), t: performance.now() }));
    if (t - Math.max(end, t0) > 700) break;
    await page.waitForTimeout(100);
  }
  return page.evaluate((from) => Math.round(window.__busy.filter(([s]) => s >= from).reduce((n, [, d]) => n + d, 0)), t0);
}

/** Une action mesurée : affichage (jusqu'au repère), temps bloqué, chargements de données pendant ce temps. */
async function measure(page, act, ready) {
  await settle(page, await now(page));
  const before = (await loads(page)).length;
  const t0 = await now(page);
  await act();
  await ready.waitFor({ timeout: 300_000 });
  const shown = Math.round((await now(page)) - t0);
  const busy = await settle(page, t0);
  const l = (await loads(page)).slice(before);
  return { shown, busy, full: l.filter(([f]) => f).length, part: l.filter(([f]) => !f).length, loadData: l.map(([, d]) => Math.round(d)) };
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : null;
};

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 393, height: 851 }, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
await context.addInitScript(observeBusy);
const page = await context.newPage();
page.on('pageerror', (e) => console.error('Erreur JavaScript :', e.message));

if (process.env.SEED !== '0') {
  const t = Date.now();
  await page.goto(`${BASE}/?seed=annees`);
  await TABS[0].ready(page).waitFor({ timeout: 900_000 });
  console.log(`Base remplie (3 ans) en ${Math.round((Date.now() - t) / 1000)} s`);
}

const cdp = await context.newCDPSession(page);
const rows = {};
const add = (key, r) => (rows[key] ??= []).push(r);
for (let round = 0; round < ROUNDS; round++) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.goto('about:blank');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
  // Démarrage : ouverture de l'appli jusqu'à Aujourd'hui affiché.
  add('Démarrage (Aujourd’hui)', await measure(page, () => page.goto(`${BASE}/`), TABS[0].ready(page)));
  // Première ouverture de chaque onglet, puis retour sur chacun (l'écran est déjà en mémoire).
  for (const pass of ['1re ouverture', 'retour']) {
    for (const tab of [...TABS.slice(1), TABS[0]]) {
      if (pass === '1re ouverture' && tab === TABS[0]) continue;
      add(`${tab.name} · ${pass}`, await measure(page, () => page.locator(`a[href="${tab.href}"]`).click(), tab.ready(page)));
    }
  }
  // Recherche dans le Journal (un mot présent dans beaucoup d'entrées).
  await page.locator('a[href="/journal"]').click();
  await TABS[3].ready(page).waitFor({ timeout: 300_000 });
  await TABS[3].ready(page).click();
  const search = page.getByLabel("Rechercher dans le journal, l'emploi du temps et les revues");
  await search.waitFor({ timeout: 300_000 });
  add('Journal · recherche « parc »', await measure(page, () => search.fill('parc'), search));
  await search.fill('');
  await page.getByRole('button', { name: 'Fermer la recherche' }).click();
  // Une écriture ordinaire : cocher une habitude sur Aujourd'hui (décochée au passage suivant).
  await page.locator('a[href="/"]').click();
  await TABS[0].ready(page).waitFor({ timeout: 300_000 });
  const habit = page.getByRole('checkbox', { name: 'Étirements', exact: true });
  add('Aujourd’hui · cocher une habitude', await measure(page, () => habit.click(), TABS[0].ready(page)));
}

const result = Object.entries(rows).map(([what, rs]) => ({
  what,
  shown: median(rs.map((r) => r.shown)),
  busy: median(rs.map((r) => r.busy)),
  full: median(rs.map((r) => r.full)),
  part: median(rs.map((r) => r.part)),
  loadData: median(rs.flatMap((r) => r.loadData)),
}));
writeFileSync(`${OUT}/mesure.json`, JSON.stringify({ date: new Date().toISOString(), rate: RATE, rounds: ROUNDS, result }, null, 2));
console.log(`\nProcesseur ralenti ×${RATE}, médiane de ${ROUNDS} passages (ms)\n`);
console.log('| Action | Affiché en | Écran bloqué | Relectures complètes | Relectures partielles | Durée d’une relecture |');
console.log('|---|---:|---:|---:|---:|---:|');
for (const r of result) console.log(`| ${r.what} | ${r.shown} | ${r.busy} | ${r.full} | ${r.part} | ${r.loadData ?? '—'} |`);
await browser.close();
