// Embarque docs/format-programme.md dans l'appli (« Demander un programme à Claude », lot 57d1). À relancer après chaque
// modification du document : `node scripts/format-programme.mjs` (un test le vérifie).
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const doc = readFileSync(new URL('docs/format-programme.md', root), 'utf8').trim();
writeFileSync(
  new URL('src/logic/program-format.ts', root),
  `// Écrit par scripts/format-programme.mjs d'après docs/format-programme.md : ne pas modifier ici.\n/** Mode d'emploi du texte d'un programme, joint à la demande faite à Claude. */\nexport const PROGRAM_FORMAT = ${JSON.stringify(doc)};\n`,
);
