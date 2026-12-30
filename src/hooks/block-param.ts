import type { BlockDraft } from '@/components/today/block-sheet';
import { modelMinutes, shiftTime, type Data } from '@/logic';

/** Bloc préparé dans la fiche d'une Séance (jour, heure, rappel…), passé en paramètre ; null s'il est illisible ou absent. */
export function readBlock(raw: string | undefined): BlockDraft | null {
  try {
    const b = raw ? (JSON.parse(raw) as BlockDraft) : null;
    return b && typeof b.date === 'string' ? b : null;
  } catch {
    return null;
  }
}

/** Le bloc avec la séance qu'on vient de créer : son nom, et la fin d'après sa durée estimée. */
export function withSession(b: BlockDraft, data: Data, programId: string): BlockDraft {
  const min = modelMinutes(data, programId);
  return { ...b, programId, title: data.programs.find((p) => p.id === programId)?.name ?? b.title, ...(min && !b.untimed ? { end: shiftTime(b.start, min) } : {}) };
}
