// Contrôle visuel de la version web (Contrôle béton).
// Lance : BASE=http://localhost:8081 node tests/e2e/visual.mjs (ONLY=fin,retex : ces parties ; MACHINE=2/4 : la 2e part sur 4)
// Sortie : rapport complet (jamais tronqué) + captures dans e2e-out/. Code de sortie 1 s'il reste une alerte.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { chromium } from 'playwright';
import { followDatabase } from './base.mjs';
import { databaseTest, isolationTest } from './isolement.mjs';
import { runParts, together } from './lanceur.mjs';
import { issueLines, PARTS, selectParts, splitParts } from './parties.mjs';

const BASE = process.env.BASE ?? 'http://localhost:8081';
const OUT = process.env.OUT ?? 'e2e-out'; // OUT=e2e-out/libre… : un dossier par partie lancée en parallèle
mkdirSync(OUT, { recursive: true });

/** P2b : classeur .xlsx « comme Excel » (textes en chaînes partagées, heures et durées en fractions de jour). */
function excelLikeXlsx(rows) {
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

const VIEWPORTS = { petit: { width: 360, height: 740 }, maquette: { width: 390, height: 844 }, telephone: { width: 393, height: 851 }, tablette: { width: 820, height: 1180 } };
const SCHEMES = ['light', 'dark'];
const ROUTES = { aujourdhui: '/', semaine: '/semaine', objectifs: '/objectifs', seances: '/seances', modeles: '/modeles', programmes: '/programmes', historique: '/historique', analyse: '/analyse', analyseSport: '/analyse-sport', analyseHumeur: '/analyse-humeur', analyseHabitudes: '/analyse-habitudes', analyseSommeil: '/analyse-sommeil', journal: '/journal', reglages: '/reglages', reglagesMatin: '/reglages/matin', reglagesSoir: '/reglages/soir', reglagesCategories: '/reglages/categories', reglagesRepetitions: '/reglages/repetitions', reglagesSauvegarde: '/reglages/sauvegarde', seance: '/seance', meditation: '/meditation', modele: '/modele', seanceLibre: '/seance-libre', importer: '/import-programme', intervalles: '/intervalles', blocNotes: '/bloc-notes' };
const MORNING = '2026-11-25T08:00:00';
const EVENING = '2026-11-25T19:30:00';
const NIGHT = '2026-11-25T21:30:00';

let sink = () => {}; // rapport de la partie en cours (tests/e2e/lanceur.mjs)
const report = (where, kind, detail) => sink(where, kind, detail);

// ——— Détecteurs (exécutés dans la page) ———
function detect() {
  const out = [];
  const vw = document.documentElement.clientWidth;
  const label = (el) => {
    const t = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ');
    return `${el.tagName.toLowerCase()}${el.getAttribute('aria-label') ? `[${el.getAttribute('aria-label')}]` : ''} « ${t.slice(0, 60)} »`;
  };
  const visible = (el) => {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  // Partie réellement visible : un ancêtre qui masque le débordement (overflow hidden/clip) coupe ce qui dépasse.
  // Ce qui est coupé ainsi n'est pas « hors écran » : c'est le détecteur « texte coupé en silence » qui s'en charge.
  const clipBox = (el, r, includeSelf = false) => {
    let left = r.left;
    let right = r.right;
    for (let p = includeSelf ? el : el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX === 'hidden' || s.overflowX === 'clip') {
        const pr = p.getBoundingClientRect();
        left = Math.max(left, pr.left);
        right = Math.min(right, pr.right);
      }
    }
    return { left, right };
  };
  const scrollsX = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && p.scrollWidth > p.clientWidth + 1) return true;
    }
    return false;
  };

  // 1. La page ou un panneau défile de côté.
  const root = document.scrollingElement;
  if (root.scrollWidth > root.clientWidth + 1) out.push(['défilement latéral', `page : ${root.scrollWidth} > ${root.clientWidth}`]);
  for (const el of document.querySelectorAll('*')) {
    const s = getComputedStyle(el);
    // Tout panneau qui défile de côté est signalé, sauf s'il est marqué comme voulu dans le code (data-defile="lateral",
    // ex. la rangée de pastilles du Journal) ; la page entière, elle, ne doit jamais défiler de côté.
    if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1 && el.dataset.defile !== 'lateral') out.push(['défilement latéral', `panneau ${label(el)} : ${el.scrollWidth} > ${el.clientWidth}`]);
  }

  for (const el of document.querySelectorAll('body *')) {
    if (!visible(el) || scrollsX(el)) continue;
    // Lot 44b : le décor du ciel (soleil au bord de l'écran, halo) dépasse exprès de son cadre ; il ne porte aucun texte.
    if (el.closest('[data-decor="ciel"]') && !el.closest('[data-decor="ciel"]').innerText.trim()) continue;
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    // 2. Bloc qui sort de l'écran.
    const vis = clipBox(el, r);
    if (vis.right > vw + 1 || vis.left < -1) out.push(['débordement bloc', `${label(el)} : ${Math.round(r.left)}→${Math.round(r.right)} (largeur ${vw})`]);
    // 2b. Bloc rogné en silence par un conteneur qui masque le débordement (ex. carte aux coins arrondis) :
    // ni hors écran ni texte du conteneur, il échappait aux autres détecteurs (vu : marque « habitude » coupée
    // au bord de la carte « À faire »). Seul le premier élément rogné est signalé, pas chacun de ses enfants.
    const cut = (box, v) => box.right > v.right + 1 || box.left < v.left - 1;
    const parent = el.parentElement;
    const parentCut = parent && parent !== document.body && cut(parent.getBoundingClientRect(), clipBox(parent, parent.getBoundingClientRect()));
    // Exception prévue : un morceau de texte coupé par son propre texte qui affiche « … » (la coupure se voit).
    const ps = parent && getComputedStyle(parent);
    const shownCut = s.display === 'inline' && ps && (ps.textOverflow === 'ellipsis' || (ps.webkitLineClamp && ps.webkitLineClamp !== 'none'));
    if (vis.right > vis.left && cut(r, vis) && !parentCut && !shownCut) out.push(['bloc coupé en silence', `${label(el)} : ${Math.round(r.left)}→${Math.round(r.right)}, visible ${Math.round(vis.left)}→${Math.round(vis.right)}`]);
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const hidesX = s.overflowX === 'hidden' || s.overflowX === 'clip';
    const hidesY = s.overflowY === 'hidden' || s.overflowY === 'clip';
    const ellipsis = s.textOverflow === 'ellipsis' || (s.webkitLineClamp && s.webkitLineClamp !== 'none');
    const cutX = el.scrollWidth > el.clientWidth + 1;
    const cutY = el.scrollHeight > el.clientHeight + 1;
    // 3. Texte coupé en silence par un conteneur qui masque le débordement.
    if (hasText && ((hidesX && cutX) || (hidesY && cutY)) && !ellipsis) out.push(['texte coupé en silence', label(el)]);
    // 4. Texte court coupé par des points de suspension.
    if (hasText && ellipsis && (cutX || cutY)) {
      const txt = el.innerText.trim();
      if (txt.length <= 24) out.push(['texte court tronqué', `${label(el)} (largeur ${Math.round(r.width)} px)`]);
    }
    // 4 bis. Indication d'un champ vide plus large que le champ : le navigateur la coupe sans rien signaler (vu au lot 44b,
    // « Ajouter une tâche » dans la demi-colonne).
    if (el.tagName === 'INPUT' && el.placeholder && !el.value) {
      const pen = document.createElement('canvas').getContext('2d');
      pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const [need, room] = [pen.measureText(el.placeholder).width, el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)];
      if (need > room + 1) out.push(['indication coupée', `« ${el.placeholder} » : ${Math.round(need)} px pour ${Math.round(room)}`]);
    }
    // 5. Mot qui sort de son cadre (texte plus large que son bloc, sans être masqué).
    if (hasText && !hidesX && el.scrollWidth > el.clientWidth + 1 && s.display !== 'inline') out.push(['mot qui déborde', `${label(el)} : ${el.scrollWidth} > ${el.clientWidth}`]);
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (!n.textContent.trim() || !n.parentElement || !visible(n.parentElement) || scrollsX(n.parentElement)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const rr = range.getBoundingClientRect();
    const tv = clipBox(n.parentElement, rr, true); // le texte est coupé par son propre bloc aussi
    if (rr.width && (tv.right > vw + 1 || tv.left < -1)) out.push(['texte hors écran', `${label(n.parentElement)} : ${Math.round(rr.left)}→${Math.round(rr.right)}`]);
  }

  // 6a. Bouton avec du texte en pilule (lot 40) : une seule forme, le rectangle arrondi. Les boutons ronds à icône
  // (aussi larges que hauts) et les étiquettes de jour (moins de 28 px de haut) ne sont pas concernés.
  for (const el of document.querySelectorAll('[role=button], button')) {
    if (!visible(el) || !/[\p{L}\d]/u.test(el.innerText)) continue;
    const s = getComputedStyle(el);
    const { width, height } = el.getBoundingClientRect();
    const drawn = parseFloat(s.borderTopWidth) > 0 || s.backgroundColor !== 'rgba(0, 0, 0, 0)';
    if (drawn && height >= 28 && width > height * 1.2 && parseFloat(s.borderTopLeftRadius) >= height / 2 - 1) out.push(['bouton en pilule', `${label(el)} : arrondi ${s.borderTopLeftRadius} pour ${Math.round(height)} px de haut`]);
  }

  // 6b. Analyse : contraste d'au moins 4,5 entre chaque texte et son fond (lot 40 : rouge des baisses à 4,2). Sur un
  // dégradé, la couleur la moins favorable compte ; s'il descend tout droit, seulement celles derrière le texte (lot 49 :
  // titre en haut d'un ciel sombre jugé sur l'orange du bas).
  if (/^\/analyse/.test(location.pathname) || document.body.dataset.contraste) {
    const colors = (css) => (css.match(/rgba?\([^)]+\)/g) ?? []).map((x) => x.match(/[\d.]+/g).map(Number)).filter((x) => (x[3] ?? 1) === 1);
    const lum = (rgb) => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => sum + k * (rgb[i] / 255 <= 0.04045 ? rgb[i] / 255 / 12.92 : ((rgb[i] / 255 + 0.055) / 1.055) ** 2.4), 0);
    const behind = (css, box, text) => {
      const stops = [...css.matchAll(/(rgb\([^)]+\)) ([\d.]+)%/g)].map((m) => ({ at: Number(m[2]) / 100, rgb: m[1].match(/[\d.]+/g).map(Number) }));
      if (!/^linear-gradient\((180deg, )?rgb\(/.test(css) || stops.length < 2 || stops.length !== colors(css).length) return colors(css);
      const at = (y) => {
        const i = stops.findIndex((x) => x.at >= y);
        if (i <= 0) return stops.at(i).rgb; // avant le premier repère, ou après le dernier (-1)
        const [a, b] = [stops[i - 1], stops[i]];
        return a.rgb.map((v, k) => v + ((b.rgb[k] - v) * (y - a.at)) / (b.at - a.at));
      };
      const [from, to] = [text.top, text.bottom].map((y) => (y - box.top) / box.height);
      return [at(from), ...stops.filter((x) => x.at > from && x.at < to).map((x) => x.rgb), at(to)];
    };
    for (const el of document.querySelectorAll('body *')) {
      if (!visible(el) || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      let opacity = 1;
      let backs = [];
      for (let p = el; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (!backs.length) {
          backs = behind(s.backgroundImage, p.getBoundingClientRect(), el.getBoundingClientRect());
          if (!backs.length) backs = colors(s.backgroundColor);
        }
        opacity *= Number(s.opacity);
      }
      const [r, g, b, a = 1] = getComputedStyle(el).color.match(/[\d.]+/g).map(Number);
      const worst = Math.min(...(backs.length ? backs : [[255, 255, 255]]).map((back) => {
        const seen = lum([r, g, b].map((v, i) => v * a * opacity + back[i] * (1 - a * opacity)));
        const under = lum(back);
        return (Math.max(seen, under) + 0.05) / (Math.min(seen, under) + 0.05);
      }));
      if (worst < 4.5) out.push(['contraste faible', `${label(el)} : ${worst.toFixed(2)} (4,5 au moins)`]);
    }
  }

  // 6. Textes cassés.
  const text = document.body.innerText;
  for (const [re, kind] of [
    [/\bundefined\b/g, 'texte « undefined »'],
    [/\bNaN\b/g, 'texte « NaN »'],
    [/\[object Object\]/g, 'texte « [object Object] »'],
    [/\bnull\b/g, 'texte « null »'],
    [/\bInfinity\b/g, 'texte « Infinity »'],
    [/(?<!,)\b[01] (jours|nuits|créneaux|habitudes|notes|réveils|pages|fois les|semaines|mois cochés|séries)\b/g, 'pluriel faux'],
    // « 08:00 réveil » est une heure, pas « 00 réveils » ; « 0,5 réveil » et « 2,1 réveils » sont justes (lot 35).
    [/(?<![:,])\b([2-9]|\d{2,}) (jour|nuit|créneau|habitude|note|réveil|semaine)\b(?![-’'])/g, 'singulier faux'],
  ]) {
    const m = text.match(re);
    if (m) out.push([kind, [...new Set(m)].join(', ')]);
  }
  return out;
}

async function check(page, where) {
  const found = await page.evaluate(detect);
  // Un même élément répété (liste) ne masque pas les autres : on garde tout, sans tronquer.
  for (const [kind, detail] of found) report(where, kind, detail);
  return found.length;
}

// ——— Vérification des détecteurs sur de vrais bugs (règle 4) ———
async function selfTest(browser) {
  const page = await browser.newPage({ viewport: VIEWPORTS.telephone });
  const cases = {
    'défilement latéral': '<div style="width:600px">large</div>',
    'débordement bloc': '<div style="overflow:visible;width:100px"><div style="position:relative;left:350px;width:100px">sort</div></div>',
    'texte coupé en silence': '<div style="width:80px;height:20px;overflow:hidden">un texte bien trop long pour cette petite boîte de rien du tout</div>',
    'bloc coupé en silence': '<div style="width:100px;overflow:hidden;border-radius:10px"><div style="display:flex"><span style="flex-shrink:0;width:90px">a</span><span style="flex-shrink:0;width:40px;height:10px;border:1px solid"></span></div></div>',
    'texte court tronqué': '<div style="width:30px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Valider</div>',
    'indication coupée': '<input placeholder="Ajouter une tâche" style="width:60px">',
    'mot qui déborde': '<div style="width:100px">Anticonstitutionnellementpasdutout</div>',
    'bouton en pilule': '<div role="button" style="width:120px;height:44px;border:1px solid;border-radius:22px">Modifier</div>',
    'contraste faible': '<script>document.body.dataset.contraste = 1</script><div style="background-image:linear-gradient(180deg, #1F2023, #18191C)"><span style="color:#E5484D">en baisse</span></div>',
    'texte « undefined »': '<p>Durée : undefined</p>',
    'texte « NaN »': '<p>NaN %</p>',
    'pluriel faux': '<p>1 jours</p>',
    'singulier faux': '<p>3 nuit</p>',
  };
  const ok = [];
  for (const [kind, html] of Object.entries(cases)) {
    await page.setContent(`<body style="margin:0">${html}</body>`);
    const found = await page.evaluate(detect);
    if (!found.some(([k]) => k === kind)) report('auto-test des détecteurs', 'détecteur aveugle', `« ${kind} » n'a pas vu son bug`);
    else ok.push(kind);
  }
  await page.setContent('<body style="margin:0"><p>3 jours, 1 jour, 0 note, 0,5 réveil, 2,1 réveils, une page propre</p><div style="width:100px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical"><span>Un texte coupé avec des points de suspension, coupure visible et voulue</span></div><div style="width:100px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Un nom vraiment très long dans une colonne étroite qui continue bien au-delà de l’écran de trois cent quatre-vingt-treize pixels de large</div></body>');
  const clean = await page.evaluate(detect);
  // Boutons permis : rectangle arrondi, rond à icône ; textes d'Analyse assez contrastés.
  await page.setContent('<body data-contraste="1" style="margin:0;background:#1F2023;color:#FF8A75"><div role="button" style="width:120px;height:44px;border:1px solid;border-radius:12px">Modifier</div><div role="button" style="width:44px;height:44px;border:1px solid;border-radius:22px">8</div></body>');
  clean.push(...(await page.evaluate(detect)));
  if (clean.length) report('auto-test des détecteurs', 'faux positif', JSON.stringify(clean));
  // Défilement de côté : un panneau marqué comme voulu passe, le même sans marque est signalé.
  const panel = (mark) => `<body style="margin:0"><div ${mark} style="width:200px;overflow-x:auto"><div style="display:flex;width:600px"><span>Tous</span><span>Avec sport</span></div></div></body>`;
  await page.setContent(panel('data-defile="lateral"'));
  const marked = await page.evaluate(detect);
  if (marked.length) report('auto-test des détecteurs', 'faux positif', `panneau marqué « défilement voulu » : ${JSON.stringify(marked)}`);
  await page.setContent(panel(''));
  if (!(await page.evaluate(detect)).some(([k]) => k === 'défilement latéral')) report('auto-test des détecteurs', 'détecteur aveugle', 'un panneau qui défile de côté sans marque n’est plus signalé');
  // Décor du ciel : un soleil au bord passe, le même sans marque est signalé, et un texte posé dans le décor aussi.
  const decor = (mark, text = '') => `<body style="margin:0"><div ${mark} style="width:200px;height:100px;overflow:hidden;position:relative"><div style="position:absolute;left:160px;width:80px;height:80px;background:#FFD23F">${text}</div></div></body>`;
  await page.setContent(decor('data-decor="ciel"'));
  if ((await page.evaluate(detect)).length) report('auto-test des détecteurs', 'faux positif', 'le soleil au bord du ciel est signalé');
  for (const html of [decor(''), decor('data-decor="ciel"', 'Temps libre')]) {
    await page.setContent(html);
    if (!(await page.evaluate(detect)).some(([k]) => k === 'bloc coupé en silence')) report('auto-test des détecteurs', 'détecteur aveugle', 'un bloc rogné n’est plus signalé (décor du ciel)');
  }
  // Contraste sur un ciel (lot 49) : le même texte clair passe en haut, sur le noir, et reste signalé en bas, sur l'orange.
  const onSky = (top) => `<body data-contraste="1" style="margin:0"><div style="position:relative;height:300px;background-image:linear-gradient(180deg, #121110 0%, #33240F 45%, #A5641B 82%)"><div style="position:absolute;top:${top}px;color:#D5D1C7">Nuits courtes</div></div></body>`;
  await page.setContent(onSky(100));
  if ((await page.evaluate(detect)).length) report('auto-test des détecteurs', 'faux positif', 'texte clair en haut d’un ciel sombre signalé');
  await page.setContent(onSky(260));
  if (!(await page.evaluate(detect)).some(([k]) => k === 'contraste faible')) report('auto-test des détecteurs', 'détecteur aveugle', 'texte clair sur le bas orange du ciel plus signalé');
  await page.close();
  await isolationTest(report, OUT);
  await databaseTest(report);
  console.log(`Détecteurs vérifiés sur un vrai bug : ${ok.length}/${Object.keys(cases).length}`);
}

function watchConsole(page, whereRef) {
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') report(whereRef.current, `console ${m.type()}`, m.text());
  });
  page.on('pageerror', (e) => report(whereRef.current, 'erreur JavaScript', `${e.message}\n${e.stack ?? ''}`));
}

async function waitReady(page) {
  await page.getByText("Aujourd'hui", { exact: false }).first().waitFor({ timeout: 180_000 });
  await page.waitForTimeout(600);
}

/**
 * Bouton visible de la feuille ouverte : le dernier trouvé, car la feuille est posée par-dessus l'écran, qui peut
 * avoir un bouton du même nom (« Jour suivant » d'Aujourd'hui, caché sous la feuille mais compté visible).
 */
const btn = (page, name, exact = true) => page.getByRole('button', { name, exact }).filter({ visible: true }).last();

/** Fin de séance (lot 58d) : la barre du ressenti, sa valeur affichée, et un toucher sur `n`. */
const effort = (page) => page.getByLabel('Ressenti de 1 à 10', { exact: true }).filter({ visible: true }).last();
const felt = (page) => page.getByText(/^(–|\d+) sur 10$/).filter({ visible: true }).last().innerText();
const feelAt = (b, n) => b.x + 13 + ((n - 1) / 9) * (b.width - 26);
async function feel(page, n) {
  await effort(page).scrollIntoViewIfNeeded();
  const b = await effort(page).boundingBox();
  await page.mouse.click(feelAt(b, n), b.y + b.height / 2);
  await page.waitForTimeout(600);
}

/** Séance en cours (lot 58a) : le nombre affiché en grand dans un champ (« Kilos », « Répétitions », « Secondes »…). */
async function numberIs(page, where, label, value, what) {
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
const planMenu = (page, plan) => page.getByRole('button', { name: plan }).filter({ visible: true }).first();
async function openPlanMenu(page, plan, action) {
  await planMenu(page, plan).click();
  const row = btn(page, action);
  await row.waitFor({ timeout: 15_000 });
  await page.waitForTimeout(400); // fin de la montée de la feuille
  return row;
}

/** Fiche d'un bloc (lot 15) : ouvre la ligne d'un réglage puis choisit une valeur (« Répétition » › « Chaque jour »). */
async function pickSetting(page, row, value) {
  await page.getByRole('button', { name: new RegExp(`^${row} : `) }).filter({ visible: true }).last().click();
  await btn(page, `${row} : ${value}`).click();
  await page.waitForTimeout(250);
}

/** Fiche d'un bloc : « Quand » › « Sans heure » (activé ou non), puis la ligne se referme. */
async function setUntimed(page, on) {
  await page.getByRole('button', { name: /^Quand : / }).filter({ visible: true }).last().click();
  const sw = page.getByRole('switch', { name: 'Sans heure' }).filter({ visible: true }).last();
  if ((await sw.getAttribute('aria-checked')) !== String(on)) await sw.click();
  await fiche(page).click();
  await page.waitForTimeout(250);
}

/** Fiche d'un bloc, « Quand » ouvert : choisit le jour n jours plus loin dans la semaine affichée, ou les suivantes. */
async function pickLater(page, n) {
  const days = page.getByRole('button', { name: /^Jour : / }).filter({ visible: true });
  let i = (await days.evaluateAll((els) => els.findIndex((e) => e.getAttribute('aria-selected') === 'true'))) + n;
  for (; i > 6; i -= 7) await btn(page, 'Semaine suivante').click();
  await days.nth(i).click();
}

/** Fiche d'un bloc ouverte : sa ligne « Quand » est là. */
const fiche = (page) => page.getByRole('button', { name: /^Quand : / }).filter({ visible: true }).last();

/** Ouvre Aujourd'hui et attend qu'il soit vraiment affiché (les données extrêmes sont longues à charger). */
async function gotoToday(page) {
  await page.goto(`${BASE}/`);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(400);
}

/**
 * Lot 28 : « + » gris des habitudes dans l'titre « Habitudes du jour » du journal (lot 45a3), à droite, avec ou sans habitude : un seul,
 * jamais jaune, 44 px de toucher sans agrandir le titre ni recouvrir une habitude ou une humeur, aligné sur le titre.
 * Renvoie sa place par rapport au titre (elle ne doit pas changer avec le nombre d'habitudes).
 */
async function habitPlusChecks(page, where) {
  const plus = page.getByRole('button', { name: 'Nouvelle habitude', exact: true }).filter({ visible: true });
  if ((await plus.count()) !== 1) {
    report(where, 'bouton « + » des habitudes', `${await plus.count()} bouton(s) « Nouvelle habitude » dans le journal (attendu : 1)`);
    return null;
  }
  await plus.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const m = await plus.evaluate((e) => {
    const box = (x) => {
      const r = x.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
    };
    const seen = (x) => x.checkVisibility() && x.getClientRects().length > 0;
    const title = [...document.querySelectorAll('div, span')].find((x) => !x.children.length && x.textContent === 'Habitudes du jour' && seen(x));
    const glyph = e.lastElementChild;
    const p = box(e);
    // Chaque coin de la zone de 44 px répond bien au « + » (rien par-dessus).
    const dead = [[p.left + 2, p.top + 2], [p.right - 2, p.top + 2], [p.left + 2, p.bottom - 2], [p.right - 2, p.bottom - 2]].filter(([x, y]) => !e.contains(document.elementFromPoint(x, y))).length;
    // Ni l'inverse : le « + » ne prend la place d'aucun autre élément à toucher.
    const covered = [...document.querySelectorAll('[role=checkbox], [role=button], input')]
      .filter((x) => x !== e && e.closest('[role=dialog]')?.contains(x) && !x.contains(e) && !e.contains(x) && seen(x) && !x.closest('[role=tablist], nav'))
      .filter((x) => { const r = box(x); return r.left < p.right - 0.5 && r.right > p.left + 0.5 && r.top < p.bottom - 0.5 && r.bottom > p.top + 0.5; })
      .map((x) => x.getAttribute('aria-label') ?? x.textContent);
    const head = title?.parentElement;
    return { p, src: glyph.querySelector('img')?.src ?? '', color: getComputedStyle(glyph.querySelector('feFlood')).floodColor, g: box(glyph), t: title && box(title), head: head && box(head), inHead: !!head?.contains(e), titleColor: title && getComputedStyle(title).color, dead, covered };
  });
  if (!m.t || !m.inHead) {
    report(where, 'place du « + »', '« + » des habitudes pas à côté de « Habitudes du jour »');
    return null;
  }
  if (m.p.w < 44 || m.p.h < 44) report(where, 'zone de toucher', `« + » des habitudes trop petit : ${Math.round(m.p.w)}×${Math.round(m.p.h)} (44 px attendus)`);
  if (m.dead) report(where, 'zone de toucher', `« + » des habitudes recouvert sur ${m.dead} coin(s)`);
  for (const l of m.covered) report(where, 'zone de toucher', `« + » des habitudes recouvre « ${l} »`);
  if (!/icones\/plus/.test(m.src) || m.g.w !== 18 || m.g.h !== 18) report(where, 'bouton « + » des habitudes', `image « ${m.src} » en ${m.g.w}×${m.g.h} (« + » en 18×18 attendu)`);
  if (m.color !== m.titleColor) report(where, 'couleur du « + »', `« + » des habitudes ${m.color}, pas du gris du titre (${m.titleColor})`);
  if (m.head.h > 24.5) report(where, 'en-tête agrandi', `titre « Habitudes du jour » de ${Math.round(m.head.h)} px (24 attendus)`);
  // Le signe est au bord droit du contenu ; sa zone de 44 px dépasse de 12 px dans la marge.
  if (Math.abs(m.p.right - m.head.right - 12) > 1) report(where, 'place du « + »', `« + » des habitudes pas au bord droit (${Math.round(m.p.right - m.head.right)} px de dépassement, 12 attendus)`);
  if (Math.abs(m.g.cy - m.t.cy) > 2) report(where, 'alignement des « + »', `« + » des habitudes décalé de ${Math.round(m.g.cy - m.t.cy)} px en hauteur par rapport au titre`);
  return { x: Math.round(m.p.left - m.t.left), y: Math.round(m.p.top - m.t.top) };
}

/** Le nom, dans la fiche d'une habitude (lot 56b). */
const habitName = (page) => page.getByLabel('Nom de l’habitude', { exact: true }).filter({ visible: true });

/** « + » du journal quand les 5 places sont prises (données extrêmes) : choisir laquelle arrêter ouvre la fiche. */
async function openNewHabitFull(page) {
  await btn(page, 'Nouvelle habitude').click();
  await page.getByRole('button', { name: /^Arrêter / }).filter({ visible: true }).first().click();
  await habitName(page).waitFor({ timeout: 15_000 });
}

/** Crée des habitudes par le « + » du journal du soir (lot 45a3), qui reste ouvert dessous. */
async function addHabits(page, names) {
  for (const n of names) {
    await page.getByRole('button', { name: 'Nouvelle habitude', exact: true }).filter({ visible: true }).click();
    await habitName(page).fill(n);
    await btn(page, 'Commencer').click();
    await habitName(page).waitFor({ state: 'detached', timeout: 15_000 });
    await page.getByRole('checkbox', { name: `${n}, pas noté`, exact: true }).filter({ visible: true }).waitFor({ timeout: 15_000 });
  }
}

/**
 * Lots 28 et 45a3 : plus de colonne Habitudes sur Aujourd'hui ; dans le journal, le « + » ne prend pas de ligne et ne
 * bouge pas, avec 0, 3 et 5 habitudes, en 390 et 360 px. Créer, planifier et gérer se font sans quitter le journal :
 * l'humeur choisie reste.
 */
async function habitudesPass(browser) {
  const names = ['Lecture', 'Training', 'Méditation', 'Marche', 'Boire de l’eau'];
  await together(
    ['maquette', 'petit'].map(async (vp) => {
      const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
      const page = await context.newPage();
      const where = { current: '' };
      const step = (t) => (where.current = `habitudes · ${VIEWPORTS[vp].width} px · ${t}`);
      watchConsole(page, where);
      const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
      const row = (name) => page.getByRole('checkbox', { name: new RegExp(`^${name}, `) }).filter({ visible: true });
      const seen = (t) => page.getByText(t, { exact: true }).filter({ visible: true });
      const gone = (loc) => loc.waitFor({ state: 'detached', timeout: 15_000 });
      const field = habitName(page);
      const mood = async () => {
        if ((await button('Humeur bien').getAttribute('aria-selected')) !== 'true') report(where.current, 'humeur perdue', 'l’humeur choisie avant d’ouvrir une fiche n’est plus là');
      };
      await page.clock.setFixedTime(new Date('2026-11-25T21:10:00+01:00'));
      await page.goto(`${BASE}/?seed=empty`);
      await waitReady(page);
      await gotoToday(page);
      step('Aujourd’hui sans habitudes');
      if (await seen('Habitudes').count()) report(where.current, 'colonne restée', '« Habitudes » encore sur Aujourd’hui');
      if (await button('Nouvelle habitude').count()) report(where.current, 'colonne restée', '« + » des habitudes encore sur Aujourd’hui');
      await openTile(page, 'Journal');
      await button('Humeur bien').click();
      let first = null;
      for (const [from, n] of [[0, 0], [0, 3], [3, 5]]) {
        await addHabits(page, names.slice(from, n));
        step(`${n} habitude(s)`);
        const place = await habitPlusChecks(page, where.current);
        first ??= place;
        if (place && (place.x !== first.x || place.y !== first.y)) report(where.current, 'place du « + »', `« + » des habitudes déplacé : ${JSON.stringify(place)} au lieu de ${JSON.stringify(first)}`);
        if ((await seen('Aucune habitude pour l’instant.').count()) !== (n ? 0 : 1)) report(where.current, 'texte vide', '« Aucune habitude pour l’instant. » attendu seulement sans habitude');
        await check(page, where.current);
        await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-${n}.png` });
      }
      await mood();

      // Lot 56b : à la 6e, « laquelle arrêter » vient avant la fiche ; rien n'est arrêté avant « Commencer ».
      step('sixième habitude');
      const full = seen('5 habitudes, c’est le max.');
      const openSixth = async () => {
        await button('Nouvelle habitude').click();
        await full.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'limite', 'la 6e habitude ne demande pas laquelle arrêter'));
      };
      await openSixth();
      if (await field.count()) report(where.current, 'limite', 'la fiche est ouverte en plus de la question');
      await page.waitForTimeout(500);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-max.png` });
      await button('Aucune, je garde ces 5').click();
      await gone(full);
      if (await field.count()) report(where.current, 'limite', '« Aucune » ouvre quand même la fiche');
      await openSixth();
      await button('Arrêter Boire de l’eau').click();
      await field.waitFor({ timeout: 10_000 });
      await seen(/Boire de l’eau s’arrête quand tu commences\./).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', 'la fiche ne dit pas laquelle s’arrête'));
      await page.waitForTimeout(500);
      await check(page, where.current);
      await button('Annuler et fermer la fiche').click();
      await gone(field);
      if (!(await row('Boire de l’eau').count())) report(where.current, 'limite', '« Annuler » a arrêté « Boire de l’eau »');
      await openSixth();
      await button('Arrêter Boire de l’eau').click();
      await field.fill('Étirements');
      await button('Commencer').click();
      await row('Étirements').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'limite', '« Étirements » pas créée'));
      await gone(row('Boire de l’eau')).catch(() => report(where.current, 'limite', '« Boire de l’eau » pas arrêtée'));
      await mood();

      step('fiche Nouvelle habitude');
      await openSixth();
      await button('Arrêter Étirements').click();
      await field.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(600);
      // Curseur à l'ouverture : invérifiable ici. react-native-web (ModalFocusTrap) le rend à la fenêtre du dessous tant que
      // la fiche glisse ; ce piège n'existe pas sur Android. Même champ `autoFocus` qu'avant le lot 45a3.
      const add = await button('Commencer').boundingBox();
      if (!add || add.y + add.height > VIEWPORTS[vp].height) report(where.current, 'Commencer hors d’écran', '« Commencer » pas visible');
      if (await button('Commencer').isEnabled()) report(where.current, 'fiche vide', '« Commencer » actif sans nom');
      await field.fill('lecture');
      await seen(/Tu suis déjà « Lecture »\./).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', 'le doublon n’est pas signalé'));
      if (await button('Commencer').isEnabled()) report(where.current, 'doublon', '« Commencer » actif pour une habitude déjà suivie');
      await check(page, where.current);
      await button('Annuler et fermer la fiche').click();
      await gone(field);

      // Appui long : ses actions, sans changer l'état au relâcher.
      step('appui long');
      await longPress(page, row('Lecture'));
      for (const t of ['Planifier : Lecture', 'Modifier : Lecture']) if (!(await button(t).count())) report(where.current, 'menu absent', `« ${t} » absent après un appui long`);
      if (!(await page.getByRole('checkbox', { name: 'Lecture, pas noté', exact: true }).count())) report(where.current, 'toucher en trop', 'l’appui long note aussi l’habitude');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-menu.png` });

      // « Modifier » ouvre la même fiche, préremplie ; le nom change dans le journal, l'humeur choisie reste.
      step('modifier');
      await button('Modifier : Lecture').click();
      await field.waitFor({ timeout: 15_000 });
      await page.waitForTimeout(600);
      if ((await field.inputValue()) !== 'Lecture') report(where.current, 'préremplissage', 'le nom n’est pas dans la fiche');
      if (await button('Enregistrer').isEnabled()) report(where.current, 'fiche', '« Enregistrer » actif sans changement');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-modifier.png` });
      await field.fill('Lecture-été');
      await button('Enregistrer').click();
      await gone(field);
      await row('Lecture-été').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'sans effet', 'le nom n’a pas changé'));
      await mood();

      // Planifiée à une heure : elle quitte la liste du soir et devient une activité du jour.
      step('planifier');
      await longPress(page, row('Lecture-été'));
      await button('Planifier : Lecture-été').click();
      await page.getByLabel('Titre du bloc').waitFor({ timeout: 15_000 });
      await page.waitForTimeout(600);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-planifier.png` });
      await button(/^Enregistrer$|^Ajouter$/).last().click();
      await page.getByLabel('Titre du bloc').waitFor({ state: 'detached', timeout: 15_000 });
      await gone(row('Lecture-été')).catch(() => report(where.current, 'habitude planifiée', '« Lecture-été », planifiée, encore dans la liste du soir'));
      await mood();
      await closeJournal(page);
      if (!(await button(/^Lecture-été, \d\d:\d\d à /).count())) report(where.current, 'habitude planifiée', '« Lecture » absente des activités du jour');
      await check(page, `${where.current} · Aujourd’hui`);
      await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-aujourdhui.png` });

      // Toutes planifiées ou arrêtées (depuis leur page) : « Gérer les habitudes › » mène à l'écran Habitudes, l'humeur est gardée.
      step('rien à noter');
      await page.goto(`${BASE}/analyse-habitudes`);
      for (const n of ['Training', 'Méditation', 'Marche', 'Étirements']) {
        await button(new RegExp(`^${n} : `)).click();
        await button(`Gérer ${n}`).click();
        await button(`Arrêter : ${n}`).click();
        await button(`Oui, arrêter ${n}`).click();
        await page.waitForURL(/\/analyse-habitudes$/, { timeout: 15_000 });
        await gone(button(new RegExp(`^${n} : `)));
      }
      await gotoToday(page);
      await openTile(page, 'Journal');
      const manage = button('Gérer les habitudes');
      await manage.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'Gérer absent', '« Gérer les habitudes » inaccessible quand toutes sont à une heure'));
      await button('Humeur bien').click();
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/habitudes-${VIEWPORTS[vp].width}-rien.png` });
      await manage.click();
      await page.waitForURL(/\/analyse-habitudes$/, { timeout: 15_000 }).catch(() => report(where.current, 'Gérer', '« Gérer les habitudes » n’ouvre pas l’écran Habitudes'));
      await button(/^Lecture-été : /).waitFor({ timeout: 15_000 });
      await button('Retour').click();
      await page.waitForTimeout(600);
      if (!(await button('Quitter le journal').count())) await openTile(page, 'Journal');
      await mood();
      await context.close();
    }),
  );
}

/** Ouvre toutes les sections repliées d'Aujourd'hui (« Ma journée ») : leur contenu est alors vérifié aussi. */
async function openFolds(page) {
  for (let i = 0; i < 12; i++) {
    // Check-in et journal (lot 16) : un seul déplié à la fois, ouverts à part (openTile).
    const closed = page.locator('[aria-expanded="false"]:not([aria-label^="Check-in"]):not([aria-label^="Journal, "])');
    if (!(await closed.count())) return;
    await closed.first().click();
    await page.waitForTimeout(250);
  }
}

/**
 * Signe à la place de l'icône d'une ligne (lot 51) : 'coche' (faite, grise), 'pas-fait' (« ! » cerclé, rouge clair), sinon
 * le nom de son icône ; et ce qui est écrit à droite.
 */
async function rowMark(row) {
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
async function openTile(page, title) {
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

/** Lot 51b : activités, tâches, titres « Tâches » et « Notes » sur les mêmes colonnes (icône, titre, valeur à droite). */
async function alignedRows(page, where) {
  const m = await page.evaluate(() => {
    const shown = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.checkVisibility());
    const box = (e) => e.getBoundingClientRect();
    const mid = (e) => box(e).left + box(e).width / 2;
    const font = (e) => `${getComputedStyle(e).fontSize} ${getComputedStyle(e).lineHeight} ${getComputedStyle(e).color}`;
    const acts = shown('[role=button]').filter((e) => / à \d\d:\d\d(, |\. )/.test(e.getAttribute('aria-label') ?? '') && e.children.length >= 2);
    const tasks = shown('[role=button]').filter((e) => /, sans horaire\. Ouvrir$/.test(e.getAttribute('aria-label') ?? ''));
    const head = (name) => shown('div').find((e) => !e.children.length && e.textContent === name);
    const plus = (name) => box(shown('[role=button]').find((e) => e.getAttribute('aria-label') === name).querySelector('img')).right - 3.75; // marge du dessin
    return {
      acts: acts.map((e) => ({ icon: mid(e.children[0]), title: box(e.children[1]).left, right: e.children[2] && box(e.children[2]).right, size: getComputedStyle(e.children[1].firstElementChild).fontSize })),
      tasks: tasks.map((e) => ({ icon: mid(e.previousElementSibling), title: box(e.children[0]).left, right: e.children[1] && box(e.children[1]).right, size: getComputedStyle(e.children[0]).fontSize, tall: box(e.parentElement).height, age: e.children[1]?.textContent, label: e.getAttribute('aria-label') })),
      heads: ['Tâches', 'Notes'].map((n) => ({ font: font(head(n)), left: box(head(n)).left })),
      plus: [plus('Nouvelle tâche'), plus('Écrire une note')],
    };
  });
  const spread = (what, list) => {
    const xs = list.filter((x) => x != null);
    if (!xs.length || Math.max(...xs) - Math.min(...xs) > 1) report(where.current, 'colonnes pas alignées', `${what} : ${[...new Set(xs.map((x) => Math.round(x)))].join(', ') || 'rien à mesurer'}`);
  };
  const rows = [...m.acts, ...m.tasks];
  if (!m.acts.length || !m.tasks.some((x) => x.age)) report(where.current, 'colonnes pas vérifiées', `${m.acts.length} activités, ${m.tasks.filter((x) => x.age).length} tâches avec ancienneté`);
  spread('icônes et cases', rows.map((x) => x.icon));
  spread('titres', rows.map((x) => x.title));
  spread('valeurs et « + »', [...rows.map((x) => x.right), ...m.plus]);
  if (new Set(rows.map((x) => x.size)).size > 1) report(where.current, 'tailles différentes', [...new Set(rows.map((x) => x.size))].join(', '));
  for (const x of m.tasks) if (x.tall < 44) report(where.current, 'ligne trop basse', `${x.label} : ${x.tall} px`);
  for (const x of m.tasks) if (x.age && (!/^\d+ j$/.test(x.age) || !/, depuis \d+ jours?, sans horaire/.test(x.label))) report(where.current, 'ancienneté', `« ${x.age} », lu « ${x.label} »`);
  if (m.heads[0].font !== m.heads[1].font || m.heads[0].left !== m.heads[1].left) report(where.current, 'titres différents', JSON.stringify(m.heads));
}

/** Champ « Ajouter une tâche », ouvert par le « + » de Tâches s'il ne l'est pas déjà (lot 51b). */
async function taskField(page) {
  const field = page.getByLabel('Ajouter une tâche', { exact: true }).filter({ visible: true });
  if (!(await field.count())) await page.getByRole('button', { name: 'Nouvelle tâche', exact: true }).filter({ visible: true }).click();
  await field.waitFor({ timeout: 10_000 });
  return field;
}

/** Ferme le check-in ouvert en plein écran, sans rien enregistrer. */
async function closeCheckIn(page) {
  await page.getByRole('button', { name: 'Quitter le check-in' }).click();
  await page.getByRole('button', { name: 'Quitter le check-in' }).waitFor({ state: 'detached', timeout: 10_000 });
}

/** Ferme le journal du soir ouvert en plein écran (lot 45a1) : note et habitudes sont déjà enregistrées, pas l'humeur. */
async function closeJournal(page) {
  await page.getByRole('button', { name: 'Quitter le journal' }).click();
  await page.getByRole('button', { name: 'Quitter le journal' }).waitFor({ state: 'detached', timeout: 10_000 });
}

/** Boutons jaunes pleins visibles (lot 16 : un seul par écran). */
async function yellowButtons(page) {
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
const settledYellow = (page, expected) => yellowUntil(page, (y) => y.join() === expected.join());
/** Même attente quand seul leur nombre compte : lu trop tôt, l'écran suivant n'était pas affiché (vu au lot 64b). */
const yellowCountOnce = async (page, n) => (await yellowUntil(page, (y) => y.length === n)).length;
async function yellowUntil(page, ok) {
  let y = await yellowButtons(page);
  for (let i = 0; i < 12 && !ok(y); i++) {
    await page.waitForTimeout(250);
    y = await yellowButtons(page);
  }
  return y;
}

/** Ouvre le check-in et passe en modification (carte « Ce matin » ouverte : nuit et énergie). */
async function openCheckInEdit(page) {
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
async function longPress(page, row) {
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
async function closePanel(page, action) {
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: action, exact: true }).waitFor({ state: 'detached', timeout: 10_000 });
}

// ——— Passage visuel : toutes les combinaisons ———
async function visualPass(browser, data) {
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const page = await context.newPage();
  const where = { current: `${data} : chargement` };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=${data}`);
  await waitReady(page);

  for (const [vp, size] of Object.entries(VIEWPORTS)) {
    await page.setViewportSize(size);
    for (const scheme of SCHEMES) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const [name, route] of Object.entries(ROUTES)) {
        const times = name === 'aujourdhui' ? { matin: MORNING, soir: EVENING } : { matin: MORNING };
        for (const [moment, time] of Object.entries(times)) {
          where.current = `${data} · ${vp} · ${scheme} · ${name}${name === 'aujourdhui' ? ` · ${moment}` : ''}`;
          await page.clock.setFixedTime(new Date(time));
          await page.goto(`${BASE}${route}`);
          await page.waitForLoadState('networkidle');
          await page.waitForTimeout(500);
          if (name === 'aujourdhui') await openFolds(page);
          await check(page, where.current);
          await page.screenshot({ path: `${OUT}/${data}-${vp}-${scheme}-${name}${name === 'aujourdhui' ? `-${moment}` : ''}.png`, fullPage: true });
        }
      }
    }
  }
  // Feuilles (fenêtres qui montent du bas) : ouvrir celles d'Aujourd'hui au petit écran.
  await page.setViewportSize(VIEWPORTS.petit);
  await page.emulateMedia({ colorScheme: 'dark' });
  await gotoToday(page);
  await openFolds(page);
  for (const name of ['Ajouter un bloc', 'Écrire une note']) { // habitudes : ONLY=habitudes
    const btn = page.getByRole('button', { name, exact: true }).filter({ visible: true }).first();
    if (!(await btn.count())) {
      report(`${data} · petit · dark`, 'bouton absent', `« ${name} » introuvable sur Aujourd'hui`);
      continue;
    }
    where.current = `${data} · petit · dark · feuille « ${name} »`;
    await btn.click();
    await page.waitForTimeout(600);
    await page.waitForTimeout(300);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${data}-feuille-${name.replace(/\W+/g, '-')}.png` });
    await page.keyboard.press('Escape');
    await gotoToday(page);
    await openFolds(page);
  }
  if (data === 'empty') {
    // Base vide : textes des listes vides.
    for (const text of ['+ Rien de prévu · Planifier un bloc', 'Pas encore de note aujourd’hui.'])
      if (!(await page.getByText(text, { exact: true }).count())) report(`${data} · petit · dark · Aujourd'hui`, 'texte absent', `« ${text} » absent de la base vide`);
    where.current = `${data} · petit · dark · Aujourd'hui`;
    await check(page, where.current);
  }
  if (data === 'extreme') {
    // Écran Aujourd'hui : chaque partie et chaque texte qui n'apparaît que dans certains cas.
    where.current = `${data} · petit · dark · Aujourd'hui`;
    // Lot 44b : activités du jour, tâches, notes (dépliées par openFolds).
    for (const text of ['Tâches', 'Notes', 'Routine du matin', '2 j', 'Check-in', 'Journal'])
      if (!(await page.getByText(text, { exact: true }).count()) && !(await page.getByPlaceholder(text, { exact: true }).count())) report(where.current, 'texte absent', `« ${text} » absent d'Aujourd'hui`);
    await alignedRows(page, where);
    if (!(await page.getByText(/^IL Y A UN AN · /).count())) report(where.current, 'texte absent', '« Il y a un an » absent des notes dépliées');
    for (const text of ['Habitudes', 'MATIN', 'JOURNÉE', 'SOIR', 'PLANNING DU JOUR', 'VOLT · ROUTINE', 'CHECK-IN DU MATIN', 'NOTES DU JOUR', 'Tout voir'])
      if (await page.getByText(text, { exact: true }).count()) report(where.current, 'reste de l’ancien écran', `« ${text} » encore affiché (retiré au lot 16)`);
    if (await page.getByLabel(/^Maintenant, \d\d:\d\d$/).count()) report(where.current, 'frise restée', 'ligne « maintenant » de l’ancienne frise encore affichée');
    // Notes dépliées : toutes les notes du jour (12 dans les données de test), jamais derrière un compteur.
    if ((await page.getByRole('button', { name: /^Note de \d\d:\d\d : / }).count()) !== 12) report(where.current, 'notes cachées', `${await page.getByRole('button', { name: /^Note de \d\d:\d\d : / }).count()} note(s) affichée(s) (12 attendues)`);
    // Journal du soir en plein écran (lot 45a1) : 5 humeurs, habitudes du jour, note toujours visible, Enregistrer gris.
    where.current = `${data} · petit · dark · journal ouvert`;
    await openTile(page, 'Journal');
    for (const text of ['Fais le point sur ta journée.', 'Difficile', 'Bof', 'Correct', 'Bien', 'Super', 'Habitudes du jour', 'faite à 07:10'])
      if (!(await page.getByText(text, { exact: true }).filter({ visible: true }).count())) report(where.current, 'texte absent', `« ${text} » absent du journal`);
    if (!(await page.getByLabel('Ce soir : note', { exact: true }).count())) report(where.current, 'note absente', 'la note du soir n’est pas affichée');
    if ((await yellowButtons(page)).length) report(where.current, 'bouton jaune', `« Enregistrer » jaune sans humeur choisie : ${(await yellowButtons(page)).join(', ')}`);
    for (const l of ['difficile', 'bof', 'correct', 'bien', 'super']) {
      const fit = await page.getByRole('button', { name: `Humeur ${l}`, exact: true }).first().evaluate((e) => {
        const t = e.lastElementChild;
        return { text: Math.ceil(t.scrollWidth), box: Math.floor(t.clientWidth) };
      });
      if (fit.text > fit.box) report(where.current, 'humeur coupée', `« ${l} » : texte ${fit.text} px dans ${fit.box} px`);
    }
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/journal-extreme.png` });
    await closeJournal(page);
    // Check-in déplié sous son rond : nuit et énergie notées ce jour-là, « Modifier ».
    where.current = `${data} · petit · dark · check-in déplié`;
    await openTile(page, 'Check-in');
    for (const text of ['Nuit', 'Énergie'])
      if (!(await page.getByText(text, { exact: true }).count())) report(where.current, 'texte absent', `« ${text} » absent du check-in déplié`);
    await closeCheckIn(page);
    // Habitudes et cases : au moins 44 px de haut.
    for (const chip of await page.getByRole('checkbox').all()) {
      const box = await chip.boundingBox();
      const name = await chip.getAttribute('aria-label');
      if (box && box.height < 44 && !/^Marquer /.test(name ?? '')) report(where.current, 'cible trop petite', `habitude « ${name} » : ${Math.round(box.height)} px de haut`);
    }
    if (await page.getByText('Bloc retiré juste aujourd’hui', { exact: false }).count()) report(where.current, 'bloc retiré affiché', '« Bloc retiré juste aujourd’hui » est revenu dans le planning');
    // Lot 8 : carte « Ce matin » en modification : nuit (coucher, lever, réveils) puis énergie en cinq batteries.
    where.current = `${data} · petit · dark · matin en modification`;
    await openCheckInEdit(page);
    for (const text of ['Nuit', 'Réveils dans la nuit', 'Énergie', 'Vide', 'Basse', 'Moyenne', 'Bonne', 'Pleine'])
      if (!(await page.getByText(text, { exact: true }).count())) report(where.current, 'texte absent', `« ${text} » absent de la saisie du matin`);
    if (!(await page.getByText(/^Lever · \d+ h/).count())) report(where.current, 'texte absent', '« Lever · … h » (durée de la nuit) absent de la saisie du matin');
    for (const text of ['Qualité', 'Mon énergie', 'Ressenti au réveil', 'Ma priorité du jour', 'Ce qui pourrait faire dérailler ma journée', 'Ma parade', 'Ce qui me motive aujourd’hui', 'Humeur notée ce matin : bien', 'Priorité', 'Pas choisie'])
      if (await page.getByText(text, { exact: true }).count()) report(where.current, 'ancien champ', `« ${text} » encore affiché (retiré au lot 8)`);
    if ((await page.getByRole('button', { name: 'Énergie bonne', exact: true }).first().getAttribute('aria-selected')) !== 'true')
      report(where.current, 'énergie non reprise', 'l’énergie notée (« Bonne ») n’est pas choisie dans la saisie');
    const order = await page.evaluate(() => {
      const labels = ['Nuit', 'Réveils dans la nuit', 'Énergie', 'Enregistrer'];
      const all = [...document.querySelectorAll('div')].filter((e) => e.childElementCount === 0);
      return labels.map((l) => all.findIndex((e) => e.textContent === l));
    });
    if (order.some((x) => x < 0) || order.some((x, i) => i && x < order[i - 1])) report(where.current, 'ordre du matin', `positions lues : ${order.join(', ')}`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${data}-matin-modification.png` });
    // Nuit pas encore notée ce jour-là (données de test) : la saisie est ouverte d'office, sans « Annuler ».
    const cancel = page.getByRole('button', { name: 'Annuler', exact: true }).filter({ visible: true });
    if (await cancel.count()) await cancel.last().click();
    else if (!(await page.getByRole('button', { name: 'Enregistrer', exact: true }).filter({ visible: true }).count())) report(where.current, 'bouton absent', 'ni « Annuler » ni « Enregistrer » dans la saisie du matin');
    await page.waitForTimeout(300);
    if ((await page.getByText('Nuit', { exact: true }).filter({ visible: true }).count()) === 0) report(`${data} · petit · dark · check-in déplié`, 'check-in vide', 'le check-in déplié ne montre plus la nuit');
    if (await page.getByRole('button', { name: 'Quitter le check-in' }).count()) await closeCheckIn(page);

    // Bloc Séance répété avec des mesures à noter : sa fiche s'ouvre au toucher, puis « Modifier le bloc » ouvre l'éditeur, avec tout son contenu.
    where.current = `${data} · petit · dark · éditeur « Séance du soir »`;
    await page.getByRole('button', { name: /^Séance du soir, / }).click();
    await page.getByRole('button', { name: 'Modifier le bloc' }).waitFor({ timeout: 30_000 });
    // La fiche reprend la description de la répétition (texte propre à ce bloc : aucun autre écran ne l'affiche).
    if (!(await page.getByText('Gourde et serviette', { exact: true }).count())) report(where.current, 'description absente', 'la description du bloc n’est pas dans la fiche de la séance');
    await page.getByRole('button', { name: 'Modifier le bloc' }).click();
    await fiche(page).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(600);
    // Lot 15 : la même fiche que « Nouveau bloc », type Séance choisi, une ligne par réglage avec sa valeur.
    if (!(await btn(page, 'Type : Séance').count())) report(where.current, 'type non repris', 'ligne « Type : Séance » absente');
    for (const [name, what] of [['Répétition : Chaque jour', 'répétition'], ['Rappel : 30 min avant', 'rappel']])
      if (!(await page.getByRole('button', { name, exact: true }).count())) report(where.current, 'réglage non repris', `${what} : ligne « ${name} » absente`);
    if ((await page.getByLabel('Description', { exact: true }).inputValue()) !== 'Gourde et serviette') report(where.current, 'description non reprise', 'la description de la répétition n’est pas affichée');
    // « À noter après » (mesures) n'est plus dans la fiche (les mesures déjà liées restent enregistrées).
    if (await page.getByText('À noter après').count()) report(where.current, 'mesures encore là', '« À noter après » encore dans la fiche (retiré au lot 15)');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${data}-editeur-bloc-repete.png` });
    // Enregistrer une occurrence répétée demande « cette occurrence » ou « toutes ».
    // Lot 55a : « Enregistrer » reste inactif tant que rien n'a changé.
    if (await btn(page, 'Enregistrer les modifications').isEnabled()) report(where.current, 'enregistrer actif', '« Enregistrer » actif alors que rien n’a changé');
    await page.getByLabel('Description', { exact: true }).fill('Gourde, serviette');
    await page.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    await page.waitForTimeout(300);
    for (const t of ['Cette occurrence', 'Toutes les suivantes'])
      if (!(await page.getByRole('button', { name: t }).count())) report(where.current, 'choix absent', `« ${t} » non proposé à l’enregistrement d’un bloc répété`);
    await check(page, `${where.current} · cette occurrence ou toutes`);
    await page.keyboard.press('Escape'); // referme le panneau, pas la fiche
    await page.waitForTimeout(500);
    // Date changée (ligne « Quand ») : l'occurrence quittera la répétition (texte affiché).
    await fiche(page).click();
    await pickLater(page, 1);
    await page.waitForTimeout(300);
    if (!(await page.getByText('Cette occurrence quitte la répétition et passe à ce jour.', { exact: true }).count())) report(where.current, 'texte absent', 'date changée : « Cette occurrence quitte la répétition… » absent');
    await check(page, `${where.current} · Quand`);
    await fiche(page).click();
    await page.waitForTimeout(300);
    // Supprimer : cette occurrence ou toutes (expliqué).
    await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
    await page.waitForTimeout(300);
    if (!(await page.getByText('« Toutes » arrête la répétition à partir de ce jour ; l’historique reste.', { exact: true }).count()) || !(await page.getByRole('button', { name: 'Toutes les suivantes' }).count()))
      report(where.current, 'suppression d’un bloc répété', '« Toutes les suivantes » ou son explication absents');
    await check(page, `${where.current} · supprimer`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await btn(page, 'Annuler et fermer la fiche').click(); // description et date changées : le retour poserait la question
    await gotoToday(page);

    // Ancien rappel (10 min, avant le lot 3) : gardé et affiché dans l'éditeur (RDV : il a une ligne Catégorie).
    where.current = `${data} · petit · dark · éditeur ancien rappel`;
    await longPress(page, page.getByRole('button', { name: /^Créneau 5 ?, 10:00/ }));
    await page.getByRole('button', { name: /^Modifier : Créneau 5/ }).click();
    await fiche(page).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(400);
    if (!(await page.getByRole('button', { name: 'Rappel : 10 min avant', exact: true }).count())) report(where.current, 'ancien rappel perdu', 'ligne « Rappel : 10 min avant » absente');
    // Choix du rappel, sous la ligne : l'ancien délai y est proposé et coché.
    await page.getByRole('button', { name: 'Rappel : 10 min avant', exact: true }).click();
    if ((await btn(page, 'Rappel : 10 min avant').getAttribute('aria-selected').catch(() => null)) !== 'true') report(where.current, 'ancien rappel perdu', '« 10 min avant » non coché dans le choix du rappel');
    await check(page, `${where.current} · choix du rappel`);
    await page.getByRole('button', { name: 'Rappel : 10 min avant', exact: true }).first().click(); // referme la ligne
    await page.waitForTimeout(300);
    // Catégorie : la catégorie archivée n'est plus proposée.
    await page.getByRole('button', { name: /^Catégorie : / }).filter({ visible: true }).last().click();
    await btn(page, 'Catégorie : Aucune').waitFor({ timeout: 10_000 });
    if (await page.getByRole('button', { name: /^Catégorie : Catégorie / }).count()) report(where.current, 'catégorie archivée proposée', 'une catégorie archivée est proposée');
    await check(page, `${where.current} · choix de la catégorie`);
    await page.keyboard.press('Escape'); // replie la ligne, la fiche reste
    await page.waitForTimeout(300);
    if (!(await fiche(page).count())) report(where.current, 'fiche fermée', 'le retour avec une ligne ouverte ferme la fiche au lieu de replier la ligne');
    await check(page, where.current);
    await page.keyboard.press('Escape');
    await gotoToday(page);

    // Tâche « à faire » (sans heure) : l'éditeur l'ouvre en « Toute la journée », sans heure vide.
    where.current = `${data} · petit · dark · éditeur « tâche sans heure »`;
    const untimed = page.getByRole('button', { name: /, sans horaire\. Ouvrir$/ });
    if ((await untimed.count()) < 5) report(where.current, 'tâches absentes', `${await untimed.count()} tâche(s) dans « À faire » (au moins 5 attendues)`);
    if (await untimed.count()) {
      await untimed.first().click();
      await fiche(page).waitFor({ timeout: 30_000 });
      await page.waitForTimeout(500);
      if (!(await page.getByRole('button', { name: /^Quand : .* · Sans heure$/ }).count())) report(where.current, 'sans heure', '« Quand » ne dit pas « Sans heure » pour une tâche sans heure');
      if (await page.getByRole('button', { name: /^Début, / }).count()) report(where.current, 'heure affichée', 'une heure est proposée pour une tâche « toute la journée »');
      // Lot 8 : plus d'étoile « priorité du jour » dans l'éditeur.
      if (await page.getByRole('button', { name: 'Épingler comme priorité du jour' }).count()) report(where.current, 'étoile restée', '« Épingler comme priorité du jour » encore dans l’éditeur (retiré au lot 8)');
      await page.getByRole('button', { name: 'Supprimer', exact: true }).click();
      await page.waitForTimeout(300);
      if (!(await page.getByRole('button', { name: 'Oui, supprimer' }).count())) report(where.current, 'confirmation absente', 'supprimer un bloc ne demande pas de confirmation');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/${data}-editeur-tache.png` });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
      if (!(await fiche(page).count())) report(where.current, 'fiche fermée', 'le retour sur « Supprimer ce bloc ? » a fermé la fiche en plus du panneau');
      await page.keyboard.press('Escape');
      await gotoToday(page);
    }

    // Réglages : catégories (renommer, couleur), la catégorie archivée n'y est plus.
    where.current = `${data} · petit · dark · Réglages catégories`;
    await page.goto(`${BASE}/reglages/categories`);
    await page.getByRole('button', { name: 'Modifier la catégorie Travail' }).waitFor({ timeout: 60_000 });
    if (await page.getByRole('button', { name: /^Modifier la catégorie Catégorie / }).count()) report(where.current, 'catégorie archivée', 'la catégorie archivée est listée dans Réglages');
    await page.getByRole('button', { name: 'Modifier la catégorie Travail' }).click();
    await page.waitForTimeout(400);
    if (!(await page.getByLabel('Nom de la catégorie').count()) || !(await page.getByRole('button', { name: 'Couleur #4F8EF7' }).and(page.locator('[aria-selected="true"]')).count())) report(where.current, 'éditeur de catégorie', 'nom ou couleur actuelle absents');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${data}-reglages-categories.png` });
    // Toutes archivées : « Aucune catégorie. » (fin de la passe : les données sont recréées ensuite).
    await page.getByRole('button', { name: 'Annuler', exact: true }).click();
    for (const name of ['Travail', 'Sport', 'Perso', 'TSSR']) {
      await page.getByRole('button', { name: `Modifier la catégorie ${name}` }).click();
      await page.getByRole('button', { name: 'Archiver', exact: true }).click();
      await page.waitForTimeout(700);
    }
    if (!(await page.getByText('Aucune catégorie.', { exact: true }).count())) report(where.current, 'texte absent', 'toutes archivées : « Aucune catégorie. » absent');
    await check(page, `${where.current} · aucune`);

    // Recherche : la description d'un bloc sans heure est étiquetée « Journée », pas par une heure vide.
    where.current = `${data} · petit · dark · recherche bloc sans heure`;
    await page.goto(`${BASE}/journal`);
    await openJournalSearch(page);
    await page.getByLabel(JOURNAL_SEARCH).fill('serrurier');
    await page.waitForTimeout(800);
    if (!(await page.getByText(/^Journée · .+ · description$/).count())) report(where.current, 'texte absent', '« Journée · … · description » absent des résultats de recherche');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/${data}-recherche-bloc-sans-heure.png` });
  }
  await context.close();
}

// ——— Interactions minutées (règle 9 : aussi sur appareil ralenti ×6) ———
async function timedPass(browser, slow) {
  const tag = slow ? 'ralenti ×6' : 'normal';
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const page = await context.newPage();
  const where = { current: `interactions ${tag}` };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await page.goto(`${BASE}/`);
  await waitReady(page);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  if (slow) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  }

  // a) Roues du coucher : visibles tout de suite, sans −/+ ni clavier ; la valeur touchée est choisie, minuit suit 23 h.
  where.current = `interactions ${tag} · roue d'heure`;
  await openCheckInEdit(page);
  const wheel = (v) => page.getByRole('button', { name: `Coucher, ${v}`, exact: true });
  const on = async (v) => (await wheel(v).getAttribute('aria-selected')) === 'true';
  const pick = async (v) => {
    await wheel(v).click();
    await page.waitForTimeout(500);
    if (!(await on(v))) report(where.current, 'roue sans effet', `« ${v} » touché mais pas choisi`);
  };
  if (await page.getByRole('button', { name: /15 minutes plus/ }).count()) report(where.current, 'ancien réglage', 'les − / + de l’ancien réglage d’heure sont encore là');
  await pick('heure 22');
  await pick('minutes 30');
  if (!(await on('heure 22'))) report(where.current, 'heure changée', 'choisir les minutes a changé l’heure');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/roue-heure-${slow ? 'ralenti' : 'normal'}.png` });
  await pick('heure 23');
  await pick('heure 00');
  const [y23, y00] = [await wheel('heure 23').boundingBox(), await wheel('heure 00').boundingBox()];
  if (!y23 || !y00 || Math.round(y00.y - y23.y) !== 36) report(where.current, 'minuit loin', '00 ne suit pas 23 dans la roue du coucher');
  // Cartes d'énergie : même hauteur, batteries alignées, libellé entier (« Moyenne » au petit écran).
  const cards = [];
  for (const l of ['vide', 'basse', 'moyenne', 'bonne', 'pleine'])
    cards.push(await page.getByRole('button', { name: `Énergie ${l}`, exact: true }).first().evaluate((e) => ({ h: Math.round(e.getBoundingClientRect().height), icon: Math.round(e.firstElementChild.getBoundingClientRect().top) })));
  if (new Set(cards.map((q) => q.h)).size > 1 || new Set(cards.map((q) => q.icon)).size > 1)
    report(where.current, 'cartes désalignées', `hauteurs ${cards.map((q) => q.h).join('/')}, batteries à ${cards.map((q) => q.icon).join('/')}`);

  // b) Ce matin (lot 8) : réveils et énergie choisis, « Enregistrer » garde tout (nuit et énergie ensemble).
  where.current = `interactions ${tag} · ce matin enregistré`;
  await page.getByRole('button', { name: 'Réveils : 1', exact: true }).click();
  const bonne = page.getByRole('button', { name: 'Énergie bonne', exact: true });
  await bonne.click();
  await page.waitForTimeout(300);
  if ((await bonne.getAttribute('aria-selected')) !== 'true') report(where.current, 'énergie non choisie', '« Bonne » n’est pas choisie après le toucher');
  // Toucher la carte choisie la retire ; une autre carte remplace la précédente.
  await bonne.click();
  await page.waitForTimeout(300);
  if ((await bonne.getAttribute('aria-selected')) === 'true') report(where.current, 'énergie non retirée', 'toucher « Bonne » choisie ne la retire pas');
  await page.getByRole('button', { name: 'Énergie basse', exact: true }).click();
  await bonne.click();
  await page.waitForTimeout(300);
  if ((await page.getByRole('button', { name: /^Énergie / }).evaluateAll((els) => els.filter((e) => e.getAttribute('aria-selected') === 'true').length)) !== 1)
    report(where.current, 'plusieurs énergies', 'plus d’une carte d’énergie choisie');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/ce-matin-${slow ? 'ralenti' : 'normal'}.png` });
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.waitForTimeout(1200);
  await page.reload();
  await waitReady(page);
  await openTile(page, 'Check-in');
  if (!(await page.getByText('4/5 · bonne', { exact: true }).count())) report(where.current, 'énergie perdue', '« 4/5 · bonne » absent du check-in après rechargement');
  await openCheckInEdit(page);
  if ((await page.getByRole('button', { name: 'Énergie bonne', exact: true }).getAttribute('aria-selected')) !== 'true') report(where.current, 'énergie perdue', '« Bonne » n’est plus choisie après rechargement');
  if ((await page.getByRole('button', { name: 'Réveils : 1', exact: true }).getAttribute('aria-selected')) !== 'true') report(where.current, 'réveils perdus', '« 1 » réveil n’est plus choisi après rechargement');
  if (!(await on('heure 00')) || !(await on('minutes 30'))) report(where.current, 'coucher perdu', 'le coucher relu n’est pas 00:30');
  if (!(await page.getByRole('button', { name: 'Effacer la nuit', exact: true }).count())) report(where.current, 'bouton absent', '« Effacer la nuit » absent d’une nuit notée');
  await page.getByRole('button', { name: 'Annuler', exact: true }).click();
  await page.waitForTimeout(300);
  if (await page.getByRole('button', { name: 'Enregistrer', exact: true }).count()) report(where.current, 'carte non refermée', '« Annuler » ne referme pas la carte « Ce matin »');
  if (await page.getByRole('button', { name: 'Quitter le check-in' }).count()) await closeCheckIn(page);

  // b2) Réglages : plus de questions du matin.
  where.current = `interactions ${tag} · Réglages du matin`;
  // Réglages : derrière l'icône en haut d'Aujourd'hui, avec un bouton retour.
  await page.getByRole('button', { name: 'Réglages' }).first().click();
  // Lot 14 : l'accueil est une liste ; le matin a son sous-écran.
  await page.getByRole('button', { name: /^Matin : (\d\d:\d\d|Désactivé)$/ }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: /^Matin : (\d\d:\d\d|Désactivé)$/ }).filter({ visible: true }).click();
  await page.getByText('Rappel du matin', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(500);
  if (await page.getByLabel('Nouvelle question du matin').count()) report(where.current, 'questions restées', 'les questions du matin sont encore réglables (retirées au lot 8)');
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
  // Le rappel ne s'active pas sur le web (pas de notifications) : l'étape « Nuit et énergie » est vérifiée sur la pastille
  // du check-in (données de test, ancienne étape « Énergie du matin » comprise) et par tests/logic.test.ts.
  await check(page, where.current);
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
  await page.waitForTimeout(1000);

  // c) Notes rapides : ajouter, modifier, relire après rechargement.
  where.current = `interactions ${tag} · notes rapides`;
  // Lot 12 : plus de « + Note » dans l'en-tête (trop voyant, doublon) ; on ajoute par « + Note » de « Notes du jour ».
  if (await page.getByRole('button', { name: 'Nouvelle note rapide', exact: true }).count()) report(where.current, 'bouton en trop', '« + Note » est encore dans l’en-tête');
  // « + Note » : la feuille s'ouvre, clavier sur la nouvelle note.
  await page.getByRole('button', { name: 'Écrire une note' }).click();
  await page.waitForTimeout(600);
  if (!(await page.getByLabel('Nouvelle note', { exact: true }).evaluate((e) => e === document.activeElement))) report(where.current, 'champ sans focus', '« + Note » n’a pas mis le curseur dans « Nouvelle note »');
  await page.getByLabel('Nouvelle note', { exact: true }).fill('Ressenti à chaud #test');
  await page.getByRole('button', { name: 'Ajouter la note' }).click();
  await page.waitForTimeout(800);
  // La note de la feuille (l'aperçu d'Aujourd'hui, derrière, a son propre libellé « Note de … »).
  await page.getByRole('button', { name: 'Ressenti à chaud #test', exact: true }).click();
  await page.getByLabel(/^Modifier la note de /).fill('Ressenti modifié');
  await page.getByLabel('Nouvelle note', { exact: true }).click(); // quitte le champ : enregistre
  await page.waitForTimeout(1200);
  await page.reload();
  await waitReady(page);
  // Notes repliées en bas (lot 16b) : déplier, puis toucher la note l'ouvre directement en modification.
  await page.getByRole('button', { name: /^Notes( : \d+)?$/ }).click();
  await page.waitForTimeout(400);
  const line = page.getByRole('button', { name: /^Note de \d\d:\d\d : Ressenti modifié\. Modifier$/ });
  if (!(await line.count())) report(where.current, 'aperçu des notes', '« Ressenti modifié » absent de l’aperçu des notes (ou modification perdue)');
  else {
    await line.click();
    await page.waitForTimeout(600);
    const edit = page.getByLabel(/^Modifier la note de /);
    if (!(await edit.count()) || (await edit.inputValue()) !== 'Ressenti modifié') report(where.current, 'note non ouverte', 'toucher la note de l’aperçu ne l’ouvre pas en modification');
    await check(page, `${where.current} · feuille des notes`);
    // Glisser la feuille vers le bas depuis son titre : elle se ferme.
    const head = await page.getByText('Notes du jour', { exact: true }).boundingBox();
    await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2);
    await page.mouse.down();
    const vh = page.viewportSize().height;
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2 + i * 20);
      await page.waitForTimeout(25);
      // En plein glisser, le voile sombre couvre tout l'écran (vu : bande claire en bas, sous la feuille qui descend).
      if (i === 4) {
        const veil = await page.getByLabel('Fermer', { exact: true }).last().boundingBox({ timeout: 3000 }).catch(() => null);
        if (!veil || veil.y > 1 || veil.y + veil.height < vh - 1) report(where.current, 'voile incomplet', `voile de ${veil ? Math.round(veil.y) : '?'} à ${veil ? Math.round(veil.y + veil.height) : '?'} px, écran de ${vh} px`);
      }
    }
    await page.mouse.up();
    await page.waitForTimeout(900);
    if (await page.getByLabel('Nouvelle note', { exact: true }).count()) {
      report(where.current, 'feuille non fermée', 'glisser la feuille vers le bas ne la ferme pas');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    }
  }

  // d) Bilan de la semaine tapé puis feuille fermée aussitôt : il doit être gardé.
  where.current = `interactions ${tag} · bilan de la semaine`;
  // Navigation par les onglets (comme sur le téléphone), pas par rechargement de la page.
  await page.getByRole('link', { name: 'Semaine' }).first().click();
  const good = page.getByLabel("Qu'as-tu bien fait ?");
  const openReview = async () => {
    await page.getByRole('button', { name: 'Bilan à écrire', exact: true }).filter({ visible: true }).click({ timeout: 30_000 });
    await good.first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(500); // fin de la montée de la feuille
  };
  await openReview();
  await good.first().fill('Revue tapée vite');
  await page.mouse.click(20, 20);
  await good.first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'feuille non fermée', 'toucher le voile ne ferme pas le bilan'));
  await openReview();
  if ((await good.first().inputValue()) !== 'Revue tapée vite') report(where.current, 'bilan perdu', 'le texte tapé juste avant de fermer le bilan a disparu');
  await page.mouse.click(20, 20);
  await good.first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {});

  // e) Nouveau bloc, bouton jaune de l'activité en cours, appui long, répétition (base vide, routine du matin désactivée).
  where.current = `interactions ${tag} · nouveau bloc et activité en cours`;
  await page.getByRole('link', { name: /Aujourd.hui/ }).first().click();
  await page.waitForTimeout(800);
  const expectText = async (text, what) => {
    if (!(await page.getByText(text).count())) report(where.current, 'texte absent', `${what} : « ${text} » absent`);
  };
  const linkIs = async (value, work) => {
    const row = page.getByRole('button', { name: /^Habitude ou pratique : / });
    if (!(await btn(page, `Habitude ou pratique : ${value}`).count())) report(where.current, 'habitude ou pratique', `« ${value} » attendu, lu « ${await row.getAttribute('aria-label')} »`);
    const box = page.getByRole('checkbox', { name: 'Lié au travail' });
    if (work === undefined ? await box.count() : (await box.getAttribute('aria-checked')) !== String(work)) report(where.current, 'lié au travail', work === undefined ? '« Lié au travail » proposé pour un bloc qui ne se répète pas' : '« Lié au travail » perdu');
  };
  const yellowCount = async (what) => {
    const y = await yellowButtons(page);
    if (y.length > 1) report(where.current, 'plusieurs boutons jaunes', `${what} : ${y.join(', ')}`);
    return y;
  };
  // Lot 16 : journée vide = « Rien de prévu · Planifier un bloc » en pointillés ; tâches : « + » à droite du titre (lot 51b).
  await expectText('+ Rien de prévu · Planifier un bloc', 'Journée vide');
  if (await page.getByLabel('Ajouter une tâche', { exact: true }).count()) report(where.current, 'champ en trop', '« Ajouter une tâche » visible sans avoir touché le « + » (lot 51b)');
  if (!(await page.getByRole('button', { name: 'Nouvelle tâche', exact: true }).count())) report(where.current, 'ajout rapide absent', '« + » de Tâches absent');
  for (const gone of ['SANS HORAIRE', 'Rien de prévu pour l’instant.', 'PLANNING DU JOUR'])
    if (await page.getByText(gone).count()) report(where.current, 'texte en trop', `« ${gone} » est encore affiché`);
  await page.getByRole('button', { name: 'Rien de prévu · Planifier un bloc' }).click();
  const blockName = page.getByLabel('Titre du bloc');
  await blockName.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(400);
  // Titre en grand, clavier dessus à la création.
  if (!(await blockName.evaluate((e) => e === document.activeElement))) report(where.current, 'titre sans focus', 'le titre d’un nouveau bloc n’a pas le curseur');
  await blockName.fill('Tâche éclair');
  await setUntimed(page, true);
  if (!(await page.getByRole('button', { name: /^Quand : .* · Sans heure$/ }).count())) report(where.current, 'sans heure', 'ligne « Quand » sans « Sans heure » après l’avoir choisi');
  if (await page.getByRole('button', { name: /^Rappel : / }).count()) report(where.current, 'rappel sans heure', 'ligne « Rappel » proposée pour un bloc sans heure');
  await linkIs('Aucune');
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.waitForTimeout(1200);
  const task = page.getByRole('button', { name: /^Tâche éclair, sans horaire\. Ouvrir$/ });
  if (!(await task.count())) report(where.current, 'bloc absent', '« Tâche éclair » absent des tâches');

  // Bloc répété : type RDV (rappel 30 min par défaut), lié au travail.
  await page.getByRole('button', { name: 'Ajouter un bloc' }).click();
  await blockName.waitFor({ timeout: 30_000 });
  await blockName.fill('Rdv éclair');
  await page.getByRole('button', { name: 'Type : RDV', exact: true }).click();
  if (!(await page.getByRole('button', { name: 'Rappel : 30 min avant', exact: true }).count()))
    report(where.current, 'rappel par défaut', 'type RDV : le rappel 30 min n’est pas proposé par défaut');
  if (!(await page.getByPlaceholder('Ajouter un lieu ou une description').count())) report(where.current, 'description', '« Ajouter un lieu ou une description » absent pour un RDV');
  await pickSetting(page, 'Répétition', 'Chaque jour');
  await pickSetting(page, 'Catégorie', 'Travail');
  await page.getByRole('checkbox', { name: 'Lié au travail' }).click();
  // Lot 45c : sans habitude, l'aide dit où en créer une.
  await page.getByRole('button', { name: /^Habitude ou pratique/ }).filter({ visible: true }).click();
  await expectText('Aucune habitude. Crée-la dans l’écran Habitudes.', 'du choix d’habitude d’un bloc');
  await check(page, `${where.current} · choix d’habitude`);
  await btn(page, 'Retour').click();
  await page.waitForTimeout(300);
  await linkIs('Aucune', true);
  await check(page, `${where.current} · feuille Nouveau bloc`);
  // Le bloc (10:00 – 11:00) devient l'activité en cours : l'horloge avance à 10:05, le temps de vérifier son bouton jaune.
  await page.clock.setFixedTime(new Date(new Date(MORNING).getTime() + 65 * 60_000));
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.waitForTimeout(1500);
  const rdv = page.getByRole('button', { name: /^Rdv éclair, \d\d:\d\d/ });
  if (!(await rdv.count())) report(where.current, 'bloc absent', '« Rdv éclair » absent de la journée');

  // Le seul bouton jaune est celui de l'activité en cours ; « Fait » / « Terminé » coche le bloc.
  const goRdv = page.getByRole('button', { name: /^(Fait|Terminé) : Rdv éclair$/ });
  if (!(await goRdv.count())) report(where.current, 'bouton absent', `bouton jaune de « Rdv éclair » absent (lus : ${(await yellowButtons(page)).join(', ')} ; bloc : ${await rdv.first().getAttribute('aria-label')} ; temps : ${(await page.locator('[aria-expanded]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).join(' / ')})`);
  else {
    await yellowCount('activité en cours');
    await goRdv.click();
    await page.waitForTimeout(1000);
    if (!(await page.getByRole('button', { name: /^Rdv éclair, .*, fait/ }).count())) report(where.current, 'bloc non coché', '« Fait » n’a pas coché « Rdv éclair »');
  }
  await page.clock.setFixedTime(new Date(MORNING));

  // Appui long : bloc ponctuel retiré ; relâcher ne doit pas ouvrir la fiche.
  where.current = `interactions ${tag} · appui long pour retirer`;
  await longPress(page, task);
  if (await blockName.count()) report(where.current, 'fiche ouverte à l’appui long', 'relâcher à la fin de l’appui long a ouvert la fiche du bloc');
  await closePanel(page, 'Supprimer : Tâche éclair').catch(() => report(where.current, 'menu resté ouvert', 'le bouton retour ne referme pas le menu de l’appui long'));
  if (!(await task.count())) report(where.current, 'bloc retiré', 'fermer le menu a retiré « Tâche éclair »');
  await longPress(page, task);
  await yellowCount('menu de l’appui long');
  await page.getByRole('button', { name: 'Supprimer : Tâche éclair' }).click();
  await page.waitForTimeout(1000);
  if (await task.count()) report(where.current, 'bloc non retiré', '« Tâche éclair » encore là après « Supprimer »');
  // Bloc répété : « Juste aujourd'hui », puis le lendemain « Ne plus répéter ».
  await longPress(page, rdv);
  if (await blockName.count()) report(where.current, 'fiche ouverte à l’appui long', 'relâcher à la fin de l’appui long a ouvert la fiche du bloc répété');
  await page.getByRole('button', { name: 'Supprimer : Rdv éclair' }).click();
  await check(page, `${where.current} · menu d’un bloc répété`);
  // Actions de l'appui long : jamais jaunes (lot 16 : un seul bouton jaune à l'écran).
  for (const name of ['Juste aujourd’hui : Rdv éclair', 'Ne plus répéter : Rdv éclair']) {
    const color = await page.getByRole('button', { name }).evaluate((e) => getComputedStyle(e).backgroundColor);
    if (color === 'rgb(255, 210, 63)') report(where.current, 'couleur de l’appui long', `« ${name} » est jaune (un seul bouton jaune par écran)`);
  }
  await page.getByRole('button', { name: 'Juste aujourd’hui : Rdv éclair' }).click();
  await page.waitForTimeout(1000);
  if (await rdv.count()) report(where.current, 'bloc non retiré', '« Rdv éclair » encore là après « Juste aujourd’hui »');
  await page.getByRole('button', { name: 'Jour suivant' }).click();
  await page.waitForTimeout(1200);
  if (!(await rdv.count())) report(where.current, 'répétition perdue', '« Juste aujourd’hui » a aussi retiré le bloc du lendemain');
  else {
    if ((await yellowButtons(page)).join() !== 'Ajouter une activité : Demain') report(where.current, 'bouton jaune un autre jour', `« Ajouter une activité » attendu seul sur un jour à venir, trouvé : ${(await yellowButtons(page)).join(', ')}`);
    // Éditeur pré-rempli ; une description propre à « cette occurrence » ne touche pas les autres jours.
    await rdv.click();
    await blockName.waitFor({ timeout: 30_000 });
    await page.waitForTimeout(600);
    await linkIs('Aucune', true);
    for (const name of ['Type : RDV', 'Répétition : Chaque jour', 'Catégorie : Travail', 'Rappel : 30 min avant'])
      if (!(await page.getByRole('button', { name, exact: true }).count())) report(where.current, 'réglage non repris', `ligne « ${name} » absente de la fiche du bloc répété`);
    await check(page, `${where.current} · éditeur bloc répété`);
    await page.getByLabel('Description', { exact: true }).fill('Juste ce jour-là');
    await page.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    await page.getByRole('button', { name: 'Cette occurrence' }).click();
    await page.waitForTimeout(1200);
    const descOf = async () => {
      await rdv.click();
      await blockName.waitFor({ timeout: 30_000 });
      await page.waitForTimeout(400);
      const d = page.getByLabel('Description', { exact: true });
      const v = (await d.count()) ? await d.inputValue() : '';
      await page.keyboard.press('Escape');
      await page.waitForTimeout(600);
      return v;
    };
    if ((await descOf()) !== 'Juste ce jour-là') report(where.current, 'description perdue', 'description de cette occurrence absente de sa fiche');
    await page.getByRole('button', { name: 'Jour suivant' }).click();
    await page.waitForTimeout(1200);
    if ((await descOf()) === 'Juste ce jour-là') report(where.current, 'occurrence', '« cette occurrence » a changé aussi le jour suivant');
    await page.getByRole('button', { name: 'Jour précédent' }).click();
    await page.waitForTimeout(1200);
    await longPress(page, rdv);
    await page.getByRole('button', { name: 'Supprimer : Rdv éclair' }).click();
    await page.getByRole('button', { name: 'Ne plus répéter : Rdv éclair' }).click();
    await page.waitForTimeout(1000);
    if (await rdv.count()) report(where.current, 'bloc non retiré', '« Rdv éclair » encore là après « Ne plus répéter »');
    await page.getByRole('button', { name: 'Jour suivant' }).click();
    await page.waitForTimeout(1200);
    if (await rdv.count()) report(where.current, 'répétition non arrêtée', '« Rdv éclair » revient après « Ne plus répéter »');
  }
  await page.getByRole('button', { name: "Revenir à aujourd'hui" }).click();
  await page.waitForTimeout(800);

  // e2) Tâches sans heure (lot 16b) : champ « Ajouter une tâche » sur place, appui long « Choisir un moment », dupliquer.
  where.current = `interactions ${tag} · tâches et planifier`;
  /** Ajoute une tâche sans heure par la fiche « Nouveau bloc ». */
  const addUntimed = async (title) => {
    await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
    await blockName.waitFor({ timeout: 30_000 });
    await blockName.fill(title);
    await setUntimed(page, true);
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await blockName.waitFor({ state: 'detached', timeout: 30_000 });
    await page.getByRole('button', { name: `${title}, sans horaire. Ouvrir` }).first().waitFor({ timeout: 30_000 }).catch(async (e) => {
      await page.screenshot({ path: `${OUT}/echec-${title}.png`, fullPage: true }); // pour comprendre une alerte rare
      throw e;
    });
  };
  const quick = await taskField(page);
  await quick.fill('Tâche rapide 1');
  await quick.press('Enter');
  await page.getByRole('button', { name: 'Tâche rapide 1, sans horaire. Ouvrir' }).waitFor({ timeout: 30_000 });
  if ((await quick.inputValue()) !== '') report(where.current, 'ajout rapide', 'le champ ne se vide pas après Entrée');
  if (!(await quick.evaluate((e) => e === document.activeElement))) report(where.current, 'ajout rapide', 'le clavier quitte le champ après Entrée (on ne peut pas enchaîner)');
  await quick.fill('Tâche rapide 2');
  await page.getByRole('button', { name: 'Valider la tâche', exact: true }).click();
  await page.getByRole('button', { name: 'Tâche rapide 2, sans horaire. Ouvrir' }).waitFor({ timeout: 30_000 });
  await quick.fill('   ');
  await quick.press('Enter');
  await page.waitForTimeout(600);
  if (await page.getByRole('button', { name: /^\s*, sans horaire\. Ouvrir$/ }).count()) report(where.current, 'ajout rapide', 'un titre vide crée une tâche');
  await quick.fill('');
  await quick.focus();
  {
    // Ordre de la page : les activités du jour, puis Tâches sur toute la largeur (lot 45a3), puis Notes.
    const box = async (loc) => (await loc.filter({ visible: true }).first().boundingBox()) ?? { x: 0, y: 0, width: 0 };
    const [day, tasks, field, notes] = [await box(page.getByRole('button', { name: /^Journal, 21:00/ })), await box(page.getByText('Tâches', { exact: true })), await box(quick), await box(page.getByRole('button', { name: 'Écrire une note' }))];
    if (!(day.y < tasks.y && tasks.y < notes.y)) report(where.current, 'ordre de la page', `hauteurs : ${[day, tasks, notes].map((x) => Math.round(x.y)).join(' / ')} (Journal, puis Tâches, puis Notes)`);
    const wide = page.viewportSize().width;
    if (field.width < wide * 0.7) report(where.current, 'largeur des tâches', `« Ajouter une tâche » : ${Math.round(field.width)} px sur ${wide} (toute la largeur attendue)`);
  }
  await check(page, `${where.current} · ajout rapide`);
  // Lot 51b : quitté vide, le champ disparaît ; quitté avec un texte, il reste.
  await quick.fill('Brouillon');
  await quick.blur();
  await page.waitForTimeout(500);
  if ((await quick.count()) !== 1) report(where.current, 'texte perdu', 'le champ quitté avec un texte a disparu');
  await quick.fill('');
  await quick.focus();
  await quick.blur();
  await quick.waitFor({ state: 'detached', timeout: 5_000 }).catch(() => report(where.current, 'champ resté', '« Ajouter une tâche » vide et quitté reste affiché'));
  // Appui long : « Choisir un moment » apparaît, et le relâcher n'ouvre pas l'éditeur.
  const t1 = page.getByRole('button', { name: 'Tâche rapide 1, sans horaire. Ouvrir' });
  await longPress(page, t1);
  if (await blockName.count()) report(where.current, 'éditeur ouvert au relâcher', 'l’appui long a aussi ouvert l’éditeur');
  const plan = page.getByRole('button', { name: 'Choisir un moment : Tâche rapide 1', exact: true });
  if (!(await plan.count())) report(where.current, 'menu absent', '« Choisir un moment » absent après un appui long');
  else {
    await check(page, `${where.current} · menu appui long`);
    await plan.click();
    await blockName.waitFor({ timeout: 30_000 });
    await page.waitForTimeout(500);
    if (await page.getByRole('button', { name: /^Quand : .* · Sans heure$/ }).count()) report(where.current, 'planifier sans heure', '« Choisir un moment » ouvre l’éditeur sans heure');
    await page.getByRole('button', { name: 'Enregistrer les modifications' }).click();
    await page.waitForTimeout(1200);
    if (!(await page.getByRole('button', { name: /^Tâche rapide 1, \d\d:\d\d/ }).count())) report(where.current, 'tâche non planifiée', '« Tâche rapide 1 » n’est pas passée dans un temps, à une heure');
  }
  // Dupliquer : la copie s'ouvre dans l'éditeur, puis existe en double.
  await page.getByRole('button', { name: 'Tâche rapide 2, sans horaire. Ouvrir' }).click();
  await blockName.waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Dupliquer', exact: true }).click();
  await page.waitForTimeout(1500);
  if ((await blockName.count()) && (await blockName.inputValue()) !== 'Tâche rapide 2') report(where.current, 'copie non ouverte', 'la copie ne s’ouvre pas dans l’éditeur');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  if ((await page.getByRole('button', { name: 'Tâche rapide 2, sans horaire. Ouvrir' }).count()) !== 2) report(where.current, 'copie absente', '« Dupliquer » n’a pas créé de copie');
  // Une tâche faite se replie dans « N faite(s) » ; elle revient en la dépliant.
  await page.getByRole('checkbox', { name: 'Marquer Tâche rapide 2 comme fait' }).first().click();
  await page.waitForTimeout(1000);
  if ((await page.getByRole('button', { name: 'Tâche rapide 2, sans horaire. Ouvrir' }).count()) !== 1) report(where.current, 'tâche faite visible', 'une tâche faite reste dans la liste au lieu d’être repliée');
  await page.getByRole('button', { name: '1 faite', exact: true }).click();
  await page.waitForTimeout(400);
  if ((await page.getByRole('button', { name: 'Tâche rapide 2, sans horaire. Ouvrir' }).count()) !== 2) report(where.current, 'tâches faites', '« 1 faite » déplié ne montre pas la tâche faite');
  // Sur un autre jour, le champ ajoute la tâche au jour affiché (pas à aujourd'hui).
  await page.getByRole('button', { name: 'Jour suivant' }).click();
  await page.waitForTimeout(1200);
  await (await taskField(page)).fill('Tâche de demain');
  await quick.press('Enter');
  await page.getByRole('button', { name: 'Tâche de demain, sans horaire. Ouvrir' }).waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: "Revenir à aujourd'hui" }).click();
  await page.waitForTimeout(1200);
  if (await page.getByRole('button', { name: 'Tâche de demain, sans horaire. Ouvrir' }).count()) report(where.current, 'mauvais jour', '« Tâche de demain » ajoutée sur un autre jour apparaît aujourd’hui');
  // Beaucoup de tâches : toutes restent visibles, l'écran défile (jamais un compteur à la place).
  for (let n = 3; n <= 14; n++) await addUntimed(`Tâche rapide ${n}`);
  if ((await page.getByRole('button', { name: /^Tâche rapide \d+, sans horaire\. Ouvrir$/ }).count()) < 13) report(where.current, 'tâches cachées', `${await page.getByRole('button', { name: /^Tâche rapide \d+, sans horaire\. Ouvrir$/ }).count()} tâche(s) affichée(s) sur 13 pas faites`);

  // f) À 21:30, journal pas écrit : il est l'activité en cours du Soir ; « Écrire » le déplie sous son rond.
  where.current = `interactions ${tag} · journal du soir à 21:30`;
  await page.clock.setFixedTime(new Date(NIGHT));
  await gotoToday(page);
  const write = page.getByRole('button', { name: 'Écrire : Journal' });
  if (!(await write.count())) report(where.current, 'bouton absent', `« Écrire » absent à 21:30 (boutons jaunes : ${(await yellowButtons(page)).join(', ')})`);
  else {
    await yellowCount('soir');
    await write.click();
    await page.waitForTimeout(800);
    const field = page.getByLabel('Ce soir : note', { exact: true });
    if (!(await field.count())) report(where.current, 'journal absent', '« Écrire » n’a pas ouvert le journal du soir');
    else {
      if (await field.evaluate((e) => e === document.activeElement)) report(where.current, 'clavier ouvert seul', 'le journal s’ouvre avec le curseur dans la note');
      if (await page.getByText('Ta priorité de ce matin').count()) report(where.current, 'priorité affichée', 'le soir rappelle une priorité (retirée au lot 9)');
      const save = page.getByRole('button', { name: 'Enregistrer ce soir', exact: true });
      if (!(await save.isDisabled())) report(where.current, 'enregistrer actif', '« Enregistrer » actif sans humeur');
      if ((await yellowButtons(page)).length) report(where.current, 'bouton jaune', '« Enregistrer » jaune sans humeur choisie');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/journal-du-soir-${slow ? 'ralenti' : 'normal'}.png` });
      // Humeur au toucher : retirée en la touchant de nouveau, remplacée par une autre.
      const bien = page.getByRole('button', { name: 'Humeur bien', exact: true });
      await bien.click();
      await bien.click();
      await page.waitForTimeout(300);
      if ((await bien.getAttribute('aria-selected')) === 'true') report(where.current, 'humeur non retirée', 'toucher « Bien » choisie ne la retire pas');
      await page.getByRole('button', { name: 'Humeur bof', exact: true }).click();
      await bien.click();
      await page.waitForTimeout(300);
      if ((await page.getByRole('button', { name: /^Humeur / }).evaluateAll((els) => els.filter((e) => e.getAttribute('aria-selected') === 'true').length)) !== 1)
        report(where.current, 'plusieurs humeurs', 'plus d’une humeur choisie');
      if ((await yellowCount('journal, humeur choisie')).join() !== 'Enregistrer ce soir') report(where.current, 'enregistrer gris', '« Enregistrer » n’est pas devenu jaune une fois l’humeur choisie');
      await field.fill('Soirée calme #mal-de-tête');
      await save.click();
      await page.waitForTimeout(1500);
      // Le journal se referme, et le ciel dit que la journée est finie.
      if (await field.count()) report(where.current, 'journal resté ouvert', 'le journal ne se referme pas une fois l’humeur enregistrée');
      if (!(await page.getByRole('heading', { name: 'Bonne nuit' }).count())) report(where.current, 'fin de journée', '« Bonne nuit » absent une fois le journal écrit');
      // Enregistré : une ligne de résumé, gardée après rechargement.
      where.current = `interactions ${tag} · ce soir enregistré`;
      await page.reload();
      await waitReady(page);
      await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 60_000 });
      if (!(await page.getByRole('button', { name: /^Journal, 21:00, fait$/ }).count())) report(where.current, 'ligne du soir', 'la ligne « Journal » n’est pas marquée faite');
      await openTile(page, 'Journal');
      // Rouvert : humeur choisie et note relue ; « Quitter » ne change pas l'humeur enregistrée.
      const kept = async (when) => {
        await bien.waitFor({ timeout: 15_000 });
        if ((await bien.getAttribute('aria-selected')) !== 'true') report(where.current, 'humeur perdue', `« Bien » n’est plus choisie ${when}`);
        if ((await field.inputValue().catch(() => '')) !== 'Soirée calme #mal-de-tête') report(where.current, 'note perdue', `la note du soir n’est pas relue ${when}`);
      };
      await kept('après rechargement');
      await check(page, where.current);
      await page.getByRole('button', { name: 'Humeur super', exact: true }).click();
      await closeJournal(page);
      await openTile(page, 'Journal');
      await kept('après « Quitter »');
      await closeJournal(page);
    }
  }

  await check(page, `interactions ${tag} · écran final`);
  await context.close();
}

/** Texte attendu à l'écran (texte exact, ou expression régulière). */
async function expectText(page, where, text, what) {
  const loc = typeof text === 'string' ? page.getByText(text, { exact: true }) : page.getByText(text);
  if (!(await loc.count())) report(where.current, 'texte absent', `« ${text} » absent ${what}`);
}

/**
 * Écran Méditation (ouvert par Volt) : temps restant, Inspire / Expire, pause figée, fin, « Terminer ».
 * L'heure de la page est avancée à la main : c'est aussi la reprise après un passage en arrière-plan.
 */
async function meditationChecks(page, where) {
  const t0 = await page.evaluate(() => Date.now()); // heure à laquelle la méditation a été lancée
  const at = async (sec) => {
    await page.clock.setFixedTime(new Date(t0 + sec * 1000));
    await page.waitForTimeout(600);
  };
  where.current = 'Méditation · en cours';
  await at(0);
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 });
  await expectText(page, where, '10:00', 'au début du minuteur');
  await expectText(page, where, 'Inspire', 'au début');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/meditation-en-cours.png` });
  await at(5);
  await expectText(page, where, '09:55', 'après 5 s');
  await expectText(page, where, 'Expire', 'après 4 s');

  where.current = 'Méditation · pause';
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  await at(65); // une minute plus tard : le temps ne bouge pas en pause
  await expectText(page, where, '09:55', 'en pause, une minute plus tard');
  await expectText(page, where, 'En pause', 'en pause');
  if (!(await page.getByRole('button', { name: 'Reprendre' }).count())) report(where.current, 'bouton absent', '« Reprendre » absent en pause');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/meditation-pause.png` });

  where.current = 'Méditation · fin';
  await page.getByRole('button', { name: 'Reprendre' }).click();
  await at(65 + 300);
  await expectText(page, where, '04:55', 'reprise après la pause (5 min plus tard)');
  await at(65 + 700);
  await expectText(page, where, '00:00', 'à la fin');
  await expectText(page, where, 'Terminé', 'à la fin');
  if (await page.getByRole('button', { name: 'Mettre en pause' }).count()) report(where.current, 'bouton en trop', '« Mettre en pause » reste affiché une fois le minuteur fini');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/meditation-fin.png` });
  await page.getByRole('button', { name: 'Terminer' }).click();
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(700);
  where.current = 'Aujourd’hui · routine du matin';
}

/**
 * Étape de la routine avec un préréglage (Stretching 8 × 45 s) : décompte, intervalle en cours et suivant,
 * pause figée, « Passer » jusqu'au dernier, « Arrêter », puis « Enregistrer » coche l'étape.
 */
async function morningIntervalsChecks(page, where) {
  const base = await page.evaluate(() => Date.now());
  const at = async (sec) => {
    await page.clock.setFixedTime(new Date(base + sec * 1000));
    await page.waitForTimeout(600);
  };
  where.current = 'Intervalles · routine du matin';
  await page.getByText('PRÊT ?').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« PRÊT ? » absent au départ'));
  await expectText(page, where, /^D’abord : /, 'pendant le décompte');
  await check(page, `${where.current} · décompte`);
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 });
  await expectText(page, where, '0:45', 'au début');
  await expectText(page, where, /Intervalle 1 sur 8/, 'au début');
  await expectText(page, where, /^Ensuite : .+ · 45 s$/, 'au début');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/intervalles-routine.png` });
  await at(10);
  await expectText(page, where, '0:35', 'après 10 s');
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  await at(80);
  await expectText(page, where, '0:35', 'en pause, 70 s plus tard');
  await page.getByRole('button', { name: 'Reprendre' }).click();
  const next = page.getByRole('button', { name: 'Passer à l’intervalle suivant' });
  for (let n = 0; n < 7; n++) await next.click();
  await page.waitForTimeout(400);
  await expectText(page, where, /Intervalle 8 sur 8/, 'au dernier intervalle');
  await expectText(page, where, 'Ensuite : fin', 'au dernier intervalle');
  await page.getByRole('button', { name: 'Arrêter' }).click();
  await expectText(page, where, 'Séquence arrêtée', 'après « Arrêter »');
  await check(page, `${where.current} · arrêté`);
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(700);
  where.current = 'Aujourd’hui · routine du matin';
}

// ——— Séance : série, repos, durée, reprise, fin ; programmes dans Réglages ; lien dans Nouveau bloc ———
async function sessionPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Séance · chargement' };
  watchConsole(page, where);
  const t0 = new Date(MORNING).getTime();
  // S5 : une série validée moins de 2 s après la précédente demande confirmation. L'horloge étant arrêtée, chaque
  // « Valider la série » décale toute la suite de 3 s (les durées vérifiées, relatives, ne changent pas).
  let shift = 0;
  let cur = 0;
  const at = async (sec) => {
    cur = sec;
    await page.clock.setFixedTime(new Date(t0 + (sec + shift) * 1000));
    await page.waitForTimeout(700);
  };
  await at(0);
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  const has = (text, what) => expectText(page, where, text, what);
  const number = (name, value, what) => numberIs(page, where, name, value, what);
  const validate = page.getByRole('button', { name: 'Valider la série' });
  const tap = async () => {
    shift += 3;
    await page.clock.setFixedTime(new Date(t0 + (cur + shift) * 1000));
    await validate.click();
  };
  const skip = page.getByRole('button', { name: 'Passer le repos' });
  const openBlock = async (title, button) => {
    await gotoToday(page);
    const row = page.getByRole('button', { name: new RegExp(`^${title}, sans horaire\\. Ouvrir$`) });
    // Lot 16b : une tâche faite est repliée dans « N faite(s) ».
    if (!(await row.count())) await page.getByRole('button', { name: /^\d+ faites?$/ }).click().catch(() => {});
    await row.click();
    await page.getByRole('button', { name: button }).waitFor({ timeout: 30_000 }).catch(async (e) => {
      await page.screenshot({ path: `${OUT}/echec-${title}.png` });
      throw e;
    });
  };

  // a) Fiche du bloc, puis série : nom, points, répétitions pré-remplies, − / +, « Ensuite ».
  where.current = 'Séance · fiche du bloc';
  await openBlock('Séance haut du corps', 'Commencer la séance');
  await has(/Modèle : Haut du corps/, 'de la fiche du bloc');
  // Fiche du bloc Séance : les exercices du modèle sont listés avant de commencer.
  for (const t of ['Pompes', 'Gainage', 'Tractions', '3 exercices · 10 séries', '4 × 15 · repos 1 min 30']) await has(t, 'dans la fiche de la séance (exercices)');
  await page.waitForTimeout(500); // la feuille finit de monter
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/feuille-seance.png` });
  // « Modifier le bloc » : la fiche laisse place à l'éditeur du bloc.
  where.current = 'Séance · fiche → modifier le bloc';
  await page.getByRole('button', { name: 'Modifier le bloc' }).click();
  await fiche(page).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'éditeur absent', '« Modifier le bloc » n’ouvre pas l’éditeur du bloc'));
  if (await page.getByRole('button', { name: 'Commencer la séance' }).count()) report(where.current, 'fiche restée ouverte', 'la fiche de la séance reste affichée derrière l’éditeur');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  // Lot 7 : séance sans heure (comme une séance importée sans heure) : « Choisir l'heure » ouvre l'éditeur du
  // même bloc avec une heure (plus besoin d'en recréer un, d'où le doublon). Fermé sans enregistrer : la séance
  // reste sans heure pour la suite du contrôle (la sauvegarde est vérifiée dans tests/db.test.ts).
  where.current = 'Séance · choisir l’heure';
  await openBlock('Séance haut du corps', 'Choisir l’heure');
  await page.getByRole('button', { name: 'Choisir l’heure' }).click();
  await fiche(page).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'éditeur absent', '« Choisir l’heure » n’ouvre pas l’éditeur du bloc'));
  await page.waitForTimeout(500);
  if (await page.getByRole('button', { name: /^Quand : .* · Sans heure$/ }).count()) report(where.current, 'choisir l’heure sans heure', '« Choisir l’heure » ouvre l’éditeur sans heure');
  // Lot 15 : une séance liée à un modèle montre la carte du modèle à la place du titre.
  if (!(await btn(page, 'Modèle : Haut du corps').count())) report(where.current, 'autre bloc', '« Choisir l’heure » n’ouvre pas le bloc de la séance (carte « Modèle : Haut du corps » absente)');
  if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'titre en double', 'séance liée à un modèle : le champ titre est encore affiché');
  await check(page, where.current);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  where.current = 'Séance · fiche du bloc';
  await openBlock('Séance haut du corps', 'Commencer la séance');
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await validate.waitFor({ timeout: 30_000 });
  where.current = 'Séance · série';
  for (const t of ['Pompes', 'Exercice 1 sur 3, série 1 sur 4', 'kg de lest', /^Ensuite\s+Gainage$/]) await has(t, 'en série');
  await number('Répétitions', '15', 'en série');
  // Liste des exercices pendant la séance (« Ensuite ») : l'exercice en cours est marqué.
  where.current = 'Séance · liste des exercices';
  await btn(page, 'Ensuite : Gainage. Changer d’exercice').click();
  await page.getByLabel('Pompes, en cours, 0 sur 4', { exact: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'repère absent', 'Pompes n’est pas marqué « en cours » dans la liste'));
  await page.getByLabel(/^Passer à Tractions, 3 × 8/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'repère absent', 'Tractions absent de la liste des exercices'));
  await page.waitForTimeout(500); // la feuille finit de monter
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/feuille-seance-liste.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  where.current = 'Séance · série';
  await page.getByRole('button', { name: 'Une répétition de plus' }).click();
  await number('Répétitions', '16', 'après +');
  await page.getByRole('button', { name: 'Une répétition de moins' }).click();
  await page.getByRole('button', { name: 'Une répétition de moins' }).click();
  await number('Répétitions', '14', 'après − −');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-serie.png` });

  // Lot 58a : au repos, la série notée se corrige sans arrêter le chrono. « Supprimer » (seule série notée) arrête le
  // repos et ramène la série avec ses valeurs ; la séance redevient « prévue ».
  where.current = 'Séance · corriger la série';
  const noted = page.getByRole('button', { name: /^Corriger la série 1 de Pompes, / }).filter({ visible: true });
  if (await noted.count()) report(where.current, 'ligne en trop', 'la correction est affichée hors du repos');
  await tap();
  await btn(page, 'Corriger la série 1 de Pompes, 14 reps').click({ timeout: 30_000 });
  await page.getByText('Série 1, pompes', { exact: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', '« Série 1, pompes » absent en titre de la correction'));
  if (await btn(page, 'Corriger').isEnabled()) report(where.current, 'bouton actif', '« Corriger » est jaune sans changement');
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/feuille-seance-corriger.png` });
  await btn(page, 'Une répétition de moins').click();
  await btn(page, 'Corriger').click();
  await btn(page, 'Corriger la série 1 de Pompes, 13 reps').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'correction perdue', 'la ligne du repos ne montre pas « 13 reps »'));
  await skip.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'repos arrêté', 'corriger une série arrête le repos'));
  await noted.click();
  await btn(page, 'Supprimer cette série').click();
  await validate.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'série absente', '« Valider la série » ne revient pas après « Supprimer cette série »'));
  await has(/série 1 sur 4$/, 'après la suppression');
  await number('Répétitions', '13', 'après la suppression (valeur notée)');
  await page.getByRole('button', { name: 'Retour' }).click();
  await openBlock('Séance haut du corps', 'Commencer la séance').catch(() => report(where.current, 'séance commencée', 'après la suppression de la seule série notée, la séance n’est pas revenue à « Commencer la séance »'));
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Une répétition de moins' }).click();
  await number('Répétitions', '14', 'après « Commencer » de nouveau');

  // b) Repos : chrono qui décompte depuis l'heure de fin, reprise après arrière-plan, +15 s, Passer.
  where.current = 'Séance · repos';
  // « Alarmes et rappels » refusée (simulée sur le web) : le lien qui la demande s'affiche pendant le repos.
  await page.evaluate(() => localStorage.setItem('aube-alarmes-refusees', '1'));
  await tap();
  await page.getByText('Repos', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  // La prochaine série suit la relecture de la série enregistrée, un peu après l'affichage du repos : on l'attend
  // (alerte instable vue au lot P2b quand le texte était cherché aussitôt).
  await page.getByText('Série 2 sur 4, pompes', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => {});
  for (const t of ['1:30', 'Série 2 sur 4, pompes', '+15 s', 'Passer']) await has(t, 'en repos');
  const alarmLink = page.getByText('Bip à l’heure même en veille : autoriser les alarmes', { exact: true }).filter({ visible: true });
  await alarmLink.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', 'lien « autoriser les alarmes » absent, autorisation refusée'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-repos.png` });
  await alarmLink.click();
  await page.waitForTimeout(400);
  if (await alarmLink.count()) report(where.current, 'lien resté', '« autoriser les alarmes » encore affiché une fois l’autorisation donnée');
  await at(43); // l'appli « revient » 43 s plus tard : le temps restant est recalculé
  await has('0:47', 'après 43 s de repos');
  await page.getByRole('button', { name: 'Ajouter 15 secondes de repos' }).click();
  await page.waitForTimeout(400);
  await has('1:02', 'après « +15 s »');
  await skip.click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 2 sur 4$/, 'après « Passer »');
  await number('Répétitions', '15', 'après « Passer » (objectif pré-rempli)');
  // Repos laissé jusqu'au bout sous les yeux (fin vue à la seconde près) : l'écran revient tout seul à la série suivante.
  await tap();
  await page.getByText('Repos', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await at(43 + 91);
  await page.waitForTimeout(600);
  if (await page.getByText('Repos', { exact: true }).filter({ visible: true }).count()) report(where.current, 'repos sans fin', 'le repos reste affiché une fois le chrono à 0');
  await has(/série 3 sur 4$/, 'après un repos laissé jusqu’au bout');

  // c) Reprise : quitter puis revenir reprend à la série suivante (séries déjà notées), repos compris (bug : le
  // chrono disparaissait en quittant l'écran et la série suivante passait toute seule).
  where.current = 'Séance · reprise';
  const seen = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
  const reopen = async () => {
    await page.getByRole('button', { name: 'Retour' }).click();
    await openBlock('Séance haut du corps', 'Reprendre la séance');
    await page.getByRole('button', { name: 'Reprendre la séance' }).click();
  };
  await tap(); // série 3 validée : repos avant la série 4
  await page.getByText('Repos', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await at(cur + 20);
  await reopen();
  await seen('Repos').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'repos perdu', 'le chrono de repos a disparu au retour sur la séance'));
  for (const t of ['1:10', 'Série 4 sur 4, pompes']) if (!(await seen(t).count())) report(where.current, 'texte absent', `« ${t} » absent au retour pendant le repos`);
  // Repos fini pendant qu'on était ailleurs : « Repos terminé », sans passer tout seul à la série suivante.
  await page.getByRole('button', { name: 'Retour' }).click();
  await at(343); // repos fini depuis longtemps ; même heure qu'avant ce scénario pour la suite du contrôle
  await openBlock('Séance haut du corps', 'Reprendre la séance');
  await page.getByRole('button', { name: 'Reprendre la séance' }).click();
  where.current = 'Séance · repos terminé';
  await seen('Repos terminé').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Repos terminé » absent au retour après la fin du repos'));
  if (await validate.count()) report(where.current, 'série passée seule', '« Valider la série » affiché alors que le repos fini n’a pas été confirmé');
  if (!(await seen('Série 4 sur 4, pompes').count())) report(where.current, 'texte absent', '« Série 4 sur 4, pompes » absent après le repos');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-repos-termine.png` });
  await page.getByRole('button', { name: 'Fin du repos : passer à la série suivante' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 4 sur 4$/, 'après « Série suivante »');
  // Revenir encore : le repos confirmé ne réapparaît pas.
  where.current = 'Séance · reprise';
  await reopen();
  await validate.waitFor({ timeout: 30_000 });
  if (await seen('Repos terminé').count()) report(where.current, 'repos revenu', '« Repos terminé » réaffiché après « Série suivante »');
  await has(/série 4 sur 4$/, 'à la reprise');

  // d) Exercice en durée : en secondes, pas de 5 s.
  await tap();
  await skip.click();
  where.current = 'Séance · durée';
  await page.getByText('Gainage', { exact: true }).waitFor({ timeout: 30_000 });
  for (const t of ['Exercice 2 sur 3, série 1 sur 3', /^Ensuite\s+Tractions$/]) await has(t, 'sur l’exercice en durée');
  await number('Secondes', '45', 'sur l’exercice en durée');
  await page.getByRole('button', { name: '5 secondes de plus' }).click();
  await number('Secondes', '50', 'après « 5 secondes de plus »');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-duree.png` });

  // e) Jusqu'au bout : « Dernier exercice », puis récapitulatif ; le bloc est coché.
  where.current = 'Séance · fin';
  let lastSeen = false;
  for (let i = 0; i < 12 && (await validate.count()); i++) {
    if (await page.getByText('Dernier exercice', { exact: true }).count()) lastSeen = true;
    await tap();
    await page.waitForTimeout(500);
    if (await skip.count()) await skip.click();
    await page.waitForTimeout(300);
  }
  if (!lastSeen) report(where.current, 'texte absent', '« Dernier exercice » jamais affiché');
  await page.getByText('Séance finie', { exact: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Séance finie » absent'));
  // S2 : durée et nombre de séries (le détail des séries est dans la carte du jour), ressenti, note pour la prochaine fois.
  await has(/, faite$/, 'en fin de séance');
  await has(/, 10 séries$/, 'en fin de séance');
  const NOTE = 'Forme au rowing · Ajouter des dips — 2 séries en plus';
  const nextField = page.getByLabel('Bien dormi ? Mal quelque part ?', { exact: true }).filter({ visible: true });
  await btn(page, 'Écrire une note de séance').click();
  await nextField.fill(NOTE);
  await btn(page, 'Enregistrer').click();
  await btn(page, `Note de séance : ${NOTE}`).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'note absente', 'la note enregistrée n’est pas affichée'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-fin.png` });
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await page.getByRole('button', { name: 'Écrire une note' }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'retour absent', '« Terminer » ne revient pas à Aujourd’hui (d’où la séance a été ouverte)'));
  await openBlock('Séance haut du corps', 'Voir la séance'); // bouton « Voir » : le bloc est coché
  await page.keyboard.press('Escape');

  // S2 : la note revient à l'ouverture de la prochaine séance du même modèle (Séance du soir = Haut du corps) ; elle ne se
  // recopie plus à la fin de celle-ci (lot 58d).
  where.current = 'Séance · note pour la prochaine fois';
  await page.goto(`${BASE}/seances`);
  await page.getByRole('button', { name: 'Commencer Séance du soir' }).waitFor({ timeout: 30_000 });
  await check(page, where.current);
  await page.getByRole('button', { name: 'Commencer Séance du soir' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/^Note de la dernière fois : .*Forme au rowing · Ajouter des dips — 2 séries en plus$/, 'à l’ouverture de la séance suivante du même modèle');
  for (let i = 0; i < 12 && (await validate.count()); i++) {
    await tap();
    await page.waitForTimeout(400);
    if (await skip.count()) await skip.click();
    await page.waitForTimeout(250);
  }
  await page.getByText('Séance finie', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Séance finie » absent (Séance du soir)'));
  await btn(page, 'Écrire une note de séance').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'note recopiée', 'la note de la dernière fois est recopiée dans la nouvelle séance'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-fin-sans-note.png` });
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/seances`);
  await page.getByRole('button', { name: 'Modifier la séance faite Séance du soir' }).filter({ visible: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'séance non faite', 'la Séance du soir n’est pas « faite » après « Terminer »'));

  // f) Programme extrême : nom très long, 20 séries (points), sans repos entre les séries.
  where.current = 'Séance · programme extrême';
  await openBlock('Séance extrême', 'Commencer la séance');
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 1 sur 20$/, 'sur le programme extrême');
  await number('Répétitions', '9999', 'sur le programme extrême');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-extreme.png` });
  await tap();
  await page.waitForTimeout(600);
  if (await skip.count()) report(where.current, 'repos en trop', 'un repos s’affiche alors que le programme n’en a pas');
  await has(/série 2 sur 20$/, 'après une série sans repos');

  // g) Modèle « Course et force » : charge et note, saisie au clavier (erreur), distance et allure, intervalles, fin et ressenti.
  where.current = 'Séance · charge';
  await openBlock('Séance course et force', 'Commencer la séance');
  await has(/Modèle : Course et force/, 'de la fiche du bloc');
  for (const t of ['Dos droit', '2 × 8 à 60 kg · repos 1 min']) await has(t, 'dans la fiche de la séance (charge, repos, note)');
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  await validate.waitFor({ timeout: 30_000 });
  for (const t of ['Exercice 1 sur 3, série 1 sur 2', 'Dos droit']) await has(t, 'en série (note de l’exercice)');
  await number('Répétitions', '8', 'pré-remplies');
  // Lot 20 : la charge de la même série à la dernière « Course et force » (70 kg, données de test) remplace celle du
  // modèle (60 kg), et la ligne grise rappelle ce qui a été fait.
  await number('Kilos', '70', 'charge reprise de la dernière séance du même nom');
  await has('Dernière fois : 8 à 70 kg', 'en série (dernière séance du même nom)');
  await page.getByRole('button', { name: '2,5 kg de plus' }).click();
  await number('Kilos', '72,5', 'après « +2,5 kg »');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-charge.png` });
  await tap();
  await page.getByText('Repos', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await has('1:00', 'en repos (60 s)');
  await page.getByRole('button', { name: 'Retirer 15 secondes de repos' }).click();
  await page.waitForTimeout(400);
  await has('0:45', 'après « −15 s »');
  await skip.click();
  await validate.waitFor({ timeout: 30_000 });
  // Lot 20 : la charge réglée à la série 1 reste à la série 2 (elle repartait à celle du modèle et la série était notée sans).
  await number('Kilos', '72,5', 'à la série 2 (charge de la série 1 gardée)');
  if (await page.getByText(/^Dernière fois/).filter({ visible: true }).count()) report(where.current, 'texte en trop', '« Dernière fois » pour une série qui n’existait pas la dernière fois');

  where.current = 'Séance · saisie au clavier';
  await has('Pas fait la dernière fois', 'à une série de plus que la dernière fois');
  // Sur place : une saisie illisible s'efface en quittant le champ, la valeur d'avant reste.
  await page.getByLabel('Répétitions', { exact: true }).fill('7');
  await page.getByLabel('Kilos', { exact: true }).fill('abc');
  await page.getByLabel('Kilos', { exact: true }).blur();
  await number('Kilos', '72,5', 'après une charge illisible');
  await page.getByLabel('Kilos', { exact: true }).fill('62,5');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-saisie-clavier.png` });
  await number('Répétitions', '7', 'après la saisie au clavier');
  await tap();
  await page.waitForTimeout(600);
  if (await skip.count()) await skip.click();

  where.current = 'Séance · distance';
  await validate.waitFor({ timeout: 30_000 });
  await has('Footing', 'au 2e exercice');
  await number('Distance en km', '5', 'pré-remplie');
  await number('Temps en minutes', '', '(jamais prérempli)');
  await page.getByLabel('Distance en km', { exact: true }).fill('5,25');
  await page.getByLabel('Temps en minutes', { exact: true }).fill('27,18'); // le clavier des nombres n'a pas de « : »
  await page.getByLabel('Temps en minutes', { exact: true }).blur();
  await number('Temps en minutes', '27:18', 'une fois le champ quitté');
  await has(/Allure 5:12 \/km/, 'après la saisie du temps');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-distance.png` });
  await tap();

  where.current = 'Intervalles · décompte';
  const launch = page.getByRole('button', { name: 'Lancer les intervalles' });
  await launch.waitFor({ timeout: 30_000 });
  await has('Fractionné', 'au 3e exercice');
  await launch.click();
  await page.getByText('PRÊT ?').waitFor({ timeout: 30_000 });
  await has('D’abord : Échauffement', 'pendant le décompte');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/intervalles-decompte.png` });
  where.current = 'Intervalles · en cours';
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 });
  for (const t of ['Échauffement', '1:00', 'Ensuite : Effort · 20 s']) await has(t, 'au début');
  await has(/Intervalle 1 sur 6/, 'au début');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/intervalles-en-cours.png` });
  await at(353); // 10 s plus tard (le temps est recalculé depuis l'heure de fin)
  await has('0:50', 'après 10 s');
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  await at(423);
  await has('0:50', 'en pause, 70 s plus tard');
  await has('EN PAUSE', 'en pause');
  await check(page, `${where.current} · pause`);
  await page.getByRole('button', { name: 'Reprendre' }).click();
  const next = page.getByRole('button', { name: 'Passer à l’intervalle suivant' });
  await next.click();
  await page.waitForTimeout(400);
  await has('Effort', 'après « Passer »');
  await has('0:20', 'après « Passer »');
  await has(/1\/2 · Intervalle 2 sur 6/, 'après « Passer » (tour 1 sur 2)');
  for (let n = 0; n < 4; n++) await next.click();
  await page.waitForTimeout(400);
  await has('Retour au calme', 'au dernier intervalle');
  await has('Ensuite : fin', 'au dernier intervalle');
  await page.getByRole('button', { name: 'Arrêter' }).click();
  where.current = 'Intervalles · arrêté';
  await has('Séquence arrêtée', 'après « Arrêter »');
  await has(/Temps fait/, 'après « Arrêter »');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/intervalles-arrete.png` });
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();

  where.current = 'Séance · fin et ressenti';
  await page.getByText('Séance finie', { exact: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Séance finie » absent après les intervalles'));
  // Seulement un texte visible : l'écran précédent reste caché derrière dans la pile (règle des repères visibles).
  await page.getByText(/^\d+ (min|h)\b.*, \d+ séries?$/).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', '« durée, séries » absent en fin de séance'));
  await feel(page, 7);
  if ((await felt(page)) !== '7 sur 10') report(where.current, 'ressenti non noté', `ressenti à « ${await felt(page)} » après un toucher sur 7`);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seance-fin-ressenti.png` });
  // Le détail des séries a quitté la fin de séance : il est dans la carte de l'Historique (charges, distance et temps).
  await page.goto(`${BASE}/historique`);
  await page.getByRole('button', { name: /^mer\. 25 nov\., Séance course et force/ }).filter({ visible: true }).first().click({ timeout: 30_000 });
  await has(/^AUJOURD'HUI · FAITE$/, 'de la carte de l’Historique');
  await has(/^8, 7 à 72,5 kg$/, 'dans la carte de l’Historique (charges)');
  await has(/^5,25 km en 27:18$/, 'dans la carte de l’Historique (distance)');
  await has(/· ressenti 7\/10$/, 'dans la carte de l’Historique (ressenti)');

  // i) Modifier depuis l'écran Séance : « Juste aujourd'hui » (la séance reprend avec la copie ; le modèle ne change pas).
  where.current = 'Séance · modifier juste aujourd’hui';
  await openBlock('Séance extrême', 'Reprendre la séance');
  await page.getByRole('button', { name: 'Reprendre la séance' }).click();
  await (await openPlanMenu(page, 'Options de la séance', 'Modifier la séance')).click();
  await page.getByLabel('Nom du modèle').waitFor({ timeout: 30_000 });
  await page.getByText('Enregistrer pour…', { exact: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', '« Enregistrer pour… » absent depuis l’écran Séance'));
  await page.getByRole('button', { name: /^Modifier l’exercice 1, / }).click();
  await page.getByLabel('Répétitions de l’exercice 1').fill('12');
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/modele-depuis-seance.png` });
  await page.getByRole('button', { name: 'Juste aujourd’hui' }).click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 2 sur 20$/, 'après « Juste aujourd’hui » (séries déjà faites gardées)');
  await number('Répétitions', '12', 'après « Juste aujourd’hui » (copie non appliquée)');
  await page.goto(`${BASE}/modeles`);
  const extremeModel = page.getByRole('button', { name: /^Modifier le modèle Programme / });
  await extremeModel.first().waitFor({ timeout: 60_000 });
  if ((await extremeModel.count()) !== 1) report(where.current, 'copie listée', 'la copie « juste aujourd’hui » apparaît dans la liste des modèles');
  // Lot 29 : la liste ne montre plus les séries ; on les lit en ouvrant le modèle.
  await extremeModel.first().click();
  await page.getByLabel('Nom du modèle').filter({ visible: true }).waitFor({ timeout: 30_000 });
  await has(/^20 × 9999/, 'dans le modèle : il reste à 9999 (modifié juste aujourd’hui)');

  // h) Éditeur de modèle (Séances › Modèles) : erreurs de saisie, modes, intervalles, glisser-déposer, archivage.
  where.current = 'Modèle · erreurs';
  await page.goto(`${BASE}/modeles`);
  await page.getByRole('button', { name: 'Modifier le modèle Haut du corps' }).click();
  await page.getByLabel('Nom du modèle').waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: '+ Nouvel exercice' }).click();
  await page.getByLabel('Nom de l’exercice 4').waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await page.waitForTimeout(400);
  await has('À compléter', 'sur un exercice sans nom');
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await has('Exercice 4 : donne-lui un nom.', 'pour un exercice sans nom');
  await page.getByLabel('Nom de l’exercice 4').fill('Dips');
  await page.getByRole('button', { name: 'Mode Durée' }).click();
  await page.getByLabel('Durée par série de l’exercice 4').fill('abc');
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  // L'erreur s'affiche dans la feuille rouverte (sinon la feuille la recouvre).
  if (!(await page.getByRole('alert').filter({ hasText: 'durée par série invalide' }).count())) report(where.current, 'erreur cachée', 'l’erreur de l’exercice n’est pas affichée dans sa feuille');
  await has('Exercice 4 : durée par série invalide (ex. 0:45 ou 45).', 'pour une durée illisible');
  await check(page, `${where.current} · feuille`);
  await page.screenshot({ path: `${OUT}/modele-feuille.png` });
  await page.getByLabel('Durée par série de l’exercice 4').fill('0:30');
  await page.getByLabel('Note de l’exercice 4').fill('Coudes serrés');

  where.current = 'Modèle · modes';
  await page.getByRole('button', { name: 'Mode Distance' }).click();
  await has('DISTANCE (KM)', 'en mode distance');
  await page.getByRole('button', { name: 'Mode Intervalles' }).click();
  await has('ÉCHAUFFEMENT (FACULTATIF)', 'en mode intervalles');
  await page.getByRole('button', { name: 'Fractionné 45/15 ×12' }).click();
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/modele-intervalles.png`, fullPage: true });
  await page.getByRole('button', { name: 'Mode Durée' }).click();
  await page.getByLabel('Durée par série de l’exercice 4').fill('0:30');
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await page.waitForTimeout(400);

  if (await page.getByRole('alert').filter({ visible: true }).count()) report(where.current, 'erreur restée', 'l’erreur reste affichée au-dessus du bouton une fois l’exercice corrigé');
  // Glisser-déposer : appui long sur ≡ de l'exercice 4 puis glisser d'une ligne vers le haut ; le relâcher n'ouvre pas la feuille.
  where.current = 'Modèle · glisser-déposer';
  const grip = page.getByLabel('Déplacer l’exercice 4, Dips', { exact: true });
  await page.getByLabel('Nom du modèle').scrollIntoViewIfNeeded(); // retour en haut : la liste est au-dessus des tuiles
  const box = await grip.boundingBox();
  if (!box) report(where.current, 'poignée absente', '≡ de l’exercice 4 introuvable');
  else {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    for (let k = 1; k <= 8; k++) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - k * 9);
      await page.waitForTimeout(30);
    }
    await page.screenshot({ path: `${OUT}/modele-souleve.png` });
    await page.mouse.up();
    await page.waitForTimeout(600);
    if (await page.getByLabel('Nom de l’exercice 3').count()) report(where.current, 'toucher au relâcher', 'relâcher le glisser a ouvert la feuille de l’exercice');
    if (!(await page.getByLabel('Déplacer l’exercice 3, Dips', { exact: true }).count())) report(where.current, 'ordre inchangé', 'Dips n’est pas monté d’un cran après le glisser');
  }
  await check(page, where.current);
  await page.getByRole('button', { name: 'Enregistrer le modèle' }).click();
  await page.waitForTimeout(1000);
  await has('Pompes · Gainage · Dips · Tractions', 'dans la carte après modification (Dips monté d’un cran)');
  await page.getByRole('button', { name: 'Modifier le modèle Haut du corps' }).filter({ visible: true }).click();
  await page.getByLabel('Déplacer l’exercice 3, Dips', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 });
  await has(/^3 × 30 s/, 'dans le modèle rouvert (durée de Dips gardée)');
  await page.goto(`${BASE}/modeles`);

  where.current = 'Modèle · archivage';
  await page.getByRole('button', { name: /^Modifier le modèle Programme / }).click();
  await page.getByRole('button', { name: 'Archiver le modèle' }).click();
  await has('Il ne sera plus proposé. Les séances déjà notées restent dans l’historique.', 'avant d’archiver');
  await page.getByRole('button', { name: 'Archiver', exact: true }).click();
  await page.waitForTimeout(1000);
  if (await page.getByRole('button', { name: /^Modifier le modèle Programme / }).count()) report(where.current, 'modèle non archivé', 'le modèle archivé est encore listé');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seances-modeles.png`, fullPage: true });

  // j) Import : erreurs avec la ligne, aperçu, import, puis « Retirer ce programme ».
  where.current = 'Import · erreurs';
  await page.goto(`${BASE}/import-programme`);
  const paste = page.getByLabel('Texte du programme');
  await paste.waitFor({ timeout: 30_000 });
  await paste.fill('{\n  "version": 1,\n  "nom": "Test",\n  "semaines": 0,\n  "modeles": [],\n  "seances": []\n}');
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await has('À corriger', 'pour un programme faux');
  await has(/^Ligne 4 : /, 'pour un nombre de semaines faux');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/import-erreurs.png`, fullPage: true });
  where.current = 'Import · aperçu';
  await paste.fill(JSON.stringify({ version: 1, nom: 'Prépa 10 km', semaines: 2, modeles: [{ id: 'eb', nom: 'Endurance', exercices: [{ nom: 'Footing', mode: 'distance', series: 1, distance: 6 }] }], seances: [{ semaine: 1, jour: 'mardi', modele: 'eb', heure: '18h30' }, { semaine: 2, jour: 'samedi', modele: 'eb' }, { semaine: 2, jour: 'samedi', modele: 'eb', heure: '17:00' }] }, null, 2));
  await page.getByRole('button', { name: 'Vérifier' }).click();
  await has('LA SEMAINE 1 COMMENCE LE', 'dans l’aperçu');
  await page.getByRole('button', { name: 'Semaine suivante' }).click();
  // S4 : une heure par jour de la semaine, proposée d'après le fichier ; un jour à deux séances garde celles du fichier.
  await has('HEURE DES SÉANCES', 'dans l’aperçu');
  await has('Mardi · Endurance', 'dans les heures par jour');
  await has('heures du fichier', 'pour le samedi (deux séances)');
  await has('Laisse vide pour un jour sans heure fixe. Un jour à plusieurs séances garde les heures du fichier.', 'sous les heures par jour');
  const tuesday = page.getByLabel('Heure des séances du mardi');
  if ((await tuesday.inputValue().catch(() => '')) !== '18:30') report(where.current, 'heure non reprise', 'l’heure du mardi n’est pas reprise du fichier (18:30)');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/import-apercu.png`, fullPage: true });
  where.current = 'Import · heure fausse';
  await tuesday.fill('2500');
  await page.getByRole('button', { name: 'Importer 3 séances' }).click();
  await has('Heure du mardi invalide : écris-la comme 18:30 (ou laisse vide).', 'pour une heure fausse');
  await check(page, where.current);
  await tuesday.fill('0715');
  await page.getByRole('button', { name: 'Importer 3 séances' }).click();
  await planMenu(page, 'Options du programme Prépa 10 km').waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'programme absent', '« Prépa 10 km » non listé dans Programmes après import'));
  await has('2 semaines · du 7 déc. au 20 déc.', 'dans Programmes après import (semaine 1 décalée d’une semaine)');
  // L'heure choisie pour le mardi est appliquée : séance du mardi 8 déc. à 07:15 dans le planning.
  where.current = 'Import · heure appliquée';
  await page.goto(`${BASE}/?w=1&day=2026-12-08`);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(600);
  // Heure lue sur la séance « Endurance » elle-même : un autre bloc de test est aussi à 07:15 ce jour-là.
  const importedTime = await page.getByText('Endurance', { exact: true }).filter({ visible: true }).first().locator('xpath=ancestor::*[@role="button"][1]').innerText().catch(() => '');
  if (!/\b07:15\b/.test(importedTime)) report(where.current, 'heure non appliquée', `la séance importée du mardi 8 déc. n’est pas à 07:15 (lu : « ${importedTime.replace(/\s+/g, ' ')} »)`);
  const shown = async (text, what) => {
    if (!(await page.getByText(text, { exact: true }).filter({ visible: true }).count())) report(where.current, 'texte absent', `« ${text} » absent ${what}`);
  };
  // P2a : « Exporter en tableau » : un fichier .xlsx téléchargé (menu Partager sur le téléphone), lisible, une ligne
  // par exercice ; l'heure choisie à l'import y figure (le tableau suit les séances, pas le fichier d'import).
  where.current = 'Programmes · exporter en tableau';
  await page.goto(`${BASE}/programmes`);
  await planMenu(page, 'Options du programme Prépa 10 km').waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'bouton absent', '« ⋮ » absent du programme Prépa 10 km'));
  await check(page, `${where.current} · liste`);
  // Lot 39 : les actions sont dans le « ⋮ », plus en boutons empilés dans la carte.
  for (const name of ['Exporter en tableau', 'Importer un tableau', 'Retirer ce programme'])
    if (await page.getByRole('button', { name }).filter({ visible: true }).count()) report(where.current, 'bouton en trop', `« ${name} » visible hors du menu « ⋮ »`);
  await page.screenshot({ path: `${OUT}/programmes-liste.png`, fullPage: true });
  const exportBtn = await openPlanMenu(page, 'Options du programme Prépa 10 km', 'Exporter en tableau');
  // La feuille porte le nom du programme : on voit à quoi l'action s'applique (nom dans la carte + titre).
  if ((await page.getByText('Prépa 10 km', { exact: true }).filter({ visible: true }).count()) < 2) report(where.current, 'nom absent', 'le menu « ⋮ » ne porte pas le nom du programme');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/programmes-exporter.png`, fullPage: true });
  const download = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), exportBtn.click()]).then(([d]) => d).catch(() => null);
  if (!download) report(where.current, 'fichier absent', '« Exporter en tableau » ne produit aucun fichier');
  else {
    if (download.suggestedFilename() !== 'Prépa 10 km.xlsx') report(where.current, 'nom de fichier', `fichier nommé « ${download.suggestedFilename()} » au lieu de « Prépa 10 km.xlsx »`);
    const bytes = readFileSync(await download.path());
    let sheet = '';
    try {
      sheet = strFromU8(unzipSync(new Uint8Array(bytes))['xl/worksheets/sheet1.xml']);
    } catch (e) {
      report(where.current, 'fichier illisible', `le tableau exporté n’est pas un .xlsx lisible (${e.message})`);
    }
    const cells = [...sheet.matchAll(/<t xml:space="preserve">([^<]*)<\/t>/g)].map((m) => m[1]);
    for (const want of ['Semaine', 'Reps / durée / distance', 'Mardi', '07:15', 'Endurance', 'Footing', '6 km', 'Samedi'])
      if (!cells.includes(want)) report(where.current, 'tableau incomplet', `« ${want} » absent du tableau exporté`);
    const rows = (sheet.match(/<row /g) ?? []).length;
    if (rows !== 4) report(where.current, 'tableau incomplet', `${rows - 1} ligne(s) d’exercice au lieu de 3 (une par séance de Prépa 10 km)`);
  }
  if (await page.getByText('Le tableau n’a pas pu être créé ou partagé.').filter({ visible: true }).count()) report(where.current, 'erreur affichée', 'message d’erreur après « Exporter en tableau »');
  // P2b : « Importer un tableau » sur le programme de test (semaine 1 : lundi 30 nov. 18:30, mardi coché ; semaine 2 :
  // jeudi sans heure). Fichier « comme Excel » (chaînes partagées, heures et durées changées en nombres). D'abord un
  // tableau faux (erreur avec la ligne), puis le bon : aperçu (modèle modifié, variante « · S3 », nouveau modèle,
  // séance cochée ignorée, semaine en plus), remplacement, séance ajoutée visible dans le planning.
  where.current = 'Programmes · importer un tableau';
  await page.goto(`${BASE}/import-tableau?plan=inconnu`);
  await page.getByText('Ce programme n’existe plus.').filter({ visible: true }).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'texte absent', '« Ce programme n’existe plus. » absent pour un programme inconnu'));
  await page.goto(`${BASE}/programmes`);
  await planMenu(page, /^Options du programme Programme importé /).waitFor({ timeout: 60_000 });
  await (await openPlanMenu(page, /^Options du programme Programme importé /, 'Importer un tableau')).click();
  const chooseBtn = page.getByRole('button', { name: 'Choisir le fichier' }).filter({ visible: true }).first();
  await chooseBtn.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'écran absent', '« Importer un tableau » n’ouvre pas son écran'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/import-tableau.png`, fullPage: true });
  const H = ['Semaine', 'Jour', 'Heure', 'Séance', 'Exercice', 'Type', 'Séries', 'Reps / durée / distance', 'kg', 'Repos (s)', 'Note'];
  const pick = async (button, rows) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 30_000 }), button.click()]);
    await chooser.setFiles({ name: 'Programme modifié.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(excelLikeXlsx(rows)) });
  };
  where.current = 'Programmes · tableau faux';
  await pick(chooseBtn, [H, [1, 'Lundi', 0.770833333, 'Séance A importée', 'Fentes', null, 3, 10, null, 60, null], [2, 'Jeudo', null, 'Séance A importée', 'Fentes', null, 3, 10, null, 60, null]]);
  await page.getByText('À corriger').filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'erreur absente', '« À corriger » absent pour un tableau faux'));
  await shown('Ligne 3 : « Jour » doit être un jour de la semaine (Lundi … Dimanche).', 'pour un jour mal écrit');
  await shown('Corrige le tableau dans Excel, enregistre-le, puis choisis-le de nouveau.', 'sous les erreurs');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/import-tableau-erreurs.png`, fullPage: true });
  where.current = 'Programmes · tableau aperçu';
  await pick(page.getByRole('button', { name: 'Choisir un autre fichier' }).filter({ visible: true }).first(), [
    H,
    [1, 'Lundi', 0.770833333, 'Séance A importée', 'Fentes', null, 4, 12, null, 60, null],
    [1, 'Mardi', null, 'Séance A importée', 'Fentes', null, 4, 12, null, 60, null],
    [2, 'Jeudi', null, 'Séance A importée', 'Fentes', null, 4, 12, null, 60, null],
    [3, 'Lundi', 0.770833333, 'Séance A importée', 'Fentes', null, 3, 10, null, 60, null],
    [3, 'Samedi', 0.416666667, 'Gainage du samedi', 'Planche', 'Gainage', 3, 0.03125, null, 30, 'Bassin neutre'],
    [3, 'Samedi', 0.416666667, 'Gainage du samedi', 'Tractions', 'Gainage', 3, 8, null, 60, null],
  ]);
  const replaceBtn = page.getByRole('button', { name: 'Remplacer par 4 séances' }).filter({ visible: true }).first();
  await replaceBtn.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'aperçu absent', 'pas d’aperçu « Remplacer par 4 séances » pour le bon tableau'));
  await shown('Programme modifié.xlsx', 'sous « Choisir un autre fichier »');
  await shown('4 séances à venir (au lieu de 2)', 'dans l’aperçu');
  await shown('Nouveaux modèles', 'dans l’aperçu');
  await shown('Séance A importée · S3\nGainage du samedi', 'dans l’aperçu (variante et nouvelle séance, un par ligne)');
  await shown('Modèle modifié', 'dans l’aperçu');
  await shown('Séance A importée', 'dans l’aperçu (modèle modifié)');
  await shown('1 séance du tableau ignorée : passée, faite ou commencée.', 'dans l’aperçu (séance cochée)');
  await shown('Le programme passe de 2 à 3 semaines.', 'dans l’aperçu');
  // P3b : colonne Type, seulement ce qui change (Planche est déjà « Gainage »).
  await shown('Type d’exercice modifié', 'dans l’aperçu (Tractions passe de Pull à Gainage)');
  await shown('Tractions : Gainage', 'dans l’aperçu');
  if (await page.getByText('À corriger').filter({ visible: true }).count()) report(where.current, 'erreur restée', '« À corriger » reste affiché avec le bon tableau');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/import-tableau-apercu.png`, fullPage: true });
  where.current = 'Programmes · tableau importé';
  await replaceBtn.click();
  await page.getByText(/^3 semaines · du 30 nov\. au 20 déc\.$/).filter({ visible: true }).first().waitFor({ timeout: 30_000 })
    .catch(() => report(where.current, 'programme non mis à jour', 'après « Remplacer », le programme de test ne dure pas 3 semaines (30 nov. au 20 déc.)'));
  await page.goto(`${BASE}/?w=1&day=2026-12-19`);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(600);
  const saturday = await page.getByText('Gainage du samedi', { exact: true }).filter({ visible: true }).first().locator('xpath=ancestor::*[@role="button"][1]').innerText().catch(() => '');
  if (!/\b10:00\b/.test(saturday)) report(where.current, 'séance absente', `la séance « Gainage du samedi » n’est pas le samedi 19 déc. à 10:00 (lu : « ${saturday.replace(/\s+/g, ' ')} »)`);
  await page.screenshot({ path: `${OUT}/import-tableau-planning.png`, fullPage: true });
  await page.goto(`${BASE}/programmes`);
  await page.getByRole('button', { name: /^Options du programme / }).nth(1).waitFor({ timeout: 60_000 }).catch(() => {});
  where.current = 'Import · retirer';
  await has(/^Programme importé /, 'dans Programmes (données de test)');
  await (await openPlanMenu(page, /^Options du programme Programme importé /, 'Retirer ce programme')).click();
  await has('Ses séances à venir quittent le planning. Les séances déjà faites restent.', 'avant de retirer');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/programmes-retirer.png`, fullPage: true });
  // « Retour » revient au menu, sans rien retirer ; un second retour le ferme.
  await btn(page, 'Retour').click();
  await btn(page, 'Exporter en tableau').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'retour au menu', '« Retour » ne revient pas au menu du programme'));
  await closePanel(page, 'Exporter en tableau');
  if ((await page.getByRole('button', { name: /^Options du programme / }).filter({ visible: true }).count()) !== 2) report(where.current, 'programme retiré', 'fermer le menu a retiré le programme');
  await (await openPlanMenu(page, /^Options du programme Programme importé /, 'Retirer ce programme')).click();
  await btn(page, 'Retirer').click();
  await page.waitForTimeout(1000);
  if ((await page.getByRole('button', { name: /^Options du programme / }).filter({ visible: true }).count()) !== 1) report(where.current, 'programme non retiré', '« Retirer » n’a pas retiré le programme');

  // k) Nouveau bloc de type Séance : choix du modèle (ni archivé, ni copie du jour).
  where.current = 'Séance · Nouveau bloc';
  await gotoToday(page);
  await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
  await page.getByRole('button', { name: 'Type : Séance', exact: true }).click();
  await page.waitForTimeout(400);
  await btn(page, 'Modèle : aucun').click();
  await btn(page, 'Modèle : Haut du corps', false).waitFor({ timeout: 10_000 }).catch(() => {});
  if ((await page.getByRole('button', { name: /^Modèle : Haut du corps/ }).count()) !== 1) report(where.current, 'choix absent ou en double', '« Haut du corps » absent ou proposé deux fois (copie du jour) dans le choix du modèle');
  if (await page.getByRole('button', { name: /^Modèle : Programme / }).count()) report(where.current, 'modèle archivé proposé', 'le modèle archivé est proposé dans le choix du modèle');
  await has(/^\d+ exercices? · ~/, 'dans le choix du modèle (résumé : exercices et durée)');
  await check(page, `${where.current} · choix du modèle`);
  await page.getByRole('button', { name: /^Modèle : Haut du corps/ }).click();
  await page.waitForTimeout(300);
  // Le modèle choisi donne le titre et la catégorie Sport : plus de champ titre ni de ligne Catégorie.
  if (!(await btn(page, 'Modèle : Haut du corps').count())) report(where.current, 'modèle non choisi', 'carte « Modèle : Haut du corps » absente après le choix');
  if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'titre en double', 'le champ titre reste affiché une fois le modèle choisi');
  if ((await page.getByText('Haut du corps', { exact: true }).filter({ visible: true }).count()) > 1) report(where.current, 'nom en double', 'le nom du modèle est écrit deux fois dans la fiche');
  await has(/· Sport$/, 'sur la carte du modèle (catégorie)');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/feuille-nouveau-bloc-seance.png` });
  await page.keyboard.press('Escape');

  // l) Base vide : aucun modèle (message), bloc et étape introuvables.
  where.current = 'Séance · base vide';
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await gotoToday(page);
  await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
  await page.getByRole('button', { name: 'Type : Séance', exact: true }).click();
  await page.waitForTimeout(400);
  await btn(page, 'Modèle : aucun').click();
  await page.waitForTimeout(400);
  await has('Aucun modèle de séance pour l’instant : crée-le dans Séances › Modèles, puis choisis-le ici.', 'dans le choix du modèle, sans modèle');
  if (!(await btn(page, 'Séance libre').count())) report(where.current, 'choix absent', '« Séance libre » non proposée sans modèle');
  await check(page, where.current);
  await page.keyboard.press('Escape');
  await page.goto(`${BASE}/seance?slot=inconnu`);
  await page.getByText('Bloc introuvable.').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Bloc introuvable. » absent'));
  await page.goto(`${BASE}/meditation?habit=inconnue`);
  await page.getByText('Étape introuvable.').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Étape introuvable. » absent'));
  await check(page, where.current);
  await context.close();
}

/**
 * Lot 44d : la matinée de la maquette, avec une respiration faite avant de régler la routine (vu sur le téléphone : la
 * routine cédait la place à Pull A), coches jaunes, icônes dessinées, habitude du même nom, heure qui avance seule.
 */
async function matinPass(browser) {
  await together(['maquette', 'petit'].map(async (vp) => {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (name) => (where.current = `matin · ${name} · ${vp}`);
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const seen = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
    const wait = (loc, what) => loc.first().waitFor({ timeout: 20_000 }).then(() => true, () => (report(where.current, 'élément absent', what), false));
    const shot = async (name) => {
      await check(page, where.current);
      const broken = await page.evaluate(() => [...document.images].filter((i) => i.src.includes('icones') && !i.naturalWidth).map((i) => i.src));
      if (broken.length) report(where.current, 'icône non dessinée', broken.join(' '));
      if (!(await page.evaluate(() => [...document.images].some((i) => i.src.includes('icones'))))) report(where.current, 'icône absente', 'aucune icône au trait');
      await page.screenshot({ path: `${OUT}/matin-${name}-${vp}.png` });
    };
    step('réveil');
    await page.clock.setFixedTime(new Date('2026-11-25T06:19:00+01:00'));
    await page.goto(`${BASE}/?seed=matin`);
    await waitReady(page);
    await page.goto(`${BASE}/`);
    // La respiration faite en bloc est une étape faite ; plus de ligne à part, la routine garde la place.
    await wait(button('Respiration, fait'), 'respiration déjà faite comptée dans la routine');
    await wait(button('Continuer : Check-in'), 'routine dans le ciel, pas Pull A');
    await wait(seen('Routine du matin, 1 sur 4'), 'avancement de la routine');
    if (await seen('Respiration 🌬️').count()) report(where.current, 'activité en double', 'le bloc Respiration reste affiché à côté de la routine');
    for (const t of ['Étirements', 'Push ups']) await wait(seen(t), t);
    await shot('reveil');
    // Lot 45a3 : les habitudes sont dans le journal, sauf celle qui est une étape de la routine.
    await openTile(page, 'Journal');
    await wait(seen('Lire 20 pages'), 'Lire 20 pages, dans le journal');
    if (await seen('Morning push ups').count()) report(where.current, 'activité en double', '« Morning push ups », étape de la routine, est aussi dans le journal');
    await closeJournal(page);

    step('coche');
    const box = await button('Étirements').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await button(/^Fait : /).click();
    await wait(button('Étirements, fait'), 'étape cochée à la main');
    await shot('coche');

    // Toute la routine faite sauf le check-in, puis l'heure passe : l'écran suit sans qu'on y touche.
    step('heure');
    await button('Continuer : Check-in').click();
    await button('Énergie bonne').click();
    await button('Enregistrer').click();
    await wait(button('Continuer : Push ups'), 'dernière étape');
    await settledYellow(page, ['Continuer : Push ups']); // la fenêtre du check-in a fini de se fermer
    await shot('derniere');
    const last = await button('Push ups, en cours').boundingBox();
    await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await button(/^Fait : /).click();
    await wait(seen('Routine faite, à 07:00'), 'Pull A après la routine');
    await shot('faite');
    await page.clock.setFixedTime(new Date('2026-11-25T06:59:57+01:00'));
    await page.goto(`${BASE}/`);
    await wait(seen('Routine faite, à 07:00'), 'Pull A avant son heure');
    await page.clock.setFixedTime(new Date('2026-11-25T07:00:01+01:00'));
    await wait(seen('Jusqu’à 08:00'), 'heure qui avance sans toucher l’écran');

    // Lot 44e : pas commencée à 08:05, la séance garde la place ; une série validée, elle est « en cours ».
    step('séance en retard');
    await page.clock.setFixedTime(new Date('2026-11-25T08:05:00+01:00'));
    await page.goto(`${BASE}/`);
    await wait(seen('Pas faite, prévue à 07:00'), 'séance pas faite gardée après son heure de fin');
    await wait(button('Commencer : Pull A'), 'bouton de la séance pas commencée');
    await shot('retard');
    step('séance en cours');
    await button('Commencer : Pull A').click();
    await button('Valider la série').click();
    await wait(button(/^Passer|^\+15 s/), 'repos après la première série');
    await page.goBack();
    await wait(seen('Séance en cours'), '« Séance en cours » une fois la première série validée');
    await wait(button('Reprendre : Pull A'), 'bouton « Reprendre »');
    await shot('en-cours');
    step('activité suivante');
    await page.clock.setFixedTime(new Date('2026-11-25T08:31:00+01:00'));
    await page.goto(`${BASE}/`);
    await wait(seen('Jusqu’à 17:00'), 'le travail prend la place à son heure');
    await wait(button('Pull A, 07:00 à 08:00, en cours. Ouvrir'), 'séance laissée en route « en cours » dans la liste');
    await shot('suivante');
    await context.close();
  }));
}

/**
 * Lot 54a : « Prépare ta journée ». Le ciel le propose une fois la routine finie, le texte s'écrit en plein écran (800 mots,
 * clavier simulé), une ligne devient une tâche, les étiquettes, « C'est parti », la note qui rouvre l'écran, la recherche,
 * puis « Nouvelle habitude » dans la routine.
 */
async function preparerPass(browser) {
  await together(['maquette', 'petit'].map(async (vp) => {
    const full = VIEWPORTS[vp];
    const kb = { width: full.width, height: Math.round(full.height * 0.6) };
    const context = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (name) => (where.current = `préparer · ${name} · ${full.width} px`);
    step('chargement');
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const seen = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
    const wait = (loc, what) => loc.first().waitFor({ timeout: 20_000 }).then(() => true, () => (report(where.current, 'élément absent', what), false));
    const gone = (loc, what) => loc.first().waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => report(where.current, 'élément de trop', what));
    const shot = async (name) => {
      await page.waitForTimeout(350); // fondu de la fenêtre
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/preparer-${name}-${full.width}.png` });
    };
    const yellow = async (name) => {
      const y = await settledYellow(page, [name]);
      if (y.join() !== name) report(where.current, 'bouton jaune', `« ${name} » attendu seul, trouvé ${y.join(', ') || 'aucun'}`);
    };
    const field = page.getByLabel('Texte du matin', { exact: true }).filter({ visible: true });
    const close = button('Fermer Prépare ta journée');
    const today = async (time, seed) => {
      await page.clock.setFixedTime(new Date(`2026-11-25T${time}:00+01:00`));
      await page.goto(`${BASE}/${seed ? `?seed=${seed}` : ''}`);
      if (seed) await waitReady(page);
      await button('Écrire une note').first().waitFor({ timeout: 120_000 });
    };
    /** Une étape cochée par l'appui long, sans la faire. */
    const tick = async (name) => {
      await longPress(page, button(new RegExp(`^${name}(, en cours)?$`)));
      await button(`Fait : ${name}`).click();
      await wait(button(`${name}, fait`).or(button('Routine du matin, faite')), `« ${name} » cochée`);
    };

    step('proposé après la routine');
    await today('06:40', 'preparer');
    await tick('Étirements');
    await tick('Push ups');
    if (await seen('Prépare ta journée').count()) report(where.current, 'proposé trop tôt', 'le check-in reste à faire');
    await openTile(page, 'Check-in');
    await button('Énergie bonne').click();
    await button('Enregistrer').click();
    await wait(seen('Routine faite'), 'ligne « Routine faite »');
    await yellow('Commencer : Prépare ta journée');
    if (await button(/^Prépare ta journée/).count()) report(where.current, 'ligne de trop', 'ce n’est ni une étape ni une activité');
    await shot('1-ciel');

    step('avant d’écrire');
    await button('Commencer : Prépare ta journée').click();
    await wait(close, 'écran ouvert');
    await wait(seen('Ton corps, tes rêves, ta journée…'), 'invitation à écrire');
    await yellow('C’est parti');
    if (await page.locator('[role=dialog] textarea').count()) report(where.current, 'clavier', 'un champ est ouvert avant de toucher le texte');
    const [tasks, planning] = [await button('Nouvelle tâche').last().boundingBox(), await button('Nouveau bloc').boundingBox()];
    if (!tasks || !planning || tasks.y >= planning.y) report(where.current, 'ordre', 'les tâches ne sont pas avant le planning');
    await shot('2-avant');
    // Toucher une ligne ouvre sa fiche, sans la cocher ; « + » ouvre « Nouveau bloc ».
    await button('Tests du scanner, 17:30 à 18:00. Ouvrir').click();
    await wait(fiche(page), 'fiche du bloc par-dessus l’écran');
    await shot('fiche');
    await page.keyboard.press('Escape');
    await gone(page.getByRole('button', { name: /^Quand : / }).filter({ visible: true }), 'fiche refermée');
    await wait(close, 'écran toujours là sous la fiche');

    step('écrire');
    await button('Écrire le texte du matin').click();
    await field.waitFor({ timeout: 10_000 });
    if (!(await field.evaluate((e) => e === document.activeElement))) report(where.current, 'curseur', 'texte vide : le curseur n’est pas dans le champ');
    if (await seen('Planning').count()) report(where.current, 'plein écran', 'le planning reste visible pendant l’écriture');
    await wait(seen('0 mot'), 'nombre de mots');
    if (await button(/^Ajouter la tâche/).count()) report(where.current, 'ligne vide', 'une tâche est proposée sans texte');
    await page.setViewportSize(kb);
    const long = Array.from({ length: 80 }, (_, i) => `Ligne ${i + 1} du matin, jambes lourdes et tête claire aujourd’hui.`).join('\n');
    await field.fill(`${long}\nIl faut appeler le garage`);
    await field.press('Control+End');
    await field.pressSequentially(' à 14 h');
    await wait(button(/^Étiquette /), 'étiquettes sans sélection');
    if (await button(/^Ajouter la tâche/).count()) report(where.current, 'tâche de trop', 'proposée sans sélection');
    await shot('3-ecrire');
    const words = 'appeler le garage à 14 h'.length;
    await page.keyboard.down('Shift');
    for (let i = 0; i < words; i++) await page.keyboard.press('ArrowLeft');
    await page.keyboard.up('Shift');
    await wait(button('Ajouter la tâche : Appeler le garage à 14 h'), '« + Tâche » avec le texte sélectionné');
    if (await button(/^Étiquette /).count()) report(where.current, 'deux rangées', 'les étiquettes restent sous « + Tâche »');
    await shot('3-selection');
    const view = await field.evaluate((e) => ({ under: e.scrollHeight - e.clientHeight - e.scrollTop, scrolls: e.scrollHeight > e.clientHeight, bottom: e.getBoundingClientRect().bottom }));
    if (!view.scrolls || view.under > 30) report(where.current, 'curseur caché', `la dernière ligne est ${Math.round(view.under)} px sous le champ`);
    for (const loc of [button(/^Ajouter la tâche/), button('Terminé')]) {
      const b = await loc.boundingBox();
      if (!b || b.y < 0 || b.y + b.height > kb.height + 1) report(where.current, 'sous le clavier', `« ${await loc.getAttribute('aria-label')} »`);
      if (b && b.height < 44) report(where.current, 'zone de toucher', `« ${await loc.getAttribute('aria-label')} » : ${b.height} px`);
      if (b && b.y > 100 && b.y < view.bottom - 1) report(where.current, 'texte recouvert', `« ${await loc.getAttribute('aria-label')} »`);
    }
    await button(/^Ajouter la tâche/).dblclick();
    await gone(button(/^Ajouter la tâche/), 'la tâche déjà ajoutée se propose encore');
    await wait(seen('Dans ta journée'), 'retour après l’ajout');
    if (!(await field.inputValue()).endsWith('Il faut appeler le garage à 14 h')) report(where.current, 'texte changé', 'la sélection a quitté le texte');
    await field.press('Control+End');
    await wait(button(/^Étiquette /), 'étiquettes revenues, sélection quittée');
    const tagBox = await button(/^Étiquette /).first().boundingBox();
    if (!tagBox || tagBox.height < 44 || tagBox.y + tagBox.height > kb.height + 1) report(where.current, 'étiquettes sous le clavier', JSON.stringify(tagBox));

    step('étiquettes');
    const names = () => button(/^Étiquette /).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const before = await names();
    await button('Étiquette fatigue').click();
    await page.waitForTimeout(600);
    if ((await button('Étiquette fatigue').getAttribute('aria-selected')) !== 'true') report(where.current, 'étiquette', '« fatigue » pas choisie');
    if ((await names()).join() !== before.join()) report(where.current, 'étiquettes déplacées', 'l’ordre a changé sous le doigt');
    if ((await field.inputValue()).includes('#')) report(where.current, 'texte changé', 'l’étiquette s’est écrite dans le texte');
    await shot('etiquettes');
    await button('Ajouter une étiquette').click();
    const own = page.getByLabel('Nouvelle étiquette', { exact: true }).filter({ visible: true });
    await own.fill('Mal de tête');
    await shot('etiquette');
    await own.press('Enter');
    await wait(button('Étiquette mal-de-tête'), 'étiquette créée');
    if (!(await field.evaluate((e) => e === document.activeElement))) report(where.current, 'curseur', 'le texte n’a pas repris le curseur après l’étiquette');
    await page.setViewportSize(full);

    step('terminé');
    await page.keyboard.press('Escape'); // retour d'Android : comme « Terminé », l'écran reste
    await wait(close, 'écran après le retour');
    if (await field.count()) report(where.current, 'retour', 'le texte est resté en plein écran');
    const preview = button(/^Texte du matin : /);
    await wait(preview, 'texte replié');
    const h = await preview.locator('div').first().evaluate((e) => e.getBoundingClientRect().height);
    if (Math.abs(h - 104) > 2) report(where.current, 'texte replié', `${h} px au lieu de 4 lignes (104)`);
    await wait(page.getByText(/^\d+ mots\s+#fatigue #mal-de-tête$/).filter({ visible: true }), 'nombre de mots et étiquettes choisies');
    if (await button(/^Étiquette /).count()) report(where.current, 'étiquettes', 'la rangée reste affichée une fois le texte terminé');
    const twins = await page.locator('[role=dialog]').getByRole('button', { name: /^Appeler le garage à 14 h, sans horaire\. Ouvrir$/ }).filter({ visible: true }).count();
    if (twins !== 1) report(where.current, 'tâche', `« Appeler le garage à 14 h » ${twins} fois (attendu : 1)`);
    await shot('4-termine');
    await preview.click();
    await field.waitFor({ timeout: 10_000 });
    if (await field.evaluate((e) => e === document.activeElement)) report(where.current, 'clavier', 'relire un texte ouvre le clavier');
    // Étiquette en cours de frappe : le retour d'Android la garde, comme « Terminé ».
    await button('Ajouter une étiquette').click();
    await own.fill('réveil dur');
    await page.keyboard.press('Escape');
    await wait(page.getByText(/#mal-de-tête #réveil-dur$/).filter({ visible: true }), 'étiquette en cours de frappe gardée par le retour');
    // Champ de tâche en bas de l'écran, clavier ouvert.
    await page.setViewportSize(kb);
    await button('Nouvelle tâche').last().click();
    const task = page.getByLabel('Ajouter une tâche', { exact: true }).filter({ visible: true }).last();
    await task.fill('Acheter du pain');
    const [tb, gb] = [await task.boundingBox(), await button('C’est parti').boundingBox()];
    if (!tb || !gb || tb.y < 0 || tb.y + tb.height > gb.y + 1) report(where.current, 'champ sous le clavier', '« Ajouter une tâche » est caché par « C’est parti »');
    await task.press('Enter');
    await wait(button('Acheter du pain, sans horaire. Ouvrir'), 'tâche ajoutée par « + »');
    await page.setViewportSize(full);

    step('fermer puis c’est parti');
    await close.click();
    await gone(close, 'écran fermé');
    await yellow('Continuer : Prépare ta journée');
    await button('Continuer : Prépare ta journée').click();
    await button('C’est parti').click();
    await gone(close, 'écran fermé par « C’est parti »');
    await wait(seen('Routine faite, à 07:00'), 'l’activité suivante reprend le ciel');
    const note = button(/^Texte du matin, 06:40 : Ligne 1 du matin/);
    await wait(note, 'texte dans les notes du jour, avec son heure');
    await note.scrollIntoViewIfNeeded();
    await shot('5-notes');
    await today('06:50');
    await wait(seen('Routine faite, à 07:00'), 'plus proposé après « C’est parti », appli rouverte');
    await note.click();
    await wait(close, 'écran rouvert par la note');
    await wait(button(/^Texte du matin : .*Ligne 80 du matin/s), 'texte de la base, en entier');
    // Une séance lancée d'ici s'ouvre devant, pas derrière la fenêtre.
    step('séance lancée d’ici');
    await button('Pull A, 07:00 à 08:00. Ouvrir').last().click();
    await btn(page, 'Commencer la séance').click();
    await wait(button('Valider la série'), 'séance ouverte');
    await gone(close, 'l’écran cache la séance');

    step('recherche');
    for (const q of ['garage à 14 h', '#mal-de-tête']) {
      await page.goto(`${BASE}/journal?q=${encodeURIComponent(q)}&t=1`);
      await wait(page.getByText(/25/).filter({ visible: true }), `jour trouvé par « ${q} »`);
      if (await page.getByText(/Aucun (résultat|jour)/).filter({ visible: true }).count()) report(where.current, 'recherche', `« ${q} » ne trouve rien`);
      await shot(q.startsWith('#') ? 'recherche-etiquette' : 'recherche-mot');
    }

    step('nouvelle habitude dans la routine');
    await page.goto(`${BASE}/reglages/matin`);
    await button('+ Ajouter une étape').click();
    await wait(button('Fermer Ajouter une étape'), 'écran « Ajouter une étape »');
    await button('Nouvelle habitude').click();
    const name = habitName(page);
    await name.waitFor({ timeout: 10_000 });
    await page.setViewportSize(kb);
    await name.scrollIntoViewIfNeeded();
    await name.fill('Boire de l’eau');
    const [nb, ab] = [await name.boundingBox(), await button('Commencer').boundingBox()];
    if (!nb || !ab || nb.y < 0 || nb.y + nb.height > ab.y + 1 || ab.y + ab.height > kb.height) report(where.current, 'champ sous le clavier', 'nom de l’habitude ou « Commencer »');
    await page.setViewportSize(full);
    await yellow('Commencer');
    await shot('6-etape');
    await button('Commencer').click();
    await wait(button('Étape 5, Boire de l’eau. Régler'), 'habitude créée et ajoutée d’un coup');
    await context.close();
  }));
}

/**
 * Lot 44a : la routine du matin. Réglages (ordre, retirer, ajouter, blocs en double), quatre étapes à la suite avec un
 * seul bouton, étape quittée en route qui reste à faire, ligne « 2 sur 4 » une fois au travail, appui long, jour passé,
 * séance absente de l'onglet Séances mais dans l'Historique, Analyse.
 */
async function routinePass(browser) {
  await together(['maquette', 'petit'].map((vp) => routineAt(browser, vp)));
}
async function routineAt(browser, vp) {
  const width = VIEWPORTS[vp].width;
  const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: '' };
  const step = (name) => (where.current = `routine · ${name} · ${width} px`);
  step('chargement');
  watchConsole(page, where);
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
  const seen = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
  const wait = (loc, what) => loc.first().waitFor({ timeout: 20_000 }).then(() => true, () => (report(where.current, 'élément absent', what), false));
  const yellow = async (expected) => {
    if (!(await wait(button(expected), `bouton « ${expected} »`))) return;
    const y = await settledYellow(page, [expected]);
    if (y.length !== 1 || y[0] !== expected) report(where.current, 'bouton jaune', `« ${expected} » attendu seul, trouvé ${y.join(', ') || 'aucun'}`);
  };
  const shot = async (name) => {
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/routine-${name}-${width}.png`, fullPage: true });
  };
  const load = async (time, path, seed) => {
    await page.clock.setFixedTime(new Date(`2026-11-25T${time}:00`));
    if (seed) {
      await page.goto(`${BASE}/?seed=${seed}`);
      await waitReady(page);
    }
    await page.goto(`${BASE}${path}`);
  };
  const Water = 'Boire un verre d’eau';

  // a) Réglages : quatre étapes, ordre changé à la poignée sans ouvrir la feuille.
  step('réglages');
  await load('06:40', '/reglages/matin', 'routine');
  await wait(button(`Étape 4, ${Water}. Régler`), 'quatrième étape dans Réglages');
  await wait(seen('En double avec la routine'), 'carte des blocs en double');
  await shot('reglages');
  const grip = await page.getByLabel(`Déplacer l’étape ${Water}`, { exact: true }).boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  for (let k = 1; k <= 8; k++) {
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 - k * 9);
    await page.waitForTimeout(30);
  }
  await page.mouse.up();
  await wait(button(`Étape 3, ${Water}. Régler`), 'étape montée d’un cran après le glisser');
  if (await button('Retirer de la routine').count()) report(where.current, 'toucher au relâcher', 'relâcher le glisser a ouvert la feuille de l’étape');

  // Blocs en double : seulement ceux du matin ; « Le garder » et « Arrêter ce bloc » les font sortir de la liste.
  step('blocs en double');
  if (await button('Arrêter le bloc répété Méditation du soir').count()) report(where.current, 'faux double', 'un bloc du soir est proposé à l’arrêt');
  await button('Garder le bloc répété Respiration').click();
  await button('Garder le bloc répété Respiration').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'réglage', '« Le garder » ne retire pas le bloc de la liste'));
  await button('Arrêter le bloc répété Pompes du matin').click();
  await seen('En double avec la routine').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'réglage', 'la carte des doubles reste une fois tout tranché'));

  // Tout retirer puis tout remettre, dans l'ordre voulu.
  step('ajouter et retirer');
  await button(`Étape 3, ${Water}. Régler`).click();
  await wait(button(`Minuteur de ${Water} : 10 min`), 'minuteur dans la feuille d’une habitude');
  await page.waitForTimeout(400);
  await shot('etape');
  for (const name of [Water, 'Push ups', 'Respiration', 'Check-in']) {
    if (name !== Water) await button(new RegExp(`^Étape \\d, ${name}\\. Régler$`)).click();
    await button('Retirer de la routine').click();
    await button(new RegExp(`^Étape \\d, ${name}\\. Régler$`)).waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'réglage', `« ${name} » reste dans la routine`));
  }
  await wait(seen('Aucune étape : la routine ne s’affiche pas.'), 'texte de la routine vide');
  await shot('vide');
  for (const [i, name] of ['Check-in', 'Ajouter Méditation, Carré 4-4-4-4', 'Ajouter la séance Push ups', `Ajouter l’habitude ${Water}`].entries()) {
    await button('+ Ajouter une étape').click();
    await wait(button('Fermer Ajouter une étape'), 'écran « Ajouter une étape »');
    if (name.startsWith('Ajouter Méditation')) await button(/^Méditation, \d+ choix$/).click();
    await wait(button(name), `« ${name} » dans « Ajouter une étape »`);
    await page.waitForTimeout(400);
    if (i < 2) await shot(i ? 'ajouter-pratique' : 'ajouter');
    await button(name).click();
    await wait(button(new RegExp(`^Étape ${i + 1}, `)), `étape ${i + 1} ajoutée`);
    await page.waitForTimeout(500); // enregistrée avant de quitter la page
  }

  // b) Quatre étapes à la suite, toujours par le seul bouton jaune ; un bloc du Matin n'en a pas un deuxième.
  step('quatre étapes');
  await load('06:52', '/');
  await wait(seen('Routine du matin'), 'titre de la routine');
  await yellow('Commencer : Check-in');
  await shot('debut');
  await button('Commencer : Check-in').click();
  await yellow('Enregistrer');
  await button('Énergie bonne').click();
  await button('Enregistrer').click();
  await yellow('Continuer : Respiration');
  await wait(seen('Routine du matin, 1 sur 4'), '« Routine du matin, 1 sur 4 »');
  await wait(button('Check-in, fait'), 'check-in marqué fait');

  // Respiration quittée en route : reste à faire ; « Terminer » avant la fin : faite.
  step('respiration quittée');
  await button('Continuer : Respiration').click();
  await wait(button('Mettre en pause'), 'écran Respiration');
  await page.clock.setFixedTime(new Date('2026-11-25T06:52:40'));
  await page.goBack();
  await yellow('Continuer : Respiration');
  if (await button('Respiration, fait').count()) report(where.current, 'étape cochée', 'la respiration quittée en route est cochée');
  step('respiration terminée avant la fin');
  await button('Continuer : Respiration').click();
  await wait(button('Mettre en pause'), 'écran Respiration');
  await page.waitForTimeout(3500); // 3 s pour s'installer
  await page.clock.setFixedTime(new Date('2026-11-25T06:53:40'));
  await button('Terminer').click();
  await yellow('Continuer : Push ups');
  await wait(seen('Routine du matin, 2 sur 4'), '« Routine du matin, 2 sur 4 »');

  step('séance quittée');
  await button('Continuer : Push ups').click();
  await wait(button('Valider la série'), 'écran Séance');
  await button('Valider la série').click();
  await wait(button('Passer le repos'), 'repos');
  await page.goBack();
  await yellow('Continuer : Push ups');
  if (await button('Push ups, fait').count()) report(where.current, 'étape cochée', 'la séance quittée en route est cochée');
  // Elle n'est ni dans les tâches, ni dans l'onglet Séances (le bloc en double a été arrêté).
  if (await button(/^Push ups.*Ouvrir$/).count()) report(where.current, 'séance en double', 'la séance de la routine est aussi dans une liste du jour');
  await shot('milieu');
  step('séance finie');
  await button('Continuer : Push ups').click();
  if (await button('Passer le repos').waitFor({ timeout: 10_000 }).then(() => true, () => false)) await button('Passer le repos').click();
  await wait(seen(/série 2 sur 2$/), 'série notée gardée après avoir quitté');
  await page.clock.setFixedTime(new Date('2026-11-25T06:56:00'));
  await button('Valider la série').click();
  await wait(seen('Séance finie'), 'fin de séance');
  await button('Terminer').last().click();
  await yellow(`Fait : ${Water}`);
  await button(`Fait : ${Water}`).click();
  step('routine finie');
  await wait(button('Routine du matin, faite'), 'ligne « Routine du matin, faite »');
  await shot('finie');
  await button('Routine du matin, faite').click();
  await wait(button('Push ups, fait'), 'étapes dépliées');
  await button('Routine du matin, faite').click();
  await page.goto(`${BASE}/seances`);
  await page.getByText(/en 30 jours$/).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(500);
  if (await page.getByText(/Push ups|Pompes du matin/).filter({ visible: true }).count()) report(where.current, 'séance en trop', 'la séance de la routine est dans l’onglet Séances');
  await page.goto(`${BASE}/historique`);
  await wait(button(/^mer\. 25 nov\., Push ups/), 'séance de la routine dans l’Historique');

  // c) Au travail à 09:30 : une ligne, avec ce qui reste ; un toucher ouvre la prochaine étape.
  step('ligne');
  await load('06:52', '/', 'routine');
  await button('Commencer : Check-in').click();
  await button('Énergie bonne').click();
  await button('Enregistrer').click();
  await yellow('Continuer : Respiration');
  await load('09:30', '/');
  const line = (n, left, next) => `Routine du matin, ${n} sur 4. Pas fait\u00a0: ${left}. Ouvrir ${next}`;
  await wait(button(line(1, `Respiration, Push ups, ${Water}`, 'Respiration')), 'ligne « 1 sur 4 »');
  await wait(seen('1 sur 4'), '« 1 sur 4 » au bout de la ligne');
  if ((await yellowButtons(page)).some((y) => /^(Commencer|Continuer|Fait) : (Respiration|Push ups|Boire)/.test(y ?? ''))) report(where.current, 'bouton jaune', 'la routine garde le bouton jaune pendant le travail');
  await shot('ligne');
  // Appui long : Fait puis Pas fait ; relâcher n'ouvre pas l'étape.
  step('appui long');
  await button('Voir les étapes').click();
  await longPress(page, button('Respiration'));
  if (page.url().includes('/respiration')) report(where.current, 'toucher au relâcher', 'relâcher l’appui long a ouvert l’étape');
  await wait(button('Fait : Respiration'), 'menu de l’appui long');
  await shot('appui-long');
  await button('Fait : Respiration').click();
  await wait(button(line(2, `Push ups, ${Water}`, 'Push ups')), 'ligne « 2 sur 4 »');
  await longPress(page, button('Respiration, fait'));
  await button('Pas fait : Respiration').click();
  await wait(button(line(1, `Respiration, Push ups, ${Water}`, 'Respiration')), 'étape redevenue à faire');
  step('ligne touchée');
  await button(line(1, `Respiration, Push ups, ${Water}`, 'Respiration')).click();
  await wait(button('Mettre en pause'), 'un toucher sur la ligne ouvre la prochaine étape');
  await page.goBack();
  await wait(button(line(1, `Respiration, Push ups, ${Water}`, 'Respiration')), 'étape quittée toujours à faire');

  // d) Hier : une étape sautée ; un toucher propose seulement « Fait ».
  step('jour passé');
  await button('Jour précédent').click();
  await wait(button(line(3, 'Respiration', 'Respiration')), 'ligne « 3 sur 4 » de la veille');
  await shot('veille');
  await button(line(3, 'Respiration', 'Respiration')).click();
  await button('Fait : Respiration').click();
  await wait(button('Routine du matin, faite'), 'routine de la veille complétée');

  // e) Analyse : 12 matins, respiration sautée les 4 nuits courtes qui restent, puis une base sans étape sautée, puis trop peu.
  step('Analyse');
  await page.goto(`${BASE}/analyse-habitudes`);
  await button(/Routine du matin/).first().click({ timeout: 30_000 });
  await page.waitForURL(/\/analyse-habitude\?/, { timeout: 15_000 });
  // Lot 56a : la routine se lit sans se modifier ; ce qu'elle saute le plus remplace les causes.
  for (const t of ['Routine du matin', '8 jours sur 66', 'Ce que tu sautes le plus', '4 fois sur 12']) await wait(seen(t), `« ${t} »`);
  if (await button(/ : (fait|échec|pas noté)$/).count()) report(where.current, 'routine modifiable', 'un jour de la routine se touche');
  await shot('analyse');
  step('Analyse · toujours tenue');
  await load('06:52', '/analyse-habitude?habitude=routine-du-matin', 'routine-tenue');
  await wait(page.getByText(/^Rien\s: 12 routines sur 12 complètes\.$/).filter({ visible: true }), '« Rien : 12 routines sur 12 complètes. »');
  await shot('analyse-tenue');
  step('Analyse · premier jour');
  await load('06:52', '/analyse-habitude?habitude=routine-du-matin', 'extreme');
  await wait(seen('Pas encore de routine finie ce mois-ci.'), '« Pas encore de routine finie ce mois-ci. »');
  await shot('analyse-debut');
  await context.close();
}

// ——— Volt : la routine du matin jusqu'au bout (données extrêmes, la seule base où la routine est active sur le web) ———
async function voltPass(browser) {
  // Routine du matin sous le ciel (lot 44b) ; le seul bouton jaune suit l'activité en cours (plus de Volt).
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const page = await context.newPage();
  const where = { current: 'Aujourd’hui · routine du matin' };
  watchConsole(page, where);
  // Avant le premier bloc de travail : la routine est l'action du moment.
  await page.clock.setFixedTime(new Date('2026-11-25T06:52:00'));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(500);
  let steps = 0;
  let meditationHabit = null;
  let sequenceSeen = false;
  const btn = (name, exact = true) => page.getByRole('button', { name, exact });
  while (steps < 20) {
    steps++;
    const yellow = await yellowButtons(page);
    if (yellow.length > 1) report(where.current, 'plusieurs boutons jaunes', yellow.join(', '));
    const label = yellow[0] ?? '';
    if (label === 'Enregistrer' || label === null) await btn('Enregistrer').first().click();
    else if (/^(Commencer|Continuer) : Check-in$/.test(label)) await btn(label).click();
    else if (/^(Commencer|Continuer) : /.test(label)) {
      await btn(label).click();
      await page.waitForTimeout(700);
      if (page.url().includes('/intervalles')) {
        sequenceSeen = true;
        await morningIntervalsChecks(page, where);
      } else {
        meditationHabit = new URL(page.url()).searchParams.get('habit');
        await meditationChecks(page, where);
      }
      continue;
    } else if (/^Fait : /.test(label)) {
      // Une étape de la routine (sans « Ouvrir ») se coche ; un bloc du planning marque la fin de la routine.
      const title = label.slice('Fait : '.length);
      const step = await page.getByRole('button', { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, en cours$`) }).count();
      if (!step) break;
      await btn(label).click();
    } else break;
    await page.waitForTimeout(900);
  }
  if (steps >= 20) report(where.current, 'routine sans fin', 'la routine du matin propose encore une étape après 20 actions');
  // Finie, la routine n'est plus qu'une ligne : ses étapes se déplient.
  await page.getByRole('button', { name: 'Routine du matin, faite' }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'routine non repliée', 'la routine finie n’est pas devenue une ligne'));
  await btn('Routine du matin, faite').click({ timeout: 10_000 });
  await page.waitForTimeout(300);
  if (!(await page.getByRole('button', { name: 'Check-in, fait', exact: true }).count())) report(where.current, 'check-in non coché', 'l’étape du check-in n’est pas marqué fait une fois la routine faite');
  if (!sequenceSeen) report(where.current, 'intervalles jamais ouverts', '« Lancer » sur l’étape avec préréglage (Stretching) n’a pas ouvert les intervalles');
  if (!meditationHabit) report(where.current, 'méditation jamais ouverte', '« Lancer » sur l’étape minutée n’a pas ouvert l’écran Méditation');
  // Lot 43 : plus de validation du planning, alors que le réglage de ces données contient encore l'étape « plan ».
  await openTile(page, 'Check-in');
  await btn('Modifier le check-in').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'check-in non déplié', '« Modifier » absent du check-in fait'));
  if (await page.getByText(/Ta journée te va|Planning validé/).count()) report(where.current, 'validation du planning', '« Ta journée te va ? » ou « Planning validé » est encore affiché');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/routine-faite.png` });

  // Minuteur retiré dans Réglages (feuille de l'étape) : l'étape n'a plus de minuteur, l'écran le dit.
  where.current = 'Aujourd’hui · étape sans minuteur';
  await page.goto(`${BASE}/reglages/matin`);
  const stepRow = (name) => page.getByRole('button', { name: new RegExp(`^Étape \\d+, ${name}.*Régler$`) }).filter({ visible: true });
  await stepRow('Méditation avec').waitFor({ timeout: 60_000 });
  if (await page.getByText('Planning validé').count()) report(where.current, 'réglage en trop', '« Planning validé » est encore proposé dans Réglages › Matin');
  await stepRow('Habitude numéro 6').click();
  const stretch = page.getByRole('button', { name: /^Séquence de Habitude numéro 6.*: Stretching 8 postures × 45 s$/ });
  await stretch.waitFor({ timeout: 15_000 });
  if ((await stretch.getAttribute('aria-selected')) !== 'true') report(where.current, 'réglage absent', 'le préréglage Stretching de l’étape 6 n’est pas affiché comme choisi dans Réglages');
  await page.waitForTimeout(600); // la feuille finit de s'ouvrir
  await page.keyboard.press('Escape');
  await stretch.waitFor({ state: 'detached', timeout: 10_000 });
  await stepRow('Méditation avec').click();
  const none = page.getByRole('button', { name: /^Minuteur de Méditation avec.*: aucun$/ });
  await none.waitFor({ timeout: 15_000 });
  const ten = page.getByRole('button', { name: /^Minuteur de Méditation avec.*: 10 min$/ });
  if ((await ten.getAttribute('aria-selected')) !== 'true') report(where.current, 'réglage absent', 'le minuteur de 10 min de l’étape n’est pas affiché comme choisi dans Réglages');
  await none.click();
  await page.waitForTimeout(800);
  if (meditationHabit) {
    await page.goto(`${BASE}/meditation?habit=${meditationHabit}`);
    await page.getByText('Cette étape n’a pas de minuteur.').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Cette étape n’a pas de minuteur. » absent'));
    await check(page, where.current);
  }
  await context.close();
}

/**
 * Lot 45a1 : journal du soir en plein écran. Une habitude passe de ✓ à ✕ à vide, même en deux appuis rapides, sans
 * changer de place ; son état est retrouvé après fermeture de l'appli ; le texte gris de la note suit les échecs et
 * l'humeur ; « Enregistrer » reste en bas de l'écran même quand la liste défile ; un jour passé s'ouvre de même.
 * Lot 45a2 : causes sous une croix (choisie, écrite, réglée, réécrite, retrouvées), et séances pas faites.
 */
async function journalPass(browser) {
  await together(['telephone', 'petit'].map(async (vp) => {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (t) => (where.current = `journal du soir · ${VIEWPORTS[vp].width} px · ${t}`);
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
    const note = page.getByLabel('Ce soir : note', { exact: true });
    /** Habitudes affichées dans le journal, dans l'ordre : « Lire, échec ». */
    const states = () => page.getByRole('checkbox', { name: /, (fait|échec|pas noté)$/ }).filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const expectStates = async (list) => {
      let read = [];
      for (let i = 0; i < 20 && read.join('|') !== list.join('|'); i++) {
        if (i) await page.waitForTimeout(200);
        read = await states();
      }
      if (read.join('|') !== list.join('|')) report(where.current, 'état des habitudes', `lu « ${read.join(' | ')} », attendu « ${list.join(' | ')} »`);
    };
    const expectPrompt = async (text) => {
      const read = (await note.getAttribute('placeholder'))?.replace(/\u00a0/g, ' ');
      if (read !== text) report(where.current, 'texte gris de la note', `lu « ${read} », attendu « ${text} »`);
      const cut = await note.evaluate((e) => e.scrollHeight - e.clientHeight);
      if (cut > 1) report(where.current, 'texte gris coupé', `« ${text} » dépasse de ${cut} px`);
    };
    const tap = (name) => page.getByRole('checkbox', { name: new RegExp(`^${name}, (fait|échec|pas noté)$`) }).filter({ visible: true }).click();
    const footer = async () => {
      const b = await button('Enregistrer ce soir').boundingBox();
      if (!b || b.y + b.height > VIEWPORTS[vp].height || b.y < VIEWPORTS[vp].height - 100) report(where.current, 'enregistrer hors d’atteinte', `« Enregistrer » à ${Math.round(b?.y ?? -1)} px sur ${VIEWPORTS[vp].height}`);
    };

    await page.clock.setFixedTime(new Date('2026-11-25T21:10:00+01:00'));
    await page.goto(`${BASE}/?seed=empty`);
    await waitReady(page);
    await gotoToday(page);
    step('sans habitude');
    await openTile(page, 'Journal');
    await expectPrompt('Une note sur ta journée…');
    await footer();
    await check(page, where.current);
    await closeJournal(page);
    await openTile(page, 'Journal');
    await addHabits(page, ['Lire', 'NFP', 'Marcher']);

    step('trois états');
    await expectStates(['Lire, pas noté', 'NFP, pas noté', 'Marcher, pas noté']);
    await tap('Lire');
    await expectStates(['Lire, fait', 'NFP, pas noté', 'Marcher, pas noté']);
    await expectPrompt('Une note sur ta journée…');
    // Deux appuis rapides : fait puis échec, sans attendre l'enregistrement.
    await page.getByRole('checkbox', { name: /^NFP, / }).filter({ visible: true }).dblclick();
    await expectStates(['Lire, fait', 'NFP, échec', 'Marcher, pas noté']);
    await expectPrompt('NFP : pourquoi as-tu échoué ?\nQue changes-tu demain ?');
    await button('Humeur bien').click();
    await expectPrompt('NFP : pourquoi as-tu échoué ?\nQue changes-tu demain ?'); // l'échec passe avant l'humeur
    if (await page.getByText(/^échec$/i).filter({ visible: true }).count()) report(where.current, 'texte en trop', 'la croix d’un échec est accompagnée d’un texte');
    if (await page.getByText(/^faite à/).filter({ visible: true }).count()) report(where.current, 'heure en trop', 'une habitude cochée à la main affiche une heure');
    await footer();
    await check(page, where.current);
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/journal-${VIEWPORTS[vp].width}.png` });

    // Lot 45a2 : une rangée de causes sous la seule croix ; plusieurs possibles ; la note ne demande plus que demain.
    step('causes');
    /** Causes proposées pour `line`, dans l'ordre, « * » si choisie. */
    const causes = (line) => page.getByRole('button', { name: new RegExp(`^${line}, cause : `) }).filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').split(' : ')[1] + (e.getAttribute('aria-selected') === 'true' ? '*' : '')));
    const expectCauses = async (line, list) => {
      let read = [];
      for (let i = 0; i < 20 && read.join('|') !== list.join('|'); i++) {
        if (i) await page.waitForTimeout(200);
        read = await causes(line);
      }
      if (read.join('|') !== list.join('|')) report(where.current, 'causes', `${line} : lu « ${read.join(' | ')} », attendu « ${list.join(' | ')} »`);
    };
    await expectCauses('NFP', ['téléphone', 'fatigue', 'flemme', 'mal organisé']);
    await expectCauses('Lire', []);
    await button('NFP, cause : téléphone').click();
    await button('NFP, cause : fatigue').click();
    await expectCauses('NFP', ['téléphone*', 'fatigue*', 'flemme', 'mal organisé']);
    await expectPrompt('Que changes-tu demain ?');
    await button('NFP, cause : fatigue').click();
    await button('NFP : ajouter une cause').click();
    const field = page.getByLabel('Nouvelle cause', { exact: true });
    await field.fill('Écran-tard (22 h) + thé');
    await check(page, `${where.current} · écrire`);
    await button('Valider la cause').click();
    await field.waitFor({ state: 'detached', timeout: 10_000 });
    await expectCauses('NFP', ['écran-tard (22 h) + thé*', 'téléphone*', 'fatigue', 'flemme', 'mal organisé']);
    const written = await button('NFP, cause : écran-tard (22 h) + thé').boundingBox();
    if (!written || written.x < 0 || written.x + written.width > VIEWPORTS[vp].width) report(where.current, 'cause écrite cachée', `la cause écrite est à ${Math.round(written?.x ?? -1)} px, hors de l’écran`);
    await button('NFP : ajouter une cause').click(); // un champ vide n'ajoute rien
    await button('Valider la cause').click();
    await expectCauses('NFP', ['écran-tard (22 h) + thé*', 'téléphone*', 'fatigue', 'flemme', 'mal organisé']);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/journal-causes-${VIEWPORTS[vp].width}.png` });
    // Appui long : « Réglée », sans choisir la cause au relâcher ; elle quitte la liste, et la réécrire la ramène.
    step('cause réglée');
    await button('NFP, cause : fatigue').scrollIntoViewIfNeeded();
    await longPress(page, button('NFP, cause : fatigue'));
    await expectCauses('NFP', ['écran-tard (22 h) + thé*', 'téléphone*', 'fatigue', 'flemme', 'mal organisé']);
    await check(page, `${where.current} · menu`);
    await page.screenshot({ path: `${OUT}/journal-reglee-${VIEWPORTS[vp].width}.png` });
    await button('Réglée : fatigue').click();
    await expectCauses('NFP', ['écran-tard (22 h) + thé*', 'téléphone*', 'flemme', 'mal organisé']);
    await button('NFP : ajouter une cause').click();
    await field.fill('FATIGUÉ');
    await field.fill('FATIGUE');
    // Le panneau « Réglée » qui finit de se fermer reprend le focus (piège propre à la version web) : Entrée partirait dedans.
    for (let i = 0; i < 40 && !(await field.evaluate((e) => (e.focus(), document.activeElement === e))); i++) await page.waitForTimeout(100);
    await field.press('Enter');
    await expectCauses('NFP', ['écran-tard (22 h) + thé*', 'téléphone*', 'fatigue*', 'flemme', 'mal organisé']);
    if (await page.getByText('Séance du jour', { exact: true }).filter({ visible: true }).count()) report(where.current, 'titre en trop', '« Séance du jour » affiché sans séance');

    step('état gardé');
    await page.goto(`${BASE}/`); // appli fermée puis rouverte, sans « Enregistrer »
    await button('Écrire une note').first().waitFor({ timeout: 60_000 });
    await openTile(page, 'Journal');
    await expectStates(['Lire, fait', 'NFP, échec', 'Marcher, pas noté']);
    await expectCauses('NFP', ['écran-tard (22 h) + thé*', 'téléphone*', 'fatigue*', 'flemme', 'mal organisé']);
    if ((await button('Humeur bien').getAttribute('aria-selected')) === 'true') report(where.current, 'humeur enregistrée', 'l’humeur est gardée sans « Enregistrer »');
    await tap('NFP');
    await expectStates(['Lire, fait', 'NFP, pas noté', 'Marcher, pas noté']);
    await button('Humeur bof').click();
    await expectPrompt('Qu’aurais-tu pu faire mieux ?');
    await button('Humeur super').click();
    await expectPrompt('Qu’as-tu bien fait ?');

    step('enregistré');
    await button('Enregistrer ce soir').click();
    await page.getByRole('heading', { name: 'Bonne nuit' }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'fin de journée', '« Bonne nuit » absent une fois le journal enregistré'));
    // Lot 51b : ce qui manque, jamais l'humeur.
    const line = await page.getByRole('heading', { name: 'Bonne nuit' }).evaluate((e) => e.previousElementSibling?.textContent);
    if (line !== 'Pas fait\u00a0: Check-in') report(where.current, 'résumé du soir', `lu « ${line} » au-dessus de « Bonne nuit »`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/journal-bonne-nuit-${VIEWPORTS[vp].width}.png` });

    step('jour passé');
    await button('Jour précédent').click();
    await openTile(page, 'Journal');
    await expectStates(['Lire, pas noté', 'NFP, pas noté', 'Marcher, pas noté']);
    await closeJournal(page);

    // Longue liste : « Enregistrer » reste en bas, la note s'atteint en défilant ; noms trop longs remplacés par leur nombre.
    step('longue liste');
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    await button('Écrire une note').first().waitFor({ timeout: 120_000 });
    await openTile(page, 'Journal');
    await footer();
    await note.scrollIntoViewIfNeeded();
    // Un échec a ses causes, l'autre non : seul le second est nommé. Une cause réglée depuis y reste lisible.
    await expectPrompt('Habitude numéro 11 au nom assez long : pourquoi as-tu échoué ?\nQue changes-tu demain ?');
    const settled = page.getByRole('button', { name: /, cause : flemme, réglée$/ }).filter({ visible: true });
    if ((await settled.count()) !== 1) report(where.current, 'cause réglée', `« flemme, réglée » ${await settled.count()} fois (1 attendue : là où elle est choisie)`);
    const [n, b] = [await note.boundingBox(), await button('Enregistrer ce soir').boundingBox()];
    if (n && b && n.y + n.height > b.y) report(where.current, 'note recouverte', 'la note reste sous « Enregistrer » en bas de la liste');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/journal-longue-liste-${VIEWPORTS[vp].width}.png` });

    // Lot 45a2 : séance prévue et pas faite, mêmes états et mêmes causes ; cochée, elle quitte le journal suivant.
    step('séances');
    const session = 'Séance du soir';
    await page.getByText('Séances du jour', { exact: true }).filter({ visible: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séances absentes', '« Séances du jour » absent'));
    await page.getByRole('checkbox', { name: new RegExp(`^${session}, `) }).filter({ visible: true }).dblclick();
    await button(`${session}, cause : téléphone`).click();
    await expectPrompt('Habitude numéro 11 au nom assez long : pourquoi as-tu échoué ?\nQue changes-tu demain ?');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/journal-seances-${VIEWPORTS[vp].width}.png` });
    /** Journal fermé puis rouvert jusqu'à montrer ce qui est enregistré (`ok`), puis appli relancée : rien d'autre ne le garde. */
    const reopen = async (ok) => {
      for (let i = 0; i < 20; i++) {
        await closeJournal(page);
        await openTile(page, 'Journal');
        if (await ok()) break;
        await page.waitForTimeout(500);
      }
      await page.goto(`${BASE}/`);
      await button('Écrire une note').first().waitFor({ timeout: 120_000 });
      await openTile(page, 'Journal');
    };
    await reopen(async () => (await button(`${session}, cause : téléphone`).getAttribute('aria-selected', { timeout: 500 }).catch(() => null)) === 'true');
    if (!(await states()).includes(`${session}, échec`)) report(where.current, 'séance oubliée', `« ${session}, échec » absent après réouverture`);
    if ((await button(`${session}, cause : téléphone`).getAttribute('aria-selected')) !== 'true') report(where.current, 'cause oubliée', 'la cause de la séance n’est pas retrouvée');
    await tap(session); // pas noté
    await tap(session); // fait : la ligne reste sous le doigt
    if (!(await states()).includes(`${session}, fait`)) report(where.current, 'séance cochée', `« ${session}, fait » absent juste après l’appui`);
    await reopen(async () => !(await states()).some((s) => s.startsWith(session)));
    if ((await states()).some((s) => s.startsWith(session))) report(where.current, 'séance faite', `« ${session} » encore dans le journal une fois faite`);
    await context.close();
  }));
}

/**
 * Lot 45b1 : le lendemain matin. Journal de la veille vide : « Hier soir » s'ouvre après le check-in, une seule fois, et
 * s'enregistre sur la veille ; « Passer » ne note rien ; rien si la veille est remplie. Échec et note la veille : la note
 * est en haut du check-in.
 */
async function lendemainPass(browser) {
  await together(['telephone', 'petit'].map(async (vp) => {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (t) => (where.current = `lendemain · ${VIEWPORTS[vp].width} px · ${t}`);
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const seen = (t) => page.getByText(t, { exact: true }).filter({ visible: true });
    const box = (name, state) => page.getByRole('checkbox', { name: `${name}, ${state}`, exact: true }).filter({ visible: true });
    const pass = button('Passer le journal d’hier soir');
    const note = (label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
    const expect = (loc, what) => loc.first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'élément absent', what));
    const shot = async (name) => {
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/lendemain-${VIEWPORTS[vp].width}-${name}.png` });
    };
    const at = async (time, query = '') => {
      await page.clock.setFixedTime(new Date(`${time}:00+01:00`));
      await page.goto(`${BASE}/${query}`);
      if (query) await waitReady(page);
      await button('Écrire une note').first().waitFor({ timeout: 60_000 });
    };
    /** Check-in rempli et enregistré. */
    const checkIn = async () => {
      await openTile(page, 'Check-in');
      await button('Énergie bonne').click();
      await button('Enregistrer').click();
    };
    /** Rien ne s'ouvre après le check-in : Aujourd'hui est là, sans « Hier soir ». */
    const nothing = async (why) => {
      await page.getByRole('button', { name: 'Quitter le check-in' }).waitFor({ state: 'detached', timeout: 10_000 });
      await page.waitForTimeout(800);
      if (await pass.count()) report(where.current, '« Hier soir » en trop', why);
    };

    step('appli neuve');
    await at('2026-11-23T06:30', '?seed=empty');
    await checkIn();
    await nothing('aucun journal n’a encore été écrit');
    await at('2026-11-23T21:10');
    await openTile(page, 'Journal');
    await addHabits(page, ['Lire', 'NFP']);
    await button('Humeur bien').click();
    await button('Enregistrer ce soir').click();
    await seen('Bonne nuit').waitFor({ timeout: 10_000 });

    step('veille remplie');
    await at('2026-11-24T06:30');
    await checkIn();
    await nothing('le journal de la veille est rempli');

    // Le 24 au soir est oublié ; le 25, il se rattrape.
    step('soir oublié');
    await at('2026-11-25T06:30');
    await openTile(page, 'Check-in');
    if (await button(/^Ta note d’hier soir/).count()) report(where.current, 'note en trop', 'aucune note la veille');
    await closeCheckIn(page);
    await checkIn();
    await expect(pass, '« Passer », après le check-in');
    for (const t of ['Hier soir', 'Pas rempli. Fais-le maintenant.', 'Habitudes d’hier', 'Passer']) await expect(seen(t), t);
    if (await seen('Habitudes du jour').count()) report(where.current, 'mauvais jour', '« Habitudes du jour » pour la veille');
    await box('NFP', 'pas noté').dblclick();
    await button('NFP, cause : téléphone').click();
    const ask = (await note('Hier soir : note').getAttribute('placeholder'))?.replace(/\u00a0/g, ' ');
    if (ask !== 'Que changes-tu aujourd’hui ?') report(where.current, 'texte gris de la note', `lu « ${ask} »`);
    await button('Humeur bof').click();
    const long = 'Téléphone au lit jusqu’à minuit, donc pas de lecture. Aujourd’hui : téléphone dans la cuisine à 21 h, livre posé sur l’oreiller, réveil à part. Si je rate, je note pourquoi tout de suite, sans attendre le lendemain ni me raconter d’histoires.';
    await note('Hier soir : note').fill(long);
    const save = await button('Enregistrer hier soir').boundingBox();
    if (!save || save.y + save.height > VIEWPORTS[vp].height) report(where.current, 'enregistrer hors d’atteinte', '« Enregistrer » sous le bord de l’écran');
    await shot('hier-soir');
    await button('Enregistrer hier soir').click();
    await page.getByRole('button', { name: 'Passer le journal d’hier soir' }).waitFor({ state: 'detached', timeout: 10_000 });

    step('enregistré sur la veille');
    // Humeur visible sur la veille avant de relancer : recharger plus tôt coupait l'écriture sur une machine chargée (lot 45c).
    await button('Jour précédent').click();
    await expect(page.getByText(/humeur bof$/).filter({ visible: true }), '« humeur bof » sur la veille, avant de relancer');
    await at('2026-11-25T06:40'); // appli relancée
    await openTile(page, 'Journal');
    await expect(box('NFP', 'pas noté'), 'NFP pas noté aujourd’hui');
    if (await note('Ce soir : note').inputValue()) report(where.current, 'mauvais jour', 'la note de la veille est sur aujourd’hui');
    await closeJournal(page);
    await button('Jour précédent').click();
    await expect(seen('Hier'), 'le ciel d’hier');
    await expect(page.getByText(/humeur bof$/).filter({ visible: true }), '« humeur bof » sur la veille');
    await openTile(page, 'Journal');
    await expect(box('NFP', 'échec'), 'NFP en échec sur la veille');
    if ((await note('Hier soir : note').inputValue()) !== long) report(where.current, 'note perdue', 'la note n’est pas sur la veille');
    await closeJournal(page);

    // Même matin : la note d'un soir d'échec est en haut du check-in, trois lignes, en entier au toucher.
    step('note de la veille');
    await at('2026-11-25T06:40');
    await openTile(page, 'Check-in');
    const last = button(`Ta note d’hier soir : ${long}`);
    await expect(last, 'la note de la veille au check-in');
    const height = async () => Math.round((await last.boundingBox())?.height ?? 0);
    const folded = await height();
    await button('Modifier le check-in').click();
    await expect(last, 'la note de la veille pendant la saisie');
    await shot('note');
    await last.click();
    await page.waitForTimeout(300);
    if (!((await height()) > folded)) report(where.current, 'note coupée', `la toucher ne la montre pas en entier (${folded} → ${await height()} px)`);
    await shot('note-ouverte');
    await button('Enregistrer').click();
    await nothing('check-in seulement modifié');

    step('passer');
    await at('2026-11-26T06:30');
    await openTile(page, 'Check-in');
    if (await button(/^Ta note d’hier soir/).count()) report(where.current, 'note en trop', 'la note d’avant-hier est rappelée');
    await closeCheckIn(page);
    await checkIn();
    await expect(pass, '« Passer »');
    await pass.click();
    await page.getByRole('button', { name: 'Passer le journal d’hier soir' }).waitFor({ state: 'detached', timeout: 10_000 });
    await page.getByRole('button', { name: 'Quitter le check-in' }).waitFor({ state: 'detached', timeout: 10_000 }); // fin de son fondu
    await expect(button(/^Check-in, \d\d:\d\d, fait$/), 'check-in enregistré');
    await openCheckInEdit(page);
    await button('Enregistrer').click();
    await nothing('déjà passé');
    await button('Jour précédent').click();
    await expect(seen('Hier'), 'le ciel d’hier');
    if (await page.getByText(/humeur/).filter({ visible: true }).count()) report(where.current, 'journal écrit', '« Passer » a noté une humeur');
    await context.close();
  }));
}

// ——— Lot 45c : bilan de challenge, chacune de ses phrases ———
async function challengePass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'challenge' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=challenge`);
  await waitReady(page);
  await page.goto(`${BASE}/objectifs`);
  const reviews = {
    'Méditer 5 fois': ['Tu as lâché vers la fin.', 'Ce que tu changes', /^Échec : moins d'une semaine sur deux réussie\. Repars sur 4 fois/, 'Tu manques le mardi : 4 fois sur 4. Bloque un créneau ce jour-là.', 'Les jours manqués, ton énergie est plus basse. Fais-la plus tôt dans la journée.', 'Tes nuits sont plus courtes avant les jours manqués. Fixe une heure de coucher et tiens-la.', "Tu lâches l'habitude après une journée difficile. Fixe une version courte et tiens-la.", '#fatigue revient les jours manqués. Décide maintenant ce que tu fais ces jours-là.', 'Tu as lâché en fin de challenge. Repars sur un challenge plus court et va au bout.'],
    'Lire 5 fois': ['Même rythme du début à la fin.', 'Habitude tenue à 100 %. Continue, sans date de fin.', 'Tes journées sont plus souvent difficiles après un jour manqué. Fais au moins la version courte.'],
    'Marcher 5 fois': ['Tu as fini plus fort que tu n’as commencé.'],
  };
  for (const [name, texts] of Object.entries(reviews)) {
    where.current = `challenge · ${name}`;
    await page.getByRole('button', { name: `Voir le bilan de ${name}`, exact: true }).filter({ visible: true }).click({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Terminé', exact: true }).filter({ visible: true }).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(800); // fin de la montée de la feuille
    for (const t of texts) await expectText(page, where, t, 'du bilan de challenge');
    for (const t of ['Qu’as-tu bien fait ?', 'Qu’aurais-tu pu faire mieux ?']) if (!(await page.getByPlaceholder(t).count())) report(where.current, 'texte absent', `« ${t} » absent du bilan de challenge`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/challenge-${name.split(' ')[0]}.png` });
    await page.getByRole('button', { name: 'Terminé', exact: true }).filter({ visible: true }).click();
    await page.waitForTimeout(600);
  }
  where.current = 'objectif sans habitude';
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await page.goto(`${BASE}/objectifs`);
  await page.getByRole('button', { name: '+ Nouvel objectif', exact: true }).click({ timeout: 60_000 });
  await page.getByText('Avec une de mes habitudes', { exact: true }).click();
  await page.waitForTimeout(400);
  await expectText(page, where, 'Crée d’abord une habitude, dans l’écran Habitudes.', 'de la fiche d’objectif');
  await check(page, where.current);
  await context.close();
}

// ——— Lot 16c : clavier sur Aujourd'hui (« Ajouter une tâche », note du journal, saisie du check-in) ———
/**
 * Le web n'a pas de clavier à l'écran : on le simule en retirant 45 % de la hauteur de la fenêtre, puis on donne le
 * focus au champ (ce que fait le défilement natif de Screen sur Android). Le champ doit alors tenir entièrement dans la
 * partie visible : il vit dans la zone qui défile, pas dans un bandeau fixe ni derrière un autre élément.
 */
async function clavierPass(browser) {
  const full = VIEWPORTS.petit;
  const kb = { width: full.width, height: Math.round(full.height * 0.55) };
  const visibleIn = async (loc) => {
    const box = await loc.boundingBox();
    // 2 px de tolérance : le navigateur s'arrête au ras du champ (bilan, lot 47) ; sur Android, l'appli laisse 16 px.
    return box && box.y >= 0 && box.y + box.height <= kb.height + 2;
  };
  const cases = [
    ['Ajouter une tâche', '2026-11-25T09:42:00', null, (page) => taskField(page)],
    ['note du journal', '2026-11-25T20:10:00', 'Journal', async (page) => page.getByLabel('Ce soir : note', { exact: true })],
    ['saisie du check-in', '2026-11-25T05:52:00', 'Check-in', async (page) => page.getByRole('button', { name: /^Lever, heure / }).and(page.locator('[aria-selected="true"]'))],
    // Lot 45a2 : champ qui apparaît sous un échec.
    ['nouvelle cause', '2026-11-25T20:10:00', 'Journal', async (page) => {
      await page.getByRole('button', { name: / : ajouter une cause$/ }).filter({ visible: true }).last().click();
      return page.getByLabel('Nouvelle cause', { exact: true });
    }],
    // P3a : heure d'une séance ajoutée au programme (écran Semaines).
    ['heure d’une séance du programme', '2026-11-25T09:42:00', null, async (page) => {
      await page.goto(`${BASE}/programmes`);
      await page.getByRole('button', { name: /^Semaines du programme / }).filter({ visible: true }).first().click();
      await btn(page, '+ Ajouter une séance').click();
      return page.getByLabel('Heure de la séance', { exact: true });
    }],
    // Lot 57a : dernier champ d'un exercice déplié ; « Enregistrer » reste au-dessus du clavier.
    ['note d’un exercice', '2026-11-25T09:42:00', null, async (page) => {
      await page.goto(`${BASE}/?seed=programme-regle`);
      await waitReady(page);
      await page.goto(`${BASE}/seances`);
      await page.getByRole('button', { name: 'Programme, semaine 3 sur 4' }).filter({ visible: true }).click({ timeout: 60_000 });
      await page.getByRole('button', { name: /^Pull A, Mercredi/ }).filter({ visible: true }).click();
      await page.getByRole('button', { name: /^Gainage, / }).filter({ visible: true }).click();
      return page.getByLabel('Note pour Gainage', { exact: true });
    }],
    // Lot 58a : les répétitions sur place ; « Valider la série » reste au-dessus du clavier.
    ['répétitions de la série en cours', '2026-11-25T09:42:00', null, async (page) => {
      await page.goto(`${BASE}/?seed=programme-regle`);
      await waitReady(page);
      await page.goto(`${BASE}/seances`);
      await btn(page, 'Commencer Pull A').click({ timeout: 60_000 });
      return page.getByLabel('Répétitions', { exact: true });
    }],
    // Lot 47 : dernier champ du bilan, dans sa feuille (onglet Semaine).
    ['bilan de la semaine', '2026-11-25T20:10:00', null, async (page) => {
      await page.goto(`${BASE}/semaine`);
      await page.getByRole('button', { name: 'Bilan à écrire', exact: true }).filter({ visible: true }).click({ timeout: 60_000 });
      return page.getByLabel('Que changes-tu la semaine prochaine ?', { exact: true });
    }],
    // Lot 24 : fiche ouverte par le « + » des habitudes, par-dessus le journal ; le champ et « Ajouter » restent au-dessus du clavier.
    ['Nouvelle habitude', '2026-11-25T20:10:00', 'Journal', async (page) => {
      await openNewHabitFull(page);
      return habitName(page);
    }],
    // Lot 56b : les derniers champs de la fiche, « Démarrer petit » allumé.
    ['Allure d’une habitude', '2026-11-25T20:10:00', null, async (page) => {
      await page.goto(`${BASE}/analyse-habitudes`);
      await page.getByRole('button', { name: /^Lecture 20 pages : / }).filter({ visible: true }).click({ timeout: 60_000 });
      await btn(page, 'Gérer Lecture 20 pages').click();
      await btn(page, 'Modifier : Lecture 20 pages').click();
      await page.getByRole('switch', { name: 'Démarrer petit' }).filter({ visible: true }).click();
      return page.getByLabel('Unité', { exact: true });
    }],
  ];
  const one = async ([name, time, open, field]) => {
    const context = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: `clavier · ${name}` };
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(time));
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
    if (open) await openTile(page, open);
    const loc = (await field(page)).filter({ visible: true }).first();
    await loc.waitFor({ timeout: 30_000 });
    await page.setViewportSize(kb);
    await page.waitForTimeout(300);
    await loc.scrollIntoViewIfNeeded();
    await loc.click();
    await loc.focus();
    await page.waitForTimeout(800);
    if (!(await visibleIn(loc))) report(where.current, 'champ sous le clavier', `« ${name} » est caché par le clavier simulé (${kb.height} px visibles, bas du champ à ${(await loc.boundingBox().then((b) => b && b.y + b.height))?.toFixed(1)} px)`);
    if (name === 'Nouvelle habitude' && !(await visibleIn(btn(page, 'Commencer'))))
      report(where.current, 'bouton sous le clavier', `« Commencer » est caché par le clavier simulé (${kb.height} px visibles)`);
    // Lot 45a1 : « Enregistrer » reste sous la note, au-dessus du clavier, sans la recouvrir.
    if (name === 'note du journal') {
      const save = page.getByRole('button', { name: 'Enregistrer ce soir', exact: true });
      if (!(await visibleIn(save))) report(where.current, 'bouton sous le clavier', '« Enregistrer » du journal est caché par le clavier simulé');
      const [n, b] = [await loc.boundingBox(), await save.boundingBox()];
      if (n && b && n.y + n.height > b.y) report(where.current, 'note recouverte', `« Enregistrer » recouvre la note de ${Math.round(n.y + n.height - b.y)} px`);
    }
    if (name === 'note d’un exercice') {
      // Rien d'écrit : le bouton propose encore de commencer. Il devient « Enregistrer » dès la première lettre.
      await loc.fill('Coudes serrés');
      await btn(page, 'Enregistrer').waitFor({ timeout: 10_000 });
      const [n, b] = [await loc.boundingBox(), await btn(page, 'Enregistrer').boundingBox()];
      if (!b || b.y + b.height > kb.height + 2) report(where.current, 'bouton sous le clavier', '« Enregistrer » de la séance est caché par le clavier simulé');
      else if (n && n.y + n.height > b.y) report(where.current, 'note recouverte', '« Enregistrer » recouvre la note de l’exercice');
    }
    await page.screenshot({ path: `${OUT}/clavier-${name.replace(/ /g, '-')}.png` });
    await context.close();
  };
  // Cas indépendants (chacun sa page et sa base) : trois à la fois.
  await together([0, 1, 2].map(async (n) => {
    for (let i = n; i < cases.length; i += 3) await one(cases[i]);
  }));
}

// ——— Lot 44b : Aujourd'hui sous le ciel, à plusieurs moments de la journée ———
async function aujourdhuiPass(browser) {
  const moments = [
    ['matin avant check-in', 'extreme', '2026-11-25T06:52:00', null],
    ['journée', 'extreme', '2026-11-25T10:42:00', null],
    ['soir', 'extreme', '2026-11-25T21:10:00+01:00', null], // heure de Paris fixée : « Règle… » (21:00 – 22:00) en cours
    ['soir, journal ouvert', 'extreme', '2026-11-25T21:10:00', 'Journal'],
    ['journée vide', 'empty', '2026-11-28T10:42:00', null],
  ];
  for (const vp of ['maquette', 'petit'])
    for (const [name, seed, time, open] of moments) {
      const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
      const page = await context.newPage();
      const where = { current: `aujourdhui · ${VIEWPORTS[vp].width} px · ${name}` };
      watchConsole(page, where);
      await page.clock.setFixedTime(new Date(time));
      await page.goto(`${BASE}/?seed=${seed}`);
      await waitReady(page);
      await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
      await page.waitForTimeout(600);
      if (open) await openTile(page, open);
      // Le ciel porte un titre et un seul.
      const titles = await page.getByRole('heading').filter({ visible: true }).allTextContents();
      // Journal ouvert en plein écran (lot 45a1) : son titre s'ajoute à celui du ciel, derrière lui.
      if (titles.length !== (open ? 2 : 1)) report(where.current, 'titre du ciel', `${titles.length} titres (${open ? 2 : 1} attendu) : ${titles.join(' / ')}`);
      // Un seul bouton jaune visible.
      const yellow = await yellowButtons(page);
      if (yellow.length > 1) report(where.current, 'plusieurs boutons jaunes', yellow.join(', '));
      if (!open && name !== 'journée vide' && yellow.length !== 1) report(where.current, 'bouton jaune absent', 'pas de bouton jaune pour l’activité en cours');
      // Une activité commencée dit jusqu'à quand elle dure, sans être coupée.
      const until = await page.getByText(/^Jusqu’à /).filter({ visible: true }).evaluateAll((els) => els.map((e) => ({ text: e.textContent, cut: e.scrollWidth > e.clientWidth + 1 })));
      if (['journée', 'soir'].includes(name) && until.length !== 1) report(where.current, 'heure de fin absente', '« Jusqu’à 11:00 » absent du ciel');
      for (const x of until) if (x.cut || !/^Jusqu’à \d\d:\d\d$/.test(x.text)) report(where.current, 'heure de fin coupée', `« ${x.text} »`);
      // Aucune tâche pas faite masquée : chacune visible en entier (pas de texte coupé, pas de « +N »).
      const hidden = await page.getByRole('button', { name: /, sans horaire\. Ouvrir$/ }).evaluateAll((els) =>
        els.filter((e) => !e.checkVisibility() || [...e.querySelectorAll('div')].some((t) => t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1)).map((e) => e.getAttribute('aria-label')),
      );
      for (const h of hidden) report(where.current, 'tâche masquée', h);
      const unchecked = await page.getByRole('checkbox', { name: /^Marquer .* comme fait$/, checked: false }).count();
      const shown = await page.getByRole('button', { name: /, sans horaire\. Ouvrir$/ }).count();
      if (shown < unchecked) report(where.current, 'tâche masquée', `${unchecked} tâches pas faites, ${shown} affichées`);
      // Tailles de texte : 11 à 16 px (titre du ciel excepté ; signes seuls et icônes au trait aussi : + ‹ ›).
      const sizes = await page.evaluate(() => {
        const out = [];
        for (const e of document.querySelectorAll('div, span')) {
          if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
          if (!e.checkVisibility() || e.closest('[role=tablist], nav, [role=dialog]')) continue;
          const r = e.getBoundingClientRect();
          if (r.bottom < 0 || r.top > innerHeight) continue;
          const t = e.textContent.trim();
          if (/^[+‹›⌄⌃✓!]$|^\p{Co}$/u.test(t)) continue; // \p{Co} : icône de la collection (lot 38)
          const f = parseFloat(getComputedStyle(e).fontSize);
          if (f < 11 || (f > 16 && !(e.closest('[role=heading], h1, h2') && (f === 40 || f === 26)))) out.push(`${t.slice(0, 30)} : ${f} px`);
        }
        return [...new Set(out)];
      });
      for (const z of sizes) report(where.current, 'taille de texte', z);
      // Aucun cadre dans un cadre (bordure complète ou aplat, au moins 60 × 40 px).
      const nested = await page.evaluate(() => {
        const framed = (e) => {
          const st = getComputedStyle(e);
          const r = e.getBoundingClientRect();
          if (r.width < 60 || r.height < 40 || !e.checkVisibility()) return false;
          const border = ['Top', 'Right', 'Bottom', 'Left'].every((k) => parseFloat(st[`border${k}Width`]) > 0 && !/rgba\(.*, 0\)|transparent/.test(st[`border${k}Color`]));
          const bg = st.backgroundColor !== 'rgba(0, 0, 0, 0)' && st.backgroundColor !== 'transparent' && st.backgroundColor !== 'rgb(11, 11, 12)';
          return border || (bg && parseFloat(st.borderTopLeftRadius) > 0);
        };
        const out = [];
        for (const e of document.querySelectorAll('div')) {
          if (!framed(e) || e.closest('nav, [role=dialog]')) continue;
          const parent = e.parentElement?.closest('div');
          let p = parent;
          while (p && p !== document.body) {
            if (framed(p) && p.getBoundingClientRect().height < innerHeight * 0.9) {
              out.push((e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 40));
              break;
            }
            p = p.parentElement;
          }
        }
        return [...new Set(out)];
      });
      for (const n of nested) report(where.current, 'cadre dans un cadre', n);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/aujourdhui-${VIEWPORTS[vp].width}-${name.replace(/[ ,]+/g, '-')}.png`, fullPage: true });
      await context.close();
    }
}

/**
 * Lot 47 : onglet Semaine, sur la semaine de la maquette (vendredi). Hauteur et couleur des soleils, lignes alignées sous
 * eux, jour en deux lignes, liens, bilan ouvert depuis Aujourd'hui le dimanche ; tout tient sans défiler en 393 × 713 utiles.
 */
async function semainePass(browser) {
  const phone = { width: 393, height: 763 }; // 713 utiles + 50 de barre d'onglets
  await together([phone, VIEWPORTS.petit].map(async (viewport) => {
    const context = await browser.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: `semaine · ${viewport.width} px` };
    watchConsole(page, where);
    const step = (s) => (where.current = `semaine · ${viewport.width} px · ${s}`);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const shot = (name) => page.screenshot({ path: `${OUT}/semaine-${viewport.width}-${name}.png` });
    const same = (what, got, want) => JSON.stringify(got) !== JSON.stringify(want) && report(where.current, what, `${JSON.stringify(want)} attendu, lu ${JSON.stringify(got)}`);
    const clean = (s) => s.replace(/\u00a0/g, ' ');
    const title = async (want) => {
      const h = page.getByRole('heading', { name: want, exact: true }).filter({ visible: true });
      await h.waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'titre', `« ${want} » attendu dans le ciel`));
    };
    const fact = async (name, want) => {
      await button(new RegExp(`^${name} : `)).click();
      const read = await button(/Ouvrir le détail du jour$/).innerText();
      same('jour en deux lignes', clean(read).split('\n').filter(Boolean), want);
    };

    step('vendredi');
    await page.clock.setFixedTime(new Date('2026-11-27T17:00:00+01:00'));
    await page.goto(`${BASE}/?seed=semaine`);
    await waitReady(page);
    await page.goto(`${BASE}/semaine`);
    await title('63\u00a0%'); // 5 faites sur 8, vendredi pas compté
    await page.waitForTimeout(500);
    await check(page, where.current);
    await shot('vendredi');
    // Soleils : [libellé, centre x, bas, couleur du fond]. Le disque est le dernier élément de la case.
    const suns = await button(/^\S+ \d+ novembre : /).evaluateAll((els) => els.map((e) => {
      const box = e.firstElementChild;
      const disc = box.lastElementChild;
      const r = disc.getBoundingClientRect();
      return { label: e.getAttribute('aria-label').replace(/\u00a0/g, ' '), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), size: Math.round(r.width), bg: getComputedStyle(disc).backgroundColor, ring: box.childElementCount > 1 };
    }));
    same('soleils', suns.map((s) => s.label.replace(/ novembre/, '')), ['Lundi 23 : planning tenu à 67 %', 'Mardi 24 : planning tenu à 100 %', 'Mercredi 25 : rien de prévu', 'Jeudi 26 : planning tenu à 0 %', 'Vendredi 27 : planning tenu à 50 % pour l’instant', 'Samedi 28 : à venir', 'Dimanche 29 : à venir']);
    const [YELLOW, RED, NONE] = ['rgb(255, 210, 63)', 'rgb(255, 138, 117)', 'rgba(0, 0, 0, 0)'];
    same('couleur des soleils', suns.map((s) => s.bg), [YELLOW, YELLOW, NONE, RED, YELLOW, NONE, NONE]);
    same('taille des soleils', suns.map((s) => s.size), [28, 28, 14, 28, 28, 28, 28]);
    if (!(suns[1].y < suns[0].y && suns[0].y < suns[4].y && suns[4].y < suns[3].y)) report(where.current, 'hauteur des soleils', suns.map((s) => s.y).join(', '));
    // Lignes : une case par jour, alignée sous son soleil (à 1 px près). Une case vide n'a pas de hauteur : tri sur la largeur.
    const rows = await page.locator('[aria-label*=" novembre : "]:not([role=button])').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().width).map((e) => {
      const r = e.getBoundingClientRect();
      return { text: e.getAttribute('aria-label').split(' : ')[1], shown: e.innerText.trim(), x: r.left + r.width / 2 };
    }));
    if (rows.length !== 28) report(where.current, 'lignes', `${rows.length} cases au lieu de 28`);
    rows.forEach((r, i) => Math.abs(r.x - suns[i % 7].x) > 1 && report(where.current, 'alignement', `case ${i} à ${Math.round(r.x)} px, soleil à ${suns[i % 7].x}`));
    same('séances', rows.slice(0, 7).map((r) => r.text), ['séance faite', 'séance aucune', 'séance aucune', 'séance échec', 'séance prévue', 'séance prévue', 'séance aucune']);
    same('nuits', rows.slice(7, 14).map((r) => r.shown), ['6:50', '7:10', '7:20', '5:10', '6:40', '', '']);
    same('habitudes', rows.slice(14, 21).map((r) => r.shown), ['3/3', '2/3', '3/3', '1/3', '–', '', '']);
    same('humeurs', rows.slice(21).map((r) => r.text), ['humeur bien', 'humeur bien', 'humeur super', 'humeur difficile', 'soir pas écrit', 'à venir', 'à venir']);
    const slack = await button('Objectifs').evaluate((e) => Math.round((document.querySelector('[role=tablist], nav')?.getBoundingClientRect().top ?? innerHeight) - e.getBoundingClientRect().bottom));
    if (viewport === phone && slack < 0) report(where.current, 'écran qui défile', `« Objectifs » dépasse de ${-slack} px : tout doit tenir sans défiler`);

    step('jours');
    await fact('Lundi 23 novembre', ['Lundi, 67 %', '1 activité pas faite.']);
    await fact('Mardi 24 novembre', ['Mardi, 100 %', 'Bonne nuit (7 h 10) et une soirée bien.']);
    await fact('Mercredi 25 novembre', ['Mercredi', 'Rien de prévu.']);
    await fact('Jeudi 26 novembre', ['Jeudi, 0 %', 'Push B : échec. 2 habitudes en échec.']);
    await check(page, where.current);
    await shot('jeudi');
    await fact('Vendredi 27 novembre', ['Vendredi, 50 %', '1 sur 2 pour l’instant.']);
    await fact('Samedi 28 novembre', ['Samedi', '1 activité prévue.']);

    step('bilan');
    await button('Bilan à écrire').click();
    const change = page.getByLabel('Que changes-tu la semaine prochaine ?', { exact: true });
    await change.waitFor({ timeout: 15_000 });
    await page.waitForTimeout(600);
    await expectText(page, where, 'Téléphone hors de la chambre', 'du bilan (engagement de la semaine dernière)');
    await check(page, where.current);
    await shot('bilan');
    await change.fill('Couché avant 23 h');
    await page.mouse.click(20, 20);
    await button('Bilan écrit').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'bilan', '« Bilan écrit » attendu après la réponse'));

    step('liens');
    for (const [name, path, back] of [['Habitudes. Ouvrir le suivi', '/analyse-habitudes', 'Habitudes'], ['Objectifs', '/objectifs', 'Objectifs']]) {
      await button(name).click();
      await page.waitForURL(new RegExp(`${path}`), { timeout: 15_000 }).catch(() => report(where.current, 'lien', `« ${name} » n’ouvre pas ${path}`));
      await page.getByText(back, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15_000 });
      if (back === 'Habitudes') {
        // Ouvert sur la semaine ; jeudi, l'échec de Méditation et de NFP est un ✕.
        const cross = page.locator('[aria-label="Jeudi 26 novembre : échec"], [aria-label="jeudi 26 novembre : échec"]').filter({ visible: true });
        await cross.first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'échec', 'l’échec de jeudi n’est pas montré dans la vue Semaine'));
        if ((await cross.count()) !== 2) report(where.current, 'échec', `${await cross.count()} échecs jeudi (2 attendus)`);
        else if (!(await cross.first().locator('img').count())) report(where.current, 'échec', 'pas de ✕ pour l’échec');
        await check(page, `${where.current} · Habitudes`);
        await shot('habitudes');
      }
      await button('Retour').click();
      await page.waitForURL(/\/semaine/, { timeout: 15_000 }).catch(() => report(where.current, 'retour', `le retour depuis ${path} ne ramène pas à Semaine`));
    }

    step('semaine dernière');
    await button('Semaine précédente').click();
    await title('50\u00a0%');
    await expectText(page, where, 'Planning tenu, semaine dernière', 'du ciel');
    await check(page, where.current);
    await button(/Revenir à cette semaine$/).click();
    await title('63\u00a0%');

    // Dimanche : « Faire », sur Aujourd'hui, ouvre directement le bilan (celui de cette semaine est vidé d'abord).
    step('dimanche');
    await button('Bilan écrit').click();
    await change.waitFor({ timeout: 15_000 });
    await page.waitForTimeout(500);
    await change.fill('');
    await page.mouse.click(20, 20);
    await button('Bilan à écrire').waitFor({ timeout: 15_000 });
    await page.clock.setFixedTime(new Date('2026-11-29T18:00:00+01:00'));
    await gotoToday(page);
    await button('Faire le bilan de la semaine').click();
    await change.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'bilan', '« Faire » n’ouvre pas le bilan'));
    await context.close();
  }));
}

/**
 * Lot 44b : le ciel. Le soleil monte à chaque étape faite (et tout de suite si Android réduit les animations), un seul
 * bouton jaune ou aucun, le soir et la routine finie tiennent sans défiler sur le téléphone (393 × 713 utiles), le soleil
 * est du côté d'aujourd'hui les autres jours, chaque activité reste à sa place et se coche d'un appui (lot 51), le check-in s'ouvre en plein écran.
 */
async function cielPass(browser) {
  const phone = { width: 393, height: 763 }; // 713 utiles + 50 de barre d'onglets
  await together([phone, VIEWPORTS.petit].map(async (viewport) => {
    const context = await browser.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const step = (s) => (where.current = `ciel · ${viewport.width} px · ${s}`);
    const load = async (time, seed) => {
      await page.clock.setFixedTime(new Date(`2026-11-25T${time}:00+01:00`));
      await page.goto(`${BASE}/${seed ? `?seed=${seed}` : ''}`);
      if (seed) await waitReady(page);
      await button('Écrire une note').first().waitFor({ timeout: 120_000 });
      await page.waitForTimeout(1200);
    };
    /** Titre, ligne au-dessus et bouton jaune du ciel. */
    const hero = async (title, sub, yellow) => {
      const h = page.getByRole('heading').filter({ visible: true }).first();
      const ok = (r) => r[0] === title && (typeof sub === 'string' ? r[1] === sub : sub.test(r[1]));
      let read = [];
      for (let i = 0; i < 40 && !ok(read); i++) {
        if (i) await page.waitForTimeout(250);
        read = await h.evaluate((e) => [e.textContent, e.previousElementSibling?.textContent ?? '']);
      }
      if (!ok(read)) report(where.current, 'titre du ciel', `« ${sub} / ${title} » attendu, lu « ${read[1]} / ${read[0]} »`);
      const y = await settledYellow(page, yellow ? [yellow] : []);
      if (y.length !== (yellow ? 1 : 0) || (yellow && y[0] !== yellow)) report(where.current, 'bouton jaune', `${yellow ? `« ${yellow} » attendu seul` : 'aucun attendu'}, trouvé ${y.join(', ') || 'aucun'}`);
    };
    /** Centre du soleil ou de la lune à l'écran. */
    const sun = () => page.locator('[data-decor="ciel"]').filter({ visible: true }).first().evaluate((sky) => {
      const disc = [...sky.children].find((e) => e.offsetWidth === 0 && e.offsetHeight === 0);
      const [r, box] = [disc.getBoundingClientRect(), sky.getBoundingClientRect()]; // l'écran a pu défiler
      return { x: Math.round(r.left - box.left), y: Math.round(r.top - box.top) };
    });
    const fits = async () => {
      const slack = await button('Écrire une note').first().evaluate((e) => {
        const tabs = document.querySelector('[role=tablist], nav')?.getBoundingClientRect().top ?? innerHeight;
        // La ligne du rappel de sauvegarde (44 px) n'est là que dans ces données : elle ne compte pas.
        const backup = [...document.querySelectorAll('[aria-label$=": ouvrir Sauvegarde"]')].filter((x) => x.checkVisibility()).length * 52;
        return Math.round(tabs + backup - e.getBoundingClientRect().bottom);
      });
      if (viewport === phone && slack < 0) report(where.current, 'écran qui défile', `les notes dépassent de ${-slack} px : tout doit tenir sans défiler`);
    };
    /** Lot 44f : lignes éclairées (texte jaune sur la lumière rasante, d'un bord à l'autre de l'écran) ; `null` : aucune. */
    const lit = async (text) => {
      const rows = await page.getByRole('button').filter({ visible: true }).evaluateAll((els) =>
        els.filter((e) => /90deg/.test(getComputedStyle(e).backgroundImage)).map((e) => {
          const r = e.getBoundingClientRect();
          const colors = new Set([...e.querySelectorAll('*')].filter((x) => [...x.childNodes].some((n) => n.nodeType === 3)).map((x) => getComputedStyle(x).color));
          return { text: e.innerText.replace(/\s+/g, ' ').trim(), full: r.left <= 0 && r.right >= innerWidth, tall: Math.round(r.height), colors: [...colors].join('/') };
        }),
      );
      if (rows.map((r) => r.text).join(' | ') !== (text ?? '')) report(where.current, 'ligne éclairée', `« ${text ?? 'aucune'} » attendu, lu « ${rows.map((r) => r.text).join(' | ') || 'aucune'} »`);
      for (const r of rows) if (!r.full || r.tall !== 44 || r.colors !== 'rgb(255, 210, 63)') report(where.current, 'ligne éclairée', `bord à bord : ${r.full}, hauteur ${r.tall}, couleurs ${r.colors}`);
    };
    const shot = async (name) => {
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/ciel-${viewport.width}-${name}.png` });
    };

    /** Lot 51b : aucune étoile à hauteur de la date, des boutons du haut ou du titre, même sur deux lignes ; ni hors du ciel. */
    const stars = async () => {
      const bad = await page.locator('[data-decor="ciel"]').filter({ visible: true }).first().evaluate((sky) => {
        const title = [...document.querySelectorAll('[role=heading], h1, h2')].find((e) => e.checkVisibility()).getBoundingClientRect();
        const all = [...sky.querySelectorAll('div')].filter((e) => e.offsetWidth > 0 && e.offsetWidth <= 3).map((e) => e.getBoundingClientRect());
        const bottom = Math.max(title.bottom, title.top + 68);
        return all.length === 8 ? all.filter((r) => r.top < bottom || r.bottom > sky.getBoundingClientRect().bottom).map((r) => `${Math.round(r.left)}, ${Math.round(r.top)} (titre jusqu’à ${Math.round(bottom)})`) : [`${all.length} étoiles au lieu de 8`];
      });
      for (const b of bad) report(where.current, 'étoile mal placée', b);
    };
    /** Lot 51b : rangée des étapes dans les marges, faites en coche grise, une seule en jaune (`on`), nom inconnu en rond vide. */
    const stepsRow = async (on) => {
      const row = page.getByRole('button', { name: /^(Check-in|Respiration|Push ups|Boire un verre d’eau)(, fait|, en cours)?$/ }).filter({ visible: true });
      // L'image d'une icône arrive un instant après son bouton ; si elle manque vraiment, la lecture qui suit le signale.
      for (let i = 0; i < 25 && (await row.filter({ has: page.locator('img') }).count()) < 4; i++) await page.waitForTimeout(200);
      const cells = await row.evaluateAll((els) =>
        els.map((e) => ({
          name: e.getAttribute('aria-label'),
          icon: /\/icones\/([a-z-]+)/.exec(e.querySelector('img')?.src ?? '')?.[1],
          color: e.querySelector('feFlood')?.getAttribute('flood-color')?.toUpperCase(),
          left: e.getBoundingClientRect().left,
          right: e.getBoundingClientRect().right,
          // Largeur du plus long mot, comparée à celle de la case.
          cut: e.lastElementChild.scrollWidth > e.lastElementChild.clientWidth + 1 || e.lastElementChild.scrollHeight > e.lastElementChild.clientHeight + 1,
        })),
      );
      if (cells.length !== 4) return report(where.current, 'étapes', `${cells.length} étapes lues au lieu de 4`);
      const yellow = cells.filter((x) => x.color === '#FFD23F').map((x) => x.name).join(', ');
      if (yellow !== on) report(where.current, 'étape en jaune', `« ${on} » attendu seul, lu « ${yellow} »`);
      for (const x of cells) {
        if (x.name.endsWith(', fait') && x.icon !== 'coche') report(where.current, 'étape faite', `« ${x.name} » : icône « ${x.icon} »`);
        if (x.name.startsWith('Boire') && !x.name.endsWith(', fait') && x.icon !== 'rond') report(where.current, 'icône par défaut', `« ${x.name} » : « ${x.icon} » (rond vide attendu)`);
        if (x.left < 23.5 || x.right > viewport.width - 23.5) report(where.current, 'étapes hors des marges', `« ${x.name} » de ${Math.round(x.left)} à ${Math.round(x.right)}`);
        if (x.cut) report(where.current, 'nom d’étape coupé', x.name);
      }
    };

    // a) La routine, étape par étape : le soleil monte à chaque fois.
    step('lever');
    await load('06:40', 'routine');
    await hero('Check-in', 'Routine du matin', 'Commencer : Check-in');
    await stars();
    await stepsRow('Check-in, en cours');
    await shot('nuit');
    const heights = [(await sun()).y];
    await button('Commencer : Check-in').click();
    step('check-in en plein écran');
    await button('Quitter le check-in').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(500);
    if (await page.locator('[role=dialog]').locator('input, textarea').count()) report(where.current, 'champ de saisie', 'un champ ouvrirait le clavier sur le check-in');
    if (viewport === phone && !(await page.getByRole('button', { name: 'Enregistrer', exact: true }).evaluate((e) => e.getBoundingClientRect().bottom <= innerHeight))) report(where.current, 'bouton hors écran', '« Enregistrer » n’est pas visible sans défiler');
    await shot('check-in');
    await closeCheckIn(page);
    await hero('Check-in', 'Routine du matin', 'Commencer : Check-in');
    await button('Commencer : Check-in').click();
    await button('Énergie bonne').click();
    await button('Enregistrer').click();
    step('lever');
    for (const [i, name] of ['Respiration', 'Push ups', 'Boire un verre d’eau'].entries()) {
      await hero(name, `Routine du matin, ${i + 1} sur 4`, `${i === 2 ? 'Fait' : 'Continuer'} : ${name}`);
      await page.waitForTimeout(1200);
      heights.push((await sun()).y);
      await stepsRow(`${name}, en cours`);
      if (i === 1) await shot('milieu');
      await longPress(page, button(new RegExp(`^${name}(, en cours)?$`)));
      await button(`Fait : ${name}`).last().click();
    }
    await button('Routine du matin, faite').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'routine finie', 'ligne « Routine du matin, faite » absente'));
    await page.waitForTimeout(1200);
    heights.push((await sun()).y);
    if (heights.length !== 5 || heights.some((h, i) => i && h > heights[i - 1] - 10)) report(where.current, 'soleil', `il ne monte pas à chaque étape : ${heights.join(', ')}`);
    step('routine finie');
    await hero('Respiration', 'Routine faite, à 07:00', 'Fait : Respiration');
    await lit('Respiration 07:00');
    await fits();
    await shot('plein-jour');

    // b) L'activité du moment est dans le ciel et, éclairée, dans la liste (lot 44f) ; les deux l'ouvrent ; appui long : ses actions, une fois.
    step('activité du moment');
    await load('10:00');
    await hero('Travail au bureau', 'Jusqu’à 17:00', 'Terminé : Travail au bureau');
    const work = button(/^Travail au bureau, 09:00 à 17:00/);
    if ((await work.count()) !== 1) report(where.current, 'activité en double', `ligne « Travail au bureau » ${await work.count()} fois (une seule)`);
    await lit('Travail au bureau en cours');
    await fits();
    const title = button('Activité du moment : Travail au bureau. Ouvrir');
    await longPress(page, title);
    if ((await button('Modifier : Travail au bureau').count()) !== 1) report(where.current, 'menu en double', `${await button('Modifier : Travail au bureau').count()} menu(s) après l’appui long sur le titre du ciel (1 attendu)`);
    await closePanel(page, 'Modifier : Travail au bureau');
    await longPress(page, work);
    await button('Modifier : Travail au bureau').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'menu absent', 'l’appui long sur la ligne ne montre pas ses actions'));
    if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'toucher au relâcher', 'relâcher l’appui long a ouvert la fiche');
    await shot('actions');
    await closePanel(page, 'Modifier : Travail au bureau');
    await title.click();
    await page.getByLabel('Titre du bloc').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'fiche fermée', 'toucher le titre n’ouvre pas l’activité'));
    await page.waitForTimeout(600); // la feuille finit de s'ouvrir
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);

    // c) Lot 51 : chaque activité reste à sa place ; un appui la coche, un second l'annule, même très rapprochés.
    step('appui simple');
    const names = () => page.getByRole('button', { name: /^(Respiration|Pompes du matin|Travail au bureau|Journal|Méditation du soir), \d\d:/ }).filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label').split(',')[0]).join());
    const mark = async (row, icon, color, titleColor, right) => {
      await row.first().waitFor({ timeout: 10_000 }).catch(() => {});
      if ((await row.count()) !== 1) return report(where.current, 'ligne absente', `${row} : ${await row.count()} fois (une attendue)`);
      const m = await rowMark(row);
      if (m.icon !== icon || m.color.toUpperCase() !== color || (titleColor && m.title !== titleColor) || m.right !== right) report(where.current, 'signe de la ligne', `${icon} ${color} ${titleColor} « ${right} » attendu, lu ${JSON.stringify(m)}`);
    };
    const [GREY, WHITE, MISS] = await page.evaluate(() => {
      const row = [...document.querySelectorAll('[role=button]')].find((e) => /^Journal, 21:00$/.test(e.getAttribute('aria-label') ?? '') && e.checkVisibility());
      return [getComputedStyle(row.children[2]).color, getComputedStyle(row.children[1].firstElementChild).color, '#FF8A75'];
    });
    const hex = (rgb) => '#' + rgb.match(/\d+/g).slice(0, 3).map((x) => Number(x).toString(16).padStart(2, '0')).join('').toUpperCase();
    const order = await names();
    const before = await work.boundingBox();
    await work.click();
    await mark(button('Travail au bureau, 09:00 à 17:00, fait. Décocher'), 'coche', hex(GREY), GREY, '');
    await shot('faites');
    if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'fiche ouverte', 'un appui simple a ouvert la fiche au lieu de cocher');
    if ((await names()) !== order) report(where.current, 'activité déplacée', `« ${order} » attendu, lu « ${await names()} »`);
    // Le bouton jaune vient de disparaître : la ligne ne bouge pas, un second appui tombe sur elle.
    const after = await work.boundingBox();
    if (Math.abs(after.y - before.y) > 1) report(where.current, 'liste qui saute', `la ligne cochée a bougé de ${Math.round(after.y - before.y)} px`);
    await work.click();
    await button('Travail au bureau, 09:00 à 17:00, en cours. Cocher').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'appui non annulé', 'un second appui ne décoche pas'));
    await work.evaluate((e) => (e.click(), e.click()));
    await page.waitForTimeout(1000);
    if (!(await button('Travail au bureau, 09:00 à 17:00, en cours. Cocher').count())) report(where.current, 'appui non annulé', 'deux appuis très rapprochés laissent l’activité cochée');
    // Séance et pratique : l'appui ouvre, sans rien cocher.
    await button('Pompes du matin, 07:30 à 07:45, pas fait. Ouvrir').click();
    await page.getByRole('dialog').first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance fermée', 'toucher une séance ne l’ouvre pas'));
    await page.waitForTimeout(600);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    if (!(await button('Pompes du matin, 07:30 à 07:45, pas fait. Ouvrir').count())) report(where.current, 'séance cochée', 'toucher une séance a changé son état');

    // La routine finie : une ligne grise, sans « faite » ni flèche.
    step('routine finie, repliée');
    await mark(button('Routine du matin, faite'), 'coche', hex(GREY), GREY, '');
    await button('Routine du matin, faite').click();
    await button('Push ups, fait').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'étapes absentes', 'toucher la routine finie ne montre pas ses étapes'));
    await stepsRow('');
    await shot('etapes');
    await button('Routine du matin, faite').click();
    await button('Push ups, fait').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'étapes restées', 'toucher de nouveau ne les replie pas'));

    // d) Pas fait : « ! » et titre du ciel, le plus ancien d'abord ; tout fait : temps libre.
    step('pas fait');
    await load('17:45');
    await hero('Respiration', 'Pas fait. Journal à 21:00', null);
    await lit(null);
    await mark(button('Respiration, 07:00 à 07:10, pas fait. Cocher'), 'pas-fait', MISS, WHITE, '07:00');
    for (const old of ['non fait', 'fait', 'Replier']) if (await page.getByText(old, { exact: true }).filter({ visible: true }).count()) report(where.current, 'reste de l’ancienne liste', `« ${old} » encore écrit`);
    await fits();
    await shot('pas-fait');
    await button('Respiration, 07:00 à 07:10, pas fait. Cocher').click();
    await hero('Pompes du matin', 'Pas fait. Journal à 21:00', null);
    await longPress(page, button(/^Pompes du matin, /));
    await button('Fait : Pompes du matin').click();
    await hero('Travail au bureau', 'Pas fait. Journal à 21:00', null);
    await work.click();
    step('temps libre');
    await hero('Temps libre', 'Journal à 21:00', null);
    await lit(null);
    await fits();
    await shot('temps-libre');
    step('soir');
    await load('21:10');
    await hero('Journal', 'Fais le point sur ta journée.', 'Écrire : Journal');
    await lit('Journal 21:00');
    await fits();
    await stars();
    await shot('soir');
    // Lot 51b : au-dessus de « Bonne nuit », ce qui n'est pas fait d'abord.
    step('bonne nuit');
    await load('21:45'); // la méditation de 21:30 est passée, pas faite
    await button('Écrire : Journal').click();
    await button('Humeur bien').click();
    await button('Enregistrer ce soir').click();
    await hero('Bonne nuit', 'Pas fait\u00a0: Méditation du soir', null);
    await stars();
    await shot('bonne-nuit-pas-fait');
    await work.click();
    await hero('Bonne nuit', '2 activités pas faites', null);
    await work.click();
    await longPress(page, button(/^Méditation du soir, /));
    await button('Fait : Méditation du soir').click();
    await hero('Bonne nuit', /^Planning tenu(, habitudes \d+ sur \d+)?$/, null);
    await shot('bonne-nuit');

    // e) Autres jours : le soleil est du côté d'aujourd'hui.
    step('hier');
    await button('Jour précédent').click();
    await page.waitForTimeout(1300);
    await hero('Hier', 'Routine 3 sur 4', null);
    await lit(null);
    if ((await sun()).x < viewport.width * 0.8) report(where.current, 'soleil', `pas au bord droit (${(await sun()).x} px)`);
    await shot('hier');
    await button('Jour précédent').click();
    await hero('Lundi', 'Routine 3 sur 4', null);
    step('demain');
    await button("Revenir à aujourd'hui").click();
    await button('Jour suivant').click();
    await page.waitForTimeout(1300);
    await hero('Demain', '5 activités prévues', 'Ajouter une activité : Demain');
    await stars();
    await lit(null);
    if ((await sun()).x > viewport.width * 0.2) report(where.current, 'soleil', `pas au bord gauche (${(await sun()).x} px)`);
    if (!(await page.getByText('4 étapes', { exact: true }).filter({ visible: true }).count())) report(where.current, 'texte absent', '« Routine du matin · 4 étapes » absent de demain');
    await shot('demain');
    await button('Ajouter une activité : Demain').click();
    await page.getByLabel('Titre du bloc').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'fiche fermée', '« Ajouter une activité » n’ouvre pas « Nouveau bloc »'));

    // f) Base vide : rien de noté, rien de prévu, journal écrit avant l'heure.
    step('base vide');
    await load('18:30', 'empty');
    await button(/^Journal, 21:00$/).click();
    await button('Humeur bien').click();
    await button('Enregistrer ce soir').click();
    await hero('Check-in', 'Pas fait.', null); // lot 51 : oublié, et plus rien de prévu
    await button(/^Check-in, \d\d:\d\d, pas fait$/).click();
    await button('Énergie bonne').click();
    await button('Enregistrer').click();
    await hero('Temps libre', 'Rien d’autre de prévu', null);
    await shot('rien');
    await button('Jour précédent').click();
    await hero('Hier', 'Rien de noté', null);
    await button("Revenir à aujourd'hui").click();
    await button('Jour suivant').click();
    await hero('Demain', 'Rien de prévu', 'Ajouter une activité : Demain');
    step('hier avec humeur');
    await page.clock.setFixedTime(new Date('2026-11-26T10:00:00+01:00'));
    await page.goto(`${BASE}/`);
    await button('Écrire une note').first().waitFor({ timeout: 60_000 });
    await button('Jour précédent').click();
    await hero('Hier', '2 activités faites, humeur bien', null);
    await shot('hier-humeur');
    await context.close();
  }));

  // g) Jour de vacances (date abrégée), et animations réduites : le soleil est en place tout de suite.
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark', reducedMotion: 'reduce' });
  const page = await context.newPage();
  const where = { current: 'ciel · vacances' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date('2026-11-25T10:00:00+01:00'));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Jour suivant' }).click();
  for (const t of [/^Mar(di 1 décembre|\. 1 déc\.)$/, 'Vacances'])
    await page.getByText(t, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent de l’en-tête`));
  await check(page, where.current);
  where.current = 'ciel · animations réduites';
  const x = () => page.locator('[data-decor="ciel"]').filter({ visible: true }).first().evaluate((sky) => [...sky.children].find((e) => e.offsetWidth === 0 && e.offsetHeight === 0).getBoundingClientRect().left);
  const future = await x();
  await page.getByRole('button', { name: "Revenir à aujourd'hui" }).click();
  await page.getByRole('button', { name: "Revenir à aujourd'hui" }).waitFor({ state: 'detached' });
  await page.waitForTimeout(100);
  const now = await x();
  if (!(future < 60) || Math.abs(now - VIEWPORTS.petit.width / 2) > 2) report(where.current, 'animation', `le soleil bouge encore (de ${Math.round(future)} à ${Math.round(now)} px, ${VIEWPORTS.petit.width / 2} attendus aussitôt)`);
  await context.close();
}

/**
 * Lot 37 : check-in oublié. Le matin passé, son icône devient un « ! » cerclé rouge clair (lot 51) et sa ligne ouvre la saisie
 * d'un seul toucher ; un jour passé aussi. Aucun texte en rouge clair, sauf « Pas fait : … » (lot 45c). Pendant une saisie, « Enregistrer » est le seul bouton jaune, puis il revient.
 */
async function checkInOubliePass(browser) {
  for (const vp of ['maquette', 'petit']) {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    watchConsole(page, where);
    const fold = () => page.getByRole('button', { name: /^Check-in, \d\d:\d\d, pas fait$/ }).filter({ visible: true });
    const nights = () => page.getByRole('button', { name: 'Réveils : 0', exact: true }).filter({ visible: true });
    const line = async () => {
      const m = await rowMark(fold());
      if (m.icon !== 'pas-fait' || m.color.toUpperCase() !== '#FF8A75') report(where.current, 'check-in oublié', `« ! » cerclé rouge clair attendu à la place de l’icône, lu ${JSON.stringify(m)}`);
      if (!/^\d\d:\d\d$/.test(m.right)) report(where.current, 'check-in oublié', `heure seule attendue à droite, lu « ${m.right} »`);
    };
    /** Aucun « ! » écrit ni texte rouge clair dans l'écran (lot 43), sauf la ligne « Pas fait : … » de la routine, qui doit l'être (lot 45c). */
    const calm = async () => {
      const loud = await page.locator('div, span').evaluateAll((els) =>
        els
          .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && e.checkVisibility())
          .filter((e) => e.textContent.trim() === '!' || getComputedStyle(e).color === 'rgb(255, 138, 117)')
          .map((e) => e.textContent.trim().slice(0, 40)),
      );
      const missed = loud.findIndex((x) => /^Pas fait\s:/.test(x));
      const wanted = await page.getByText(/^Pas fait\s:/).filter({ visible: true }).count();
      if (missed >= 0) loud.splice(missed, 1);
      else if (wanted) report(where.current, 'routine', '« Pas fait : … » n’est pas en rouge clair');
      for (const x of loud) report(where.current, 'oubli marqué', `« ${x} » en rouge ou pastille « ! »`);
    };
    const opened = async () => {
      await fold().click();
      await nights().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'saisie fermée', 'un toucher sur la ligne n’ouvre pas la saisie du check-in'));
      await calm();
      const y = await settledYellow(page, ['Enregistrer']);
      if (y.length !== 1 || y[0] !== 'Enregistrer') report(where.current, 'bouton jaune', `« Enregistrer » attendu seul : ${y.join(', ') || 'aucun'}`);
    };

    // a) Base vide, un mercredi à 10:42 : check-in oublié, puis la veille, aussi avec d'autres activités manquées.
    where.current = `check-in oublié · ${VIEWPORTS[vp].width} px`;
    await page.clock.setFixedTime(new Date('2026-11-25T10:42:00'));
    await page.goto(`${BASE}/?seed=empty`);
    await waitReady(page);
    await fold().waitFor({ timeout: 60_000 });
    await line();
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/checkin-oublie-${VIEWPORTS[vp].width}.png` });
    await opened();
    await check(page, `${where.current} · saisie`);
    await page.screenshot({ path: `${OUT}/checkin-oublie-saisie-${VIEWPORTS[vp].width}.png` });
    await page.getByRole('button', { name: 'Énergie bonne', exact: true }).click();
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.getByRole('button', { name: /^Check-in, \d\d:\d\d, fait$/ }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'check-in non fait', 'le check-in reste « pas fait » une fois enregistré'));
    where.current = `check-in oublié la veille · ${VIEWPORTS[vp].width} px`;
    await page.getByRole('button', { name: 'Jour précédent' }).click();
    await fold().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'check-in oublié', 'rien ne le dit sur un jour passé'));
    await line();
    await opened();

    // b) Données extrêmes, sans routine (avec, le check-in est une étape : partie b2) : d'autres activités manquées le Matin ; le bouton de l'activité en cours s'efface pendant la saisie.
    where.current = `check-in oublié · données extrêmes · ${VIEWPORTS[vp].width} px`;
    await page.goto(`${BASE}/?seed=sans-routine`);
    await waitReady(page);
    await fold().waitFor({ timeout: 60_000 });
    await line();
    if ((await page.locator('[role=button] img[src*="/icones/pas-fait"]').evaluateAll((els) => els.filter((e) => e.closest('[role=button]').checkVisibility()).length)) < 2) report(where.current, 'activités manquées', 'les autres activités manquées n’ont pas leur « ! »');
    const now = await yellowButtons(page);
    if (now.length !== 1) report(where.current, 'bouton jaune', `un seul attendu : ${now.join(', ') || 'aucun'}`);
    const only = async (name, when) => {
      const y = await settledYellow(page, [name]);
      if (y.length !== 1 || y[0] !== name) report(where.current, 'bouton jaune', `${when} : « ${name} » attendu seul, trouvé ${y.join(', ') || 'aucun'}`);
    };
    await openCheckInEdit(page);
    await page.waitForTimeout(400);
    await only('Enregistrer', 'pendant la saisie');
    await check(page, `${where.current} · saisie`);
    await page.screenshot({ path: `${OUT}/checkin-saisie-extreme-${VIEWPORTS[vp].width}.png`, fullPage: true });
    // Quitté pendant la saisie : rien d'enregistré, le bouton jaune du ciel revient.
    await closeCheckIn(page);
    await only(now[0], 'check-in quitté');
    if (!(await fold().count())) report(where.current, 'check-in coché à tort', '« Quitter » a enregistré le check-in');
    await openCheckInEdit(page);
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.waitForTimeout(1000);
    // Lot 43 : nuit et énergie notées, le check-in est fait et se referme, même si le réglage contient encore « plan ».
    await only(now[0], 'check-in fini');
    await page.getByRole('button', { name: /^Check-in, \d\d:\d\d, fait$/ }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'check-in non fait', 'nuit et énergie notées, le check-in n’est pas fait'));
    await calm(); // d'autres activités sont manquées
    await check(page, `${where.current} · oublis en rouge clair`);
    await page.screenshot({ path: `${OUT}/oublis-${VIEWPORTS[vp].width}.png`, fullPage: true });

    // b2) Lot 44a : mêmes données avec la routine : la ligne dit ce qui reste, la toucher ouvre la saisie du check-in.
    where.current = `check-in de la routine · données extrêmes · ${VIEWPORTS[vp].width} px`;
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    const routine = page.getByRole('button', { name: /^Routine du matin, 1 sur 9\. (?:Reste|Pas fait\s:) Check-in, .*\. Ouvrir Check-in$/ }).filter({ visible: true });
    if (await routine.waitFor({ timeout: 60_000 }).then(() => true, () => (report(where.current, 'routine', 'ligne « 1 sur 9 · Reste Check-in… » absente'), false))) {
      await calm();
      if (await fold().count()) report(where.current, 'check-in en double', 'une ligne « Check-in, pas fait » s’ajoute à la routine');
      await routine.click();
      await nights().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'saisie fermée', 'toucher la ligne n’ouvre pas la saisie du check-in'));
      await page.waitForTimeout(400);
      const y = await settledYellow(page, ['Enregistrer']);
      if (y.length !== 1 || y[0] !== 'Enregistrer') report(where.current, 'bouton jaune', `« Enregistrer » attendu seul : ${y.join(', ') || 'aucun'}`);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/checkin-routine-extreme-${VIEWPORTS[vp].width}.png`, fullPage: true });
    }

    // c) Le soir (vu sur le téléphone le 25 déc. 2026 à 21:23) : check-in noté, plus de « ! », « Écrire » seul bouton jaune.
    where.current = `check-in noté, le soir · ${VIEWPORTS[vp].width} px`;
    await page.clock.setFixedTime(new Date('2026-11-25T21:23:00'));
    await page.goto(`${BASE}/?seed=empty`);
    await waitReady(page);
    await fold().waitFor({ timeout: 60_000 });
    const evening = async (when) => {
      const y = await settledYellow(page, ['Écrire : Journal']);
      if (y.length !== 1 || y[0] !== 'Écrire : Journal') report(where.current, 'bouton jaune', `${when} : « Écrire » attendu seul, trouvé ${y.join(', ') || 'aucun'}`);
    };
    await evening('check-in oublié');
    await opened();
    await page.getByRole('button', { name: 'Énergie bonne', exact: true }).click();
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await page.getByRole('button', { name: /^Check-in, \d\d:\d\d, fait$/ }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'check-in non fait', 'le check-in reste « pas fait » une fois enregistré'));
    await page.waitForTimeout(600);
    await evening('check-in noté');
    if (await page.getByRole('button', { name: /, pas fait/ }).filter({ visible: true }).count()) report(where.current, 'oubli à tort', '« pas fait » affiché alors que nuit et énergie sont notées');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/checkin-note-soir-${VIEWPORTS[vp].width}.png` });
    await context.close();
  }
}

// ——— Lot 5 : Semaine, Analyse, Journal (détail du jour, filtres, curseur, recherche) ———
const DETAIL_BTN = /\. Ouvrir le détail du jour$/;
const JOURNAL_SEARCH = "Rechercher dans le journal, l'emploi du temps et les bilans";
/** Loupe du ciel du Journal (lot 50) : elle ouvre la recherche et les pastilles. */
const loupe = (page) => page.getByRole('button', { name: 'Rechercher dans le Journal', exact: true });
async function openJournalSearch(page) {
  await loupe(page).click({ timeout: 60_000 });
  await page.getByLabel(JOURNAL_SEARCH).waitFor({ timeout: 30_000 });
}

/** Ouvre une fenêtre de détail du jour, vérifie son contenu, puis la ferme. */
async function checkDaySheet(page, where, what, texts = []) {
  await page.getByText('CHECK-IN DU MATIN', { exact: true }).last().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'détail absent', `${what} : le détail du jour ne s’ouvre pas`));
  // La fenêtre monte en glissant : attendre qu'elle soit en place avant de vérifier et de toucher le voile.
  await page.waitForTimeout(800);
  for (const t of ['SOIR', 'SÉANCE ET HABITUDES', 'Ouvrir cette journée ›', ...texts]) await expectText(page, where, t, `du détail du jour (${what})`);
  await check(page, `${where.current} · détail (${what})`);
  // Fermer : toucher le voile au-dessus de la fenêtre (Échap ne ferme pas une fenêtre Modal sur le web).
  await page.mouse.click(20, 20);
  await page.waitForTimeout(600);
  if (await page.getByText('CHECK-IN DU MATIN', { exact: true }).count()) report(where.current, 'fenêtre restée ouverte', `${what} : le détail du jour ne se ferme pas en touchant le voile`);
}

/** Repère de l'accueil Analyse : la petite ligne au-dessus du titre du ciel (lot 49). */
const ANALYSIS = 'Le plus gros écart d’humeur';
const ANALYSIS_ALL = { Habitudes: 'Toutes les habitudes', Sport: 'Tout le sport', Sommeil: 'Tout le sommeil', Humeur: 'Toute l’humeur' };

/** Lot 49 : déplie une ligne de l'accueil Analyse (une seule ouverte à la fois). Renvoie son chiffre clé et le texte déplié. */
async function unfoldAnalysis(page, where, name) {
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
async function openAnalysis(page, where, name, subtitle) {
  const { value, text, all } = await unfoldAnalysis(page, where, name);
  await all.click();
  await page.waitForURL(/\/analyse-(sport|humeur|habitudes|sommeil)/, { timeout: 15_000 }).catch(() => report(where.current, 'lien sans effet', `« ${ANALYSIS_ALL[name]} » n’ouvre pas son écran`));
  await page.getByText(subtitle, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'période perdue', `l’écran ${name} n’affiche pas « ${subtitle} »`));
  await page.waitForTimeout(500);
  return `${name} : ${value} · ${text.replace(/\s*\n\s*/g, ' · ')}`;
}

/** Lot 31 : points communs des jours difficiles (30 j), rien en commun (90 j), extrait de la note du soir sur deux lignes au plus. */
async function humeurPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.maquette, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'lot 31 · Humeur' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=humeur`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse`);
  await openAnalysis(page, where, 'Humeur', '30 derniers jours');
  const visible = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
  const title = 'Points communs de tes jours difficiles';
  for (const [size, vp] of [['390', VIEWPORTS.maquette], ['360', VIEWPORTS.petit]]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(400);
    // Chaque point commun et son nombre sont sur la même ligne.
    for (const [label, count] of [['Nuit de moins de 6 h', '3 sur 3'], ['#mal-de-tête', '3 sur 4'], ['Séance sautée la veille ou le jour même', '2 sur 4']]) {
      const row = visible(label).locator('..');
      const text = (await row.count()) === 1 ? await row.innerText() : 'absent';
      if (!text.includes(count)) report(where.current, 'point commun', `« ${label} » : « ${count} » attendu en ${size} px, trouvé « ${text} »`);
    }
    const [top, list] = await Promise.all([visible(title).boundingBox(), visible('Jours difficiles').boundingBox()]);
    if (!top || !list || top.y >= list.y) report(where.current, 'ordre', 'les points communs ne sont pas au-dessus des jours difficiles');
    // Extraits : la raison se lit sans ouvrir le jour, deux lignes au plus ; des étiquettes seules ne sont pas répétées.
    await expectText(page, where, 'Réunion interminable, puis dispute au téléphone. #Mal-de-tête', 'des jours difficiles');
    const long = await page.getByText(/^Rien avancé de la journée\. Je me suis couché/).filter({ visible: true }).boundingBox();
    if (!long || long.height > 41 || long.height < 39) report(where.current, 'extrait', `la longue note devrait tenir sur deux lignes (${long?.height} px) en ${size} px`);
    if (await visible('#mal-de-tête #été').count()) report(where.current, 'extrait en trop', 'une note faite d’étiquettes seules est répétée');
    await check(page, `${where.current} · ${size} px`);
    await page.screenshot({ path: `${OUT}/humeur-points-communs-${size}.png`, fullPage: true });
  }
  await page.goto(`${BASE}/analyse-humeur?periode=90`);
  await page.getByText(/^Rien ne revient au moins un jour sur deux/).filter({ visible: true }).waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'texte absent', 'rien en commun sur 90 jours : phrase absente'));
  await check(page, `${where.current} · 90 j`);
  await context.close();
}

/** Lot 32 : progression par exercice (séries × reps, charge, écart en clair), 5 puis « Tous les exercices ». */
async function sportPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.maquette, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'lot 32 · Sport' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=sport`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse`);
  await openAnalysis(page, where, 'Sport', '30 derniers jours');
  const visible = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
  const button = (name) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
  // « Dips », fait 2 fois sur 3, est le moins fréquent ; « Tractions » est le 6ᵉ par ordre alphabétique à égalité.
  const top = [
    ['Tirage vertical', '4 × 8 → 4 × 10 à 39 kg', '+2 rép.'],
    ['Développé incliné avec haltères, prise neutre et tempo très lent', '4 × 10 à 37,5 kg → 4 × 8 à 44 kg', '+6,5 kg · −2 rép.'],
    ['Pompes', '3 × 15', 'stable'],
    ['Gainage', '3 × 45 s → 3 × 1 min', '+15 s'],
    ['Course', '5 km → 6 km', '+1 km'],
  ];
  const rest = [['Tractions', '4 × 5–8 → 4 × 8–10', '+9 rép. au total'], ['Dips', '3 × 10 → 3 × 8', '−2 rép.']];
  const rows = async (list, size) => {
    for (const [name, line, delta] of list) {
      const row = visible(name).locator('../..');
      const text = (await row.count()) === 1 ? await row.innerText() : 'absent';
      if (!text.includes(line) || !text.includes(delta)) report(where.current, 'progression', `« ${name} » : « ${line} » et « ${delta} » attendus en ${size} px, trouvé « ${text} »`);
    }
  };
  const color = (text) => visible(text).evaluate((el) => getComputedStyle(el).color);
  for (const [size, vp] of [['390', VIEWPORTS.maquette], ['360', VIEWPORTS.petit]]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(400);
    await rows(top, size);
    for (const [name] of rest) if (await visible(name).count()) report(where.current, 'exercice en trop', `« ${name} » affiché avant « Tous les exercices » en ${size} px`);
    await check(page, `${where.current} · ${size} px`);
    await button('Tous les exercices (7)').click();
    await visible('Dips').waitFor({ timeout: 5000 }).catch(() => report(where.current, 'sans effet', '« Tous les exercices » ne montre pas la suite'));
    await rows([...top, ...rest], size);
    await check(page, `${where.current} · tous · ${size} px`);
    await page.screenshot({ path: `${OUT}/sport-progression-${size}.png`, fullPage: true });
    // Progrès, baisse et « on ne conclut pas » se distinguent par la couleur.
    const [up, down, mixed, stable] = await Promise.all(['+2 rép.', '−2 rép.', '+6,5 kg · −2 rép.', 'stable'].map(color));
    if (up === down || up === stable || down === stable || mixed !== stable) report(where.current, 'couleurs', `progrès ${up}, baisse ${down}, mitigé ${mixed}, stable ${stable}`);
    await button('Les plus fréquents').click();
    await page.waitForTimeout(300);
    if (await visible('Dips').count()) report(where.current, 'sans effet', '« Les plus fréquents » ne replie pas la liste');
  }
  // Lot 33 : un toucher ouvre le détail (record, courbe, prévu et fait), sur la même période.
  const openExercise = async (name) => {
    where.current = `lot 33 · ${name}`;
    await page.getByRole('button', { name: new RegExp(`^${name}.* : .+\\. Voir le détail$`) }).filter({ visible: true }).click();
    await visible('RECORD').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'sans effet', 'toucher la ligne n’ouvre pas le détail'));
    await page.waitForTimeout(400);
  };
  const expectAll = async (texts) => {
    for (const [text, n] of texts) if ((await visible(text).count()) !== n) report(where.current, 'détail', `« ${text} » attendu ${n} fois, trouvé ${await visible(text).count()} fois`);
  };
  const back = async () => {
    await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
    await visible('PROGRESSION').waitFor({ timeout: 15_000 });
  };
  for (const [size, vp] of [['390', VIEWPORTS.maquette], ['360', VIEWPORTS.petit]]) {
    await page.setViewportSize(vp);
    await openExercise('Tirage vertical');
    // Le modèle demande maintenant 5 × 12 : le prévu des séances faites reste 4 × 10 ; la plus ancienne n'en a pas.
    await expectAll([['30 derniers jours', 1], ['10 rép. à 39 kg', 1], ['VOLUME PAR SÉANCE', 1], ['Prévu : 4 × 10 à 39 kg', 2], ['Fait : 4 × 8 à 39 kg', 1], ['Fait : 4 × 10 à 39 kg', 1]]);
    if (!(await page.getByText(/^Prévu inconnu pour certaines séances/).filter({ visible: true }).count())) report(where.current, 'texte absent', 'rien ne dit pourquoi la plus ancienne séance n’a pas de prévu');
    const chart = page.getByLabel(/^Volume par séance : 1.248 kg au début, 1.560 kg à la fin/).filter({ visible: true });
    const box = (await chart.count()) ? await chart.boundingBox() : null;
    if (!box || box.y + box.height > vp.height) report(where.current, 'courbe', `courbe absente ou hors du premier écran en ${size} px (${JSON.stringify(box)})`);
    await check(page, `${where.current} · ${size} px`);
    await page.screenshot({ path: `${OUT}/sport-exercice-${size}.png`, fullPage: true });
    await back();
    await openExercise('Développé incliné');
    await expectAll([['8 rép. à 44 kg', 1], ['Prévu : 4 × 8 à 44 kg', 2]]);
    await check(page, `${where.current} · ${size} px`);
    await back();
  }
  for (const [name, record, title] of [['Pompes', '15 rép.', 'RÉPÉTITIONS PAR SÉANCE'], ['Gainage', '1 min', 'DURÉE PAR SÉANCE'], ['Course', '6 km', 'DISTANCE PAR SÉANCE']]) {
    await openExercise(name);
    await expectAll([[title, 1]]);
    if (!(await visible(record).count())) report(where.current, 'record', `« ${record} » absent`);
    await check(page, where.current);
    await back();
  }
  // Exercice inconnu (lien ancien) : un texte, pas un écran vide.
  where.current = 'lot 33 · exercice inconnu';
  await page.goto(`${BASE}/analyse-exercice?exercice=inconnu`);
  await visible('Cet exercice n’a pas encore de séance finie.').waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'texte absent', 'exercice inconnu : phrase absente'));
  await check(page, where.current);
  await context.close();
}

/** Lot 56a : la semaine des habitudes, puis une habitude (chemin, mois à compléter, causes), et la limite de 5 dans la routine. */
async function suiviPass(browser) {
  await together(['maquette', 'petit'].map(async (vp) => {
    const { width } = VIEWPORTS[vp];
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (t) => (where.current = `suivi · ${width} px · ${t}`);
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
    const wait = (loc, what) => loc.first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'absent', what));
    const shot = async (name) => {
      await page.waitForTimeout(1100); // fin de la marche du randonneur
      const flag = await seen('ancrée').first().boundingBox({ timeout: 100 }).catch(() => null);
      if (flag && flag.height > 20) report(where.current, 'drapeau', '« ancrée » passe sur deux lignes');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/suivi-${width}-${name}.png`, fullPage: true });
    };
    /** Noms côte à côte (sous les soleils ou sous la colline) : aucun ne touche son voisin. */
    const namesApart = async () => {
      const boxes = await seen(/^(Routine|Lire|Push ups|NFP|Boire|Écrire)$/).evaluateAll((els) => els.map((e) => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); return { t: e.innerText, l: b.left, r: b.right, y: b.top + scrollY }; }).filter((b) => b.y < 365).sort((x, y) => x.l - y.l));
      if (boxes.length !== 6) report(where.current, 'noms', `${boxes.length} noms courts (6 attendus)`);
      boxes.slice(1).forEach((b, i) => b.l - boxes[i].r < 6 && report(where.current, 'noms', `« ${boxes[i].t} » et « ${b.t} » se touchent`));
    };
    await page.clock.setFixedTime(new Date('2026-11-29T20:30:00')); // dimanche
    await page.goto(`${BASE}/?seed=cinq`);
    await waitReady(page);
    await page.goto(`${BASE}/analyse`);
    await page.getByRole('button', { name: ANALYSIS_ALL.Habitudes }).filter({ visible: true }).click({ timeout: 60_000 });

    step('semaine');
    for (const t of ['Aujourd’hui, tu la fais.', '4 sur 4']) await wait(seen(t), `« ${t} »`);
    await namesApart();
    await shot('semaine');
    // Du soleil le plus haut au plus bas : l'ordre des semaines les mieux tenues ; le plus bas est à moitié caché.
    const suns = await page.locator('[data-decor="ciel"] div').filter({ visible: true }).evaluateAll((els) => els.filter((e) => e.offsetWidth === 34 && e.offsetHeight === 34 && getComputedStyle(e).borderRadius === '17px').map((e) => ({ y: Math.round(e.getBoundingClientRect().top + scrollY), color: getComputedStyle(e).backgroundColor })));
    // Routine 4/7, Boire 6/7, Lire 1/7, Push ups 5/7, NFP 4/4, Écrire 1/3.
    const rank = suns.map((_, i) => i).sort((a, b) => suns[a].y - suns[b].y).join();
    if (rank !== '4,1,3,0,5,2') report(where.current, 'soleils', `ordre de hauteur ${rank} (4,1,3,0,5,2 attendu)`);
    if (suns[4]?.color !== 'rgb(255, 210, 63)' || suns[2]?.color === suns[4]?.color) report(where.current, 'soleils', `éclat : ${suns.map((x) => x.color).join(' ')}`);
    if (await button('Semaine suivante').isEnabled()) report(where.current, 'semaine', 'on peut aller dans une semaine à venir');
    // Écrire n'est pas encore suivie la semaine d'avant : son nom reste, sans ligne.
    step('semaine d’avant');
    await button('Semaine précédente').click();
    await wait(seen('16 – 22 nov.'), 'semaine d’avant');
    if (await button(/^Écrire : /).count()) report(where.current, 'ligne en trop', 'Écrire a une ligne avant son début');
    await wait(button('Écrire. Ouvrir'), 'nom d’Écrire sous le ciel');
    await shot('semaine-avant');
    await button('Semaine suivante').click();

    step('une habitude');
    await button(/^Lire 20 pages : /).click();
    await page.waitForURL(/\/analyse-habitude\?/, { timeout: 15_000 });
    await wait(seen('12 jours sur 66'), '« 12 jours sur 66 »');
    await wait(seen(/^Novembre\s: 8 sur 29, 5 échecs, 16 pas notés$/), 'faits du mois');
    await wait(seen('5 jours entourés à compléter. Touche-les.'), 'jours à compléter');
    for (const t of ['téléphone : 3 échecs', 'fatigue : 2 échecs', 'sans cause : 1 échec']) await wait(page.getByLabel(t, { exact: true }).filter({ visible: true }), t);
    await namesApart();
    await shot('lire');

    // Chaque jour sous sa lettre, dimanche compris (vu sur le téléphone : la colonne du dimanche était vide).
    const off = await page.getByLabel(/^\S+ \S+ novembre : /).filter({ visible: true }).evaluateAll((els) => {
      const mid = (e) => { const b = e.getBoundingClientRect(); return b.left + b.width / 2; };
      const letters = [...document.querySelectorAll('div')].filter((e) => !e.children.length && /^[LMJVSD]$/.test(e.textContent) && e.checkVisibility() && e.getBoundingClientRect().width > 0).slice(-7).map(mid);
      const names = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
      const wrong = els.filter((e) => !(Math.abs(mid(e) - letters[names.indexOf(e.getAttribute('aria-label').split(' ')[0].toLowerCase())]) < 2)).map((e) => e.getAttribute('aria-label'));
      return els.length === 30 ? wrong : [`${els.length} jours lus au lieu de 30`];
    });
    if (off.length) report(where.current, 'calendrier', `jours pas sous leur lettre : ${off.join(', ')}`);

    // Le 7e jour se complète, le 8e se lit.
    step('compléter');
    if (!(await button('Lundi 23 novembre : fait').count())) report(where.current, 'jour fermé', 'le 7e jour ne se touche pas');
    if (await button(/^Dimanche 22 novembre : /).count()) report(where.current, 'jour ouvert', 'le 8e jour se touche');
    await button('Vendredi 27 novembre : pas noté').click();
    await button('Échec').click();
    await button('Lire 20 pages, cause : fatigue').click();
    await wait(seen('échec, fatigue'), '« échec, fatigue »');
    await wait(page.getByLabel('fatigue : 3 échecs', { exact: true }).filter({ visible: true }), 'cause comptée tout de suite');
    await shot('echec');
    await button('Lire 20 pages : ajouter une cause').click();
    const cause = page.getByLabel('Nouvelle cause', { exact: true }).filter({ visible: true });
    await cause.fill('Rentré-très tard');
    await button('Valider la cause').click();
    await wait(seen('échec, fatigue, rentré-très tard'), 'cause écrite à la main');
    await shot('cause');
    // Fait : le chemin avance d'un jour et les causes partent ; un second appui efface.
    await button('Fait').click();
    await wait(seen('13 jours sur 66'), 'un jour de plus sur le chemin');
    if (await button(/^Lire 20 pages, cause : /).count()) report(where.current, 'causes restées', 'causes montrées sous un jour fait');
    await button('Fait').click();
    await wait(seen('12 jours sur 66'), 'jour effacé');
    await wait(button('Vendredi 27 novembre : pas noté'), 'jour redevenu pas noté');

    // Glisser sur la colline : l'habitude voisine ; de haut en bas ou d'un petit geste, rien.
    step('glisser');
    const hill = page.getByRole('img', { name: /^Chemin : / }).filter({ visible: true });
    const drag = async (dx, dy) => {
      await hill.scrollIntoViewIfNeeded();
      const box = await hill.boundingBox();
      const y = box.y + 30;
      await page.mouse.move(width / 2, y);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(width / 2 + (dx * i) / 8, y + (dy * i) / 8);
      await page.mouse.up();
      await page.waitForTimeout(400);
    };
    const chosen = async () => (await page.locator('[role=button][aria-selected=true]').filter({ hasText: /^(Routine|Lire|Push ups|NFP|Boire|Écrire)$/, visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).join();
    const order = await page.locator('[role=button][aria-selected]').filter({ hasText: /^(Routine|Lire|Push ups|NFP|Boire|Écrire)$/, visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const lire = order.indexOf('Lire 20 pages');
    for (const [dx, dy, want] of [[-30, 0, lire], [0, 90, lire], [-120, 0, lire + 1], [120, 0, lire], [120, 0, lire - 1]]) {
      await drag(dx, dy);
      if ((await chosen()) !== order[want]) report(where.current, 'glisser', `${dx}, ${dy} : « ${await chosen()} » au lieu de « ${order[want]} »`);
    }

    step('visée 4 fois');
    await button('NFP').click();
    await wait(seen(/^Novembre\s: 13 sur 14, visé 4 par semaine$/), '« 13 sur 14, visé 4 par semaine »');
    await wait(seen('Aucun échec noté ce mois-ci.'), '« Aucun échec noté ce mois-ci. »');
    await shot('nfp');

    // 65 jours : le dernier pas mène au sommet.
    step('sommet');
    await button('Boire 2 L d’eau').click();
    await wait(seen('65 jours sur 66'), '« 65 jours sur 66 »');
    await wait(seen('ancrée'), 'drapeau à atteindre');
    await shot('65');
    await button('Dimanche 29 novembre : pas noté').click();
    await button('Fait').click();
    await wait(seen('Ancrée'), '« Ancrée » à 66 jours, 21 des 30 derniers faits');
    if (await seen('ancrée').count()) report(where.current, 'sommet', '« ancrée » encore à atteindre à 66 jours');
    if (await seen(/^Trop haut/).count()) report(where.current, 'trop haut', 'une habitude ancrée propose de repartir plus bas');
    if (await button('NFP').count()) report(where.current, 'ancrée', 'une habitude à ancrer reste à côté d’une ancrée');
    await shot('66');
    // Mois d'avant, en lecture seule, jusqu'au début (20 septembre).
    for (const m of ['Octobre', 'Septembre']) {
      await button('Mois précédent').click();
      await wait(seen(m), m);
    }
    if (await button('Mois précédent').isEnabled()) report(where.current, 'calendrier', 'on peut remonter avant le début');
    await wait(seen('Aucun échec noté en septembre.'), '« en septembre »');
    await shot('septembre');

    step('retour');
    await button('Retour').click();
    await page.waitForURL(/\/analyse-habitudes$/, { timeout: 15_000 }).catch(() => report(where.current, 'retour', 'le retour ne ramène pas à la semaine'));
    await wait(seen('23 – 29 nov.'), 'la semaine');

    step('menu de la routine');
    await button(/^Routine du matin : /).click();
    await button('Gérer Routine du matin').click();
    await button('Modifier les étapes : Routine du matin').waitFor({ timeout: 15_000 }); // le menu est bien ouvert
    if (await button(/^(Planifier|Arrêter) : /).count()) report(where.current, 'menu', 'la routine se planifie ou s’arrête comme une habitude');
    await button('Modifier les étapes : Routine du matin').click();
    await page.waitForURL(/\/reglages\/matin$/, { timeout: 15_000 }).catch(() => report(where.current, 'menu', '« Modifier les étapes » n’ouvre pas la routine'));

    step('sixième, dans la routine');
    await page.goto(`${BASE}/reglages/matin`);
    await button('+ Ajouter une étape').click({ timeout: 60_000 });
    // Boire est ancrée : elle a rendu sa place, la question ne vient qu'à la suivante.
    await button('Nouvelle habitude').click();
    await habitName(page).fill('Marcher');
    await button('Commencer').click();
    await wait(button(/^Étape \d, Marcher\. Régler$/), '« Marcher » dans la routine');
    await button('+ Ajouter une étape').click();
    await button('Nouvelle habitude').click();
    await wait(seen('5 habitudes, c’est le max.'), 'question de la 6e habitude');
    await shot('max-routine');
    await button('Arrêter NFP').click();
    await habitName(page).fill('Courir');
    await button('Commencer').click();
    await wait(button(/^Étape \d, Courir\. Régler$/), '« Courir » dans la routine');
    await page.goto(`${BASE}/analyse-habitudes`);
    await wait(button('Marcher. Ouvrir'), '« Marcher » suivie');
    if (await button('NFP. Ouvrir').count()) report(where.current, 'limite', '« NFP » encore suivie');
    await context.close();
  }));

  // Causes à régler (?seed=habitudes), nom de 65 lettres, habitude inconnue, puis données extrêmes (18 habitudes déjà là).
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'suivi · cause à régler' };
  watchConsole(page, where);
  const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
  const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
  const wait = (loc, what) => loc.first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'absent', what));
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=habitudes`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse-habitudes`);
  await wait(button(/^Lecture/), 'habitudes');
  if (await button(/^Ancienne/).count()) report(where.current, 'habitude en trop', 'une habitude archivée est listée');
  await check(page, where.current);
  await button(/^Méditation : /).click();
  await wait(seen('mal organisé, absente depuis 32 jours'), 'cause à régler');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/suivi-reglee.png`, fullPage: true });
  await button('mal organisé : réglée ?').click();
  await seen('mal organisé, absente depuis 32 jours').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'sans effet', '« Réglée ? » ne règle pas la cause'));
  await button(/^Lecture/).click();
  await page.waitForTimeout(1100);
  await check(page, `${where.current} · nom long`);
  where.current = 'suivi · habitude inconnue';
  await page.goto(`${BASE}/analyse-habitude?habitude=inconnue`);
  await wait(seen('Cette habitude n’est plus suivie.'), 'phrase d’une habitude inconnue');
  await check(page, where.current);
  where.current = 'suivi · données extrêmes';
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse-habitudes`);
  await wait(button(/^Habitude numéro 10.* : /), 'semaine extrême');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/suivi-extreme-semaine.png`, fullPage: true });
  await button(/^Habitude numéro 10.* : /).click();
  await wait(page.getByLabel(/^anticonstitutionnellemen : 1 échec$/).filter({ visible: true }), 'cause de 24 lettres');
  await page.waitForTimeout(1100);
  await check(page, `${where.current} · causes`);
  await page.screenshot({ path: `${OUT}/suivi-extreme-causes.png`, fullPage: true });
  where.current = 'suivi · sans habitude';
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse-habitudes`);
  await wait(seen('Aucune habitude'), '« Aucune habitude »');
  await check(page, where.current);
  await context.close();
}

/**
 * Lot 56b (?seed=rampe) : gérer ses habitudes depuis leur écran. « N jours sans », ancrées en bas de la semaine, paliers du
 * chemin, « ··· », la même fiche pour créer, modifier et reprendre, « Trop haut ? », en 390 et 360 px.
 */
async function rampePass(browser) {
  await together(['maquette', 'petit'].map(async (vp) => {
    const { width, height } = VIEWPORTS[vp];
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (t) => (where.current = `rampe · ${width} px · ${t}`);
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: typeof name === 'string' }).filter({ visible: true });
    const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
    const wait = (loc, what) => loc.first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'absent', what));
    const gone = (loc, what) => loc.first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'resté', what));
    const name = habitName(page);
    const input = (label) => page.getByLabel(label, { exact: true }).filter({ visible: true });
    const small = page.getByRole('switch', { name: 'Démarrer petit' }).filter({ visible: true });
    const shot = async (n) => {
      await page.waitForTimeout(1100); // fin de la marche du randonneur
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/rampe-${width}-${n}.png` });
    };
    /** Le bouton qui valide tient à l'écran ; `on` : il est actif. */
    const submit = async (label, on) => {
      await page.waitForTimeout(600); // fin de l'ouverture
      const b = await button(label).boundingBox();
      if (!b || b.y < 0 || b.y + b.height > height) report(where.current, 'bouton hors d’écran', `« ${label} » pas visible`);
      if ((await button(label).isEnabled()) !== on) report(where.current, 'bouton', `« ${label} » ${on ? 'éteint' : 'actif'}`);
    };
    const manage = async (habit, action) => {
      await button(`Gérer ${habit}`).click();
      await button(`${action} : ${habit}`).click();
    };
    const open = async (habit) => {
      await page.goto(`${BASE}/analyse-habitudes`);
      await button(new RegExp(`^${habit}(,| :)`)).click({ timeout: 60_000 });
    };

    await page.clock.setFixedTime(new Date('2026-11-29T20:30:00')); // dimanche
    await page.goto(`${BASE}/?seed=rampe`);
    await waitReady(page);

    step('semaine');
    await page.goto(`${BASE}/analyse-habitudes`);
    for (const t of ['Lever-tôt été comme hiver', '3 jours sans', 'Aujourd’hui, tu la fais.', 'Ancrées', 'Méditation', 'Écrire']) await wait(seen(t), `« ${t} »`);
    for (const h of ['Méditation', 'Écrire']) if (await button(`${h}. Ouvrir`).count()) report(where.current, 'ancrée', `« ${h} », ancrée, encore dans le ciel`);
    const color = (loc) => loc.first().evaluate((e) => getComputedStyle(e).color);
    if ((await color(seen('0 sur 7'))) === (await color(seen('6 sur 7').last()))) report(where.current, 'ancrée', 'l’ancrée qui n’est plus tenue n’est pas en rouge');
    await shot('semaine');

    step('paliers');
    await button(/^Lire : /).click();
    for (const t of ['Lire 5 pages, après le dîner', '21 jours sur 66', '5 pages', '10 pages', '20 pages', 'ancrée']) await wait(seen(t), `« ${t} »`);
    if ((await color(seen('5 pages'))) === (await color(seen('10 pages')))) report(where.current, 'paliers', 'le palier du moment ne ressort pas');
    await shot('lire');
    // 22e jour fait : le palier suivant.
    await button('Dimanche 29 novembre : pas noté').click();
    await button('Fait').click();
    await wait(seen('Lire 10 pages, après le dîner'), 'palier suivant à 22 jours');
    if ((await color(seen('5 pages'))) !== (await color(seen('20 pages')))) report(where.current, 'paliers', '« 5 pages » reste blanc au palier suivant');
    await shot('palier-2');
    await button('Fait').click();
    await wait(seen('21 jours sur 66'), 'jour effacé');

    step('menu');
    await button('Gérer Lire').click();
    await wait(button('Arrêter : Lire'), '« Arrêter »');
    // Panneau uni, sans dégradé gris ni poignée (« ancienne DA »).
    const panel = await button('Arrêter : Lire').evaluate((e) => {
      while (e && getComputedStyle(e).borderTopLeftRadius !== '22px') e = e.parentElement;
      return e && `${getComputedStyle(e).backgroundColor} ${getComputedStyle(e).backgroundImage}`;
    });
    if (panel !== 'rgb(20, 20, 22) none') report(where.current, 'ancien style', `panneau : ${panel}`);
    await shot('menu');
    await button('Arrêter : Lire').click();
    await wait(seen('Elle quitte tes habitudes. Son historique reste.'), 'explication avant d’arrêter');
    await shot('arreter');
    await button('Garder : Lire').click();
    await gone(button('Garder : Lire'), 'panneau après « Garder »');
    await wait(seen('21 jours sur 66'), '« Garder » laisse l’habitude');
    await manage('Lire', 'Planifier');
    await wait(page.getByLabel('Titre du bloc'), 'fiche du bloc');
    if ((await page.getByLabel('Titre du bloc').inputValue()) !== 'Lire') report(where.current, 'planifier', 'le nom n’est pas dans la fiche du bloc');
    await button('Annuler et fermer la fiche').click();
    await gone(page.getByLabel('Titre du bloc'), 'fiche du bloc');

    step('modifier');
    await manage('Lire', 'Modifier');
    await name.waitFor({ timeout: 15_000 });
    await wait(seen('Un palier de plus tous les 22 jours faits.'), 'rythme des paliers');
    for (const [l, v] of [['Après quoi ?', 'le dîner'], ['Je démarre à', '5'], ['Allure de croisière', '20'], ['Unité', 'pages']]) if ((await input(l).inputValue()) !== v) report(where.current, 'préremplissage', `« ${l} » : ${await input(l).inputValue()} au lieu de ${v}`);
    await submit('Enregistrer', false);
    await shot('modifier');
    await input('Je démarre à').fill('20');
    await wait(seen('Le départ doit être plus petit que l’allure de croisière.'), 'départ trop haut');
    await submit('Enregistrer', false);
    await shot('depart-trop-haut');
    await input('Unité').fill('');
    await input('Je démarre à').fill('5');
    await wait(seen('Il faut un départ, une allure et une unité (pages, min).'), 'unité manquante');
    await page.keyboard.press('Escape');
    await wait(seen(/^Abandonner les modifications/), 'question au retour');
    await button('Continuer').click();
    if ((await input('Unité').inputValue()) !== '') report(where.current, 'saisie perdue', '« Continuer » a perdu la saisie');
    await page.keyboard.press('Escape');
    await button('Abandonner').click();
    await gone(name, 'fiche après « Abandonner »');
    await wait(seen('10 pages'), 'paliers gardés après « Abandonner »');
    // Autres chiffres : le chemin continue ; paliers retirés : aussi ; remis : il repart à 0.
    await manage('Lire', 'Modifier');
    await input('Allure de croisière').fill('45');
    await button('Moins souvent').click();
    await wait(seen('6 par semaine'), 'objectif baissé');
    await button('Plus souvent').click();
    await submit('Enregistrer', true);
    await button('Enregistrer').click();
    await wait(seen('45 pages'), 'nouvelle allure');
    await wait(seen('21 jours sur 66'), 'chemin gardé avec d’autres chiffres');
    await manage('Lire', 'Modifier');
    await small.click();
    await button('Enregistrer').click();
    await gone(name, 'fiche');
    await wait(seen('Lire, après le dîner'), 'nom sans palier');
    if (await seen('45 pages').count()) report(where.current, 'paliers', 'paliers retirés encore affichés');
    await wait(seen('21 jours sur 66'), 'chemin gardé sans paliers');
    await manage('Lire', 'Modifier');
    await small.click();
    for (const [l, v] of [['Je démarre à', '5'], ['Allure de croisière', '20'], ['Unité', 'pages']]) await input(l).fill(v);
    await wait(seen('Le chemin repart à 0. Tes 21 jours faits restent au calendrier.'), 'chemin remis à 0, annoncé');
    // Ce qui va se passer se lit en entier au-dessus du bouton, sans défiler.
    const [told, go] = [await seen(/^Le chemin repart à 0/).boundingBox(), await button('Enregistrer').boundingBox()];
    if (!told || !go || told.y + told.height > go.y) report(where.current, 'texte caché', `« Le chemin repart à 0… » passe sous « Enregistrer » de ${Math.round(told.y + told.height - go.y)} px`);
    await shot('repart-a-0');
    await button('Enregistrer').click();
    await wait(seen('0 jour sur 66'), 'chemin remis à 0');
    await wait(button('Samedi 28 novembre : fait'), 'jours faits gardés au calendrier');
    await shot('zero');

    step('66 jours, pas ancrée');
    await open('Marcher');
    await wait(seen('66 jours sur 66'), '66 jours');
    await wait(seen(/^Pas encore ancrée\s: 1 jour fait sur les 30 derniers, il en faut 21\.$/), 'pourquoi elle n’est pas ancrée');
    await shot('pas-ancree');

    step('ancrée');
    await open('Méditation');
    await wait(seen('Ancrée'), '« Ancrée »');
    if (await seen('ancrée').count()) report(where.current, 'sommet', '« ancrée » encore à atteindre');
    await shot('ancree');

    step('reprendre');
    await page.goto(`${BASE}/analyse-habitudes`);
    await button('Nouvelle habitude').click({ timeout: 60_000 });
    await name.waitFor({ timeout: 15_000 });
    await submit('Commencer', false);
    await shot('fiche-vide');
    await name.fill('COURIR');
    await wait(seen('Tu la reprends avec tes 11 jours faits.'), 'reprise annoncée');
    await shot('reprise');
    await submit('Commencer', true);
    await button('Commencer').click();
    await button(/^COURIR : /).click();
    await wait(seen('11 jours sur 66'), 'historique repris');
    await shot('reprise-page');

    // Nom, moment et unité très longs : rien ne se touche, l'aperçu non plus.
    step('textes longs');
    await page.goto(`${BASE}/analyse-habitudes`);
    await button('Nouvelle habitude').click({ timeout: 60_000 });
    await name.fill('Anticonstitutionnellementpasdutout et une habitude au nom vraiment très long, 80');
    await input('Après quoi ?').fill('le petit-déjeuner pris à la maison le mat');
    await small.click();
    for (const [l, v] of [['Je démarre à', '1000'], ['Allure de croisière', '9999'], ['Unité', 'pompes sur les genoux']]) await input(l).fill(v);
    await submit('Commencer', true);
    await shot('long-fiche');
    await button('Commencer').click();
    await gone(name, 'fiche');
    await button(/^Anticonstitutionnellementpasdutout/).last().click();
    await wait(seen('0 jour sur 66'), 'page de l’habitude au nom long');
    await shot('long-page');
    await manage('Anticonstitutionnellementpasdutout et une habitude au nom vraiment très long, 80', 'Arrêter');
    await button(/^Oui, arrêter /).click();
    await page.waitForURL(/\/analyse-habitudes$/, { timeout: 15_000 }).catch(() => report(where.current, 'arrêter', 'le retour à la semaine ne se fait pas'));
    await gone(button(/^Anticonstitutionnellementpasdutout/), 'habitude arrêtée dans la semaine');

    step('trop haut');
    await page.goto(`${BASE}/analyse-habitudes`);
    await button('Nouvelle habitude').click({ timeout: 60_000 });
    await name.fill('Boire 8 verres d’eau');
    await button('Commencer').click();
    await gone(name, 'fiche');
    await button(/^Boire 8 verres d’eau : /).click();
    const lower = seen(/^Trop haut\s\? Repartir à 2 verres d’eau$/);
    await wait(lower, '« Trop haut ? »');
    await lower.scrollIntoViewIfNeeded();
    await shot('trop-haut');
    await lower.click();
    await name.waitFor({ timeout: 15_000 });
    for (const [l, v] of [['Nom de l’habitude', 'Boire'], ['Je démarre à', '2'], ['Allure de croisière', '8'], ['Unité', 'verres d’eau']]) if ((await input(l).inputValue()) !== v) report(where.current, 'préremplissage', `« ${l} » : ${await input(l).inputValue()} au lieu de ${v}`);
    await submit('Enregistrer', true);
    await shot('trop-haut-fiche');
    await button('Annuler et fermer la fiche').click();
    await gone(name, 'fiche');
    await wait(seen('Boire 8 verres d’eau'), 'rien ne change avant « Enregistrer »');
    await lower.click();
    await button('Enregistrer').click();
    await wait(seen('Boire 2 verres d’eau'), 'premier palier');
    if (await lower.count()) report(where.current, 'trop haut', '« Trop haut ? » reste avec des paliers');
    await shot('trop-haut-apres');
    await context.close();
  }));
}

/** Lot 35 : écran Sommeil (un toucher depuis l'Analyse) et « Séances, nuits et énergie » de l'écran Sport, avec puis sans assez de jours. */
async function sommeilPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.maquette, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'lot 35 · Sommeil' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=sommeil`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse`);
  const visible = (text) => page.getByText(text, { exact: true }).filter({ visible: true });
  const expectAll = async (texts) => {
    for (const text of texts) if ((await visible(text).count()) !== 1) report(where.current, 'texte', `« ${text} » attendu 1 fois, trouvé ${await visible(text).count()} fois`);
  };
  // Chaque libellé et sa valeur sont sur la même ligne.
  const expectLines = async (lines) => {
    for (const [label, value] of lines) {
      const row = visible(label).locator('..');
      const text = (await row.count()) === 1 ? await row.innerText() : 'absent';
      if (!text.endsWith(value)) report(where.current, 'comparaison', `« ${label} » : « ${value} » attendu, trouvé « ${text} »`);
    }
  };
  // Une barre est rouge, et sous la ligne pointillée, exactement quand la durée est de moins de 6 h.
  const checkBars = async (prefix, count, short) => {
    const bars = await page.locator(`[aria-label^="${prefix}"]`).filter({ visible: true }).evaluateAll((els) =>
      els.map((e) => ({ label: e.getAttribute('aria-label'), top: e.firstElementChild.getBoundingClientRect().top, color: getComputedStyle(e.firstElementChild).backgroundColor })));
    const line = await page.getByTestId('six-heures').filter({ visible: true }).evaluate((e) => e.getBoundingClientRect().bottom);
    if (bars.length !== count) report(where.current, 'barres', `${bars.length} barres (${count} attendues)`);
    const red = bars.filter((b) => b.color === 'rgb(224, 122, 99)');
    if (red.length !== short) report(where.current, 'barres', `${red.length} barres rouges (${short} attendues)`);
    for (const b of bars) {
      const less = Number(b.label.match(/ : (\d+) h/)?.[1]) < 6;
      if (red.includes(b) !== less || b.top > line + 1 !== less) report(where.current, 'ligne des 6 h', `« ${b.label} » : haut à ${b.top}, ligne à ${line}, ${b.color}`);
    }
  };
  const back = async () => {
    await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
    await visible(ANALYSIS).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(400);
  };
  const LINK = 'Un lien, pas forcément une cause.';
  for (const [size, vp] of [['390', VIEWPORTS.maquette], ['360', VIEWPORTS.petit]]) {
    await page.setViewportSize(vp);
    where.current = `lot 35 · ${size} px`;
    const label = await openAnalysis(page, where, 'Sommeil', '30 derniers jours');
    if (!label.replace(/\u00a0/g, ' ').startsWith('Sommeil : 7 h 27 par nuit · 5 nuits de moins de 6 h. · Humeur du soir : 2,0/5 après moins de 6 h, 3,8/5 sinon.')) report(where.current, 'ligne', `ligne Sommeil inattendue : « ${label} »`);
    await expectAll(['7 h 27', '0,5 réveil par nuit · 27 nuits notées', 'aujourd’hui', LINK]);
    await checkBars('Nuit, réveil le', 27, 5);
    await expectLines([['Nuit de 6 h ou plus (21 jours)', '3,8/5'], ['Nuit de moins de 6 h (5 jours)', '2,0/5'], ['0 ou 1 réveil (21 jours)', '3,5/5'], ['2 réveils ou plus (4 jours)', '3,0/5']]);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/sommeil-${size}.png`, fullPage: true });
    await back();
    await openAnalysis(page, where, 'Sport', '30 derniers jours');
    await expectAll(['Séances, nuits et énergie', LINK]);
    // La nuit qui compte est celle qui suit la séance ; la séance d'aujourd'hui, pas encore faite, ne compte pas.
    await expectLines([['Séance la veille (6 jours)', '6 h 30'], ['Pas de séance la veille (21 jours)', '7 h 43'], ['Séance la veille (4 jours)', '2,0/5'], ['Pas de séance la veille (4 jours)', '4,0/5'], ['Après 6 h ou plus (6 jours)', '5 sur 6'], ['Après moins de 6 h (3 jours)', '1 sur 3']]);
    await check(page, `${where.current} · Sport`);
    await page.screenshot({ path: `${OUT}/sommeil-sport-${size}.png`, fullPage: true });
    await back();
  }
  where.current = 'lot 35 · 90 j';
  await page.getByRole('button', { name: 'Période : 90 jours' }).click();
  await page.waitForTimeout(400);
  await openAnalysis(page, where, 'Sommeil', '90 derniers jours');
  await expectAll(['en cours']);
  await checkBars('Semaine du', 7, 1);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/sommeil-90j.png`, fullPage: true });

  // Pas assez de jours : une phrase dit ce qui manque, aucune moyenne.
  where.current = 'lot 35 · pas assez de jours';
  await page.goto(`${BASE}/?seed=humeur`);
  await waitReady(page);
  await page.goto(`${BASE}/analyse-sommeil`);
  await visible('Tes nuits').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(400);
  await expectAll(['Pas encore de quoi comparer\u00a0: il manque 1 soir après une nuit de 6 h ou plus et 1 soir après une nuit de moins de 6 h.', 'Pas encore de quoi comparer\u00a0: il manque 2 soirs après 2 réveils ou plus.']);
  if (await page.getByText(/\/5$/).filter({ visible: true }).count()) report(where.current, 'chiffre en trop', 'une moyenne est affichée sans assez de jours');
  if (await visible(LINK).count()) report(where.current, 'texte en trop', `« ${LINK} » sans comparaison`);
  await expectAll(['0 réveil par nuit · 4 nuits notées']);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/sommeil-manque.png`, fullPage: true });
  await context.close();
}

async function lot5Pass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'lot 5 · base vide' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));

  // a) Base vide : les textes « rien à montrer » des trois écrans.
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await page.goto(`${BASE}/semaine`);
  await page.getByText('Planning tenu', { exact: true }).waitFor({ timeout: 60_000 });
  for (const t of ['Pas encore', 'Rien de prévu.', 'Bilan à écrire', 'Objectifs']) await expectText(page, where, t, 'de la Semaine vide');
  await check(page, `${where.current} · Semaine`);
  await page.goto(`${BASE}/analyse`);
  await page.getByText(ANALYSIS, { exact: true }).waitFor({ timeout: 60_000 });
  // Lot 49 : rien de noté se dit « pas noté », jamais comme un zéro ou un échec ; pas de relief inventé.
  for (const t of ['Les tendances se fiabilisent après 3–4 semaines.', 'Trop peu de soirs notés', 'Note ton humeur chaque soir', '0 soir noté', 'aucune suivie', 'aucune séance', 'pas noté', 'pas notée'])
    await expectText(page, where, t, 'de l’Analyse vide');
  if (await page.getByLabel(/^Ton humeur en relief/).count()) report(where.current, 'relief en trop', 'un relief est dessiné sans aucun soir noté');
  await page.screenshot({ path: `${OUT}/analyse-vide.png` });
  await openAnalysis(page, where, 'Humeur', '30 derniers jours');
  for (const t of [/^Pas encore assez de jours notés/, /^Aucun jour difficile/, /^Rien de noté depuis 30 jours\. Remplis/]) await expectText(page, where, t, 'de l’écran Humeur vide');
  if (await page.getByText('Points communs de tes jours difficiles', { exact: true }).count()) report(where.current, 'carte en trop', 'points communs affichés avec moins de 4 jours difficiles');
  await check(page, `${where.current} · Humeur`);
  await page.goto(`${BASE}/analyse`);
  await openAnalysis(page, where, 'Sport', '30 derniers jours');
  await expectText(page, where, 'Aucune séance enregistrée sur la période.', 'de l’écran Sport vide');
  await expectText(page, where, 'Pas encore de quoi comparer\u00a0: il manque 4 nuits avec séance la veille et 2 nuits sans séance la veille.', 'de l’écran Sport vide');
  await check(page, `${where.current} · Sport`);
  await page.goto(`${BASE}/analyse`);
  const noHabit = await openAnalysis(page, where, 'Habitudes', 'Habitudes');
  if (!noHabit.startsWith('Habitudes : aucune suivie · Ajoute une habitude')) report(where.current, 'ligne', `ligne Habitudes vide : « ${noHabit} »`);
  await expectText(page, where, /^Aucune habitude$/, 'de l’écran Habitudes vide');
  await check(page, `${where.current} · Habitudes`);
  await page.goto(`${BASE}/analyse`);
  const noNight = await openAnalysis(page, where, 'Sommeil', '30 derniers jours');
  if (!noNight.startsWith('Sommeil : pas noté · La nuit se note le matin')) report(where.current, 'ligne', `ligne Sommeil vide : « ${noNight} »`);
  await expectText(page, where, /^Aucune nuit notée sur la période/, 'de l’écran Sommeil vide');
  await check(page, `${where.current} · Sommeil`);
  await page.goto(`${BASE}/journal`);
  await loupe(page).waitFor({ timeout: 60_000 });
  await expectText(page, where, /^Remplis le check-in du matin/, 'du Journal vide');
  await expectText(page, where, '0 sur 30', 'du ciel du Journal vide');
  await check(page, `${where.current} · Journal`);

  // b) Données extrêmes. Semaine : soleil → deux lignes → détail (aujourd'hui, jour à venir, semaines suivante et précédentes).
  where.current = 'lot 5 · Semaine';
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  await page.goto(`${BASE}/semaine`);
  await page.getByText('Planning tenu', { exact: true }).waitFor({ timeout: 60_000 });
  const openDay = async (name) => {
    await page.getByRole('button', { name: new RegExp(`^${name} : `) }).filter({ visible: true }).click();
    await page.getByRole('button', { name: new RegExp(`^${name}\\. .*Ouvrir le détail du jour$`) }).filter({ visible: true }).click();
  };
  await openDay('Mercredi 25 novembre');
  await checkDaySheet(page, where, 'aujourd’hui', ['Journal non rempli.', 'Prévue, pas faite']);
  await openDay('Dimanche 29 novembre');
  await checkDaySheet(page, where, 'jour à venir', ['Pas de check-in ce jour-là.', 'Aucune']);
  await page.getByRole('button', { name: 'Semaine suivante' }).click();
  await page.getByText('Planning tenu, semaine prochaine', { exact: true }).waitFor({ timeout: 15_000 });
  for (const t of ['À venir', 'Bilan à venir']) await expectText(page, where, t, 'de la semaine suivante');
  await check(page, `${where.current} suivante`);
  await openDay('Lundi 30 novembre');
  await checkDaySheet(page, where, 'séance prévue à venir', ['Prévue']);
  await page.getByRole('button', { name: /Revenir à cette semaine$/ }).click();
  await page.getByText('Planning tenu', { exact: true }).waitFor({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Semaine précédente' }).click();
  await page.getByText('Planning tenu, semaine dernière', { exact: true }).waitFor({ timeout: 15_000 });
  where.current = 'lot 5 · Semaine précédente';
  // Lot 37 : l'énergie du soir (plus demandée) ne reste que dans le détail d'un jour. Lot 47 : l'énergie du matin aussi.
  if (await page.getByText(/Énergie/).filter({ visible: true }).count()) report(where.current, 'reste de l’énergie', 'l’énergie est encore affichée dans la Semaine');
  await check(page, where.current);
  await openDay('Lundi 16 novembre');
  await page.getByText('CHECK-IN DU MATIN', { exact: true }).last().waitFor({ timeout: 15_000 }).catch(() => {});
  if ((await page.getByText('Énergie', { exact: true }).filter({ visible: true }).count()) < 2) report(where.current, 'énergie du soir perdue', 'l’énergie du soir déjà notée n’est plus dans le détail du jour');
  await checkDaySheet(page, where, 'jour avec énergie du soir');
  await page.getByRole('button', { name: 'Semaine précédente' }).click();
  await page.getByText('Planning tenu, il y a 2 semaines', { exact: true }).waitFor({ timeout: 15_000 });
  where.current = 'lot 5 · Semaine d’il y a 2 semaines';
  // Les constats de l'ancienne carte sont dans la ligne du jour : chaque jour est touché.
  const facts = [];
  for (const sun of await page.getByRole('button', { name: /^\S+ \d+ novembre : / }).filter({ visible: true }).all()) {
    await sun.click();
    facts.push(await page.getByRole('button', { name: /Ouvrir le détail du jour$/ }).filter({ visible: true }).getAttribute('aria-label'));
    await check(page, `${where.current} · ${facts.at(-1).split('.')[0]}`);
  }
  if (facts.length !== 7) report(where.current, 'soleils', `${facts.length} jours à toucher au lieu de 7`);
  for (const f of [/Nuit de .+, puis une soirée difficile\./, /Bonne nuit \(.+\) et une soirée (super|bien)\./]) if (!facts.some((x) => f.test(x))) report(where.current, 'texte absent', `« ${f} » absent des jours : ${facts.join(' | ')}`);
  // Une étiquette touchée dans le détail ouvre le Journal sur sa recherche.
  await openDay('Lundi 9 novembre');
  await page.getByText('ÉTIQUETTES', { exact: true }).waitFor({ timeout: 15_000 });
  await page.getByText('#travail', { exact: true }).last().click();
  await page.waitForTimeout(1200);
  if ((await page.getByLabel(JOURNAL_SEARCH).inputValue().catch(() => '')) !== '#travail') report(where.current, 'étiquette sans effet', 'toucher #travail dans le détail du jour n’ouvre pas le Journal sur « #travail »');

  // c) Analyse : ciel et facteurs, périodes, lignes (lot 49), jours difficiles, curseur glissé (sans toucher au relâcher), sport.
  where.current = 'lot 5 · Analyse';
  await page.goto(`${BASE}/analyse`);
  await page.getByText(ANALYSIS, { exact: true }).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(500);
  if (await page.getByText('Les tendances se fiabilisent après 3–4 semaines.').count()) report(where.current, 'phrase en trop', '« 3–4 semaines » affiché avec un an de données');
  // Lot 49 : toucher le titre du ciel montre tous les écarts ; le premier est celui du ciel ; un écart déplié montre ses jours.
  const sky = page.getByRole('button', { name: /^Le plus gros écart d’humeur : .+\. Humeur [+−]\d,\d .+\. Voir tous les écarts$/ });
  const gap = ((await sky.getAttribute('aria-label', { timeout: 10_000 }).catch(() => '')) ?? '').match(/Humeur ([+−]\d,\d)/)?.[1];
  if (!gap) report(where.current, 'écart absent', 'le ciel ne dit pas ce qui pèse le plus');
  await sky.click();
  await page.waitForURL(/\/analyse-humeur/, { timeout: 15_000 });
  await page.getByText('Tes écarts d’humeur', { exact: true }).filter({ visible: true }).waitFor({ timeout: 15_000 });
  await page.waitForTimeout(500);
  const factor = page.getByRole('button', { name: /sur l'humeur du soir, .*Voir les jours$/ }).filter({ visible: true }).first();
  if (!((await factor.getAttribute('aria-label')) ?? '').includes(` : ${gap} `)) report(where.current, 'écart différent', `le ciel annonce ${gap}, pas le premier écart de la liste`);
  const before = await page.getByRole('button', { name: DETAIL_BTN }).filter({ visible: true }).count();
  await factor.click();
  await page.waitForTimeout(500);
  const chips = page.getByRole('button', { name: /^[A-ZÉ][a-zé]+ \d+ [a-zéû]+\. Ouvrir le détail du jour$/ }).filter({ visible: true });
  if ((await page.getByRole('button', { name: DETAIL_BTN }).filter({ visible: true }).count()) <= before || !(await chips.count())) report(where.current, 'jours absents', 'toucher un facteur n’affiche pas ses jours');
  await check(page, `${where.current} · facteur déplié`);
  if (await chips.count()) {
    await chips.first().click();
    await checkDaySheet(page, where, 'jour d’un facteur');
  }
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
  await page.waitForURL(/\/analyse$/, { timeout: 15_000 });
  // Chaque période redessine le relief ; chaque ligne s'ouvre seule.
  const relief = page.getByLabel(/^Ton humeur en relief/).filter({ visible: true });
  const shapes = new Set();
  for (const p of ['90 jours', 'Tout', '30 jours']) {
    await page.getByRole('button', { name: `Période : ${p}` }).click();
    await page.waitForTimeout(600);
    shapes.add(await relief.innerHTML({ timeout: 10_000 }).catch(() => 'absent'));
    await check(page, `${where.current} · période ${p}`);
  }
  if (shapes.size !== 3 || shapes.has('absent')) report(where.current, 'relief', `${shapes.size} reliefs différents pour 3 périodes`);
  for (const t of ['Matin → soir', 'Priorité du jour', 'Jours difficiles', '30 jours en un coup d’œil', 'PROGRESSION'])
    if (await page.getByText(t, { exact: true }).filter({ visible: true }).count()) report(where.current, 'carte en trop', `« ${t} » encore sur l’accueil Analyse`);
  for (const [size, vp] of [['393', { width: 393, height: 713 }], ['360', VIEWPORTS.petit]]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(400);
    for (const n of ['Sport', 'Sommeil', 'Humeur', 'Habitudes']) {
      const { value } = await unfoldAnalysis(page, where, n);
      if (n === 'Habitudes' && !/^\d+ échecs?$/.test(value)) report(where.current, 'échecs absents', `la ligne Habitudes dit « ${value} »`);
      await check(page, `${where.current} · ${n} ouvert, ${size} px`);
      await page.screenshot({ path: `${OUT}/analyse-accueil-${n}-${size}.png`, fullPage: true });
    }
    // Lignes repliées : tout tient au-dessus de la barre d'onglets, sans défiler.
    await page.getByRole('button', { name: /^Habitudes : / }).filter({ visible: true }).click();
    await page.waitForTimeout(300);
    if (await page.locator('[aria-expanded="true"]').filter({ visible: true }).count()) report(where.current, 'ligne restée ouverte', 'toucher la ligne ouverte ne la replie pas');
    const last = await page.getByRole('button', { name: /^Humeur : / }).filter({ visible: true }).boundingBox();
    const tabs = await page.locator('a[href="/journal"]').filter({ visible: true }).first().boundingBox();
    if (!last || !tabs || last.y + last.height > tabs.y) report(where.current, 'accueil trop long', `bas des lignes à ${Math.round(last?.y + last?.height)} px, barre d’onglets à ${Math.round(tabs?.y)} px en ${size} px`);
    await check(page, `${where.current} · accueil ${size} px`);
    await page.screenshot({ path: `${OUT}/analyse-accueil-${size}.png` });
  }
  // Même période dans l'écran ouvert, même nombre que sur la ligne ; retour à l'accueil par la flèche.
  await page.getByRole('button', { name: 'Période : 90 jours' }).click();
  await page.waitForTimeout(400);
  const sportLabel = await openAnalysis(page, where, 'Sport', '90 derniers jours');
  const sessions = sportLabel.match(/^Sport : (\d+) /)?.[1];
  if (!(await page.getByText(sessions ?? '?', { exact: true }).filter({ visible: true }).count())) report(where.current, 'nombre différent', `« ${sportLabel} » : ce nombre n’est pas sur l’écran Sport`);
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
  await page.waitForURL(/\/analyse$/, { timeout: 15_000 }).catch(() => report(where.current, 'retour', 'la flèche de l’écran Sport ne revient pas à l’Analyse'));
  await page.getByRole('button', { name: 'Période : 30 jours' }).click();
  await page.waitForTimeout(400);
  await openAnalysis(page, where, 'Sport', '30 derniers jours');
  where.current = 'lot 30 · Sport';
  for (const t of ['SÉANCES PAR SEMAINE', 'PROGRESSION', 'Séances, nuits et énergie', 'NUIT SUIVANTE', 'ÉNERGIE DU LENDEMAIN MATIN', 'SÉANCES FAITES SUR PRÉVUES', /la période précédente/]) await expectText(page, where, t, 'de l’écran Sport');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/analyse-sport.png`, fullPage: true });
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
  const moodLabel = await openAnalysis(page, where, 'Humeur', '30 derniers jours');
  where.current = 'lot 30 · Humeur';
  const hard = moodLabel.match(/^Humeur : (\d+ jours?) /)?.[1];
  await expectText(page, where, hard ?? '?', 'de l’écran Humeur (même nombre que la ligne)');
  if (!/Le dernier : /.test(moodLabel)) report(where.current, 'dernier absent', `la ligne ne dit pas le dernier jour difficile (« ${moodLabel} »)`);
  for (const t of [/séance sautée la veille/, /séance sautée ce jour/, 'Nuit non notée, aucune séance sautée', /^Veille : #/, /^Ce jour : #/, /^Et \d+ autres jours/]) await expectText(page, where, t, 'de l’écran Humeur');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/analyse-humeur.png`, fullPage: true });
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
  await openAnalysis(page, where, 'Humeur', '30 derniers jours');
  where.current = 'lot 30 · Humeur';
  await page.getByRole('button', { name: /^Jour difficile, / }).first().click();
  await checkDaySheet(page, where, 'jour difficile');
  // Curseur : glisser de droite à gauche change le jour lu, sans ouvrir le détail au relâcher.
  const chart = page.getByLabel("Courbes de l'humeur et du sommeil. Glisse pour choisir un jour");
  await chart.scrollIntoViewIfNeeded();
  const readout = page.getByRole('button', { name: /^.+ : .+\. Ouvrir le détail du jour$/ }).filter({ hasText: /Humeur|Nuit/ }).first();
  const readName = async () => (await readout.getAttribute('aria-label')) ?? '';
  const startName = await readName();
  if (!startName.startsWith('Mercredi 25 novembre')) report(where.current, 'curseur', `le curseur ne part pas d’aujourd’hui (${startName})`);
  const box = await chart.boundingBox();
  await page.mouse.move(box.x + box.width - 4, box.y + 40);
  await page.mouse.down();
  for (let s = 1; s <= 12; s++) await page.mouse.move(box.x + box.width - 4 - (s * (box.width - 10)) / 12, box.y + 40 + (s % 2));
  await page.mouse.up();
  await page.waitForTimeout(500);
  const dragged = await readName();
  if (dragged === startName) report(where.current, 'glisser sans effet', 'glisser le curseur des 30 jours ne change pas le jour lu');
  if (await page.getByText('CHECK-IN DU MATIN', { exact: true }).count()) report(where.current, 'toucher au relâcher', 'relâcher le curseur glissé ouvre le détail du jour');
  await page.mouse.click(box.x + box.width / 2, box.y + 40);
  await page.waitForTimeout(500);
  if ((await readName()) === dragged) report(where.current, 'toucher sans effet', 'toucher la courbe ne place pas le curseur');
  if (await page.getByText('CHECK-IN DU MATIN', { exact: true }).count()) report(where.current, 'toucher en trop', 'toucher la courbe ouvre le détail du jour');
  await check(page, `${where.current} · curseur déplacé`);
  await readout.click();
  await checkDaySheet(page, where, 'jour du curseur');

  // d) Journal : pastilles, afficher plus, ligne dépliée, étiquette, recherche (tirets, accents, majuscules).
  where.current = 'lot 5 · Journal';
  await page.goto(`${BASE}/journal`);
  await loupe(page).waitFor({ timeout: 60_000 });
  await expectText(page, where, '30 sur 30', 'du ciel du Journal');
  // Un groupe par mois : titre « Décembre 2026 » et résumé « 8 jours · 3 difficiles · 2 avec sport ».
  await expectText(page, where, /^[A-ZÉ][a-zéû]+ \d{4}$/, 'du Journal (titre du mois)');
  await expectText(page, where, /^\d+ jours? · \d+ difficiles? · \d+ avec sport$/, 'du Journal (résumé du mois)');
  await check(page, `${where.current} · ciel`);
  const rows = () => page.getByRole('button', { name: /\. (Déplier|Replier)$/ }).count();
  const n0 = await rows();
  await page.getByRole('button', { name: /^Afficher plus \(\d+\)$/ }).click();
  await page.waitForTimeout(600);
  if ((await rows()) <= n0) report(where.current, 'afficher plus', '« Afficher plus » n’ajoute pas de jours');
  await openJournalSearch(page);
  // Lot 37 : l'exemple de recherche tient en entier dans le champ à 360 px (le détecteur ne voit pas les indications de champ).
  const hint = await page.getByLabel(JOURNAL_SEARCH).evaluate((e) => {
    const st = getComputedStyle(e);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    return { text: Math.ceil(ctx.measureText(e.placeholder).width), box: Math.floor(e.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight)) };
  });
  if (!hint.text || hint.text > hint.box) report(where.current, 'exemple coupé', `exemple de recherche : ${hint.text} px dans ${hint.box} px`);
  for (const pill of ['Jours difficiles', 'Avec sport', 'Filtrer : #travail', 'Tous']) {
    await page.getByRole('button', { name: pill, exact: true }).click();
    await page.waitForTimeout(600);
    if (pill !== 'Tous') await expectText(page, where, /^\d+ jours? trouvés?$/, `après la pastille « ${pill} »`);
    await check(page, `${where.current} · pastille ${pill}`);
  }
  await page.getByRole('button', { name: /\. Déplier$/ }).nth(1).click();
  await page.waitForTimeout(500);
  await expectText(page, where, 'Ouvrir cette journée ›', 'de la ligne dépliée');
  await expectText(page, where, 'CHECK-IN DU MATIN', 'de la ligne dépliée');
  await check(page, `${where.current} · ligne dépliée`);
  await page.getByText('#travail', { exact: true }).last().click();
  await page.waitForTimeout(600);
  if ((await page.getByLabel(JOURNAL_SEARCH).inputValue()) !== '#travail') report(where.current, 'étiquette sans effet', 'toucher #travail dans une ligne dépliée ne lance pas la recherche');
  const searches = [
    ['#mal-de-tete', /^1 jour trouvé pour « #mal-de-tete »$/],
    ['#MAL-DE-TÊTE', /^1 jour trouvé pour « #MAL-DE-TÊTE »$/],
    ['RÉUNIONS', /^\d+ jours trouvés pour « RÉUNIONS »$/],
    ['importée', /^à venir$/],
    ['zzqxw', /^Aucun résultat\./],
  ];
  for (const [q, expected] of searches) {
    await page.getByLabel(JOURNAL_SEARCH).fill(q);
    await page.waitForTimeout(800);
    await expectText(page, where, expected, `pour la recherche « ${q} »`);
    await check(page, `${where.current} · recherche ${q}`);
  }
  await page.screenshot({ path: `${OUT}/lot5-journal-recherche.png` });
  await context.close();
}

/**
 * Lot 50 : onglet Journal. Un point par soir sur 30 jours, à la couleur de l'humeur, cercle vide si pas écrit ; une
 * entrée par jour, soirs oubliés compris ; recherche et filtres derrière la loupe, refermés sans rien laisser.
 */
async function etoilesPass(browser) {
  for (const vp of ['telephone', 'petit']) {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (t) => (where.current = `Journal · ${VIEWPORTS[vp].width} px · ${t}`);
    const shot = (name) => page.screenshot({ path: `${OUT}/etoiles-${name}-${VIEWPORTS[vp].width}.png` });
    const button = (name) => page.getByRole('button', { name }).filter({ visible: true });
    const need = async (loc, what) => {
      if (!(await loc.first().waitFor({ timeout: 10_000 }).then(() => true, () => false))) report(where.current, 'absent', what);
    };
    const sky = page.getByRole('img', { name: /^Un point par soir/ });
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(EVENING));
    step('ciel');
    await page.goto(`${BASE}/?seed=etoiles`);
    await waitReady(page);
    await page.goto(`${BASE}/journal`);
    await loupe(page).waitFor({ timeout: 60_000 });
    await need(page.getByText('28 sur 30', { exact: true }), '« 28 sur 30 » (deux soirs oubliés, ce soir pas encore compté)');
    // Les points, dans l'ordre : dix par rangée, du plus ancien au plus récent.
    const dots = await sky.evaluate((el) =>
      [...el.querySelectorAll('*')].filter((e) => !e.children.length).map((e) => {
        const [s, r] = [getComputedStyle(e), e.getBoundingClientRect()];
        return { color: s.backgroundColor, empty: parseFloat(s.borderTopWidth) > 0, x: Math.round(r.x), y: Math.round(r.y), size: r.width };
      }),
    );
    const lines = new Set(dots.map((d) => d.y)).size;
    if (dots.length !== 30 || lines !== 3) report(where.current, 'points', `${dots.length} points sur ${lines} rangées (attendu : 30 sur 3)`);
    const ago = (i) => dots[30 - i];
    if (dots.map((d, i) => (d.empty ? 30 - i : null)).filter(Boolean).join() !== '11,5') report(where.current, 'cercles vides', 'attendus il y a 11 et 5 jours');
    for (const [i, color] of [[1, 'rgb(143, 203, 90)'], [2, 'rgb(229, 72, 77)'], [3, 'rgb(213, 209, 199)'], [4, 'rgb(61, 190, 110)']])
      if (ago(i)?.color !== color) report(where.current, 'couleur du soir', `il y a ${i} j : ${ago(i)?.color} au lieu de ${color}`);
    // Les points restent au-dessus des collines (96 px en bas d'un ciel de 300).
    if (Math.max(...dots.map((d) => d.y + d.size)) > 300 - 96 + 12) report(where.current, 'points sur les collines', `bas des points : ${Math.max(...dots.map((d) => d.y + d.size))} px`);
    if (await page.getByLabel(JOURNAL_SEARCH).count()) report(where.current, 'recherche visible', 'le champ de recherche doit attendre la loupe');
    await need(button(/^Mardi 24 novembre, humeur bien, habitudes 2 sur 3, Lire 20 pages : échec/), 'entrée d’hier : humeur, habitudes, note');
    await need(button(/^Lundi 23 novembre, humeur difficile, habitudes 0 sur 3, /), 'entrée d’un soir d’échec');
    await need(button(/^Vendredi 20 novembre, Pas écrit\. Déplier$/), 'soir oublié « Pas écrit »');
    await need(page.getByText('Pas écrit.', { exact: true }), '« Pas écrit. »');
    if (await button(/^Mercredi 25 novembre/).count()) report(where.current, 'jour en trop', 'aujourd’hui, rien de noté : pas d’entrée');
    await check(page, where.current);
    await shot('ciel');

    step('entrée dépliée');
    await button(/^Jeudi 19 novembre, .* Déplier$/).click();
    await need(page.getByText('CHECK-IN DU MATIN', { exact: true }), 'détail du jour');
    await check(page, where.current);
    await shot('detail');
    await button(/^Jeudi 19 novembre, .* Replier$/).click();

    step('recherche');
    const box = await loupe(page).boundingBox();
    if (!box || box.width < 44 || box.height < 44) report(where.current, 'zone de toucher', `loupe : ${box?.width}×${box?.height}`);
    await openJournalSearch(page);
    const field = page.getByLabel(JOURNAL_SEARCH);
    if (!(await field.evaluate((e) => e === document.activeElement))) report(where.current, 'champ inactif', 'la loupe n’ouvre pas le clavier');
    await field.fill('TÉLÉPHONE');
    await need(page.getByText('1 jour trouvé pour « TÉLÉPHONE »', { exact: true }), 'résultat de la recherche');
    await check(page, where.current);
    await shot('recherche');
    await field.fill('');
    await button('Jours difficiles').click();
    await need(page.getByText(/^\d+ jours trouvés$/), 'filtre « Jours difficiles »');
    if (await page.getByText('Pas écrit.', { exact: true }).filter({ visible: true }).count()) report(where.current, 'jour vide filtré', 'un soir pas écrit passe le filtre « Jours difficiles »');

    step('recherche fermée');
    await button('Fermer la recherche').click();
    await need(sky, 'ciel revenu');
    await need(page.getByText('Pas écrit.', { exact: true }), 'liste complète revenue');
    await openJournalSearch(page);
    if ((await field.inputValue()) || (await page.getByText(/trouvés?/).count())) report(where.current, 'recherche gardée', 'l’ancienne recherche est encore là');
    await button('Fermer la recherche').click();

    // Étiquette touchée dans un jour déplié : recherche ouverte dessus, sans sortir le clavier.
    step('étiquette');
    await button(/^Mardi 24 novembre, .* Déplier$/).click();
    await page.getByText('#téléphone', { exact: true }).last().click();
    await need(page.getByText('1 jour trouvé pour « #téléphone »', { exact: true }), 'recherche de l’étiquette');
    if (await field.evaluate((e) => e === document.activeElement)) report(where.current, 'clavier sorti', 'une étiquette ne doit pas ouvrir le clavier');

    // Ce soir : check-in fait mais journal pas écrit, puis journal écrit.
    step('ce soir');
    await page.goto(`${BASE}/`);
    await button('Écrire une note').first().click();
    await page.getByLabel('Nouvelle note', { exact: true }).fill('Une note du jour');
    await button('Ajouter la note').click();
    await button('Une note du jour').first().waitFor({ timeout: 30_000 });
    await page.goto(`${BASE}/journal`);
    await loupe(page).waitFor({ timeout: 60_000 });
    await need(page.getByText('Pas encore écrit.', { exact: true }), '« Pas encore écrit. » aujourd’hui');
    await need(page.getByText('28 sur 30', { exact: true }), 'ce soir pas compté comme oublié');
    await check(page, where.current);
    await context.close();
  }
}

/**
 * Données partagées (chantier « fluidité ») : changer d'onglet ne relit plus la base, et ce qu'on enregistre
 * sur un écran apparaît aussitôt sur les autres, déjà ouverts, sans relancer l'appli. Repères : éléments propres
 * à chaque écran (les écrans quittés restent en mémoire, cachés), jamais une pause fixe seule.
 */
async function partagePass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'données partagées' };
  watchConsole(page, where);
  // Pas d'horloge figée ici : elle remplace l'outil de mesure du navigateur et les repères « aube:loadData » manqueraient.
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await gotoToday(page);
  const tab = (href) => page.locator(`a[href="${href}"]`);
  const journalSearch = page.getByLabel(JOURNAL_SEARCH);
  // Journal ouvert une première fois, puis retour sur Aujourd'hui : il reste en mémoire, caché.
  await tab('/journal').click();
  await loupe(page).waitFor({ timeout: 60_000 });
  await tab('/').click();
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(800);

  // a) Changer d'onglet ne relit pas la base.
  const loads = () => page.evaluate(() => performance.getEntriesByName('aube:loadData').length);
  const before = await loads();
  if (!before) report(where.current, 'mesure absente', 'aucun repère « aube:loadData » : le test des relectures ne vérifierait rien');
  for (const [href, ready] of [
    ['/semaine', page.getByText('Planning tenu', { exact: true })],
    ['/analyse', page.getByText(ANALYSIS, { exact: true })],
    ['/journal', loupe(page)],
    ['/', page.getByRole('button', { name: 'Écrire une note' }).first()],
  ]) {
    await tab(href).click();
    await ready.waitFor({ timeout: 60_000 });
  }
  await page.waitForTimeout(800);
  if ((await loads()) !== before) report(where.current, 'relecture au changement d’onglet', `${(await loads()) - before} relecture(s) complète(s) de la base en passant d’un onglet à l’autre`);

  // b) Une note ajoutée sur Aujourd'hui (tiret, accent, majuscules) : trouvée par la recherche du Journal déjà ouvert.
  await page.getByRole('button', { name: 'Écrire une note' }).click();
  await page.getByLabel('Nouvelle note', { exact: true }).fill('Partage Éclair #mal-de-tête');
  await page.getByRole('button', { name: 'Ajouter la note' }).click();
  await page.getByRole('button', { name: 'Partage Éclair #mal-de-tête', exact: true }).waitFor({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  // Notes repliées en bas d'Aujourd'hui (lot 16) : on les déplie.
  const notesRow = page.getByRole('button', { name: /^Notes( : \d+)?$/ }).filter({ visible: true }).first();
  if ((await notesRow.getAttribute('aria-expanded')) !== 'true') await notesRow.click();
  await page.getByRole('button', { name: /^Note de \d\d:\d\d : Partage Éclair #mal-de-tête\. Modifier$/ }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'note absente', 'la note ajoutée n’apparaît pas dans les notes dépliées d’Aujourd’hui'));
  await tab('/journal').click();
  await openJournalSearch(page);
  // L'onglet caché se réveille un court instant après être réapparu : un texte tapé avant est perdu (trop rapide pour
  // un humain). On retape jusqu'à ce que le champ garde la recherche, plutôt qu'une pause fixe.
  for (let i = 0; i < 20; i++) {
    await journalSearch.fill('ÉCLAIR');
    await page.waitForTimeout(250);
    if ((await journalSearch.inputValue()) === 'ÉCLAIR') break;
  }
  await page.getByText(/^1 jour trouvé pour « ÉCLAIR »$/).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'enregistrement absent', 'la note ajoutée sur Aujourd’hui n’est pas trouvée par le Journal sans relancer l’appli'));
  await check(page, `${where.current} · Journal après une note`);
  await journalSearch.fill('');
  await context.close();
}

/**
 * Journal en liste (chantier « fluidité », lot F4) : avec un an de jours affichés, seules les cartes de mois
 * proches de l'écran sont dessinées ; en défilant jusqu'en bas, la plus ancienne apparaît.
 */
async function listePass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Journal en liste' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await page.goto(`${BASE}/journal`);
  await loupe(page).waitFor({ timeout: 60_000 });
  const more = page.getByRole('button', { name: /^Afficher plus \(\d+\)$/ });
  for (let i = 0; i < 20 && (await more.count()); i++) {
    await more.click();
    await page.waitForTimeout(400);
  }
  if (await more.count()) report(where.current, 'afficher plus', '« Afficher plus » encore là après 20 appuis');
  const months = () => page.getByText(/^[A-ZÉ][a-zéû]+ \d{4}$/).count();
  const drawn = await months();
  if (drawn >= 12) report(where.current, 'liste non allégée', `${drawn} cartes de mois dessinées d’un coup (attendu : seulement celles près de l’écran)`);
  // Défile jusqu'en bas (défilement de la liste, ancêtre de la loupe) : le mois le plus ancien apparaît.
  const oldest = 'Novembre 2025';
  for (let i = 0; i < 40 && !(await page.getByText(oldest, { exact: true }).count()); i++) {
    await loupe(page).evaluate((el) => {
      for (let p = el.parentElement; p; p = p.parentElement)
        if (p.scrollHeight > p.clientHeight + 1 && getComputedStyle(p).overflowY !== 'visible') return void (p.scrollTop += 2000);
    });
    await page.waitForTimeout(300);
  }
  if (!(await page.getByText(oldest, { exact: true }).count())) report(where.current, 'fin de liste absente', `« ${oldest} » jamais affiché en défilant jusqu’en bas`);
  else await check(page, `${where.current} · bas de la liste`);
  await context.close();
}

/** Valeur d'un champ affichée à l'écran (titre d'un bloc dans l'éditeur…). */
const hasFieldValue = (page, value) => page.evaluate((v) => [...document.querySelectorAll('input, textarea')].some((e) => e.value.trim() === v.trim()), value);

/**
 * Widgets Android (lot 6) : les widgets eux-mêmes ne sont vérifiables que sur le téléphone, mais les liens
 * qu'ils ouvrent sont lus par l'écran Aujourd'hui, comme sur le web. « + Note » (?w=1&note=1) ouvre la saisie
 * d'une note, champ actif (clavier sorti) ; un bloc (?w=1&day=…&block=…) ouvre ce bloc, y compris une répétition
 * pas encore créée ce jour-là. Lot 19 : « + Tâche » (?w=1&task=1) ramène au jour même, même si un autre jour était
 * affiché, curseur dans « Ajouter une tâche » ; la tâche est créée sans heure. Lot 19d (Journée étroit) : « + »
 * (?w=1&add=1) ouvre la fiche « Nouveau bloc » sur le jour même ; une habitude (?w=1&habits=1) ramène au jour même
 * et fait défiler jusqu'à la section Habitudes. Les paramètres du widget sont effacés une fois lus.
 */
async function widgetPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'widget · + Note' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(EVENING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);

  // a) « + Note » : feuille des notes ouverte, champ actif.
  await page.goto(`${BASE}/?w=1&note=1`);
  await page.getByText('Notes du jour', { exact: true }).waitFor({ timeout: 120_000 });
  await page.waitForTimeout(800);
  const focused = await page.evaluate(() => ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName ?? ''));
  if (!focused) report(where.current, 'champ inactif', '« + Note » du widget : le champ de la note n’a pas le focus (clavier non sorti)');
  if (/[?&](note|w)=/.test(page.url())) report(where.current, 'lien non effacé', `paramètres du widget encore dans l’adresse : ${page.url()}`);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/widget-note.png` });

  // b) Bloc enregistré aujourd'hui.
  where.current = 'widget · bloc du jour';
  const today = '2026-11-25';
  await page.goto(`${BASE}/?w=1&day=${today}&block=bloc-widget`);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  let found = false;
  for (let i = 0; i < 40 && !found; i++) {
    found = await hasFieldValue(page, 'Créneau 1 ');
    if (!found) await page.waitForTimeout(250);
  }
  // Les puces du web ajustent leur taille juste après l'affichage : on laisse l'écran se poser avant de le vérifier.
  await page.waitForTimeout(600);
  if (!found) report(where.current, 'bloc non ouvert', 'toucher un bloc du widget n’ouvre pas ce bloc');
  if (/[?&](block|w)=/.test(page.url())) report(where.current, 'lien non effacé', `paramètres du widget encore dans l’adresse : ${page.url()}`);
  await check(page, where.current);

  // c) Répétition qui commence demain : créée au chargement du jour, puis ouverte.
  where.current = 'widget · répétition de demain';
  await page.goto(`${BASE}/?w=1&day=2026-11-26&block=regle-widget`);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  found = false;
  for (let i = 0; i < 40 && !found; i++) {
    found = await hasFieldValue(page, 'Bloc ouvert par le widget');
    if (!found) await page.waitForTimeout(250);
  }
  // Les puces du web ajustent leur taille juste après l'affichage : on laisse l'écran se poser avant de le vérifier.
  await page.waitForTimeout(600);
  if (!found) report(where.current, 'bloc non ouvert', 'toucher une répétition à venir dans le widget n’ouvre pas ce bloc');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/widget-bloc.png` });

  // e) « + Tâche » (widget Ajout rapide, lot 19), appli déjà ouverte sur un autre jour : le lien arrive par la
  // navigation (comme sur le téléphone, sans recharger), le jour même revient et le champ a le focus.
  where.current = 'widget · + Tâche';
  await page.goto(`${BASE}/?day=2026-11-27`);
  await page.getByRole('button', { name: 'Revenir à aujourd\'hui' }).filter({ visible: true }).first().waitFor({ timeout: 120_000 });
  await page.evaluate(() => {
    window.history.pushState(null, '', '/?w=1&task=1');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  let taskFocused = false;
  for (let i = 0; i < 40 && !taskFocused; i++) {
    taskFocused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Ajouter une tâche');
    if (!taskFocused) await page.waitForTimeout(250);
  }
  if (!taskFocused) report(where.current, 'champ inactif', '« + Tâche » du widget : « Ajouter une tâche » n’a pas le focus (clavier non sorti)');
  if (await page.getByRole('button', { name: 'Revenir à aujourd\'hui' }).filter({ visible: true }).count())
    report(where.current, 'mauvais jour', '« + Tâche » du widget n’est pas revenu au jour même');
  const field = page.getByLabel('Ajouter une tâche', { exact: true }).filter({ visible: true }).first();
  const box = await field.boundingBox();
  const vh = page.viewportSize()?.height ?? 0;
  if (!box || box.y < 0 || box.y + box.height > vh) report(where.current, 'champ hors écran', `« Ajouter une tâche » n’est pas à l’écran (${JSON.stringify(box)})`);
  if (/[?&](task|w)=/.test(page.url())) report(where.current, 'lien non effacé', `paramètres du widget encore dans l’adresse : ${page.url()}`);
  await page.keyboard.type('Tâche du widget');
  await page.keyboard.press('Enter');
  const added = page.getByRole('button', { name: 'Tâche du widget, sans horaire. Ouvrir' }).filter({ visible: true });
  try {
    await added.first().waitFor({ timeout: 10_000 });
  } catch {
    report(where.current, 'tâche non créée', '« + Tâche » du widget : la tâche saisie n’apparaît pas sans heure dans « Tâches »');
  }
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/widget-tache.png` });

  // f) « + » du widget Journée étroit (lot 19d), appli ouverte sur un autre jour : fiche « Nouveau bloc » du jour même.
  where.current = 'widget · + Nouveau bloc';
  const fromOtherDay = async (query) => {
    await page.goto(`${BASE}/?day=2026-11-27`);
    await page.getByRole('button', { name: 'Revenir à aujourd\'hui' }).filter({ visible: true }).first().waitFor({ timeout: 120_000 });
    await page.evaluate((q) => {
      window.history.pushState(null, '', `/?${q}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, query);
  };
  await fromOtherDay('w=1&add=1');
  let sheet = null;
  try {
    await page.getByText('Nouveau', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 10_000 });
    sheet = await fiche(page).getAttribute('aria-label');
  } catch {
    report(where.current, 'fiche non ouverte', '« + » du widget Journée : la fiche « Nouveau bloc » ne s’ouvre pas');
  }
  // Horloge du contrôle fixée au mercredi 25 nov. 2026 : la fiche doit être sur ce jour-là.
  if (sheet !== null && !/25 nov/.test(sheet ?? '')) report(where.current, 'mauvais jour', `la fiche « Nouveau bloc » n’est pas sur le jour même (${sheet})`);
  if (/[?&](add|w)=/.test(page.url())) report(where.current, 'lien non effacé', `paramètres du widget encore dans l’adresse : ${page.url()}`);
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/widget-nouveau-bloc.png` });

  // g) Habitude du widget Journée étroit, appli ouverte sur un autre jour : le journal du soir du jour même (lot 45a3).
  where.current = 'widget · habitudes';
  await fromOtherDay('w=1&habits=1');
  await page.getByRole('button', { name: 'Quitter le journal' }).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'journal fermé', 'une habitude du widget n’ouvre pas le journal du soir'));
  if (!(await page.getByText('Habitudes du jour', { exact: true }).filter({ visible: true }).count())) report(where.current, 'habitudes absentes', '« Habitudes du jour » absent du journal ouvert par le widget');
  if (!(await page.getByText('Fais le point sur ta journée.', { exact: true }).filter({ visible: true }).count())) report(where.current, 'mauvais jour', 'le journal ouvert par le widget n’est pas celui du jour même');
  if (/[?&](habits|w)=/.test(page.url())) report(where.current, 'lien non effacé', `paramètres du widget encore dans l’adresse : ${page.url()}`);
  await page.waitForTimeout(400);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/widget-habitudes.png` });

  // d) Bloc introuvable (supprimé depuis la dernière copie) : le jour s'ouvre, sans erreur ni fenêtre.
  where.current = 'widget · bloc supprimé';
  await page.goto(`${BASE}/?w=1&day=${today}&block=bloc-supprime`);
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
  await page.waitForTimeout(1500);
  if (await hasFieldValue(page, 'Créneau 1 ')) report(where.current, 'mauvais bloc', 'un bloc introuvable a ouvert un autre bloc');
  await check(page, where.current);
  await context.close();
}

/** Place d'une séance sur l'écran (même calcul que `climbPoint`, à 2 px près : le doigt prend la plus proche). */
const trailXs = (n, width) => {
  const curves = [[0, 218.4, 40, 217, 58, 203.2, 92, 201.8], [92, 201.8, 126, 200.4, 140, 197.7, 166, 179.8], [166, 179.8, 192, 161.9, 208, 172.9, 234, 152.2], [234, 152.2, 260, 131.5, 282, 138.4, 322, 108]];
  const pts = curves.flatMap((c) => Array.from({ length: 200 }, (_, i) => { const t = i / 200; const f = (o) => (1 - t) ** 3 * c[o] + 3 * (1 - t) ** 2 * t * c[o + 2] + 3 * (1 - t) * t * t * c[o + 4] + t ** 3 * c[o + 6]; return [f(0), f(1)]; }));
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return Array.from({ length: n }, (_, i) => (pts[d.findIndex((v) => v >= d.at(-1) * (0.03 + (0.92 * i) / (n - 1)))][0] * width) / 400);
};

/**
 * Lot 48a : onglet Séances avec programme (`?seed=programme`, mercredi 25 nov. 2026, séance 15 sur 24) : montagne parcourue
 * au doigt sans que le détail bouge pendant le geste, échecs avec cause et décision, séances du même type, jour de repos,
 * programme long en points de semaine, soleil qui monte une fois la séance faite.
 */
async function programmePass(browser) {
  const open = async (vp, seed, day, name) => {
    const where = { current: name };
    const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(`${day}T08:00:00`));
    await page.goto(`${BASE}/?seed=${seed}`);
    await waitReady(page);
    const visible = (t) => (typeof t === 'string' ? page.getByText(t, { exact: true }) : page.getByText(t)).filter({ visible: true });
    const has = (t, what) => visible(t).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const none = async (t, what) => (await visible(t).count()) && report(where.current, 'texte en trop', `« ${t} » affiché ${what}`);
    const tab = async () => {
      await page.goto(`${BASE}/seances`);
      await visible(/^séance \d+ sur \d+$/).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'montagne absente', 'pas de « séance n sur N »'));
      await page.waitForTimeout(1100); // le soleil a fini de se poser
    };
    await tab();
    return { context, page, has, none, tab, where };
  };
  const trail = (page) => page.getByRole('slider', { name: /^Ton programme/ }).filter({ visible: true });
  const today = async (vp) => {
    const { context, page, has, none, tab, where } = await open(vp, 'programme', '2026-11-25', `Programme · aujourd’hui · ${vp.width}`);
    for (const t of ['séance 15 sur 24', 'Pull A', '07:00, 35 min, 5 exercices', 'Commencer', 'S1', 'S4', 'Stretching', 'Méditation', 'Fractionné', 'Séance libre du soir', '18:20', 'Tractions', 'Dernière fois 4 × 7', 'vise 4 × 8', 'semaine 3 sur 4', 'Push A, lundi', 'Séance libre']) await has(t, 'de l’onglet Séances');
    await none('Modèles', '(rangé dans Programmes)');
    await none('Revenir à aujourd’hui', 'alors que le soleil est à sa place');
    if ((await yellowCountOnce(page, 1)) !== 1) report(where.current, 'boutons jaunes', `${(await yellowButtons(page)).length} bouton(s) jaune(s) (attendu : 1)`);
    const free = await btn(page, 'Séance libre').boundingBox();
    if (vp === VIEWPORTS.telephone && free.y + free.height > 713) report(where.current, 'écran trop long', `« Séance libre » finit à ${Math.round(free.y + free.height)} px (713 au plus)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-${vp.width}.png` });

    // Glisser de la séance 14 à la 4 : titre et soleil suivent, le détail attend l'arrêt, rien ne s'ouvre au relâcher.
    where.current = `Programme · glisser · ${vp.width}`;
    const box = await trail(page).boundingBox();
    const x = trailXs(24, vp.width);
    const y = box.y + 185;
    await page.evaluate(() => {
      window.__vibrations = 0;
      navigator.vibrate = () => ++window.__vibrations > 0;
    });
    await page.mouse.move(x[14], y);
    await page.mouse.down();
    for (let i = 13; i >= 3; i--) {
      await page.mouse.move((x[i] + x[i + 1]) / 2, y);
      await page.mouse.move(x[i], y);
    }
    await has('séance 4 sur 24', 'pendant le geste');
    await page.mouse.up();
    await has('Push B', 'pour la séance 4');
    await has('Jeudi 12 novembre, échec', 'pour la séance 4');
    for (const t of ['Cause', 'téléphone, fatigue', 'Ta décision', 'Couché avant 23 h, téléphone hors de la chambre.', 'Faire maintenant', 'Déplacer', 'Revenir à aujourd’hui']) await has(t, 'd’un échec');
    await none('Commencer', 'pendant qu’une autre séance est montrée');
    const notches = await page.evaluate(() => window.__vibrations);
    if (notches !== 11) report(where.current, 'vibrations', `${notches} vibration(s) pour 11 crans`);
    if (!page.url().includes('/seances')) report(where.current, 'toucher au relâcher', `relâcher le glisser a ouvert ${page.url()}`);
    await page.waitForTimeout(900);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-echec-${vp.width}.png` });

    // Le détail ne change pas pendant un geste continu : la page garde sa mise en page tant que le doigt bouge.
    await page.evaluate(() => {
      let [left, last, pause] = [false, performance.now(), 0];
      const shown = () => [...document.querySelectorAll('*')].some((e) => !e.children.length && e.textContent === 'Couché avant 23 h, téléphone hors de la chambre.' && e.checkVisibility());
      document.addEventListener('pointermove', () => { [pause, last] = [Math.max(pause, Math.round(performance.now() - last)), performance.now()]; }, true);
      const look = () => { left ||= !shown(); if (window.__detail) requestAnimationFrame(look); };
      window.__detail = () => { window.__detail = null; return { left, pause }; };
      look();
    });
    await page.mouse.move(x[3], y);
    await page.mouse.down();
    for (let i = 4; i <= 9; i++) {
      await page.mouse.move(x[i], y);
      await page.waitForTimeout(40);
    }
    // Lu dans la page à chaque image, puis une fois le geste fini : le lire d'ici entre deux crans ralentissait le doigt, et
    // l'appli le croyait arrêté sur une machine lente (vu au lot 64b).
    const seen = await page.evaluate(() => window.__detail());
    if (seen.left) report(where.current, 'détail trop tôt', `le détail a changé pendant le geste (plus long arrêt du doigt : ${seen.pause} ms)`);
    await page.mouse.up();
    await has('Développé militaire', 'une fois le doigt arrêté (séance 10)');

    // Toucher : séances faite, à venir, échec sans cause ; un glisser vers le bas ou un toucher dans le ciel ne compte pas.
    where.current = `Programme · toucher · ${vp.width}`;
    const touch = async (i) => {
      // Un clic plus bas a pu faire défiler la page : la montagne revient à l'écran, sa place est relue.
      await trail(page).scrollIntoViewIfNeeded();
      await page.mouse.click(x[i], (await trail(page).boundingBox()).y + 185);
      await has(`séance ${i + 1} sur 24`, 'après un toucher sur le sentier');
      await page.waitForTimeout(500);
    };
    await touch(1);
    for (const t of ['Jambes', 'Mardi 10 novembre, faite', '35 min', 'Squat', '4 × 7 à 60 kg']) await has(t, 'd’une séance faite');
    await check(page, `${where.current} · faite`);
    await page.getByRole('button', { name: 'Modifier la séance faite Jambes' }).filter({ visible: true }).click();
    await has('Modifier la séance', 'après « Modifier »');
    await page.waitForTimeout(600); // la feuille est montée
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    await touch(13);
    if ((await page.getByText('pas notée', { exact: true }).filter({ visible: true }).count()) !== 2) report(where.current, 'échec sans cause', '« pas notée » attendu pour la cause et la décision');
    await none('Voir la séance', 'sur un échec jamais commencé');
    await touch(10);
    await has('Voir la séance', 'sur un échec commencé puis laissé (lot 41)');
    await check(page, `${where.current} · échec commencé`);
    await touch(18);
    for (const t of ['Lundi 30 novembre, à venir', 'Développé couché', '3 × 8 à 50 kg', 'Voir la séance']) await has(t, 'd’une séance à venir en deload');
    await check(page, `${where.current} · à venir`);
    await btn(page, 'Voir la séance').click();
    // Séance du programme à venir : son écran, sans fiche ; ses séries ne se notent pas au jour prévu.
    await has('Faire maintenant', 'd’une séance d’un autre jour');
    await none('Commencer la séance', 'd’une séance d’un autre jour');
    await btn(page, 'Retour').click();
    await page.waitForTimeout(600);
    await trail(page).scrollIntoViewIfNeeded();
    await page.mouse.click(vp.width * 0.4, (await trail(page).boundingBox()).y + 30);
    await page.waitForTimeout(300);
    await has('séance 19 sur 24', 'après un toucher dans le ciel, qui ne doit rien changer');

    // Séances du même type : ressortent au toucher seulement, annulé en repartant sur le sentier.
    where.current = `Programme · même type · ${vp.width}`;
    const others = page.getByRole('button', { name: /^Montrer les autres/ }).filter({ visible: true });
    const area = await others.boundingBox();
    if (area.width < 44 || area.height < 44) report(where.current, 'zone de toucher', `${area.width} × ${area.height} (44 au moins)`);
    const faded = () => page.evaluate(() => [...document.querySelectorAll('div')].filter((n) => n.offsetWidth === 8 && Math.abs(getComputedStyle(n).opacity - 0.4) < 0.01).length);
    if (await faded()) report(where.current, 'points estompés', 'des points sont estompés avant tout toucher');
    await others.click();
    await page.waitForTimeout(600);
    if ((await faded()) !== 20) report(where.current, 'points estompés', `${await faded()} point(s) estompé(s) (attendu : 20 sur 24)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-type-${vp.width}.png` });
    await touch(12);
    await page.waitForTimeout(600);
    if (await faded()) report(where.current, 'points estompés', 'repartir sur le sentier n’annule pas');
    await btn(page, 'Revenir à aujourd’hui').click();
    for (const t of ['séance 15 sur 24', 'Commencer', 'Programme']) await has(t, 'après « Revenir à aujourd’hui »');

    if (vp === VIEWPORTS.telephone) {
      // Programmes : Modèles et Exercices ; note de la dernière fois avant la première série ; « Faire maintenant ».
      where.current = 'Programme · écran Programmes';
      await btn(page, /^Programme, /, false).click();
      await btn(page, 'Options du programme').click(); // « ··· » de la semaine, jusqu'au lot 57e
      await btn(page, 'Tous les programmes').click();
      await btn(page, /^Modèles, \d+$/, false).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'ligne absente', '« Modèles » absent de Programmes'));
      await btn(page, /^Exercices, /, false).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'ligne absente', '« Exercices » absent de Programmes'));
      await check(page, where.current);
      where.current = 'Programme · séance du jour';
      await tab();
      await btn(page, 'Commencer Pull A').click();
      await has(/^Note de la dernière fois : Prise plus large aux tractions\.$/, 'à l’ouverture de la séance');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/programme-note.png` });
      await btn(page, 'Valider la série').click();
      await page.waitForTimeout(800);
      await none(/^Note de la dernière fois/, 'après la première série');
      await tab();
      await has('Reprendre', 'd’une séance commencée');
      where.current = 'Programme · faire maintenant';
      await touch(13);
      await btn(page, 'Faire maintenant').click();
      await btn(page, 'Valider la série').waitFor({ timeout: 20_000 }).catch(() => report(where.current, 'séance non ouverte', '« Faire maintenant » n’ouvre pas la séance'));
    }
    await context.close();
  };

  // Jour de repos : la prochaine séance, sans bouton jaune.
  const restDay = async () => {
    const rest = await open(VIEWPORTS.petit, 'programme', '2026-11-29', 'Programme · repos');
    for (const t of ['Push A', 'Repos aujourd’hui. Demain 07:00', 'séance 19 sur 24', 'Développé couché', 'Dernière fois 4 × 7 à 50 kg', 'deload\u00a0: 3 × 8', 'Historique']) await rest.has(t, 'un jour de repos');
    if ((await yellowButtons(rest.page)).length) report(rest.where.current, 'boutons jaunes', 'un bouton jaune un jour de repos');
    await check(rest.page, rest.where.current);
    await rest.page.screenshot({ path: `${OUT}/programme-repos.png` });
    await rest.context.close();
  };

  // Programme de 72 séances : un point par semaine, mais le doigt passe toujours de séance en séance ; nom long.
  const longPlan = async () => {
    const long = await open(VIEWPORTS.petit, 'programme-long', '2026-11-28', 'Programme · long');
    for (const t of ['Sortie longue et renforcement', 'séance 18 sur 72', 'semaine 3 sur 12']) await long.has(t, 'd’un programme long');
    await check(long.page, long.where.current);
    await long.page.screenshot({ path: `${OUT}/programme-long.png` });
    const x72 = trailXs(72, VIEWPORTS.petit.width);
    await long.page.mouse.click(x72[40], (await trail(long.page).boundingBox()).y + 185);
    await long.has(/^séance 4[012] sur 72$/, 'après un toucher');
    await long.context.close();
  };
  // Lot 48d : séance du jour faite. Titre, compteur et soleil parlent d'elle, son détail est là sans toucher le sentier.
  const doneToday = async (vp) => {
    const { context, page, has, none, where } = await open(vp, 'programme-fait', '2026-11-25', `Programme · séance faite · ${vp.width}`);
    const home = async (after) => {
      for (const t of ['séance 15 sur 24', 'Pull A', '35 min', 'Tractions', '3 × 11 à 12 kg', 'Prochaine\u00a0: Push B', 'demain 07:00', 'Programme', 'Historique', 'Séance libre']) await has(t, after);
      await none('Revenir à aujourd’hui', after);
      await none('Commencer', after);
    };
    await home('une fois la séance du jour faite');
    await btn(page, 'Modifier la séance faite Pull A').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'bouton absent', '« Modifier » absent du détail'));
    if ((await yellowButtons(page)).length) report(where.current, 'boutons jaunes', 'un bouton jaune une fois la séance faite');
    const sky = async () => (await btn(page, /^Lancer Stretching/, false).boundingBox()).y;
    const before = await sky();
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/programme-fait-${vp.width}.png` });
    await page.mouse.click(trailXs(24, vp.width)[3], (await trail(page).boundingBox()).y + 165);
    await has('séance 4 sur 24', 'après un toucher sur le sentier');
    await page.waitForTimeout(1100);
    if (Math.abs((await sky()) - before) > 1) report(where.current, 'page qui bouge', 'choisir une séance change la hauteur du ciel');
    const back = btn(page, 'Revenir à aujourd’hui');
    const area = await back.boundingBox();
    if (area.height < 44) report(where.current, 'zone de toucher', `« Revenir à aujourd’hui » : ${area.height} px de haut (44 au moins)`);
    if ((await back.evaluate((n) => getComputedStyle(n).backgroundColor)) !== 'rgba(0, 0, 0, 0)') report(where.current, 'fond en trop', '« Revenir à aujourd’hui » a un fond');
    await check(page, `${where.current} · autre séance`);
    await page.screenshot({ path: `${OUT}/programme-fait-autre-${vp.width}.png` });
    await back.click();
    await home('après « Revenir à aujourd’hui »');
    await btn(page, /^Prochaine/, false).click();
    await has('séance 16 sur 24', 'après avoir touché « Prochaine »');
    await context.close();
  };
  // Quatre appareils séparés, en même temps : le contrôle reste court.
  await together([today(VIEWPORTS.telephone), today(VIEWPORTS.petit), restDay(), longPlan()]);
  await together([doneToday(VIEWPORTS.telephone), doneToday(VIEWPORTS.petit)]);
}

/**
 * Lot 48d : séances ratées (`?seed=programme`, mercredi 25 nov. 2026 ; Jambes d'hier ratée, Pull B de vendredi commencée puis
 * laissée). « Supprimer » et « Annuler », « Tu la rattrapes ? » depuis la fiche, l'écran du programme et la séance libre :
 * « Oui » garde 24 séances, « Non » en compte une de plus.
 */
async function rattraperPass(browser) {
  const open = async (vp, name) => {
    const where = { current: `Rattraper · ${name} · ${vp.width}` };
    const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date('2026-11-25T08:00:00'));
    await page.goto(`${BASE}/?seed=programme`);
    await waitReady(page);
    const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
    const has = (t, what) => seen(t).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const tab = async (total, what) => {
      await page.goto(`${BASE}/seances`);
      await seen(/^séance \d+ sur \d+$/).first().waitFor({ timeout: 60_000 });
      await page.waitForTimeout(1100);
      await has(new RegExp(`^séance \\d+ sur ${total}$`), what);
    };
    const touch = async (i, n) => {
      const line = page.getByRole('slider', { name: /^Ton programme/ }).filter({ visible: true });
      await line.scrollIntoViewIfNeeded();
      await page.mouse.click(trailXs(n, vp.width)[i], (await line.boundingBox()).y + 165);
      await has(`séance ${i + 1} sur ${n}`, 'après un toucher sur le sentier');
      await page.waitForTimeout(500);
    };
    return { context, page, where, seen, has, tab, touch };
  };
  const ask = async ({ page, has, where }) => {
    await has('Jambes d’hier n’est pas faite. Tu la rattrapes\u00a0?', 'de la question');
    await page.waitForTimeout(500);
    await check(page, where.current);
    if (await btn(page, 'Ajouter quand même').count()) report(where.current, 'deux questions', '« Séance déjà prévue » posée en plus');
  };

  const remove = async (vp) => {
    const o = await open(vp, 'supprimer');
    const { page, where, has, tab, touch, seen } = o;
    await tab(24, 'au départ');
    await touch(13, 24);
    const del = btn(page, 'Supprimer Jambes');
    const area = await del.boundingBox({ timeout: 10_000 });
    if (area.height < 44 || area.width < 44) report(where.current, 'zone de toucher', `« Supprimer » : ${area.width} × ${area.height} (44 au moins)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/rattraper-supprimer-${vp.width}.png` });
    await del.click();
    await has('séance 14 sur 23', 'après « Supprimer »');
    await btn(page, 'Annuler : Supprimé').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(1000); // le soleil a fini de bouger, le bandeau est là
    await check(page, `${where.current} · bandeau`);
    await page.screenshot({ path: `${OUT}/rattraper-annuler-${vp.width}.png` });
    await btn(page, 'Annuler : Supprimé').click();
    await has('séance 14 sur 24', 'après « Annuler » (elle revient, toujours choisie)');
    // Séries notées : la question existante d'abord, rien n'est retiré avant la réponse.
    await touch(10, 24);
    await btn(page, 'Supprimer Pull B').click();
    await has('Séance déjà notée', 'avant de supprimer une séance commencée');
    await page.waitForTimeout(500);
    await btn(page, 'Annuler').click();
    await page.waitForTimeout(500);
    if (!(await seen('séance 11 sur 24').count())) report(where.current, 'retiré trop tôt', 'la séance a été retirée malgré « Annuler »');
    // Commencée vendredi, faite maintenant : la série déjà notée suit.
    await btn(page, 'Faire maintenant').click();
    await btn(page, 'Valider la série').waitFor({ timeout: 20_000 });
    await has(/^Série 2 sur 4, |série 2 sur 4$/, 'd’une séance commencée puis rattrapée');
    // Une séance à venir ne se supprime pas d'ici.
    await tab(24, 'après « Faire maintenant »');
    await touch(18, 24);
    if (await btn(page, /^Supprimer /, false).count()) report(where.current, 'bouton en trop', '« Supprimer » sur une séance à venir');
    await o.context.close();
  };

  const block = async (yes) => {
    const o = await open(VIEWPORTS.petit, `fiche, ${yes ? 'oui' : 'non'}`);
    const { page, tab, where } = o;
    await btn(page, 'Ajouter un bloc').click();
    await page.getByLabel('Titre du bloc').waitFor({ timeout: 30_000 });
    await page.getByLabel('Titre du bloc').fill('Jambes');
    await btn(page, 'Type : Séance').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await ask(o);
    if (yes) await page.screenshot({ path: `${OUT}/rattraper-question.png` });
    await btn(page, yes ? 'Oui, la rattraper' : 'Non, une de plus').click();
    const row = page.getByRole('button', { name: /^Jambes, / }).filter({ visible: true });
    await row.first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'séance absente', 'Jambes absente d’Aujourd’hui'));
    if ((await row.count()) !== 1) report(where.current, 'séance en double', `${await row.count()} « Jambes » aujourd’hui`);
    await tab(24, 'après une séance hors programme ou rattrapée');
    const beside = await btn(page, 'Modifier le bloc Jambes').count();
    if (yes ? beside : beside !== 1) report(where.current, 'hors programme', `« Jambes » ${yes ? 'est' : 'n’est pas'} à côté du programme`);
    await o.context.close();
  };

  const plan = async (yes) => {
    const o = await open(VIEWPORTS.petit, `programme, ${yes ? 'oui' : 'non'}`);
    const { page, tab } = o;
    await page.goto(`${BASE}/programmes`);
    await btn(page, /^Semaines du programme Force/, false).click();
    await btn(page, '+ Ajouter une séance').click();
    await btn(page, 'Modèle : Jambes').click();
    await btn(page, 'Enregistrer la séance').click();
    await ask(o);
    await btn(page, yes ? 'Oui, la rattraper' : 'Non, une de plus').click();
    await page.waitForTimeout(1000);
    await tab(yes ? 24 : 25, `après « ${yes ? 'Oui' : 'Non'} »`);
    await o.context.close();
  };

  // Séance libre composée depuis la fiche, au titre d'une séance ratée : rattrapée avec les exercices choisis.
  const free = async () => {
    const o = await open(VIEWPORTS.petit, 'séance libre');
    const { page, has, tab, touch } = o;
    const bloc = { title: 'Jambes', date: '2026-11-25', untimed: true, start: '', end: '', repeat: 'once', days: [], note: '', categoryId: null, reminderMin: null, kind: 'seance', work: false, measureIds: [], habitId: null, programId: null, practice: null };
    await page.goto(`${BASE}/seance-libre?bloc=${encodeURIComponent(JSON.stringify(bloc))}`);
    await btn(page, /^Ajouter Dips/, false).first().click();
    await btn(page, 'Commencer · 1 exercice').click();
    await ask(o);
    await btn(page, 'Oui, la rattraper').click();
    await btn(page, 'Valider la série').waitFor({ timeout: 20_000 }).catch(() => report(o.where.current, 'séance non ouverte', 'la séance rattrapée ne s’ouvre pas'));
    await has('Dips', 'de la séance rattrapée');
    await tab(24, 'après une séance libre rattrapée');
    await touch(12, 24);
    await o.context.close();
  };
  await together([remove(VIEWPORTS.telephone), remove(VIEWPORTS.petit), block(true), block(false)]);
  await together([plan(true), plan(false), free()]);
}

/**
 * Lot 48c : programme fini (`?seed=programme-fini`, fini samedi dernier) : bilan sur un écran, listes, retour du soleil au
 * sommet, ligne « Bilan » de Programmes, encore là après les 7 jours. `?seed=programme-dernier`, un samedi : la dernière
 * séance se termine, et le soleil se lève derrière le sommet.
 */
async function bilanPass(browser) {
  const open = async (vp, seed, day, name) => {
    const where = { current: name };
    const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(`${day}T08:00:00`));
    await page.goto(`${BASE}/?seed=${seed}`);
    await waitReady(page);
    const visible = (t) => (typeof t === 'string' ? page.getByText(t, { exact: true }) : page.getByText(t)).filter({ visible: true });
    const has = (t, what) => visible(t).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const none = async (t, what) => (await visible(t).count()) && report(where.current, 'texte en trop', `« ${t} » affiché ${what}`);
    const tab = async (mark) => {
      await page.goto(`${BASE}/seances`);
      await visible(mark).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'écran absent', `pas de « ${mark} » dans Séances`));
      await page.waitForTimeout(1500); // le soleil a fini de se lever
    };
    return { context, page, has, none, tab, where };
  };
  const trail = (page) => page.getByRole('slider', { name: /^Ton programme/ }).filter({ visible: true });
  /** Transparence totale du grand soleil (disque de 72 px) : 1 levé, 0 caché. */
  const bigSun = (page) =>
    page.evaluate(() => {
      const el = [...document.querySelectorAll('[data-decor="ciel"] div')].find((n) => n.offsetWidth === 72 && n.offsetHeight === 72 && n.getClientRects().length);
      let o = el ? 1 : -1;
      for (let n = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
      return Math.round(o * 100) / 100;
    });

  const done = async (vp) => {
    const { context, page, has, none, tab, where } = await open(vp, 'programme-fini', '2026-11-25', `Bilan · ${vp.width}`);
    await tab('20 sur 24');
    for (const t of ['4 semaines', 'Programme fini, séances tenues', 'Choisir la suite', 'S1', 'S4', 'Stretching', '4 échecs', 'Tractions', 'Plus gros progrès', '4 × 7 → 4 × 11', 'Sans progrès', '1 en baisse', 'Tous les exercices', /^\d en progrès sur \d+$/, 'Séance libre']) await has(t, 'du bilan');
    for (const t of ['Historique', 'Programme']) await none(t, 'dans le bilan');
    if ((await yellowCountOnce(page, 1)) !== 1) report(where.current, 'boutons jaunes', `${(await yellowButtons(page)).length} bouton(s) jaune(s) (attendu : 1)`);
    if ((await bigSun(page)) !== 1) report(where.current, 'soleil', `grand soleil à ${await bigSun(page)} au bilan (attendu : 1)`);
    const free = await btn(page, 'Séance libre').boundingBox();
    if (vp === VIEWPORTS.telephone && free.y + free.height > 713) report(where.current, 'écran trop long', `« Séance libre » finit à ${Math.round(free.y + free.height)} px (713 au plus)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-${vp.width}.png` });

    where.current = `Bilan · échecs · ${vp.width}`;
    await btn(page, /^4 échecs, /, false).click();
    for (const t of ['Bilan', 'Jeudi 29 octobre', 'téléphone, fatigue', 'flemme', 'pas notée']) await has(t, 'de la liste des échecs');
    await none('Tous les exercices', 'dans la liste des échecs');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-echecs-${vp.width}.png` });
    await btn(page, 'Revenir au bilan').click();

    where.current = `Bilan · exercices · ${vp.width}`;
    await btn(page, /^Tous les exercices/, false).click();
    for (const t of ['Développé couché', '4 × 7 à 50 kg → 4 × 7 à 55 kg', 'En baisse', 'Sans progrès', 'Fait une seule fois', 'Face pull']) await has(t, 'de la liste des exercices');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-exercices-${vp.width}.png`, fullPage: true });
    await btn(page, 'Revenir au bilan').click();
    await has('Tous les exercices', 'après « Bilan »');

    // Le sentier se parcourt comme pendant le programme ; le bouton ou le doigt au sommet ramène au bilan.
    where.current = `Bilan · sentier · ${vp.width}`;
    const x = trailXs(24, vp.width);
    const y = async () => (await trail(page).boundingBox()).y + 185;
    await page.mouse.click(x[1], await y());
    for (const t of ['séance 2 sur 24', 'Jambes', 'Squat', 'Revenir au bilan']) await has(t, 'd’une séance touchée');
    await none('Choisir la suite', 'pendant qu’une séance est montrée');
    await page.waitForTimeout(1000);
    if ((await bigSun(page)) !== 0) report(where.current, 'soleil', 'le grand soleil reste levé pendant qu’une séance est montrée');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-seance-${vp.width}.png` });
    await btn(page, 'Revenir au bilan').click();
    await has('20 sur 24', 'après « Revenir au bilan »');
    await page.mouse.click(x[3], await y());
    await has('séance 4 sur 24', 'après un toucher');
    await page.mouse.move(x[3], await y());
    await page.mouse.down();
    for (const at of [x[8], x[15], x[23], (322 * vp.width) / 400]) await page.mouse.move(at, await y(), { steps: 3 });
    await page.mouse.up();
    await has('20 sur 24', 'une fois le doigt au sommet');

    where.current = `Bilan · Programmes · ${vp.width}`;
    await btn(page, 'Choisir la suite').click();
    await btn(page, 'Tous les programmes').click();
    await has('20 sur 24 séances tenues', 'dans Programmes');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-programmes-${vp.width}.png` });
    // Huit jours après la dernière séance : l'écran sans programme revient, le bilan reste dans Programmes.
    where.current = `Bilan · 8 jours après · ${vp.width}`;
    await page.clock.setFixedTime(new Date('2026-11-28T08:00:00'));
    await tab('20 sur 24');
    await page.clock.setFixedTime(new Date('2026-11-29T08:00:00'));
    await tab('Aucun programme en cours');
    await btn(page, 'Lancer un programme').click();
    await btn(page, 'Tous les programmes').click();
    await btn(page, 'Bilan du programme Force').click();
    for (const t of ['Force', '4 semaines', 'Programme fini, séances tenues', 'Plus gros progrès']) await has(t, 'du bilan ouvert depuis Programmes');
    await none('Stretching', 'dans le bilan ouvert depuis Programmes');
    await page.waitForTimeout(600);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-ouvert-${vp.width}.png` });
    await btn(page, 'Retour').click();
    await has('20 sur 24 séances tenues', 'après « Retour »');
    await page.goto(`${BASE}/bilan?plan=inconnu`);
    await has('Ce programme n’existe plus.', 'pour un programme inconnu');
    await context.close();
  };

  // La dernière séance se termine : sans quitter l'appli, le soleil se lève derrière le sommet.
  const last = async () => {
    const { context, page, has, tab, where } = await open(VIEWPORTS.telephone, 'programme-dernier', '2026-11-28', 'Bilan · dernière séance');
    await tab('séance 24 sur 24');
    if ((await bigSun(page)) !== 0) report(where.current, 'soleil', 'le grand soleil est levé avant la dernière séance');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-avant.png` });
    await btn(page, 'Commencer Sortie longue et renforcement').click();
    for (let i = 0; i < 2; i++) {
      await page.clock.setFixedTime(new Date(new Date('2026-11-28T08:00:00').getTime() + (i + 1) * 60_000));
      await btn(page, 'Valider la série').click({ timeout: 30_000 });
      await page.waitForTimeout(500);
    }
    await btn(page, 'Terminer').click({ timeout: 30_000 });
    where.current = 'Bilan · dernière séance finie';
    await page.waitForTimeout(800);
    if (!page.url().includes('/seances')) await page.goBack();
    await has('20 sur 24', 'une fois la dernière séance finie');
    await has('Séance libre du soir', '(séance hors programme du jour)');
    await page.waitForTimeout(1600);
    if ((await bigSun(page)) !== 1) report(where.current, 'soleil', 'le soleil ne se lève pas après la dernière séance');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bilan-apres.png` });
    await context.close();
  };
  await together([done(VIEWPORTS.telephone), done(VIEWPORTS.petit), last()]);
}

/**
 * Lot 48b : onglet Séances sans programme (`?seed=seances-libres`, mercredi 25 nov. 2026, 13 séances en 30 jours) : relief
 * parcouru au doigt, séances du même type, « Composer », « Refaire la dernière » (liste préremplie, rien d'écrit avant
 * « Commencer ») ; séance prévue aujourd'hui (`seances-prevue`) : c'est elle le titre, puis « Séance libre » une fois faite.
 */
async function reliefPass(browser) {
  const open = async (vp, seed, name) => {
    const where = { current: name };
    const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(MORNING));
    await page.goto(`${BASE}/?seed=${seed}`);
    await waitReady(page);
    const visible = (t) => (typeof t === 'string' ? page.getByText(t, { exact: true }) : page.getByText(t)).filter({ visible: true });
    const has = (t, what) => visible(t).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const none = async (t, what) => (await visible(t).count()) && report(where.current, 'texte en trop', `« ${t} » affiché ${what}`);
    const tab = async () => {
      await page.goto(`${BASE}/seances`);
      await visible(/en 30 jours$/).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'relief absent', 'pas de « n séances en 30 jours »'));
      await page.waitForTimeout(1100); // le soleil a fini de se poser
    };
    await tab();
    return { context, page, has, none, tab, where };
  };
  const AGO = [29, 28, 26, 24, 23, 21, 19, 10, 8, 6, 5, 3, 1];
  const free = async (vp) => {
    const { context, page, has, none, tab, where } = await open(vp, 'seances-libres', `Sans programme · ${vp.width}`);
    const yellow = async (n) => {
      const got = await yellowCountOnce(page, n);
      if (got !== n) report(where.current, 'boutons jaunes', `${got} bouton(s) jaune(s) (attendu : ${n})`);
    };
    for (const t of ['13 séances en 30 jours', 'Aucun programme en cours', 'Séance libre', 'il y a 30 jours', 'aujourd’hui', 'Composer', 'Refaire la dernière', 'Pull B, hier', 'Lancer un programme', '13 en 30 jours']) await has(t, 'de l’onglet Séances');
    await none('Revenir à aujourd’hui', 'alors que le soleil est à sa place');
    await yellow(1);
    if (await btn(page, /^Montrer les autres/, false).count()) report(where.current, 'bouton en trop', '« Montrer les autres » sans séance montrée');
    const end = await btn(page, /^Historique, /, false).boundingBox();
    if (vp === VIEWPORTS.telephone && end.y + end.height > 713) report(where.current, 'écran trop long', `« Historique » finit à ${Math.round(end.y + end.height)} px (713 au plus)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/relief-${vp.width}.png` });

    // Glisser d'aujourd'hui à la 6e séance : une vibration par cran, rien ne s'ouvre au relâcher.
    where.current = `Sans programme · glisser · ${vp.width}`;
    const zone = page.getByRole('slider', { name: /^Tes séances/ }).filter({ visible: true });
    const x = AGO.map((ago) => ((16 + (29 - ago) * 11.4) * vp.width) / 400);
    const y = (await zone.boundingBox()).y + 185;
    await page.evaluate(() => {
      window.__vibrations = 0;
      navigator.vibrate = () => ++window.__vibrations > 0;
    });
    await page.mouse.move((366 * vp.width) / 400, y);
    await page.mouse.down();
    for (let i = 12; i >= 5; i--) await page.mouse.move(x[i], y, { steps: 2 });
    await has('Mercredi 4 novembre, faite', 'pendant le geste');
    await page.mouse.up();
    for (const t of ['Jambes', 'Squat', '4 × 8 à 60 kg', '40 min', 'Modifier', 'Revenir à aujourd’hui', '13 séances en 30 jours']) await has(t, 'de la 6e séance');
    await none('Composer', 'pendant qu’une séance est montrée');
    await yellow(0);
    const notches = await page.evaluate(() => window.__vibrations);
    if (notches < 7 || notches > 8) report(where.current, 'vibrations', `${notches} vibration(s) pour 8 crans`);
    if (!page.url().includes('/seances')) report(where.current, 'toucher au relâcher', `relâcher le glisser a ouvert ${page.url()}`);
    await page.waitForTimeout(700);
    await check(page, where.current);

    // Même type : 3 « Jambes » sur 13, les autres s'estompent.
    where.current = `Sans programme · même type · ${vp.width}`;
    await btn(page, 'Montrer les autres Jambes').click();
    await page.waitForTimeout(600);
    const faded = await page.evaluate(() => [...document.querySelectorAll('div')].filter((n) => n.offsetWidth === 8 && Math.abs(getComputedStyle(n).opacity - 0.4) < 0.01).length);
    if (faded !== 10) report(where.current, 'points estompés', `${faded} point(s) estompé(s) (attendu : 10 sur 13)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/relief-type-${vp.width}.png` });
    // Ramener le doigt à droite : aujourd'hui, comme le bouton.
    await page.mouse.click((375 * vp.width) / 400, (await zone.boundingBox()).y + 185);
    await has('Composer', 'après un toucher sur aujourd’hui');
    await page.mouse.click(x[0], (await zone.boundingBox()).y + 185);
    await has('Mardi 27 octobre, faite', 'pour la première séance');
    await btn(page, 'Revenir à aujourd’hui').click();
    await has('Refaire la dernière', 'après « Revenir à aujourd’hui »');

    // Refaire la dernière : liste préremplie ; revenir en arrière n'écrit rien ; « Commencer » garde le nom.
    where.current = `Sans programme · refaire · ${vp.width}`;
    await btn(page, 'Refaire la dernière, Pull B, hier').click();
    for (const t of ['Commencer · 2 exercices', 'Tirage vertical', '4 × 10 à 45 kg', 'Curl']) await has(t, 'de la séance à refaire');
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/relief-refaire-${vp.width}.png` });
    await tab();
    await has('13 séances en 30 jours', 'après être revenu sans commencer');
    await none('Pull B', 'après être revenu sans commencer');
    await btn(page, 'Refaire la dernière, Pull B, hier').click();
    await btn(page, 'Commencer · 2 exercices').click();
    await btn(page, 'Valider la série').click({ timeout: 30_000 });
    await page.waitForTimeout(600);
    await tab();
    for (const t of ['Pull B', 'Reprendre', 'Séance libre']) await has(t, 'une fois la séance refaite commencée');
    await check(page, `${where.current} · commencée`);
    await context.close();
  };
  const planned = async () => {
    const { context, page, has, none, tab, where } = await open(VIEWPORTS.telephone, 'seances-prevue', 'Sans programme · séance prévue');
    for (const t of ['Push A', '18:00, 40 min, 2 exercices', 'Commencer', 'Séance libre', 'Course', 'échec', 'Refaire la dernière']) await has(t, 'd’un jour avec une séance prévue');
    await none('Composer', 'alors qu’une séance est prévue');
    if ((await yellowCountOnce(page, 1)) !== 1) report(where.current, 'boutons jaunes', 'un seul bouton jaune attendu');
    const end = await btn(page, /^Historique, /, false).boundingBox();
    if (end.y + end.height > 713) report(where.current, 'écran trop long', `« Historique » finit à ${Math.round(end.y + end.height)} px (713 au plus)`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/relief-prevue.png` });
    await btn(page, 'Séance libre').click();
    await has('Touche les exercices à faire : ils s’ajoutent ici avec leurs derniers réglages.', 'après « Séance libre »');
    // Faite : le titre redevient « Séance libre », un point de plus, sa ligne dit « faite ».
    where.current = 'Sans programme · séance prévue faite';
    await tab();
    await btn(page, 'Commencer Push A').click();
    const validate = btn(page, 'Valider la série');
    const skip = btn(page, 'Passer le repos');
    for (let i = 0; i < 7; i++) {
      // Une minute par série : sans cela, l'appli demande « Valider quand même ? » (double appui).
      await page.clock.setFixedTime(new Date(new Date(MORNING).getTime() + (i + 1) * 60_000));
      await validate.click({ timeout: 30_000 });
      if (i < 6) await skip.click({ timeout: 10_000 });
    }
    await btn(page, 'Terminer').click({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await tab();
    for (const t of ['14 séances en 30 jours', 'Composer', 'faite', 'Push A, aujourd’hui']) await has(t, 'une fois la séance prévue faite');
    await check(page, where.current);
    await context.close();
  };
  await together([free(VIEWPORTS.telephone), free(VIEWPORTS.petit), planned()]);
}

/**
 * Onglet Séances sur la base extrême (mercredi 25 nov. 2026) : plusieurs séances aujourd'hui, un programme à venir,
 * séance faite à corriger, tuiles et préréglages, Programmes, Modèles, Historique ; puis base vide.
 */
async function seancesPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Séances · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  const visible = (text) => (typeof text === 'string' ? page.getByText(text, { exact: true }) : page.getByText(text)).filter({ visible: true });
  const expect = async (text, what) => {
    if (!(await visible(text).count())) report(where.current, 'texte absent', `« ${text} » absent ${what}`);
  };
  const open = async () => {
    await page.goto(`${BASE}/seances`);
    await visible(/en 30 jours$/).first().waitFor({ timeout: 120_000 });
    await page.waitForTimeout(400);
  };

  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await open();

  // a) Aujourd'hui (mercredi) : la première séance à faire, les autres du jour dessous, le programme à venir, tuiles.
  where.current = 'Séances · aujourd’hui';
  await btn(page, /^Commencer Séance /, false).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'bouton absent', '« Commencer » absent alors qu’une séance est prévue aujourd’hui'));
  for (const t of ['Stretching', 'Méditation', 'Fractionné', 'Séance libre', 'Programme', 'commence lundi']) await expect(t, 'de l’onglet Séances');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seances-aujourdhui.png`, fullPage: true });

  // b2) « Modifier » une séance faite (S2b) : erreur lisible, série corrigée, ajoutée, retirée, durée, ressenti, note.
  where.current = 'Séances · modifier une séance faite';
  const editBtn = page.getByRole('button', { name: 'Modifier la séance faite Séance course et force' }).filter({ visible: true }).first();
  // Lundi 23 : au jour 27 du relief ; deux séances ce jour-là, « course et force » à 18:00 est la première.
  await page.mouse.click(((16 + (27 - 0.15) * 11.4) * VIEWPORTS.petit.width) / 400, 104 + 185);
  await visible('Lundi 23 novembre, faite').first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance non choisie', 'toucher le relief ne montre pas la séance de lundi'));
  await visible('Squat').first().waitFor({ timeout: 10_000 }).catch(() => {}); // le détail attend l'arrêt du doigt
  await expect('Squat', 'du détail de la séance faite');
  await expect(/^1 × 8 à \d+(,\d+)? kg$/, 'des séries faites (« 1 × 8 à 70 kg »)');
  await editBtn.click();
  await visible('Modifier la séance').first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'fenêtre absente', '« Modifier » n’ouvre pas la correction de la séance'));
  await check(page, where.current);
  await page.waitForTimeout(600); // fin de l'animation de la fenêtre
  await page.screenshot({ path: `${OUT}/seances-modifier.png`, fullPage: true });
  const squatValue = page.getByLabel('Squat, série 1 : répétitions', { exact: true });
  await squatValue.fill('abc');
  await page.getByRole('button', { name: 'Enregistrer les corrections' }).click();
  await expect('Squat, série 1 : nombre de répétitions invalide.', 'pour une série illisible');
  await squatValue.fill('6');
  await page.getByLabel('Squat, série 1 : charge en kg', { exact: true }).fill('72,5');
  await page.getByRole('button', { name: 'Ajouter une série à Squat' }).click();
  if ((await page.getByLabel('Squat, série 2 : répétitions', { exact: true }).inputValue().catch(() => '')) !== '6') report(where.current, 'série non recopiée', 'la série ajoutée ne recopie pas la précédente');
  await page.getByLabel('Durée de la séance', { exact: true }).fill('50');
  await page.getByRole('button', { name: 'Ressenti 8 sur 10' }).click();
  await page.getByLabel('Note de séance', { exact: true }).fill('Corrigé après coup');
  await check(page, `${where.current} · saisie`);
  await page.getByRole('button', { name: 'Enregistrer les corrections' }).click();
  await visible('2 × 6 à 72,5 kg').first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'correction absente', '« 2 × 6 à 72,5 kg » absent de la carte après correction'));
  await expect('50 min · ressenti 8/10', 'de la carte après correction');
  await expect('Corrigé après coup', 'de la carte après correction (note)');
  await expect('Note de séance', 'du détail d’une séance faite avec note');
  await editBtn.click();
  await page.getByRole('button', { name: 'Retirer la série 2 de Squat' }).click();
  if (await page.getByLabel('Squat, série 2 : répétitions', { exact: true }).count()) report(where.current, 'série non retirée', '« × » ne retire pas la série');
  await page.getByRole('button', { name: 'Enregistrer les corrections' }).click();
  await visible('1 × 6 à 72,5 kg').first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'série non retirée', 'la carte ne montre pas « 1 × 6 à 72,5 kg » après avoir retiré une série'));
  await check(page, where.current);

  // f) Tuile « Stretching » : le minuteur d'intervalles s'ouvre.
  where.current = 'Séances · tuile';
  await page.getByRole('button', { name: /^Lancer Stretching/ }).click();
  await page.waitForURL(/\/intervalles/, { timeout: 30_000 }).catch(() => report(where.current, 'tuile', '« Stretching » n’ouvre pas le minuteur d’intervalles'));
  await page.waitForTimeout(600);
  await visible(/Stretching · 8 postures × 45 s/).first().waitFor({ timeout: 30_000 }).catch(() => {});
  await expect(/Stretching · 8 postures × 45 s/, 'du minuteur lancé par la tuile (préréglage par défaut)');
  await check(page, where.current);

  // f0) Appui long sur une tuile (S3) : panneau des préréglages, sans lancer la tuile au relâcher.
  where.current = 'Séances · panneau de tuile';
  await open();
  const medTile = page.getByRole('button', { name: /^Lancer Méditation, / }).filter({ visible: true });
  await longPress(page, medTile);
  if (!page.url().includes('/seances')) report(where.current, 'toucher au relâcher', `relâcher l’appui long sur la tuile l’a lancée : ${page.url()}`);
  for (const t of ['Respiration 4-7-8', 'par défaut', 'HABITUDE LIÉE', 'Lier à l’habitude « Méditation » ?', 'La durée faite est enregistrée même sans habitude liée.', 'Rétablir les préréglages d’origine'])
    await expect(t, 'du panneau de la tuile Méditation');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seances-tuile-panneau.png`, fullPage: true });
  await page.getByRole('button', { name: 'Lier à l’habitude Méditation' }).click();
  await expect('« Méditation » est cochée quand tu finis une pratique de cette tuile.', 'après « Lier »');
  // Appui long sur une ligne : par défaut, puis supprimer ; le relâcher ne lance rien.
  await longPress(page, page.getByRole('button', { name: /^Lancer 5 min, / }));
  if (!page.url().includes('/seances')) report(where.current, 'toucher au relâcher', 'relâcher l’appui long sur une ligne l’a lancée');
  await page.getByRole('button', { name: 'Définir 5 min par défaut' }).click();
  await page.waitForTimeout(300);
  if (!(await page.getByRole('button', { name: 'Lancer 5 min, 5 min, par défaut' }).count())) report(where.current, 'défaut inchangé', '« 5 min » n’est pas devenu le préréglage par défaut');
  await longPress(page, page.getByRole('button', { name: /^Lancer 20 min, / }));
  await page.getByRole('button', { name: 'Supprimer le préréglage 20 min' }).click();
  await page.waitForTimeout(300);
  if (await page.getByRole('button', { name: /^Lancer 20 min, / }).count()) report(where.current, 'préréglage non supprimé', '« 20 min » est encore listé après « Supprimer »');
  await check(page, `${where.current} · actions`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  if (!(await page.getByRole('button', { name: 'Lancer Méditation, 5 min' }).filter({ visible: true }).count())) report(where.current, 'tuile non mise à jour', 'la tuile ne montre pas le nouveau préréglage par défaut (5 min)');
  // Rétablir : les préréglages d'origine reviennent, l'habitude liée reste.
  await longPress(page, medTile);
  await page.getByRole('button', { name: 'Rétablir les préréglages d’origine' }).click();
  await expect('Les préréglages de cette tuile reviennent à ceux d’origine. L’habitude liée et ce qui est déjà fait restent.', 'avant de rétablir');
  await page.getByRole('button', { name: 'Rétablir', exact: true }).click();
  await page.waitForTimeout(300);
  if (!(await page.getByRole('button', { name: 'Lancer 10 min, 10 min, par défaut' }).count()) || !(await page.getByRole('button', { name: /^Lancer 20 min, / }).count()))
    report(where.current, 'non rétabli', 'les préréglages d’origine ne sont pas revenus');
  await expect('« Méditation » est cochée quand tu finis une pratique de cette tuile.', 'après « Rétablir » (habitude gardée)');
  // S3b : « + Nouveau préréglage » (minuteur simple), puis « Modifier » en séquence.
  where.current = 'Séances · nouveau préréglage';
  await page.getByRole('button', { name: 'Nouveau préréglage Méditation' }).click();
  await expect('Nouveau préréglage', 'du titre de l’éditeur');
  for (const t of ['Minuteur', 'Séquence', 'Respiration']) await expect(t, 'du choix minuteur / séquence / respiration');
  await check(page, where.current);
  await page.getByRole('button', { name: 'Enregistrer le préréglage' }).click();
  await expect('Donne un nom au préréglage.', 'après « Enregistrer » sans nom');
  await page.getByLabel('Nom du préréglage').fill('Soir-Été 15');
  await page.getByLabel('Durée en minutes du préréglage').fill('15');
  await page.getByRole('button', { name: 'Enregistrer le préréglage' }).click();
  await page.waitForTimeout(300);
  if (!(await page.getByRole('button', { name: 'Lancer Soir-Été 15, 15 min' }).count())) report(where.current, 'préréglage absent', '« Soir-Été 15 » (15 min) n’apparaît pas dans le panneau après « Enregistrer »');
  where.current = 'Séances · modifier un préréglage';
  await longPress(page, page.getByRole('button', { name: /^Lancer Soir-Été 15, / }));
  if (!page.url().includes('/seances')) report(where.current, 'toucher au relâcher', 'relâcher l’appui long sur le nouveau préréglage l’a lancé');
  await page.getByRole('button', { name: 'Modifier le préréglage Soir-Été 15' }).click();
  await page.getByLabel('Nom du préréglage').waitFor({ timeout: 10_000 }).catch(() => {}); // le menu se ferme d'abord
  await expect('Modifier le préréglage', 'du titre de l’éditeur');
  await page.getByRole('button', { name: 'Séquence', exact: true }).click();
  await expect('Groupe 1', 'de l’éditeur de séquence');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seances-tuile-editeur.png`, fullPage: true });
  await page.getByLabel('Répétitions du groupe 1').fill('3');
  await page.getByRole('button', { name: 'Enregistrer le préréglage' }).click();
  await page.waitForTimeout(300);
  if (!(await page.getByRole('button', { name: 'Lancer Soir-Été 15, 3 min' }).count())) report(where.current, 'préréglage non modifié', '« Soir-Été 15 » ne dure pas 3 min après la modification en séquence');
  await check(page, `${where.current} · panneau`);
  // Lot 21 : créer un préréglage de respiration (cycles et secondes de chaque phase), qui s'ouvre en mode Respiration.
  where.current = 'Séances · préréglage de respiration';
  await page.getByRole('button', { name: 'Nouveau préréglage Méditation' }).click();
  await page.getByRole('button', { name: 'Respiration', exact: true }).click();
  for (const t of ['CYCLES', 'INSPIRE (S)', 'BLOQUE, PLEIN (S)', 'EXPIRE (S)', 'BLOQUE, VIDE (S)', 'Bloque à 0 : pas de pause. Un soleil guide la respiration, sans son ni vibration.'])
    await expect(t, 'de l’éditeur de respiration');
  await check(page, where.current);
  // « Enregistrer » toujours en haut de la feuille (vu au lot 21 : bas de la feuille hors d'atteinte sur le téléphone).
  const saveBox = await page.getByRole('button', { name: 'Enregistrer le préréglage' }).filter({ visible: true }).boundingBox();
  if (!saveBox || saveBox.y > page.viewportSize().height / 3) report(where.current, 'Enregistrer hors d’atteinte', `« Enregistrer » n’est pas en haut de l’éditeur de préréglage (y = ${saveBox?.y ?? 'absent'})`);
  await page.screenshot({ path: `${OUT}/seances-tuile-respiration.png`, fullPage: true });
  await page.getByLabel('Nom du préréglage').fill('Cohérence-Été 5-5');
  await page.getByLabel('Secondes pour inspirer').fill('0');
  await page.getByRole('button', { name: 'Enregistrer le préréglage' }).click();
  await expect('Inspire : entre 1 et 60 secondes.', 'après « Enregistrer » avec une inspiration à 0');
  await page.getByLabel('Nombre de cycles').fill('20');
  await page.getByLabel('Secondes pour inspirer').fill('5');
  await page.getByLabel('Secondes à bloquer poumons pleins').fill('0');
  await page.getByLabel('Secondes pour expirer').fill('5');
  await page.getByLabel('Secondes à bloquer poumons vides').fill('');
  await page.getByRole('button', { name: 'Enregistrer le préréglage' }).click();
  await page.waitForTimeout(300);
  if (!(await page.getByRole('button', { name: 'Lancer Cohérence-Été 5-5, 3 min' }).count())) report(where.current, 'préréglage absent', '« Cohérence-Été 5-5 » (3 min) n’apparaît pas dans le panneau après « Enregistrer »');
  await check(page, `${where.current} · panneau`);
  where.current = 'Séances · panneau de tuile';
  // Lot 21 : toucher « Carré 4-4-4-4 » : lancé une fois en mode Respiration (cercle, phase, points, cycles ;
  // ni gros décompte ni bouton « Passer » du mode Intervalles), enregistré par « Terminer », visible dans l'Analyse.
  const at = (ms) => page.clock.setFixedTime(new Date(new Date(MORNING).getTime() + ms));
  await at(0);
  await page.getByRole('button', { name: /^Lancer Carré 4-4-4-4, / }).click();
  await page.waitForURL(/\/respiration/, { timeout: 30_000 }).catch(() => report(where.current, 'non lancé', 'toucher « Carré 4-4-4-4 » n’ouvre pas le mode Respiration'));
  await visible('Installe-toi').first().waitFor({ timeout: 30_000 }).catch(() => {});
  await expect('Carré 4-4-4-4', 'du titre du mode Respiration');
  await expect('Installe-toi', 'avant la première inspiration');
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'non démarré', 'la respiration ne démarre pas après 3 s'));
  const circle = async () => (await page.getByLabel(/^Soleil de respiration, /).first().getAttribute('aria-label')) ?? '';
  const breathStep = async (ms, phase, extra, size, label) => {
    await at(ms);
    await page.waitForTimeout(400);
    await expect(phase, label);
    await expect(extra, label);
    const c = await circle();
    if (size && !c.endsWith(size)) report(where.current, 'cercle', `${label} : cercle à « ${c} », attendu ${size}`);
  };
  await breathStep(1_000, 'Inspire', 'Cycle 1 / 10 · ≈ 3 min', '', 'à l’inspiration');
  await check(page, `${where.current} · respiration`);
  await page.screenshot({ path: `${OUT}/respiration.png`, fullPage: true });
  await breathStep(5_000, 'Bloque', 'Cycle 1 / 10 · ≈ 3 min', '100 %', 'à la rétention poumons pleins');
  if (!(await page.getByLabel('Seconde 2 sur 4').filter({ visible: true }).count())) report(where.current, 'points', 'les points des secondes ne montrent pas « Seconde 2 sur 4 » à la 2ᵉ seconde de la rétention');
  await breathStep(13_000, 'Bloque', 'Cycle 1 / 10 · ≈ 3 min', '35 %', 'à la rétention poumons vides');
  await breathStep(17_000, 'Inspire', 'Cycle 2 / 10 · ≈ 3 min', '', 'au deuxième cycle');
  // Lot 44c : le soleil dessiné (pas seulement son libellé) suit la phase ; pause : il ne bouge plus. Pas de barre d'onglets.
  const drawn = () =>
    page
      .getByLabel(/^Soleil de respiration, /)
      .filter({ visible: true })
      .first()
      .evaluate((e) => new DOMMatrix(getComputedStyle(e.firstElementChild).transform).a);
  await breathStep(21_000, 'Bloque', 'Cycle 2 / 10 · ≈ 3 min', '100 %', 'à la rétention poumons pleins du deuxième cycle');
  if (Math.abs((await drawn()) - 1) > 0.01) report(where.current, 'soleil', `poumons pleins : soleil dessiné à ${await drawn()}, attendu 1`);
  await page.screenshot({ path: `${OUT}/respiration-plein.png`, fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) report(where.current, 'halo', 'le halo du soleil élargit la page : il doit être coupé au bord de l’écran');
  await breathStep(29_000, 'Bloque', 'Cycle 2 / 10 · ≈ 3 min', '35 %', 'à la rétention poumons vides du deuxième cycle');
  if (Math.abs((await drawn()) - 0.35) > 0.01) report(where.current, 'soleil', `poumons vides : soleil dessiné à ${await drawn()}, attendu 0,35`);
  await breathStep(33_000, 'Inspire', 'Cycle 3 / 10 · ≈ 3 min', '', 'au troisième cycle');
  await page.getByRole('button', { name: 'Mettre en pause' }).click();
  await expect('EN PAUSE', 'après « Mettre en pause »');
  await page.waitForTimeout(300);
  const still = await drawn();
  await page.waitForTimeout(700);
  if (Math.abs((await drawn()) - still) > 0.001) report(where.current, 'pause', `le soleil bouge pendant la pause : ${still} puis ${await drawn()}`);
  await check(page, `${where.current} · respiration en pause`);
  await page.screenshot({ path: `${OUT}/respiration-pause.png`, fullPage: true });
  await page.getByRole('button', { name: 'Reprendre' }).click();
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 10_000 });
  if (await page.getByRole('tab').filter({ visible: true }).count()) report(where.current, 'barre d’onglets', 'la barre d’onglets est visible pendant la respiration');
  for (const t of [/^\d+:\d\d$/, 'Passer', 'Arrêter'])
    if (await visible(t).count()) report(where.current, 'mode Intervalles', `« ${t} » affiché en mode Respiration`);
  await at(65_000);
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await page.waitForURL(/\/seances/, { timeout: 30_000 }).catch(() => report(where.current, 'retour absent', '« Terminer » ne revient pas à l’onglet Séances'));
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/analyse-sport`);
  await visible('PRATIQUES CHRONOMÉTRÉES').first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'pratique absente', '« PRATIQUES CHRONOMÉTRÉES » absent de l’Analyse après une pratique lancée par une tuile'));
  await expect('Méditation', 'des pratiques de l’Analyse (nom de l’habitude liée)');
  await check(page, `${where.current} · Analyse`);
  // Le défaut n'a pas changé : la tuile lance toujours « 10 min ».
  await open();
  if (!(await page.getByRole('button', { name: 'Lancer Méditation, 10 min' }).filter({ visible: true }).count())) report(where.current, 'défaut changé', 'lancer une ligne du panneau a changé le préréglage par défaut');

  // f2) Programme ouvre la semaine, puis les programmes, où sont Modèles et Exercices.
  where.current = 'Séances · liens';
  await open();
  await btn(page, 'Programme, commence lundi').click();
  // Lot 57a : la semaine 1 d'un programme pas encore commencé ; « ··· » mène à la liste, jusqu'au lot 57e.
  await visible(/^Semaine 1 sur \d+$/).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'écran absent', '« Programme » n’ouvre pas la semaine 1 d’un programme qui commence lundi'));
  await page.waitForTimeout(500);
  await check(page, `${where.current} · semaine`);
  await page.screenshot({ path: `${OUT}/seances-programme-a-venir.png` });
  await btn(page, 'Options du programme').click();
  await btn(page, 'Tous les programmes').click();
  await page.getByRole('button', { name: 'Importer un programme' }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'écran absent', 'Programme n’ouvre pas la liste des programmes'));
  await expect(/^Programme importé /, 'de l’écran Programmes');
  await check(page, `${where.current} · Programmes`);
  await btn(page, /^Modèles, \d+$/, false).click();
  await page.getByRole('button', { name: 'Modifier le modèle Haut du corps' }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'écran absent', 'Modèles n’ouvre pas la liste des modèles'));
  await check(page, `${where.current} · Modèles`);
  where.current = 'Séances · historique';
  await open();
  await page.getByRole('button', { name: /^Historique, / }).click();
  await visible(/^\d+ séances? faites?$/).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'écran absent', 'Historique ne s’ouvre pas'));
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seances-historique.png`, fullPage: true });
  // La séance du soir de lundi (faite, seed) : toucher la ligne ouvre la même carte (FAITE, détail des exercices).
  await page.getByRole('button', { name: /^lun\. 23 nov\., Séance du soir/ }).first().click();
  await visible(/^LUN\. 23 · 22:15 · FAITE$/).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'carte absente', 'toucher une séance de l’historique n’ouvre pas sa carte'));
  await expect('Tractions', 'de la carte ouverte depuis l’historique');
  await check(page, `${where.current} · carte`);
  // Séance cochée sans chrono (lundi soir) : « Modifier » depuis l'historique, « Aucune série notée ».
  await page.getByRole('button', { name: 'Modifier la séance faite Séance du soir' }).click();
  await visible('Aucune série notée.').first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', '« Aucune série notée. » absent de la correction d’une séance sans séries'));
  await check(page, `${where.current} · modifier`);
  await page.getByRole('button', { name: 'Ajouter une série à Tractions' }).click();
  await page.getByRole('button', { name: 'Enregistrer les corrections' }).click();
  await page.waitForTimeout(800);
  if (!(await page.getByRole('button', { name: /^lun\. 23 nov\., Séance du soir/ }).filter({ visible: true }).count())) report(where.current, 'liste perdue', 'la liste de l’historique n’est plus affichée après une correction');
  await page.goto(`${BASE}/reglages`);
  await page.getByText('Réglages', { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
  if (await page.getByRole('button', { name: 'Importer un programme' }).filter({ visible: true }).count()) report('Réglages', 'rubrique en trop', 'Réglages montre encore les programmes (déplacés dans Séances)');

  // g) Base vide : une plaine, « Composer », rien à refaire.
  where.current = 'Séances · base vide';
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await open();
  for (const t of ['aucune séance en 30 jours', 'Séance libre', 'Aucun programme en cours', 'Composer', 'Lancer un programme', 'rien encore']) await expect(t, 'sans aucune séance');
  if (await visible('Refaire la dernière').count()) report(where.current, 'ligne en trop', '« Refaire la dernière » sans aucune séance faite');
  await page.mouse.click(60, 104 + 185); // aucune séance où aller : rien ne change
  await page.waitForTimeout(300);
  await expect('Composer', 'après un toucher sur la plaine');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/seances-vide.png`, fullPage: true });
  await page.goto(`${BASE}/historique`);
  await visible('0 séance faite').first().waitFor({ timeout: 30_000 }).catch(() => {});
  for (const t of ['0 séance faite', 'Aucune séance faite pour l’instant. Elles s’ajoutent ici à la fin de chaque séance.']) await expect(t, 'de l’historique vide');
  await page.goto(`${BASE}/programmes`);
  await visible('Importer un programme').first().waitFor({ timeout: 30_000 }).catch(() => {});
  await expect('Un programme de plusieurs semaines (en JSON) remplit le planning de ses séances.', 'des programmes vides');
  await check(page, `${where.current} · programmes`);
  // Lot 39 : l'écran d'import ne cite plus de fichier du dépôt.
  await page.goto(`${BASE}/import-programme`);
  await page.getByLabel('Texte du programme').waitFor({ timeout: 60_000 });
  await expect('Colle ici le programme préparé par Claude, au format JSON.', 'de l’écran d’import');
  if (await page.getByText(/docs\/|\.md/).count()) report(where.current, 'texte technique', 'l’écran d’import cite un fichier du dépôt');
  await context.close();
}

/**
 * S5 : garde-fous séances. Retirer une séance déjà notée demande quoi faire des séries (supprimées : la séance
 * ne compte plus ; gardées : elle reste dans l'Historique, « bloc retiré du planning », et se supprime de là) ;
 * ajouter une séance à heure fixe un jour qui en a une sans heure propose de planifier celle-ci ; une série
 * validée moins de 2 s après la précédente demande confirmation.
 */
async function gardesPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Garde-fous · chargement' };
  watchConsole(page, where);
  const t0 = new Date(MORNING).getTime();
  await page.clock.setFixedTime(new Date(t0));
  const visible = (text) => (typeof text === 'string' ? page.getByText(text, { exact: true }) : page.getByText(text)).filter({ visible: true });
  const expect = async (text, what) => {
    await visible(text).first().waitFor({ timeout: 10_000 }).catch(() => {});
    if (!(await visible(text).count())) report(where.current, 'texte absent', `« ${text} » absent ${what}`);
  };
  const historyCount = async () => {
    await page.goto(`${BASE}/historique`);
    const sub = visible(/^\d+ séances? faites?$/).first();
    await sub.waitFor({ timeout: 60_000 });
    await page.waitForTimeout(300);
    return Number((await sub.textContent()).split(' ')[0]);
  };
  const day = async (k) => {
    await page.goto(`${BASE}/?w=1&day=${k}`);
    await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 120_000 });
    await page.waitForTimeout(600);
  };
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  const n0 = await historyCount();

  // a) Retirer une séance notée (lundi 23 nov.) : « Supprimer aussi les séries » → elle ne compte plus nulle part.
  where.current = 'Garde-fous · retirer une séance notée';
  await day('2026-11-23');
  const row23 = page.getByRole('button', { name: /^Séance course et force, 18:00 à 18:45(, [a-zé0-9 ,]+)?\. Ouvrir$/ });
  await longPress(page, row23);
  await page.getByRole('button', { name: 'Supprimer : Séance course et force' }).click();
  await expect('Séance déjà notée', 'du titre de la question');
  await expect('« Séance course et force » a 1 série notée et la durée de la séance. Gardées, elles restent dans l’Analyse et l’Historique. Supprimées, la séance ne compte plus nulle part.', 'de la question');
  if (!(await row23.count())) report(where.current, 'retiré trop tôt', 'le bloc a été retiré avant la réponse à la question');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/garde-retirer.png` });
  await page.getByRole('button', { name: 'Supprimer aussi les séries' }).click();
  await page.waitForTimeout(1000);
  if (await row23.count()) report(where.current, 'bloc non retiré', 'la séance est encore au planning après « Supprimer aussi les séries »');
  const n1 = await historyCount();
  if (n1 !== n0 - 1) report(where.current, 'séance encore comptée', `Historique : ${n1} séances au lieu de ${n0 - 1} après « Supprimer aussi les séries »`);

  // b) « Garder les séries » (vendredi 20 nov.) : listée « bloc retiré du planning », puis supprimée depuis l'Historique.
  where.current = 'Garde-fous · garder les séries';
  await day('2026-11-20');
  const row20 = page.getByRole('button', { name: /^Séance course et force, 18:00 à 18:45(, [a-zé0-9 ,]+)?\. Ouvrir$/ });
  await longPress(page, row20);
  await page.getByRole('button', { name: 'Supprimer : Séance course et force' }).click();
  await page.getByRole('button', { name: 'Garder les séries' }).click();
  await page.waitForTimeout(1000);
  if (await row20.count()) report(where.current, 'bloc non retiré', 'la séance est encore au planning après « Garder les séries »');
  const n2 = await historyCount();
  if (n2 !== n1) report(where.current, 'séance perdue', `Historique : ${n2} séances au lieu de ${n1} après « Garder les séries »`);
  where.current = 'Garde-fous · historique, bloc retiré';
  const removedRow = page.getByRole('button', { name: /^ven\. 20 nov\., .*bloc retiré du planning$/ });
  if (!(await removedRow.count())) report(where.current, 'séance absente', 'la séance gardée n’est pas listée « bloc retiré du planning »');
  await check(page, where.current);
  await removedRow.first().click();
  await expect('Son bloc a été retiré du planning, mais elle compte encore dans l’Analyse.', 'de la carte');
  await page.getByRole('button', { name: /^Supprimer la séance / }).click();
  await expect('Ses séries, sa durée et son ressenti sont effacés : elle ne compte plus dans l’Analyse.', 'avant de supprimer');
  await check(page, `${where.current} · confirmation`);
  await page.screenshot({ path: `${OUT}/garde-historique.png` });
  await page.getByRole('button', { name: /^Supprimer définitivement / }).click();
  await page.waitForTimeout(1000);
  const n3 = Number((await visible(/^\d+ séances? faites?$/).first().textContent()).split(' ')[0]);
  if (n3 !== n1 - 1) report(where.current, 'séance non supprimée', `Historique : ${n3} séances au lieu de ${n1 - 1} après « Supprimer »`);

  // c) Nouvelle séance à heure fixe aujourd'hui, qui a déjà des séances sans heure : proposer de planifier l'existante.
  where.current = 'Garde-fous · séance déjà prévue';
  await gotoToday(page);
  const addSession = async (title) => {
    await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
    await page.getByLabel('Titre du bloc').waitFor({ timeout: 30_000 });
    await page.getByLabel('Titre du bloc').fill(title);
    await page.getByRole('button', { name: 'Type : Séance', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Enregistrer', exact: true }).click();
  };
  const untimedRows = () => page.getByRole('button', { name: /, sans horaire\. Ouvrir$/ }).count();
  const untimedBefore = await untimedRows();
  await addSession('Séance en double');
  await expect('Séance déjà prévue', 'du titre de la question');
  await expect(/^« [\s\S]+ » est déjà prévue ce jour-là, sans heure\. La planifier à \d\d:\d\d plutôt que d’ajouter une 2ᵉ séance \?$/, 'de la question');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/garde-deja-prevue.png` });
  await page.getByRole('button', { name: /^Planifier « [\s\S]+ » à \d\d:\d\d$/ }).click();
  await page.waitForTimeout(1200);
  if (await page.getByRole('button', { name: /^Séance en double, / }).count()) report(where.current, 'séance ajoutée', '« Planifier » a ajouté une 2ᵉ séance');
  if ((await untimedRows()) !== untimedBefore - 1) report(where.current, 'non planifiée', 'la séance sans heure n’a pas reçu l’heure choisie');
  // « Ajouter quand même » : la 2ᵉ séance est bien ajoutée.
  await addSession('Séance en double');
  await page.getByRole('button', { name: 'Ajouter quand même' }).click();
  await page.waitForTimeout(1200);
  if (!(await page.getByRole('button', { name: /^Séance en double, \d\d:\d\d à \d\d:\d\d(, [a-zé0-9 ,]+)?\. Ouvrir$/ }).count())) report(where.current, 'séance non ajoutée', '« Ajouter quand même » n’ajoute pas la séance');

  // d) Double toucher sur « Valider la série » (pas de repos entre les deux) : confirmation demandée.
  where.current = 'Garde-fous · double toucher';
  await page.getByRole('button', { name: /^Séance haut du corps, / }).first().click();
  await page.getByRole('button', { name: 'Commencer la séance' }).click();
  const validate = page.getByRole('button', { name: 'Valider la série' });
  await validate.waitFor({ timeout: 30_000 });
  await validate.click();
  await page.getByRole('button', { name: 'Passer le repos' }).click();
  await validate.click(); // horloge arrêtée : moins de 2 s après la précédente
  await expect('Une série vient d’être validée. Valider aussi celle-ci ?', 'après un double toucher');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/garde-double.png` });
  await page.getByRole('button', { name: 'Ne pas valider la série' }).click();
  await expect(/série 2 sur 4$/, 'après « Annuler » (aucune série en plus)');
  await page.clock.setFixedTime(new Date(t0 + 3_000));
  await page.waitForTimeout(300);
  await validate.click();
  await page.getByRole('button', { name: 'Passer le repos' }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'question en trop', 'la série validée 3 s après la précédente demande encore confirmation'));
  await context.close();
}

// ——— Lot 14 : Réglages rangés (accueil en liste, un sous-écran par réglage) ———
/** Vrai si la page ou un de ses panneaux défile en hauteur (contenu plus haut que l'écran). */
const scrollsVertically = (page) =>
  page.evaluate(() =>
    [document.scrollingElement, ...document.querySelectorAll('*')].some((e) => {
      if (!e || e.scrollHeight <= e.clientHeight + 1) return false;
      if (e === document.scrollingElement) return true;
      const st = getComputedStyle(e);
      return (st.overflowY === 'auto' || st.overflowY === 'scroll') && e.getBoundingClientRect().height > 0 && e.checkVisibility();
    }),
  );

/**
 * Lot 18 : bloc avec pratique. Demain (données extrêmes), toucher le rond de « Méditation guidée » (icône de sa
 * tuile : testée dans tests/logic.test.ts) ouvre son détail (pratique, « Lancer », « Modifier le bloc ») ; « Lancer » ouvre le minuteur du
 * préréglage ; quitter sans terminer ne coche rien ; « Terminer » coche le bloc et la pratique compte dans l'Analyse.
 * « Souffle du soir » (préréglage supprimé) montre le préréglage par défaut de sa tuile.
 */
async function pratiquePass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Pratique · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  const tomorrow = async () => {
    await gotoToday(page);
    await btn(page, 'Jour suivant').click();
    await page.getByRole('button', { name: /^Méditation guidée, 07:00 à 07:10/ }).filter({ visible: true }).first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(400);
  };
  const ring = () => page.getByRole('button', { name: /^Méditation guidée, 07:00 à 07:10/ }).filter({ visible: true }).first();

  where.current = 'Pratique · rond du bloc';
  await tomorrow().catch(() => report(where.current, 'bloc absent', '« Méditation guidée » absent de demain'));
  if (!(await ring().count())) return context.close();
  await check(page, where.current);

  where.current = 'Pratique · détail du bloc';
  await ring().click();
  const launch = btn(page, 'Lancer : Méditation · 10 min');
  await launch.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'lancer absent', 'le détail du bloc n’affiche pas « Lancer »'));
  await expectText(page, where, 'Méditation · 10 min', 'dans le détail du bloc (durée pas répétée)');
  if (!(await btn(page, 'Modifier le bloc').count())) report(where.current, 'modifier absent', '« Modifier le bloc » absent du détail');
  await page.waitForTimeout(500); // fiche ouverte en entier
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/pratique-detail.png` });
  // « Modifier le bloc » ouvre la fiche, avec sa pratique.
  await btn(page, 'Modifier le bloc').click();
  await fiche(page).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'fiche absente', '« Modifier le bloc » n’ouvre pas la fiche'));
  if (!(await page.getByRole('button', { name: /^Habitude ou pratique : Méditation · 10 min/ }).count())) report(where.current, 'pratique absente', 'la fiche du bloc ne reprend pas sa pratique');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);

  // Quitter sans terminer : rien de coché.
  where.current = 'Pratique · quitter sans terminer';
  await tomorrow();
  await ring().click();
  await launch.click();
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'minuteur absent', '« Lancer » n’ouvre pas le minuteur de méditation'));
  if (!/\/meditation\?.*bloc=/.test(page.url())) report(where.current, 'bloc non transmis', `le minuteur ne sait pas quel bloc cocher (${page.url()})`);
  await check(page, where.current);
  await page.goBack();
  await tomorrow();
  if (/, fait\. Ouvrir$/.test((await ring().getAttribute('aria-label')) ?? '')) report(where.current, 'coché sans terminer', 'quitter le minuteur sans « Terminer » a coché le bloc');

  // Terminer : bloc coché, pratique dans l'Analyse.
  where.current = 'Pratique · terminer';
  await ring().click();
  await launch.click();
  await page.getByRole('button', { name: 'Mettre en pause' }).waitFor({ timeout: 30_000 });
  const t0 = await page.evaluate(() => Date.now());
  await page.clock.setFixedTime(new Date(t0 + 601_000));
  await page.getByRole('button', { name: 'Terminer', exact: true }).waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Terminer', exact: true }).click();
  await page.waitForTimeout(800);
  await page.clock.setFixedTime(new Date(MORNING));
  await tomorrow();
  if (!/, fait\. Ouvrir$/.test((await ring().getAttribute('aria-label')) ?? '')) report(where.current, 'bloc non coché', '« Terminer » n’a pas coché le bloc « Méditation guidée »');
  await check(page, where.current);
  await page.goto(`${BASE}/analyse-sport`);
  await page.getByText('Pratiques chronométrées', { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'pratique absente', '« Pratiques chronométrées » absent de l’Analyse après la pratique'));

  // Préréglage supprimé : le bloc prend le préréglage par défaut de sa tuile.
  where.current = 'Pratique · préréglage supprimé';
  await tomorrow();
  await page.getByRole('button', { name: /^Souffle du soir, 21:00 à 21:10/ }).filter({ visible: true }).first().click();
  await btn(page, 'Lancer : Fractionné · 30/30 × 10').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'défaut absent', 'un préréglage supprimé ne laisse pas place au préréglage par défaut de la tuile'));
  await check(page, where.current);
  await context.close();
}

/**
 * Lot 15 : fiche « Nouveau bloc » refaite. Elle tient sur un écran de téléphone sans défiler (tâche, séance
 * avec son modèle, séance modifiée avec Dupliquer et Supprimer), et chaque ligne ouvre son choix.
 */
async function fichePass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Fiche · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  /** Capture de la fiche : images arrivées, sans le contour que le navigateur met au champ actif (absent sur Android). */
  const shot = async (name) => {
    await page.waitForFunction(() => [...document.querySelectorAll('[aria-modal="true"] img')].every((i) => i.complete), null, { timeout: 10_000 });
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/${name}.png` });
  };
  /** La fiche ne défile pas : aucun panneau de la feuille plus haut que sa place, « Enregistrer » à l'écran. */
  const fits = async (what, { withSave = true } = {}) => {
    await page.waitForTimeout(500);
    const over = await page.evaluate(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].pop() ?? document.body;
      return [...dialog.querySelectorAll('*')]
        .filter((e) => ['auto', 'scroll'].includes(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 2)
        .map((e) => e.scrollHeight - e.clientHeight);
    });
    if (over.length) report(where.current, 'fiche qui défile', `${what} : la fiche défile de ${over.join(', ')} px (elle doit tenir sur un écran)`);
    if (!withSave) return;
    const save = page.getByRole('button', { name: /^Enregistrer/ }).filter({ visible: true }).first();
    const box = await save.boundingBox();
    if (!box || box.y + box.height > VIEWPORTS.petit.height) report(where.current, 'enregistrer caché', `${what} : « Enregistrer » sous le bord de l’écran`);
  };

  /** Lot 55a : tout ce qui est jaune dans la fiche (fond, trait, texte, icône) ; seul « Enregistrer » l'est, quand il sert. */
  const yellow = async (what, want) => {
    const got = await page.evaluate(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].pop();
      const own = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      return [...dialog.querySelectorAll('*')]
        .filter((e) => {
          const s = getComputedStyle(e);
          return s.backgroundColor === 'rgb(255, 210, 63)' || (parseFloat(s.borderTopWidth) > 0 && s.borderTopColor === 'rgb(255, 210, 63)') || (parseFloat(s.borderBottomWidth) > 0 && s.borderBottomColor === 'rgb(255, 210, 63)') || (own(e) && s.color === 'rgb(255, 210, 63)');
        })
        .map((e) => e.innerText.trim());
    });
    if (got.join() !== want.join()) report(where.current, 'jaune de la fiche', `${what} : attendu « ${want.join(', ')} », trouvé « ${got.join(', ')} »`);
  };

  // Tâche : titre en premier, puis le type (curseur dedans, en haut de l'écran : le clavier ne le cache pas).
  where.current = 'Fiche · nouvelle tâche';
  await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
  const title = page.getByLabel('Titre du bloc');
  await title.waitFor({ timeout: 30_000 });
  await page.waitForTimeout(500);
  if ((await btn(page, 'Type : Tâche').getAttribute('aria-selected')) !== 'true') report(where.current, 'type par défaut', '« Tâche » n’est pas choisi par défaut');
  for (const k of ['Tâche', 'RDV', 'Séance']) if (!(await btn(page, `Type : ${k}`).count())) report(where.current, 'type absent', `tuile « ${k} » absente`);
  for (const k of ['TSSR', 'Routine']) if (await page.getByRole('button', { name: `Type : ${k}`, exact: true }).count()) report(where.current, 'type retiré encore là', `tuile « ${k} » encore proposée (retirée au lot 15)`);
  const yType = (await btn(page, 'Type : Tâche').boundingBox())?.y ?? 0;
  const tBox = await title.boundingBox();
  if (!tBox || tBox.y > yType) report(where.current, 'ordre de la fiche', 'le titre n’est pas au-dessus du choix du type');
  // Le clavier d'un téléphone prend environ la moitié basse de l'écran : le titre doit rester au-dessus.
  if (tBox && tBox.y + tBox.height > VIEWPORTS.petit.height * 0.5) report(where.current, 'titre sous le clavier', `le titre est trop bas (${Math.round(tBox.y)} px) : le clavier le cacherait`);
  // Titre vide : « Enregistrer » désactivé sans transparence et en texte clair, et indication du titre lisible.
  // Sur Android, « texte à contraste élevé » détoure un texte sombre posé sur un fond sombre (vu au lot 15d : fiche
  // avec « Ajouter un titre » et « Enregistrer » détourés, le bouton jaune étant estompé par transparence).
  const lum = (rgb) => { const [r, g, b] = (rgb.match(/[\d.]+/g) ?? ['0', '0', '0']).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const saveLook = await page.getByRole('button', { name: /^Enregistrer/ }).filter({ visible: true }).last().evaluate((e) => {
    let op = 1;
    for (let n = e; n && n !== document.body; n = n.parentElement) op *= Number(getComputedStyle(n).opacity);
    const t = e.querySelector('div[dir], span, div') ?? e;
    return { op, color: getComputedStyle(t).color };
  });
  if (saveLook.op < 0.99) report(where.current, 'bouton estompé', `« Enregistrer » désactivé rendu par transparence (${saveLook.op.toFixed(2)}) : texte détouré sur Android`);
  if (lum(saveLook.color) < 128) report(where.current, 'texte sombre sur fond sombre', `« Enregistrer » désactivé en texte sombre (${saveLook.color})`);
  const ph = await title.evaluate((e) => getComputedStyle(e, '::placeholder').color);
  if (lum(ph) < 128) report(where.current, 'indication illisible', `« Ajouter un titre » trop sombre (${ph}) : détouré sur Android`);
  if (!(await title.evaluate((e) => e === document.activeElement))) report(where.current, 'titre sans focus', 'le titre d’un nouveau bloc n’a pas le curseur');
  for (const name of [/^Quand : /, 'Répétition : Jamais', 'Rappel : Aucun', 'Catégorie : Aucune', 'Habitude ou pratique : Aucune'])
    if (!(await page.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name }).count())) report(where.current, 'ligne absente', `« ${name} » absent de la fiche`);
  if (!(await page.getByPlaceholder('Ajouter une description', { exact: true }).count())) report(where.current, 'description absente', '« Ajouter une description » absent de la fiche');
  await yellow('nouvelle tâche sans titre', []);
  await title.fill('Essai');
  await yellow('nouvelle tâche avec un titre', ['Enregistrer']);
  // Titre long : en entier sur plusieurs lignes (il était coupé net), sans retour à la ligne possible.
  await title.fill('Appeler le garage pour la révision de la voiture\net demander un devis écrit');
  const cutBy = await title.evaluate((e) => e.scrollHeight - e.clientHeight);
  if (cutBy > 2 || (await title.inputValue()).includes('\n')) report(where.current, 'titre long', `titre coupé de ${cutBy} px, ou avec un retour à la ligne`);
  await title.fill('');
  await check(page, where.current);
  await fits('nouvelle tâche');
  await shot('fiche-tache');
  // Chaque ligne ouvre ses choix juste dessous, une seule à la fois ; « Habitude ou pratique » ouvre une page.
  for (const [row, marker] of [[/^Quand : /, 'Sans heure'], [/^Répétition : /, 'Répétition : Jours au choix'], [/^Rappel : /, 'Rappel : 30 min avant'], [/^Catégorie : /, 'Catégorie : Sport'], [/^Habitude ou pratique : /, 'Pratique : Méditation']]) {
    where.current = `Fiche · choix ${row.source.slice(1, -3)}`;
    await page.getByRole('button', { name: row }).filter({ visible: true }).first().click();
    const m = page.getByRole(marker === 'Sans heure' ? 'switch' : 'button', { name: marker, exact: true }).filter({ visible: true }).first();
    await m.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'choix absent', `« ${marker} » absent de la page de choix`));
    if (row.source.startsWith('^Quand')) {
      const at = async () => ((await fiche(page).getAttribute('aria-label')).match(/\d\d:\d\d/g) ?? []).map((t) => +t.slice(0, 2) * 60 + +t.slice(3));
      const [s0, e0] = await at();
      // On fait glisser la roue des minutes de deux crans : 10 minutes de plus, et la fin suit.
      await btn(page, 'Début, minutes 00').evaluate((e) => {
        let p = e.parentElement;
        while (!['auto', 'scroll'].includes(getComputedStyle(p).overflowY)) p = p.parentElement;
        p.scrollTop += 72;
      });
      await page.waitForTimeout(500);
      const [s1, e1] = await at();
      if (s1 !== s0 + 10 || e1 - s1 !== e0 - s0) report(where.current, 'roue sans effet', `début ${s0} → ${s1}, fin ${e0} → ${e1} (minutes) : 10 minutes de plus et la même durée attendues`);
    } // roues : ni boîte ni jaune
    if (row.source.startsWith('^Répétition')) {
      await m.click(); // jours au choix : les jours s'affichent
      if (!(await btn(page, 'mercredi').count())) report(where.current, 'jours absents', '« Jours au choix » ne montre pas les jours');
    }
    if (row.source.startsWith('^Répétition')) {
      await btn(page, 'mercredi').click(); // plus aucun jour : dit en clair
      if (!(await page.getByText('Choisis au moins un jour.', { exact: true }).count())) report(where.current, 'texte absent', '« Choisis au moins un jour. » absent');
      await btn(page, 'mercredi').click();
    }
    await yellow('ligne ouverte', []);
    await check(page, where.current);
    if (row.source.startsWith('^Habitude')) {
      await btn(page, 'Retour').click();
      await fiche(page).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'retour', '« Retour » ne ramène pas à la fiche'));
      continue;
    }
    if (row.source.startsWith('^Quand')) await shot('fiche-quand');
    if (!(await title.count())) report(where.current, 'fiche quittée', 'ouvrir la ligne fait quitter la fiche');
    const opened = await page.locator('[aria-modal="true"] [aria-expanded="true"]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')).filter((l) => !/^(Début|Fin) : /.test(l)));
    if (opened.length !== 1 || !row.test(opened[0])) report(where.current, 'lignes ouvertes', `une seule ligne ouverte attendue, trouvé « ${opened.join(', ')} »`);
    // « Enregistrer » reste à l'écran, et la fin des choix est montrée au-dessus de lui sans défiler à la main.
    await page.waitForTimeout(500);
    const save = await page.getByRole('button', { name: /^Enregistrer/ }).filter({ visible: true }).first().boundingBox();
    if (!save || save.y + save.height > VIEWPORTS.petit.height) report(where.current, 'enregistrer caché', '« Enregistrer » sort de l’écran quand la ligne est ouverte');
    const last = { '^Répétition : ': 'dimanche', '^Rappel : ': 'Rappel : 30 min avant' }[row.source];
    const end = last && (await btn(page, last).boundingBox());
    if (save && last && (!end || end.y + end.height > save.y)) report(where.current, 'choix caché', `« ${last} » sous « Enregistrer » : la fiche n’a pas défilé`);
    if (row.source.startsWith('^Catégorie')) {
      await title.focus(); // écrire replie la ligne
      await page.waitForTimeout(200);
      if (await btn(page, 'Catégorie : Sport').count()) report(where.current, 'ligne restée ouverte', 'toucher le titre ne replie pas la ligne ouverte');
    }
  }
  // Lots 18 et 55a : une tâche choisit une pratique (tuile, puis préréglage) ou une habitude, jamais les deux.
  where.current = 'Fiche · habitude ou pratique d’une tâche';
  const link = page.getByRole('button', { name: /^Habitude ou pratique : / }).filter({ visible: true });
  await link.first().click();
  const habit = page.getByRole('button', { name: /^Habitude : / }).filter({ visible: true }).first();
  await habit.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'habitudes absentes', 'aucune habitude proposée'));
  for (const k of ['Pratique : Stretching', 'Pratique : Fractionné', 'Habitude ou pratique : Aucune']) if (!(await btn(page, k).count())) report(where.current, 'choix absent', `« ${k} » absent du choix`);
  await check(page, where.current);
  await shot('fiche-habitude-ou-pratique');
  const habitName = (await habit.getAttribute('aria-label')).replace('Habitude : ', '');
  await habit.click();
  if (!(await btn(page, `Habitude ou pratique : ${habitName}`).count())) report(where.current, 'habitude non gardée', `« ${habitName} » choisie mais pas affichée dans la fiche`);
  await link.first().click();
  where.current = 'Fiche · préréglages de la tuile';
  await btn(page, 'Pratique : Méditation').click();
  const med10 = btn(page, 'Pratique : Méditation · 10 min');
  await med10.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'préréglages absents', 'les préréglages de la tuile Méditation ne s’affichent pas'));
  if (!(await btn(page, 'Pratique : Méditation · Respiration 4-7-8').count())) report(where.current, 'préréglage absent', '« Respiration 4-7-8 » absent des préréglages de Méditation');
  if (!(await page.getByText('10 min · par défaut', { exact: true }).filter({ visible: true }).count())) report(where.current, 'défaut absent', '« 10 min · par défaut » absent sous le préréglage par défaut');
  await check(page, where.current);
  await fits('préréglages de la tuile', { withSave: false });
  await shot('fiche-pratique');
  where.current = 'Fiche · tâche avec pratique';
  await med10.click();
  await fiche(page).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'retour', 'choisir un préréglage ne ramène pas à la fiche'));
  if (!(await btn(page, 'Habitude ou pratique : Méditation · 10 min').count())) report(where.current, 'pratique non gardée', 'la pratique choisie (à la place de l’habitude) n’apparaît pas dans la fiche');
  if ((await title.inputValue()) !== 'Méditation') report(where.current, 'titre', `sans titre, la tâche devrait prendre le nom de la tuile (« ${await title.inputValue()} »)`);
  await check(page, where.current);
  await fits('tâche avec pratique');
  // Un RDV n'a pas de pratique.
  where.current = 'Fiche · habitude d’un RDV';
  await btn(page, 'Type : RDV').click();
  await link.first().click();
  await btn(page, 'Retour').waitFor({ timeout: 10_000 });
  if (await page.getByRole('button', { name: /^Pratique/ }).filter({ visible: true }).count()) report(where.current, 'pratique en trop', '« Pratique » proposée pour un RDV (Tâche seulement)');
  if (!(await habit.count())) report(where.current, 'habitude absente', 'aucune habitude proposée pour un RDV');
  await btn(page, 'Retour').click();
  await btn(page, 'Type : Tâche').click();

  // Répétition « Jours au choix » gardée : la ligne « Lié au travail » apparaît.
  where.current = 'Fiche · tâche répétée';
  if (!(await btn(page, 'Répétition : Mer').count())) report(where.current, 'jours en clair', 'la ligne « Répétition » ne dit pas les jours choisis');
  const work = page.getByRole('checkbox', { name: 'Lié au travail' });
  if ((await work.getAttribute('aria-checked').catch(() => null)) !== 'false') report(where.current, 'lié au travail', '« Lié au travail » absent pour un bloc répété');
  await page.getByLabel('Description', { exact: true }).fill('Une ligne\nDeux\nTrois\nQuatre\nCinq');
  await check(page, where.current);
  await shot('fiche-repetee');
  await btn(page, 'Annuler et fermer la fiche').click();
  await page.waitForTimeout(600);

  // Séance avec son modèle : ligne « Modèle », sans titre ni catégorie à saisir.
  where.current = 'Fiche · nouvelle séance';
  await gotoToday(page);
  await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
  await btn(page, 'Type : Séance').click();
  if (!(await page.getByRole('button', { name: 'Rappel : 15 min avant', exact: true }).count())) report(where.current, 'rappel par défaut', 'type Séance : le rappel 15 min n’est pas proposé par défaut');
  await btn(page, 'Modèle : aucun').click();
  // Lot 15b : modèles du programme importé d'abord (il commence lundi : « à venir »), Normal / Deload, puis les autres.
  where.current = 'Fiche · choix du modèle';
  await page.getByText(/^PROGRAMME À VENIR · PROGRAMME IMPORTÉ /).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'programme absent', '« PROGRAMME À VENIR · … » absent du choix du modèle'));
  if (!(await page.getByText('AUTRES MODÈLES', { exact: true }).count())) report(where.current, 'texte absent', '« AUTRES MODÈLES » absent du choix du modèle');
  if ((await btn(page, 'Versions : Normal').getAttribute('aria-selected').catch(() => null)) !== 'true') report(where.current, 'version par défaut', '« Normal » n’est pas choisi par défaut');
  const imported = (deload) => page.getByRole('button', { name: deload ? 'Modèle : Semaine légère – Déload' : 'Modèle : Séance A importée', exact: true }).filter({ visible: true });
  if (!(await imported(false).count()) || (await imported(true).count())) report(where.current, 'versions mêlées', 'en « Normal », la séance normale doit être listée, pas la deload');
  const yPlan = (await imported(false).first().boundingBox())?.y ?? 0;
  const yOther = (await btn(page, 'Modèle : Haut du corps', false).boundingBox())?.y ?? 0;
  if (!yPlan || !yOther || yPlan > yOther) report(where.current, 'ordre', 'les modèles du programme ne sont pas avant les autres modèles');
  await check(page, `${where.current} · Normal`);
  await btn(page, 'Versions : Deload').click();
  await page.waitForTimeout(300);
  if (!(await imported(true).count()) || (await imported(false).count())) report(where.current, 'versions mêlées', 'en « Deload », seule la séance deload doit être listée');
  await check(page, `${where.current} · Deload`);
  await shot('fiche-choix-modele');
  where.current = 'Fiche · nouvelle séance';
  await page.getByRole('button', { name: /^Modèle : Haut du corps/ }).filter({ visible: true }).first().click();
  await page.waitForTimeout(400);
  if (await page.getByRole('button', { name: /^Catégorie : / }).count()) report(where.current, 'catégorie en trop', 'une séance montre la ligne Catégorie (elle vient du modèle)');
  if (await page.getByLabel('Description', { exact: true }).count()) report(where.current, 'description en trop', 'description proposée pour une séance');
  if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'titre modifiable', 'le titre d’une séance avec modèle se modifie (il vient du modèle)');
  await check(page, where.current);
  await fits('nouvelle séance');
  await shot('fiche-seance');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);

  // Tâche existante modifiée : Dupliquer et Supprimer en plus, toujours sans défiler.
  where.current = 'Fiche · modifier une tâche';
  await gotoToday(page);
  await page.getByRole('button', { name: /^Sans heure tache ?(, depuis \d+ jours?)?, sans horaire\. Ouvrir$/ }).first().click();
  await fiche(page).waitFor({ timeout: 30_000 });
  await check(page, where.current);
  await fits('tâche modifiée');
  // Lot 55a : rien n'est jaune tant que rien n'a changé ; le type est une ligne qui ouvre son choix.
  await yellow('tâche pas modifiée', []);
  const before = await title.inputValue();
  await title.fill(`${before} !`);
  await yellow('tâche modifiée', ['Enregistrer']);
  await title.fill(before);
  await yellow('modification défaite', []);
  await btn(page, 'Type : Tâche').click();
  await page.waitForTimeout(300);
  await btn(page, 'Type : RDV').click();
  if (!(await btn(page, 'Type : RDV').count()) || !(await fiche(page).count())) report(where.current, 'type', 'choisir « RDV » ne revient pas à la fiche avec le nouveau type');
  await btn(page, 'Type : RDV').click();
  await check(page, `${where.current} · choix du type`);
  await btn(page, 'Type : Tâche').click();
  await shot('fiche-tache-modifier');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);

  // Séance existante modifiée : même fiche, Dupliquer et Supprimer en bas, toujours sans défiler.
  where.current = 'Fiche · modifier une séance';
  await gotoToday(page);
  await page.getByRole('button', { name: /^Séance haut du corps, sans horaire\. Ouvrir$/ }).click();
  await btn(page, 'Modifier le bloc').click();
  await fiche(page).waitFor({ timeout: 30_000 });
  for (const name of ['Dupliquer', 'Supprimer']) if (!(await btn(page, name).count())) report(where.current, 'bouton absent', `« ${name} » absent en bas de la fiche`);
  await check(page, where.current);
  await fits('séance modifiée');
  await shot('fiche-seance-modifier');
  await btn(page, 'Annuler et fermer la fiche').click();

  // Lot 55a : le bandeau suit le ciel du moment (nuit le soir), sans soleil ni lune, et ne prend que le haut de l'écran.
  where.current = 'Fiche · ciel du soir';
  const sky = async () => {
    await btn(page, 'Ajouter un bloc').click();
    await fiche(page).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(500);
    return page.evaluate(() => {
      const band = [...document.querySelectorAll('[role="dialog"] [data-decor="ciel"], [aria-modal="true"] [data-decor="ciel"]')].pop();
      if (!band) return null;
      return { height: band.getBoundingClientRect().height, night: getComputedStyle(band.children[3]).opacity, images: band.querySelectorAll('img').length };
    });
  };
  await gotoToday(page);
  const day = await sky();
  await page.clock.setFixedTime(new Date(NIGHT));
  await gotoToday(page);
  const night = await sky();
  await shot('fiche-soir');
  if (day?.night !== '0' || night?.night !== '1') report(where.current, 'ciel', `nuit attendue le soir seulement (matin ${day?.night}, soir ${night?.night})`);
  if (night && (night.height > 150 || night.images !== 1)) report(where.current, 'bandeau', `bandeau de ${night.height} px avec ${night.images} image(s) (collines seules, 145 px)`);
  await context.close();
}

/**
 * Lot 15c : écran Exercices. Doublons proposés (noms proches, même nom écrit autrement), fusion en gardant l'un
 * des noms, fusion à la main d'une traduction, annoncée puis annulée, nom fusionné tapé dans un modèle (lot 31b) ; ligne de l'écran Programmes ; base vide.
 */
async function exercicesPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Exercices · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  const visibleText = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
  // Ligne « Exercices » de l'écran Programmes : nombre et doublons.
  where.current = 'Exercices · écran Programmes';
  await page.goto(`${BASE}/programmes`);
  const link = page.getByRole('button', { name: /^Exercices, \d+ · 2 doublons$/ }).filter({ visible: true }).first();
  await link.waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'ligne absente', '« Exercices, N · 2 doublons » absent de Programmes'));
  await link.click();
  where.current = 'Exercices · liste';
  await visibleText('Doublons possibles').first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'carte absente', '« Doublons possibles » absent'));
  for (const pair of ['Doublon : Face pull et Face pull poulie', 'Doublon : Pull ups et Pull-ups'])
    if (!(await btn(page, pair).count())) report(where.current, 'doublon absent', `« ${pair} » non proposé`);
  if (await page.getByRole('button', { name: /^Doublon : .*Vertical/ }).count()) report(where.current, 'doublon deviné', 'une traduction est proposée comme doublon (fusion à la main seulement)');
  const rows = () => page.getByRole('button', { name: /^Pull ups, |^Pull-ups, / }).filter({ visible: true }).count();
  if ((await rows()) !== 2) report(where.current, 'liste', '« Pull ups » et « Pull-ups » attendus dans la liste');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/exercices.png` });

  // Fusion proposée : garder « Pull-ups » (le second nom), l'autre disparaît, la carte n'a plus qu'un doublon.
  where.current = 'Exercices · fusion proposée';
  await btn(page, 'Doublon : Pull ups et Pull-ups').click();
  // Lot 31b : la confirmation dit qui disparaît, les séries et les modèles, et change avec l'exercice gardé.
  const says = (t) => visibleText(t).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent de la confirmation`));
  await says('« Pull-ups » disparaît, « Pull ups » est gardé.');
  await btn(page, 'Garder « Pull-ups »').click();
  await says('« Pull ups » disparaît, « Pull-ups » est gardé.');
  await says('Aucune série à déplacer.');
  await says('Pull importé utilisera « Pull-ups ».');
  await page.waitForTimeout(600); // feuille arrivée en place
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/exercices-fusion.png` });
  await btn(page, 'Fusionner').click();
  await page.getByRole('button', { name: 'Doublon : Pull ups et Pull-ups' }).waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'fusion', 'le doublon reste proposé après la fusion'));
  if (await page.getByRole('button', { name: /^Pull ups, / }).count()) report(where.current, 'fusion', '« Pull ups » encore listé après la fusion');
  if (!(await page.getByRole('button', { name: /^Pull-ups, .*Pull importé, Pull importé bis|^Pull-ups, .*Pull importé bis, Pull importé/ }).count())) report(where.current, 'fusion', '« Pull-ups » ne réunit pas les deux modèles');

  // Fusion à la main : « Vertical Pull » dans « Tirage vertical ».
  where.current = 'Exercices · fusion à la main';
  await page.getByRole('button', { name: /^Vertical Pull, / }).filter({ visible: true }).first().click();
  await btn(page, 'Fusionner avec Tirage vertical').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'choix absent', '« Tirage vertical » non proposé'));
  // Un exercice en durée (Gainage) ne se fusionne pas avec des répétitions.
  if (await page.getByRole('button', { name: 'Fusionner avec Gainage' }).count()) report(where.current, 'genre mêlé', 'un exercice en durée est proposé pour un exercice en répétitions');
  await check(page, where.current);
  await btn(page, 'Fusionner avec Tirage vertical').click();
  await btn(page, 'Garder « Tirage vertical »').click();
  await says('« Vertical Pull » disparaît, « Tirage vertical » est gardé.');
  await btn(page, 'Fusionner').click();
  await page.getByRole('button', { name: /^Vertical Pull, / }).waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'fusion', '« Vertical Pull » encore listé après la fusion'));
  await check(page, `${where.current} · après`);

  // Lot 31b : un nom fusionné tapé dans un modèle prévient ; l'annulation n'est annoncée que si elle est possible.
  where.current = 'Exercices · nom fusionné dans un modèle';
  await page.goto(`${BASE}/modele`);
  await btn(page, '+ Nouvel exercice').click();
  const nameField = page.getByLabel('Nom de l’exercice 1', { exact: true }).filter({ visible: true });
  await nameField.fill('VERTICAL-pull');
  await says(/^«\sVERTICAL-pull\s» est fusionné avec «\sTirage vertical\s»\s: .*«\sAnnuler la fusion\s»\.$/);
  await page.waitForTimeout(600); // feuille arrivée en place
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/exercices-nom-fusionne.png` });
  await nameField.fill('Lat pulldown');
  await says(/^«\sLat pulldown\s» est fusionné avec «\sTirage vertical\s»\s: .*seront notées\.$/);
  await nameField.fill('Tirage vertical');
  await visibleText(/est fusionné avec/).first().waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'alerte de trop', 'un exercice non fusionné prévient'));

  // Annuler la fusion : une ligne par exercice fusionné avec trace (pas « Lat pull-down », fusionné avant le lot).
  where.current = 'Exercices · annuler la fusion';
  await page.goto(`${BASE}/exercices`);
  await page.getByRole('button', { name: /^Tirage vertical, / }).filter({ visible: true }).first().click();
  const undo = btn(page, 'Annuler la fusion de Vertical Pull');
  await undo.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'bouton absent', '« Annuler la fusion » absent de la fiche'));
  if (await page.getByRole('button', { name: 'Annuler la fusion de Lat pull-down' }).count()) report(where.current, 'bouton de trop', 'annulation proposée pour une fusion sans trace');
  await page.waitForTimeout(600); // feuille arrivée en place
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/exercices-annuler-fusion.png` });
  await undo.click();
  await page.getByRole('button', { name: /^Vertical Pull, .*Pull importé bis/ }).filter({ visible: true }).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'annulation', '« Vertical Pull » ne revient pas avec son modèle'));
  await check(page, `${where.current} · après`);
  await context.close();

  // Base vide : texte d'aide.
  const empty = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const p2 = await empty.newPage();
  where.current = 'Exercices · base vide';
  watchConsole(p2, where);
  await p2.goto(`${BASE}/?seed=empty`);
  await waitReady(p2);
  await p2.goto(`${BASE}/exercices`);
  await p2.getByText(/^Aucun exercice pour l’instant/).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'texte absent', '« Aucun exercice pour l’instant… » absent'));
  await check(p2, where.current);
  await empty.close();
}

/**
 * Lot 29 : écran Modèles rangé par programme, en 390 et 360 px. Sans programme : « Mes modèles » et « + Nouveau modèle » ;
 * puis 9 modèles (6 du programme en cours, 3 à soi) qui tiennent sur un écran ; puis un programme à venir, rangé entre les deux.
 */
async function modelesPass(browser) {
  const exercises = ['Développé couché', 'Développé incliné haltères', 'Élévations latérales', 'Extensions triceps'].map((nom) => ({ nom, mode: 'reps', series: 3, reps: 10, repos: 60 }));
  const program = (nom, names) =>
    JSON.stringify({ version: 1, nom, semaines: 2, modeles: names.map((n, i) => ({ id: `m${i}`, nom: n, exercices: exercises })), seances: names.map((_, i) => ({ semaine: 1, jour: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'][i], modele: `m${i}` })) });
  const ppl = ['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B'];
  const own = ['Full body', 'Mobilité', 'Gainage court'];
  await together(
    ['maquette', 'petit'].map(async (vp) => {
      const size = VIEWPORTS[vp];
      const context = await browser.newContext({ viewport: size, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
      const page = await context.newPage();
      const where = { current: `Modèles · ${size.width} px` };
      watchConsole(page, where);
      const add = btn(page, '+ Nouveau modèle');
      const text = (t) => page.getByText(t, { exact: true }).filter({ visible: true });
      /** Titres des groupes et modèles, de haut en bas ; la liste entière doit correspondre. */
      const expectList = async (want) => {
        await page.goto(`${BASE}/modeles`);
        await add.waitFor({ timeout: 60_000 });
        const got = [];
        for (const t of ['PPL HIVER', 'FORCE', 'MES MODÈLES']) for (const l of await text(t).all()) got.push([t, (await l.boundingBox()).y]);
        for (const l of await page.getByRole('button', { name: /^Modifier le modèle |^\+ Nouveau modèle$/ }).filter({ visible: true }).all())
          got.push([((await l.getAttribute('aria-label')) ?? '+').replace('Modifier le modèle ', ''), (await l.boundingBox()).y]);
        const names = got.sort((a, b) => a[1] - b[1]).map((x) => x[0]);
        if (names.join(' | ') !== want.join(' | ')) report(where.current, 'ordre', `« ${names.join(' | ')} » au lieu de « ${want.join(' | ')} »`);
        if (await page.getByText(/^Un modèle se lie/).count()) report(where.current, 'texte en trop', '« Un modèle se lie à un bloc Séance… » encore affiché');
        await check(page, where.current);
      };
      const importPlan = async (json, back) => {
        await page.goto(`${BASE}/import-programme`);
        await page.getByLabel('Texte du programme').fill(json, { timeout: 60_000 });
        await btn(page, 'Vérifier').click();
        if (back) await btn(page, 'Semaine précédente').click(); // commencé lundi : programme en cours
        await btn(page, /^Importer \d+ séances?$/, false).click();
        await btn(page, /^Options du programme /, false).waitFor({ timeout: 60_000 });
      };

      await page.clock.setFixedTime(new Date(MORNING));
      await page.goto(`${BASE}/?seed=empty`);
      await waitReady(page);
      where.current = `Modèles · ${size.width} px · sans programme`;
      await expectList(['MES MODÈLES', '+']);
      await page.screenshot({ path: `${OUT}/modeles-${size.width}-vide.png` });

      where.current = `Modèles · ${size.width} px · 9 modèles`;
      await importPlan(program('PPL hiver', ppl), true);
      for (const name of own) {
        await page.goto(`${BASE}/modeles`);
        await add.click();
        await page.getByLabel('Nom du modèle').filter({ visible: true }).fill(name);
        await page.getByRole('button', { name: /^Ajouter Développé couché, / }).filter({ visible: true }).last().click();
        await btn(page, 'Enregistrer le modèle').click();
        await btn(page, `Modifier le modèle ${name}`).waitFor({ timeout: 30_000 });
      }
      await expectList(['PPL HIVER', ...ppl, 'MES MODÈLES', ...own, '+']);
      // 9 modèles sur un écran, sans défiler ; 48 px gardés pour la barre d'état et la barre du bas du téléphone.
      const last = await btn(page, `Modifier le modèle ${own.at(-1)}`).boundingBox();
      if (last.y + last.height > size.height - 48) report(where.current, 'écran trop long', `le 9e modèle finit à ${Math.round(last.y + last.height)} px (écran de ${size.height} px)`);
      // Exercices sur une seule ligne, sans séries ni charges.
      const line = text('Développé couché · Développé incliné haltères · Élévations latérales · Extensions triceps').first();
      const h = (await line.boundingBox().catch(() => null))?.height;
      if (!h || h > 22) report(where.current, 'ligne d’exercices', `exercices absents ou sur plusieurs lignes (${h} px)`);
      await page.screenshot({ path: `${OUT}/modeles-${size.width}-9.png` });

      where.current = `Modèles · ${size.width} px · programme à venir`;
      await importPlan(program('Force', ['Force A']), false);
      await expectList(['PPL HIVER', ...ppl, 'FORCE', 'Force A', 'MES MODÈLES', ...own, '+']);
      await btn(page, 'Modifier le modèle Pull A').click();
      await page.getByLabel('Nom du modèle').filter({ visible: true }).waitFor({ timeout: 30_000 });
      if ((await page.getByLabel('Nom du modèle').filter({ visible: true }).inputValue()) !== 'Pull A') report(where.current, 'mauvais modèle', 'toucher « Pull A » n’ouvre pas ce modèle');
      await context.close();
    }),
  );
}

/**
 * P3a : écran « Semaines » d'un programme. Semaine passée en deload d'un geste (une série de moins), séance modifiée
 * (heure fausse, jour, heure) et ajoutée, modèle « deload » en double absent de Modèles ; puis, une fois la semaine
 * venue : séance allégée à l'écran Séance, séances commencée, faite et passée non modifiables.
 */
async function semainesPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Semaines · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
  const expect = async (t, what) => seen(t).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
  const openWeeks = async () => {
    await page.goto(`${BASE}/programmes`);
    await page.getByRole('button', { name: /^Semaines du programme Programme importé / }).filter({ visible: true }).first().click();
    await btn(page, 'Semaine 1').waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'écran absent', '« Semaines » n’ouvre pas les pastilles de semaine'));
    await page.waitForTimeout(500); // fin du passage d'un écran à l'autre
  };

  where.current = 'Semaines · semaine 1';
  await openWeeks();
  if ((await btn(page, 'Semaine 1').getAttribute('aria-selected')) !== 'true') report(where.current, 'semaine choisie', 'programme pas commencé : la semaine 1 n’est pas choisie');
  await expect('lun. 30 nov. · 18:30', 'de la séance du lundi');
  await expect('faite ✓', 'de la séance cochée du mardi');
  // Un nom de programme très long ne passe pas sous le bouton retour (vu au lot P3a, nom en sous-titre).
  const [backBox, nameBox] = [await btn(page, 'Retour').boundingBox(), await seen(/^Programme importé /).last().boundingBox()];
  if (!backBox || !nameBox || nameBox.y < backBox.y + backBox.height) report(where.current, 'textes superposés', 'le nom du programme passe sous le bouton retour');
  await expect('1 exercice · 3 séries', 'de la semaine normale');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/semaines.png`, fullPage: true });

  where.current = 'Semaines · deload';
  await btn(page, 'Semaine 2').click();
  const toggle = page.getByRole('switch', { name: 'Semaine deload' }).filter({ visible: true });
  if ((await toggle.getAttribute('aria-checked')) !== 'false') report(where.current, 'interrupteur', 'la semaine 2 est déjà en deload');
  await toggle.click();
  await btn(page, 'Semaine 2, deload').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'pastille', '« deload » absent de la pastille S2'));
  await expect('1 exercice · 2 séries', 'après le passage en deload (une série de moins)');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/semaines-deload.png`, fullPage: true });

  where.current = 'Semaines · séance modifiée';
  await btn(page, 'Modifier Séance A importée, jeu. 10 déc. · sans heure').click();
  const save = btn(page, 'Enregistrer la séance');
  await save.waitFor({ timeout: 15_000 });
  await page.waitForTimeout(600); // fin de la montée de la feuille
  const box = await save.boundingBox();
  if (!box || box.y > VIEWPORTS.petit.height / 3) report(where.current, 'Enregistrer hors d’atteinte', '« Enregistrer » n’est pas en haut de la feuille');
  const hour = page.getByLabel('Heure de la séance', { exact: true }).filter({ visible: true });
  await hour.fill('2500');
  await save.click();
  await expect('Heure invalide : écris-la comme 18:30 (ou laisse vide).', 'pour une heure fausse');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/semaines-seance.png` });
  await hour.fill('1015');
  await btn(page, 'Jour : sam. 12 déc.').click();
  await save.click();
  await expect('sam. 12 déc. · 10:15', 'après le changement de jour et d’heure');
  await expect('1 exercice · 2 séries', 'après le déplacement dans la semaine deload');

  where.current = 'Semaines · séance ajoutée';
  await btn(page, '+ Ajouter une séance').click();
  await save.waitFor({ timeout: 15_000 });
  await page.waitForTimeout(600);
  await save.click();
  await expect('Choisis un modèle de séance.', 'sans modèle choisi');
  await check(page, where.current);
  await btn(page, 'Modèle : Haut du corps').click();
  await save.click();
  await expect('lun. 7 déc. · sans heure', 'de la séance ajoutée');
  await expect('3 exercices · 7 séries', 'de la séance ajoutée en semaine deload (10 séries d’habitude)');
  await check(page, `${where.current} · après`);

  where.current = 'Semaines · Programmes et Modèles';
  await page.goto(`${BASE}/programmes`);
  await expect('Deload : S2', 'de la ligne « Semaines »');
  await check(page, where.current);
  await page.goto(`${BASE}/modeles`);
  await btn(page, 'Modifier le modèle Séance A importée').waitFor({ timeout: 60_000 });
  if (await btn(page, 'Modifier le modèle Séance A importée – Déload').count()) report(where.current, 'doublon deload', 'le modèle deload en double est encore listé dans Modèles');
  if (!(await btn(page, 'Modifier le modèle Semaine légère – Déload').count())) report(where.current, 'modèle perdu', 'un modèle deload sans version normale a disparu');

  // Le samedi venu : la séance se fait avec une série de moins.
  where.current = 'Semaines · fiche de la séance deload';
  await page.clock.setFixedTime(new Date('2026-12-12T09:00:00'));
  await gotoToday(page);
  await page.getByRole('button', { name: /^Séance A importée, .*Ouvrir$/ }).filter({ visible: true }).first().click();
  await expect('Semaine allégée : une série de moins par exercice aujourd’hui.', 'de l’écran de la séance');
  await page.waitForTimeout(500);
  await check(page, where.current);

  where.current = 'Semaines · séance deload commencée';
  await gotoToday(page);
  await page.getByRole('button', { name: /^Séance A importée, .*Ouvrir$/ }).filter({ visible: true }).first().click();
  await btn(page, 'Commencer la séance').click();
  await expect(/sur 2$|\/2/, 'de l’écran Séance (2 séries au lieu de 3)');
  await btn(page, 'Valider la série').click();
  await page.waitForTimeout(800);
  await openWeeks();
  if ((await btn(page, 'Semaine 2, deload').getAttribute('aria-selected').catch(() => null)) !== 'true') report(where.current, 'semaine choisie', 'la semaine en cours (S2) n’est pas choisie');
  await expect('commencée', 'de la séance commencée');
  await expect('passée', 'de la séance du lundi pas faite');
  if (await page.getByRole('button', { name: /^Modifier / }).filter({ visible: true }).count()) report(where.current, 'séance modifiable', 'une séance commencée ou passée est encore modifiable');
  // Retirer le deload ne change pas la séance commencée.
  await toggle.click();
  await btn(page, 'Semaine 2').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'pastille', '« deload » reste sur la pastille S2'));
  await expect('1 exercice · 2 séries', 'de la séance commencée après le retrait du deload');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/semaines-commencee.png`, fullPage: true });
  await toggle.click();
  await btn(page, 'Semaine 2, deload').waitFor({ timeout: 15_000 });

  where.current = 'Semaines · semaine finie';
  await btn(page, 'Semaine 1').click();
  await page.waitForTimeout(300);
  if ((await toggle.count()) || (await btn(page, '+ Ajouter une séance').count())) report(where.current, 'semaine modifiable', 'une semaine finie propose encore le deload ou l’ajout');
  await check(page, where.current);
  await page.clock.setFixedTime(new Date('2026-12-22T09:00:00'));
  await openWeeks();
  await expect('Semaine deload.', 'd’une semaine deload finie');
  await check(page, `${where.current} · deload`);

  where.current = 'Semaines · programme inconnu';
  await page.goto(`${BASE}/programme?plan=inconnu`);
  await expect('Ce programme n’existe plus.', 'pour un programme inconnu');
  await check(page, where.current);
  await context.close();
}

/**
 * P3b : tuiles d'exercices et séance libre. Modèle composé en touchant des tuiles filtrées sur Push, sans rien taper ;
 * type choisi dans Exercices ; séance libre depuis l'onglet Séances (composée, faite, dans l'Historique, absente de
 * Modèles, puis « La garder pour la refaire ») et depuis la fiche d'une Séance, aujourd'hui et un autre jour.
 */
async function librePass(browser) {
  const full = VIEWPORTS.petit;
  const context = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'P3b · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  const text = (t) => (typeof t === 'string' ? page.getByText(t, { exact: true }) : page.getByText(t)).filter({ visible: true });
  const has = (t, what) => text(t).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
  const tile = (name) => page.getByRole('button', { name: new RegExp(`^Ajouter ${name}, `) }).filter({ visible: true }).last();
  const tiles = () => page.getByRole('button', { name: /^Ajouter .+, .*\d/ }).filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
  /** Le bouton du bas reste entier à l'écran, sans défiler, quelle que soit la longueur de la liste. */
  const atBottom = async (name) => {
    const box = await btn(page, name).boundingBox({ timeout: 15_000 }).catch(() => null);
    if (!box || box.y < 0 || box.y + box.height > full.height) report(where.current, 'bouton hors d’atteinte', `« ${name} » n’est pas entier à l’écran sans défiler`);
  };
  const shot = (name, fullPage = false) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage });

  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);

  // a) Type d'un exercice : deviné, « type à choisir » quand le nom ne dit rien, corrigé d'un toucher.
  where.current = 'P3b · type dans Exercices';
  await page.goto(`${BASE}/exercices`);
  const row = (name) => page.getByRole('button', { name: new RegExp(`^${name}, `) }).filter({ visible: true }).first();
  await row('Pompes').waitFor({ timeout: 60_000 });
  if (!/^Pompes, Push/.test((await row('Pompes').getAttribute('aria-label')) ?? '')) report(where.current, 'type absent', '« Pompes » n’est pas deviné Push');
  await has(/^type à choisir/, 'pour un exercice au nom inconnu');
  await row('Tractions').click();
  await btn(page, 'Type de l’exercice : Pull').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'type absent', 'pas de choix du type dans la fiche de l’exercice'));
  if ((await btn(page, 'Type de l’exercice : Pull').getAttribute('aria-selected')) !== 'true') report(where.current, 'type non repris', '« Tractions » n’est pas sur Pull');
  await page.waitForTimeout(500);
  await check(page, where.current);
  await shot('p3b-type');
  await btn(page, 'Type de l’exercice : Push').click();
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Tractions, Push/ }).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'type non enregistré', '« Tractions » n’est pas passé en Push'));

  // b) Modèle composé en touchant des tuiles filtrées sur Push, sans rien taper.
  where.current = 'P3b · tuiles d’un modèle';
  await page.goto(`${BASE}/modeles`);
  await page.getByRole('button', { name: 'Modifier le modèle Haut du corps' }).filter({ visible: true }).click();
  await has('AJOUTER UN EXERCICE', 'sous la liste d’un modèle');
  await atBottom('Enregistrer le modèle');
  await check(page, where.current);
  await shot('p3b-modele', true);
  const all = await tiles();
  if (!all.some((l) => /^Ajouter Pompes, 4 × \d+.*, déjà ajouté$/.test(l))) report(where.current, 'marque absente', `« Pompes » n’est pas marqué « déjà ajouté » (${all.join(' | ')})`);
  if (!(await text('✓').count())) report(where.current, 'marque absente', '✓ absent des tuiles déjà ajoutées');
  await btn(page, 'Type Push').click();
  await page.waitForTimeout(300);
  const push = await tiles();
  if (!push.length || push.length >= all.length || push.some((l) => /Squat|Footing|Gainage/.test(l)) || !push.some((l) => /^Ajouter Tractions/.test(l))) report(where.current, 'filtre', `tuiles Push inattendues : ${push.join(' | ')}`);
  await tile('Pompes').click();
  await page.waitForTimeout(400);
  await has('✓ 2', 'après avoir ajouté « Pompes » une 2e fois');
  if (!(await page.getByLabel('Déplacer l’exercice 4, Pompes', { exact: true }).count())) report(where.current, 'ajout', '« Pompes » n’est pas ajouté en fin de séance');
  if (await page.getByLabel('Nom de l’exercice 4').count()) report(where.current, 'saisie demandée', 'toucher une tuile ouvre la fiche de l’exercice');
  await check(page, `${where.current} · Push`);
  await shot('p3b-push');
  await btn(page, 'Enregistrer le modèle').click();
  await has('Pompes · Gainage · Tractions · Pompes', 'dans la carte du modèle après l’ajout par tuile');

  // c) Séance libre depuis l'onglet Séances.
  where.current = 'P3b · séance libre';
  await page.goto(`${BASE}/seances`);
  await btn(page, /^(Séance libre|Composer une séance libre)$/, false).waitFor({ timeout: 60_000 });
  await check(page, `${where.current} · onglet`);
  await btn(page, /^(Séance libre|Composer une séance libre)$/, false).scrollIntoViewIfNeeded();
  await shot('p3b-onglet');
  await btn(page, /^(Séance libre|Composer une séance libre)$/, false).click();
  await has('Touche les exercices à faire : ils s’ajoutent ici avec leurs derniers réglages.', 'sur une séance libre vide');
  if ((await btn(page, 'Commencer').getAttribute('aria-disabled')) !== 'true') report(where.current, 'bouton actif', '« Commencer » n’est pas grisé sans exercice');
  await atBottom('Commencer');
  await check(page, `${where.current} · vide`);
  await shot('p3b-libre-vide');
  await tile('Pompes').click();
  await tile('Tractions').click();
  await atBottom('Commencer · 2 exercices');
  await check(page, `${where.current} · composée`);
  await shot('p3b-libre');
  // Retour sans commencer : aucun bloc vide laissé derrière.
  await page.goto(`${BASE}/historique`);
  await page.waitForTimeout(1500);
  if (await text('Séance libre').count()) report(where.current, 'bloc de trop', 'une séance libre quittée sans commencer est dans l’Historique');
  await page.goto(`${BASE}/seances`);
  await btn(page, /^(Séance libre|Composer une séance libre)$/, false).click();
  await tile('Tractions').waitFor({ timeout: 30_000 });
  await tile('Tractions').click();
  await btn(page, 'Commencer · 1 exercice').click();
  const validate = page.getByRole('button', { name: 'Valider la série' }).filter({ visible: true }).first();
  await validate.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'séance non ouverte', '« Commencer » n’ouvre pas la séance'));
  await has(/^Séance libre/, 'en tête de la séance');
  await check(page, `${where.current} · en cours`);

  // d) Modifier la séance libre : pas de nom ni de modèle, un seul bouton.
  where.current = 'P3b · modifier la séance libre';
  await (await openPlanMenu(page, 'Options de la séance', 'Modifier la séance')).click();
  await atBottom('Enregistrer la séance');
  if (await page.getByLabel('Nom du modèle').filter({ visible: true }).count()) report(where.current, 'champ de trop', 'un nom de modèle est demandé pour une séance libre');
  await btn(page, 'Modifier l’exercice 1, ', false).click();
  await page.getByLabel('Séries de l’exercice 1').fill('1');
  await btn(page, 'OK').click();
  await page.waitForTimeout(400);
  await check(page, where.current);
  await shot('p3b-modifier');
  await btn(page, 'Enregistrer la séance').click();
  await validate.waitFor({ timeout: 30_000 });
  await has(/série 1 sur 1$/, 'après la modification');
  await validate.click();

  // e) Fin : « La garder pour la refaire », nom vide refusé, « Enregistrer » au-dessus du clavier simulé, modèle créé.
  where.current = 'P3b · garder pour la refaire';
  await has('Séance libre, faite', 'après la dernière série');
  await check(page, `${where.current} · ligne`);
  await shot('p3b-fin', true);
  await page.goto(`${BASE}/modeles`);
  await page.getByRole('button', { name: /^Modifier le modèle / }).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
  if (await text('Séance libre').count()) report(where.current, 'modèle de trop', 'la séance libre est listée dans Modèles');
  await page.goBack();
  await has('Séance libre, faite', 'en revenant à la séance');
  await btn(page, 'La garder pour la refaire').click();
  const name = page.getByLabel('Haut du corps', { exact: true }).filter({ visible: true });
  await name.waitFor();
  await name.fill('  ');
  if (await btn(page, 'Enregistrer').isEnabled()) report(where.current, 'nom vide', '« Enregistrer » est actif sans nom');
  const kb = Math.round(full.height * 0.55);
  await page.setViewportSize({ width: full.width, height: kb });
  await name.fill('Tirage d’été');
  await page.waitForTimeout(500);
  const box = await btn(page, 'Enregistrer').boundingBox();
  if (!box || box.y < 0 || box.y + box.height > kb) report(where.current, 'bouton sous le clavier', `« Enregistrer » est caché par le clavier simulé (${kb} px visibles)`);
  await check(page, `${where.current} · nom`);
  await shot('p3b-garder');
  await btn(page, 'Enregistrer').click();
  await page.setViewportSize(full);
  await has('Tirage d’été, faite', 'après « Enregistrer »');
  await has('Gardée. Elle est dans Modèles.', 'après « Enregistrer »');
  if (await btn(page, 'La garder pour la refaire').count()) report(where.current, 'ligne en trop', 'une séance déjà gardée est encore proposée');
  await check(page, `${where.current} · gardé`);
  await btn(page, 'Terminer').click();
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/modeles`);
  await btn(page, 'Modifier le modèle Tirage d’été').waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'modèle absent', '« Tirage d’été » absent de Modèles'));

  // f) Séance libre depuis la fiche d'une Séance : aujourd'hui, elle démarre et compte dans l'Historique.
  const freeFromSheet = async (days) => {
    await gotoToday(page);
    await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
    await btn(page, 'Type : Séance').click();
    await page.waitForTimeout(300);
    if (days) {
      await page.getByRole('button', { name: /^Quand : / }).filter({ visible: true }).last().click();
      await pickLater(page, days);
      await fiche(page).click();
    }
    await btn(page, 'Modèle : aucun').click();
    await btn(page, 'Séance libre').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    await check(page, `${where.current} · fiche`);
    if (!days) await shot('p3b-fiche');
    await btn(page, 'Séance libre').click();
    await tile('Squat').waitFor({ timeout: 30_000 });
    await btn(page, 'Type Cardio').click();
    await btn(page, 'Type Legs').click();
    await tile('Squat').click();
  };
  where.current = 'P3b · depuis la fiche, autre jour';
  await freeFromSheet(2);
  await atBottom('Enregistrer · 1 exercice');
  await check(page, where.current);
  await btn(page, 'Enregistrer · 1 exercice').click();
  await page.waitForTimeout(1200);
  await page.goto(`${BASE}/?w=1&day=2026-11-27`);
  const block = page.getByText('Séance libre', { exact: true }).filter({ visible: true }).first();
  await block.waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'bloc absent', 'la séance libre n’est pas dans le planning du 27 nov.'));
  await block.click();
  await has('Séance libre, sans modèle', 'dans la fiche de la séance');
  await page.waitForTimeout(400);
  await check(page, `${where.current} · bloc`);
  await shot('p3b-bloc');

  where.current = 'P3b · depuis la fiche, aujourd’hui';
  await freeFromSheet(0);
  await btn(page, 'Commencer · 1 exercice').click();
  await validate.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'séance non ouverte', '« Commencer » n’ouvre pas la séance'));
  await check(page, `${where.current} · en cours`);
  await validate.click();
  await btn(page, 'Passer le repos').click();
  await page.clock.setFixedTime(new Date('2026-11-25T08:02:00')); // sinon la 2e série est prise pour un double toucher
  await validate.click();
  await has('Séance libre, faite', 'après les deux séries de Squat');
  await btn(page, 'Terminer').click();
  await page.waitForTimeout(800);
  await page.goto(`${BASE}/historique`);
  await text('Séance libre').first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'séance absente', 'la séance libre finie n’est pas dans l’Historique'));
  await check(page, `${where.current} · Historique`);
  await shot('p3b-historique');
  await context.close();

  // g) Base vide : ni pastille ni tuile, textes d'aide ; un type sans exercice.
  const empty = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'light' });
  const p2 = await empty.newPage();
  where.current = 'P3b · base vide';
  watchConsole(p2, where);
  await p2.goto(`${BASE}/?seed=empty`);
  await waitReady(p2);
  await p2.goto(`${BASE}/seance-libre`);
  const seen = (t) => p2.getByText(t, { exact: true }).filter({ visible: true }).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent`));
  await seen('Aucun exercice pour l’instant : crée le premier, il aura ensuite sa tuile ici.');
  if (await p2.getByRole('button', { name: 'Tous les types' }).count()) report(where.current, 'pastilles de trop', 'pastilles affichées sans exercice');
  await check(p2, where.current);
  await btn(p2, '+ Nouvel exercice').click();
  await p2.getByLabel('Nom de l’exercice 1').fill('Mal-de-tête');
  await btn(p2, 'Type de l’exercice : Cardio').click();
  await p2.waitForTimeout(400);
  await check(p2, `${where.current} · nouvel exercice`);
  await p2.screenshot({ path: `${OUT}/p3b-nouvel-exercice.png` });
  await btn(p2, 'OK').click();
  await btn(p2, 'Commencer · 1 exercice').click();
  await p2.getByRole('button', { name: 'Valider la série' }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'séance non ouverte', 'le premier exercice créé ne lance pas la séance'));
  await p2.goto(`${BASE}/seance-libre`);
  await btn(p2, 'Type Cardio').click({ timeout: 60_000 });
  await p2.getByRole('button', { name: /^Ajouter Mal-de-tête, / }).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'type perdu', '« Mal-de-tête » n’est pas dans les tuiles Cardio'));
  await btn(p2, 'Type Push').click();
  await seen('Aucun exercice de type Push. Le type se choisit dans Séances › Exercices.');
  await check(p2, `${where.current} · type vide`);
  await p2.screenshot({ path: `${OUT}/p3b-type-vide.png` });
  await empty.close();
}

async function reglagesPass(browser) {
  for (const data of ['extreme', 'empty']) {
    const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
    const page = await context.newPage();
    const where = { current: `Réglages · ${data} · chargement` };
    watchConsole(page, where);
    await page.addInitScript(() => localStorage.setItem('aube-rappels-autorises', '1'));
    await page.clock.setFixedTime(new Date(MORNING));
    await page.goto(`${BASE}/?seed=${data}`);
    await waitReady(page);
    const row = (re) => page.getByRole('button', { name: re }).filter({ visible: true });
    const home = async () => {
      await row(/^Matin : (\d\d:\d\d|Désactivé)$/).waitFor({ timeout: 30_000 });
      await page.waitForTimeout(400);
    };
    await page.goto(`${BASE}/reglages`);
    await home();

    // L'accueil tient sur un écran sans défiler, au petit écran comme au téléphone ; plus de carte « Compte ».
    for (const [vp, size] of [['petit', VIEWPORTS.petit], ['telephone', VIEWPORTS.telephone]]) {
      where.current = `Réglages · ${data} · ${vp} · accueil`;
      await page.setViewportSize(size);
      await page.waitForTimeout(300);
      if (await scrollsVertically(page)) report(where.current, 'accueil qui défile', 'l’accueil de Réglages ne tient pas sur un écran');
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/reglages-${data}-${vp}.png` });
    }
    await page.setViewportSize(VIEWPORTS.petit);
    for (const t of ['MA JOURNÉE', 'MES DONNÉES', 'À PROPOS', 'Confidentialité', 'Version', 'Dernière mise à jour'])
      if (!(await page.getByText(t, { exact: true }).filter({ visible: true }).count())) report(`Réglages · ${data}`, 'texte absent', `« ${t} » absent de l’accueil de Réglages`);
    if (await page.getByText(/Compte|synchronisation chiffrée/).filter({ visible: true }).count()) report(`Réglages · ${data}`, 'carte en trop', 'la carte « Compte (bientôt) » est encore là');
    // Confidentialité : une ligne d'information, sans sous-écran.
    if (await row(/^Confidentialité/).count()) report(`Réglages · ${data}`, 'ligne en trop', 'Confidentialité ouvre un sous-écran (simple ligne d’information attendue)');

    // État à droite des lignes : données de test (sauvegarde datée) ou base vide (Aucun, Jamais, 0).
    const states = data === 'extreme'
      ? ['Matin : 08:00', 'Sauvegarde : 23 nov.']
      : ['Matin : Désactivé', 'Soir : Désactivé', 'Sauvegarde : Jamais', 'Tâches répétées : 0'];
    for (const st of states) if (!(await row(new RegExp(`^${st.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)).count())) report(`Réglages · ${data}`, 'état absent', `ligne « ${st} » absente de l’accueil de Réglages`);

    // Chaque ligne ouvre son sous-écran (repère propre à ce sous-écran), puis « Retour » revient à l'accueil.
    const subs = [
      [/^Matin : (\d\d:\d\d|Désactivé)$/, 'Matin', () => page.getByText('Rappel du matin', { exact: true })],
      [/^Soir : /, 'Soir', () => page.getByText('Rappel du soir', { exact: true })],
      [/^Catégories$/, 'Catégories', () => (data === 'extreme' ? page.getByRole('button', { name: 'Modifier la catégorie Travail' }) : page.getByRole('button', { name: 'Nouvelle catégorie' }))],
      [/^Tâches répétées : /, 'Tâches répétées', () => (data === 'extreme' ? page.getByRole('button', { name: /^Arrêter la répétition de / }) : page.getByText(/^Aucune tâche répétée en cours/))],
      [/^Sauvegarde : /, 'Sauvegarde', () => page.getByRole('button', { name: 'Exporter', exact: true })],
    ];
    for (const [re, name, mark] of subs) {
      where.current = `Réglages · ${data} · ${name}`;
      await row(re).click();
      const found = await mark().filter({ visible: true }).first().waitFor({ timeout: 15_000 }).then(() => true, () => false);
      if (!found) report(where.current, 'sous-écran', `la ligne « ${name} » n’ouvre pas son sous-écran`);
      await page.waitForTimeout(300);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/reglages-${data}-${name}.png`, fullPage: true });
      // Rappels activés (autorisation simulée) : l'heure est une ligne, ses roues s'ouvrent en la touchant et la changent.
      if (data === 'extreme' && (name === 'Matin' || name === 'Soir')) {
        await page.getByRole('button', { name: 'Activé', exact: true }).filter({ visible: true }).click();
        if (name === 'Soir') await page.getByRole('button', { name: 'Toutes les 30 min', exact: true }).filter({ visible: true }).click();
        for (const label of name === 'Soir' ? ['Heure du rappel', 'Dernière relance'] : ['Heure du rappel']) {
          const line = row(new RegExp(`^${label} : \\d\\d:\\d\\d$`));
          await line.click();
          const want = `${label}, minutes ${(await line.getAttribute('aria-label')).endsWith('10') ? '05' : '10'}`;
          await page.getByRole('button', { name: want, exact: true }).click();
          await page.waitForTimeout(500);
          if ((await line.getAttribute('aria-label')).slice(-2) !== want.slice(-2)) report(where.current, 'roue sans effet', `« ${want} » touché, ligne « ${await line.getAttribute('aria-label')} »`);
          await check(page, `${where.current} · ${label}`);
          await page.screenshot({ path: `${OUT}/reglages-${name}-${label.replace(/ /g, '-')}.png`, fullPage: true });
          await line.click();
        }
      }
      // Tâches répétées : le nombre de la ligne est celui des répétitions listées.
      if (name === 'Tâches répétées' && data === 'extreme') {
        const stops = page.getByRole('button', { name: /^Arrêter la répétition de / }).filter({ visible: true });
        // Lot 37 : « Arrêter » explique d'abord ce qui disparaît ; « Annuler » ne change rien, le second « Arrêter » arrête.
        const before = await stops.count();
        const phrase = page.getByText('Elle disparaît d’aujourd’hui et des jours à venir. Ce qui est déjà fait, ou qui a sa propre description, reste.', { exact: true }).filter({ visible: true });
        await stops.first().click();
        await phrase.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', '« Arrêter » n’explique pas ce qui disparaît'));
        await check(page, `${where.current} · arrêter`);
        await page.screenshot({ path: `${OUT}/reglages-repetition-arreter.png` });
        await page.getByRole('button', { name: /^Annuler : garder la répétition de / }).click();
        await phrase.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'annuler', '« Annuler » laisse la question affichée'));
        if ((await stops.count()) !== before) report(where.current, 'annuler', '« Annuler » a changé la liste des répétitions');
        await stops.first().click();
        await page.getByRole('button', { name: /^Arrêter pour de bon : / }).click();
        await phrase.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {});
        await page.waitForTimeout(600);
        const n = await stops.count();
        if (n !== before - 1) report(where.current, 'répétition non arrêtée', `${n} répétition(s) après « Arrêter » (${before - 1} attendues)`);
        await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
        await home();
        if (!(await row(new RegExp(`^Tâches répétées : ${n}$`)).count())) report(where.current, 'nombre faux', `la ligne « Tâches répétées » n’indique pas ${n}`);
        continue;
      }
      await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).click();
      await home();
    }

    // Lot 16 : le prénom n'est plus affiché nulle part, son réglage est retiré.
    if (await row(/^Prénom/).count()) report(`Réglages · ${data}`, 'ligne en trop', 'la ligne « Prénom » est encore dans Réglages (retirée au lot 16)');
    await context.close();
  }
}

/**
 * Lot 38 : icônes au trait. Chaque icône attendue est dessinée par la police de la collection (chargée, servie par
 * l'appli elle-même, jamais par internet), jaune dans Réglages et grise ailleurs ; plus aucun ancien caractère.
 */
async function iconesPass(browser) {
  const symbols = JSON.parse(readFileSync('node_modules/expo-symbols/build/android/symbols.json', 'utf8'));
  const YELLOW = 'rgb(255, 210, 63)'; // `accent` du thème
  const screens = [
    ['Réglages', '/reglages', ['wb_twilight', 'bedtime', 'palette', 'repeat', 'download', 'lock'], true],
    ['Aujourd’hui', '/', [], false], // images au trait (lot 44d), vérifiées par ONLY=matin
    ['Journal', '/journal', ['search'], false],
    ['Bloc-notes', '/bloc-notes', ['search'], false],
  ];
  for (const vp of ['telephone', 'petit']) {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: `icônes · ${vp}` };
    watchConsole(page, where);
    page.on('request', (r) => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith(BASE)) report(where.current, 'demande à internet', r.url());
    });
    await page.clock.setFixedTime(new Date(MORNING));
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    for (const [name, url, icons, yellow] of screens) {
      where.current = `icônes · ${name} · ${vp}`;
      await page.goto(`${BASE}${url}`); // repère de chargement : les icônes attendues juste après
      for (const icon of icons) {
        const el = page.getByText(String.fromCodePoint(symbols[icon]), { exact: true }).filter({ visible: true }).first();
        if (!(await el.waitFor({ timeout: 30_000 }).then(() => true, () => false))) {
          report(where.current, 'icône absente', icon);
          continue;
        }
        const s = await el.evaluate((e) => {
          const cs = getComputedStyle(e);
          return { color: cs.color, loaded: [...document.fonts].some((f) => f.status === 'loaded' && cs.fontFamily.includes(f.family.replace(/["']/g, ''))) };
        });
        if (!s.loaded) report(where.current, 'icône non dessinée', `${icon} : police des icônes non chargée`);
        if ((s.color === YELLOW) !== yellow) report(where.current, 'couleur d’icône', `${icon} : ${s.color}`);
      }
      await page.waitForTimeout(600);
      const old = await page.evaluate(() => document.body.innerText.match(/[⚙☀☾◉↻⇩⌕✎]/gu));
      if (old) report(where.current, 'caractère à la place d’une icône', old.join(' '));
      if (name === 'Réglages' && (await page.getByText('✓', { exact: true }).filter({ visible: true }).count())) report(where.current, 'caractère à la place d’une icône', '✓');
      if (name === 'Aujourd’hui') {
        const box = await page.getByRole('button', { name: 'Réglages', exact: true }).filter({ visible: true }).first().boundingBox();
        if (!box || box.width < 40 || box.height < 44) report(where.current, 'zone de toucher', `roue dentée : ${box?.width}×${box?.height} (40×44 attendus)`);
      }
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/icones-${url.replace('/', '') || 'aujourdhui'}-${vp}.png` });
    }
    await context.close();
  }
}

/** « Lecture du soir » (partie secours) est dans le journal du soir, ouvert puis refermé. */
async function habitBack(page) {
  await openTile(page, 'Journal');
  const ok = await page.getByRole('checkbox', { name: /^Lecture du soir, / }).filter({ visible: true }).waitFor({ timeout: 15_000 }).then(() => true, () => false);
  await closeJournal(page);
  return ok;
}

/**
 * Lot 36a : sauvegarde et écran de secours. Annuler le choix du dossier ou répondre « Non » ne note rien ; « Oui » note la
 * date et retire le rappel d'Aujourd'hui, qui revient 14 jours plus tard. Puis la base ne s'ouvre pas (`?panne=…`) :
 * explication, « Réessayer » (toujours en panne, puis panne passagère), et restauration du fichier exporté juste avant.
 */
async function secoursPass(browser) {
  const PASSWORD = 'mot de passe é1';
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark', acceptDownloads: true });
  const page = await context.newPage();
  const where = { current: 'Sauvegarde · rappel' };
  watchConsole(page, where);
  // Choix du dossier : annulé comme sur Android (`annule`), ou impossible (partage, ici un téléchargement).
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () => {
      throw window.dossier === 'annule' ? new DOMException('The user aborted a request.', 'AbortError') : new Error('dossier inutilisable');
    };
  });
  const text = (t) => page.getByText(t, { exact: true }).filter({ visible: true });
  const expectSeen = async (t, what) => {
    if (!(await text(t).first().waitFor({ timeout: 30_000 }).then(() => true, () => false))) report(where.current, 'texte absent', `« ${t} » : ${what}`);
  };
  const field = (label) => text(label).locator('xpath=following::*[self::input or self::textarea][1]');
  const reminder = () => page.getByRole('button', { name: /: ouvrir Sauvegarde$/ }).filter({ visible: true });
  const shot = (n) => page.screenshot({ path: `${OUT}/secours-${n}.png`, fullPage: true });

  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=empty`);
  await waitReady(page);
  await gotoToday(page);
  await openTile(page, 'Journal');
  await addHabits(page, ['Lecture du soir']);
  await closeJournal(page);

  await expectSeen('Aucune sauvegarde pour l’instant ›', 'rappel absent d’Aujourd’hui sans aucune sauvegarde');
  await check(page, where.current);
  await shot('rappel-aucune');
  await reminder().click();
  await btn(page, 'Exporter').waitFor({ timeout: 15_000 });

  const exporter = async () => {
    await btn(page, 'Exporter').click();
    await field('Mot de passe (8 caractères minimum)').fill(PASSWORD);
    await field('Confirmer le mot de passe').fill(PASSWORD);
    await btn(page, 'Enregistrer').click();
  };
  const NEVER = 'Aucune sauvegarde. Tes données n’existent que sur ce téléphone. Fais-en une maintenant.';

  where.current = 'Sauvegarde · dossier annulé';
  await page.evaluate(() => { window.dossier = 'annule'; });
  await exporter();
  await expectSeen('Sauvegarde annulée : rien n’a été enregistré.', 'message d’annulation');
  if (!(await text(NEVER).count())) report(where.current, 'date changée', 'une sauvegarde annulée est notée comme faite');
  if (await text('Le fichier est bien arrivé ?').count()) report(where.current, 'partage ouvert', 'annuler le dossier ouvre encore le partage');
  await check(page, where.current);
  await shot('annulee');
  await btn(page, 'Annuler').click();

  where.current = 'Sauvegarde · partage sans arrivée';
  await page.evaluate(() => { window.dossier = 'inutilisable'; });
  await exporter();
  await expectSeen('Le fichier est bien arrivé ?', 'question après un partage');
  if (!(await text(NEVER).count())) report(where.current, 'date changée', 'la date est notée avant la réponse');
  await check(page, where.current);
  await shot('question');
  await btn(page, 'Non').click();
  await expectSeen('Sauvegarde non notée. Refais-la.', 'réponse « Non »');
  if (!(await text(NEVER).count())) report(where.current, 'date changée', '« Non » note quand même la sauvegarde');
  await check(page, where.current);

  where.current = 'Sauvegarde · partage arrivé';
  const download = page.waitForEvent('download', { timeout: 30_000 });
  await exporter();
  const file = readFileSync(await (await download).path(), 'utf8');
  await expectSeen('Le fichier est bien arrivé ?', 'question après un partage');
  await btn(page, 'Oui').click();
  await expectSeen("Dernière sauvegarde : il y a moins d'un jour.", 'date notée après « Oui »');
  await check(page, where.current);
  // Restauration ordinaire, jusqu'à la confirmation (jamais affichée par le contrôle avant ce lot).
  where.current = 'Sauvegarde · restaurer';
  await btn(page, 'Restaurer').click();
  await field('Ou colle ici le contenu de la sauvegarde').fill(file);
  await field('Mot de passe de la sauvegarde').fill(PASSWORD);
  await btn(page, 'Ouvrir').click();
  await btn(page, 'Remplacer').waitFor({ timeout: 30_000 });
  await check(page, where.current);
  await shot('remplacer');
  await btn(page, 'Remplacer').click();
  await expectSeen('Données restaurées.', 'fin de la restauration');
  await check(page, where.current);
  await btn(page, 'Retour').click();
  if (!(await habitBack(page))) report(where.current, 'restauration', 'l’habitude sauvegardée n’est pas revenue');
  await reminder().waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'rappel resté', 'le rappel reste sur Aujourd’hui après la sauvegarde'));

  for (const [date, shown] of [['2026-12-08T08:00:00', false], ['2026-12-09T09:00:00', true]]) {
    where.current = `Sauvegarde · rappel le ${date.slice(0, 10)}`;
    await page.clock.setFixedTime(new Date(date));
    await gotoToday(page);
    if (shown) await expectSeen('Dernière sauvegarde il y a 14 jours ›', 'rappel absent après 14 jours');
    else if (await reminder().count()) report(where.current, 'rappel trop tôt', 'rappel affiché avant 14 jours');
    await check(page, where.current);
  }
  await shot('rappel-14-jours');

  for (const [panne, why] of [
    ['autre', 'Quelque chose empêche d’ouvrir tes données. C’est peut-être passager.'],
    ['cle', 'La clé qui déverrouille tes données n’est plus dans ce téléphone. Sans elle, personne ne peut les relire.'],
    ['fichier', 'Le fichier de tes données est illisible : il est abîmé, ou sa clé a changé.'],
  ]) {
    where.current = `Écran de secours · ${panne}`;
    await page.goto(`${BASE}/?panne=${panne}`);
    await expectSeen(why, 'explication');
    await page.waitForTimeout(900); // fin de l'animation de lancement
    await check(page, where.current);
    await shot(panne);
  }
  await btn(page, 'Réessayer').click();
  await expectSeen('Toujours impossible à ouvrir.', 'nouvel essai raté');

  where.current = 'Écran de secours · restauration';
  await btn(page, 'Restaurer une sauvegarde').click();
  const pw = field('Mot de passe de la sauvegarde');
  await field('Ou colle ici le contenu de la sauvegarde').fill(file);
  await pw.fill('mauvais mot de passe');
  await btn(page, 'Ouvrir').click();
  await page.getByText(/^Mot de passe incorrect/).filter({ visible: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', 'mauvais mot de passe non signalé'));
  await check(page, where.current);
  await shot('mot-de-passe');
  await pw.fill(PASSWORD);
  await btn(page, 'Ouvrir').click();
  await btn(page, 'Restaurer').waitFor({ timeout: 30_000 });
  await check(page, where.current);
  await shot('confirmation');
  await btn(page, 'Restaurer').click();
  // L'appli s'ouvre sur les données de la sauvegarde.
  if (!(await habitBack(page)))
    report(where.current, 'restauration', 'l’habitude sauvegardée n’est pas revenue après la restauration');
  if (await text('Données inaccessibles').count()) report(where.current, 'écran resté', 'l’écran de secours reste après la restauration');
  await check(page, where.current);
  await shot('restauree');

  where.current = 'Écran de secours · panne passagère';
  await page.goto(`${BASE}/?panne=passagere`);
  await btn(page, 'Réessayer').waitFor({ timeout: 60_000 });
  await btn(page, 'Réessayer').click();
  if (!(await habitBack(page)))
    report(where.current, 'réessayer', '« Réessayer » ne rouvre pas l’appli après une panne passagère');
  await context.close();
}

/**
 * Lot 23a : écran Bloc-notes, ouvert depuis la section « Notes » d'Aujourd'hui (« Tout le bloc-notes »). Épinglées puis
 * récentes, tuiles sur deux colonnes, cases cochées absentes de l'aperçu, heure (aujourd'hui) ou date (année si autre),
 * recherche sans accents ni majuscules, avec tiret ; base vide : texte d'aide.
 */
/**
 * Lot 23b : la note. « + » → note vide, curseur dans le titre ; cases ajoutées par le bouton puis par Entrée ; cochée,
 * une case part en fin de liste, barrée ; case vide effacée ; icône choisie ; épinglée ; gardée au retour (au fil de
 * la frappe) ; rouverte intacte ; supprimée avec confirmation ; une note laissée vide n'est pas gardée ; clavier simulé.
 */
async function noteEditorChecks(page, where) {
  const tiles = () => page.getByLabel(/^Note : /).filter({ visible: true }).count();
  const cases = () => page.getByLabel(/^Case : /).filter({ visible: true });
  const caseTexts = async () => Promise.all((await cases().all()).map((l) => l.inputValue()));
  const backToList = async () => {
    await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).last().click();
    await page.getByLabel('Chercher dans le bloc-notes').filter({ visible: true }).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(600);
  };

  where.current = 'Note · nouvelle';
  await btn(page, 'Nouvelle note').click();
  const title = page.getByLabel('Titre de la note').filter({ visible: true });
  await title.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'écran absent', '« + » n’ouvre pas une note'));
  if (!(await title.evaluate((el) => el === document.activeElement))) report(where.current, 'curseur', 'le curseur n’est pas dans le titre d’une nouvelle note');
  if (!(await page.getByText('Nouvelle note', { exact: true }).filter({ visible: true }).count())) report(where.current, 'texte absent', '« Nouvelle note » absent sous le titre');
  await check(page, where.current);
  await title.fill('Liste de courses');
  await btn(page, 'Case à cocher').click();
  await page.waitForTimeout(200);
  await page.keyboard.type('Lait');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Pain');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Œufs');
  await page.waitForTimeout(200);
  if (JSON.stringify(await caseTexts()) !== JSON.stringify(['Lait', 'Pain', 'Œufs'])) report(where.current, 'cases', `cases créées par le bouton puis Entrée : ${JSON.stringify(await caseTexts())}`);
  // Entrée puis effacer dans la case vide : elle disparaît.
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  if ((await cases().count()) !== 4) report(where.current, 'cases', 'Entrée n’ajoute pas de case');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(200);
  if ((await cases().count()) !== 3) report(where.current, 'cases', 'effacer dans une case vide ne la retire pas');
  // Cocher « Lait » : en fin de liste, barrée.
  where.current = 'Note · cocher';
  await page.getByRole('checkbox', { name: 'Lait' }).filter({ visible: true }).click();
  await page.waitForTimeout(200);
  if (JSON.stringify(await caseTexts()) !== JSON.stringify(['Pain', 'Œufs', 'Lait'])) report(where.current, 'ordre', `la case cochée ne part pas en fin de liste : ${JSON.stringify(await caseTexts())}`);
  if ((await page.getByRole('checkbox', { name: 'Lait' }).getAttribute('aria-checked')) !== 'true') report(where.current, 'case', '« Lait » n’est pas cochée');
  const deco = await page.getByLabel('Case : Lait').evaluate((el) => getComputedStyle(el).textDecorationLine);
  if (!deco.includes('line-through')) report(where.current, 'barré', 'une case cochée n’est pas barrée');
  await check(page, where.current);

  // Icône : 17 + « Aucune », choisie en touchant l'icône à côté du titre.
  where.current = 'Note · icône';
  await btn(page, 'Choisir une icône').click();
  await page.getByText('Icône de la note', { exact: true }).filter({ visible: true }).waitFor({ timeout: 10_000 });
  const cells = await page.getByRole('button', { name: /^Icône |^Aucune icône$/ }).filter({ visible: true }).count();
  if (cells !== 18) report(where.current, 'icônes', `${cells} choix d’icône au lieu de 18 (17 + Aucune)`);
  await page.waitForTimeout(600); // police des icônes chargée
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/note-icones.png` });
  await btn(page, 'Icône Chariot').click();
  await btn(page, 'Icône : Chariot. Changer').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'icône', 'l’icône choisie n’est pas à côté du titre'));

  // Épingler (⋮), une fois la note enregistrée au fil de la frappe.
  where.current = 'Note · épingler';
  await btn(page, 'Options de la note').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'menu absent', '⋮ absent : la note ne s’enregistre pas au fil de la frappe'));
  await btn(page, 'Options de la note').click();
  await btn(page, 'Épingler').click();
  await page.getByText(/· épinglée$/).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'épingle', '« épinglée » absent sous le titre'));
  if (!(await page.getByText(/^Créée le \d+ \S+$|^Créée le \d+ \S+ · épinglée$/).filter({ visible: true }).count())) report(where.current, 'dates', '« Créée le … » absent sous le titre');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/note-liste.png` });

  // Retour : la note est dans les épinglées, avec son heure ; rouverte intacte.
  where.current = 'Note · retour au bloc-notes';
  await backToList();
  if ((await tiles()) !== 10) report(where.current, 'tuile', `${await tiles()} tuiles au lieu de 10 après la création`);
  const mine = page.getByLabel(/^Note : Liste de courses, \d\d:\d\d$/).filter({ visible: true });
  if (!(await mine.count())) report(where.current, 'tuile absente', 'tuile « Liste de courses » (avec son heure) absente');
  else {
    const yMine = (await mine.boundingBox()).y;
    const yRecent = (await page.getByText('RÉCENTES', { exact: true }).filter({ visible: true }).boundingBox()).y;
    if (yMine > yRecent) report(where.current, 'épingle', 'la note épinglée n’est pas dans « Épinglées »');
    // Aperçu : cases non cochées seulement.
    if (!(await mine.getByText('Pain', { exact: true }).count()) || (await mine.getByText('Lait', { exact: true }).count())) report(where.current, 'aperçu', 'l’aperçu ne montre pas seulement les cases non cochées');
  }
  await check(page, where.current);
  where.current = 'Note · rouverte';
  await mine.click();
  await page.getByLabel('Titre de la note').filter({ visible: true }).waitFor({ timeout: 10_000 });
  if ((await page.getByLabel('Titre de la note').filter({ visible: true }).inputValue()) !== 'Liste de courses') report(where.current, 'titre', 'titre perdu');
  if (JSON.stringify(await caseTexts()) !== JSON.stringify(['Pain', 'Œufs', 'Lait'])) report(where.current, 'cases', `cases perdues : ${JSON.stringify(await caseTexts())}`);
  if (!(await btn(page, 'Icône : Chariot. Changer').count())) report(where.current, 'icône', 'icône perdue');

  // Supprimer, avec confirmation.
  where.current = 'Note · supprimer';
  await btn(page, 'Options de la note').click();
  await btn(page, 'Supprimer').click();
  await page.getByText('Supprimer cette note ?', { exact: true }).filter({ visible: true }).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'confirmation', 'pas de confirmation avant de supprimer'));
  await check(page, where.current);
  await btn(page, 'Supprimer').click();
  await page.getByLabel('Chercher dans le bloc-notes').filter({ visible: true }).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'retour', 'pas de retour au bloc-notes après la suppression'));
  await page.waitForTimeout(600);
  if ((await tiles()) !== 9 || (await page.getByLabel(/^Note : Liste de courses/).count())) report(where.current, 'suppression', 'la note supprimée est encore là');

  // Note laissée vide : pas gardée.
  where.current = 'Note · vide';
  await btn(page, 'Nouvelle note').click();
  await page.getByLabel('Titre de la note').filter({ visible: true }).waitFor({ timeout: 10_000 });
  await page.waitForTimeout(700);
  await backToList();
  if ((await tiles()) !== 9) report(where.current, 'note vide', 'une note laissée vide est gardée');

  // Clavier simulé : la case en cours de frappe reste visible, au bout d'un long brouillon.
  where.current = 'Note · clavier';
  await page.getByLabel(/^Note : Brouillon de lettre,/).filter({ visible: true }).click();
  await page.getByLabel('Titre de la note').filter({ visible: true }).waitFor({ timeout: 10_000 });
  if (!(await page.getByText('Créée le 19 nov. · modifiée le 24 nov.', { exact: true }).filter({ visible: true }).count())) report(where.current, 'dates', '« Créée le 19 nov. · modifiée le 24 nov. » absent sous le titre du brouillon');
  const full = page.viewportSize();
  const kb = { width: full.width, height: Math.round(full.height * 0.55) };
  await page.setViewportSize(kb);
  await page.waitForTimeout(300);
  const add = btn(page, 'Case à cocher');
  await add.scrollIntoViewIfNeeded();
  await add.click();
  for (const item of ['Un', 'Deux', 'Trois', 'Quatre', 'Cinq', 'Six']) {
    await page.keyboard.type(item);
    await page.waitForTimeout(250);
    const box = await page.getByLabel(`Case : ${item}`).filter({ visible: true }).boundingBox();
    if (!box || box.y < 0 || box.y + box.height > kb.height) report(where.current, 'champ sous le clavier', `la case « ${item} » en cours de frappe est cachée par le clavier simulé (${kb.height} px visibles)`);
    await page.keyboard.press('Enter');
  }
  await page.screenshot({ path: `${OUT}/note-clavier.png` });
  await page.setViewportSize(full);
}

/**
 * Lot 23c : notes du bloc-notes du jour dans « Notes du jour » (icône carnet, toucher = ouvrir la note) ; widget
 * « Note » : bascule « Du jour / Bloc-notes » dans la saisie, le texte déjà tapé passe dans la note du bloc-notes,
 * qui apparaît ensuite dans « Notes du jour » sans créer de note du jour.
 */
async function notesDuJourChecks(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.telephone, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const page = await context.newPage();
  const where = { current: 'Notes du jour · bloc-notes' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  const openNotes = async () => {
    const fold = page.getByRole('button', { name: /^Notes/ }).filter({ visible: true }).first();
    if ((await fold.getAttribute('aria-expanded')) !== 'true') await fold.click();
    await page.waitForTimeout(300);
  };
  await openNotes();
  // « Courses » modifiée aujourd'hui à 09:30 ; 12 notes du jour + 1 du bloc-notes.
  const pad = page.getByRole('button', { name: /^Bloc-notes, 09:30 : Courses\. Ouvrir$/ }).filter({ visible: true });
  if (!(await pad.count())) report(where.current, 'note absente', '« Courses » (bloc-notes, 09:30) absente de « Notes du jour »');
  if (!(await page.getByRole('button', { name: 'Notes : 13' }).filter({ visible: true }).count())) report(where.current, 'nombre', '« Notes : 13 » attendu (12 du jour + 1 du bloc-notes)');
  // Rangée par heure parmi les notes du jour : entre 09:1x et 10:1x.
  const y = async (loc) => (await loc.boundingBox())?.y ?? -1;
  const y9 = await y(page.getByRole('button', { name: /^Note de 09:\d\d : / }).filter({ visible: true }).first());
  const y10 = await y(page.getByRole('button', { name: /^Note de 10:\d\d : / }).filter({ visible: true }).first());
  const yPad = await y(pad.first());
  if (!(yPad < y9 && yPad > y10)) report(where.current, 'ordre', 'la note du bloc-notes n’est pas rangée à son heure parmi les notes du jour');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/notes-du-jour-bloc-notes.png`, fullPage: true });
  await pad.first().click();
  const title = page.getByLabel('Titre de la note').filter({ visible: true });
  await title.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'ouverture', 'toucher la note du bloc-notes ne l’ouvre pas'));
  if ((await title.count()) && (await title.inputValue()) !== 'Courses') report(where.current, 'ouverture', 'ce n’est pas la note « Courses » qui s’ouvre');
  if (!(await page.getByText('Créée le 23 nov. · modifiée à 09:30 · épinglée', { exact: true }).filter({ visible: true }).count())) report(where.current, 'dates', '« Créée le 23 nov. · modifiée à 09:30 · épinglée » absent sous le titre de « Courses »');
  // Note supprimée entre-temps (lien ancien) : message, pas d'écran vide.
  await page.goto(`${BASE}/note?id=disparue`);
  await page.getByText('Cette note n’existe plus.', { exact: true }).filter({ visible: true }).waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'texte absent', '« Cette note n’existe plus. » absent pour une note supprimée'));
  await check(page, `${where.current} · note supprimée`);

  // Widget « Note » : bascule vers le bloc-notes, texte déjà tapé repris.
  where.current = 'Notes du jour · widget vers le bloc-notes';
  await page.goto(`${BASE}/?w=1&note=1`);
  await page.getByText('Notes du jour', { exact: true }).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(600);
  const dayChip = btn(page, 'Note du jour');
  const padChip = btn(page, 'Écrire dans le bloc-notes');
  if (!(await dayChip.count()) || (await dayChip.getAttribute('aria-selected')) !== 'true') report(where.current, 'bascule', '« Du jour » n’est pas choisi par défaut');
  if (!(await padChip.count())) report(where.current, 'bascule', '« Bloc-notes » absent de la saisie');
  // Visible avec le champ actif, même avec beaucoup de notes du jour (vu : bascule en haut de la feuille, hors écran).
  const box = await padChip.boundingBox();
  const vh = page.viewportSize().height;
  if (!box || box.y < 0 || box.y + box.height > vh) report(where.current, 'bascule hors écran', 'la bascule « Du jour / Bloc-notes » n’est pas visible avec le champ de saisie');
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/widget-note-bascule.png` });
  await page.getByLabel('Nouvelle note', { exact: true }).fill('Lait demi-écrémé');
  await padChip.click();
  await title.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'ouverture', '« Bloc-notes » n’ouvre pas une note du bloc-notes'));
  const body = page.getByLabel('Texte de la note').filter({ visible: true }).first();
  if ((await body.count()) && (await body.inputValue()) !== 'Lait demi-écrémé') report(where.current, 'texte perdu', 'le texte tapé dans la saisie n’est pas repris dans la note');
  await title.fill('Courses du widget');
  await btn(page, 'Case à cocher').click();
  await page.keyboard.type('Pain');
  await page.waitForTimeout(700);
  await check(page, where.current);
  await page.getByRole('button', { name: 'Retour' }).filter({ visible: true }).last().click();
  await page.getByRole('button', { name: 'Écrire une note' }).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(800);
  await openNotes();
  if (!(await page.getByRole('button', { name: /^Bloc-notes, \d\d:\d\d : Courses du widget\. Ouvrir$/ }).filter({ visible: true }).count())) report(where.current, 'note absente', 'la note créée depuis le widget n’apparaît pas dans « Notes du jour »');
  if (await page.getByRole('button', { name: /^Note de .* : Lait demi-écrémé/ }).count()) report(where.current, 'note en double', 'le texte basculé vers le bloc-notes a aussi créé une note du jour');
  await check(page, `${where.current} · retour`);
  // Et dans le Bloc-notes.
  await btn(page, 'Tout le bloc-notes').click();
  await page.getByLabel(/^Note : Courses du widget, /).filter({ visible: true }).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'tuile absente', 'la note du widget n’est pas dans le Bloc-notes'));
  await context.close();
}

async function blocNotesPass(browser) {
  for (const [vp, size] of [['petit', VIEWPORTS.petit], ['telephone', VIEWPORTS.telephone]]) {
    const context = await browser.newContext({ viewport: size, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
    const page = await context.newPage();
    const where = { current: `Bloc-notes · ${vp} · chargement` };
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(MORNING));
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    await gotoToday(page);
    const visible = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
    const tile = (re) => page.getByLabel(re).filter({ visible: true });

    // Depuis Aujourd'hui : section « Notes » dépliée, lien en fin de section.
    where.current = `Bloc-notes · ${vp} · lien d'Aujourd'hui`;
    await page.getByRole('button', { name: /^Notes/ }).filter({ visible: true }).first().click();
    const link = btn(page, 'Tout le bloc-notes');
    await link.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'lien absent', '« Tout le bloc-notes » absent de la section Notes'));
    await check(page, where.current);
    await link.click();

    where.current = `Bloc-notes · ${vp} · écran`;
    const search = page.getByLabel('Chercher dans le bloc-notes').filter({ visible: true });
    await search.waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'écran absent', 'le lien n’ouvre pas le Bloc-notes'));
    await tile(/^Note : Courses, /).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'tuile absente', 'tuile « Courses » absente'));
    for (const t of ['ÉPINGLÉES', 'RÉCENTES', 'Lait', 'Pain complet', 'Appeler le garagiste pour le contrôle technique', 'Passeport'])
      if (!(await visible(t).count())) report(where.current, 'texte absent', `« ${t} » absent`);
    // Cases cochées absentes de l'aperçu ; 4 lignes au plus (« Pommes », 5e case, absente).
    // Textes qui n'apparaissent que dans certains cas : liste toute cochée, note vide.
    for (const t of ['Tout est coché (3)', 'Tout est coché (2)', 'Note vide']) if (!(await visible(t).count())) report(where.current, 'texte absent', `« ${t} » absent`);
    for (const t of ['Riz', 'Chargeur', 'Pommes']) if (await visible(t).count()) report(where.current, 'aperçu', `« ${t} » ne devrait pas être dans l’aperçu`);
    // Heure pour la note modifiée aujourd'hui, date pour les autres, avec l'année si elle diffère.
    if (!(await tile(/^Note : Courses, 09:30$/).count())) report(where.current, 'heure', '« Courses » modifiée aujourd’hui ne montre pas « 09:30 »');
    if (!(await tile(/^Note : Liste finie, \d+ \S+ 2025$/).count())) report(where.current, 'date', 'la note d’une autre année ne montre pas l’année');
    if (!(await tile(/^Note : Appeler le garagiste/).count())) report(where.current, 'sans titre', 'la note sans titre n’est pas nommée par sa première ligne');
    // Épinglées avant récentes : « Courses » (épinglée, la plus récente) au-dessus de « Brouillon de lettre ».
    const y = async (re) => (await tile(re).first().boundingBox())?.y ?? -1;
    if ((await y(/^Note : Courses,/)) > (await y(/^Note : Brouillon de lettre,/))) report(where.current, 'ordre', 'les épinglées ne sont pas avant les récentes');
    // Deux colonnes : deux tuiles côte à côte.
    const xs = new Set();
    for (const b of await tile(/^Note : /).all()) xs.add(Math.round((await b.boundingBox())?.x ?? 0));
    if (xs.size !== 2) report(where.current, 'colonnes', `${xs.size} colonne(s) de tuiles au lieu de 2`);
    await check(page, where.current);
    await page.screenshot({ path: `${OUT}/bloc-notes-${vp}.png`, fullPage: true });

    // Recherche : majuscules, accents et tiret ; aucun résultat ; effacer.
    where.current = `Bloc-notes · ${vp} · recherche`;
    await search.fill('#MAL-DE-TÊTE');
    await page.waitForTimeout(300);
    if ((await tile(/^Note : /).count()) !== 1 || !(await tile(/^Note : Idées /).count())) report(where.current, 'recherche', '« #MAL-DE-TÊTE » ne trouve pas la seule note « Idées »');
    await check(page, where.current);
    await search.fill('Œufs');
    await page.waitForTimeout(300);
    if ((await tile(/^Note : /).count()) !== 1) report(where.current, 'recherche', '« Œufs » ne trouve pas la seule note « Courses »');
    await search.fill('introuvable');
    await visible('Aucune note ne contient « introuvable ».').first().waitFor({ timeout: 5_000 }).catch(() => report(where.current, 'texte absent', '« Aucune note ne contient… » absent'));
    await check(page, `${where.current} · aucun résultat`);
    await btn(page, 'Effacer la recherche').click();
    await page.waitForTimeout(300);
    if ((await tile(/^Note : /).count()) !== 9) report(where.current, 'effacer', 'toutes les notes ne reviennent pas après « Effacer la recherche »');
    if (vp === 'telephone') await noteEditorChecks(page, where);
    await context.close();
  }

  // Base vide : texte d'aide.
  const empty = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const p2 = await empty.newPage();
  const where = { current: 'Bloc-notes · base vide' };
  watchConsole(p2, where);
  await p2.goto(`${BASE}/?seed=empty`);
  await waitReady(p2);
  await p2.goto(`${BASE}/bloc-notes`);
  await p2.getByText(/^Aucune note pour l’instant/).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'texte absent', '« Aucune note pour l’instant… » absent'));
  await check(p2, where.current);
  await empty.close();
}

/**
 * Lot 25 : le retour d'Android dans une feuille (Échap sur le web, qui appelle le même `onRequestClose`).
 * Fiche non modifiée : se ferme. Sous-page : retour à la fiche, choix gardé. Fiche modifiée : « Abandonner les
 * modifications ? », Continuer garde tout, un second retour vaut Continuer, le voile pose la même question,
 * Abandonner ferme sans rien créer. « Annuler » de l'en-tête ferme sans question. Même règle sur « Nouvelle habitude ».
 */
async function retourPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Retour · chargement' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  const retour = async () => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(700);
  };
  const question = () => page.getByText(/^Abandonner les modifications\s\?$/).filter({ visible: true });
  const open = async () => {
    await page.getByRole('button', { name: 'Ajouter un bloc', exact: true }).click();
    await fiche(page).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(600);
  };
  const quand = async () => (await fiche(page).getAttribute('aria-label')) ?? '';
  const closed = async (what) => {
    await page.waitForTimeout(300);
    if (await fiche(page).count()) report(where.current, 'feuille restée ouverte', `${what} : la fiche ne s’est pas fermée`);
  };

  where.current = 'Retour · fiche non modifiée';
  await open();
  const first = await quand();
  await retour();
  if (await question().count()) report(where.current, 'question en trop', 'fiche non modifiée : le retour pose la question');
  await closed('fiche non modifiée');

  where.current = 'Retour · Quand, puis sous-page';
  await open();
  await fiche(page).click();
  const later = btn(page, 'Début, minutes 15');
  await later.waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'réglage absent', '« Début, minutes 15 » absent de « Quand »'));
  await later.click();
  await page.waitForTimeout(300);
  await retour();
  if (!(await fiche(page).count()) || (await later.count())) report(where.current, 'retour', 'le premier retour ne replie pas « Quand » en gardant la fiche');
  await page.getByRole('button', { name: /^Habitude ou pratique : / }).filter({ visible: true }).last().click();
  await btn(page, 'Retour').waitFor({ timeout: 10_000 });
  await retour();
  await fiche(page).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'retour', 'le retour depuis « Habitude ou pratique » ne ramène pas à la fiche'));
  if (await question().count()) report(where.current, 'question en trop', 'le retour depuis une sous-page pose la question au lieu de revenir à la fiche');
  const moved = await quand();
  if (moved === first) report(where.current, 'heure perdue', `l’heure réglée n’est pas gardée au retour (« ${moved} »)`);
  await check(page, where.current);

  where.current = 'Retour · fiche modifiée';
  await retour();
  await question().waitFor({ timeout: 5000 }).catch(() => report(where.current, 'question absente', 'fiche modifiée : le retour ne demande pas « Abandonner les modifications ? »'));
  for (const b of ['Abandonner', 'Continuer']) if (!(await btn(page, b).count())) report(where.current, 'bouton absent', `« ${b} » absent de la question`);
  await page.waitForTimeout(400); // montée du panneau
  // Même panneau du bas que les menus (lot 56b), plus une carte grise au milieu.
  const asked = await page.getByRole('alert').filter({ visible: true }).evaluate((e) => ({ color: getComputedStyle(e).backgroundColor, gap: Math.round(innerHeight - e.getBoundingClientRect().bottom) }));
  if (asked.color !== 'rgb(20, 20, 22)' || asked.gap) report(where.current, 'ancien style', `question : ${JSON.stringify(asked)}`);
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/retour-question.png` });
  await btn(page, 'Continuer').click();
  await page.waitForTimeout(300);
  if (await question().count()) report(where.current, 'question restée', '« Continuer » ne referme pas la question');
  if ((await quand()) !== moved) report(where.current, 'saisie perdue', `« Continuer » n’a pas gardé l’heure (« ${await quand()} »)`);

  where.current = 'Retour · question puis retour';
  await retour();
  await question().waitFor({ timeout: 5000 }).catch(() => report(where.current, 'question absente', 'second retour sur la fiche modifiée : pas de question'));
  await retour();
  if (await question().count()) report(where.current, 'question restée', 'un retour sur la question ne vaut pas « Continuer »');
  if (!(await fiche(page).count()) || (await quand()) !== moved) report(where.current, 'saisie perdue', 'un retour sur la question a fermé la fiche ou perdu l’heure');

  // Lot 55a : la fiche prend tout l'écran, plus de voile à toucher ; la glisser vers le bas depuis le ciel pose la question.
  where.current = 'Retour · glisser une fiche modifiée';
  await page.mouse.move(180, 90);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(180, 90 + i * 20);
    await page.waitForTimeout(25);
  }
  await page.mouse.up();
  await page.waitForTimeout(500);
  await question().waitFor({ timeout: 5000 }).catch(() => report(where.current, 'question absente', 'glisser vers le bas une fiche modifiée ne pose pas la question'));
  await btn(page, 'Abandonner').click();
  await closed('« Abandonner »');
  await open();
  if ((await quand()) !== first) report(where.current, 'enregistré', `« Abandonner » a gardé l’heure (« ${await quand()} » au lieu de « ${first} »)`);

  where.current = 'Retour · Annuler de l’en-tête';
  await page.getByLabel('Titre du bloc').fill('Essai retour');
  await btn(page, 'Annuler et fermer la fiche').click();
  await page.waitForTimeout(500);
  if (await question().count()) report(where.current, 'question en trop', '« Annuler » pose la question (il ferme directement)');
  await closed('« Annuler »');
  if (await page.getByText('Essai retour', { exact: true }).count()) report(where.current, 'enregistré', '« Annuler » a créé le bloc');

  where.current = 'Retour · Nouvelle habitude';
  await openTile(page, 'Journal');
  await openNewHabitFull(page);
  const field = habitName(page);
  await field.waitFor({ timeout: 10_000 });
  await field.fill('Lecture-été ÉTÉ');
  await page.waitForTimeout(300); // sur le web, la fenêtre reprend son « retour » à jour juste après le rendu
  await retour();
  await question().waitFor({ timeout: 5000 }).catch(() => report(where.current, 'question absente', 'nom tapé : le retour ne demande pas « Abandonner les modifications ? »'));
  await btn(page, 'Continuer').click();
  if ((await field.inputValue().catch(() => '')) !== 'Lecture-été ÉTÉ') report(where.current, 'saisie perdue', '« Continuer » n’a pas gardé le nom');
  await retour();
  await btn(page, 'Abandonner').click();
  await page.waitForTimeout(500);
  if (await field.count()) report(where.current, 'feuille restée ouverte', '« Abandonner » ne ferme pas « Nouvelle habitude »');
  if (await page.getByText('Lecture-été ÉTÉ', { exact: true }).count()) report(where.current, 'enregistré', '« Abandonner » a créé l’habitude');
  if (!(await page.getByRole('button', { name: 'Quitter le journal' }).count())) report(where.current, 'journal fermé', 'le retour a fermé le journal en plus de la fiche');
  await check(page, where.current);
  await context.close();
}

/**
 * Lot 41 : menu « ··· » de l'écran Séance. Séries supprimées une à une (correction, lot 58a) jusqu'à la première, sur deux exercices, pendant et
 * hors du repos ; séance annulée après confirmation (« Garder » ne change rien) ; autre séance du jour intacte ;
 * séance commencée puis laissée un jour passé, rouverte depuis Aujourd'hui, annulée, puis « Faire maintenant ».
 */
async function annulerPass(browser) {
  const context = await browser.newContext({ viewport: VIEWPORTS.petit, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Annuler · chargement' };
  watchConsole(page, where);
  let clock = new Date(MORNING).getTime();
  await page.clock.setFixedTime(new Date(clock));
  const seen = (text) => page.getByText(text, { exact: typeof text === 'string' }).filter({ visible: true }).first();
  const expect = (text, what) => seen(text).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${text} » absent ${what}`));
  const validate = btn(page, 'Valider la série');
  const skip = btn(page, 'Passer le repos');
  /** Valide la série affichée, 3 s après la précédente (sinon « valider encore ? »), et attend le repos. */
  const tap = async () => {
    clock += 3000;
    await page.clock.setFixedTime(new Date(clock));
    await validate.click();
    await skip.waitFor({ timeout: 15_000 });
  };
  const menu = (action) => openPlanMenu(page, 'Options de la séance', action);
  const closed = () => btn(page, 'Modifier la séance').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => report(where.current, 'menu resté ouvert', 'le menu « ⋮ » ne se referme pas'));
  /** Sans série notée : seule « Modifier la séance ». */
  const onlyEdit = async (what) => {
    await menu('Modifier la séance');
    for (const t of ['Corriger la dernière série', 'Annuler la séance']) if (await btn(page, t).count()) report(where.current, 'ligne en trop', `« ${t} » ${what}`);
    await check(page, `${where.current} · menu sans série`);
    await page.keyboard.press('Escape');
    await closed();
  };
  const openToday = async (title, button) => {
    await gotoToday(page);
    await page.getByRole('button', { name: new RegExp(`^${title}, sans horaire\\. Ouvrir$`) }).click();
    await btn(page, button).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'bouton absent', `« ${button} » absent de la fiche de « ${title} »`));
  };

  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);

  // a) Une autre séance du même jour, commencée : elle ne doit pas bouger.
  where.current = 'Annuler · autre séance';
  await openToday('Séance course et force', 'Commencer la séance');
  await btn(page, 'Commencer la séance').click();
  await tap();

  // b) Séries annulées une à une : 1 série de Gainage puis 4 de Pompes (16, 17, 18, 19 répétitions).
  where.current = 'Annuler · dernière série';
  await openToday('Séance haut du corps', 'Commencer la séance');
  await btn(page, 'Commencer la séance').click();
  await validate.waitFor({ timeout: 30_000 });
  await onlyEdit('proposé sans série notée');
  for (const plus of [1, 2, 3, 4]) {
    for (let i = 0; i < plus; i++) await btn(page, 'Une répétition de plus').click();
    await numberIs(page, where, 'Répétitions', String(15 + plus), 'après « + »');
    await tap();
    await skip.click();
  }
  await expect(/série 1 sur 3$/, 'au début du deuxième exercice');
  await btn(page, '5 secondes de plus').click();
  await tap();
  // Pendant le repos : la série se corrige depuis sa ligne, le menu ne le propose pas en double.
  await menu('Annuler la séance');
  if (!(await btn(page, 'Modifier la séance').count())) report(where.current, 'ligne absente', '« Modifier la séance » absent du menu pendant le repos');
  if (await btn(page, 'Corriger la dernière série').count()) report(where.current, 'ligne en trop', '« Corriger la dernière série » dans le menu pendant le repos');
  await check(page, `${where.current} · menu`);
  await page.screenshot({ path: `${OUT}/feuille-seance-menu.png` });
  await page.keyboard.press('Escape');
  await closed();
  await btn(page, 'Corriger la série 1 de Gainage, 50 s').click();
  await btn(page, 'Supprimer cette série').click();
  await validate.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'repos resté', 'le repos reste affiché après « Supprimer cette série »'));
  await expect('Gainage', 'après la première suppression');
  await numberIs(page, where, 'Secondes', '50', 'après la première suppression (valeur notée)');
  for (const [set, value] of [[4, '19'], [3, '18'], [2, '17'], [1, '16']]) {
    await (await menu('Corriger la dernière série')).click();
    await btn(page, 'Supprimer cette série').click();
    await expect(new RegExp(`série ${set} sur 4$`), 'après « Supprimer cette série »');
    await numberIs(page, where, 'Répétitions', value, `à la série ${set} (valeur notée)`);
  }
  await expect('Pompes', 'à la première série');
  await onlyEdit('encore proposé une fois tout annulé');

  // c) Toute la séance, pendant le repos : « Garder » ne change rien, puis retour à l'écran d'où l'on vient.
  where.current = 'Annuler · la séance';
  await tap();
  await (await menu('Annuler la séance')).click();
  await expect('1 série notée sera effacée. La séance redevient prévue.', 'de la confirmation');
  await btn(page, 'Garder la séance').click();
  await closed();
  await skip.click();
  await expect(/série 2 sur 4$/, 'après « Garder »');
  await tap();
  await (await menu('Annuler la séance')).click();
  await expect('2 séries notées seront effacées. La séance redevient prévue.', 'de la confirmation');
  await page.waitForTimeout(400);
  await check(page, `${where.current} · confirmation`);
  await page.screenshot({ path: `${OUT}/feuille-seance-annuler.png` });
  if (((await page.getByText('Annuler la séance', { exact: true }).filter({ visible: true }).last().boundingBox())?.height ?? 99) > 30) report(where.current, 'bouton sur deux lignes', '« Annuler la séance » passe sur deux lignes dans la confirmation');
  await btn(page, 'Annuler la séance').click();
  await btn(page, 'Écrire une note').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'retour absent', '« Annuler la séance » ne revient pas à Aujourd’hui'));
  await openToday('Séance haut du corps', 'Commencer la séance');
  await openToday('Séance course et force', 'Reprendre la séance');

  // d) Jour passé (mardi, séance pas faite) : commencée depuis Aujourd'hui, puis annulée, puis faite aujourd'hui (lot 48b).
  where.current = 'Annuler · jour passé';
  const tuesday = async (action) => {
    await page.goto(`${BASE}/?w=1&day=2026-11-24`);
    await page.getByRole('button', { name: /Séance du soir.*Ouvrir$/ }).filter({ visible: true }).first().click({ timeout: 60_000 });
    await btn(page, action).waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'bouton absent', `« ${action} » absent de la fiche de mardi`));
  };
  await tuesday('Commencer la séance');
  await btn(page, 'Commencer la séance').click();
  await tap();
  await tuesday('Reprendre la séance');
  await check(page, `${where.current} · fiche`);
  await page.screenshot({ path: `${OUT}/seances-manquee-commencee.png`, fullPage: true });
  await btn(page, 'Reprendre la séance').click();
  await (await menu('Annuler la séance')).click();
  await btn(page, 'Annuler la séance').click();
  await btn(page, 'Reprendre').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(600);
  await tuesday('Commencer la séance');
  await btn(page, 'Faire maintenant Séance du soir').click();
  await page.getByRole('button', { name: 'Valider la série' }).filter({ visible: true }).first().waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'séance non ouverte', '« Faire maintenant » n’ouvre pas la séance'));
  await page.goto(`${BASE}/?w=1&day=2026-11-24`);
  await btn(page, 'Écrire une note').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(500);
  if (await page.getByRole('button', { name: /Séance du soir.*Ouvrir$/ }).filter({ visible: true }).count()) report(where.current, 'séance non déplacée', 'la séance de mardi est encore à mardi après « Faire maintenant »');
  await context.close();
}

/**
 * Séance en cours (lot 58a), à 360 et 393 px : pose du bonhomme à chaque exercice et au repos, soleil qui monte, kilos et
 * répétitions visibles avec « Valider la série » clavier ouvert, correction en haut de l'écran clavier ouvert, dernière
 * série d'un exercice corrigée pendant que la suite est annoncée, « À venir » au complet, repos fini pendant la correction.
 */
async function enCoursPass(browser) {
  await together([{ width: 360, height: 640 }, VIEWPORTS.telephone].map(async (full) => {
    const context = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (t) => (where.current = `Séance en cours · ${full.width} px · ${t}`);
    step('chargement');
    watchConsole(page, where);
    let clock = new Date(MORNING).getTime();
    const later = async (sec) => {
      clock += sec * 1000;
      await page.clock.setFixedTime(new Date(clock));
      await page.waitForTimeout(500);
    };
    // Petit téléphone : clavier de 288 et barre d'état de 24 (absente de la version web).
    const kb = { width: full.width, height: full.height === 640 ? 328 : Math.round(full.height * 0.55) };
    const shot = (name) => page.screenshot({ path: `${OUT}/encours-${full.width}-${name}.png` });
    const has = (text, what) => expectText(page, where, text, what);
    const validate = btn(page, 'Valider la série');
    const skip = btn(page, 'Passer le repos');
    const pose = async (want) => {
      const got = await page.locator('[data-pose]').filter({ visible: true }).last().getAttribute('data-pose');
      if (got !== want) report(where.current, 'pose', `le bonhomme est en « ${got} » au lieu de « ${want} »`);
    };
    /** Entièrement visible, et rien posé dessus. */
    const reachable = async (loc, what) => {
      const b = await loc.boundingBox();
      const h = page.viewportSize().height;
      if (!b || b.y < 0 || b.y + b.height > h + 1) return report(where.current, 'caché', `${what} hors de l’écran (${b ? `${Math.round(b.y)}→${Math.round(b.y + b.height)}` : 'absent'} pour ${h})`);
      const free = await loc.evaluate((e) => [0.15, 0.5, 0.85].every((f) => {
        const r = e.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height * f);
        return e.contains(hit);
      }));
      if (!free) report(where.current, 'caché', `${what} recouvert`);
    };
    const field = (name) => page.getByLabel(name, { exact: true }).filter({ visible: true }).last();
    const discY = () => page.locator('[data-pose]').filter({ visible: true }).last().evaluate((e) => {
      const disc = [...e.parentElement.children].find((x) => getComputedStyle(x).backgroundColor === 'rgb(255, 210, 63)');
      return disc?.getBoundingClientRect().top ?? null;
    });
    await later(0);
    await page.goto(`${BASE}/?seed=programme-regle`);
    await waitReady(page);
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Commencer Pull A').click({ timeout: 60_000 });
    await validate.waitFor({ timeout: 30_000 });

    step('série');
    await pose('pull');
    await has('Exercice 1 sur 5, série 1 sur 4', 'en série');
    await check(page, where.current);
    await reachable(validate, '« Valider la série »');
    await shot('serie');

    step('clavier');
    for (const name of ['Kilos', 'Répétitions']) {
      await field(name).click();
      await page.setViewportSize(kb);
      await page.waitForTimeout(400);
      for (const n of ['Kilos', 'Répétitions']) await reachable(field(n), `« ${n} », champ « ${name} » ouvert`);
      await reachable(validate, `« Valider la série », champ « ${name} » ouvert`);
      await check(page, where.current);
    }
    await shot('clavier');
    await page.keyboard.type('7');
    // Clavier encore ouvert : un seul toucher suffit, et la valeur tapée est notée.
    await validate.click();
    await page.setViewportSize(full);

    step('repos');
    await skip.waitFor({ timeout: 15_000 });
    await pose('sit');
    const fix = (name) => btn(page, name);
    await fix('Corriger la série 1 de Tractions, 7 reps').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'série absente', 'la série tapée au clavier n’est pas notée à 7'));
    const low = await discY();
    await later(30);
    if (!((await discY()) < low - 5)) report(where.current, 'soleil', 'le soleil ne monte pas pendant le repos');
    await has('Série 2 sur 4, tractions', 'au repos');
    await check(page, where.current);
    await shot('repos');
    await btn(page, 'Voir tous les exercices à venir').click();
    await btn(page, 'Réduire les exercices à venir').waitFor({ timeout: 10_000 });
    const rows = await page.getByText(/^\d+ × \d+/).filter({ visible: true }).count();
    if (rows !== 4) report(where.current, 'suite', `${rows} exercices à venir au complet (4 attendus)`);
    await page.waitForTimeout(500);
    await reachable(page.getByText('Gainage', { exact: true }).filter({ visible: true }).last(), 'le dernier exercice à venir');
    await check(page, `${where.current} · à venir`);
    await shot('a-venir');

    step('correction');
    await fix('Corriger la série 1 de Tractions, 7 reps').click();
    await page.waitForTimeout(400);
    await field('Répétitions').click();
    await page.setViewportSize(kb);
    await page.waitForTimeout(400);
    await page.keyboard.type('6');
    for (const n of ['Kilos', 'Répétitions']) await reachable(field(n), `« ${n} »`);
    await reachable(btn(page, 'Corriger'), '« Corriger »');
    await check(page, where.current);
    await shot('correction');
    // Repos fini pendant la saisie : elle reste, et se corrige quand même.
    await later(120);
    await numberIs(page, where, 'Répétitions', '6', 'une fois le repos fini');
    await btn(page, 'Corriger').click();
    await page.setViewportSize(full);
    await page.waitForTimeout(500);
    if (await btn(page, 'Fin du repos : passer à la série suivante').count()) await btn(page, 'Fin du repos : passer à la série suivante').click();
    await validate.waitFor({ timeout: 15_000 });

    step('dernière série d’un exercice');
    for (let i = 0; i < 3; i++) {
      await later(5);
      await validate.click();
      await skip.waitFor({ timeout: 15_000 });
      if (i < 2) await skip.click();
    }
    await has('Série 1 sur 4, rowing barre', 'au repos (la suite est annoncée)');
    await fix('Corriger la série 4 de Tractions, 8 reps').click();
    await btn(page, 'Une répétition de plus').click();
    await btn(page, 'Corriger').click();
    await fix('Corriger la série 4 de Tractions, 9 reps').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'correction perdue', 'la 4e série de tractions n’est pas corrigée à 9'));
    await has('Série 1 sur 4, rowing barre', 'après la correction');
    await check(page, where.current);
    await fix('Corriger la série 4 de Tractions, 9 reps').click();
    await btn(page, 'Supprimer cette série').click();
    await validate.waitFor({ timeout: 15_000 });
    await has('Exercice 1 sur 5, série 4 sur 4', 'après la suppression (on revient à cette série)');
    await numberIs(page, where, 'Répétitions', '9', 'après la suppression (valeur notée)');
    await pose('pull');
    await later(5);
    await validate.click();
    await skip.click({ timeout: 15_000 });
    await has('Rowing barre', 'à l’exercice suivant');
    await pose('row');
    await check(page, `${where.current} · suivant`);
    await shot('suivant');
    await context.close();
  }));

  // Nom très long, clavier ouvert.
  const context = await browser.newContext({ viewport: { width: 360, height: 640 }, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
  const page = await context.newPage();
  const where = { current: 'Séance en cours · nom long' };
  watchConsole(page, where);
  await page.clock.setFixedTime(new Date(MORNING));
  await page.goto(`${BASE}/?seed=extreme`);
  await waitReady(page);
  await gotoToday(page);
  await page.getByRole('button', { name: /^Séance extrême, sans horaire\. Ouvrir$/ }).click();
  await btn(page, 'Commencer la séance').click();
  await btn(page, 'Valider la série').waitFor({ timeout: 30_000 });
  await check(page, where.current);
  await page.screenshot({ path: `${OUT}/encours-long.png` });
  await page.getByLabel('Répétitions', { exact: true }).click();
  await page.setViewportSize({ width: 360, height: 328 });
  await page.waitForTimeout(400);
  const words = await page.getByText(/^Exercice 1 sur 2, série 1 sur 20$/).filter({ visible: true }).last().evaluate((e) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    return range.getBoundingClientRect().right;
  });
  // L'image a une marge vide de 10 % de chaque côté.
  const man = await page.locator('[data-pose]').filter({ visible: true }).last().boundingBox();
  const ground = await page.locator('[data-pose]').filter({ visible: true }).last().evaluate((e) => {
    const r = e.previousElementSibling.getBoundingClientRect();
    return [r.left, r.right];
  });
  if (ground[0] > 0.5) report(where.current, 'colline coupée', `clavier ouvert, le décor commence à ${Math.round(ground[0])}`);
  if (man && man.x + man.width * 0.1 < words) report(where.current, 'bonhomme sur le texte', `clavier ouvert, le bonhomme commence à ${Math.round(man.x)}, le texte finit à ${Math.round(words)}`);
  await check(page, `${where.current} · clavier`);
  await page.screenshot({ path: `${OUT}/encours-long-clavier.png` });
  await context.close();
}

/**
 * Lot 58b, à 360 et 393 px : banc pris, on passe à un autre exercice en deux touchers, appli fermée entre les deux, choix
 * pendant le repos sans l'arrêter, retour au premier exercice pas fini, « Finir maintenant » et « 1 sur 5 » partout, « Reprendre ».
 */
async function changerPass(browser) {
  await together([{ width: 360, height: 640 }, VIEWPORTS.telephone].map(async (viewport) => {
    const context = await browser.newContext({ viewport, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const where = { current: '' };
    const step = (t) => (where.current = `Changer d’exercice · ${viewport.width} px · ${t}`);
    step('chargement');
    watchConsole(page, where);
    let clock = new Date(MORNING).getTime();
    const later = async (sec) => {
      clock += sec * 1000;
      await page.clock.setFixedTime(new Date(clock));
      await page.waitForTimeout(400);
    };
    const shot = (name) => page.screenshot({ path: `${OUT}/changer-${viewport.width}-${name}.png` });
    /** Attend un texte visible : l'écran précédent, gardé derrière, peut avoir le même. */
    const see = (text, what) => page.getByText(text, { exact: true }).filter({ visible: true }).last().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'texte absent', `« ${text} » absent ${what}`));
    const gone = async (loc, what) => {
      if (await loc.filter({ visible: true }).count()) report(where.current, 'élément en trop', what);
    };
    const validate = btn(page, 'Valider la série');
    const skip = btn(page, 'Passer le repos');
    const options = () => btn(page, 'Options de la séance').click();
    const note = async () => {
      await later(5);
      await validate.click();
      await skip.waitFor({ timeout: 15_000 });
    };
    await later(0);
    await page.goto(`${BASE}/?seed=programme-regle`);
    await waitReady(page);
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Commencer Pull A').click({ timeout: 60_000 });
    await validate.waitFor({ timeout: 30_000 });

    step('rien de noté');
    await options();
    await btn(page, 'Modifier la séance').waitFor({ timeout: 10_000 });
    await gone(page.getByRole('button', { name: 'Finir maintenant' }), '« Finir maintenant » proposé alors que rien n’est noté');
    await page.waitForTimeout(500); // le panneau finit de monter, sinon la touche ne le ferme pas
    await page.keyboard.press('Escape');
    await btn(page, 'Modifier la séance').waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {});

    step('Tu fais quoi');
    await note();
    await skip.click();
    await btn(page, 'Ensuite : Rowing barre. Changer d’exercice').click();
    await see('Tu fais quoi ?', 'dans le panneau');
    await page.waitForTimeout(500);
    if (!(await page.getByLabel('Tractions, en cours, 1 sur 4', { exact: true }).count())) report(where.current, 'repère absent', 'tractions n’est pas montré « 1 sur 4 »');
    await check(page, where.current);
    await shot('panneau');
    await page.getByRole('button', { name: /^Passer à Rowing barre, / }).filter({ visible: true }).last().click();
    await see('Exercice 2 sur 5, série 1 sur 4', 'après deux touchers');
    await btn(page, 'Ensuite : Tractions, reste 3. Changer d’exercice').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'suite', '« Ensuite » n’annonce pas les tractions laissées en route'));
    await page.waitForTimeout(400);
    await check(page, `${where.current} · après`);
    await shot('laisse');

    step('appli fermée');
    await note();
    await skip.click();
    // L'arrêt du repos est enregistré avant de quitter la page (tests/e2e/base.mjs ; vu 1 fois sur 21 au lot 57c).
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Reprendre Pull A').click({ timeout: 60_000 });
    await see('Exercice 2 sur 5, série 2 sur 4', 'à la reprise');

    step('au repos');
    await note();
    await later(20);
    await btn(page, 'Voir tous les exercices à venir').click();
    await btn(page, 'Passer à Tractions, reste 3').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    await check(page, where.current);
    await shot('repos');
    await btn(page, 'Passer à Tractions, reste 3').click();
    await see('Série 2 sur 4, tractions', 'au repos, après le choix');
    if (!(await skip.count())) report(where.current, 'repos arrêté', 'changer d’exercice arrête le repos');
    // La correction porte toujours sur la dernière série notée, pas sur l'exercice annoncé.
    if (!(await page.getByRole('button', { name: /^Corriger la série 2 de Rowing barre, / }).filter({ visible: true }).count())) report(where.current, 'correction', 'la correction ne porte plus sur le rowing barre');
    await skip.click();
    await see('Exercice 1 sur 5, série 2 sur 4', 'après le repos');
    await numberIs(page, where, 'Répétitions', '8', 'de retour aux tractions');

    step('retour au premier pas fini');
    await btn(page, 'Ensuite : Rowing barre, reste 2. Changer d’exercice').click();
    await page.waitForTimeout(500);
    await btn(page, 'Passer à Rowing barre, reste 2').click();
    await note();
    await skip.click();
    await note();
    await see('Série 2 sur 4, tractions', 'une fois le rowing fini');

    step('finir maintenant');
    await options();
    await btn(page, 'Finir maintenant').waitFor({ timeout: 10_000 });
    await page.waitForTimeout(500);
    await check(page, `${where.current} · menu`);
    await shot('menu');
    await btn(page, 'Finir maintenant').click();
    await see('Pull A, 1 sur 5', 'à la fin');
    await gone(page.locator('[data-pose="win"]'), 'une séance pas finie est fêtée, bras levés');
    await page.waitForTimeout(400);
    await check(page, where.current);
    await shot('fin');

    step('reprendre');
    await btn(page, 'Reprendre la séance').click();
    await see('Exercice 1 sur 5, série 2 sur 4', 'après « Reprendre »');
    await note();
    // Repos fini sous les yeux (90 s) : la séance reprise continue, sans repasser par la fin.
    await later(91);
    await validate.waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'fin affichée', 'à la fin du repos, la séance reprise ne revient pas à la série'));
    await options();
    await btn(page, 'Finir maintenant').click();
    await see('Pull A, 1 sur 5', 'finie de nouveau');
    await btn(page, 'Terminer').click();

    step('Séances');
    await btn(page, 'Reprendre Pull A').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'bouton absent', '« Reprendre » absent dans Séances'));
    await see('Pull A, 1 sur 5', 'dans Séances');
    await check(page, where.current);
    await shot('seances');
    await btn(page, 'Reprendre Pull A').click();
    await see('Exercice 1 sur 5, série 3 sur 4', 'reprise depuis Séances');
    await page.goto(`${BASE}/historique`);
    step('Historique');
    await see('Pull A, 1 sur 5', 'dans l’Historique');
    await check(page, where.current);
    await shot('historique');
    await page.getByRole('button', { name: /Pull A, 1 sur 5/ }).filter({ visible: true }).first().click();
    await btn(page, /^Modifier la séance faite/, false).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    await check(page, `${where.current} · fiche`);
    await shot('historique-fiche');
    await page.goto(`${BASE}/`);
    step('Aujourd’hui');
    await see('1 sur 5', 'dans Aujourd’hui');
    await check(page, where.current);
    await shot('aujourdhui');
    await context.close();
  }));
}

/**
 * Lot 58c, à 360 et 393 px : pas de retex proposé pendant la série tant qu'il n'y en a pas (sauf dans « ··· »), écrit au
 * repos clavier ouvert, chrono visible, repos fini pendant l'écriture, abandon, remplacé, vidé, et retrouvé dès la
 * première série d'une autre séance.
 */
async function retexPass(browser) {
  await together([{ width: 360, height: 640 }, VIEWPORTS.telephone].map(async (full) => {
    const context = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const where = { current: '' };
    const step = (t) => (where.current = `Retex · ${full.width} px · ${t}`);
    step('chargement');
    watchConsole(page, where);
    let clock = new Date(MORNING).getTime();
    const later = async (sec) => {
      clock += sec * 1000;
      await page.clock.setFixedTime(new Date(clock));
      await page.waitForTimeout(400);
    };
    // Mêmes claviers que « Séance en cours ».
    const kb = { width: full.width, height: full.height === 640 ? 328 : Math.round(full.height * 0.55) };
    const shot = (name) => page.screenshot({ path: `${OUT}/retex-${full.width}-${name}.png` });
    const see = (text, what) => page.getByText(text, { exact: true }).filter({ visible: true }).last().waitFor().catch(() => report(where.current, 'texte absent', `« ${text} » absent ${what}`));
    const gone = async (loc, what) => {
      if (await loc.filter({ visible: true }).count()) report(where.current, 'élément en trop', what);
    };
    const validate = btn(page, 'Valider la série');
    const skip = btn(page, 'Passer le repos');
    const field = page.getByLabel('Une phrase pour la prochaine fois', { exact: true }).filter({ visible: true });
    const save = btn(page, 'Enregistrer');
    const shown = (text) => btn(page, `Ton retex, pour tout l’exercice : ${text}`);
    const note = async () => {
      await later(5);
      await validate.click();
      await skip.waitFor();
    };
    const whole = async (loc, what) => {
      const b = await loc.boundingBox();
      const h = page.viewportSize().height;
      if (!b || b.y < 0 || b.y + b.height > h + 1) report(where.current, 'caché', `${what} hors de l’écran (${b ? `${Math.round(b.y)}→${Math.round(b.y + b.height)}` : 'absent'} pour ${h})`);
    };
    const LONG = 'Coudes serrés, pause en bas, et reste à 62,5 kg tant que la quatrième ne passe pas à huit.';
    await later(0);
    await page.goto(`${BASE}/?seed=programme-regle`);
    await waitReady(page);
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Commencer Pull A').click({ timeout: 60_000 });
    await validate.waitFor({ timeout: 30_000 });

    step('sans retex');
    await gone(page.getByText('Ton retex, pour tout l’exercice'), 'une ligne de retex alors qu’il n’y en a pas');
    await btn(page, 'Options de la séance').click();
    await btn(page, 'Écrire un retex').waitFor();
    await page.waitForTimeout(500);
    await check(page, `${where.current} · menu`);
    await btn(page, 'Écrire un retex').click();
    await field.waitFor();
    await see('Retex, tractions', 'dans l’écriture');
    await btn(page, 'Fermer le retex').click();
    await validate.waitFor().catch(() => report(where.current, 'question en trop', 'fermer sans rien écrire ne revient pas à la série'));

    step('écriture au repos');
    await note();
    await page.waitForTimeout(400);
    await check(page, `${where.current} · repos`);
    await shot('repos');
    await btn(page, 'Retex, tractions').click();
    await field.waitFor();
    if (!(await field.evaluate((e) => document.activeElement === e))) report(where.current, 'clavier', 'le champ du retex n’est pas prêt à écrire');
    if (await save.isEnabled()) report(where.current, 'bouton', '« Enregistrer » est actif sans changement');
    await check(page, where.current);
    await shot('vide');
    await page.setViewportSize(kb);
    await field.pressSequentially(`${LONG} et la suite est coupée`);
    if ((await field.inputValue()).length !== 90) report(where.current, 'longueur', `le retex fait ${(await field.inputValue()).length} caractères au lieu de 90`);
    await field.fill(LONG);
    await page.waitForTimeout(400);
    await whole(save, '« Enregistrer »');
    await whole(field, 'le champ du retex');
    await whole(page.getByText('Retex, tractions', { exact: true }).filter({ visible: true }).last(), 'le nom de l’exercice');
    const cut = await field.evaluate((e) => {
      const page = e.closest('[data-testid]') ?? e.parentElement.parentElement.parentElement.parentElement;
      return [e.scrollHeight - e.clientHeight, page.scrollTop];
    });
    if (cut[0] > 1 || cut[1] > 1) report(where.current, 'texte coupé', `retex de 90 caractères : ${cut[0]} px cachés dans le champ, écran défilé de ${cut[1]} px`);
    await whole(page.getByRole('timer').filter({ visible: true }).last(), 'le chrono');
    await check(page, `${where.current} · clavier`);
    await shot('clavier');

    step('repos fini pendant l’écriture');
    const time = () => page.getByRole('timer').filter({ visible: true }).last().innerText();
    const before = await time();
    await later(20);
    if ((await time()) === before) report(where.current, 'chrono arrêté', `le chrono reste à ${before} pendant l’écriture`);
    await later(71);
    await see('Repos terminé', 'une fois le repos fini');
    if ((await field.inputValue()) !== LONG) report(where.current, 'saisie perdue', 'la fin du repos efface le retex en cours');
    await save.click();
    await page.setViewportSize(full);
    await validate.waitFor().catch(() => report(where.current, 'série absente', 'après l’écriture, on ne revient pas à la série'));
    await see('Retex gardé pour la prochaine fois.', 'après « Enregistrer »');
    await shown(LONG).waitFor().catch(() => report(where.current, 'retex absent', 'le retex n’est pas sous la scène'));
    await page.waitForTimeout(400);
    await check(page, `${where.current} · série`);
    await shot('serie');
    await page.getByText('Retex gardé pour la prochaine fois.').waitFor({ state: 'detached' }).catch(() => report(where.current, 'message', 'le message ne s’efface pas'));
    await btn(page, 'Options de la séance').click();
    await btn(page, 'Modifier la séance').waitFor();
    await gone(page.getByRole('button', { name: 'Écrire un retex' }), '« Écrire un retex » proposé alors qu’il y en a un');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await btn(page, 'Modifier la séance').waitFor({ state: 'detached' });

    step('abandon');
    await shown(LONG).click();
    await field.fill('Autre chose');
    await btn(page, 'Retour').click();
    await btn(page, 'Continuer').waitFor();
    await page.waitForTimeout(500);
    await check(page, where.current);
    await shot('abandon');
    await btn(page, 'Continuer').click();
    await btn(page, 'Continuer').waitFor({ state: 'detached' });
    if ((await field.inputValue()) !== 'Autre chose') report(where.current, 'saisie perdue', '« Continuer » efface le retex en cours');
    await btn(page, 'Fermer le retex').click();
    await btn(page, 'Abandonner').waitFor();
    await page.waitForTimeout(500);
    await btn(page, 'Abandonner').click();
    await shown(LONG).waitFor().catch(() => report(where.current, 'retex changé', '« Abandonner » ne garde pas l’ancien retex'));

    step('exercice suivant annoncé');
    for (let i = 0; i < 3; i++) {
      await note();
      if (i < 2) await skip.click();
    }
    await see('Série 1 sur 4, rowing barre', 'au repos');
    await btn(page, 'Retex, tractions').click();
    await btn(page, 'Effacer le retex').click();
    if (await field.inputValue()) report(where.current, 'croix', 'la croix ne vide pas le champ');
    await field.fill('Pause en bas');
    await save.click();
    await see('Retex gardé pour la prochaine fois.', 'au repos');
    await skip.waitFor().catch(() => report(where.current, 'repos arrêté', 'enregistrer un retex arrête le repos'));
    await check(page, where.current);
    await shot('message');
    await skip.click();
    await see('Exercice 2 sur 5, série 1 sur 4', 'après le repos');
    await gone(page.getByText('Ton retex, pour tout l’exercice'), 'le retex des tractions s’affiche au rowing');
    await btn(page, 'Options de la séance').click();
    await btn(page, 'Finir maintenant').click();
    await see('Pull A, 1 sur 5', 'à la fin');
    await btn(page, 'Terminer').click();

    step('séance suivante');
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Programme, semaine 3 sur 4').click({ timeout: 60_000 });
    await page.getByRole('button', { name: /^Pull A, Samedi 28 novembre/ }).filter({ visible: true }).last().click({ timeout: 60_000 });
    await btn(page, 'Faire maintenant').click();
    await see('Exercice 1 sur 5, série 1 sur 4', 'dans la séance suivante');
    await shown('Pause en bas').waitFor().catch(() => report(where.current, 'retex absent', 'le retex n’est pas retrouvé dès la première série'));
    await check(page, where.current);
    await shot('suivante');

    step('vidé');
    await shown('Pause en bas').click();
    await btn(page, 'Effacer le retex').click();
    await save.click();
    await see('Retex effacé.', 'après l’avoir vidé');
    await gone(page.getByText('Ton retex, pour tout l’exercice'), 'le retex vidé reste affiché');

    step('à la place de la note réglée en préparant');
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    await gotoToday(page);
    await page.getByRole('button', { name: /^Séance course et force, .*Ouvrir$/ }).filter({ visible: true }).last().click();
    await btn(page, 'Commencer la séance').click();
    await validate.waitFor({ timeout: 30_000 });
    await see('Dos droit', 'sans retex');
    await btn(page, 'Options de la séance').click();
    await btn(page, 'Écrire un retex').click();
    await field.fill('Descendre plus bas');
    await save.click();
    await shown('Descendre plus bas').waitFor().catch(() => report(where.current, 'retex absent', 'le retex écrit depuis le menu n’est pas affiché'));
    const both = await page.locator('[role="button"], div').evaluateAll((els) => els.filter((e) => !e.children.length && e.textContent === 'Dos droit' && e.checkVisibility()).map((e) => e.getBoundingClientRect()).filter((r) => r.width && document.elementFromPoint(r.left + 2, r.top + 2)?.textContent === 'Dos droit').length);
    if (both) report(where.current, 'note en trop', 'la note réglée s’affiche en même temps que le retex');
    await check(page, where.current);
    await context.close();
  }));
}

/**
 * Fin de séance (lot 58d) : bras levés ou assis, ce qui a bougé depuis la dernière fois, ressenti jamais noté sans toucher
 * puis réglé en glissant, note écrite clavier ouvert et pas recopiée la fois d'après.
 */
async function finPass(browser) {
  await together([{ width: 360, height: 640 }, VIEWPORTS.telephone].map(async (full) => {
    const context = await browser.newContext({ viewport: full, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    const where = { current: '' };
    const step = (t) => (where.current = `Fin de séance · ${full.width} px · ${t}`);
    step('chargement');
    watchConsole(page, where);
    let clock = new Date(MORNING).getTime();
    const later = async (sec) => {
      clock += sec * 1000;
      await page.clock.setFixedTime(new Date(clock));
      await page.waitForTimeout(300);
    };
    const kb = { width: full.width, height: full.height === 640 ? 328 : Math.round(full.height * 0.55) };
    const shot = (name) => page.screenshot({ path: `${OUT}/fin-${full.width}-${name}.png` });
    const see = (text, what) => page.getByText(text, { exact: true }).filter({ visible: true }).last().waitFor().catch(() => report(where.current, 'texte absent', `« ${text} » absent ${what}`));
    const gone = async (loc, what) => {
      if (await loc.filter({ visible: true }).count()) report(where.current, 'élément en trop', what);
    };
    const pose = async (name) => {
      if (!(await page.locator(`[data-pose="${name}"]`).filter({ visible: true }).count())) report(where.current, 'pose', `le bonhomme n’a pas la pose « ${name} »`);
    };
    const validate = btn(page, 'Valider la série');
    const skip = btn(page, 'Passer le repos');
    /** Toutes les séries d'un exercice ; `set` : [champ, valeur] à changer à la première. */
    const exercise = async (sets, last, set) => {
      for (let i = 0; i < sets; i++) {
        await later(60);
        await validate.waitFor();
        if (set && (!i || set[0] === 'Répétitions')) {
          const field = page.getByLabel(set[0], { exact: true }).filter({ visible: true }).last();
          await field.fill(set[1]);
          await field.press('Enter');
          await page.waitForTimeout(200);
        }
        await validate.click();
        if (!last || i < sets - 1) await skip.click();
      }
    };
    await later(0);
    await page.goto(`${BASE}/?seed=programme-regle`);
    await waitReady(page);
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Commencer Pull A').click({ timeout: 60_000 });
    await validate.waitFor({ timeout: 30_000 });

    // La dernière fois : une répétition de moins que prévu partout (7 tractions), rowing à 40 kg, curl et face pull.
    step('complète');
    await exercise(4);
    await exercise(4, false, ['Kilos', '42,5']);
    await exercise(3, false, ['Répétitions', '6']);
    await exercise(3);
    await exercise(3, true);
    await see('Pull A, faite', 'à la fin');
    await see('16 min, 17 séries', 'au-dessus du titre');
    await see('Depuis la dernière fois', 'à la fin');
    for (const t of ['Curl, moins bien, −\u00a015 reps', 'Tractions, mieux, +\u00a04 reps', 'Rowing barre, mieux, +\u00a02,5 kg'])
      if (!(await page.getByLabel(t, { exact: true }).filter({ visible: true }).count())) report(where.current, 'écart absent', `« ${t} » absent`);
    await pose('win');
    await page.waitForTimeout(400);
    await check(page, where.current);
    await shot('complete');
    await gone(page.getByRole('button', { name: 'Reprendre la séance' }), '« Reprendre » proposé alors que tout est fait');

    step('ressenti');
    if ((await felt(page)) !== '– sur 10') report(where.current, 'ressenti', `« ${await felt(page)} » avant tout toucher`);
    // Défiler en passant sur la barre ne note rien.
    await effort(page).scrollIntoViewIfNeeded();
    let b = await effort(page).boundingBox();
    await page.mouse.move(feelAt(b, 8), b.y + 22);
    await page.mouse.down();
    await page.mouse.move(feelAt(b, 8) + 2, b.y - 40, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    if ((await felt(page)) !== '– sur 10') report(where.current, 'ressenti', 'un geste de haut en bas note un ressenti');
    b = await effort(page).boundingBox();
    await page.mouse.move(feelAt(b, 5), b.y + 22);
    await page.mouse.down();
    await page.mouse.move(feelAt(b, 9), b.y + 24, { steps: 8 });
    await page.mouse.move(feelAt(b, 7), b.y + 24, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(600);
    if ((await felt(page)) !== '7 sur 10') report(where.current, 'ressenti', `glisser jusqu’à 7 donne « ${await felt(page)} »`);
    for (const n of [1, 10, 7]) {
      await feel(page, n);
      if ((await felt(page)) !== `${n} sur 10`) report(where.current, 'ressenti', `toucher ${n} donne « ${await felt(page)} »`);
    }
    await check(page, where.current);
    await shot('ressenti');

    step('note');
    const field = page.getByLabel('Bien dormi ? Mal quelque part ?', { exact: true }).filter({ visible: true });
    const save = btn(page, 'Enregistrer');
    await btn(page, 'Écrire une note de séance').click();
    await field.waitFor();
    if (await save.isEnabled()) report(where.current, 'bouton', '« Enregistrer » est actif sans changement');
    await page.setViewportSize(kb);
    await field.fill('Mal dormi, épaule droite qui tire sur le rowing. '.repeat(6).trim());
    await page.waitForTimeout(400);
    const box = await save.boundingBox();
    if (!box || box.y < 0 || box.y + box.height > kb.height + 1) report(where.current, 'caché', '« Enregistrer » sous le clavier avec une note longue');
    await field.fill('Mal dormi, épaule droite qui tire.');
    await page.waitForTimeout(400);
    await check(page, where.current);
    await shot('note');
    await btn(page, 'Fermer la note').click();
    await btn(page, 'Continuer').waitFor();
    await page.waitForTimeout(500);
    await btn(page, 'Continuer').click();
    await btn(page, 'Continuer').waitFor({ state: 'detached' });
    await save.click();
    await page.setViewportSize(full);
    await btn(page, 'Note de séance : Mal dormi, épaule droite qui tire.').waitFor().catch(() => report(where.current, 'note absente', 'la note enregistrée n’est pas affichée'));
    await page.waitForTimeout(400);
    await check(page, `${where.current} · enregistrée`);
    await shot('note-gardee');
    await btn(page, 'Terminer').click();
    await effort(page).waitFor({ state: 'detached' }).catch(() => {});

    step('finie avant la fin');
    await page.goto(`${BASE}/seances`);
    await btn(page, 'Programme, semaine 3 sur 4').click({ timeout: 60_000 });
    await page.getByRole('button', { name: /^Pull A, Samedi 28 novembre/ }).filter({ visible: true }).last().click({ timeout: 60_000 });
    await btn(page, 'Faire maintenant').click();
    await validate.waitFor();
    await page.getByText(/^Note de la dernière fois : Mal dormi, épaule droite qui tire\.$/).filter({ visible: true }).last().waitFor().catch(() => report(where.current, 'note absente', 'la note de la dernière fois n’est pas affichée à l’ouverture'));
    await exercise(4);
    await btn(page, 'Options de la séance').click();
    await btn(page, 'Finir maintenant').click();
    await see('Pull A, 1 sur 5', 'à la fin');
    await see('Pareil. Ni mieux, ni moins bien.', 'quand rien n’a bougé');
    await pose('sit');
    await gone(page.locator('[data-pose="win"]'), 'bras levés pour une séance pas finie');
    await btn(page, 'Écrire une note de séance').waitFor().catch(() => report(where.current, 'note recopiée', 'la note de la dernière fois est recopiée'));
    if ((await felt(page)) !== '– sur 10') report(where.current, 'ressenti', 'le ressenti d’une autre séance est repris');
    await btn(page, 'Reprendre la séance').waitFor();
    await page.waitForTimeout(400);
    await check(page, where.current);
    await shot('avant-la-fin');
    // Retour à la semaine du programme, d'où elle a été ouverte : elle ne s'y dit pas « faite » tout court.
    await btn(page, 'Terminer').click();
    await btn(page, 'Pull A, Mercredi 25 novembre à 18:00, 1 sur 5').waitFor().catch(() => report(where.current, 'séance', '« 1 sur 5 » absent de la semaine du programme'));

    step('Historique');
    await page.goto(`${BASE}/historique`);
    const lines = page.getByRole('button', { name: /Pull A/ }).filter({ visible: true });
    await lines.first().waitFor({ timeout: 60_000 });
    const names = await lines.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    if (!names.some((n) => n.includes('1 sur 5'))) report(where.current, 'séance', `« 1 sur 5 » absent : ${names.join(' | ')}`);
    await page.getByRole('button', { name: /Pull A(?!, 1 sur 5)/ }).filter({ visible: true }).first().click();
    await page.getByText(/ressenti 7\/10$/).filter({ visible: true }).first().waitFor().catch(() => report(where.current, 'ressenti absent', '« ressenti 7/10 » absent de l’Historique'));

    await context.close();
  }));
}

/**
 * Menu d'appui long (lot 52) : actions selon l'heure, « Ce soir » et « Demain » avec leur bandeau et « Annuler », copie
 * d'une activité déjà passée, bloc répété. L'appui long de la routine, des habitudes, des causes et de l'onglet Séances
 * est joué par leurs passages (`routine`, `habitudes`, `journal`, `seances`).
 */
async function menuPass(browser) {
  await together(['petit', 'telephone'].map(async (vp) => {
    const context = await browser.newContext({ viewport: VIEWPORTS[vp], locale: 'fr-FR', timezoneId: 'Europe/Paris' });
    const page = await context.newPage();
    const where = { current: '' };
    const step = (s) => (where.current = `Menu d’appui long · ${vp} · ${s}`);
    watchConsole(page, where);
    const button = (name) => page.getByRole('button', { name, exact: true }).filter({ visible: true });
    const wait = (loc, what) => loc.first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'absent', what));
    const gone = (loc, what) => loc.first().waitFor({ state: 'detached', timeout: 15_000 }).catch(() => report(where.current, 'en trop', what));
    const at = (hm) => page.clock.setFixedTime(new Date(`2026-11-25T${hm}:00+01:00`));
    const load = async (hm, url = '/') => {
      await at(hm);
      await page.goto(`${BASE}${url}`);
      await button('Écrire une note').waitFor({ timeout: 60_000 });
      await page.waitForTimeout(400);
    };
    /** Bloc à une heure, ou tâche sans heure, ajouté par la fiche. */
    const add = async (title, time) => {
      await button('Ajouter un bloc').click();
      const name = page.getByLabel('Titre du bloc');
      await name.waitFor({ timeout: 15_000 });
      await name.fill(title);
      if (!time) await setUntimed(page, true);
      await button('Enregistrer').click();
      await name.waitFor({ state: 'detached', timeout: 15_000 });
    };
    const timed = (title, start) => page.getByRole('button', { name: new RegExp(`^${title}, ${start} à `) }).filter({ visible: true });
    const task = (title) => button(`${title}, sans horaire. Ouvrir`);
    /** Actions du menu, dans l'ordre ; le menu reste ouvert. */
    const menuIs = async (row, title, wanted) => {
      await longPress(page, row);
      await wait(button(`Supprimer : ${title}`), `menu de « ${title} »`);
      if (await page.getByLabel('Titre du bloc').count()) report(where.current, 'toucher au relâcher', 'relâcher l’appui long a ouvert la fiche');
      const got = await page.getByRole('button', { name: new RegExp(` : ${title}$`) }).filter({ visible: true }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
      const list = got.filter((x) => !/^(Fait|Terminé|Commencer|Lancer|Reprendre) : /.test(x) || wanted.includes('Fait')).map((x) => x.split(' : ')[0]);
      if (list.join() !== wanted.join()) report(where.current, 'actions du menu', `« ${title} » : ${list.join(', ')} (attendu : ${wanted.join(', ')})`);
      if (await button(`Annuler : ${title}`).count()) report(where.current, 'bouton en trop', '« Annuler » dans le menu');
    };
    const shot = async (name) => {
      await page.waitForTimeout(400);
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/menu-${VIEWPORTS[vp].width}-${name}.png` });
    };
    const ALL = ['Ce soir', 'Demain', 'Choisir un moment', 'Modifier', 'Supprimer'];

    step('avant son heure');
    await load('10:20', '/?seed=empty');
    await add('Courrier', true); // 11:00 à 12:00
    await menuIs(timed('Courrier', '11:00'), 'Courrier', ALL);
    await shot('bloc');
    // Toucher à côté ferme, sans rien faire.
    await page.mouse.click(VIEWPORTS[vp].width / 2, 40);
    await gone(button('Demain : Courrier'), 'menu encore ouvert après un toucher à côté');
    await wait(timed('Courrier', '11:00'), '« Courrier » toujours à 11:00');

    step('ce soir, puis annuler');
    await longPress(page, timed('Courrier', '11:00'));
    await button('Ce soir : Courrier').click();
    await wait(timed('Courrier', '19:00'), '« Courrier » à 19:00');
    await gone(timed('Courrier', '11:00'), '« Courrier » encore à 11:00 (déplacé, pas copié)');
    await wait(button('Annuler : Déplacé à ce soir, 19:00'), 'bandeau « Déplacé à ce soir, 19:00 »');
    await shot('bandeau');
    await button('Annuler : Déplacé à ce soir, 19:00').click();
    await wait(timed('Courrier', '11:00'), '« Courrier » revenu à 11:00');
    await gone(button('Annuler : Déplacé à ce soir, 19:00'), 'bandeau encore là après « Annuler »');

    step('supprimer, puis annuler');
    await longPress(page, timed('Courrier', '11:00'));
    await button('Supprimer : Courrier').click();
    await gone(timed('Courrier', '11:00'), '« Courrier » encore là après « Supprimer »');
    await button('Annuler : Supprimé').click();
    await wait(timed('Courrier', '11:00'), '« Courrier » revenu après « Annuler »');

    step('tâche sans heure');
    await add('Impôts', false);
    await menuIs(task('Impôts'), 'Impôts', ALL);
    await button('Demain : Impôts').click();
    await gone(task('Impôts'), '« Impôts » encore aujourd’hui');
    await wait(button('Annuler : Déplacé à demain'), 'bandeau « Déplacé à demain »');
    await button('Jour suivant').click();
    await wait(task('Impôts'), '« Impôts » demain, toujours sans heure');
    await menuIs(task('Impôts'), 'Impôts', ALL.filter((x) => x !== 'Demain'));
    await closePanel(page, 'Supprimer : Impôts');

    step('heure passée : copie');
    await load('13:00');
    await menuIs(timed('Courrier', '11:00'), 'Courrier', ALL);
    await button('Demain : Courrier').click();
    await wait(button('Annuler : Déplacé à demain'), 'bandeau « Déplacé à demain »');
    await wait(timed('Courrier', '11:00'), '« Courrier » pas fait, gardé à sa place');
    await button('Jour suivant').click();
    await wait(timed('Courrier', '11:00'), 'copie de « Courrier » demain, même heure');
    await button('Annuler : Déplacé à demain').click();
    await gone(timed('Courrier', '11:00'), 'copie encore là après « Annuler »');
    await page.getByRole('button', { name: "Revenir à aujourd'hui" }).click();
    await wait(timed('Courrier', '11:00'), '« Courrier » gardé après « Annuler »');
    // « Choisir un moment » : la fiche s'ouvre sur une copie, l'original reste.
    await longPress(page, timed('Courrier', '11:00'));
    await button('Choisir un moment : Courrier').click();
    await page.getByLabel('Titre du bloc').waitFor({ timeout: 15_000 });
    await page.waitForTimeout(500);
    if ((await page.getByLabel('Titre du bloc').inputValue()) !== 'Courrier') report(where.current, 'copie', 'la fiche ne reprend pas le titre');
    await button('Enregistrer').click();
    await wait(timed('Courrier', '14:00'), 'copie de « Courrier » à 14:00');
    await wait(timed('Courrier', '11:00'), '« Courrier » de 11:00 gardé');

    step('après 21:00');
    await load('21:30');
    await menuIs(timed('Courrier', '14:00'), 'Courrier', ALL.filter((x) => x !== 'Ce soir'));
    await closePanel(page, 'Supprimer : Courrier');

    // Données de test : titre long, séance (« Fait » en premier), bloc répété (la question dans le panneau).
    step('données de test');
    await at('08:00');
    await page.goto(`${BASE}/?seed=extreme`);
    await waitReady(page);
    const menuOf = async (start) => {
      const row = page.getByRole('button', { name: new RegExp(`^${start}.*, \\d\\d:\\d\\d à .*(Ouvrir|Cocher|Décocher)$`) }).filter({ visible: true }).first();
      const title = (await row.getAttribute('aria-label')).replace(/, \d\d:\d\d à .*$/, '');
      await longPress(page, row);
      await wait(button(`Supprimer : ${title}`), `menu de « ${title} »`);
      return title;
    };
    const long = await menuOf('Créneau 2');
    await shot('titre-long');
    await closePanel(page, `Supprimer : ${long}`);
    const session = await menuOf('Séance du soir');
    await wait(button(`Fait : ${session}`), '« Fait » dans le menu d’une séance');
    if (await button(`Faire maintenant : ${session}`).count()) report(where.current, 'action en trop', '« Faire maintenant » pour une séance d’aujourd’hui');
    await shot('seance');
    await closePanel(page, `Supprimer : ${session}`);
    const work = await menuOf('Travail au bureau');
    if (await button(`Fait : ${work}`).count()) report(where.current, 'action en trop', '« Fait » dans le menu d’une activité ordinaire');
    await button(`Supprimer : ${work}`).click();
    for (const t of ['Juste aujourd’hui', 'Ne plus répéter']) await wait(button(`${t} : ${work}`), `« ${t} » pour un bloc répété`);
    await shot('repete');
    await button('Retour').click();
    await closePanel(page, `Supprimer : ${work}`);

    step('séance ratée hier');
    const evenings = page.getByRole('button', { name: /^Séance du soir, .*Ouvrir$/ }).filter({ visible: true });
    await button('Jour précédent').click();
    await evenings.first().waitFor({ timeout: 15_000 });
    await longPress(page, evenings);
    const now = button('Faire maintenant : Séance du soir');
    await wait(now, '« Faire maintenant » pour une séance ratée d’un jour passé');
    const [first, second] = [await now.boundingBox(), await button('Fait : Séance du soir').boundingBox()];
    if (!first || !second || first.y >= second.y) report(where.current, 'ordre du menu', '« Faire maintenant » n’est pas en premier');
    await shot('ratee');
    await now.click();
    await wait(button('Valider la série'), 'séance ouverte par « Faire maintenant »');
    await page.goto(`${BASE}/`);
    await button('Écrire une note').waitFor({ timeout: 60_000 });
    await evenings.nth(1).waitFor({ timeout: 15_000 }).catch(() => {});
    if ((await evenings.count()) !== 2) report(where.current, 'séance non déplacée', `« Séance du soir » ${await evenings.count()} fois aujourd’hui (attendu : 2, celle du jour et celle d’hier)`);
    await button('Jour précédent').click();
    await gone(evenings, 'séance encore à hier après « Faire maintenant » (déplacée, pas copiée)');
    await context.close();
  }));
}

/**
 * Lot 57a : le programme en cours (`?seed=programme-regle`, mercredi 25 nov. 2026, semaine 3 sur 4). La semaine en sept
 * jours, une séance réglée sur place (nombres, clavier, ordre, ajout, création), « Tu changes quoi ? » et ses séances à
 * part, l'abandon, la suppression annulable, le même écran depuis Séances, Aujourd'hui et la séance en cours.
 */
async function reglagePass(browser) {
  const open = async (vp, name) => {
    const where = { current: name };
    const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date('2026-11-25T08:00:00'));
    await page.goto(`${BASE}/?seed=programme-regle`);
    await waitReady(page);
    const seen = (t) => (typeof t === 'string' ? page.getByText(t, { exact: true }) : page.getByText(t)).filter({ visible: true });
    const has = (t, what) => seen(t).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const none = async (t, what) => (await seen(t).count()) && report(where.current, 'texte en trop', `« ${t} » affiché ${what}`);
    const row = (re) => page.getByRole('button', { name: re }).filter({ visible: true });
    const shot = async (file) => {
      await page.waitForTimeout(500); // panneau ou écran posé
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/reglage-${file}-${vp.width}.png` });
    };
    const week = async () => {
      await page.goto(`${BASE}/seances`);
      await row(/^Programme, semaine 3 sur 4$/).click({ timeout: 60_000 });
      await has('Semaine 3 sur 4', 'en ouvrant « Programme »');
    };
    const yellow = async (n) => {
      const got = await yellowCountOnce(page, n);
      if (got !== n) report(where.current, 'boutons jaunes', `${got} bouton(s) jaune(s) (attendu : ${n})`);
    };
    return { context, page, where, has, none, row, shot, week, yellow };
  };
  const value = (page, label) => page.getByLabel(label, { exact: true }).filter({ visible: true });

  const sizes = [VIEWPORTS.telephone, VIEWPORTS.petit].map(async (vp) => {
    const { context, page, where, has, none, row, shot, week, yellow } = await open(vp, `Réglage · semaine · ${vp.width}`);
    await week();
    for (const t of ['23 – 29 nov., 7 séances', 'Mer.', '25', 'Repos', 'Semaine allégée', '5 exercices, 17 séries']) await has(t, 'de la semaine 3');
    const names = await row(/^(Push|Jambes|Pull|Sortie).*novembre/).evaluateAll((l) => l.map((x) => x.getAttribute('aria-label')));
    const saturday = names.filter((n) => n.includes('Samedi 28'));
    if (names.length !== 7 || !/^Sortie.*10:00/.test(saturday[0]) || !/^Pull A.*18:00/.test(saturday[1] ?? '')) report(where.current, 'séances de la semaine', names.join(' | '));
    if (!names[0].endsWith(', faite') || !names[1].endsWith(', pas faite')) report(where.current, 'séances passées', `${names[0]} | ${names[1]}`);
    await yellow(0);
    await shot('semaine');

    where.current = `Réglage · semaine finie et suivante · ${vp.width}`;
    await btn(page, 'Semaine précédente').click();
    await has('Semaine 2 sur 4', 'après ‹');
    await none('Semaine allégée', 'dans une semaine finie');
    await btn(page, 'Semaine suivante').click();
    await btn(page, 'Semaine suivante').click();
    await has('Semaine 4 sur 4', 'après ›');
    for (const t of ['5 exercices, 12 séries', /modifiée$/]) await has(t, 'de la semaine allégée');
    if (!(await btn(page, 'Semaine suivante').isDisabled())) report(where.current, 'bouton', '« › » reste actif sur la dernière semaine');
    const light = page.getByRole('switch', { name: 'Semaine allégée' }).filter({ visible: true });
    if ((await light.getAttribute('aria-checked')) !== 'true') report(where.current, 'interrupteur', 'la semaine 4 n’est pas allégée');
    await shot('semaine-allegee');
    await light.click();
    await has('5 exercices, 17 séries', 'une fois la semaine normale');
    await light.click();
    await has('5 exercices, 12 séries', 'une fois la semaine de nouveau allégée');

    where.current = `Réglage · séance · ${vp.width}`;
    await row(/^Pull A, Mercredi 2 décembre/).click();
    for (const t of ['Mercredi 2 décembre', '07:00', 'Tractions', '4 × 10 à 40 kg', 'Ajouter un exercice', 'Supprimer la séance', /^Semaine allégée : une série/]) await has(t, 'de la séance');
    await yellow(0);
    await shot('seance');
    await row(/^Rowing barre, /).click();
    for (const t of [/^Dernière fois : /, 'Séries', 'Répétitions', 'Charge (kg)', 'Repos', 'Retirer l’exercice']) await has(t, 'de l’exercice déplié');
    await btn(page, 'Charge (kg) plus').click();
    await has('4 × 10 à 42,5 kg', 'après « + »');
    await yellow(1);
    // Clavier : valeur tapée, valeur impossible remise en quittant le champ.
    await value(page, 'Répétitions').fill('12');
    await has('4 × 12 à 42,5 kg', 'après une valeur tapée');
    await value(page, 'Séries').fill('0');
    await value(page, 'Repos').click();
    if ((await value(page, 'Séries').inputValue()) !== '4') report(where.current, 'saisie impossible', `« ${await value(page, 'Séries').inputValue()} » séries gardées`);
    await value(page, 'Note pour Rowing barre').fill('Coudes serrés');
    await shot('exercice');
    await btn(page, 'Enregistrer').click();
    for (const t of ['Tu changes quoi ?', '3 séances', 'mer. 2 déc.', '2 séances réglées à part ne changent pas.']) await has(t, 'de la question');
    await shot('question');
    await btn(page, 'Toutes les Pull A à venir, 3 séances').click();
    await has('4 × 12 à 42,5 kg', 'une fois enregistrée');
    await btn(page, 'Enregistré').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'écran quitté', 'enregistrer ne laisse pas sur la séance'));
    await yellow(0);
    await btn(page, 'Retour').click();
    await has('Semaine 4 sur 4', 'après l’enregistrement');
    for (const [day, w] of [['Mercredi 25 novembre', 3], ['Samedi 28 novembre', 3]]) {
      while (!(await page.getByText(`Semaine ${w} sur 4`).filter({ visible: true }).count())) await btn(page, 'Semaine précédente').click();
      await row(new RegExp(`^Pull A, ${day}`)).click();
      await has('4 × 12 à 42,5 kg', `de la Pull A du ${day}`);
      await btn(page, 'Retour').click();
      await has('Semaine 3 sur 4', 'au retour');
    }
    await btn(page, 'Semaine suivante').click();
    for (const day of ['Dimanche 6 décembre', 'Vendredi 4 décembre']) {
      await row(new RegExp(`^Pull A.*${day} à 18:00`)).click();
      await has('4 × 10 à 40 kg', `de la séance à part du ${day}`);
      await btn(page, 'Retour').click();
      await has('Semaine 4 sur 4', 'au retour');
    }

    where.current = `Réglage · ajouter · ${vp.width}`;
    await row(/^Pull A, Mercredi 2 décembre/).click();
    await btn(page, 'Ajouter un exercice').click();
    for (const t of ['Pull', 'Choisis dans l’ordre, règle ensuite.', 'déjà dans la séance']) await has(t, 'de l’ajout');
    await row(/^Tirage vertical, /).click();
    await has('6', 'devant le premier choix (cinq exercices déjà là)');
    const search = page.getByLabel('Chercher ou créer un exercice').filter({ visible: true });
    await search.fill('squat');
    await none(/^Créer/, 'alors que Squat existe');
    await row(/^Squat, /).click();
    await has('7', 'devant l’exercice d’un autre type');
    await search.fill('écarté-poulie');
    await shot('creer');
    await row(/^Créer « Écarté-poulie »$/).click();
    await has('8', 'devant l’exercice créé');
    await shot('ajouter');
    await btn(page, 'Ajouter 3 exercices').click();
    for (const t of ['Reps', 'Durée', 'Distance', '3 × 10']) await has(t, 'de l’exercice créé, déplié');
    await page.getByRole('tab', { name: 'Durée' }).filter({ visible: true }).click();
    await has('3 × 45 s', 'une fois compté en durée');
    await shot('cree');
    await btn(page, 'Retirer l’exercice').click();
    await none('Écarté-poulie', 'après « Retirer l’exercice »');

    where.current = `Réglage · glisser · ${vp.width}`;
    const order = () => page.getByLabel(/^Déplacer /).filter({ visible: true }).evaluateAll((l) => l.map((x) => x.getAttribute('aria-label').slice(9)));
    await page.getByLabel('Déplacer Tractions').filter({ visible: true }).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const grip = await page.getByLabel('Déplacer Tractions').filter({ visible: true }).boundingBox();
    const next = await page.getByLabel('Déplacer Curl').filter({ visible: true }).boundingBox();
    if (grip.width < 44 || grip.height < 44) report(where.current, 'poignée trop petite', `${Math.round(grip.width)} × ${Math.round(grip.height)}`);
    const x = grip.x + grip.width / 2;
    await page.mouse.move(x, grip.y + grip.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x, grip.y + grip.height / 2 + ((next.y - grip.y) * i) / 8);
    await page.waitForTimeout(100);
    await page.screenshot({ path: `${OUT}/reglage-glisser-${vp.width}.png` });
    await page.mouse.up();
    await page.waitForTimeout(300);
    if ((await order()).slice(0, 3).join() !== 'Rowing barre,Curl,Tractions') report(where.current, 'ordre', (await order()).join(', '));
    if (await page.getByRole('button', { expanded: true }).filter({ visible: true }).count()) report(where.current, 'toucher au relâcher', 'relâcher le glisser a déplié un exercice');

    where.current = `Réglage · abandonner · ${vp.width}`;
    await btn(page, 'Retour').click();
    await has(/^Abandonner les modifications\s\?$/, 'en quittant une séance changée');
    await shot('abandonner');
    await btn(page, 'Continuer').click();
    await has('Mercredi 2 décembre', 'après « Continuer »');
    await page.waitForTimeout(500);
    await btn(page, 'Enregistrer').click();
    await btn(page, 'Juste celle-ci').click();
    await btn(page, 'Enregistré').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'écran quitté', 'enregistrer ne laisse pas sur la séance'));
    await yellow(0);
    await btn(page, 'Retour').click();
    await has('Semaine 4 sur 4', 'après l’enregistrement');
    await has(/^7 exercices, \d+ séries, modifiée$/, 'de la séance réglée seule');
    await row(/^Pull B, Vendredi 4 décembre/).click();
    await btn(page, 'Ajouter un exercice').click();
    await row(/^Tractions, /).click();
    await btn(page, 'Retour').click();
    await btn(page, 'Abandonner').click();
    await has('Vendredi 4 décembre', 'après l’abandon de l’ajout');
    await yellow(0);

    // Supprimée depuis son écran : la semaine la retire, « Annuler » la remet.
    where.current = `Réglage · supprimer · ${vp.width}`;
    await btn(page, 'Supprimer la séance').click();
    await has('Supprimé', 'après la suppression');
    if (await row(/^Pull B, Vendredi 4 décembre/).count()) report(where.current, 'séance gardée', 'la séance supprimée est encore dans la semaine');
    await shot('supprimer');
    await btn(page, 'Annuler : Supprimé').click();
    await row(/^Pull B, Vendredi 4 décembre/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'annulation', '« Annuler » ne remet pas la séance'));

    where.current = `Réglage · séances passées · ${vp.width}`;
    await btn(page, 'Semaine précédente').click();
    await row(/^Jambes, .*pas faite$/).click();
    await has('Faire maintenant', 'd’une séance ratée');
    await shot('ratee');
    await btn(page, 'Déplacer : Jambes').click();
    await page.getByLabel('Activité', { exact: true }).or(row(/^Enregistrer/)).filter({ visible: true }).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'fiche absente', '« Déplacer » n’ouvre pas la fiche'));
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/reglage-deplacer-${vp.width}.png` });
    await context.close();
  });

  const links = (async () => {
    const { context, page, where, has, none, row, shot, yellow } = await open(VIEWPORTS.telephone, 'Réglage · depuis Aujourd’hui');
    await page.goto(`${BASE}/`);
    await row(/^Pull A, .*Ouvrir$/).first().click({ timeout: 60_000 });
    // Sans fiche : son écran s'ouvre directement, « Commencer » en bas le jour même.
    // Attendre l'adresse : « Mercredi 25 novembre » est déjà écrit dans Aujourd'hui, et l'adresse lue trop tôt était vide.
    await page.waitForURL(/programme-seance\?.*slot=/, { timeout: 15_000 });
    await has('Mercredi 25 novembre', 'depuis Aujourd’hui');
    const sessionUrl = page.url();
    // Touchée dans le widget : le même écran, et le retour ramène à Aujourd'hui.
    await page.goto(`${BASE}/?w=1&t=1&day=2026-11-25&block=${new URL(sessionUrl).searchParams.get('slot')}`);
    await btn(page, 'Commencer la séance').waitFor({ timeout: 30_000 }).catch(() => report(where.current, 'widget', 'la séance touchée dans le widget ne s’ouvre pas'));
    await btn(page, 'Retour').click();
    await row(/^Pull A, .*Ouvrir$/).first().click({ timeout: 15_000 });
    await btn(page, 'Commencer la séance').waitFor({ timeout: 15_000 }); // sinon les vérifications suivantes liraient encore Aujourd'hui
    await none(/modèle/i, 'dans l’écran d’une séance');
    await none('Modifier le bloc', 'l’ancienne fiche ne s’ouvre plus');
    await yellow(1);
    await shot('commencer');
    await row(/^Curl, /).click();
    await btn(page, 'Repos plus').click();
    await none('Commencer la séance', 'tant qu’un changement n’est pas enregistré');
    await btn(page, 'Enregistrer').click();
    await btn(page, 'Juste celle-ci').click();
    // Un second toucher juste après ne lance pas la séance.
    await btn(page, 'Enregistré').click({ force: true, timeout: 10_000 }).catch(() => report(where.current, 'enregistré absent', '« Enregistré » ne s’affiche pas'));
    await none('Valider la série', 'après un second toucher sur « Enregistrer »');
    await btn(page, 'Commencer la séance').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'commencer absent', '« Commencer la séance » ne revient pas après l’enregistrement'));
    // Lancée d'ici, la quitter ramène à Aujourd'hui, pas à la préparation.
    await btn(page, 'Commencer la séance').click();
    await btn(page, 'Valider la série').waitFor({ timeout: 15_000 });
    await page.goBack();
    await row(/^Pull A, .*Ouvrir$/).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'retour', 'quitter la séance ne ramène pas à Aujourd’hui'));
    where.current = 'Réglage · séance en cours';
    await page.goto(`${BASE}/`);
    await row(/^Pull A, .*Ouvrir$/).first().click({ timeout: 60_000 });
    await btn(page, 'Commencer la séance').click();
    await btn(page, 'Valider la série').click({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await row(/^(Menu|Plus|Options)/).last().click();
    await btn(page, 'Modifier la séance').click();
    await has('Mercredi 25 novembre', 'depuis la séance en cours');
    await none('Supprimer la séance', 'pendant la séance');
    await row(/^Curl, /).click();
    await btn(page, 'Séries plus').click();
    await btn(page, 'Enregistrer').click();
    await has('3 séances', 'depuis la séance en cours (celle-ci comprise)');
    await shot('en-cours');
    await btn(page, 'Juste celle-ci').click();
    await row(/^Corriger la série 1/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'écran absent', 'la séance en cours ne revient pas'));

    // Déjà notée : supprimer sa séance demande quoi faire des séries.
    where.current = 'Réglage · supprimer une séance notée';
    await page.goto(`${BASE}/`);
    await row(/^Pull A, .*Ouvrir$/).first().click({ timeout: 60_000 });
    // Reprise en plein repos, ou sur la série suivante : c'est l'écran de la séance dans les deux cas.
    await page.waitForURL(/\/seance\?slot=/, { timeout: 15_000 }).catch(() => report(where.current, 'reprise', `une séance commencée ne se rouvre pas directement (${page.url()})`));
    await btn(page, 'Passer le repos').or(btn(page, 'Valider la série')).first().waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'reprise', 'écran de la séance absent'));
    await page.goto(sessionUrl);
    await btn(page, 'Supprimer la séance').click();
    for (const t of ['Séance déjà notée', 'Garder les séries', 'Supprimer aussi les séries']) await has(t, 'd’une séance déjà notée');
    await shot('notee');
    await context.close();
  })();

  // Lot 57b : jour et heure sur place, puis une charge préparée retrouvée à la salle.
  const moves = [VIEWPORTS.telephone, VIEWPORTS.petit].map(async (vp) => {
    const { context, page, where, has, none, row, shot, week, yellow } = await open(vp, `Réglage · jour · ${vp.width}`);
    await week();
    await row(/^Pull A, Samedi 28 novembre/).click();
    const when = row(/^Samedi 28 novembre, 18:00$/);
    await when.click();
    for (const t of ['Lun.', 'Dim.', '28', 'Heure']) await has(t, 'du jour et de l’heure');
    for (const [day, off] of [['Lundi 23 novembre', true], ['Mardi 24 novembre', true], ['Mercredi 25 novembre', false], ['Dimanche 29 novembre', false]])
      if ((await btn(page, day).isDisabled()) !== off) report(where.current, 'jour proposé', `« ${day} » ${off ? 'proposé alors qu’il est passé' : 'pas proposé'}`);
    await yellow(0);
    await shot('jour');
    await btn(page, 'Vendredi 27 novembre').click();
    await has(/^Ce jour-là, tu as déjà /, 'd’un jour déjà pris');
    await has('Déplacer à vendredi', 'une fois le jour choisi');
    await yellow(1);
    await shot('jour-pris');
    await btn(page, 'Dimanche 29 novembre').click();
    await has('Rien d’autre ce jour-là.', 'd’un jour libre');
    // Retour du jour d'origine : plus rien à enregistrer.
    await btn(page, 'Samedi 28 novembre').click();
    await yellow(0);
    await btn(page, 'Dimanche 29 novembre').click();
    await btn(page, 'Déplacer à dimanche').click();
    await btn(page, 'Enregistré').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'écran quitté', 'enregistrer ne laisse pas sur la séance'));
    await yellow(0);
    await btn(page, 'Retour').click();
    await has('Semaine 3 sur 4', 'après « Déplacer » (sans question)');
    await none('Tu changes quoi ?', 'pour un simple changement de jour');
    await row(/^Pull A, Dimanche 29 novembre à 18:00$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance non déplacée', 'Pull A absente du dimanche 29'));
    if (await row(/^Pull A, Samedi 28 novembre/).count()) report(where.current, 'séance en double', 'Pull A est restée le samedi 28');

    where.current = `Réglage · heure · ${vp.width}`;
    await row(/^Pull A, Mercredi 25 novembre à 07:00$/).click();
    await row(/^Mercredi 25 novembre, 07:00$/).click();
    await btn(page, 'Heure : 07:00').click();
    await btn(page, 'Heure, heure 08').click();
    await row(/^Mercredi 25 novembre, 08:00$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'heure', 'la ligne du jour ne suit pas la roue'));
    await shot('heure');
    await btn(page, 'Enregistrer').click();
    // La Pull A du dimanche est à 18:00 : elle garde son heure, et c'est dit.
    for (const t of ['2 séances', /1 séance à une autre heure garde la sienne\./]) await has(t, 'de la question');
    await shot('heure-question');
    await btn(page, 'Toutes les Pull A à venir, 2 séances').click();
    await btn(page, 'Enregistré').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'écran quitté', 'enregistrer ne laisse pas sur la séance'));
    await yellow(0);
    await btn(page, 'Retour').click();
    await has('Semaine 3 sur 4', 'après l’enregistrement');
    for (const re of [/^Pull A, Mercredi 25 novembre à 08:00$/, /^Pull A, Dimanche 29 novembre à 18:00$/]) await row(re).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'heure', `${re} absent`));
    await none(/modifiée$/, 'pour un simple changement d’heure');
    await btn(page, 'Semaine suivante').click();
    await row(/^Pull A, Mercredi 2 décembre à 08:00$/).click();
    await row(/^Mercredi 2 décembre, 08:00$/).click();
    await btn(page, 'Heure : 08:00').click();
    await btn(page, 'Sans heure').click();
    await row(/^Mercredi 2 décembre, sans heure$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'heure', '« Sans heure » ne retire pas l’heure'));
    await btn(page, 'Heure : sans heure').click();
    await btn(page, /^Heure : \d\d:\d\d$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'heure', 'une séance sans heure ne reçoit pas d’heure proposée'));
    await btn(page, 'Sans heure').click();
    await btn(page, 'Retour').click();
    await btn(page, 'Abandonner').click();
    await row(/^Pull A, Mercredi 2 décembre à 08:00$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'abandon', 'l’heure abandonnée a été enregistrée'));

    where.current = `Réglage · charge préparée · ${vp.width}`;
    await btn(page, 'Semaine précédente').click();
    await row(/^Pull A, Mercredi 25 novembre/).click();
    await row(/^Tractions, /).click();
    await value(page, 'Charge (kg)').fill('62,5');
    await btn(page, 'Enregistrer').click();
    await btn(page, 'Juste celle-ci').click();
    await btn(page, 'Enregistré').waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'écran quitté', 'enregistrer ne laisse pas sur la séance'));
    await yellow(0);
    await btn(page, 'Retour').click();
    await has('Semaine 3 sur 4', 'après l’enregistrement');
    await page.goto(`${BASE}/`);
    await row(/^Pull A, .*Ouvrir$/).first().click({ timeout: 60_000 });
    await btn(page, 'Commencer la séance').click();
    const load = async (kg, what) => numberIs(page, where, 'Kilos', kg, what);
    await load('62,5', 'à la salle (préparée la veille)');
    await has(/^Dernière fois : /, 'sous la charge préparée');
    await shot('salle');
    await btn(page, 'Valider la série').click();
    await page.waitForTimeout(800);
    // Changée pendant la séance : la série suivante la prend.
    await row(/^(Menu|Plus|Options)/).last().click();
    await btn(page, 'Modifier la séance').click();
    await has('Mercredi 25 novembre', 'depuis la séance en cours');
    if (await row(/^Mercredi 25 novembre, /).count()) report(where.current, 'jour réglable', 'le jour d’une séance commencée se règle encore');
    await row(/^Tractions, /).click();
    await value(page, 'Charge (kg)').fill('65');
    await btn(page, 'Enregistrer').click();
    await btn(page, 'Juste celle-ci').click();
    await btn(page, 'Passer le repos').click();
    await load('65', 'après un changement pendant la séance');

    // Une séance d'un autre jour, faite aujourd'hui : elle change de jour avant de commencer.
    where.current = `Réglage · faire maintenant · ${vp.width}`;
    await week();
    await row(/^Pull A, Dimanche 29 novembre/).click();
    await btn(page, 'Faire maintenant').waitFor({ timeout: 15_000 }); // l'écran de la séance est bien affiché
    await none('Commencer la séance', 'd’une séance d’un autre jour');
    await btn(page, 'Faire maintenant').click();
    await btn(page, 'Valider la série').waitFor({ timeout: 15_000 }).catch(() => report(where.current, 'séance absente', '« Faire maintenant » n’ouvre pas la séance'));
    await week();
    await row(/^Pull A, Mercredi 25 novembre à 18:00/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'jour', 'la séance n’est pas passée à aujourd’hui'));
    if (await row(/^Pull A, Dimanche 29 novembre/).count()) report(where.current, 'séance en double', 'Pull A est restée le dimanche 29');
    await context.close();
  });

  await together([...sizes, links, ...moves]);
}

/** Lot 57c : créer un programme (de zéro sans rien taper, ou d'après le dernier) et ajouter une séance un jour vide. */
async function nouveauPass(browser) {
  const open = async (vp, name, seed, at = '2026-11-25T08:00:00') => {
    const where = { current: `Nouveau · ${name} · ${vp.width}` };
    const context = await browser.newContext({ viewport: vp, locale: 'fr-FR', timezoneId: 'Europe/Paris', colorScheme: 'dark' });
    const page = await context.newPage();
    watchConsole(page, where);
    await page.clock.setFixedTime(new Date(at));
    await page.goto(`${BASE}/?seed=${seed}`);
    await waitReady(page);
    const seen = (t) => page.getByText(t, { exact: typeof t === 'string' }).filter({ visible: true });
    const has = (t, what) => seen(t).first().waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'texte absent', `« ${t} » absent ${what}`));
    const none = async (t, what) => (await seen(t).count()) && report(where.current, 'texte en trop', `« ${t} » affiché ${what}`);
    const row = (re) => page.getByRole('button', { name: re }).filter({ visible: true });
    const tap = (re) => (typeof re === 'string' ? btn(page, re) : row(re).first()).click({ timeout: 15_000 });
    const shot = async (file) => {
      await page.waitForTimeout(500); // panneau ou écran posé
      await check(page, where.current);
      await page.screenshot({ path: `${OUT}/nouveau-${file}-${vp.width}.png` });
    };
    const yellow = async (n) => {
      const got = await yellowCountOnce(page, n);
      if (got !== n) report(where.current, 'boutons jaunes', `${got} bouton(s) jaune(s) (attendu : ${n})`);
    };
    const tab = async (link) => {
      await page.goto(`${BASE}/seances`);
      await row(link).first().click({ timeout: 60_000 });
    };
    return { context, page, where, has, none, row, tap, shot, yellow, tab, step: (s) => (where.current = `Nouveau · ${name} · ${s} · ${vp.width}`) };
  };
  const week = /^Programme, semaine 3 sur 4$/;

  const zero = async (vp) => {
    const o = await open(vp, 'de zéro', 'programme-regle');
    const { context, page, where, has, none, row, tap, shot, yellow, tab, step } = o;
    await tab(week);
    await tap('Options du programme');
    await has('Force', 'en titre du menu');
    await none('Prochain programme', 'sans programme à venir');
    await shot('menu');
    await tap('Nouveau programme');
    for (const t of ['Tu pars de quoi ?', 'Force, 4 semaines. Tes charges à jour', 'Importer un programme', 'Tu composes ta semaine']) await has(t, 'des trois départs');
    await yellow(0);
    await shot('depart');

    step('semaine vide');
    await tap('De zéro');
    await has('Touche un jour pour ajouter une séance.', 'd’une semaine vide');
    if (!(await btn(page, 'Continuer').isDisabled())) report(where.current, 'bouton', '« Continuer » actif sans séance');
    await yellow(0);
    await shot('vide');

    step('type');
    await tap('Lundi, ajouter une séance');
    for (const t of ['Lundi', 'Quel type de séance ?', 'Dos, biceps', 'Legs', 'Hybride', 'Cardio']) await has(t, 'des types');
    await none('Ou la même qu’un autre jour', 'pour la première séance');
    await shot('type');
    await tap('Pull, Dos, biceps');
    await tap(/^Tractions, /);
    await tap(/^Rowing barre, /);
    await has('Ajouter 2 exercices', 'une fois deux exercices choisis');
    await shot('choix');
    // Retour avec des choix : question, puis rien n'est perdu.
    await tap('Retour');
    await has('Abandonner cette séance\u00a0?', 'en quittant des choix');
    await tap('Continuer');
    await tap('Ajouter 2 exercices');

    step('séance');
    for (const t of ['Pull A', 'Lundi', 'Tractions', 'Rowing barre', '18:00']) await (t === '18:00' ? row(/^Lundi : \d\d:\d\d$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'heure', 'heure proposée absente'))
      : has(t, 'de la séance composée'));
    await yellow(1);
    await shot('seance');
    await tap(/^Rowing barre, /);
    await has(/^Dernière fois : /, 'de l’exercice déplié');
    await tap('Charge (kg) plus');
    await shot('seance-reglage');
    await tap('Retour');
    await has('Abandonner les modifications\u00a0?', 'en quittant un réglage');
    await tap('Continuer');
    await tap('Ajouter à lundi');
    await has('1 séance', 'après la première séance');

    step('la même, hybride, cardio');
    await tap('Jeudi, ajouter une séance');
    await has('Ou la même qu’un autre jour', 'une fois une séance posée');
    await shot('type-meme');
    await tap('Reprendre Pull A');
    await has('2 séances', 'après « la même »');
    await tap('Mardi, ajouter une séance');
    await tap('Hybride, Un peu de tout');
    await has('Hybride', 'en titre de la liste');
    await tap(/^Tractions, /);
    await page.getByRole('tab', { name: 'Push' }).filter({ visible: true }).click();
    await tap(/^Dips, /);
    await row(/^Dips, .*numéro 2$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'numéro', 'la numérotation ne continue pas d’un type à l’autre'));
    await shot('hybride');
    await tap('Ajouter 2 exercices');
    await tap('Ajouter à mardi');
    await tap('Samedi, ajouter une séance');
    await tap('Pull, Dos, biceps');
    await tap(/^Curl, /);
    await tap('Ajouter 1 exercice');
    await has('Pull B', 'd’une deuxième séance Pull (Pull A est pris)');
    await tap('Ajouter à samedi');
    await has('4 séances', 'd’une semaine composée');
    await yellow(1);
    await shot('semaine');

    step('modifier, supprimer');
    await tap(/^Pull A, Jeudi/);
    await has('Lundi et jeudi', 'd’une séance posée deux jours');
    await yellow(0);
    await tap(/^Lundi et jeudi : /);
    await tap('Lundi et jeudi, heure 19');
    await tap('Enregistrer');
    for (const re of [/^Pull A, Lundi à 19:/, /^Pull A, Jeudi à 19:/]) await row(re).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'heure', `${re} absent`));
    await tap(/^Pull B, Samedi/);
    await tap('Supprimer la séance');
    await has('3 séances', 'après « Supprimer »');
    await shot('supprimee');
    await tap('Annuler : Pull B supprimée');
    await has('4 séances', 'après « Annuler »');
    await tap('Retour');
    await has('Abandonner ce programme\u00a0?', 'en quittant en pleine création');
    await shot('abandon');
    await tap('Continuer');
    await has('4 séances', 'après « Continuer »');

    step('début');
    await page.waitForTimeout(500);
    await tap('Continuer');
    for (const t of ['Tu commences quand ?', 'lun. 7 déc.', '4 semaines', 'Du lundi 7 décembre au dimanche 3 janvier', 'Créer 16 séances']) await has(t, 'du panneau');
    await none(/se chevauchent/, 'au lundi qui suit la fin du programme');
    await shot('debut');
    await tap('Début moins');
    await has('Force finit le 6 décembre\u00a0: les deux programmes se chevauchent.', 'si on commence plus tôt');
    if (!(await btn(page, 'Début moins').isDisabled())) report(where.current, 'début passé', 'un lundi déjà passé est proposé');
    await shot('debut-chevauche');
    await tap('Début plus');
    await tap('Pendant plus');
    await has('Créer 20 séances', 'pour 5 semaines');
    await tap('Créer 20 séances');

    step('créé');
    await has('Semaine 1 sur 5', 'une fois créé');
    await has(/^7 – 13 déc\., 4 séances$/, 'une fois créé');
    await row(/^Pull A, Lundi 7 décembre à 19:/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance absente', 'Pull A du lundi absente'));
    await shot('cree');
    await tap('Retour');
    await has('Semaine 3 sur 4', 'en revenant au programme en cours');
    await tap('Options du programme');
    await tap('Prochain programme');
    await has(/^7 – 13 déc\./, 'par « Prochain programme »');
    await tap('Options du programme');
    await has('Programme du 7 décembre', 'nom donné par Aube');
    await context.close();
  };

  // Le dernier programme repris tel quel : ni la semaine 4 (allégée), ni la variante ne comptent.
  const last = async (vp) => {
    const { context, page, where, has, none, row, tap, shot, tab, step } = await open(vp, 'le dernier', 'programme');
    await tab(week);
    await tap('Options du programme');
    await tap('Nouveau programme');
    await tap('Mon dernier programme');
    await has('6 séances', 'de la semaine reprise');
    await row(/^Sortie longue et renforcement, Samedi à 10:00$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance', 'samedi 10:00 absent'));
    await shot('dernier');
    // Rien changé : le retour ne demande rien.
    await tap('Retour');
    await has('Tu pars de quoi ?', 'en revenant sans rien changer');
    await none('Abandonner', 'sans rien avoir changé');
    await tap('Mon dernier programme');
    await tap('Continuer');
    await tap('Créer 24 séances');
    await has(/^7 – 13 déc\., 6 séances$/, 'une fois créé');
    // Un seul onglet Séances : celui en cours reste devant.
    await page.goto(`${BASE}/seances`);
    await row(week).first().waitFor({ timeout: 60_000 }).catch(() => report(where.current, 'programme en cours', 'le programme en cours n’est plus dans l’onglet Séances'));
    step('importer');
    await tab(week);
    await tap('Options du programme');
    await tap('Nouveau programme');
    await tap('Importer un programme');
    const json = { version: 1, nom: 'Collé', semaines: 1, modeles: [{ id: 'a', nom: 'Push Z', exercices: [{ nom: 'Dips', mode: 'reps', series: 3, reps: 8 }] }], seances: [{ semaine: 1, jour: 'lundi', modele: 'a' }] };
    await page.getByLabel('Texte du programme').filter({ visible: true }).fill(JSON.stringify(json));
    await tap('Vérifier');
    await tap(/^Importer .*séance/);
    await has('Semaine 1 sur 1', 'une fois importé (la semaine du programme s’ouvre)');
    await context.close();
  };

  // « + » d'un jour vide : seulement aujourd'hui ou plus tard, avec la question du rattrapage.
  const add = async (vp) => {
    const { context, page, where, has, none, row, tap, shot, tab, step } = await open(vp, 'ajouter', 'programme-regle');
    await tab(week);
    const plus = row(/novembre, ajouter une séance$/);
    await plus.first().waitFor({ timeout: 15_000 });
    if ((await plus.count()) !== 1) report(where.current, 'jours vides', `${await plus.count()} « + » (attendu : dimanche seul)`);
    await tap('Dimanche 29 novembre, ajouter une séance');
    for (const t of ['Dimanche', 'Ou la même qu’un autre jour', 'Push A']) await has(t, 'du jour touché');
    await none(/·/, 'parmi les séances à reprendre (variante)');
    await shot('ajout-type');
    await tap('Pull, Dos, biceps');
    await tap(/^Curl, /);
    await tap('Ajouter 1 exercice');
    await has('Pull C', 'nom libre (Pull A et Pull B sont pris)');
    await shot('ajout-seance');
    await tap('Ajouter à dimanche');
    await row(/^Pull C, Dimanche 29 novembre à 07:00$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'séance absente', 'Pull C absente du dimanche'));
    await has('23 – 29 nov., 8 séances', 'après l’ajout');
    await tap('Semaine suivante');
    if (await row(/^Pull C, /).count()) report(where.current, 'séance en trop', 'Pull C ajoutée aussi la semaine suivante');

    step('rattraper');
    await tap('Semaine précédente');
    await tap(/^Pull C, /);
    await tap('Supprimer la séance');
    await tap('Dimanche 29 novembre, ajouter une séance');
    await tap('Reprendre Jambes');
    await has('Jambes d’hier n’est pas faite. Tu la rattrapes\u00a0?', 'avant d’ajouter');
    await shot('rattraper');
    await tap('Annuler');
    await has('Quel type de séance ?', 'après « Annuler »');
    await page.waitForTimeout(500);
    await tap('Reprendre Jambes');
    await tap('Oui, la rattraper');
    await row(/^Jambes, Dimanche 29 novembre à 07:00$/).waitFor({ timeout: 10_000 }).catch(() => report(where.current, 'non rattrapée', 'Jambes absente du dimanche'));
    if (await row(/^Jambes, Mardi 24/).count()) report(where.current, 'séance en double', 'Jambes est restée le mardi');
    await has('23 – 29 nov., 7 séances', 'une séance rattrapée n’en ajoute pas');
    await page.goto(`${BASE}/programme-ajout?plan=inconnu&jour=2026-11-29`);
    await has('Ce programme n’existe plus.', 'pour un programme inconnu');
    await check(page, where.current);
    await context.close();
  };

  // Sans aucun programme, puis à la fin d'un programme : « Voir la suite » une fois le suivant créé.
  const doors = async (vp) => {
    const a = await open(vp, 'sans programme', 'empty');
    await a.tab(/^Lancer un programme$/);
    await a.has('Tu pars de quoi ?', 'depuis « Lancer un programme »');
    await a.none('Mon dernier programme', 'sans aucun programme');
    await a.shot('sans-programme');
    // Aucun exercice connu : on en crée un, en l'écrivant.
    await a.tap('De zéro');
    await a.tap('Lundi, ajouter une séance');
    await a.tap('Cardio, Course, vélo, fractionné');
    await a.has('Aucun exercice de ce type. Écris un nom pour le créer.', 'sans aucun exercice');
    await a.page.getByLabel('Chercher ou créer un exercice').filter({ visible: true }).fill('vélo-élliptique');
    await a.tap('Créer « Vélo-élliptique »');
    await a.tap('Ajouter 1 exercice');
    await a.has('Cardio A', 'd’une séance de cardio');
    await a.tap('Ajouter à lundi');
    // Créé pour lundi, il est déjà proposé vendredi.
    await a.tap('Vendredi, ajouter une séance');
    await a.tap('Cardio, Course, vélo, fractionné');
    await a.row(/^Vélo-élliptique, /).waitFor({ timeout: 10_000 }).catch(() => report(a.where.current, 'exercice absent', 'un exercice créé pour lundi n’est pas proposé vendredi'));
    await a.context.close();
    const b = await open(vp, 'la suite', 'programme-fini');
    await b.tab(/^Choisir la suite$/);
    await b.tap('Mon dernier programme');
    await b.has('6 séances', 'du programme fini');
    await b.tap('Continuer');
    await b.has('lun. 30 nov.', 'lundi suivant, le programme est fini');
    await b.tap(/^Créer \d+ séances$/);
    await b.has('Semaine 1 sur 4', 'une fois créé');
    await b.page.goto(`${BASE}/seances`);
    await b.has('Voir la suite', 'une fois la suite créée');
    await b.page.waitForTimeout(1100);
    await b.shot('suite');
    await b.tap(/^Voir la suite, commence /);
    await b.has(/^30 nov\. – 6 déc\., 6 séances$/, 'par « Voir la suite »');
    await b.context.close();
  };
  const jobs = [];
  for (const vp of [VIEWPORTS.telephone, VIEWPORTS.petit])
    for (const [name, f] of Object.entries({ zero, last, add, doors })) jobs.push(f(vp).catch((e) => report(`Nouveau · ${name} · ${vp.width}`, 'arrêt', e.message.split('\n').slice(0, 4).join(' '))));
  await together(jobs);
}

// Navigateur en UTF-8 quelle que soit la machine : sans cela, Chrome remplace un nom de fichier accentué
// (« Prépa 10 km.xlsx ») par « download » et le contrôle de l'export donnerait une fausse alerte (vu au lot P2a).
const launch = async () => followDatabase(await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } }));

// Une fonction par partie ; l'ordre et les groupes sont dans tests/e2e/parties.mjs.
const RUN = {
  selftest: selfTest,
  empty: (browser) => visualPass(browser, 'empty'),
  extreme: (browser) => visualPass(browser, 'extreme'),
  lot5: lot5Pass,
  humeur: humeurPass,
  sport: sportPass,
  suivi: suiviPass,
  rampe: rampePass,
  sommeil: sommeilPass,
  semaine: semainePass,
  challenge: challengePass,
  etoiles: etoilesPass,
  partage: partagePass,
  liste: listePass,
  widget: widgetPass,
  instants: aujourdhuiPass,
  ciel: cielPass,
  checkin: checkInOubliePass,
  habitudes: habitudesPass,
  clavier: clavierPass,
  journal: journalPass,
  lendemain: lendemainPass,
  menu: menuPass,
  volt: voltPass,
  matin: matinPass,
  preparer: preparerPass,
  routine: routinePass,
  session: sessionPass,
  seances: seancesPass,
  programme: programmePass,
  reglage: reglagePass,
  nouveau: nouveauPass,
  rattraper: rattraperPass,
  bilan: bilanPass,
  relief: reliefPass,
  encours: enCoursPass,
  changer: changerPass,
  retex: retexPass,
  fin: finPass,
  annuler: annulerPass,
  gardes: gardesPass,
  reglages: reglagesPass,
  icones: iconesPass,
  secours: secoursPass,
  fiche: fichePass,
  retour: retourPass,
  pratique: pratiquePass,
  exercices: exercicesPass,
  modeles: modelesPass,
  semaines: semainesPass,
  libre: librePass,
  blocnotes: blocNotesPass,
  notesdujour: notesDuJourChecks,
  timed: (browser) => timedPass(browser, false),
  slow: (browser) => timedPass(browser, true),
};
const names = PARTS.map(([name]) => name);
if (names.join() !== Object.keys(RUN).join()) throw new Error('Les parties de visual.mjs et de parties.mjs ne sont pas les mêmes');

const [machine, machines] = (process.env.MACHINE ?? '1/1').split('/').map(Number);
const seconds = JSON.parse(readFileSync(new URL('./durees.json', import.meta.url), 'utf8'));
const mine = splitParts(selectParts(process.env.ONLY), machines, seconds)[machine - 1];
const { parts, issues } = await runParts(
  mine.map((name) => ({
    name,
    run: (browser, rep) => {
      sink = rep;
      return RUN[name](browser);
    },
  })),
  {
    launch,
    out: OUT,
    onEnd: (r) => {
      const last = r.parts.at(-1);
      console.log(`${last.name} : ${last.seconds} s, ${last.alerts} alerte(s)`);
      writeFileSync(`${OUT}/resultat.json`, JSON.stringify({ machine: String(machine), ...r }, null, 2));
    },
  },
);

const lines = issueLines(issues);
writeFileSync(`${OUT}/rapport.md`, `# Contrôle visuel\n\n${parts.length} partie(s), ${issues.length} alerte(s)\n\n${lines.join('\n')}\n`);
console.log(`${issues.length} alerte(s)`);
for (const l of lines) console.log(l); // rapport complet, jamais tronqué
process.exit(issues.length ? 1 : 0);
