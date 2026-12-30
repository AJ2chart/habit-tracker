// Lots 66a et 66b2 : le verrou de publication, joué pour de vrai dans un petit dépôt temporaire (GitHub est remplacé par un faux `gh`).
// node tests/publication.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isApp } from '../scripts/publication.mjs';
import { PARTS } from './e2e/parties.mjs';

const script = fileURLToPath(new URL('../scripts/publication.mjs', import.meta.url));
const migrations = fileURLToPath(new URL('migrations.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'verrou-'));
let passed = 0;

/** Un dépôt neuf, avec une version déjà publiée, et de quoi l'interroger. */
function depot() {
  const dir = mkdtempSync(join(root, 'depot-'));
  const bin = mkdtempSync(join(root, 'bin-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  const write = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
  };
  const commit = (files, message = 'x') => {
    write(files);
    git('add', '-A');
    git('commit', '-qm', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'commit.gpgsign', 'false');
  git('remote', 'add', 'origin', dir); // le script va chercher les versions contrôlées sur « origin »
  let artifacts = [];
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\ncase "$2" in */zip) i=\${2%/zip}; cat "${bin}/\${i##*/}.zip" ;; *) cat "${bin}/reponse.json" ;; esac\n`);
  chmodSync(join(bin, 'gh'), 0o755);
  const run = (command, env = {}) => {
    writeFileSync(join(bin, 'reponse.json'), JSON.stringify({ artifacts }));
    const out = join(bin, 'sortie');
    writeFileSync(out, '');
    const r = spawnSync('node', [script, ...command.split(' ')], {
      cwd: dir,
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: 'a/b', GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: '', RAISON: '', PARTIES: '', CARTE: join(bin, 'carte.json'), ...env },
    });
    const said = Object.fromEntries(readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    return { ok: r.status === 0, text: r.stdout + r.stderr, ...said };
  };
  /** Un contrôle réussi de ce qui est dans le dépôt à cet instant. */
  const controle = (kind, more = {}, map = null) => {
    const id = artifacts.length + 1;
    const files = mkdtempSync(join(bin, 'preuve-'));
    writeFileSync(join(files, 'rapport.md'), 'x');
    if (map) writeFileSync(join(files, 'couverture.json'), JSON.stringify(map));
    execFileSync('zip', ['-qrj', join(bin, `${id}.zip`), files]);
    artifacts.unshift({ id, name: `controle-${kind}-${run('empreinte').text.trim()}`, expired: false, workflow_run: { head_sha: git('rev-parse', 'HEAD'), repository_id: 1, head_repository_id: 1 }, ...more });
  };
  const publier = (sha = git('rev-parse', 'HEAD')) => {
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: dir, input: `${sha}\n`, encoding: 'utf8' }).trim();
    const tree = execFileSync('git', ['mktree'], { cwd: dir, input: `100644 blob ${blob}\tversion.txt\n`, encoding: 'utf8' }).trim();
    git('update-ref', 'refs/remotes/origin/version-publiee', git('commit-tree', tree, '-m', 'x'));
  };
  const base = () => spawnSync('node', [migrations], { cwd: dir, encoding: 'utf8' }).status === 0;
  commit({ 'src/app/note.tsx': '1', 'src/db/schema.ts': '1', 'package-lock.json': '1', 'docs/plan.md': '1', 'docs/format-programme.md': '1' });
  const carteEcrite = () => JSON.parse(readFileSync(join(bin, 'carte.json'), 'utf8'));
  return { git, write, carteEcrite, commit, run, controle, publier, base };
}
const t = (name, fn) => {
  fn(depot());
  passed++;
  console.log('ok -', name);
};

t('documents et appli', () => {
  for (const p of ['docs/plan.md', 'README.md', 'AGENTS.md', 'docs/maquettes/lot-59-analyse.html', 'modules/x/LISEZ.md']) assert.equal(isApp(p), false, p);
  for (const p of ['docs/format-programme.md', 'src/app/note.tsx', 'package-lock.json', '.github/workflows/mise-a-jour.yml', 'src/docs/a.ts']) assert.equal(isApp(p), true, p);
});

t('sans contrôle : refusé', (d) => {
  d.publier();
  d.commit({ 'src/app/note.tsx': '2' });
  assert.equal(d.run('changement').go, 'oui');
  const r = d.run('verrou');
  assert.equal(r.ok, false);
  assert.match(r.text, /aucun contrôle réussi/i);
});

t('partiel aux parties choisies à la main : refusé ; choisies par l’outil : accepté', (d) => {
  d.publier();
  d.commit({ 'src/app/note.tsx': '2' });
  d.controle('partiel');
  const r = d.run('verrou');
  assert.equal(r.ok, false);
  assert.match(r.text, /à la main/);
  d.controle('choisi');
  assert.equal(d.run('verrou').ok, true);
  d.commit({ 'src/app/note.tsx': '3' });
  assert.equal(d.run('verrou').ok, false);
});

/** Une carte où seules ces parties passent quelque part. */
const carte = (some) => ({ ...Object.fromEntries(PARTS.map(([name]) => [name, {}])), ...some });
const NOTE = 'export default function Note({ a }) {\n  return a ? <B /> : <C />;\n}\n';

t('le choix : partiel pour un écran, complet pour la base, d’après la version contrôlée la plus proche', (d) => {
  d.commit({ 'src/app/note.tsx': NOTE });
  assert.deepEqual([d.run('choix').sorte, d.run('choix').parties], ['complet', '']); // rien pour comparer
  d.controle('complet');
  assert.equal(d.run('choix').sorte, 'complet'); // preuve d'avant le lot 66b2, sans carte
  d.controle('complet', {}, carte({ fin: { 'src/app/note.tsx#Note': '0,1' }, retex: { 'src/app/note.tsx#Note': '0,2' } }));
  assert.deepEqual([d.run('choix').sorte, d.run('choix').parties], ['choisi', 'tour']); // rien n'a changé
  d.commit({ 'src/app/note.tsx': NOTE.replace('<B />', '(a.b ? <B /> : <D />)') });
  const r = d.run('choix');
  assert.deepEqual([r.sorte, r.parties], ['choisi', 'fin,tour']);
  assert.match(r.text, /fin : src\/app\/note\.tsx#Note~1/);
  // Ce partiel réussi sert de départ au suivant, avec sa carte remise à jour.
  const map = d.carteEcrite();
  assert.deepEqual(map.retex, { 'src/app/note.tsx#Note': '0,4' });
  d.controle('choisi', {}, { ...map, fin: { 'src/app/note.tsx#Note': '0-2' } });
  d.commit({ 'src/app/note.tsx': NOTE.replace('<B />', '(a.b ? <B /> : <D />)').replace('<C />', '<E />') });
  assert.deepEqual(d.run('choix').parties, 'retex,tour');
  d.commit({ 'src/db/schema.ts': '2' });
  const base = d.run('choix');
  assert.deepEqual([base.sorte, base.parties], ['complet', '']);
  assert.match(base.text, /src\/db\/schema\.ts/);
});

t('le choix : à la main ou tout, sur demande', (d) => {
  const main = d.run('choix', { PARTIES: 'fin,retex' });
  assert.deepEqual([main.sorte, main.parties], ['partiel', 'fin,retex,tour']);
  const all = d.run('choix', { PARTIES: 'tout' });
  assert.deepEqual([all.sorte, all.parties], ['complet', '']);
});

t('le contenu compte, pas le numéro d’envoi : fusion, document et package-lock.json', (d) => {
  d.publier();
  d.git('switch', '-qc', 'lot');
  d.commit({ 'src/app/note.tsx': '2' });
  d.write({ 'package-lock.json': '2' }); // npm install vient de le compléter, pendant le contrôle
  d.controle('choisi');
  d.git('checkout', '-q', 'package-lock.json');
  d.git('switch', '-q', 'main');
  d.commit({ 'docs/plan.md': '2' });
  d.git('merge', '-q', '--no-edit', 'lot');
  d.write({ 'package-lock.json': '2' }); // même chose avant de publier
  assert.equal(d.run('verrou').ok, true);
  d.commit({}, 'Met à jour package-lock.json');
  assert.equal(d.run('verrou').ok, true);
  d.publier();
  assert.equal(d.run('changement').go, 'non');
});

t('deux sessions : la deuxième est bloquée, même avec son propre contrôle', (d) => {
  d.publier();
  d.git('switch', '-qc', 'deuxieme');
  d.commit({ 'src/app/fin.tsx': '2' });
  d.controle('complet');
  d.git('switch', '-q', 'main');
  d.commit({ 'src/app/note.tsx': '2' });
  d.controle('choisi');
  assert.equal(d.run('verrou').ok, true);
  d.publier();
  d.git('merge', '-q', '--no-edit', 'deuxieme');
  assert.equal(d.run('verrou').ok, false);
  d.controle('choisi');
  assert.equal(d.run('verrou').ok, true);
});

t('documents seuls : rien à publier ; après une appli refusée, elle n’est ni envoyée ni oubliée', (d) => {
  d.publier();
  d.commit({ 'docs/plan.md': '2' });
  assert.equal(d.run('changement').go, 'non');
  d.commit({ 'src/app/note.tsx': '2' });
  d.commit({ 'docs/plan.md': '3' });
  assert.equal(d.run('changement').go, 'oui');
  assert.equal(d.run('verrou').ok, false);
});

t('le mode d’emploi du programme n’est pas un simple document', (d) => {
  d.publier();
  d.commit({ 'docs/format-programme.md': '2' });
  assert.equal(d.run('changement').go, 'oui');
  assert.equal(d.run('verrou').ok, false);
});

t('un contrôle effacé par GitHub ou venu d’une copie du dépôt ne compte pas', (d) => {
  d.publier();
  d.commit({ 'src/app/note.tsx': '2' });
  d.controle('complet', { expired: true });
  d.controle('complet', { workflow_run: { head_sha: 'x', repository_id: 1, head_repository_id: 2 } });
  assert.equal(d.run('verrou').ok, false);
});

t('publication forcée : seulement avec une raison', (d) => {
  d.publier();
  d.commit({ 'src/db/schema.ts': '2' });
  assert.equal(d.run('verrou', { RAISON: '  ' }).ok, false);
  const r = d.run('verrou', { RAISON: 'GitHub en panne' });
  assert.equal(r.ok, true);
  assert.match(r.text, /GitHub en panne/);
});

t('version Android : contrôle complet exigé, jamais forcée', (d) => {
  d.publier();
  d.controle('choisi');
  assert.equal(d.run('verrou-android', { RAISON: 'pressé' }).ok, false);
  d.controle('complet');
  assert.equal(d.run('verrou-android').ok, true);
});

t('version publiée inconnue ou introuvable : l’appli compte comme changée', (d) => {
  assert.equal(d.run('changement').go, 'oui');
  d.publier('0'.repeat(40));
  assert.equal(d.run('changement').go, 'oui');
});

t('base : comparée à ce qui est sur le téléphone, pas à main', (d) => {
  const block = (n, what) => `  if (version < ${n}) {\n    ${what}\n  }\n`;
  d.commit({ 'src/db/schema.ts': block(1, 'a') });
  d.publier();
  d.commit({ 'src/db/schema.ts': block(1, 'a') + block(2, 'b') });
  assert.equal(d.base(), true);
  d.commit({ 'src/db/schema.ts': block(1, 'c') });
  d.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal(d.base(), false);
});

t('la nuit : refait tant qu’un contrôle complet n’a pas réussi', (d) => {
  d.controle('choisi');
  assert.equal(d.run('nuit').go, 'oui');
  d.controle('complet');
  assert.equal(d.run('nuit').go, 'non');
  d.commit({ 'docs/plan.md': '2' });
  assert.equal(d.run('nuit').go, 'non');
  d.commit({ 'src/app/note.tsx': '2' });
  assert.equal(d.run('nuit').go, 'oui');
});

rmSync(root, { recursive: true, force: true });
console.log(`${passed} groupes du verrou de publication`);
