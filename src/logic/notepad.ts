import { fromKey } from "./dates";
import { fold } from "./search";
import type { DayKey, NotepadNote } from "./types";

/**
 * Bloc-notes (lot 23) : notes libres, à part des notes du jour. Le texte d'une note mêle lignes libres et cases à
 * cocher, une par ligne : « [ ] lait » (à faire), « [x] pain » (cochée). Tout le reste est du texte.
 */
export interface NoteLine {
  kind: "text" | "check";
  text: string;
  done: boolean;
}

const CHECK = /^\[( |x|X)\] ?(.*)$/;

/** Lignes d'une note, dans l'ordre. */
export function parseNoteBody(body: string): NoteLine[] {
  return body.split("\n").map((l) => {
    const m = l.match(CHECK);
    return m ? { kind: "check", text: m[2], done: m[1] !== " " } : { kind: "text", text: l, done: false };
  });
}

/** Texte d'une note à partir de ses lignes (inverse de `parseNoteBody`). */
export const writeNoteBody = (lines: NoteLine[]) =>
  lines.map((l) => (l.kind === "check" ? `[${l.done ? "x" : " "}] ${l.text}` : l.text)).join("\n");

/**
 * Aperçu d'une tuile : 4 lignes au plus, sans les lignes vides ni les cases cochées (une liste montre ses premières
 * cases non cochées). `more` : il reste des lignes non montrées.
 */
export function notePreview(note: NotepadNote, max = 4): { lines: NoteLine[]; more: boolean } {
  const all = parseNoteBody(note.body).filter((l) => l.text.trim() && !(l.kind === "check" && l.done));
  return { lines: all.slice(0, max), more: all.length > max };
}

/** Nombre de cases d'une note et combien sont cochées (0 case : ce n'est pas une liste). */
export function noteChecks(note: NotepadNote) {
  const checks = parseNoteBody(note.body).filter((l) => l.kind === "check" && l.text.trim());
  return { total: checks.length, done: checks.filter((l) => l.done).length };
}

/** Horodatage local d'une note : "YYYY-MM-DD HH:MM:SS" (heure du téléphone, pour l'heure et le jour affichés). */
export function noteStampOf(now: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}:${p(now.getMinutes())}:${p(now.getSeconds())}`;
}

/** Jour d'un horodatage de note. */
export const noteDay = (stamp: string): DayKey => stamp.slice(0, 10);

/** Quand affiché sur une tuile : l'heure si c'est aujourd'hui, sinon la date (« 12 déc. », avec l'année si autre). */
export function noteWhen(stamp: string, today: DayKey): string {
  const day = noteDay(stamp);
  if (day === today) return stamp.slice(11, 16);
  return fromKey(day).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" as const } : {}),
  });
}

/** Titre à montrer : le titre, sinon la première ligne non vide, sinon « Note sans titre ». */
export function noteTitle(note: NotepadNote): string {
  if (note.title.trim()) return note.title.trim();
  const first = parseNoteBody(note.body).find((l) => l.text.trim());
  return first ? first.text.trim() : "Note sans titre";
}

/** La note contient la recherche (titre ou texte, sans tenir compte des accents ni des majuscules). */
export function noteMatches(note: NotepadNote, query: string): boolean {
  const q = fold(query.trim());
  if (!q) return true;
  const text = [note.title, ...parseNoteBody(note.body).map((l) => l.text)].join("\n");
  return fold(text).includes(q);
}

/** Écran Bloc-notes : épinglées puis récentes, la dernière modifiée d'abord, filtrées par la recherche. */
export function notepadSections(notes: readonly NotepadNote[], query = "") {
  const list = notes.filter((n) => noteMatches(n, query)).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0));
  return { pinned: list.filter((n) => n.pinned), recent: list.filter((n) => !n.pinned) };
}

/**
 * Répartit les tuiles sur deux colonnes de hauteur variable : chaque tuile va dans la colonne la plus courte
 * (hauteur estimée d'après ses lignes), pour que les colonnes restent à peu près égales, dans l'ordre de lecture.
 */
export function twoColumns<T>(items: readonly T[], weight: (item: T) => number): [T[], T[]] {
  const cols: [T[], T[]] = [[], []];
  const h = [0, 0];
  for (const it of items) {
    const i = h[1] < h[0] ? 1 : 0;
    cols[i].push(it);
    h[i] += weight(it);
  }
  return cols;
}

/** Poids d'une tuile pour `twoColumns` : titre, lignes d'aperçu, date. */
export function tileWeight(note: NotepadNote): number {
  const { lines, more } = notePreview(note);
  return 2 + lines.reduce((s, l) => s + Math.min(3, Math.ceil((l.text.length || 1) / 18)), 0) + (more ? 1 : 0);
}
