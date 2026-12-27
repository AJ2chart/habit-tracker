import { flattenPlan, MAX_FLAT, MAX_INTERVAL_SEC, MAX_REPEAT, MAX_STEPS, planSummary, planTotalSec } from "./intervals";
import { formatSeconds } from "./timer";
import type { Exercise, ExerciseKind, ExerciseType, IntervalPlan, Measure, Program, Slot } from "./types";

// ——— Séance : où en est-on dans le programme ———

/** Position dans la séance : exercice et série (à partir de 0). */
export interface SessionPos {
  ex: number;
  set: number;
}

export const totalSets = (p: Program) => p.exercises.reduce((n, e) => n + e.sets, 0);

/** Position après `done` séries validées ; null quand la séance est finie (ou vide). */
export function positionAfter(p: Program, done: number): SessionPos | null {
  let left = Math.max(0, done);
  for (const [ex, e] of p.exercises.entries()) {
    if (left < e.sets) return { ex, set: left };
    left -= e.sets;
  }
  return null;
}

/** Séries déjà notées pour ce bloc avec ce programme : la séance reprend là où elle s'était arrêtée. */
export function setsDoneForSlot(p: Program, measures: Measure[], slotId: string): number {
  const types = new Set(p.exercises.map((e) => e.measureTypeId).filter(Boolean));
  return Math.min(totalSets(p), measures.filter((m) => m.slotId === slotId && types.has(m.typeId)).length);
}

/**
 * Exercice dont « Annuler la dernière série » retire une série : celui d'avant dans la séance ; s'il n'a rien de noté
 * (exercices déplacés ou remplacés en cours de séance), celui de la dernière série notée. null : rien à annuler.
 */
export function undoTypeId(p: Program, measures: Measure[], slotId: string, done: number): string | null {
  const types = new Set(p.exercises.map((e) => e.measureTypeId).filter(Boolean));
  const mine = measures.filter((m) => m.slotId === slotId && types.has(m.typeId));
  const prev = done > 0 ? positionAfter(p, done - 1) : null;
  const expected = prev ? p.exercises[prev.ex].measureTypeId : null;
  return mine.some((m) => m.typeId === expected) ? expected! : (mine[mine.length - 1]?.typeId ?? null);
}

/** « 5 km », « 400 m », « 5,25 km ». */
export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${String(Math.round(m / 10) / 100).replace(".", ",")} km`;
}

/** « 12,5 kg ». */
export const formatLoad = (kg: number) => `${String(Math.round(kg * 100) / 100).replace(".", ",")} kg`;

/** Allure en secondes par km ; null sans distance ou sans temps. */
export const paceSecPerKm = (seconds: number | null | undefined, meters: number) =>
  seconds && seconds > 0 && meters > 0 ? Math.round(seconds / (meters / 1000)) : null;

/** « 5:12 /km ». */
export const formatPace = (secPerKm: number) => `${Math.floor(secPerKm / 60)}:${String(Math.round(secPerKm % 60)).padStart(2, "0")} /km`;

/** « 4 × 15 à 40 kg », « 3 × 45 s », « 5 km », « 10 × (Effort 30 s · Récup 30 s) ». */
export function exerciseSummary(e: Pick<Exercise, "kind" | "sets" | "target"> & Partial<Pick<Exercise, "load" | "intervals">>): string {
  if (e.kind === "intervalles") return e.intervals ? planSummary(e.intervals) : formatSeconds(e.target);
  const one = e.kind === "duree" ? formatSeconds(e.target) : e.kind === "distance" ? formatDistance(e.target) : String(e.target);
  const base = e.sets === 1 && e.kind !== "reps" ? one : `${e.sets} × ${one}`;
  return e.load ? `${base} à ${formatLoad(e.load)}` : base;
}

/** « Ensuite : … » : l'exercice suivant, ou la fin de la séance. */
export function upNextLabel(p: Program, pos: SessionPos): string {
  const next = p.exercises[pos.ex + 1];
  return next ? `Ensuite : ${next.name} · ${exerciseSummary(next)}` : "Ensuite : fin de la séance";
}

/** Pas des boutons − / + : une répétition, 5 secondes ou 100 m. */
export const valueStep = (kind: ExerciseKind) => (kind === "duree" ? 5 : kind === "distance" ? 100 : 1);

/** Pas de la charge (kg). */
export const LOAD_STEP = 2.5;

/** Repos après la série validée : aucun après la toute dernière série de la séance. */
export function restAfter(p: Program, pos: SessionPos): number {
  const isLast = pos.ex === p.exercises.length - 1 && pos.set === p.exercises[pos.ex].sets - 1;
  return isLast ? 0 : p.exercises[pos.ex].restSec;
}

/** État d'un exercice dans l'aperçu de la séance : séries faites et place (fait, en cours, à venir). */
export interface ExerciseProgress {
  done: number;
  state: "fait" | "en cours" | "à venir";
}

/**
 * Aperçu de la séance (fiche du bloc, liste pendant la séance) : pour chaque exercice, les séries déjà
 * faites d'après le total validé. « En cours » : le premier exercice pas fini, seulement si la séance a commencé
 * (ou `active` : pendant la séance, dès la première série).
 */
export function sessionProgress(p: Program, done: number, active = done > 0): ExerciseProgress[] {
  let left = Math.max(0, done);
  let current = false;
  return p.exercises.map((e) => {
    const n = Math.min(e.sets, left);
    left -= n;
    if (n >= e.sets) return { done: n, state: "fait" };
    if (!current && active) {
      current = true;
      return { done: n, state: "en cours" };
    }
    current = true;
    return { done: n, state: "à venir" };
  });
}

/** Repos affiché dans l'aperçu : « repos 1:30 » ; rien sans repos ou sur une seule série sans suite. */
export const restLabel = (e: Pick<Exercise, "restSec" | "sets" | "kind">) => (e.restSec > 0 && e.kind !== "intervalles" ? `repos ${formatSeconds(e.restSec)}` : "");

/** Bloc qui s'ouvre en écran Séance : type Séance lié à un programme. */
export const opensSession = (s: Pick<Slot, "kind" | "programId">) => s.kind === "seance" && !!s.programId;

// ——— Saisie d'un programme (Réglages) ———

export const MAX_SETS = 20;

/**
 * Durée tapée : « 90 », « 1:30 », « 1 min 30 », « 45 s », « 2 min ». null si illisible.
 * Un nombre seul compte en secondes.
 */
export function parseDuration(text: string): number | null {
  const t = text.trim().toLowerCase().replace(",", ".");
  let m = /^(\d{1,3}):([0-5]\d)$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = /^(\d{1,4})\s*(s|sec|secondes?)?$/.exec(t);
  if (m) return Number(m[1]);
  m = /^(\d{1,3})\s*(min|mn|m)\s*(\d{1,2})?\s*(s|sec)?$/.exec(t);
  if (m && (!m[3] || Number(m[3]) < 60)) return Number(m[1]) * 60 + Number(m[3] ?? 0);
  return null;
}

/** Nombre entier tapé, entre min et max ; null sinon. */
export function parseCount(text: string, min: number, max: number): number | null {
  const t = text.trim();
  if (!/^\d{1,4}$/.test(t)) return null;
  const n = Number(t);
  return n >= min && n <= max ? n : null;
}

/** Nombre décimal tapé (virgule ou point), entre min et max ; null sinon. */
export function parseDecimal(text: string, min: number, max: number): number | null {
  const t = text.trim().replace(",", ".");
  if (!/^\d{1,5}(\.\d{1,3})?$/.test(t)) return null;
  const n = Number(t);
  return n >= min && n <= max ? n : null;
}

/** Nombre affiché dans un champ : « 12,5 ». */
export const decimalInput = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");

export const MAX_LOAD_KG = 999;
export const MAX_DISTANCE_KM = 500;
export const NOTE_MAX = 300;

/** Séquence d'intervalles en cours de saisie (champs texte). */
export interface IntervalDraft {
  warmup: string;
  groups: { repeat: string; steps: { name: string; dur: string }[] }[];
  cooldown: string;
  sound: IntervalPlan["sound"];
}

export const planToDraft = (p: IntervalPlan): IntervalDraft => ({
  warmup: p.warmupSec ? formatClockInput(p.warmupSec) : "",
  groups: p.groups.map((g) => ({ repeat: String(g.repeat), steps: g.steps.map((st) => ({ name: st.name, dur: formatClockInput(st.sec) })) })),
  cooldown: p.cooldownSec ? formatClockInput(p.cooldownSec) : "",
  sound: p.sound,
});

export const NEW_INTERVALS: IntervalDraft = {
  warmup: "",
  groups: [{ repeat: "10", steps: [{ name: "Effort", dur: "0:30" }, { name: "Récup", dur: "0:30" }] }],
  cooldown: "",
  sound: "bip",
};

/** Vérifie une séquence saisie ; `n` préfixe les messages (« Exercice 2 »). */
export function checkIntervalDraft(d: IntervalDraft, n: string): { ok: true; value: IntervalPlan } | { ok: false; error: string } {
  const dur = (t: string, what: string, optional: boolean) => {
    if (optional && !t.trim()) return 0;
    const v = parseDuration(t);
    return v != null && v >= (optional ? 0 : 1) && v <= MAX_INTERVAL_SEC ? v : `${n} : ${what} invalide (ex. 0:30 ou 30).`;
  };
  const warmupSec = dur(d.warmup, "échauffement", true);
  if (typeof warmupSec === "string") return { ok: false, error: warmupSec };
  const cooldownSec = dur(d.cooldown, "retour au calme", true);
  if (typeof cooldownSec === "string") return { ok: false, error: cooldownSec };
  if (!d.groups.length) return { ok: false, error: `${n} : ajoute au moins un groupe d’intervalles.` };
  const groups = [];
  for (const [gi, g] of d.groups.entries()) {
    const gn = d.groups.length > 1 ? ` (groupe ${gi + 1})` : "";
    const repeat = parseCount(g.repeat, 1, MAX_REPEAT);
    if (repeat == null) return { ok: false, error: `${n}${gn} : nombre de répétitions entre 1 et ${MAX_REPEAT}.` };
    if (!g.steps.length || g.steps.length > MAX_STEPS) return { ok: false, error: `${n}${gn} : entre 1 et ${MAX_STEPS} intervalles.` };
    const steps = [];
    for (const [si, st] of g.steps.entries()) {
      if (!st.name.trim()) return { ok: false, error: `${n}${gn} : donne un nom à l’intervalle ${si + 1}.` };
      const sec = dur(st.dur, `durée de « ${st.name.trim()} »`, false);
      if (typeof sec === "string") return { ok: false, error: sec };
      steps.push({ name: st.name.trim(), sec });
    }
    groups.push({ repeat, steps });
  }
  const plan: IntervalPlan = { warmupSec, groups, cooldownSec, sound: d.sound };
  if (flattenPlan(plan).length > MAX_FLAT) return { ok: false, error: `${n} : trop d’intervalles (${MAX_FLAT} au plus en tout).` };
  return { ok: true, value: plan };
}

export interface ExerciseDraft {
  name: string;
  kind: ExerciseKind;
  sets: string;
  /** Répétitions, durée (« 0:45 ») ou distance en km (« 5 », « 0,4 ») selon le mode */
  target: string;
  rest: string;
  /** Charge en kg (mode répétitions) ; vide = sans charge */
  load: string;
  /** Lot 57b : `LOAD_TOUCHED` = réglée à la main à l'instant ; sinon la marque déjà enregistrée (`Exercise.loadSet`) */
  loadSet?: string;
  note: string;
  intervals: IntervalDraft;
  /** Type choisi dans la fiche (lot P3b) ; absent = celui de l'exercice, inchangé */
  type?: ExerciseType;
}

export interface ProgramDraft {
  name: string;
  exercises: ExerciseDraft[];
}

/** Marque d'une charge qu'on vient de régler à la main ; l'enregistrement la remplace (`writeProgram`). */
export const LOAD_TOUCHED = "main";

export const NEW_EXERCISE: ExerciseDraft = { name: "", kind: "reps", sets: "3", target: "10", rest: "1:30", load: "", note: "", intervals: NEW_INTERVALS };

/** Objectif proposé quand on change de mode. */
export const DEFAULT_TARGET: Record<ExerciseKind, string> = { reps: "10", duree: "0:45", distance: "5", intervalles: "" };

/** Brouillon d'après un modèle enregistré. */
export const programToDraft = (p: Program): ProgramDraft => ({
  name: p.name,
  exercises: p.exercises.map((e) => ({
    name: e.name,
    kind: e.kind,
    sets: String(e.sets),
    target: e.kind === "duree" ? formatClockInput(e.target) : e.kind === "distance" ? decimalInput(e.target / 1000) : e.kind === "reps" ? String(e.target) : "",
    rest: formatClockInput(e.restSec),
    load: e.load ? decimalInput(e.load) : "",
    ...(e.loadSet ? { loadSet: e.loadSet } : {}),
    note: e.note ?? "",
    intervals: e.intervals ? planToDraft(e.intervals) : NEW_INTERVALS,
  })),
});

/** « 90 » → « 1:30 », « 45 » → « 0:45 » : la forme proposée dans les champs de durée. */
export const formatClockInput = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

/** Exercice vérifié, prêt à enregistrer. */
export interface ExerciseValue {
  name: string;
  kind: ExerciseKind;
  sets: number;
  target: number;
  restSec: number;
  load: number | null;
  loadSet?: string;
  note: string;
  intervals: IntervalPlan | null;
  /** Type à garder pour cet exercice (lot P3b) ; absent = inchangé */
  type?: ExerciseType;
}

export type ProgramCheck = { ok: true; value: { name: string; exercises: ExerciseValue[] } } | { ok: false; error: string };

/** Vérifie la saisie et donne un message simple pour la première erreur. */
export function checkProgramDraft(d: ProgramDraft): ProgramCheck {
  const name = d.name.trim();
  if (!name) return { ok: false, error: "Donne un nom au modèle." };
  if (!d.exercises.length) return { ok: false, error: "Ajoute au moins un exercice." };
  const exercises: ExerciseValue[] = [];
  for (const [i, e] of d.exercises.entries()) {
    const n = `Exercice ${i + 1}`;
    if (!e.name.trim()) return { ok: false, error: `${n} : donne-lui un nom.` };
    const note = e.note.trim().slice(0, NOTE_MAX);
    const type = e.type ? { type: e.type } : {};
    if (e.kind === "intervalles") {
      const r = checkIntervalDraft(e.intervals, n);
      if (!r.ok) return r;
      exercises.push({ name: e.name.trim(), kind: e.kind, sets: 1, target: planTotalSec(r.value), restSec: 0, load: null, note, intervals: r.value, ...type });
      continue;
    }
    const sets = parseCount(e.sets, 1, MAX_SETS);
    if (sets == null) return { ok: false, error: `${n} : nombre de séries entre 1 et ${MAX_SETS}.` };
    let target: number | null;
    if (e.kind === "duree") target = parseDuration(e.target);
    else if (e.kind === "distance") {
      const km = parseDecimal(e.target, 0.01, MAX_DISTANCE_KM);
      target = km == null ? null : Math.round(km * 1000);
    } else target = parseCount(e.target, 1, 9999);
    if (target == null || target < 1)
      return {
        ok: false,
        error:
          e.kind === "duree"
            ? `${n} : durée par série invalide (ex. 0:45 ou 45).`
            : e.kind === "distance"
              ? `${n} : distance invalide, en km (ex. 5 ou 0,4).`
              : `${n} : nombre de répétitions invalide.`,
      };
    let load: number | null = null;
    if (e.kind === "reps" && e.load.trim()) {
      load = parseDecimal(e.load, 0, MAX_LOAD_KG);
      if (load == null) return { ok: false, error: `${n} : charge invalide, en kg (ex. 12,5).` };
      if (load === 0) load = null;
    }
    const restSec = parseDuration(e.rest || "0");
    if (restSec == null) return { ok: false, error: `${n} : temps de repos invalide (ex. 1:30 ou 90).` };
    exercises.push({ name: e.name.trim(), kind: e.kind, sets, target, restSec, load, ...(e.kind === "reps" && e.loadSet ? { loadSet: e.loadSet } : {}), note, intervals: null, ...type });
  }
  return { ok: true, value: { name, exercises } };
}

// ——— Glisser-déposer (éditeur de modèle) ———

/** Nouvelle place d'un élément glissé de `dy` px : nombre d'autres éléments qui finissent au-dessus de lui. */
export function dropIndex(layouts: { y: number; height: number }[], from: number, dy: number): number {
  const me = layouts[from];
  if (!me) return from;
  // Une ligne voisine change de côté dès que le bord de la ligne glissée franchit son milieu (une demi-ligne de geste).
  const top = me.y + dy;
  const bottom = top + me.height;
  return layouts.filter((l, j) => j !== from && (j < from ? top : bottom) > l.y + l.height / 2).length;
}

/** Copie de la liste avec l'élément `from` déplacé à la place `to`. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list;
  const out = [...list];
  const [it] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, it);
  return out;
}
