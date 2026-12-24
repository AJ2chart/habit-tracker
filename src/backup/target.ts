import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import type { SaveTarget } from './save';

const MIME = 'application/json';

/** Téléphone : dossier choisi, ou partage d'un vrai fichier (pas d'un long texte). Le contenu est déjà chiffré. */
export const saveTarget: SaveTarget = {
  async pickDirectory() {
    const dir = await Directory.pickDirectoryAsync();
    return {
      async write(name, text) {
        const file = dir.createFile(name, MIME);
        try {
          await file.write(text);
        } catch (e) {
          // Pas de fichier à moitié écrit laissé dans le dossier : il passerait pour une sauvegarde.
          try {
            file.delete();
          } catch {}
          throw e;
        }
      },
    };
  },
  async share(name, text) {
    const file = new File(Paths.cache, name);
    file.create({ overwrite: true });
    await file.write(text);
    await Sharing.shareAsync(file.uri, { mimeType: MIME, dialogTitle: name });
  },
};

/** Retire la copie faite pour le partage, une fois la question « bien arrivé ? » répondue. */
export function forgetShared(name: string) {
  try {
    const file = new File(Paths.cache, name);
    if (file.exists) file.delete();
  } catch {}
}
