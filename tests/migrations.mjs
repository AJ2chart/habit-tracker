// Lot 66 : un bloc de base déjà publié (`if (version < N)`, src/db/schema.ts) ne change plus jamais, sinon un téléphone
// déjà passé par là ne reçoit pas la suite. Vu au 63b : deux sessions avaient chacune écrit leur version 32.
// Lancé par le Contrôle béton : node tests/migrations.mjs <schema.ts publié> <schema.ts du dépôt>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Le texte de chaque bloc, par numéro de version. */
const blocks = (source) => new Map([...source.matchAll(/^  if \(version < (\d+)\) \{\n[\s\S]*?^  \}$/gm)].map((m) => [Number(m[1]), m[0]]));

/** Numéros des blocs publiés qui ont changé ou disparu ; vide = tout va bien. */
export function changedBlocks(published, current) {
  const now = blocks(current);
  return [...blocks(published)].filter(([n, text]) => now.get(n) !== text).map(([n]) => n);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [published, current] = process.argv.slice(2).map((f) => readFileSync(f, 'utf8'));
  const count = blocks(published).size;
  const changed = changedBlocks(published, current);
  if (!count) console.log('Aucun bloc de base trouvé dans la version publiée : la vérification ne vérifie rien.');
  else if (changed.length) console.log(`Bloc(s) de base déjà publié(s) et modifié(s) : version ${changed.join(', ')}. Remettre ceux de main et passer le changement à la version suivante.`);
  else console.log(`${count} blocs de base publiés, tous intacts.`);
  process.exit(count && !changed.length ? 0 : 1);
}
