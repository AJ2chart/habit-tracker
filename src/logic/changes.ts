/**
 * Tables modifiées par une requête SQL (chantier « fluidité ») : les données partagées ne sont relues qu'après
 * une écriture, et on sait laquelle. `*` : changement de structure (CREATE, ALTER, DROP), tout est à relire.
 */
const WRITE = /\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+["`[]?(\w+)/gi;
const SCHEMA = /\b(?:CREATE|ALTER|DROP)\s+(?:TABLE|INDEX|TRIGGER|VIEW)\b/i;

export function tablesWritten(sql: string): string[] {
  const out = new Set<string>();
  if (SCHEMA.test(sql)) out.add('*');
  for (const m of sql.matchAll(WRITE)) {
    const name = m[1].toLowerCase();
    // « ON CONFLICT … DO UPDATE SET » : pas un nom de table.
    if (name !== 'set') out.add(name);
  }
  return [...out];
}
