// Lots 66a et 66b2 : rien ne part sur le téléphone sans contrôle réussi de ce contenu exact.
// Chaque Contrôle béton réussi laisse sur GitHub une preuve à son nom : controle-complet-<empreinte>, ou
// controle-choisi-<empreinte> pour un partiel dont l'outil a choisi les parties (scripts/choix.mjs). Un partiel aux parties
// choisies à la main ne laisse qu'un controle-partiel-<empreinte>, qui ne permet pas de publier.
// L'empreinte résume le contenu de l'appli, sans les documents : une fusion ne la change pas.
// La branche version-publiee ne contient qu'un fichier, version.txt : le numéro de la version partie sur le téléphone.
//   node scripts/publication.mjs empreinte        l'empreinte du dépôt
//   node scripts/publication.mjs changement       l'appli a-t-elle changé depuis la dernière publication ?
//   node scripts/publication.mjs choix            quoi contrôler ? (PARTIES : « tout », ou des parties à la main)
//   node scripts/publication.mjs verrou           refuse sans contrôle ; RAISON=… force (contrôle en panne)
//   node scripts/publication.mjs verrou-android   exige un contrôle complet, sans exception
//   node scripts/publication.mjs nuit             le contrôle de nuit est-il utile ?
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Tout sauf les documents. Le mode d'emploi du programme compte : l'appli en contient une copie. */
export const isApp = (path) => path === 'docs/format-programme.md' || !(path.startsWith('docs/') || path.endsWith('.md'));

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });

function fingerprint() {
  // package-lock.json est lu sur le disque, après l'installation : son enregistrement automatique ne change donc rien.
  const files = git('ls-tree', '-rz', 'HEAD').split('\0').filter(Boolean).map((line) => {
    const [info, path] = line.split('\t');
    const [mode, , sha] = info.split(' ');
    return { path, id: `${mode} ${path === 'package-lock.json' ? git('hash-object', path).trim() : sha}` };
  });
  return createHash('sha256').update(files.filter((f) => isApp(f.path)).map((f) => `${f.id} ${f.path}`).join('\n')).digest('hex').slice(0, 40);
}

/** Preuves de contrôle gardées par GitHub (90 jours) ; celles d'une copie du dépôt ne comptent pas. */
function proofs(query) {
  const answer = JSON.parse(execFileSync('gh', ['api', `repos/${process.env.GITHUB_REPOSITORY}/actions/artifacts?per_page=100${query}`], { encoding: 'utf8', maxBuffer: 1 << 26 }));
  return answer.artifacts.filter((a) => !a.expired && a.workflow_run && a.workflow_run.repository_id === a.workflow_run.head_repository_id);
}
const controlled = (kind) => {
  const name = `controle-${kind}-${fingerprint()}`;
  return proofs(`&name=${name}`).some((a) => a.name === name);
};

/** Numéro de la version partie sur le téléphone, téléchargée si besoin ; null si on ne la connaît pas ou plus. */
export function published() {
  const quiet = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    const sha = quiet('show', 'refs/remotes/origin/version-publiee:version.txt');
    if (!/^[0-9a-f]{40}$/.test(sha)) return null;
    try {
      quiet('cat-file', '-e', `${sha}^{commit}`);
    } catch {
      quiet('fetch', '-q', '--depth=1', 'origin', sha);
    }
    return sha;
  } catch {
    return null;
  }
}
// Comparé aux fichiers du disque : package-lock.json complété par l'installation compte aussi (bibliothèques changées).
const changedSince = (sha) => git('diff', '--name-only', '--no-renames', '-z', sha).split('\0').filter((p) => p && isApp(p));

/** Au plus tant de versions déjà contrôlées sont comparées : les plus récentes. */
const STARTS = 6;

/**
 * Quoi contrôler, d'après la version déjà contrôlée qui demande le moins. Un partiel choisi par l'outil sert aussi de
 * départ : sa carte est celle du départ d'avant, remise à jour par les parties qu'il a rejouées.
 */
async function pick() {
  const { choose } = await import('./choix.mjs');
  const { PARTS } = await import('../tests/e2e/parties.mjs');
  const parts = PARTS.map(([name]) => name);
  const seconds = JSON.parse(readFileSync(new URL('../tests/e2e/durees.json', import.meta.url), 'utf8'));
  const time = (choice) => (choice.full.length ? Infinity : choice.parts.reduce((sum, p) => sum + (seconds[p] ?? 60), 0));
  const read = (path) => {
    try {
      return readFileSync(path, 'utf8');
    } catch {
      return null;
    }
  };
  let best = null;
  const starts = [1, 2, 3].flatMap((page) => proofs(`&page=${page}`)).filter((a) => /^controle-(complet|choisi)-/.test(a.name));
  const seen = new Set();
  for (const start of starts.slice(0, 3 * STARTS)) {
    const sha = start.workflow_run.head_sha;
    const content = start.name.split('-').at(-1);
    if (seen.has(content) || seen.size >= STARTS) continue;
    try {
      git('fetch', '-q', '--depth=1', 'origin', sha);
    } catch {
      continue; // version effacée de GitHub
    }
    const map = mapFrom(start);
    if (!map) continue; // contrôle d'avant le lot 66b2
    seen.add(content);
    const show = (path) => git('show', `${sha}:${path}`);
    const files = git('diff', '--name-status', '--no-renames', '-z', sha).split('\0').flatMap((x, i, all) => (i % 2 ? [{ status: all[i - 1], path: x }] : [])).filter((f) => isApp(f.path));
    const tree = git('ls-tree', '-rz', '--name-only', sha, 'src').split('\0').filter((p) => /\.tsx?$/.test(p) && !p.endsWith('.d.ts'));
    const choice = { sha, ...choose({ files, before: show, after: read, sources: new Map(tree.map((p) => [p, show(p)])), map, parts }) };
    if (!best || time(choice) < time(best)) best = choice;
    if (!best.full.length && !best.parts.length) break;
  }
  return best ?? { full: ['aucune version de départ connue, avec sa carte'], parts: [] };
}

/** La carte rangée avec une preuve ; null si elle n'en a pas. */
function mapFrom(proof) {
  const zip = join(mkdtempSync(join(tmpdir(), 'carte-')), 'preuve.zip');
  writeFileSync(zip, execFileSync('gh', ['api', `repos/${process.env.GITHUB_REPOSITORY}/actions/artifacts/${proof.id}/zip`], { maxBuffer: 1 << 28 }));
  try {
    return JSON.parse(execFileSync('unzip', ['-p', zip, 'couverture.json'], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }));
  } catch {
    return null;
  }
}

const say = (text) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};
const output = (name, value) => process.env.GITHUB_OUTPUT && appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
const answer = (go, text) => {
  say(text);
  output('go', go ? 'oui' : 'non');
};
const refuse = (text) => {
  say(`Refusé, rien n'est parti sur le téléphone. ${text}`);
  process.exitCode = 1;
};

const COMMANDS = {
  empreinte: () => console.log(fingerprint()),
  changement() {
    const last = published();
    const changed = !last || changedSince(last).length > 0;
    answer(changed, changed ? "L'appli a changé depuis la dernière publication." : "Rien à publier : l'appli est la même que sur le téléphone.");
  },
  async choix() {
    const asked = (process.env.PARTIES ?? '').trim();
    if (asked && asked !== 'tout') {
      say(`Parties choisies à la main : ${asked}. Utile pour travailler, mais ne permet pas de publier.`);
      output('sorte', 'partiel');
      return output('parties', `${asked},tour`);
    }
    const choice = asked ? { full: ['demandé'], parts: [] } : await pick();
    output('sorte', choice.full.length ? 'complet' : 'choisi');
    if (choice.full.length) {
      say(`Contrôle COMPLET. Pourquoi :\n${choice.full.map((x) => `- ${x}`).join('\n')}`);
      return output('parties', '');
    }
    writeFileSync(process.env.CARTE ?? 'e2e-out/carte.json', JSON.stringify(choice.map));
    const names = [...new Set([...choice.parts, 'tour'])];
    say(`Contrôle partiel, ${names.length} partie(s), comparé à la version contrôlée ${choice.sha.slice(0, 7)} :\n${names.map((p) => `- ${p} : ${choice.why.get(p) ?? 'toujours'}`).join('\n')}`);
    if (choice.unseen.length) say(`Jamais exécuté par le contrôle visuel, même complet, à vérifier autrement :\n${choice.unseen.map((x) => `- ${x}`).join('\n')}`);
    output('parties', names.join(','));
  },
  verrou() {
    const reason = (process.env.RAISON ?? '').trim();
    if (reason) return say(`Publication FORCÉE, sans contrôle. Raison : ${reason}. À noter dans docs/decisions.md.`);
    if (controlled('complet')) return say('Contrôle complet réussi pour ce contenu exact.');
    if (controlled('choisi')) return say("Contrôle partiel réussi pour ce contenu exact, avec les parties choisies par l'outil.");
    if (controlled('partiel')) return refuse("Contrôle partiel réussi, mais ses parties ont été choisies à la main : relancer le Contrôle béton, case « parties » vide.");
    refuse("Aucun contrôle réussi pour ce contenu exact : fusionner main, lancer le Contrôle béton, puis relancer « Mise à jour de l'appli ».");
  },
  'verrou-android'() {
    if (controlled('complet')) return say('Contrôle complet réussi pour ce contenu exact.');
    refuse('Une version Android demande un Contrôle béton complet et réussi de ce contenu exact.');
  },
  nuit() {
    const done = controlled('complet');
    answer(!done, done ? 'Rien à refaire : ce contenu a déjà réussi un contrôle complet.' : 'Contrôle complet à lancer.');
  },
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const command = COMMANDS[process.argv[2]];
  if (!command) throw new Error(`Commande inconnue : ${process.argv[2] ?? '(vide)'}. Au choix : ${Object.keys(COMMANDS).join(', ')}`);
  void command(); // une panne arrête le programme en erreur
}
