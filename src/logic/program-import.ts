import { addDays, mondayOf } from "./dates";
import { checkIntervalDraft, MAX_DISTANCE_KM, MAX_LOAD_KG, MAX_SETS, NOTE_MAX, parseDuration, type ExerciseValue } from "./workout";
import { planTotalSec } from "./intervals";
import type { DayKey, ExerciseKind } from "./types";

// ——— Import d'un programme (format JSON version 1, décrit dans docs/format-programme.md) ———

/**
 * Lecture JSON qui retient la ligne de chaque valeur (chemin « modeles.0.exercices.1.series » → ligne),
 * pour des messages d'erreur avec numéro de ligne. JSON.parse ne le dit pas sur le téléphone.
 */
class JsonError extends Error {
  constructor(
    message: string,
    public line: number,
  ) {
    super(message);
  }
}

export function readJsonWithLines(text: string): { value: unknown; lines: Map<string, number> } {
  const lines = new Map<string, number>();
  let i = 0;
  let line = 1;
  const fail = (msg: string): never => {
    throw new JsonError(msg, line);
  };
  const space = () => {
    while (i < text.length) {
      const ch = text[i];
      if (ch === "\n") line++;
      else if (ch !== " " && ch !== "\t" && ch !== "\r" && ch !== "﻿") break;
      i++;
    }
  };
  const what = () => (i >= text.length ? "la fin du texte" : `« ${text[i]} »`);
  const str = (): string => {
    i++; // guillemet ouvrant
    let out = "";
    while (i < text.length) {
      const ch = text[i++];
      if (ch === '"') return out;
      if (ch === "\n") fail("guillemet fermant manquant avant la fin de la ligne");
      if (ch !== "\\") {
        out += ch;
        continue;
      }
      const e = text[i++];
      const map: Record<string, string> = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
      if (e in map) out += map[e];
      else if (e === "u" && /^[0-9a-fA-F]{4}$/.test(text.slice(i, i + 4))) {
        out += String.fromCharCode(parseInt(text.slice(i, i + 4), 16));
        i += 4;
      } else fail("caractère d’échappement invalide après « \\ »");
    }
    return fail("guillemet fermant manquant");
  };
  const value = (path: string): unknown => {
    space();
    lines.set(path, line);
    const ch = text[i];
    if (ch === "{") {
      i++;
      const obj: Record<string, unknown> = {};
      space();
      if (text[i] === "}") {
        i++;
        return obj;
      }
      for (;;) {
        space();
        if (text[i] !== '"') fail(text[i] === "}" ? "virgule en trop avant « } »" : `nom de champ entre guillemets attendu, trouvé ${what()}`);
        const key = str();
        space();
        if (text[i] !== ":") fail(`« : » attendu après "${key}"`);
        i++;
        obj[key] = value(path ? `${path}.${key}` : key);
        space();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "}") {
          i++;
          return obj;
        }
        fail(`« , » ou « } » attendu, trouvé ${what()}`);
      }
    }
    if (ch === "[") {
      i++;
      const arr: unknown[] = [];
      space();
      if (text[i] === "]") {
        i++;
        return arr;
      }
      for (;;) {
        arr.push(value(`${path}.${arr.length}`));
        space();
        if (text[i] === ",") {
          i++;
          space();
          if (text[i] === "]") fail("virgule en trop avant « ] »");
          continue;
        }
        if (text[i] === "]") {
          i++;
          return arr;
        }
        fail(`« , » ou « ] » attendu, trouvé ${what()}`);
      }
    }
    if (ch === '"') return str();
    if (ch === "“" || ch === "”" || ch === "«") fail("guillemets typographiques (“ ” ou « ») : il faut des guillemets droits \"");
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i, i + 40));
    if (m) {
      i += m[0].length;
      return Number(m[0]);
    }
    for (const [word, v] of [["true", true], ["false", false], ["null", null]] as const)
      if (text.startsWith(word, i)) {
        i += word.length;
        return v;
      }
    return fail(`valeur attendue, trouvé ${what()}`);
  };
  const v = value("");
  space();
  if (i < text.length) fail(`texte en trop après la fin du programme : ${what()}`);
  return { value: v, lines };
}

export const WEEKDAYS_FR = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
export const MAX_PLAN_WEEKS = 52;
const MAX_SESSIONS = 400;
export const DEFAULT_SESSION_MIN = 60;

export interface ImportedSession {
  week: number;
  /** 0 = lundi … 6 = dimanche */
  weekday: number;
  model: string;
  /** "HH:MM", ou null = sans heure */
  time: string | null;
  durationMin: number;
}

export interface ImportedProgram {
  name: string;
  weeks: number;
  models: { key: string; name: string; exercises: ExerciseValue[] }[];
  sessions: ImportedSession[];
  /** Semaines allégées reprises du programme d'où vient un tableau (lot 57d2) ; un texte les dit par « Push A deload » */
  deloadWeeks?: number[];
}

export type ImportCheck = { ok: true; program: ImportedProgram } | { ok: false; errors: string[] };

const KEYS = {
  root: ["version", "nom", "semaines", "modeles", "seances"],
  model: ["id", "nom", "exercices"],
  exercise: ["nom", "mode", "series", "reps", "charge", "duree", "distance", "repos", "note", "intervalles"],
  intervals: ["echauffement", "groupes", "retour_au_calme", "son"],
  group: ["repetitions", "etapes"],
  step: ["nom", "duree"],
  session: ["semaine", "jour", "modele", "heure", "duree"],
};
const MODES: Record<string, ExerciseKind> = { reps: "reps", duree: "duree", distance: "distance", intervalles: "intervalles" };
const MAX_ERRORS = 8;

/** Vérifie un programme collé ; renvoie le programme lu, ou les premières erreurs en français. */
export function parseProgram(text: string): ImportCheck {
  if (!text.trim()) return { ok: false, errors: ["Colle le texte du programme (il commence par « { »)."] };
  let root: unknown;
  let lines: Map<string, number>;
  try {
    ({ value: root, lines } = readJsonWithLines(text));
  } catch (e) {
    if (e instanceof JsonError) return { ok: false, errors: [`Ligne ${e.line} : ${e.message}.`] };
    throw e;
  }
  const errors: string[] = [];
  const err = (path: string, where: string, msg: string) => {
    if (errors.length < MAX_ERRORS) errors.push(`Ligne ${lines.get(path) ?? 1} : ${where ? `${where} : ` : ""}${msg}`);
  };
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const unknownKeys = (o: Record<string, unknown>, allowed: string[], path: string, where: string) => {
    for (const k of Object.keys(o))
      if (!allowed.includes(k)) err(path ? `${path}.${k}` : k, where, `champ inconnu « ${k} » (champs possibles : ${allowed.join(", ")}).`);
  };
  const int = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null);
  const num = (v: unknown, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null);
  const text_ = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  /** Durée : nombre de secondes, ou texte « 1:30 », « 45 s », « 2 min ». */
  const dur = (v: unknown) => (typeof v === "number" ? int(v, 0, 3 * 3600) : typeof v === "string" ? parseDuration(v) : null);

  if (!isObj(root)) return { ok: false, errors: ["Ligne 1 : le programme doit être un objet entre { }."] };
  unknownKeys(root, KEYS.root, "", "");
  if (root.version !== 1) err("version", "", root.version === undefined ? "« version » manquante (il faut \"version\": 1)." : "« version » doit valoir 1 (seule version connue).");
  const name = text_(root.nom);
  if (!name) err("nom", "", "« nom » du programme manquant ou vide.");
  const weeks = int(root.semaines, 1, MAX_PLAN_WEEKS);
  if (weeks == null) err("semaines", "", `« semaines » doit être un nombre entier entre 1 et ${MAX_PLAN_WEEKS}.`);

  const models: ImportedProgram["models"] = [];
  if (!Array.isArray(root.modeles) || !root.modeles.length) err("modeles", "", "« modeles » doit être une liste d’au moins un modèle de séance, entre [ ].");
  else
    root.modeles.forEach((m: unknown, mi: number) => {
      const mp = `modeles.${mi}`;
      const mw = `modèle ${mi + 1}`;
      if (!isObj(m)) return err(mp, mw, "doit être un objet entre { }.");
      const mName = text_(m.nom);
      const where = mName ? `modèle « ${mName} »` : mw;
      unknownKeys(m, KEYS.model, mp, where);
      const key = text_(m.id);
      if (!key) err(`${mp}.id`, where, "« id » manquant (un mot court, repris dans « seances »).");
      else if (models.some((x) => x.key === key)) err(`${mp}.id`, where, `« id » "${key}" déjà utilisé par un autre modèle.`);
      if (!mName) err(`${mp}.nom`, mw, "« nom » manquant ou vide.");
      const exercises: ExerciseValue[] = [];
      if (!Array.isArray(m.exercices) || !m.exercices.length) err(`${mp}.exercices`, where, "« exercices » doit être une liste d’au moins un exercice.");
      else
        m.exercices.forEach((e: unknown, ei: number) => {
          const ep = `${mp}.exercices.${ei}`;
          if (!isObj(e)) return err(ep, `${where}, exercice ${ei + 1}`, "doit être un objet entre { }.");
          const eName = text_(e.nom);
          const ew = `${where}, exercice ${ei + 1}${eName ? ` (« ${eName} »)` : ""}`;
          unknownKeys(e, KEYS.exercise, ep, ew);
          if (!eName) err(`${ep}.nom`, ew, "« nom » manquant ou vide.");
          const kind = typeof e.mode === "string" ? MODES[e.mode] : undefined;
          if (!kind) return err(`${ep}.mode`, ew, "« mode » doit valoir \"reps\", \"duree\", \"distance\" ou \"intervalles\".");
          const note = typeof e.note === "string" ? e.note.trim().slice(0, NOTE_MAX) : "";
          if (e.note !== undefined && typeof e.note !== "string") err(`${ep}.note`, ew, "« note » doit être un texte entre guillemets.");
          if (kind === "intervalles") {
            const iv = e.intervalles;
            if (!isObj(iv)) return err(`${ep}.intervalles`, ew, "le mode intervalles demande un objet « intervalles » avec ses « groupes ».");
            unknownKeys(iv, KEYS.intervals, `${ep}.intervalles`, ew);
            const draftGroups: { repeat: string; steps: { name: string; dur: string }[] }[] = [];
            if (!Array.isArray(iv.groupes) || !iv.groupes.length) return err(`${ep}.intervalles`, ew, "« groupes » doit être une liste d’au moins un groupe.");
            let bad = false;
            iv.groupes.forEach((g: unknown, gi: number) => {
              const gp = `${ep}.intervalles.groupes.${gi}`;
              if (!isObj(g) || !Array.isArray(g.etapes) || !g.etapes.length) {
                bad = true;
                return err(gp, `${ew}, groupe ${gi + 1}`, isObj(g) ? "« etapes » doit être une liste d’au moins une étape." : "doit être un objet entre { }.");
              }
              unknownKeys(g, KEYS.group, gp, `${ew}, groupe ${gi + 1}`);
              draftGroups.push({
                repeat: String(g.repetitions ?? 1),
                steps: g.etapes.map((s: unknown, si: number) => {
                  if (isObj(s)) unknownKeys(s, KEYS.step, `${gp}.etapes.${si}`, `${ew}, groupe ${gi + 1}`);
                  const sd = isObj(s) ? dur(s.duree) : null;
                  return { name: isObj(s) && typeof s.nom === "string" ? s.nom : "", dur: sd == null ? "x" : String(sd) };
                }),
              });
            });
            if (bad) return;
            const warm = iv.echauffement === undefined ? 0 : dur(iv.echauffement);
            const cool = iv.retour_au_calme === undefined ? 0 : dur(iv.retour_au_calme);
            if (warm == null) return err(`${ep}.intervalles.echauffement`, ew, "« echauffement » : durée invalide (ex. 300 ou \"5:00\").");
            if (cool == null) return err(`${ep}.intervalles.retour_au_calme`, ew, "« retour_au_calme » : durée invalide (ex. 300 ou \"5:00\").");
            const r = checkIntervalDraft(
              { warmup: String(warm), cooldown: String(cool), groups: draftGroups, sound: iv.son === "gong" ? "gong" : "bip" },
              ew,
            );
            if (!r.ok) return err(`${ep}.intervalles`, "", r.error);
            exercises.push({ name: eName ?? "", kind, sets: 1, target: planTotalSec(r.value), restSec: 0, load: null, note, intervals: r.value });
            return;
          }
          const sets = e.series === undefined ? 1 : int(e.series, 1, MAX_SETS);
          if (sets == null) err(`${ep}.series`, ew, `« series » doit être un nombre entier entre 1 et ${MAX_SETS}.`);
          let target: number | null = null;
          if (kind === "reps") {
            target = int(e.reps, 1, 9999);
            if (target == null) err(`${ep}.reps`, ew, "« reps » (répétitions par série) doit être un nombre entier positif.");
          } else if (kind === "duree") {
            target = dur(e.duree);
            if (!target) err(`${ep}.duree`, ew, "« duree » par série invalide (secondes, ou texte comme \"0:45\").");
          } else {
            const km = num(e.distance, 0.01, MAX_DISTANCE_KM);
            if (km == null) err(`${ep}.distance`, ew, `« distance » doit être un nombre de km entre 0,01 et ${MAX_DISTANCE_KM} (ex. 5 ou 0.4).`);
            else target = Math.round(km * 1000);
          }
          let load: number | null = null;
          if (e.charge !== undefined) {
            load = kind === "reps" ? num(e.charge, 0, MAX_LOAD_KG) : null;
            if (load == null) err(`${ep}.charge`, ew, kind === "reps" ? `« charge » doit être un nombre de kg entre 0 et ${MAX_LOAD_KG}.` : "« charge » n’existe qu’en mode \"reps\".");
            if (load === 0) load = null;
          }
          const rest = e.repos === undefined ? 0 : dur(e.repos);
          if (rest == null) err(`${ep}.repos`, ew, "« repos » invalide (secondes, ou texte comme \"1:30\").");
          if (eName && sets != null && target && rest != null) exercises.push({ name: eName, kind, sets, target, restSec: rest, load, note, intervals: null });
        });
      if (key && mName) models.push({ key, name: mName, exercises });
    });

  const sessions: ImportedSession[] = [];
  if (!Array.isArray(root.seances) || !root.seances.length) err("seances", "", "« seances » doit être une liste d’au moins une séance (semaine, jour, modele).");
  else if (root.seances.length > MAX_SESSIONS) err("seances", "", `trop de séances (${MAX_SESSIONS} au plus).`);
  else
    root.seances.forEach((s: unknown, si: number) => {
      const sp = `seances.${si}`;
      const sw = `séance ${si + 1}`;
      if (!isObj(s)) return err(sp, sw, "doit être un objet entre { }.");
      unknownKeys(s, KEYS.session, sp, sw);
      const week = int(s.semaine, 1, weeks ?? MAX_PLAN_WEEKS);
      if (week == null) err(`${sp}.semaine`, sw, `« semaine » doit être un nombre entier entre 1 et ${weeks ?? MAX_PLAN_WEEKS}.`);
      const day = typeof s.jour === "string" ? WEEKDAYS_FR.indexOf(s.jour.trim().toLowerCase()) : typeof s.jour === "number" && int(s.jour, 1, 7) ? s.jour - 1 : -1;
      if (day < 0) err(`${sp}.jour`, sw, "« jour » doit être un jour de la semaine (\"lundi\" … \"dimanche\") ou un nombre de 1 (lundi) à 7.");
      const model = typeof s.modele === "string" ? s.modele.trim() : "";
      const declared = Array.isArray(root.modeles) && root.modeles.some((m: unknown) => isObj(m) && typeof m.id === "string" && m.id.trim() === model);
      if (!model || !declared) err(`${sp}.modele`, sw, model ? `« modele » "${model}" ne correspond à aucun « id » de « modeles ».` : "« modele » manquant (l’« id » d’un modèle).");
      let time: string | null = null;
      if (s.heure !== undefined && s.heure !== null) {
        const t = typeof s.heure === "string" ? /^([01]?\d|2[0-3])[:h]([0-5]\d)$/.exec(s.heure.trim()) : null;
        if (!t) err(`${sp}.heure`, sw, "« heure » doit s’écrire \"18:30\" (ou être retirée pour une séance sans heure).");
        else time = `${t[1].padStart(2, "0")}:${t[2]}`;
      }
      const durationMin = s.duree === undefined ? DEFAULT_SESSION_MIN : int(s.duree, 5, 600);
      if (durationMin == null) err(`${sp}.duree`, sw, "« duree » de la séance : nombre de minutes entre 5 et 600.");
      if (time && durationMin && toMin(time) + durationMin > 24 * 60) err(`${sp}.duree`, sw, "la séance finirait après minuit : avance l’heure ou raccourcis la durée.");
      if (week != null && day >= 0 && declared && durationMin != null) sessions.push({ week, weekday: day, model, time, durationMin });
    });

  if (errors.length) return { ok: false, errors };
  return { ok: true, program: { name: name!, weeks: weeks!, models, sessions } };
}

export const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
export const toHM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** Date de début proposée : ce lundi si c'est aujourd'hui, sinon lundi prochain. */
export const defaultPlanStart = (today: DayKey) => (mondayOf(today) === today ? today : addDays(mondayOf(today), 7));

/** Séances datées à partir du lundi de la semaine 1 : date, début et fin (vides sans heure). */
export function datedSessions(p: ImportedProgram, start: DayKey) {
  const monday = mondayOf(start);
  return p.sessions
    .map((s) => ({
      ...s,
      date: addDays(monday, (s.week - 1) * 7 + s.weekday),
      start: s.time ?? "",
      end: s.time ? toHM(toMin(s.time) + s.durationMin) : "",
    }))
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

/** Aperçu : nombre de séances, période couverte (du lundi de la semaine 1 au dimanche de la dernière). */
export function planPreview(p: ImportedProgram, start: DayKey) {
  const monday = mondayOf(start);
  return { sessions: p.sessions.length, models: p.models.length, from: monday, to: addDays(monday, p.weeks * 7 - 1) };
}

// ——— S4 : une heure par jour de la semaine, choisie à l'import ———

/** Heure tapée (« 18:30 », « 18h », « 7H05 », « 18 ») → "HH:MM" ; null si illisible. */
export function parseHour(raw: string): string | null {
  const t = /^([01]?\d|2[0-3])(?:\s*[:hH]\s*([0-5]\d)?)?$/.exec(raw.trim());
  return t ? `${t[1].padStart(2, "0")}:${t[2] ?? "00"}` : null;
}

/**
 * Saisie d'une heure au clavier des chiffres : seuls les chiffres comptent (4 au plus) et les deux-points se placent
 * d'eux-mêmes après l'heure (« 1830 » → « 18:30 »). Une heure déjà écrite (« 18:30 ») reste telle quelle.
 */
export function formatHourInput(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
}

export interface DayTime {
  /** 0 = lundi … 6 = dimanche */
  weekday: number;
  /** Modèles prévus ce jour-là (noms, dans l'ordre du fichier, sans doublon) */
  models: string[];
  /** Heure de départ : la plus fréquente du fichier pour ce jour ; "" = sans heure */
  time: string;
  /** Plusieurs séances le même jour d'une même semaine : heures du fichier gardées, pas de champ */
  several: boolean;
}

/** Jours de la semaine utilisés par le programme, avec l'heure proposée (lundi d'abord). */
export function dayTimes(p: ImportedProgram): DayTime[] {
  const out: DayTime[] = [];
  for (let wd = 0; wd < 7; wd++) {
    const list = p.sessions.filter((s) => s.weekday === wd);
    if (!list.length) continue;
    const models = [...new Set(list.map((s) => p.models.find((m) => m.key === s.model)?.name.trim() ?? s.model))];
    const count = new Map<string, number>();
    for (const s of list) count.set(s.time ?? "", (count.get(s.time ?? "") ?? 0) + 1);
    // Heure la plus fréquente ; à égalité, la plus tôt (sans heure en dernier).
    const time = [...count.entries()].sort((a, b) => b[1] - a[1] || (a[0] || "99").localeCompare(b[0] || "99"))[0][0];
    const weeks = list.map((s) => s.week);
    out.push({ weekday: wd, models, time, several: new Set(weeks).size < weeks.length });
  }
  return out;
}

/**
 * Applique les heures saisies (par jour de la semaine ; vide = sans heure) à toutes les séances de ce jour.
 * Les jours à plusieurs séances (ou absents de `times`) gardent les heures du fichier.
 */
export function applyDayTimes(p: ImportedProgram, times: Record<number, string>): { ok: true; program: ImportedProgram } | { ok: false; error: string } {
  const parsed = new Map<number, string | null>();
  for (const d of dayTimes(p)) {
    if (d.several || times[d.weekday] === undefined) continue;
    const raw = times[d.weekday].trim();
    const day = WEEKDAYS_FR[d.weekday];
    if (!raw) {
      parsed.set(d.weekday, null);
      continue;
    }
    const time = parseHour(raw);
    if (!time) return { ok: false, error: `Heure du ${day} invalide : écris-la comme 18:30 (ou laisse vide).` };
    const longest = Math.max(...p.sessions.filter((s) => s.weekday === d.weekday).map((s) => s.durationMin));
    if (toMin(time) + longest > 24 * 60) return { ok: false, error: `Le ${day}, la séance finirait après minuit : choisis une heure plus tôt.` };
    parsed.set(d.weekday, time);
  }
  return { ok: true, program: { ...p, sessions: p.sessions.map((s) => (parsed.has(s.weekday) ? { ...s, time: parsed.get(s.weekday)! } : s)) } };
}
