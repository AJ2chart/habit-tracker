// Lot 66b2 : l'outil qui choisit quoi contrôler, sur de petites applis inventées. node tests/choix.test.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { choose, compare, Doubt, needsFull } from '../scripts/choix.mjs';
import { declarations, zones } from './e2e/couverture.mjs';

let passed = 0;
const t = (name, fn) => {
  fn();
  passed++;
  console.log('ok -', name);
};

const APP = {
  'src/logic/index.ts': 'export * from "./time";\nexport * from "./sport";\n',
  'src/logic/time.ts': 'export const HOURS = 24;\nexport function hour(x: number) {\n  return x % HOURS;\n}\nexport type Moment = { at: number };\n',
  'src/logic/sport.ts': 'export const kilos = (x: number) => `${x} kg`;\n',
  'src/theme.ts': 'export const Colors = { gold: "jaune", red: "rouge" };\n',
  'src/app/jour.tsx': [
    'import { hour } from "@/logic";',
    'import { styles } from "../styles";',
    'export default function Jour({ late }: { late: boolean }) {',
    '  const open = () => hour(3);',
    '  return <A style={styles.row} onPress={() => open()}>{late ? <B style={styles.late} /> : null}</A>;',
    '}',
  ].join('\n'),
  'src/app/sport.tsx': 'import { kilos } from "@/logic";\nimport { styles } from "@/styles";\nexport default function Sport() {\n  return <A style={styles.row}>{kilos(3)}</A>;\n}\n',
  'src/styles.ts': 'import { Colors } from "@/theme";\nexport const styles = StyleSheet.create({ row: { flex: 1 }, late: { color: Colors.red }, sun: { image: require("@/assets/images/soleil.png") } });\n',
  'tests/e2e/visual.mjs': "import { jourPass } from './parties/jour.mjs';\nimport { sportPass } from './parties/sport.mjs';\nconst RUN = {\n  jour: jourPass,\n  'jour-tard': (browser) => jourPass(browser, 'tard'),\n  sport: sportPass,\n};\n",
  'tests/e2e/parties.mjs': "export const PARTS = [\n  ['jour'],\n  ['jour-tard', 'jour'],\n  ['sport'],\n];\n",
  'tests/e2e/parties/jour.mjs': '1',
};
/** Ce que chaque partie a exécuté. Zones de Jour : 0 le corps, 1 open, 2 onPress, 3 « en retard », 4 sinon. */
const MAP = {
  selftest: {},
  ouverture: { 'src/app/jour.tsx#Jour': '0,4' },
  jour: { 'src/app/jour.tsx#Jour': '0-2,4', 'src/logic/time.ts#hour': '0' },
  'jour-tard': { 'src/app/jour.tsx#Jour': '0,3' },
  sport: { 'src/app/sport.tsx#Sport': '0', 'src/logic/sport.ts#kilos': '0' },
};

/** `edits` : fichier → nouveau texte (null : supprimé), ou une fonction qui transforme l'ancien. */
function run(edits, { map = MAP, parts = Object.keys(map) } = {}) {
  const after = { ...APP };
  for (const [path, edit] of Object.entries(edits)) after[path] = typeof edit === 'function' ? edit(APP[path]) : edit;
  for (const [path, edit] of Object.entries(edits)) if (typeof edit === 'function') assert.notEqual(after[path], APP[path], `${path} n'a pas changé`);
  return choose({
    files: Object.keys(edits).map((path) => ({ path, status: !(path in APP) ? 'A' : after[path] === null ? 'D' : 'M' })),
    before: (p) => APP[p],
    after: (p) => after[p] ?? null,
    sources: new Map(Object.entries(APP).filter(([p]) => p.startsWith('src/'))),
    map,
    parts,
  });
}
const swap = (a, b) => (text) => text.replace(a, b);
const only = (edits, parts) => {
  const r = run(edits);
  assert.deepEqual([r.full, r.parts], [[], parts]);
  return r;
};

t('une fonction changée : les parties qui l’ont exécutée, pas les autres', () => {
  only({ 'src/logic/time.ts': swap('x % HOURS', '(x + 1) % HOURS') }, ['jour']);
  only({ 'src/logic/sport.ts': swap(' kg', ' kilos') }, ['sport']);
});

t('dans un écran que tout le monde ouvre : seulement la zone changée', () => {
  only({ 'src/app/jour.tsx': swap('hour(3)', 'hour(4)') }, ['jour']);
  only({ 'src/app/jour.tsx': swap('<B ', '<B big ') }, ['jour-tard']);
  only({ 'src/app/jour.tsx': swap('<A ', '<A big ') }, ['ouverture', 'jour', 'jour-tard']);
  only({ 'src/app/jour.tsx': swap('late ?', '!late ?') }, ['ouverture', 'jour', 'jour-tard']);
});

t('constante, couleur, style : ce qui s’en sert, de proche en proche', () => {
  only({ 'src/logic/time.ts': swap('24', '12') }, ['jour']);
  only({ 'src/styles.ts': swap('Colors.red', 'Colors.gold') }, ['jour-tard']);
  only({ 'src/theme.ts': swap('rouge', 'rose') }, ['jour-tard']);
  only({ 'src/theme.ts': swap('jaune', 'or') }, []);
  assert.match(run({ 'src/styles.ts': swap('flex: 1', 'flex: 2') }).full[0], /toutes les parties/);
});

t('liste d’icônes : en ajouter une ne touche pas aux autres ; en changer une touche qui lit la liste', () => {
  const icons = 'const ICONS = { a: 1, b: 2 };\nexport function Icon({ name }) {\n  return ICONS[name];\n}\nexport const All = () => Object.keys(ICONS);\n';
  const pick = (after) => {
    const r = choose({ files: [{ path: 'src/icon.tsx', status: 'M' }], before: () => icons, after: () => after, sources: new Map([['src/icon.tsx', icons]]), map: { icone: { 'src/icon.tsx#Icon': '0' }, toutes: { 'src/icon.tsx#All': '0' }, rien: {} }, parts: ['icone', 'toutes', 'rien'] });
    return r.parts;
  };
  assert.deepEqual(pick(icons.replace('b: 2', 'b: 2, c: 3')), ['toutes']);
  assert.deepEqual(pick(icons.replace('b: 2', 'b: 3')), ['icone', 'toutes']);
});

t('types, commentaires et mise en page : rien', () => {
  only({ 'src/logic/time.ts': (x) => `// note\n${x.replace('at: number', 'at: string').replace('(x: number)', '(\n  x: number | 3,\n)')}` }, []);
});

t('import qui ne désigne plus la même chose : l’écran a changé, même à texte égal', () => {
  only({ 'src/app/sport.tsx': swap('"@/logic"', '"@/autre"'), 'src/autre.ts': 'export const kilos = () => "0";\n' }, ['sport']);
});

t('morceau nouveau : compte par ce qui s’en sert', () => {
  const r = only({ 'src/logic/neuf.ts': 'export const neuf = () => 1;\n', 'src/logic/index.ts': (x) => `${x}export * from "./neuf";\n`, 'src/app/sport.tsx': swap('{kilos(3)}', '{neuf()}') }, ['sport']);
  assert.deepEqual(r.map.jour, MAP.jour);
});

t('image remplacée : les écrans qui la montrent ; inconnue : complet', () => {
  const png = (path) => choose({ files: [{ path, status: 'M' }], before: () => '', after: () => '', sources: new Map([...Object.entries(APP).filter(([p]) => p.startsWith('src/')), ['src/app/soleil.tsx', 'export function Ciel() {\n  return <I source={require("@/assets/images/soleil.png")} />;\n}\n']]), map: { ...MAP, ciel: { 'src/app/soleil.tsx#Ciel': '0' } }, parts: [...Object.keys(MAP), 'ciel'] });
  assert.deepEqual([png('assets/images/soleil.png').full, png('assets/images/soleil.png').parts], [[], ['ciel']]);
  assert.deepEqual(png('assets/images/soleil@2x.png').parts, ['ciel']);
  assert.match(png('assets/images/icone.png').full[0], /on ne sait pas/);
});

t('test du contrôle visuel changé : ses parties ; nouvelle partie : toujours jouée', () => {
  only({ 'tests/e2e/parties/jour.mjs': '2' }, ['jour', 'jour-tard']);
  const r = run(
    {
      'tests/e2e/parties/neuf.mjs': '1',
      'tests/e2e/visual.mjs': (x) => `import { neufPass } from './parties/neuf.mjs';\n${x.replace('};', '  neuf: neufPass,\n};')}`,
      'tests/e2e/parties.mjs': swap('];', "  ['neuf', 'jour'],\n];"),
    },
    { parts: [...Object.keys(MAP), 'neuf'] },
  );
  assert.deepEqual([r.full, r.parts], [[], ['neuf']]);
});

t('dans le doute, complet', () => {
  const full = (edits, why) => assert.match(run(edits).full.join(), why);
  full({ 'src/logic/time.ts': (x) => `${x}lancer();\n` }, /lancé à l'ouverture/);
  full({ 'src/logic/neuf.ts': 'lancer();\n' }, /lancé à l'ouverture/);
  full({ 'src/theme.web.ts': 'export const Colors = {};\n' }, /selon l'appareil/);
  full({ 'tests/e2e/visual.mjs': swap('const RUN', 'const X = 1;\nconst RUN') }, /outil du contrôle/);
  full({ 'tests/e2e/outils.mjs': '1' }, /outil du contrôle/);
  full({ 'tests/e2e/parties/seul.mjs': '1' }, /aucune partie/);
  for (const p of ['src/db/schema.ts', 'src/db/repo.ts', 'src/db/backup.ts', 'src/hooks/use-app-data.tsx', 'src/app/_layout.tsx', 'src/app/(tabs)/_layout.tsx', 'package.json', 'app.json', 'modules/aube-wake/a.kt', '.github/workflows/controle-beton.yml', 'scripts/publication.mjs', 'scripts/choix.mjs', 'tests/migrations.mjs'])
    assert.deepEqual(needsFull([p]), [p]);
  assert.throws(() => compare('src/a.ts', 'export { a } from "./b";', 'export { a } from "./c";'), Doubt);
});

t('documents et tests du code : rien de plus que « tour »', () => {
  only({ 'docs/format-programme.md': 'x', 'tests/logic.test.ts': 'x', 'tests/e2e/durees.json': '{}', 'scripts/images-types.mjs': 'x' }, []);
});

t('ce que le contrôle visuel n’exécute jamais est dit', () => {
  const map = { ...MAP, 'jour-tard': {} };
  assert.deepEqual(run({ 'src/app/jour.tsx': swap('<B ', '<B big ') }, { map }).unseen, ['src/app/jour.tsx#Jour~3']);
});

t('carte remise à jour : les zones gardent leur sens quand leur numéro change', () => {
  const r = only({ 'src/app/jour.tsx': swap('hour(3)', '(vite ? 1 : hour(3))') }, ['jour']);
  // Deux zones de plus dans « open » : « en retard » passe de 3 à 5.
  assert.deepEqual(r.map['jour-tard'], { 'src/app/jour.tsx#Jour': '0,5' });
  assert.deepEqual(r.map.ouverture, { 'src/app/jour.tsx#Jour': '0,6' });
  assert.deepEqual(r.map.sport, MAP.sport);
});

t('sur la vraie appli : mêmes zones avec et sans les types, rien de changé d’un fichier à lui-même', () => {
  let count = 0;
  for (const file of readdirSync('src', { recursive: true }).map((f) => `src/${f}`).filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.d.ts'))) {
    const text = readFileSync(file, 'utf8');
    const js = ts.transpileModule(text, { fileName: file, compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.Preserve, removeComments: true } }).outputText;
    const [typed, plain] = [text, js].map((x) => declarations(file, x).map((d) => [d.name, zones(d.node).length]));
    const names = new Set(plain.map(([name]) => name));
    assert.deepEqual(plain, typed.filter(([name]) => names.has(name)), file);
    count += plain.reduce((sum, [, n]) => sum + n, 0);
    assert.deepEqual(compare(file, text, text).changed, []);
  }
  assert.ok(count > 10_000, `${count} zones seulement`);
});

console.log(`${passed} groupes du choix des contrôles`);
