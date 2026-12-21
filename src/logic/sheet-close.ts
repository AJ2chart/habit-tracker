/**
 * Lot 25 : ce que fait une demande de fermeture d'une feuille (retour d'Android, toucher sur le voile,
 * glisser vers le bas). Le clavier ouvert est fermé par Android lui-même avant d'arriver ici.
 * Question déjà posée : le retour vaut « Continuer ». Sous-page : page précédente, choix gardé.
 * Saisie modifiée : « Abandonner les modifications ? ». Sinon : fermeture.
 */
export function sheetCloseAction({ asking, hasBack, dirty }: { asking: boolean; hasBack: boolean; dirty: boolean }): 'continue' | 'back' | 'ask' | 'close' {
  if (asking) return 'continue';
  if (hasBack) return 'back';
  return dirty ? 'ask' : 'close';
}

/** Valeur ramenée à une forme comparable : clés d'objet triées, pour que l'ordre des champs ne compte pas. */
function stable(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable((v as Record<string, unknown>)[k])]));
  return v;
}

/** Saisie d'une feuille différente de celle de son ouverture (champ, choix, liste). */
export function draftChanged(initial: unknown, current: unknown): boolean {
  return JSON.stringify(stable(initial)) !== JSON.stringify(stable(current));
}
