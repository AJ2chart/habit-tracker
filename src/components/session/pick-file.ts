import { File } from 'expo-file-system';
import { Platform } from 'react-native';

/**
 * Lot P2b : choix d'un fichier (sélecteur de fichiers d'Android) ; renvoie son nom et ses octets, ou null si
 * on annule. Sur le web (contrôle visuel), un champ de fichier du navigateur.
 */
export async function pickFile(mimeTypes: string[], accept: string): Promise<{ name: string; bytes: Uint8Array } | null> {
  if (Platform.OS === 'web') {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.style.display = 'none';
      document.body.appendChild(input);
      const done = (v: { name: string; bytes: Uint8Array } | null) => {
        input.remove();
        resolve(v);
      };
      input.addEventListener('cancel', () => done(null));
      input.addEventListener('change', () => {
        const f = input.files?.[0];
        if (!f) return done(null);
        void f.arrayBuffer().then(
          (b) => done({ name: f.name, bytes: new Uint8Array(b) }),
          () => done(null),
        );
      });
      input.click();
    });
  }
  const r = await File.pickFileAsync({ mimeTypes });
  if (r.canceled || !r.result) return null;
  return { name: r.result.name, bytes: await r.result.bytes() };
}
