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
  return noteDay(stamp) === today ? stamp.slice(11, 16) : noteDate(stamp, today);
}

/** Date seule d'un horodatage (« 12 déc. », avec l'année si ce n'est pas celle d'aujourd'hui). */
export function noteDate(stamp: string, today: DayKey): string {
  const day = noteDay(stamp);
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

/**
 * Icônes d'une note (lot 23b, maquette `docs/maquettes/lot23-tuiles-icones.jpg`), dans l'ordre du choix : clé gardée
 * en base → nom de l'icône au trait (collection d'icônes Google, expo-symbols). Une clé inconnue n'affiche rien.
 */
export const NOTE_ICONS = [
  ["panier", "shopping_cart"],
  ["livres", "book_5"],
  ["idee", "lightbulb"],
  ["document", "list_alt_check"],
  ["cle", "key"],
  ["etudes", "school"],
  ["travail", "work"],
  ["sport", "exercise"],
  ["repas", "restaurant"],
  ["voyage", "flight"],
  ["cadeau", "redeem"],
  ["film", "movie"],
  ["coeur", "favorite"],
  ["maison", "home"],
  ["argent", "euro"],
  ["telephone", "smartphone"],
  ["musique", "music_note"],
] as const;

export type NoteIcon = (typeof NOTE_ICONS)[number][0];

/** Nom de l'icône au trait d'une clé, null si aucune ou inconnue. */
export const noteIconSymbol = (key: string | null | undefined) => NOTE_ICONS.find(([k]) => k === key)?.[1] ?? null;

/**
 * Éditeur d'une note : blocs de texte libre (plusieurs lignes) et cases à cocher (une ligne), dans l'ordre.
 * Des lignes de texte qui se suivent forment un seul bloc. `key` : identifiant stable pour l'affichage.
 */
export type NoteBlock = { key: string; kind: "text" | "check"; text: string; done: boolean };

let blockSeq = 0;
const blockKey = () => `b${++blockSeq}`;

export function toBlocks(body: string): NoteBlock[] {
  const out: NoteBlock[] = [];
  for (const l of parseNoteBody(body)) {
    const last = out[out.length - 1];
    if (l.kind === "text" && last?.kind === "text") last.text += `\n${l.text}`;
    else out.push({ key: blockKey(), kind: l.kind, text: l.text, done: l.done });
  }
  return out.length ? out : [{ key: blockKey(), kind: "text", text: "", done: false }];
}

export const fromBlocks = (blocks: readonly NoteBlock[]) =>
  blocks.map((b) => (b.kind === "check" ? `[${b.done ? "x" : " "}] ${b.text.replace(/\n/g, " ")}` : b.text)).join("\n");

/** Rien d'écrit : ni titre ni texte (une note vide n'est pas gardée). */
export const isBlankNote = (title: string, blocks: readonly NoteBlock[]) => !title.trim() && blocks.every((b) => !b.text.trim());

/** Fin de la partie active : position de la première case cochée du groupe de fin (cochées en fin de liste). */
function activeEnd(blocks: readonly NoteBlock[]) {
  let i = blocks.length;
  while (i > 0 && blocks[i - 1].kind === "check" && blocks[i - 1].done) i--;
  return i;
}

/**
 * Coche ou décoche une case : cochée, elle part en fin de liste (barrée) ; décochée, elle revient juste avant les
 * cases cochées. Renvoie une nouvelle liste.
 */
export function toggleBlock(blocks: readonly NoteBlock[], key: string): NoteBlock[] {
  const b = blocks.find((x) => x.key === key);
  if (!b || b.kind !== "check") return [...blocks];
  const rest = blocks.filter((x) => x.key !== key);
  const moved = { ...b, done: !b.done };
  if (moved.done) return [...rest, moved];
  const at = activeEnd(rest);
  return [...rest.slice(0, at), moved, ...rest.slice(at)];
}

/**
 * Nouvelle case vide : après la case `after` (touche Entrée dans une case), sinon à la fin de la partie active
 * (bouton « Case à cocher ») ; un bloc de texte vide à cet endroit devient la case. Renvoie la liste et la clé.
 */
export function addCheckBlock(blocks: readonly NoteBlock[], after?: string): { blocks: NoteBlock[]; key: string } {
  const list = [...blocks];
  let at = after ? list.findIndex((x) => x.key === after) + 1 : activeEnd(list);
  if (at <= 0) at = after ? list.length : at;
  const prev = list[at - 1];
  if (!after && prev?.kind === "text" && !prev.text.trim()) {
    list[at - 1] = { ...prev, kind: "check", text: "", done: false };
    return { blocks: list, key: prev.key };
  }
  const nb: NoteBlock = { key: blockKey(), kind: "check", text: "", done: false };
  list.splice(at, 0, nb);
  return { blocks: list, key: nb.key };
}

/** Retire un bloc (case vide effacée) ; renvoie la liste et le bloc qui reprend le curseur (celui d'avant). */
export function removeBlock(blocks: readonly NoteBlock[], key: string): { blocks: NoteBlock[]; focus: string | null } {
  const i = blocks.findIndex((x) => x.key === key);
  if (i < 0) return { blocks: [...blocks], focus: null };
  const list = blocks.filter((x) => x.key !== key);
  if (!list.length) list.push({ key: blockKey(), kind: "text", text: "", done: false });
  return { blocks: list, focus: list[Math.max(0, i - 1)].key };
}

/** « Créée le 20 déc. · modifiée à 09:30 » (ou « modifiée le 21 déc. ») ; sans modification après la création, la date seule. */
export function noteDates(note: Pick<NotepadNote, "createdAt" | "updatedAt">, today: DayKey): string {
  const created = `Créée le ${noteDate(note.createdAt, today)}`;
  if (note.updatedAt.slice(0, 16) <= note.createdAt.slice(0, 16)) return created;
  const when = noteWhen(note.updatedAt, today);
  return `${created} · modifiée ${noteDay(note.updatedAt) === today ? `à ${when}` : `le ${when}`}`;
}

/**
 * Lot 23c : notes du bloc-notes créées ou modifiées ce jour-là, pour « Notes du jour », avec leur heure
 * (dernière modification si elle est de ce jour, sinon création), de la plus ancienne à la plus récente.
 * Une note n'apparaît qu'aux jours de sa création et de sa dernière modification (l'appli ne garde que la dernière).
 */
export function notepadOfDay(notes: readonly NotepadNote[], day: DayKey): { note: NotepadNote; time: string }[] {
  return notes
    .filter((n) => noteDay(n.createdAt) === day || noteDay(n.updatedAt) === day)
    .map((n) => ({ note: n, time: (noteDay(n.updatedAt) === day ? n.updatedAt : n.createdAt).slice(11, 16) }))
    .sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}
