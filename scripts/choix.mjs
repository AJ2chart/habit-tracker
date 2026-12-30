// Lot 66b2 : quoi contrôler avant de publier ? L'outil compare l'appli à une version déjà contrôlée et en déduit les
// parties du contrôle visuel à lancer, d'après la carte « partie → zones de l'appli exécutées » (tests/e2e/couverture.mjs).
// Principe : une partie qui n'a exécuté ni une zone modifiée, ni ce qui s'en sert, ne peut pas la voir changer.
// Dans le doute, contrôle complet. Calculs purs ici, vérifiés par tests/choix.test.mjs ; appelés par scripts/publication.mjs.
import { posix } from 'node:path';
import ts from 'typescript';
import { declarations, pack, unpack, zoneAt, zones } from '../tests/e2e/couverture.mjs';

/** L'effet du changement ne se suit pas : contrôle complet. */
export class Doubt extends Error {}

const OUTSIDE = '(hors fonction)';
const HOLE = '\u0001'; // place d'une zone dans le texte de celle qui l'entoure
const kindOf = (path) => (path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const parse = (path, text) => ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kindOf(path));

const initOf = (node, name) => (ts.isVariableStatement(node) ? node.declarationList.declarations.find((d) => d.name.getText() === name)?.initializer : undefined);

/** Numéro de la zone « corps » d'un morceau qui ne tourne que lorsqu'on l'appelle (fonction, composant) ; -1 sinon. */
function bodyZone(node, name, list) {
  let f = ts.isFunctionDeclaration(node) ? node : initOf(node, name);
  if (f && ts.isCallExpression(f) && /^(React\.)?(memo|forwardRef)$/.test(f.expression.getText())) f = f.arguments[0];
  return f?.body && ts.isFunctionLike(f) ? list.findIndex((z) => z.node === f.body) : -1;
}

// ——— Ce qui a changé dans un fichier ———

/** Ce que fait vraiment le fichier : sans types, ni commentaires, ni mise en page. */
function contentOf(path, text) {
  const js = ts.transpileModule(text, {
    fileName: path,
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve, removeComments: true },
  }).outputText;
  const file = parse(path, js);
  const imports = new Map();
  let fixed = ''; // imports sans nom et ré-exportations nommées : rares, comparés tels quels
  for (const s of file.statements) {
    if (ts.isImportDeclaration(s)) {
      const from = s.moduleSpecifier.text;
      const named = s.importClause?.namedBindings;
      if (!s.importClause) fixed += `import ${from};`;
      if (s.importClause?.name) imports.set(s.importClause.name.text, `${from}#default`);
      if (named && ts.isNamespaceImport(named)) imports.set(named.name.text, `${from}#*`);
      else for (const e of named?.elements ?? []) imports.set(e.name.text, `${from}#${(e.propertyName ?? e.name).text}`);
    } else if (ts.isExportDeclaration(s) && s.exportClause && s.exportClause.elements?.length !== 0) fixed += words(s);
  }
  const pieces = new Map();
  for (const { name, node } of declarations(path, js)) pieces.set(name, [...(pieces.get(name) ?? []), node]);
  return { imports, fixed, pieces };
}

/** Le texte mot par mot (un espace en plus ne compte pas), zones de `holes` exclues ; `renamed` : noms venus d'ailleurs. */
function words(node, holes = new Set(), renamed = new Set()) {
  if (holes.has(node)) return HOLE;
  if (ts.isJsxText(node)) return `${node.text.replace(/\s+/g, ' ')}\u0000`;
  const children = node.getChildren();
  if (children.length) return children.map((c) => words(c, holes, renamed)).join('');
  return `${node.getText()}${ts.isIdentifier(node) && renamed.has(node.text) ? '*' : ''}\u0000`;
}

/** `{ a: …, b: … }` ou `StyleSheet.create({ … })` : ses lignes ; null si ce n'est pas une simple liste. */
function entries(init) {
  let object = init && ts.isCallExpression(init) && init.expression.getText() === 'StyleSheet.create' ? init.arguments[0] : init;
  while (object && (ts.isAsExpression(object) || ts.isSatisfiesExpression(object))) object = object.expression;
  if (!object || !ts.isObjectLiteralExpression(object)) return null;
  return object.properties.every((p) => p.name && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))) ? object.properties : null;
}
const keysOf = (init, renamed) => {
  const list = entries(init);
  return list && new Map(list.map((p) => [p.name.text, words(p, undefined, renamed)]));
};

/** Nom de cet endroit d'un morceau : sa zone, sinon le morceau (« @clé » : cette seule ligne d'une liste). */
function placeIn(d, position) {
  const list = (d.zones ??= zones(d.node));
  const body = (d.body ??= bodyZone(d.node, d.name, list));
  const zone = Math.max(zoneAt(list, position), body);
  if (zone >= 0) return `${d.id}~${zone}`;
  const line = entries(initOf(d.node, d.name))?.find((p) => position >= p.getStart() && position < p.end);
  return line ? `${d.id}@${line.name.text}` : d.id;
}

const differ = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k));

/**
 * Entre deux textes d'un fichier : `changed`, les endroits changés, nommés dans l'ancienne version (`{ id, keys? }` ;
 * keys : les seules clés changées d'une liste ; une clé ajoutée ne compte que pour qui lit la liste entière) ; `moved`, l'ancien nom → le nouveau de chaque zone restée la même.
 * Ce qui est nouveau n'y est pas : ce qui s'en sert a forcément changé aussi.
 */
export function compare(path, before, after) {
  const [old, now] = [contentOf(path, before), contentOf(path, after)];
  if (old.fixed !== now.fixed) throw new Doubt(`${path} : import ou exportation particulière`);
  const renamed = new Set(differ(old.imports, now.imports));
  const changed = [];
  const moved = new Map();
  if (now.pieces.has(OUTSIDE) && !old.pieces.has(OUTSIDE)) throw new Doubt(`${path} : code lancé à l'ouverture`);
  for (const [name, nodes] of old.pieces) {
    const twins = now.pieces.get(name);
    if (!twins) continue;
    const id = `${path}#${name}`;
    if (nodes.length > 1 || twins.length > 1) {
      // Plusieurs lignes sans nom : suivies d'un bloc.
      const all = (list, set) => list.map((n) => words(n, undefined, set)).join('');
      if (all(nodes) !== all(twins, renamed)) throw new Doubt(`${path} : code lancé à l'ouverture`);
      nodes.forEach((n) => zones(n).forEach((_, i) => moved.set(`${id}~${i}`, `${id}~${i}`)));
      continue;
    }
    const [a, b] = [nodes[0], twins[0]];
    const [za, zb] = [zones(a), zones(b)];
    const own = (top, list, i, set) => {
      const inner = list.filter((z) => z.parent === i);
      return words(i < 0 ? top : list[i].node, new Set(inner.map((z) => z.node)), set);
    };
    const follow = (i, j) => {
      if (own(a, za, i) !== own(b, zb, j, renamed)) {
        if (i >= 0) return changed.push({ id: `${id}~${i}` });
        if (name === OUTSIDE) throw new Doubt(`${path} : code lancé à l'ouverture`);
        const body = bodyZone(a, name, za);
        const [ka, kb] = [keysOf(initOf(a, name)), keysOf(initOf(b, name), renamed)];
        return changed.push(body >= 0 ? { id: `${id}~${body}` } : ka && kb ? { id, keys: differ(ka, kb).filter((k) => ka.has(k)) } : { id });
      }
      if (i >= 0) moved.set(`${id}~${i}`, `${id}~${j}`);
      const [ca, cb] = [za, zb].map((list, side) => list.flatMap((z, k) => (z.parent === (side ? j : i) ? [k] : [])));
      ca.forEach((k, n) => follow(k, cb[n]));
    };
    follow(-1, -1);
  }
  return { changed, moved };
}

// ——— Qui se sert de quoi ———

/** `sources` : chemin → texte de tout `src/`. Rend « fichier#morceau » → Map(ce qui s'en sert → clés utilisées, null = tout). */
export function usersOf(sources) {
  const root = (p) => `/${p}`;
  const resolve = (from, spec) => {
    const base = spec.startsWith('@/') ? `src/${spec.slice(2)}` : spec.startsWith('.') ? posix.join(posix.dirname(from.slice(1)), spec) : null;
    return base && [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((p) => sources.has(p));
  };
  const files = new Map([...sources].map(([p, text]) => [root(p), parse(root(p), text)]));
  const program = ts.createProgram([...files.keys()], { noLib: true, jsx: ts.JsxEmit.Preserve, types: [], allowJs: false }, {
    getSourceFile: (p) => files.get(p),
    fileExists: (p) => files.has(p),
    readFile: (p) => files.get(p)?.text,
    getDefaultLibFileName: () => '/lib.d.ts',
    writeFile() {},
    getCurrentDirectory: () => '/',
    getCanonicalFileName: (p) => p,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    resolveModuleNameLiterals: (literals, from) =>
      literals.map(({ text }) => {
        const path = resolve(from, text);
        return { resolvedModule: path ? { resolvedFileName: root(path), extension: posix.extname(path), isExternalLibraryImport: false } : undefined };
      }),
  });
  const checker = program.getTypeChecker();
  const users = new Map();
  const tops = new Map();
  for (const [path, file] of files) {
    const list = declarations(path, file.text, file).map((d) => ({ ...d, id: `${path.slice(1)}#${d.name}` }));
    for (const d of list) users.set(d.id, new Map());
    tops.set(path, list);
  }
  const around = (path, position) => (tops.get(path) ?? []).filter((d) => position >= d.start && position < d.end);
  const targets = (symbol) =>
    (symbol?.declarations ?? []).filter(isTop).flatMap((d) => {
      const own = around(d.getSourceFile().fileName, d.getStart());
      return own.filter((x) => own.length === 1 || x.name === symbol.name).map((x) => x.id);
    });
  for (const [path, file] of files) {
    const visit = (node) => {
      if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
      if (ts.isIdentifier(node)) {
        let symbol = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
        if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
        for (const id of targets(symbol))
          for (const user of around(path, node.getStart())) {
            const by = placeIn(user, node.getStart());
            if (by === id) continue;
            const key = keyRead(node);
            const list = users.get(id);
            if (!key) list.set(by, null);
            else if (list.get(by) !== null) list.set(by, (list.get(by) ?? new Set()).add(key));
          }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  // « x.web.tsx » remplace « x.tsx » sur la version web : ce qui se sert de l'un se sert de l'autre.
  for (const [id, list] of users) {
    const native = users.get(id.replace(/\.web(\.tsx?#)/, '$1'));
    if (native && native !== list) for (const [by, keys] of native) list.set(by, keys);
  }
  return users;
}

/** Clé lue dans une liste : `L.a`, `L['a']` ; « [] » pour `L[nom]`, une clé qu'on ne connaît pas ; null : la liste entière. */
function keyRead(node) {
  const read = node.parent;
  if (ts.isPropertyAccessExpression(read) && read.expression === node) return read.name.text;
  if (ts.isElementAccessExpression(read) && read.expression === node) return ts.isStringLiteral(read.argumentExpression) ? read.argumentExpression.text : '[]';
  return null;
}

/** Déclaré au premier niveau du fichier : ni dans une fonction, ni la clé d'une liste. */
function isTop(d) {
  if (ts.isObjectLiteralElementLike(d) || ts.isTypeElement(d) || ts.isClassElement(d) || ts.isParameter(d)) return false;
  for (let n = d.parent; n; n = n.parent) if (ts.isBlock(n) || ts.isFunctionLike(n)) return false;
  return true;
}

// ——— Quelles parties ———

/**
 * Parties qui passent par ces endroits. Une zone : celles qui l'ont exécutée. Le reste (style, constante) : celles qui
 * passent par ce qui s'en sert, de proche en proche. `unseen` : ce que le contrôle visuel n'exécute jamais.
 */
export function partsOf(changed, users, map) {
  const by = new Map();
  for (const [part, packed] of Object.entries(map)) for (const id of unpack(packed)) by.set(id, [...(by.get(id) ?? []), part]);
  const found = new Map(); // partie → premier endroit qui la demande
  const unseen = [];
  for (const { id: origin, keys: first } of changed) {
    const seen = new Set();
    let any = false;
    const walk = (place, some) => {
      const [id, key] = place.split('@');
      const keys = key ? [key] : some;
      const mark = `${id} ${keys ?? ''}`;
      if (seen.has(mark)) return;
      seen.add(mark);
      if (id.includes('~')) {
        for (const part of by.get(id) ?? []) {
          any = true;
          if (!found.has(part)) found.set(part, origin);
        }
        return;
      }
      if (id.endsWith(`#${OUTSIDE}`)) throw new Doubt(`${origin} : utilisé dès l'ouverture`);
      for (const [user, used] of users.get(id) ?? []) if (!keys || !used || keys.some((k) => used.has(k) || used.has('[]'))) walk(user);
    };
    walk(origin, first);
    if (!any) unseen.push(origin);
  }
  return { found, unseen };
}

/** La carte d'une ancienne version, avec les noms de zones de la nouvelle. */
export const moveMap = (map, files) =>
  Object.fromEntries(
    Object.entries(map).map(([part, packed]) => [
      part,
      pack(
        unpack(packed).flatMap((id) => {
          const moved = files.get(id.slice(0, id.indexOf('#')));
          return moved ? (moved.get(id) ?? []) : id;
        }),
      ),
    ]),
  );

// ——— Le choix ———

/** Base et sauvegarde, données partagées, navigation, réglages, code natif, outils du contrôle : toujours un complet. */
const FULL = [
  /^src\/db\/(schema|repo|backup|merge|encryption|files(\.web)?|live-data|open|rescue|serial|deload|plan-join)\.ts$/,
  /^src\/components\/database-gate\.tsx$/,
  /^src\/hooks\/(use-app-data\.tsx|use-database\.ts|use-keyboard\.ts)$/,
  /(^|\/)_layout\.tsx$/,
  /^(modules|plugins|\.github)\//,
  /^[^/]+$/, // package.json, app.json, metro.config.js…
  /^tests\/migrations\.mjs$/,
  /^scripts\/(publication|choix)\.mjs$/,
];
/** Déjà joué par « Code » à chaque contrôle, ou jamais utilisé par l'appli ni par le contrôle visuel. */
const NOTHING = [/^docs\//, /^tests\/[^/]+$/, /^tests\/widgets\//, /^tests\/e2e\/durees\.json$/, /^scripts\//];
export const needsFull = (paths) => paths.filter((p) => FULL.some((r) => r.test(p)));

const VISUAL = 'tests/e2e/visual.mjs';
const PARTIES = 'tests/e2e/parties.mjs';
/** Ajouter ou retirer une partie ne touche pas aux autres : les seules lignes changées sont les siennes. */
const PART_LINES = {
  [VISUAL]: /^(import \{ [\w, ]+ \} from '\.\/parties\/\w+\.mjs';| {2}(['\w-]+): (\w+|\(browser\) => \w+\(browser(, ['\w-]+)*\)),)$/,
  [PARTIES]: /^ {2}\['[\w-]+'(, '[\w-]+')*\],$/,
};
function onlyParts(path, before, after) {
  const [a, b] = [before, after].map((t) => (t ?? '').split('\n'));
  return [...a.filter((l) => !b.includes(l)), ...b.filter((l) => !a.includes(l))].every((l) => PART_LINES[path].test(l));
}

/** Parties jouées par un fichier de tests/e2e/parties, lues dans visual.mjs. */
function partsIn(path, visual) {
  const from = new RegExp(`^import \\{ ([\\w, ]+) \\} from '\\./parties/${posix.basename(path)}';$`, 'm').exec(visual);
  const names = from?.[1].split(',').map((x) => x.trim()) ?? [];
  return [...visual.matchAll(/^ {2}'?([\w-]+)'?: (?:\(browser\) => )?(\w+)/gm)].filter((m) => names.includes(m[2])).map((m) => m[1]);
}

/**
 * `files` : [{ path, status }] (A, M ou D) ; `before`, `after` : texte d'un fichier dans chaque version ; `sources` :
 * tout `src/` avant ; `map` : la carte d'avant ; `parts` : les parties d'aujourd'hui.
 * Rend `full` (pourquoi un complet ; vide = partiel), `parts` et pourquoi chacune, `unseen`, et la carte mise à jour.
 */
export function choose({ files, before, after, sources, map, parts }) {
  const full = needsFull(files.map((f) => f.path));
  const why = new Map(parts.filter((p) => !(p in map)).map((p) => [p, 'nouvelle partie']));
  const changed = [];
  const moved = new Map();
  const guard = (work) => {
    try {
      return work();
    } catch (e) {
      if (!(e instanceof Doubt)) throw e;
      full.push(e.message);
    }
  };
  for (const { path, status } of files.filter((f) => !full.includes(f.path)))
    guard(() => {
      if (NOTHING.some((r) => r.test(path))) return;
      if (path in PART_LINES) {
        if (!onlyParts(path, before(path), after(path))) throw new Doubt(`${path} : outil du contrôle`);
      } else if (/^tests\/e2e\/parties\/\w+\.mjs$/.test(path)) {
        const names = partsIn(path, after(VISUAL));
        if (!names.length && status !== 'D') throw new Doubt(`${path} : aucune partie ne s'en sert`);
        for (const p of names) why.set(p, path);
      } else if (/^src\/.+\.tsx?$/.test(path) && !path.endsWith('.d.ts')) {
        if (status !== 'M' && /\.(web|native|android|ios)\.tsx?$/.test(path)) throw new Doubt(`${path} : remplace un fichier selon l'appareil`);
        if (status === 'D') return; // ce qui s'en servait a forcément changé
        if (status === 'A') return void quietNew(path, after(path));
        const found = compare(path, before(path), after(path));
        changed.push(...found.changed);
        moved.set(path, found.moved);
      } else if (path.startsWith('assets/')) {
        const places = [...sources].flatMap(([p, text]) => placesOf(p, text, path.replace(/@\dx(\.\w+)$/, '$1')));
        if (!places.length && status === 'A') return; // seul un code nouveau peut s'en servir
        if (!places.length) throw new Doubt(`${path} : on ne sait pas qui s'en sert`);
        changed.push(...places);
      } else throw new Doubt(`${path} : outil du contrôle, ou fichier dont on ne connaît pas l'effet`);
    });
  let unseen = [];
  if (!full.length && changed.length)
    guard(() => {
      const found = partsOf(changed, usersOf(sources), map);
      unseen = found.unseen;
      for (const [part, origin] of found.found) if (parts.includes(part) && !why.has(part)) why.set(part, origin);
    });
  const chosen = parts.filter((p) => why.has(p));
  // Tout sauf l'essai des détecteurs : ce changement est bien commun à tous les écrans.
  if (!full.length && chosen.length && parts.every((p) => why.has(p) || p === 'selftest')) full.push(`toutes les parties y passent : ${[...new Set(why.values())].join(', ')}`);
  return { full, parts: chosen, why, unseen, map: full.length ? null : moveMap(map, moved) };
}

/** Fichier nouveau : seul ce qui s'en sert compte, sauf s'il agit tout seul dès qu'il est ouvert. */
function quietNew(path, text) {
  const alone = parse(path, text).statements.some((n) => ts.isExpressionStatement(n) || (ts.isImportDeclaration(n) && !n.importClause));
  if (alone) throw new Doubt(`${path} : code lancé à l'ouverture`);
}

/** Où une image ou un son est cité dans un fichier. */
function placesOf(path, text, asset) {
  const name = `/${posix.basename(asset)}`;
  return declarations(path, text).flatMap((d) => {
    const found = [];
    for (let i = text.indexOf(name, d.start); i >= 0 && i < d.end; i = text.indexOf(name, i + 1)) found.push({ id: placeIn({ ...d, id: `${path}#${d.name}` }, i) });
    return found;
  });
}
