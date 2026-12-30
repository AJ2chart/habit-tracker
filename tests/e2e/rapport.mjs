// Rapport commun du Contrôle béton : réunit les résultats des machines (dossier RECU) et des vérifications du code.
// Échoue s'il reste une alerte, si une partie n'a pas tourné ou si une machine est tombée en panne.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { issueLines, mergeResults, selectParts } from './parties.mjs';

const RECU = process.env.RECU ?? 'recu';
const OUT = process.env.OUT ?? 'e2e-out';
const only = process.env.ONLY ?? '';
mkdirSync(OUT, { recursive: true });

const files = readdirSync(RECU, { recursive: true }).filter((f) => f.endsWith('resultat.json'));
const results = files.map((f) => JSON.parse(readFileSync(join(RECU, f), 'utf8')));
const checks = Object.fromEntries((process.env.CODE ?? '').split(' ').filter(Boolean).map((x) => x.split('=')));
const { done, issues } = mergeResults(selectParts(only), results, checks);

const machines = results
  .sort((a, b) => Number(a.machine) - Number(b.machine))
  .map((r) => `- Machine ${r.machine} : ${(r.parts.reduce((sum, p) => sum + p.seconds, 0) / 60).toFixed(1)} min`);
const parts = [...done].sort((a, b) => b.seconds - a.seconds).map((p) => `- ${p.name} : ${p.seconds} s, ${p.alerts} alerte(s), machine ${p.machine}`);
// Carte « partie → zones de l'appli » (lots 66b1 et 66b2) : une partie sans carte est une alerte,
// sinon l'outil qui choisit quoi contrôler croirait qu'elle ne passe nulle part.
const maps = readdirSync(RECU, { recursive: true }).filter((f) => f.endsWith('couverture.json')).map((f) => JSON.parse(readFileSync(join(RECU, f), 'utf8')));
if (process.env.COUVERTURE) {
  // Partiel choisi par l'outil (lot 66b2) : la carte de départ, remise à jour par les parties rejouées.
  const start = join(RECU, 'carte', 'carte.json');
  const map = Object.assign({}, ...(only ? [JSON.parse(readFileSync(start, 'utf8'))] : []), ...maps);
  for (const { name } of done)
    if (name !== 'selftest' && !Object.keys(map[name] ?? {}).length) issues.push({ where: name, kind: 'carte absente', detail: `aucun morceau de l'appli relevé pour « ${name} »` });
  writeFileSync(join(OUT, 'couverture.json'), `${JSON.stringify(map)}\n`);
}
const title = only ? `# Contrôle PARTIEL (${only}), ${process.env.COUVERTURE ? "choisi par l'outil" : 'à la main : ne permet pas de publier'}` : '# Contrôle béton complet';
const text = [
  title,
  process.env.SOURCE ?? '',
  `${issues.length} alerte(s)`,
  issueLines(issues).join('\n'),
  '## Vérifications du code',
  Object.entries(checks).map(([k, v]) => `- ${k} : ${v || 'pas de résultat'}`).join('\n'),
  '## Durées',
  [...machines, ...parts].join('\n'),
].filter(Boolean).join('\n\n');
writeFileSync(join(OUT, 'rapport.md'), `${text}\n`);
writeFileSync(join(OUT, 'rapport.json'), JSON.stringify(issues, null, 2));
writeFileSync(join(OUT, 'durees.json'), `${JSON.stringify(Object.fromEntries(done.map((p) => [p.name, p.seconds]).sort()), null, 2)}\n`);
console.log(text); // rapport complet, jamais tronqué
process.exit(issues.length ? 1 : 0);
