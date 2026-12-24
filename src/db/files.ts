import { File } from 'expo-file-system';
import { defaultDatabaseDirectory } from 'expo-sqlite';

import { swapBase } from './rescue';

const file = (name: string) => new File(`file://${defaultDatabaseDirectory}`, name);

/** Taille du fichier d'une base (0 : base neuve). */
export const baseSize = (name: string) => file(name).size;

/** Met l'ancienne base de côté et installe la nouvelle sous son nom ; renvoie le nom à ouvrir. */
export async function installBase(main: string, fresh: string): Promise<string> {
  await swapBase({ exists: (n) => file(n).exists, move: (from, to) => file(from).move(file(to)) }, main, fresh, new Date());
  return main;
}
