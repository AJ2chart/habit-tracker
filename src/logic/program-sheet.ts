import { addDays, fromKey, weekday } from "./dates";
import { asExerciseType, exerciseKey, exerciseTypeOf, findExercise, guessExerciseType } from "./exercises";
import { DEFAULT_SESSION_MIN, MAX_PLAN_WEEKS, parseHour, toHM, toMin, WEEKDAYS_FR } from "./program-import";
import { formatSeconds } from "./timer";
import { readXlsx, type Cell, type ReadRow, type SheetSpec } from "./xlsx";
import { EXERCISE_TYPES, type Data, type DayKey, type Exercise, type ExerciseKind, type ExerciseType, type MeasureType, type Plan, type Slot } from "./types";
import { formatDistance, MAX_DISTANCE_KM, MAX_LOAD_KG, MAX_SETS, NOTE_MAX, parseDuration, type ExerciseValue } from "./workout";

// ——— Lot P2a : un programme en tableau (une ligne par exercice), modèle à remplir pour le réimport (P2b) ———

export const PLAN_SHEET_COLUMNS = ["Semaine", "Jour", "Heure", "Séance", "Exercice", "Type", "Séries", "Reps / durée / distance", "kg", "Repos (s)", "Note"];
const WIDTHS = [9, 11, 8, 22, 26, 10, 7, 22, 7, 10, 36];

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Colonne « Reps / durée / distance » : un nombre pour des répétitions, un texte pour le reste
 * (« 45 s », « 1 min 30 », « 5 km », « 400 m », « intervalles ») : Excel ne le transforme pas en heure.
 */
export function exerciseTargetCell(e: Pick<Exercise, "kind" | "target">): Cell {
  if (e.kind === "reps") return e.target;
  if (e.kind === "duree") return formatSeconds(e.target);
  if (e.kind === "distance") return formatDistance(e.target);
  return "intervalles";
}

/** Type d'un exercice nommé dans un tableau : celui de l'appli, sinon deviné. */
function sheetType(types: MeasureType[], name: string, kind: ExerciseKind): ExerciseType | null {
  const known = findExercise(types, name, kind);
  return known ? exerciseTypeOf(known) : guessExerciseType(name, kind === "distance" ? "m" : "");
}

/** Numéro de semaine (1 = semaine du lundi de départ) d'une date du programme. */
export const planWeekOf = (plan: Pick<Plan, "start">, date: string) =>
  Math.floor(Math.round((fromKey(date).getTime() - fromKey(plan.start).getTime()) / 86400000) / 7) + 1;

/**
 * Lignes du tableau d'un programme : toutes ses séances (faites ou à venir), dans l'ordre des dates,
 * une ligne par exercice de leur modèle. Une séance sans modèle connu garde une ligne sans exercice.
 */
export function planSheetRows(data: Pick<Data, "slots" | "programs" | "measureTypes">, plan: Plan): Cell[][] {
  const sessions = Object.values(data.slots)
    .flat()
    .filter((s) => s.planId === plan.id && !s.skipped)
    .sort((a, b) => (a.date + (a.start || "99")).localeCompare(b.date + (b.start || "99")));
  const rows: Cell[][] = [];
  for (const s of sessions) {
    const base: Cell[] = [planWeekOf(plan, s.date), capital(WEEKDAYS_FR[(weekday(s.date) + 6) % 7]), s.start || null, s.title.trim()];
    const model = data.programs.find((p) => p.id === s.programId);
    if (!model?.exercises.length) {
      rows.push(base);
      continue;
    }
    for (const e of model.exercises)
      rows.push([...base, e.name, sheetType(data.measureTypes, e.name, e.kind), e.kind === "intervalles" ? 1 : e.sets, exerciseTargetCell(e), e.kind === "reps" && e.load ? e.load : null, e.kind === "intervalles" ? null : e.restSec, e.note?.trim() || null]);
  }
  return rows;
}

/** Nom du fichier : « Prépa 10 km.xlsx » (caractères interdits dans un nom de fichier retirés). */
export const planSheetFileName = (plan: Pick<Plan, "name">) => `${plan.name.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim() || "Programme"}.xlsx`;

const HELP: string[] = [
  "Carnet d'aube · programme en tableau",
  "",
  "Une ligne par exercice. Les lignes d'une même séance répètent Semaine, Jour, Heure et Séance.",
  "Semaine : 1 = semaine du lundi de départ du programme.",
  "Jour : Lundi … Dimanche.",
  "Heure : 18:30, ou vide pour une séance sans heure fixe.",
  "Séance : nom du modèle de séance (ex. Push A). Un nom qui contient « deload » (Push A deload) met sa semaine en deload, avec le modèle Push A.",
  "Semaine deload : le tableau garde les séries normales ; l'appli en retire une par exercice pendant cette semaine.",
  "Type : Push, Pull, Jambes (ou Legs), Gainage ou Cardio. Un seul par exercice : le changer ici le change dans toute l'appli ; vide = inchangé.",
  "Séries : nombre de séries.",
  "Reps / durée / distance : 12 (répétitions), 45 s ou 1 min 30 (durée), 5 km ou 400 m (distance), intervalles (séquence gardée dans l'appli).",
  "kg : charge en kilos, vide = sans charge.",
  "Repos (s) : repos entre les séries, en secondes (90 = 1 min 30).",
  "Note : consigne courte (facultatif).",
];

/** Feuille masquée qui porte le numéro du programme : le tableau relu sait de quel programme il vient (lot 57d2). */
const ID_SHEET = "Aube";

/** Classeur d'un programme : feuille « Programme », feuille « Aide », puis le numéro du programme, masqué. */
export function planWorkbook(data: Pick<Data, "slots" | "programs" | "measureTypes">, plan: Plan): SheetSpec[] {
  return [
    { name: "Programme", rows: [PLAN_SHEET_COLUMNS, ...planSheetRows(data, plan)], widths: WIDTHS, header: true },
    { name: "Aide", rows: HELP.map((l) => [l]), widths: [110] },
    { name: ID_SHEET, rows: [["Numéro du programme, ne pas modifier", plan.id]], hidden: true },
  ];
}

// ——— Lot P2b : relire un tableau modifié (Excel, LibreOffice…) et remplacer les séances à venir ———

const MAX_ROWS_SESSIONS = 400;
const MAX_ERRORS = 8;

/** Texte sans accents, en minuscules, sans espaces ni ponctuation (« Reps / durée » → « repsduree »). */
const flat = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

type Col = "week" | "day" | "time" | "session" | "name" | "type" | "sets" | "target" | "load" | "rest" | "note";
/** En-têtes reconnus (début du nom, sans accents ni majuscules) : l'ordre des colonnes peut changer. */
const HEADERS: [Col, string[]][] = [
  ["week", ["semaine"]],
  ["day", ["jour"]],
  ["time", ["heure"]],
  ["session", ["seance", "modele"]],
  ["name", ["exercice"]],
  ["type", ["type"]],
  ["sets", ["serie"]],
  ["target", ["reps", "repetition", "objectif"]],
  ["load", ["kg", "charge"]],
  ["rest", ["repos"]],
  ["note", ["note", "consigne"]],
];
const REQUIRED: [Col, string][] = [
  ["week", "Semaine"],
  ["day", "Jour"],
  ["session", "Séance"],
  ["name", "Exercice"],
  ["target", "Reps / durée / distance"],
];

/** Une ligne d'exercice lue ; `intervals` : exercice en intervalles, dont la séquence est reprise dans l'appli. */
export interface SheetExercise {
  line: number;
  name: string;
  kind: ExerciseValue["kind"];
  sets: number;
  target: number;
  restSec: number;
  load: number | null;
  note: string;
  /** Colonne Type (lot P3b) ; absent = case vide */
  type?: ExerciseType;
}

export interface SheetSession {
  /** Ligne de la première ligne d'exercice de la séance */
  line: number;
  week: number;
  /** 0 = lundi … 6 = dimanche */
  weekday: number;
  /** "HH:MM", ou null = sans heure */
  time: string | null;
  title: string;
  exercises: SheetExercise[];
}

/** `planId` : numéro du programme exporté ; null dans un fichier d'avant le lot 57d2 */
export type SheetCheck = { ok: true; sessions: SheetSession[]; planId: string | null } | { ok: false; errors: string[] };

const asText = (v: Cell) => (v == null ? "" : typeof v === "number" ? String(v) : v.trim());
/** Nombre d'une cellule : nombre d'Excel, ou texte « 42,5 ». */
const asNumber = (v: Cell): number | null => {
  if (typeof v === "number") return v;
  const t = asText(v).replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};
/** Fraction de jour d'Excel (« 1:30 » tapé devient 0,0625) → secondes, en lisant les h:mm d'Excel comme des min:s. */
const fractionToSec = (v: number) => Math.round(v * 24 * 60);

/** Heure d'une cellule : « 18:30 », « 18h », heure reconnue par Excel (fraction de jour), ou 18. */
export function sheetHour(v: Cell): string | null | undefined {
  if (v == null || asText(v) === "") return null;
  if (typeof v === "number") {
    if (v >= 0 && v < 1) {
      const m = Math.round(v * 24 * 60) % (24 * 60);
      return toHM(m);
    }
    return Number.isInteger(v) && v >= 0 && v <= 23 ? toHM(v * 60) : undefined;
  }
  return parseHour(v.replace(/^(\d{1,2}:\d{2}):\d{2}$/, "$1")) ?? undefined;
}

/** Colonne « Reps / durée / distance » : 12 (reps), « 45 s » / « 1:30 » (durée), « 5 km » / « 400 m » (distance), « intervalles ». */
export function sheetTarget(v: Cell): { kind: ExerciseValue["kind"]; target: number } | null {
  if (typeof v === "number") {
    if (Number.isInteger(v) && v >= 1 && v <= 9999) return { kind: "reps", target: v };
    if (v > 0 && v < 1) {
      const sec = fractionToSec(v);
      return sec > 0 ? { kind: "duree", target: sec } : null;
    }
    return null;
  }
  const t = asText(v).toLowerCase();
  if (!t) return null;
  if (flat(t) === "intervalles" || flat(t) === "intervalle") return { kind: "intervalles", target: 0 };
  if (/^\d{1,4}$/.test(t)) return Number(t) >= 1 ? { kind: "reps", target: Number(t) } : null;
  const d = /^(\d+(?:[.,]\d+)?)\s*(km|m)$/.exec(t);
  if (d) {
    const m = Math.round(Number(d[1].replace(",", ".")) * (d[2] === "km" ? 1000 : 1));
    return m >= 10 && m <= MAX_DISTANCE_KM * 1000 ? { kind: "distance", target: m } : null;
  }
  const sec = parseDuration(t);
  return sec && sec <= 3 * 3600 ? { kind: "duree", target: sec } : null;
}

/** Repos : secondes (90), durée (« 1 min 30 », « 1:30 ») ; vide = 0. */
function sheetRest(v: Cell): number | null {
  if (v == null || asText(v) === "") return 0;
  if (typeof v === "number") {
    if (Number.isInteger(v) && v >= 0 && v <= 3 * 3600) return v;
    return v > 0 && v < 1 ? fractionToSec(v) : null;
  }
  return parseDuration(v);
}

function sheetDay(v: Cell): number {
  if (typeof v === "number") return Number.isInteger(v) && v >= 1 && v <= 7 ? v - 1 : -1;
  const t = flat(asText(v));
  if (/^[1-7]$/.test(t)) return Number(t) - 1;
  return WEEKDAYS_FR.findIndex((d) => t === d || (t.length >= 3 && d.startsWith(t)));
}

/**
 * Lit le tableau d'un programme (feuille « Programme », sinon la première) : une séance par groupe de lignes de même
 * Semaine, Jour, Heure et Séance, ses exercices dans l'ordre des lignes. Erreurs en français avec le numéro de ligne d'Excel.
 */
export function parsePlanSheet(bytes: Uint8Array): SheetCheck {
  let sheets;
  try {
    sheets = readXlsx(bytes);
  } catch {
    return { ok: false, errors: ["Ce fichier n’est pas un tableau .xlsx. Dans Excel, enregistre-le au format « Classeur Excel (.xlsx) »."] };
  }
  const sheet = sheets.find((x) => flat(x.name) === "programme") ?? sheets[0];
  if (!sheet || !sheet.rows.length) return { ok: false, errors: ["Le tableau est vide : il faut la ligne d’en-tête (Semaine, Jour…) puis une ligne par exercice."] };
  const [head, ...rows] = sheet.rows;
  const cols = new Map<Col, number>();
  head.cells.forEach((c, i) => {
    const h = flat(asText(c));
    const found = HEADERS.find(([col, names]) => !cols.has(col) && names.some((n) => h.startsWith(n)));
    if (h && found) cols.set(found[0], i);
  });
  const missing = REQUIRED.filter(([col]) => !cols.has(col)).map(([, label]) => `« ${label} »`);
  if (missing.length)
    return { ok: false, errors: [`Ligne ${head.line} : colonne${missing.length > 1 ? "s" : ""} ${missing.join(", ")} introuvable${missing.length > 1 ? "s" : ""} dans l’en-tête. Pars du tableau donné par « Exporter en tableau ».`] };
  const errors: string[] = [];
  const err = (r: ReadRow, msg: string) => {
    if (errors.length < MAX_ERRORS) errors.push(`Ligne ${r.line} : ${msg}`);
  };
  const get = (r: ReadRow, col: Col): Cell => (cols.has(col) ? (r.cells[cols.get(col)!] ?? null) : null);
  const sessions: SheetSession[] = [];
  const byKey = new Map<string, SheetSession>();
  for (const r of rows) {
    const week = asNumber(get(r, "week"));
    const okWeek = week != null && Number.isInteger(week) && week >= 1 && week <= MAX_PLAN_WEEKS;
    if (!okWeek) err(r, `« Semaine » doit être un nombre entier de 1 à ${MAX_PLAN_WEEKS}.`);
    const day = sheetDay(get(r, "day"));
    if (day < 0) err(r, "« Jour » doit être un jour de la semaine (Lundi … Dimanche).");
    const time = sheetHour(get(r, "time"));
    if (time === undefined) err(r, "« Heure » doit s’écrire 18:30, ou rester vide pour une séance sans heure.");
    const title = asText(get(r, "session"));
    if (!title) err(r, "« Séance » vide : le nom du modèle de séance (ex. Push A).");
    const name = asText(get(r, "name"));
    if (!name) err(r, "« Exercice » vide.");
    const typeText = asText(get(r, "type"));
    const type = asExerciseType(typeText);
    if (typeText && !type) err(r, `« Type » doit valoir ${EXERCISE_TYPES.join(", ")}, ou rester vide.`);
    const target = sheetTarget(get(r, "target"));
    if (!target) err(r, "« Reps / durée / distance » : un nombre de répétitions (12), une durée (45 s, 1 min 30), une distance (5 km, 400 m) ou « intervalles ».");
    const setsCell = get(r, "sets");
    const setsNum = setsCell == null ? 1 : asNumber(setsCell);
    const sets = target?.kind === "intervalles" ? 1 : setsNum;
    if (sets == null || !Number.isInteger(sets) || sets < 1 || sets > MAX_SETS) err(r, `« Séries » doit être un nombre entier de 1 à ${MAX_SETS}.`);
    const loadCell = get(r, "load");
    let load: number | null = null;
    if (loadCell != null) {
      load = asNumber(loadCell);
      if (target && target.kind !== "reps" && load) err(r, "« kg » ne va qu’avec des répétitions : laisse la case vide pour une durée, une distance ou des intervalles.");
      else if (load == null || load < 0 || load > MAX_LOAD_KG) err(r, `« kg » doit être un nombre entre 0 et ${MAX_LOAD_KG} (ex. 42,5).`);
      if (!load) load = null;
    }
    const rest = target?.kind === "intervalles" ? 0 : sheetRest(get(r, "rest"));
    if (rest == null || rest > 3 * 3600) err(r, "« Repos (s) » : un nombre de secondes (90) ou une durée (1 min 30).");
    if (!okWeek || day < 0 || time === undefined || !title || !name || !target || sets == null || rest == null) continue;
    const key = `${week}|${day}|${time ?? ""}|${flat(title)}`;
    let session = byKey.get(key);
    if (!session) {
      session = { line: r.line, week: week!, weekday: day, time, title, exercises: [] };
      byKey.set(key, session);
      sessions.push(session);
    }
    session.exercises.push({ line: r.line, name, kind: target.kind, sets: sets!, target: target.target, restSec: rest, load, note: asText(get(r, "note")).slice(0, NOTE_MAX), ...(type ? { type } : {}) });
  }
  // Heure changée sur une partie des lignes : la séance serait coupée en deux. Deux vraies séances du même nom ce jour-là
  // (matin et soir) ont des exercices en commun, pas les deux morceaux d'une seule.
  sessions.forEach((s, i) => {
    const names = new Set(s.exercises.map((e) => exerciseKey(e.name)));
    const cut = sessions.slice(0, i).find((o) => o.week === s.week && o.weekday === s.weekday && flat(o.title) === flat(s.title) && !o.exercises.some((e) => names.has(exerciseKey(e.name))));
    if (cut && errors.length < MAX_ERRORS) errors.push(`Ligne ${s.line} : « ${s.title} » n’a pas la même heure qu’à la ligne ${cut.line}. Mets la même heure sur toutes ses lignes.`);
  });
  if (!errors.length && !sessions.length) errors.push(`Ligne ${head.line + 1} : aucune ligne d’exercice sous l’en-tête.`);
  if (!errors.length && sessions.length > MAX_ROWS_SESSIONS) errors.push(`Ligne ${head.line} : trop de séances (${MAX_ROWS_SESSIONS} au plus).`);
  const id = asText(sheets.find((x) => flat(x.name) === flat(ID_SHEET))?.rows[0]?.cells[1] ?? null);
  return errors.length ? { ok: false, errors } : { ok: true, sessions, planId: id || null };
}

/** Modèle à écrire au réimport : créé (`id` absent), modifié, ou repris tel quel. */
export interface ReimportModel {
  /** Modèle existant du programme repris ou modifié ; absent = nouveau */
  id?: string;
  name: string;
  exercises: ExerciseValue[];
  /** Exercices différents du modèle existant : à réécrire */
  changed: boolean;
}

export interface ReimportSession {
  date: DayKey;
  start: string;
  end: string;
  untimed: boolean;
  /** Index dans `models` */
  model: number;
}

export interface Reimport {
  models: ReimportModel[];
  sessions: ReimportSession[];
  /** Séances à venir non commencées remplacées */
  replaced: number;
  /** Lignes de séances passées, faites ou commencées : ignorées */
  ignored: number;
  weeks: number;
  /** Types d'exercice changés par la colonne Type (lot P3b) */
  types: { name: string; kind: ExerciseKind; type: ExerciseType }[];
}

export type ReimportCheck = { ok: true; value: Reimport } | { ok: false; errors: string[] };

const exerciseSig = (e: Pick<ExerciseValue, "name" | "kind" | "sets" | "target" | "restSec" | "load" | "note">) =>
  JSON.stringify([exerciseKey(e.name), e.kind, e.sets, e.kind === "intervalles" ? 0 : e.target, e.restSec, e.load ?? null, (e.note ?? "").trim()]);
const listSig = (list: Pick<ExerciseValue, "name" | "kind" | "sets" | "target" | "restSec" | "load" | "note">[]) => JSON.stringify(list.map(exerciseSig));

type AddError = (line: number, msg: string) => void;
/** Garde les premières erreurs, avec leur ligne d'Excel. */
export const sheetErrors = (): { errors: string[]; err: AddError } => {
  const errors: string[] = [];
  return { errors, err: (line, msg) => void (errors.length < MAX_ERRORS && errors.push(`Ligne ${line} : ${msg}`)) };
};

/** Exercices de chaque séance ; un exercice « intervalles » reprend la séquence du même nom, du programme `planId` d'abord. */
export function sheetExercises(data: Pick<Data, "programs">, planId: string | null, sessions: SheetSession[], err: AddError): Map<SheetSession, ExerciseValue[]> {
  const known = [...data.programs].sort((a, b) => Number(b.planId === planId) - Number(a.planId === planId)).flatMap((p) => p.exercises).filter((e) => e.kind === "intervalles");
  const exercisesOf = new Map<SheetSession, ExerciseValue[]>();
  for (const s of sessions) {
    const list: ExerciseValue[] = [];
    for (const e of s.exercises) {
      if (e.kind !== "intervalles") {
        list.push({ name: e.name, kind: e.kind, sets: e.sets, target: e.target, restSec: e.restSec, load: e.kind === "reps" ? e.load : null, note: e.note, intervals: null });
        continue;
      }
      const same = known.find((x) => x.intervals && exerciseKey(x.name) === exerciseKey(e.name));
      if (!same?.intervals) {
        err(e.line, `« ${e.name} » en intervalles n’existe pas encore dans l’appli : crée sa séquence dans l’appli (modèle de séance) ou en JSON, puis réimporte.`);
        continue;
      }
      list.push({ name: e.name, kind: "intervalles", sets: 1, target: same.target, restSec: 0, load: null, note: e.note, intervals: same.intervals });
    }
    exercisesOf.set(s, list);
  }
  return exercisesOf;
}

/** Durée d'une séance : celle d'une séance du même nom parmi `slots`, sinon la durée par défaut. */
export function sheetLength(slots: Slot[], title: string): number {
  const same = slots.find((u) => flat(u.title) === flat(title) && u.start && u.end && toMin(u.end) > toMin(u.start));
  return same ? toMin(same.end) - toMin(same.start) : DEFAULT_SESSION_MIN;
}

export const lateSession = (s: SheetSession) => `la séance « ${s.title} » de ${s.time} finirait après minuit : avance l’heure.`;

export interface SheetVariant {
  name: string;
  sig: string;
  exercises: ExerciseValue[];
  sessions: SheetSession[];
}

/** Variantes d'une même séance : la plus fréquente garde le nom (à égalité, la première), les autres « Push A · S3 ». */
export function sheetVariants(sessions: SheetSession[], exercisesOf: Map<SheetSession, ExerciseValue[]>): SheetVariant[] {
  const out: SheetVariant[] = [];
  const usedNames = new Set<string>();
  for (const t of new Set(sessions.map((s) => flat(s.title)))) {
    const variants: { sig: string; sessions: SheetSession[] }[] = [];
    for (const s of sessions.filter((x) => flat(x.title) === t)) {
      const sig = listSig(exercisesOf.get(s)!);
      const v = variants.find((x) => x.sig === sig);
      if (v) v.sessions.push(s);
      else variants.push({ sig, sessions: [s] });
    }
    const main = variants.reduce((a, b) => (b.sessions.length > a.sessions.length ? b : a));
    for (const v of variants) {
      const first = v.sessions[0];
      let name = v === main ? first.title : `${first.title} · S${first.week}`;
      for (let n = 2; usedNames.has(flat(name)); n++) name = `${first.title} · S${first.week} (${n})`;
      usedNames.add(flat(name));
      out.push({ ...v, name, exercises: exercisesOf.get(first)! });
    }
  }
  return out;
}

/** Colonne Type : seulement ce qui diffère du type actuel. Un exercice répété sur dix lignes et corrigé sur une seule change. */
export function sheetTypes(data: Pick<Data, "measureTypes">, sessions: SheetSession[]): Reimport["types"] {
  const types = new Map<string, Reimport["types"][number]>();
  for (const e of sessions.flatMap((s) => s.exercises)) {
    const key = `${exerciseKey(e.name)}|${e.kind}`;
    if (e.type && !types.has(key) && e.type !== sheetType(data.measureTypes, e.name, e.kind)) types.set(key, { name: e.name, kind: e.kind, type: e.type });
  }
  return [...types.values()];
}

/**
 * Remplacement des séances à venir d'un programme par celles du tableau. Séances passées, faites ou commencées :
 * gardées, et leurs lignes ignorées (une séance du tableau qui tombe un jour où celle du même nom est faite ou
 * commencée aussi). Une séance dont les exercices diffèrent d'une semaine à l'autre devient un modèle à part
 * (« Push A · S3 »), la version la plus fréquente garde le nom. Un modèle du programme au même nom est repris
 * (réécrit si ses exercices changent). Un exercice « intervalles » reprend la séquence de l'exercice du même nom.
 */
export function planReimport(
  data: Pick<Data, "slots" | "programs" | "workouts" | "measures" | "measureTypes">,
  plan: Plan,
  sessions: SheetSession[],
  today: DayKey,
): ReimportCheck {
  const { errors, err } = sheetErrors();
  const started = new Set(data.workouts.map((w) => w.slotId));
  for (const list of Object.values(data.measures)) for (const m of list) if (m.slotId) started.add(m.slotId);
  const planSlots: Slot[] = Object.values(data.slots)
    .flat()
    .filter((s) => s.planId === plan.id && !s.skipped);
  const replaceable = (s: Slot) => s.date >= today && !s.done && !started.has(s.id);
  const kept = planSlots.filter((s) => !replaceable(s));
  const upcoming = planSlots.filter(replaceable);
  const models = data.programs.filter((p) => p.planId === plan.id && !p.sourceId && !p.archived);

  let ignored = 0;
  const kept_ = sessions.filter((s) => {
    const date = addDays(plan.start, (s.week - 1) * 7 + s.weekday);
    const skip = date < today || kept.some((k) => k.date === date && flat(k.title) === flat(s.title));
    if (skip) ignored++;
    return !skip;
  });

  const exercisesOf = sheetExercises(data, plan.id, kept_, err);
  const modelIndex = new Map<SheetSession, number>();
  const out = sheetVariants(kept_, exercisesOf).map((v, i): ReimportModel => {
    for (const s of v.sessions) modelIndex.set(s, i);
    const existing = models.find((m) => flat(m.name) === flat(v.name));
    const changed = !existing || listSig(existing.exercises.map((e) => ({ ...e, load: e.load ?? null, note: e.note ?? "" }))) !== v.sig;
    return { id: existing?.id, name: existing && !changed ? existing.name : v.name, exercises: v.exercises, changed };
  });

  const dated: ReimportSession[] = [];
  for (const s of kept_) {
    const date = addDays(plan.start, (s.week - 1) * 7 + s.weekday);
    if (!exercisesOf.get(s)!.length) continue;
    const len = sheetLength(upcoming, s.title);
    if (s.time && toMin(s.time) + len > 24 * 60) {
      err(s.line, lateSession(s));
      continue;
    }
    dated.push({ date, start: s.time ?? "", end: s.time ? toHM(toMin(s.time) + len) : "", untimed: !s.time, model: modelIndex.get(s)! });
  }
  if (!errors.length && !dated.length) err(sessions[0]?.line ?? 2, "toutes les séances du tableau sont passées, faites ou commencées : rien à importer.");
  if (errors.length) return { ok: false, errors };
  dated.sort((a, b) => (a.date + (a.start || "99")).localeCompare(b.date + (b.start || "99")));
  const weeks = Math.max(plan.weeks, ...sessions.map((s) => s.week));
  // Modèles d'aucune séance (variantes toutes ignorées) : rien à écrire.
  const usedModels = new Set(dated.map((d) => d.model));
  const keptModels = out.filter((_, i) => usedModels.has(i));
  const remap = new Map(out.map((m, i) => [i, keptModels.indexOf(m)]));
  return {
    ok: true,
    value: { models: keptModels, sessions: dated.map((d) => ({ ...d, model: remap.get(d.model)! })), replaced: upcoming.length, ignored, weeks, types: sheetTypes(data, sessions) },
  };
}
