import type { SQLiteDatabase } from 'expo-sqlite';

import { toKey } from '@/logic';

import { newId } from './repo';

/** Longueur maximale d'une note rapide. */
export const QUICK_NOTE_MAX = 2000;

/**
 * Ajoute une note rapide horodatée au jour de `now` (heure du téléphone). Point d'entrée unique, prévu pour
 * être appelé aussi par un futur widget Android : aucune dépendance à un écran. Un texte vide n'enregistre
 * rien (renvoie null) ; sinon renvoie l'identifiant de la note.
 */
export async function addQuickNote(db: SQLiteDatabase, text: string, now: Date = new Date()): Promise<string | null> {
  const t = text.trim().slice(0, QUICK_NOTE_MAX);
  if (!t) return null;
  const id = newId();
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  await db.runAsync('INSERT INTO day_notes (id, date, time, text) VALUES (?, ?, ?, ?)', id, toKey(now), time, t);
  return id;
}
