// Carte « quelle partie du contrôle passe par quel morceau de l'appli » (lots 66b1 et 66b2), relevée pendant le contrôle
// (COUVERTURE=1). scripts/choix.mjs s'en sert : une partie qui n'a jamais exécuté un morceau modifié ne peut pas le voir
// changer. Le navigateur note lui-même ce qu'il exécute ; la carte du code source (dist/**/*.js.map, « npx expo export
// -p web --no-minify --source-maps ») ramène aux zones du code écrit : « src/logic/week.ts#weekPlan~2 » est la zone n° 2
// de weekPlan. Une zone : le corps d'une fonction, ou ce qui dépend d'une condition (« ceci ne s'affiche que si… »).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnyMap, eachMapping } from '@jridgewell/trace-mapping';
import ts from 'typescript';

/** Suit toutes les pages du navigateur. `seen` reçoit « adresse du script » → pour chaque caractère, exécuté (1) ou non. */
export function recordCoverage(browser, seen) {
  const takers = new Map();
  const drain = (page) => takers.get(page)?.();
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const context = await newContext(...args);
    const newPage = context.newPage.bind(context);
    context.newPage = async () => {
      const page = await newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
      takers.set(page, async () => {
        const { result } = await cdp.send('Profiler.takePreciseCoverage');
        for (const { url, functions } of result) {
          const path = /^https?:\/\/[^/]+(\/_expo\/.+\.js)$/.exec(url)?.[1];
          if (path) seen.set(path, addRanges(seen.get(path), functions.flatMap((f) => f.ranges)));
        }
      });
      // Changer d'adresse efface ce que le navigateur a noté : on le relève juste avant.
      for (const leave of ['goto', 'reload', 'goBack', 'close']) {
        const go = page[leave].bind(page);
        page[leave] = async (...to) => {
          await drain(page);
          if (leave === 'close') takers.delete(page);
          return go(...to);
        };
      }
      return page;
    };
    const close = context.close.bind(context);
    context.close = async () => {
      for (const page of context.pages()) if (!page.isClosed()) await drain(page);
      return close();
    };
    return context;
  };
  const close = browser.close.bind(browser);
  browser.close = async () => {
    for (const page of browser.contexts().flatMap((c) => c.pages())) await drain(page)?.catch(() => {}); // page plantée : déjà une alerte
    return close();
  };
  return browser;
}

/** Ajoute un relevé : la zone la plus précise l'emporte (une fonction jamais lancée dans un code qui, lui, a tourné). */
export function addRanges(before, ranges) {
  const length = ranges.reduce((max, r) => Math.max(max, r.endOffset), before?.length ?? 0);
  const now = new Uint8Array(length);
  for (const r of [...ranges].sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset)) now.fill(r.count ? 1 : 0, r.startOffset, r.endOffset);
  before?.forEach((x, i) => x && (now[i] = 1));
  return now;
}

/** Les morceaux d'un fichier (fonctions, constantes, types… au premier niveau) : nom, début, fin. */
export function declarations(path, text, file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)) {
  return file.statements.flatMap((node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return [];
    const names = ts.isVariableStatement(node)
      ? node.declarationList.declarations.map((d) => d.name.getText(file))
      : [node.name?.text ?? (ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) ? 'default' : '(hors fonction)')];
    return names.map((name) => ({ name, node, start: node.getStart(file), end: node.end }));
  });
}

/** Zones d'un morceau, dans l'ordre du texte : `start`, `end`, et le numéro de la zone qui l'entoure (-1 : aucune). */
export function zones(top) {
  const list = [];
  const visit = (node, parent) => {
    ts.forEachChild(node, (child) => {
      const mine = opensZone(node, child) ? list.push({ node: child, start: child.getStart(), end: child.end, parent }) - 1 : parent;
      visit(child, mine);
    });
  };
  visit(top, -1);
  return list;
}

const LOGIC = [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken];
function opensZone(node, child) {
  if (ts.isFunctionLike(node)) return child === node.body;
  if (ts.isConditionalExpression(node)) return child === node.whenTrue || child === node.whenFalse;
  if (ts.isIfStatement(node)) return child === node.thenStatement || child === node.elseStatement;
  return ts.isBinaryExpression(node) && LOGIC.includes(node.operatorToken.kind) && child === node.right;
}

/** La zone la plus précise à cet endroit ; -1 : aucune. (Une zone vient toujours après celle qui l'entoure.) */
export const zoneAt = (list, position) => list.findLastIndex((z) => position >= z.start && position < z.end);

/** Ramène ce qui a été relevé aux zones de `src/`. `dist` : la version web qui a tourné. */
export function namesOf(seen, dist = 'dist', root = process.cwd()) {
  const found = new Set();
  for (const [script, ran] of seen) {
    const at = placesOf(join(dist, script), root);
    for (const { offset, chain } of at.places) if (ran[offset]) for (const id of chain) found.add(id);
    // Zone sans aucune trace dans le code fabriqué : dans le doute, exécutée dès que celle qui l'entoure l'est.
    for (const { id, around } of at.lost) if (!around || found.has(around)) found.add(id);
  }
  return pack(found);
}

/** Zones exécutées, serrées pour tenir en peu de place : { « fichier#morceau » : « 0-4,7 » }. */
export function pack(ids) {
  const by = new Map();
  for (const id of ids) {
    const [piece, n] = id.split('~');
    by.set(piece, [...(by.get(piece) ?? []), Number(n)]);
  }
  const row = (list) => {
    const runs = [];
    for (const n of list.sort((a, b) => a - b)) {
      if (runs.at(-1)?.[1] === n - 1) runs.at(-1)[1] = n;
      else runs.push([n, n]);
    }
    return runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(',');
  };
  return Object.fromEntries([...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([piece, list]) => [piece, row(list)]));
}
export const unpack = (packed) =>
  Object.entries(packed).flatMap(([piece, row]) =>
    row.split(',').flatMap((run) => {
      const [a, b = a] = run.split('-').map(Number);
      return Array.from({ length: b - a + 1 }, (_, i) => `${piece}~${a + i}`);
    }),
  );

/** Pour un script : chaque endroit qui vient de `src/`, avec les zones qui l'entourent ; lu une seule fois. */
const scripts = new Map();
function placesOf(code, root) {
  if (scripts.has(code)) return scripts.get(code);
  const result = { places: [], lost: [] };
  scripts.set(code, result);
  if (!existsSync(`${code}.map`)) return result; // base de données et outils extérieurs : pas du code de l'appli
  const lines = lineStarts(readFileSync(code, 'utf8'));
  const files = new Map();
  const fileOf = (source) => {
    if (files.has(source)) return files.get(source);
    const path = /(?:^|\/)(src\/.+)$/.exec(source.replace(root, ''))?.[1];
    let file = null;
    if (path && !source.includes('node_modules') && existsSync(join(root, path))) {
      const text = readFileSync(join(root, path), 'utf8');
      const all = declarations(path, text).flatMap(({ name, node }) => {
        const list = zones(node);
        return list.map((z, i) => ({ ...z, id: `${path}#${name}~${i}`, around: z.parent < 0 ? null : `${path}#${name}~${z.parent}` }));
      });
      file = { lines: lineStarts(text), all, known: new Set() };
    }
    files.set(source, file);
    return file;
  };
  eachMapping(new AnyMap(readFileSync(`${code}.map`, 'utf8')), (m) => {
    const file = m.source && fileOf(m.source);
    if (!file) return;
    const here = file.lines[m.originalLine - 1] + m.originalColumn;
    const chain = file.all.filter((z) => here >= z.start && here < z.end).map((z) => z.id);
    for (const id of chain) file.known.add(id);
    if (chain.length) result.places.push({ offset: lines[m.generatedLine - 1] + m.generatedColumn, chain });
  });
  for (const file of files.values()) if (file) result.lost.push(...file.all.filter((z) => !file.known.has(z.id)));
  return result;
}

function lineStarts(text) {
  const list = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) list.push(i + 1);
  return list;
}
