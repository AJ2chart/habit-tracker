// Importer un programme collé depuis Claude (lot 57d1) : lecture du texte, heures par jour, ce qui change d'une semaine
// à l'autre, et les deux messages à partager (demander un programme, renvoyer les erreurs).
import { baseName } from "./climb";
import { exerciseKey, exerciseTypeOf, findExercise, guessExerciseType } from "./exercises";
import { usualHour } from "./new-plan";
import { lastTime, TYPE_TABS } from "./plan-edit";
import { deloadPairs, withoutVariant } from "./plan-weeks";
import { parseProgram, toMin, WEEKDAYS_FR, type ImportedProgram, type ImportedSession } from "./program-import";
import { isDeload } from "./seances";
import { PROGRAM_FORMAT } from "./program-format";
import type { Data, DayKey, Exercise, Plan } from "./types";

// ——— Le texte collé ———

export type Paste =
  | { state: "vide" }
  | { state: "ok"; program: ImportedProgram }
  /** `cut` : il en manque un bout, ou ce n'est pas un programme ; `errors` : à renvoyer à Claude */
  | { state: "faux"; cut?: "rien" | "bout"; errors: string[] };

/**
 * Le programme dans la réponse de Claude : de la première accolade à celle qui la ferme, sans les phrases autour.
 * `whole` faux : elle n'est jamais fermée. null : pas de programme dans ce texte.
 */
export function programText(text: string): { json: string; whole: boolean } | null {
  const from = text.search(/\{\s*"/);
  if (from < 0) return null;
  let depth = 0;
  let quoted = false;
  for (let i = from; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === "\\") i++;
      // Un guillemet oublié ne va pas plus loin que sa ligne : l'erreur sera dite avec son numéro.
      else if (ch === '"' || ch === "\n") quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return { json: text.slice(from, i + 1), whole: true };
  }
  return { json: text.slice(from), whole: false };
}

export function readPaste(text: string): Paste {
  if (!text.trim()) return { state: "vide" };
  const found = programText(text);
  if (!found) return { state: "faux", cut: "rien", errors: [] };
  const r = parseProgram(found.json);
  if (r.ok) return { state: "ok", program: r.program };
  // Une accolade oubliée au milieu est dite avec sa ligne ; seule une erreur à la toute fin est un texte coupé.
  const cut = !found.whole && r.errors[0].startsWith(`Ligne ${found.json.split("\n").length} : `);
  return { state: "faux", ...(cut ? { cut: "bout" as const } : {}), errors: r.errors };
}

// ——— Une heure par jour ———

/** Une ligne du récapitulatif : une séance d'un jour, la même toutes les semaines ou presque. */
export interface PlanRow {
  key: string;
  /** 0 = lundi … 6 = dimanche */
  weekday: number;
  /** « Pull A », ou « Pull A, Pull B » si elles alternent */
  name: string;
  /** Nombre d'exercices ; null s'il change d'une semaine à l'autre */
  exercises: number | null;
  /** Heure proposée ; '' = sans heure */
  hour: string;
  /** Rang des séances du programme (`ImportedProgram.sessions`) */
  sessions: number[];
  /** La plus longue, en minutes */
  min: number;
}

/** « Push A · S3 » et « Push A deload » sont des Push A. */
const plain = (name: string) => baseName(withoutVariant(name)).replace(/\s*[-–—(]*\s*d[ée]load\s*\)?\s*$/i, "").trim() || name.trim();

const nameOf = (p: ImportedProgram, s: ImportedSession) => plain(p.models.find((m) => m.key === s.model)?.name ?? s.model);

/** La valeur la plus fréquente ; à égalité, la première. */
const most = <T>(list: T[]): T => list.reduce((a, b) => (list.filter((x) => x === b).length > list.filter((x) => x === a).length ? b : a));

/**
 * Lignes du récapitulatif, dans l'ordre de la semaine : une par jour ; un jour à plusieurs séances en a une pour chacune.
 * L'heure est celle du fichier, sinon l'heure habituelle de cette séance dans le dernier programme ; elle reste vide si
 * elle tombait sur une autre séance du même jour. `propose` faux (tableau) : une séance sans heure l'est exprès.
 */
export function planRows(p: ImportedProgram, data: Data, last: Plan | null, propose = true): PlanRow[] {
  const rows: PlanRow[] = [];
  for (let weekday = 0; weekday < 7; weekday++) {
    const list = p.sessions.map((s, i) => ({ s, i, name: nameOf(p, s) })).filter((x) => x.s.weekday === weekday);
    const several = new Set(list.map((x) => x.s.week)).size < list.length;
    const groups = new Map<string, typeof list>();
    const seen = new Map<string, number>();
    for (const x of list) {
      const same = `${x.s.week}|${exerciseKey(x.name)}`;
      const nth = seen.get(same) ?? 0;
      seen.set(same, nth + 1);
      const key = several ? `${weekday}|${exerciseKey(x.name)}|${nth}` : `${weekday}`;
      groups.set(key, [...(groups.get(key) ?? []), x]);
    }
    const day = [...groups].map(([key, g]): PlanRow => {
      const names = [...new Map(g.map((x) => [exerciseKey(x.name), x.name])).values()];
      const counts = new Set(g.map((x) => p.models.find((m) => m.key === x.s.model)?.exercises.length ?? 0));
      const hours = g.flatMap((x) => (x.s.time ? [x.s.time] : []));
      return {
        key,
        weekday,
        name: names.join(", "),
        exercises: counts.size === 1 ? [...counts][0] : null,
        hour: hours.length ? most(hours) : "",
        sessions: g.map((x) => x.i),
        min: Math.max(...g.map((x) => x.s.durationMin)),
      };
    });
    for (const r of day) {
      if (r.hour || !propose) continue;
      const hour = usualHour(data, last, r.name);
      const from = toMin(hour);
      const free = day.every((o) => !o.hour || from + r.min <= toMin(o.hour) || toMin(o.hour) + o.min <= from);
      if (free && from + r.min <= 24 * 60) r.hour = hour;
    }
    rows.push(...day.sort((a, b) => (a.hour || "99").localeCompare(b.hour || "99")));
  }
  return rows;
}

/** L'heure ferait finir la séance après minuit : phrase à montrer sous la ligne, '' sinon. */
export const lateRow = (r: PlanRow) => (r.hour && toMin(r.hour) + r.min > 24 * 60 ? "Elle finirait après minuit. Choisis plus tôt." : "");

/** Les heures des lignes, posées sur toutes les semaines. */
export function withHours(p: ImportedProgram, rows: PlanRow[]): ImportedProgram {
  const hours = new Map(rows.flatMap((r) => r.sessions.map((i): [number, string | null] => [i, r.hour || null])));
  return { ...p, sessions: p.sessions.map((s, i) => ({ ...s, time: hours.has(i) ? hours.get(i)! : s.time })) };
}

// ——— Ce qui change d'une semaine à l'autre ———

/** « semaine 3 », « semaines 1, 3 et 5 », « semaines 3 à 6 » */
export function weeksLabel(weeks: number[]): string {
  const l = [...new Set(weeks)].sort((a, b) => a - b);
  if (l.length === 1) return `semaine ${l[0]}`;
  if (l.length > 2 && l[l.length - 1] - l[0] === l.length - 1) return `semaines ${l[0]} à ${l[l.length - 1]}`;
  return `semaines ${l.slice(0, -1).join(", ")} et ${l[l.length - 1]}`;
}

/**
 * Une phrase par différence, dans l'ordre : semaines allégées, exercices, jours. [] : les semaines sont identiques.
 * `weeksOn` : nombre de semaines où ce jour est attendu (un programme entamé n'a plus ses premiers jours).
 */
export function weekChanges(p: ImportedProgram, rows: PlanRow[], weeksOn: (weekday: number) => number = () => p.weeks): string[] {
  const out: string[] = [];
  const model = (s: ImportedSession) => p.models.find((m) => m.key === s.model)!;
  // Même règle que l'import (`foldDeloadModels`) : la version allégée d'une séance met sa semaine en allégée.
  const pairs = deloadPairs(p.models.map((m) => ({ id: m.key, name: m.name })));
  const folded = new Set(pairs.map((x) => x.deload.id));
  const light = p.sessions.filter((s) => folded.has(s.model) || p.deloadWeeks?.includes(s.week)).map((s) => s.week);
  if (light.length) out.push(`${weeksLabel(light).replace(/^s/, "S")} allégée${new Set(light).size > 1 ? "s" : ""}.`);

  // Exercices d'une même séance : ce qui diffère de la fois d'avant, séances allégées à part.
  const byName = new Map<string, { name: string; list: ImportedSession[] }>();
  for (const s of p.sessions) {
    if (folded.has(s.model) || isDeload(model(s).name)) continue;
    const name = nameOf(p, s);
    const key = exerciseKey(name);
    byName.set(key, { name: byName.get(key)?.name ?? name, list: [...(byName.get(key)?.list ?? []), s] });
  }
  for (const { name, list } of byName.values()) {
    const sorted = [...list].sort((a, b) => a.week - b.week || a.weekday - b.weekday);
    const sig = (s: ImportedSession) => JSON.stringify(model(s).exercises);
    const weeks = sorted.filter((s, i) => i > 0 && sig(s) !== sig(sorted[i - 1])).map((s) => s.week);
    if (weeks.length) out.push(`${name} change en ${weeksLabel(weeks)}.`);
  }

  // Jours : une séance qui n'est pas là toutes les semaines, ou qui en remplace une autre.
  for (const r of rows) {
    const at = new Map<string, { name: string; weeks: number[] }>();
    for (const i of r.sessions) {
      const name = nameOf(p, p.sessions[i]);
      const key = exerciseKey(name);
      at.set(key, { name, weeks: [...(at.get(key)?.weeks ?? []), p.sessions[i].week] });
    }
    const total = r.sessions.length;
    if (at.size === 1 && total === weeksOn(r.weekday)) continue;
    const day = WEEKDAYS_FR[r.weekday];
    out.push(`${day.charAt(0).toUpperCase()}${day.slice(1)}\u00a0: ${[...at.values()].map((x) => `${x.name} ${weeksLabel(x.weeks)}`).join(", ")}.`);
  }
  return out;
}

// ——— Messages partagés avec Claude ———

/** Exercices déjà faits, ou du dernier programme, avec la dernière fois ; rangés par type. */
export function exerciseLines(data: Data, today: DayKey, last: Plan | null): string[] {
  const all = new Map<string, { e: Exercise; mine: boolean }>();
  for (const p of data.programs)
    for (const e of p.exercises) {
      const key = `${exerciseKey(e.name)}|${e.kind}`;
      const mine = !!last && p.planId === last.id;
      if (!all.has(key) || (mine && !all.get(key)!.mine)) all.set(key, { e, mine });
    }
  const typeOf = (e: Exercise) => {
    const known = findExercise(data.measureTypes, e.name, e.kind);
    return known ? exerciseTypeOf(known) : guessExerciseType(e.name);
  };
  return [...all.values()]
    .map(({ e, mine }) => ({ name: e.name.trim(), mine, done: lastTime(data, { id: "", date: today, programId: null }, e), rank: TYPE_TABS.findIndex((t) => t === typeOf(e)) }))
    .filter((x) => x.done || x.mine)
    .sort((a, b) => (a.rank < 0 ? 9 : a.rank) - (b.rank < 0 ? 9 : b.rank) || a.name.localeCompare(b.name, "fr"))
    .map((x) => (x.done ? `- ${x.name} : ${x.done}` : `- ${x.name}`));
}

/** « Demander un programme à Claude » : les questions à poser d'abord, les exercices de l'utilisateur, le mode d'emploi. `aim` : le but à atteindre (lot 62e1). */
export function askClaude(data: Data, today: DayKey, last: Plan | null, aim = ""): string {
  const lines = exerciseLines(data, today, last);
  return [
    "Prépare-moi un programme de sport pour mon appli Aube.",
    ...(aim ? [aim] : []),
    `Avant de l’écrire, pose-moi tes questions : ${aim ? "" : "objectif, "}nombre de semaines, jours disponibles, durée d’une séance, matériel, ce que je veux garder ou éviter.`,
    "Une fois d’accord, donne le programme entier dans un seul bloc de code, au format décrit plus bas.",
    ...(lines.length ? ["", "Mes exercices, avec ce que j’ai fait la dernière fois. Quand tu en reprends un, écris exactement ce nom :", ...lines] : []),
    "",
    PROGRAM_FORMAT,
  ].join("\n");
}

/** « Envoyer à Claude » : les erreurs du texte collé. */
export const fixForClaude = (errors: string[]) =>
  ["Aube n’a pas pu lire ce programme. Corrige-le, puis redonne-le en entier dans un seul bloc de code.", "La ligne 1 est celle de la première accolade.", "", ...errors.map((e) => `- ${e}`)].join("\n");
