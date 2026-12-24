/** Où ranger le fichier de sauvegarde : un dossier choisi, sinon le partage du système (voir `target.ts`). */
export interface SaveTarget {
  /** Rejette si l'utilisateur annule (`isPickerCancelled`) ou si le choix d'un dossier est impossible. */
  pickDirectory(): Promise<{ write(name: string, text: string): Promise<void> }>;
  /** Envoie le fichier par le partage. Android ne dit jamais s'il est vraiment parti. */
  share(name: string, text: string): Promise<void>;
}

/** Choix du dossier refermé par l'utilisateur (à ne pas confondre avec un dossier inutilisable). */
export function isPickerCancelled(e: unknown): boolean {
  const { code, name, message } = (e ?? {}) as { code?: string; name?: string; message?: string };
  return name === 'AbortError' || /cancel/i.test(`${code ?? ''} ${message ?? ''}`);
}

/**
 * Enregistre la sauvegarde (lot 36a). Annuler le choix du dossier annule tout. Le partage ne sert que si le
 * dossier est inutilisable ; `shared` ne prouve rien : l'écran demande « Le fichier est bien arrivé ? ».
 */
export async function saveBackup(target: SaveTarget, name: string, text: string): Promise<'saved' | 'shared' | 'cancelled'> {
  try {
    const dir = await target.pickDirectory();
    await dir.write(name, text);
    return 'saved';
  } catch (e) {
    if (isPickerCancelled(e)) return 'cancelled';
  }
  await target.share(name, text);
  return 'shared';
}
