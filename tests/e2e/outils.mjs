// Outils communs aux parties du contrôle visuel : adresses, écrans, rapport, gestes et attentes.
import { strToU8, zipSync } from 'fflate';
import { mkdirSync } from 'node:fs';
import { detect } from './detecteurs.mjs';

export const BASE = process.env.BASE ?? 'http://localhost:8081';

export const OUT = process.env.OUT ?? 'e2e-out'; // OUT=e2e-out/libre… : un dossier par partie lancée en parallèle
mkdirSync(OUT, { recursive: true });

export const VIEWPORTS = { petit: { width: 360, height: 740 }, maquette: { width: 390, height: 844 }, telephone: { width: 393, height: 851 }, tablette: { width: 820, height: 1180 } };

export const MORNING = '2026-11-25T08:00:00';

export const EVENING = '2026-11-25T19:30:00';

export const NIGHT = '2026-11-25T21:30:00';

let sink = () => {}; // rapport de la partie en cours (tests/e2e/lanceur.mjs)
export const setSink = (f) => { sink = f; };

export const report = (where, kind, detail) => sink(where, kind, detail);

export async function check(page, where) {
  const found = await page.evaluate(detect);
  // Un même élément répété (liste) ne masque pas les autres : on garde tout, sans tronquer.
  for (const [kind, detail] of found) report(where, kind, detail);
  return found.length;
}

/**
 * Tout panneau du bas qui s'ouvre, même sans capture (check DA, lot 65b2) : une question se pose dans le titre, et le
 * texte gris ne colle pas à la première réponse. Joué dans la page ; la console le remonte comme une alerte.
 */
function watchPanels() {
  const seen = new Set();
  const look = () => {
    for (const p of document.querySelectorAll('[data-testid^="panneau"]')) {
      if (!p.checkVisibility()) continue;
      const title = p.dataset.titre ?? '';
      const say = (what) => !seen.has(what + title) && (seen.add(what + title), console.error(`check DA : ${what} (« ${title} »)`));
      if (p.dataset.testid === 'panneau-question' && !/\?$/.test(title)) say('la question n’est pas dans le titre');
      const [note, first] = p.children;
      const label = first?.querySelector('[dir="auto"]');
      if (label && note.getAttribute('role') !== 'button' && label.getBoundingClientRect().top - note.getBoundingClientRect().bottom < 10) say('la première réponse colle au texte');
    }
  };
  const start = () => new MutationObserver(() => requestAnimationFrame(look)).observe(document, { childList: true, subtree: true });
  if (document.documentElement) start();
  else addEventListener('DOMContentLoaded', start);
}

export function watchConsole(page, whereRef) {
  void page.addInitScript(watchPanels);
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') report(whereRef.current, `console ${m.type()}`, m.text());
  });
  page.on('pageerror', (e) => report(whereRef.current, 'erreur JavaScript', `${e.message}\n${e.stack ?? ''}`));
}

export async function waitReady(page) {
  await page.getByText("Aujourd'hui", { exact: false }).first().waitFor({ timeout: 180_000 });
  await page.waitForTimeout(600);
}

/**
 * Bouton visible de la feuille ouverte : le dernier trouvé, car la feuille est posée par-dessus l'écran, qui peut
 * avoir un bouton du même nom (« Jour suivant » d'Aujourd'hui, caché sous la feuille mais compté visible).
 */
export const btn = (page, name, exact = true) => page.getByRole('button', { name, exact }).filter({ visible: true }).last();

/** Fin de séance (lot 58d) : la barre du ressenti, sa valeur affichée, et un toucher sur `n`. */
export const effort = (page) => page.getByLabel('Ressenti de 1 à 10', { exact: true }).filter({ visible: true }).last();

export const felt = (page) => page.getByText(/^(–|\d+) sur 10$/).filter({ visible: true }).last().innerText();

export const feelAt = (b, n) => b.x + 13 + ((n - 1) / 9) * (b.width - 26);

export async function feel(page, n) {
  await effort(page).scrollIntoViewIfNeeded();
  const b = await effort(page).boundingBox();
  await page.mouse.click(feelAt(b, n), b.y + b.height / 2);
  await page.waitForTimeout(600);
}

/** Séance en cours (lot 58a) : le nombre affiché en grand dans un champ (« Kilos », « Répétitions », « Secondes »…). */
export async function numberIs(page, where, label, value, what) {
  const field = page.getByLabel(label, { exact: true }).filter({ visible: true }).last();
  let got = null;
  for (let i = 0; i < 40; i++) {
    got = await field.inputValue({ timeout: 2_000 }).catch(() => null);
    if (got === value) return;
    await page.waitForTimeout(150);
  }
  report(where.current, 'nombre', `« ${label} » : ${got ?? 'absent'} au lieu de ${value} ${what}`);
}

/** Menu « ⋮ » d'un programme (lot 39, écran Programmes) : ouvre la feuille et rend la ligne demandée. */
export const planMenu = (page, plan) => page.getByRole('button', { name: plan }).filter({ visible: true }).first();

export async function openPlanMenu(page, plan, action) {
  await planMenu(page, plan).click();
  const row = btn(page, action);
  await row.waitFor({ timeout: 15_000 });
  await page.waitForTimeout(400); // fin de la montée de la feuille
  return row;
}

/** Fiche d'un bloc : « Quand » › « Sans heure » (activé ou non), puis la ligne se referme. */
export async function setUntimed(page, on) {
  await page.getByRole('button', { name: /^Quand : / }).filter({ visible: true }).last().click();
  const sw = page.getByRole('switch', { name: 'Sans heure' }).filter({ visible: true }).last();
  if ((await sw.getAttribute('aria-checked')) !== String(on)) await sw.click();
  await fiche(page).click();
  await page.waitForTimeout(250);
}

/** Fiche d'un bloc, « Quand » ouvert : choisit le jour n jours plus loin dans la semaine affichée, ou les suivantes. */
export async function pickLater(page, n) {
  const days = page.getByRole('button', { name: /^Jour : / }).filter({ visible: true });
  let i = (await days.evaluateAll((els) => els.findIndex((e) => e.getAttribute('aria-selected') === 'true'))) + n;
  for (; i > 6; i -= 7) await btn(page, 'Semaine suivante').click();
  await days.nth(i).click();
}

/** Fiche d'un bloc ouverte : sa ligne « Quand » est là. */
export const fiche = (page) => page.getByRole('button', { name: /^Quand : / }).filter({ visible: true }).last();

/** Ouvre Aujourd'hui et attend qu'il soit vraiment affiché (les données extrêmes sont longues à charger). */
export async function gotoToday(page) {
  await page.goto(`${BASE}/`);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(400);
}

/** Le nom, dans la fiche d'une habitude (lot 56b). */
export const habitName = (page) => page.getByLabel('Nom de l’habitude', { exact: true }).filter({ visible: true });

/** « + » du journal quand les 5 places sont prises (données extrêmes) : choisir laquelle arrêter ouvre la fiche. */
export async function openNewHabitFull(page) {
  await btn(page, 'Nouvelle habitude').click();
  await page.getByRole('button', { name: /^Arrêter / }).filter({ visible: true }).first().click();
  await habitName(page).waitFor({ timeout: 15_000 });
}

/** Crée des habitudes par le « + » du journal du soir (lot 45a3), qui reste ouvert dessous. */
export async function addHabits(page, names) {
  for (const n of names) {
    await page.getByRole('button', { name: 'Nouvelle habitude', exact: true }).filter({ visible: true }).click();
    await habitName(page).fill(n);
    await btn(page, 'Commencer').click();
    await habitName(page).waitFor({ state: 'detached', timeout: 15_000 });
    await page.getByRole('checkbox', { name: `${n}, pas noté`, exact: true }).filter({ visible: true }).waitFor({ timeout: 15_000 });
  }
}

/**
 * Signe à la place de l'icône d'une ligne (lot 51) : 'coche' (faite, grise), 'pas-fait' (« ! » cerclé, rouge clair), sinon
 * le nom de son icône ; et ce qui est écrit à droite.
 */
export async function rowMark(row) {
  // La teinte arrive avant l'image : sur une machine lente, l'icône se charge un peu après.
  await row.locator('img[src*="/icones/"]').first().waitFor({ state: 'attached', timeout: 5_000 }).catch(() => {});
  return row.first().evaluate((e) => {
    const src = e.querySelector('img')?.src ?? '';
    const title = e.children[1]?.firstElementChild;
    return {
      icon: /\/icones\/([a-z-]+)/.exec(src)?.[1] ?? '',
      color: e.querySelector('feFlood')?.getAttribute('flood-color') ?? '',
      title: title ? getComputedStyle(title).color : '',
      right: [...e.children].slice(2).map((x) => x.textContent).join(' '),
    };
  });
}

/** Ouvre le check-in (plein écran) ou le journal (sous le ciel) : par sa ligne ou son étape, ou par le bouton jaune s'il est dans le ciel. */
export async function openTile(page, title) {
  if (title === 'Check-in' && (await page.getByRole('button', { name: 'Quitter le check-in' }).count())) return; // déjà ouvert, en plein écran
  await page.getByRole('button', { name: 'Écrire une note' }).waitFor({ timeout: 60_000 });
  const go = page.getByRole('button', { name: new RegExp(`^(Commencer|Écrire) : ${title}$`) }).filter({ visible: true });
  const row = page.getByRole('button', { name: new RegExp(`^${title}(, |$)`) }).filter({ visible: true }).first();
  // Lot 44a : avec une routine, le check-in est l'une de ses étapes, sous la ligne « Routine du matin ».
  const steps = page.getByRole('button', { name: 'Voir les étapes', exact: true }).or(page.locator('[aria-label="Routine du matin, faite"][aria-expanded="false"]')).filter({ visible: true });
  if (title === 'Check-in' && !(await row.count()) && (await steps.count())) await steps.first().click();
  if (await go.count()) await go.click();
  else {
    await row.waitFor({ timeout: 60_000 });
    if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
  }
  await page.waitForTimeout(400);
}

/** Champ « Ajouter une tâche », ouvert par le « + » de Tâches s'il ne l'est pas déjà (lot 51b). */
export async function taskField(page) {
  const field = page.getByLabel('Ajouter une tâche', { exact: true }).filter({ visible: true });
  if (!(await field.count())) await page.getByRole('button', { name: 'Nouvelle tâche', exact: true }).filter({ visible: true }).click();
  await field.waitFor({ timeout: 10_000 });
  return field;
}

/** Ferme le check-in ouvert en plein écran, sans rien enregistrer. */
export async function closeCheckIn(page) {
  await page.getByRole('button', { name: 'Quitter le check-in' }).click();
  await page.getByRole('button', { name: 'Quitter le check-in' }).waitFor({ state: 'detached', timeout: 10_000 });
}

/** Ferme le journal du soir ouvert en plein écran (lot 45a1) : note et habitudes sont déjà enregistrées, pas l'humeur. */
export async function closeJournal(page) {
  await page.getByRole('button', { name: 'Quitter le journal' }).click();
  await page.getByRole('button', { name: 'Quitter le journal' }).waitFor({ state: 'detached', timeout: 10_000 });
}

/** Boutons jaunes pleins visibles (lot 16 : un seul par écran). */
export async function yellowButtons(page) {
  return page.locator('[role=button]').evaluateAll((els) => {
    // Check-in ou journal en plein écran (lots 44b et 45a1) : ce qui est derrière sa fenêtre n'est pas à l'écran.
    // Fiche ouverte par-dessus (lot 56b) : la dernière fenêtre du document est celle du dessus.
    const quit = [...document.querySelectorAll('[aria-label^="Quitter le "], [aria-label^="Passer le "], [aria-label^="Fermer Prépare"], [aria-label^="Fermer Ajouter"], [aria-label="Annuler et fermer la fiche"]')].at(-1);
    const top = quit && [...document.body.children].find((x) => x.contains(quit));
    return els
      .filter((e) => getComputedStyle(e).backgroundColor === 'rgb(255, 210, 63)' && e.checkVisibility() && (!top || top.contains(e)))
      .map((e) => e.getAttribute('aria-label') || e.textContent);
  });
}

/**
 * Boutons jaunes, une fois l'écran stable : le check-in en plein écran met un instant à disparaître après « Enregistrer »
 * (fausse alerte vue au Contrôle béton du lot 44b). Attend au plus 3 s la liste attendue, puis rend ce qui est affiché.
 */
export const settledYellow = (page, expected) => yellowUntil(page, (y) => y.join() === expected.join());

/** Même attente quand seul leur nombre compte : lu trop tôt, l'écran suivant n'était pas affiché (vu au lot 64b). */
export const yellowCountOnce = async (page, n) => (await yellowUntil(page, (y) => y.length === n)).length;

async function yellowUntil(page, ok) {
  let y = await yellowButtons(page);
  for (let i = 0; i < 12 && !ok(y); i++) {
    await page.waitForTimeout(250);
    y = await yellowButtons(page);
  }
  return y;
}

/** Ouvre le check-in et passe en modification (carte « Ce matin » ouverte : nuit et énergie). */
export async function openCheckInEdit(page) {
  await openTile(page, 'Check-in');
  const edit = page.getByRole('button', { name: 'Modifier le check-in' });
  if (await edit.count()) {
    await edit.click();
    await page.waitForTimeout(400);
  }
}

/**
 * Appui long sur une ligne (lot 52) : son menu monte du bas, sous le doigt encore posé. Le relever ne doit ni le fermer
 * ni déclencher une action ; chaque passage le vérifie en y touchant ensuite un bouton.
 */
export async function longPress(page, row) {
  await row.first().scrollIntoViewIfNeeded();
  // La ligne doit être immobile et découverte 0,3 s : une fenêtre qui finit de descendre recevrait l'appui à sa place, et
  // sur le web un défilement pendant l'appui le change en simple toucher (vu au lot 52).
  await row.first().evaluate(async (el) => {
    let still = 0;
    let last = '';
    for (let i = 0; i < 60 && still < 6; i++) {
      const r = el.getBoundingClientRect();
      const free = el.contains(document.elementFromPoint(r.x + Math.min(40, r.width / 2), r.y + r.height / 2));
      still = free && last === `${r.x},${r.y}` ? still + 1 : 0;
      last = `${r.x},${r.y}`;
      await new Promise((ok) => setTimeout(ok, 50));
    }
  });
  const box = await row.first().boundingBox();
  await page.mouse.move(box.x + Math.min(40, box.width / 2), box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(900);
  await page.mouse.up();
  await page.waitForTimeout(600);
}

/** Ferme le menu d'un appui long par le bouton retour (il n'a plus de bouton « Annuler »), et attend qu'il soit parti. */
export async function closePanel(page, action) {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: action, exact: true }).waitFor({ state: 'detached', timeout: 10_000 });
}

/** Fiche d'une tâche (lot 53) : toucher sa ligne la coche, « Modifier » est dans l'appui long. */
export async function editTask(page, row) {
  await longPress(page, row);
  const edit = page.getByRole('button', { name: /^Modifier : / }).filter({ visible: true }).last();
  await edit.waitFor({ timeout: 15_000 });
  await edit.click();
  // Version web : une feuille n'écoute le bouton retour qu'une fois ouverte pour de bon (rôle « dialog »), sinon il part dans le menu qui se ferme.
  await page.getByRole('dialog').filter({ has: page.getByRole('button', { name: /^Quand : / }) }).waitFor({ timeout: 30_000 });
}

/** Texte attendu à l'écran (texte exact, ou expression régulière). */
export async function expectText(page, where, text, what) {
  const loc = typeof text === 'string' ? page.getByText(text, { exact: true }) : page.getByText(text);
  if (!(await loc.count())) report(where.current, 'texte absent', `« ${text} » absent ${what}`);
}

export const JOURNAL_SEARCH = "Rechercher dans le journal, l'emploi du temps et les bilans";

/** Loupe du ciel du Journal (lot 50) : elle ouvre la recherche et les pastilles. */
export const loupe = (page) => page.getByRole('button', { name: 'Rechercher dans le Journal', exact: true });

export async function openJournalSearch(page) {
  await loupe(page).click({ timeout: 60_000 });
  await page.getByLabel(JOURNAL_SEARCH).waitFor({ timeout: 30_000 });
}

/** Repère de l'accueil Analyse : la petite ligne au-dessus du titre du ciel (lot 49). */
export const ANALYSIS = 'Le plus gros écart d’humeur';

export const ANALYSIS_ALL = { Habitudes: 'Toutes les habitudes', Sport: 'Tout le sport', Sommeil: 'Tout le sommeil', Humeur: 'Toute l’humeur' };

/** Lot 49 : déplie une ligne de l'accueil Analyse (une seule ouverte à la fois). Renvoie son chiffre clé et le texte déplié. */
export async function unfoldAnalysis(page, where, name) {
  const line = page.getByRole('button', { name: new RegExp(`^${name} : `) }).filter({ visible: true });
  await line.waitFor({ timeout: 60_000 });
  if ((await line.getAttribute('aria-expanded')) !== 'true') await line.click();
  const all = page.getByRole('button', { name: ANALYSIS_ALL[name], exact: true }).filter({ visible: true });
  await all.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'ligne sans effet', `toucher ${name} n’ouvre pas l’essentiel`));
  const open = await page.locator('[aria-expanded="true"]').filter({ visible: true }).count();
  if (open !== 1) report(where.current, 'lignes ouvertes', `${open} lignes ouvertes (1 attendue) après ${name}`);
  const value = ((await line.getAttribute('aria-label')) ?? '').replace(/^.+? : /, '').replace(/\. Replier$/, '');
  return { value, text: await all.locator('..').innerText(), all };
}

/** Lots 30 et 49 : ouvre l'écran d'une composante depuis sa ligne, sur la même période (sous-titre). Renvoie « Nom : chiffre clé · texte déplié ». */
export async function openAnalysis(page, where, name, subtitle) {
  const { value, text, all } = await unfoldAnalysis(page, where, name);
  await all.click();
  await page.waitForURL(/\/analyse-(sport|humeur|habitudes|sommeil)/, { timeout: 15_000 }).catch(() => report(where.current, 'lien sans effet', `« ${ANALYSIS_ALL[name]} » n’ouvre pas son écran`));
  await page.getByText(subtitle, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'période perdue', `l’écran ${name} n’affiche pas « ${subtitle} »`));
  await page.waitForTimeout(500);
  return `${name} : ${value} · ${text.replace(/\s*\n\s*/g, ' · ')}`;
}

/** Place d'une séance sur l'écran (même calcul que `climbPoint`, à 2 px près : le doigt prend la plus proche). */
export const trailXs = (n, width) => {
  const curves = [[0, 218.4, 40, 217, 58, 203.2, 92, 201.8], [92, 201.8, 126, 200.4, 140, 197.7, 166, 179.8], [166, 179.8, 192, 161.9, 208, 172.9, 234, 152.2], [234, 152.2, 260, 131.5, 282, 138.4, 322, 108]];
  const pts = curves.flatMap((c) => Array.from({ length: 200 }, (_, i) => { const t = i / 200; const f = (o) => (1 - t) ** 3 * c[o] + 3 * (1 - t) ** 2 * t * c[o + 2] + 3 * (1 - t) * t * t * c[o + 4] + t ** 3 * c[o + 6]; return [f(0), f(1)]; }));
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return Array.from({ length: n }, (_, i) => (pts[d.findIndex((v) => v >= d.at(-1) * (0.03 + (0.92 * i) / (n - 1)))][0] * width) / 400);
};

/** P2b : classeur .xlsx « comme Excel » (textes en chaînes partagées, heures et durées en fractions de jour). */
export function excelLikeXlsx(rows) {
  const col = (i) => String.fromCharCode(65 + i);
  const shared = [];
  const xmlText = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const data = rows
    .map((row, r) => `<row r="${r + 1}">${row
      .map((v, c) => {
        const ref = `${col(c)}${r + 1}`;
        if (v === null) return '';
        if (typeof v === 'number') return `<c r="${ref}" s="1"><v>${v}</v></c>`;
        shared.push(xmlText(v));
        return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`;
      })
      .join('')}</row>`)
    .join('');
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'xl/workbook.xml': strToU8('<workbook xmlns:r="r"><sheets><sheet name="Programme" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Type="w" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8(`<sst>${shared.map((t) => `<si><t>${t}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${data}</sheetData></worksheet>`),
  });
}

/** L'écran Objectifs, ouvert sur des données de test (lot 62a), et ce que ses parties en lisent. */
export async function openGoals(browser, viewport, seed, where) {
  const context = await browser.newContext({ viewport, colorScheme: 'dark', locale: 'fr-FR' });
  const page = await context.newPage();
  watchConsole(page, where);
  await page.clock.install({ time: new Date(MORNING) });
  await page.goto(`${BASE}/objectifs?seed=${seed}`);
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
  await button('Nouvel objectif').first().waitFor({ timeout: 180_000 });
  // Rouvert sans les données de test : c'est là seulement que BASE_LENTE ralentit la base.
  await page.goto(`${BASE}/objectifs`);
  await button('Nouvel objectif').first().waitFor({ timeout: 60_000 });
  const title = async (name) => page.getByRole('heading', { name, exact: true }).filter({ visible: true }).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'ciel', `titre « ${name} » absent`));
  /** Texte attendu à l'écran visible, une fois les données arrivées. */
  const see = async (text, what) => {
    const found = typeof text === 'string' ? page.getByText(text, { exact: true }) : page.getByText(text);
    await found.filter({ visible: true }).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${text} » absent ${what}`));
  };
  const shot = async (name) => { await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}/objectifs-${viewport.width}-${name}.png` }); };
  /** Tout tient sans défiler (téléphone de l'utilisateur). */
  const fits = async (name) => {
    const over = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll('*')].filter((e) => e.checkVisibility() && e.clientHeight > innerHeight / 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)).map((e) => e.scrollHeight - e.clientHeight)));
    if (over > 1) report(where.current, 'écran qui défile', `${name} : ${over} px de trop, tout doit tenir sans défiler`);
  };
  return { context, page, button, title, see, shot, fits };
}
