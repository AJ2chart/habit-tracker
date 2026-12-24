import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import type { SQLiteDatabase } from 'expo-sqlite';

import { baseSize } from './files';
import { databaseKey } from './rescue';

/**
 * Chiffrement de la base (SQLCipher).
 * - La clé (256 bits, aléatoire) est créée au premier lancement et rangée dans le
 *   stockage sécurisé du système (Keystore Android, trousseau iOS), jamais ailleurs.
 * - Dans Expo Go, SQLCipher n'est pas disponible : la base reste en clair (données de test).
 * Attention : sur Android, la clé disparaît si l'appli est désinstallée. La sauvegarde
 * chiffrée (export) servira de filet de sécurité.
 */
const KEY_NAME = 'db-key-v1';

const keyStore = {
  get: () => SecureStore.getItemAsync(KEY_NAME),
  set: (key: string) => SecureStore.setItemAsync(KEY_NAME, key, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
};
// getRandomValues est cryptographiquement sûr, y compris en développement.
const newKey = () => Array.from(Crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Déverrouille la base : à appeler en tout premier, avant toute autre requête.
 * Clé perdue alors que la base existe : erreur (écran de secours), jamais de nouvelle clé en silence.
 * Renvoie true si la base est chiffrée, false si SQLCipher est absent (Expo Go).
 */
export async function unlockDatabase(db: SQLiteDatabase, name: string): Promise<boolean> {
  const cipher = await db.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version');
  if (!cipher?.cipher_version) return false;
  const key = await databaseKey(keyStore, baseSize(name), newKey);
  await db.execAsync(`PRAGMA key = "x'${key}'"`);
  return true;
}
