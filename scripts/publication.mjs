// Lot 66a : rien ne part sur le téléphone sans contrôle réussi de ce contenu exact.
// Chaque Contrôle béton réussi laisse sur GitHub une preuve à son nom : controle-complet-<empreinte> ou
// controle-partiel-<empreinte>. L'empreinte résume le contenu de l'appli, sans les documents : une fusion ne la change pas.
// La branche version-publiee ne contient qu'un fichier, version.txt : le numéro de la version partie sur le téléphone.
//   node scripts/publication.mjs empreinte        l'empreinte du dépôt
//   node scripts/publication.mjs changement       l'appli a-t-elle changé depuis la dernière publication ?
//   node scripts/publication.mjs verrou           refuse sans contrôle ; RAISON=… force (contrôle en panne)
//   node scripts/publication.mjs verrou-android   exige un contrôle complet, sans exception
//   node scripts/publication.mjs nuit             le contrôle de nuit est-il utile ?
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Tout sauf les documents. Le mode d'emploi du programme compte : l'appli en contient une copie. */
export const isApp = (path) => path === 'docs/format-programme.md' || !(path.startsWith('docs/') || path.endsWith('.md'));

/** Ce que tous les écrans partagent, la base et les outils du contrôle : un contrôle partiel ne suffit pas. */
const SHARED = [
  /^src\/db\/(schema|repo|backup|merge|encryption|files(\.web)?|live-data|open|rescue|serial|deload|plan-join|test-seed)\.ts$/,
  /^src\/components\/(ui|database-gate)\.tsx$/,
  /^src\/hooks\/(use-app-data\.tsx|use-database\.ts|use-keyboard\.ts|use-theme\.ts|use-color-scheme(\.web)?\.ts)$/,
  /^src\/constants\//,
  /(^|\/)_layout\.tsx$/,
  /^(modules|plugins|\.github)\//,
  /^[^/]+$/, // réglages à la racine : package.json, app.json, metro.config.js…
  /^tests\/(e2e\/(?!parties\/)|migrations\.mjs)/,
  /^scripts\/publication\.mjs$/,
];
export const needsFull = (paths) => paths.filter((p) => isApp(p) && SHARED.some((r) => r.test(p)));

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

/**
 * Ce qui empêche de se contenter d'un contrôle partiel ; vide = il suffit. On part de la version publiée ou d'une version
 * qui a déjà eu son contrôle complet : un petit correctif après un complet se contrôle en partiel.
 */
function blockers() {
  let least = null;
  const compare = (sha) => {
    const found = needsFull(changedSince(sha));
    if (!least || found.length < least.length) least = found;
  };
  const last = published();
  if (last) compare(last);
  if (least?.length === 0) return least;
  const complete = [1, 2, 3].flatMap((page) => proofs(`&page=${page}`)).filter((a) => a.name.startsWith('controle-complet-'));
  for (const sha of new Set(complete.map((a) => a.workflow_run.head_sha))) {
    try {
      git('fetch', '-q', 'origin', sha);
      compare(sha);
    } catch {
      // version effacée de GitHub : on se passe d'elle, au pire un complet est demandé
    }
    if (least?.length === 0) break;
  }
  return least ?? ['aucune version de départ connue'];
}

const say = (text) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};
const answer = (go, text) => {
  say(text);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `go=${go ? 'oui' : 'non'}\n`);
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
  verrou() {
    const reason = (process.env.RAISON ?? '').trim();
    if (reason) return say(`Publication FORCÉE, sans contrôle. Raison : ${reason}. À noter dans docs/decisions.md.`);
    if (controlled('complet')) return say('Contrôle complet réussi pour ce contenu exact.');
    if (!controlled('partiel')) return refuse("Aucun contrôle réussi pour ce contenu exact : fusionner main, lancer le Contrôle béton, puis relancer « Mise à jour de l'appli ».");
    const why = blockers();
    if (why.length) return refuse(`Contrôle partiel réussi, mais il en faut un complet à cause de : ${why.join(', ')}.`);
    say('Contrôle partiel réussi pour ce contenu exact, et il suffit.');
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
  command();
}
