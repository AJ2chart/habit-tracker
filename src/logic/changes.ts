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

/**
 * Tables que les rappels (`reminders.ts`, `blocks.ts`) et les widgets (`widgets.ts`) ne lisent jamais : une écriture
 * limitée à elles ne les reprogramme pas (sur le téléphone, chaque reprogrammation, c'est une centaine d'appels à
 * Android). `programs` n'y est plus depuis le lot 44a : le rappel du matin nomme les séances de la routine. Un test vérifie que ces fichiers n'utilisent pas les données correspondantes.
 */
const OUTSIDE_REMINDERS = new Set(['measures', 'workouts', 'program_exercises', 'program_plans', 'star_goals', 'goal_steps', 'goal_amounts', 'weekly_reviews', 'week_tasks', 'notepad_notes', 'routine_days', 'habit_fails', 'session_fails', 'fail_causes', 'causes']);

/** Un changement qui peut modifier les rappels ou les widgets (toute table inconnue, `*` ou `jour` comprise). */
export function affectsReminders(changed: Iterable<string>): boolean {
  for (const t of changed) if (!OUTSIDE_REMINDERS.has(t)) return true;
  return false;
}
