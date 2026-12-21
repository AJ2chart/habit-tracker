import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

/**
 * Lot P2a : partage d'un fichier fabriqué par l'appli (menu Partager d'Android : Drive, e-mail, Excel…).
 * Sur le web (contrôle visuel), le fichier est téléchargé.
 */
export async function shareFile(bytes: Uint8Array, name: string, mimeType: string): Promise<void> {
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeType }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    // Lien posé dans la page le temps du clic : sinon Chrome ignore le nom du fichier.
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return;
  }
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  await file.write(bytes);
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: name });
}
