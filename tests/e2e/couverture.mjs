// Carte « quelle partie du contrôle passe par quel morceau de l'appli » (lot 66b1), relevée pendant un contrôle complet
// (COUVERTURE=1). L'outil qui choisit quoi contrôler (lot 66b2) s'en sert : une partie qui n'a jamais exécuté un morceau
// modifié ne peut pas le voir changer. Le navigateur note lui-même les fonctions exécutées ; la carte du code source
// (dist/**/*.js.map, « npx expo export -p web --no-minify --source-maps ») les ramène à leurs noms : « src/logic/week.ts#weekPlan ».
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnyMap, LEAST_UPPER_BOUND, originalPositionFor } from '@jridgewell/trace-mapping';
import ts from 'typescript';

/** Suit toutes les pages du navigateur. `seen` reçoit « adresse du script » → débuts des fonctions exécutées. */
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
      await cdp.send('Profiler.startPreciseCoverage', { callCount: false, detailed: false });
      takers.set(page, async () => {
        const { result } = await cdp.send('Profiler.takePreciseCoverage');
        for (const { url, functions } of result) {
          const path = /^https?:\/\/[^/]+(\/_expo\/.+\.js)$/.exec(url)?.[1];
          if (!path) continue;
          if (!seen.has(path)) seen.set(path, new Set());
          for (const f of functions) if (f.ranges[0].count) seen.get(path).add(f.ranges[0].startOffset);
        }
      });
      // Changer d'adresse efface ce que le navigateur a noté : on le relève juste avant.
      for (const leave of ['goto', 'reload', 'close']) {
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

/** Les morceaux d'un fichier (fonctions, constantes, types… au premier niveau) : nom, début, fin. */
export function declarations(path, text) {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  return file.statements.flatMap((node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return [];
    const names = ts.isVariableStatement(node)
      ? node.declarationList.declarations.map((d) => d.name.getText(file))
      : [node.name?.text ?? (ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword) ? 'default' : '(hors fonction)')];
    return names.map((name) => ({ name, node, start: node.getStart(file), end: node.end }));
  });
}

/** Ramène ce qui a été relevé aux noms des morceaux de `src/`. `dist` : la version web qui a tourné. */
export function namesOf(seen, dist = 'dist', root = process.cwd()) {
  const found = new Set();
  const files = new Map();
  const sourceOf = (source) => {
    const path = /(?:^|\/)(src\/.+)$/.exec(source.replace(root, ''))?.[1];
    if (!path || source.includes('node_modules') || !existsSync(join(root, path))) return null;
    if (!files.has(path)) {
      const text = readFileSync(join(root, path), 'utf8');
      files.set(path, { path, lines: lineStarts(text), parts: declarations(path, text) });
    }
    return files.get(path);
  };
  for (const [script, offsets] of seen) {
    const [code, mapFile] = [join(dist, script), join(dist, `${script}.map`)];
    if (!existsSync(mapFile)) continue; // base de données et outils extérieurs : pas du code de l'appli
    const map = mapOf(mapFile);
    const lines = startsOf(code);
    for (const offset of offsets) {
      const at = position(lines, offset);
      let from = originalPositionFor(map, at);
      if (!from.source) from = originalPositionFor(map, { ...at, bias: LEAST_UPPER_BOUND });
      const file = from.source && sourceOf(from.source);
      if (!file) continue;
      const here = file.lines[from.line - 1] + from.column;
      for (const p of file.parts) if (here >= p.start && here < p.end) found.add(`${file.path}#${p.name}`);
    }
  }
  return [...found].sort();
}

const maps = new Map();
const mapOf = (file) => maps.get(file) ?? maps.set(file, new AnyMap(readFileSync(file, 'utf8'))).get(file);
const starts = new Map();
const startsOf = (file) => starts.get(file) ?? starts.set(file, lineStarts(readFileSync(file, 'utf8'))).get(file);

function lineStarts(text) {
  const list = [0];
  for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) list.push(i + 1);
  return list;
}

/** Ligne (dès 1) et colonne (dès 0) d'un endroit du texte. */
function position(lines, offset) {
  let [low, high] = [0, lines.length - 1];
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (lines[mid] <= offset) low = mid;
    else high = mid - 1;
  }
  return { line: low + 1, column: offset - lines[low] };
}
