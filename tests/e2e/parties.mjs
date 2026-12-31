// Les parties du contrôle visuel : leur liste, leur répartition entre machines et le rapport commun.
// Aucun navigateur ici : ces calculs sont vérifiés par tests/logic.test.ts.
// « node tests/e2e/parties.mjs machines » : la liste des machines à démarrer (« 1/10 », « 2/10 »…), pour GitHub.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Une ligne par partie, dans l'ordre du contrôle : son nom, puis les groupes qui la lancent aussi (ONLY=seances…). */
export const PARTS = [
  ['selftest'],
  ['tour'],
  ['empty-feuilles', 'empty'],
  ['empty-petit', 'empty'],
  ['empty-maquette', 'empty'],
  ['empty-telephone', 'empty'],
  ['empty-tablette', 'empty'],
  ['extreme-feuilles', 'extreme'],
  ['extreme-petit', 'extreme'],
  ['extreme-maquette', 'extreme'],
  ['extreme-telephone', 'extreme'],
  ['extreme-tablette', 'extreme'],
  ['lot5'],
  ['humeur', 'lot5'],
  ['sport', 'lot5'],
  ['suivi', 'lot5'],
  ['rampe', 'lot5'],
  ['sommeil', 'lot5'],
  ['semaine', 'lot5'],
  ['objectifs'],
  ['monplan', 'objectifs'],
  ['lecture', 'objectifs'],
  ['courbe', 'objectifs'],
  ['etoiles', 'lot5'],
  ['partage'],
  ['liste'],
  ['widget'],
  ['instants-maquette', 'instants', 'aujourdhui'],
  ['instants-petit', 'instants', 'aujourdhui'],
  ['ciel', 'aujourdhui'],
  ['checkin', 'aujourdhui'],
  ['habitudes', 'aujourdhui'],
  ['clavier', 'aujourdhui'],
  ['journal', 'aujourdhui'],
  ['lendemain', 'aujourdhui'],
  ['menu', 'aujourdhui'],
  ['taches', 'aujourdhui'],
  ['volt'],
  ['matin'],
  ['preparer'],
  ['enretard', 'preparer'],
  ['routine'],
  ['modifier', 'routine'],
  ['session'],
  ['seances'],
  ['programme', 'seances'],
  ['reglage', 'seances'],
  ['nouveau', 'seances'],
  ['importer', 'seances'],
  ['rattraper', 'seances'],
  ['bilan', 'seances'],
  ['relief', 'seances'],
  ['encours'],
  ['pleineseance'],
  ['seancefaite', 'seances'],
  ['changer'],
  ['charges'],
  ['retex'],
  ['fin'],
  ['annuler'],
  ['gardes'],
  ['reglages'],
  ['icones', 'reglages'],
  ['secours'],
  ['fiche'],
  ['retour'],
  ['pratique'],
  ['mesexercices', 'seances'],
  ['messeances', 'seances'],
  ['libre'],
  ['blocnotes'],
  ['notesdujour', 'blocnotes', 'widget'],
  ['lenteur'],
  ['timed'],
  ['slow'],
];

/** Parties demandées (« fin,retex » ou un groupe) ; tout si rien n'est demandé. Un nom inconnu est refusé. */
export function selectParts(only, parts = PARTS) {
  const asked = (only ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const unknown = asked.filter((x) => !parts.some((p) => p.includes(x)));
  if (unknown.length) throw new Error(`Partie inconnue du contrôle visuel : ${unknown.join(', ')}`);
  return parts.filter((p) => !asked.length || p.some((x) => asked.includes(x))).map(([name]) => name);
}

/** Temps visé par machine, et leur nombre au plus : GitHub en donne 20 à la fois, et deux sessions peuvent contrôler ensemble. */
const TARGET = 100; // un petit correctif et « tour » vont chacun sur leur machine : moins de 5 min (lot 66b2)
const MOST = 10;

const usual = (seconds) => {
  const known = Object.values(seconds).sort((a, b) => a - b);
  return known[Math.floor(known.length / 2)] ?? 60; // partie pas encore mesurée : une durée moyenne
};

/** Nombre de machines utiles pour ces parties (lot 66b1). */
export const machineCount = (names, seconds) =>
  Math.max(1, Math.min(MOST, names.length, Math.ceil(names.reduce((sum, n) => sum + (seconds[n] ?? usual(seconds)), 0) / TARGET)));

/** Répartit les parties : les plus longues d'abord, chacune sur la machine la moins chargée. */
export function splitParts(names, machines, seconds) {
  const middle = usual(seconds);
  const cost = (name) => seconds[name] ?? middle;
  const shares = Array.from({ length: machines }, () => ({ names: [], total: 0 }));
  for (const name of [...names].sort((a, b) => cost(b) - cost(a))) {
    const share = shares.reduce((min, x) => (x.total < min.total ? x : min));
    share.names.push(name);
    share.total += cost(name);
  }
  return shares.map((x) => names.filter((n) => x.names.includes(n))); // ordre habituel du contrôle
}

/** Alertes identiques (même type, même détail) regroupées, avec toutes les combinaisons touchées. Jamais tronqué. */
export function issueLines(issues) {
  const groups = new Map();
  for (const i of issues) {
    const key = `${i.kind}\u0000${i.detail}`;
    if (!groups.has(key)) groups.set(key, { kind: i.kind, detail: i.detail, where: [] });
    groups.get(key).where.push(i.where);
  }
  return [...groups.values()].map((g) => `- [${g.kind}] ${g.detail}\n    × ${g.where.length} : ${g.where.join(' | ')}`);
}

/**
 * Rapport commun. `results` : ce que chaque machine a écrit ; `checks` : résultat de chaque vérification du code.
 * Une partie attendue mais jamais terminée (oubliée, machine en panne) est une alerte, comme une vérification
 * du code qui n'a pas réussi.
 */
export function mergeResults(expected, results, checks = {}) {
  const done = results.flatMap((r) => r.parts.map((p) => ({ ...p, machine: r.machine })));
  const issues = results.flatMap((r) => r.issues);
  for (const name of expected) {
    const times = done.filter((p) => p.name === name).length;
    if (!times) issues.push({ where: name, kind: 'partie non contrôlée', detail: `« ${name} » n'a pas été terminée (oubliée, ou machine en panne)` });
    if (times > 1) issues.push({ where: name, kind: 'partie en double', detail: `« ${name} » a tourné ${times} fois` });
  }
  for (const [name, outcome] of Object.entries(checks))
    if (outcome !== 'success') issues.push({ where: 'code', kind: 'vérification du code', detail: `${name} : ${outcome || 'pas de résultat'}` });
  return { done, issues };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href && process.argv[2] === 'machines') {
  const seconds = JSON.parse(readFileSync(new URL('./durees.json', import.meta.url), 'utf8'));
  const count = machineCount(selectParts(process.env.ONLY), seconds);
  console.log(`machines=${JSON.stringify(Array.from({ length: count }, (_, i) => `${i + 1}/${count}`))}`);
}
