// Programme en cours (lot 57a) : la semaine, une séance à venir et ses réglages.
import { baseName } from "./climb";
import { addDays, mondayOf, plural } from "./dates";
import { weekdayName } from "./days";
import { exerciseKey, exerciseTypeOf, findExercise, guessExerciseType, type ExerciseTile } from "./exercises";
import { planUpcoming } from "./plan-times";
import type { PlanWeek } from "./plan-weeks";
import { sessionStarted } from "./relief";
import { draftChanged } from "./sheet-close";
import { doneSummary, isFreeSession, lastSets, modelId, nextLoad, partialLabel, sessionDone, sessionProgram, type ProposedLoad } from "./seances";
import type { Data, DayKey, ExerciseKind, ExerciseType, Measure, Program, Slot } from "./types";
import {
  byHand,
  checkProgramDraft,
  decimalInput,
  DEFAULT_TARGET,
  exerciseSummary,
  formatClockInput,
  lightDraft,
  LOAD_STEP,
  LOAD_TOUCHED,
  MAX_DISTANCE_KM,
  MAX_LOAD_KG,
  MAX_SETS,
  NEW_EXERCISE,
  parseCount,
  parseDecimal,
  parseDuration,
  totalSets,
  type ExerciseDraft,
  type ExerciseValue,
} from "./workout";

// ——— La semaine ———

/** « Lun. » */
export const shortDay = (day: DayKey) => {
  const w = weekdayName(day);
  return `${w.charAt(0).toUpperCase()}${w.slice(1, 3)}.`;
};

/** « à venir » : s'ouvre pour être réglée (commencée aujourd'hui comprise) ; « ratée » : passée sans être faite, ou notée ✕ ce soir. */
export type WeekSessionState = "faite" | "ratée" | "à venir";
export interface WeekDay {
  date: DayKey;
  sessions: { slot: Slot; state: WeekSessionState; line: string }[];
}

/** Les 7 jours d'une semaine du programme, séances dans l'ordre des heures. */
export function weekDays(data: Data, week: PlanWeek, today: DayKey): WeekDay[] {
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(week.monday, i);
    return {
      date,
      sessions: week.sessions
        .filter(({ slot }) => slot.date === date)
        .map(({ slot, state }) => ({
          slot,
          state: state === "faite" ? "faite" : date < today || (date === today && data.sessionFails[today]?.includes(slot.id)) ? "ratée" : "à venir",
          line: weekLine(data, slot),
        })),
    };
  });
}

/** Séance qui a sa propre liste d'exercices (« Juste celle-ci »). */
const setApart = (data: Data, s: Slot) => !!s.programId && modelId(data, s.programId) !== s.programId;

/** « 5 exercices, 17 séries, modifiée » : séries telles qu'elles se feront, semaine allégée comprise. */
function weekLine(data: Data, s: Slot): string {
  const p = sessionProgram(data, s);
  if (!p) return "Sans exercices";
  const partial = partialLabel(data, s);
  return [plural(p.exercises.length, "exercice"), plural(totalSets(p), "série"), partial ? `${partial} faits` : sessionStarted(data, s) && !sessionDone(data, s) ? "commencée" : setApart(data, s) ? "modifiée" : ""].filter(Boolean).join(", ");
}

// ——— « Tu changes quoi ? » ———

/** Séance d'un programme importé : elle s'ouvre dans le nouvel écran. Les autres gardent l'ancien jusqu'au lot 57e. */
export function planProgram(data: Data, s: Slot): Program | undefined {
  const p = s.planId ? data.programs.find((x) => x.id === s.programId) : undefined;
  return isFreeSession(p) ? undefined : p;
}

/**
 * Toucher une séance du programme, aujourd'hui ou plus tard : 'preparer' ouvre son écran (exercices, jour, « Commencer »),
 * 'reprendre' rouvre celle qui est commencée. null (passée, faite, hors programme) : l'ancienne fiche, jusqu'aux lots 55b et 57e.
 */
export function plannedOpening(data: Data, s: Slot, today: DayKey): 'preparer' | 'reprendre' | null {
  if (sessionDone(data, s) || s.date < today || !planProgram(data, s)) return null;
  return sessionStarted(data, s) ? 'reprendre' : 'preparer';
}

/**
 * Séances que « Toutes les Pull A à venir » changerait (celle-ci comprise), et celles du même nom qui resteraient telles
 * quelles : réglées à part, ou variante « · S3 » d'un tableau. Une séance passée ou commencée n'est dans aucun des deux.
 */
export function comingSessions(data: Data, s: Slot, today: DayKey): { name: string; all: Slot[]; apart: number } {
  const model = data.programs.find((p) => p.id === modelId(data, s.programId));
  const name = model?.name ?? s.title;
  if (s.date < today || !model) return { name, all: [s], apart: 0 };
  const started = new Set(data.workouts.map((w) => w.slotId));
  for (const list of Object.values(data.measures)) for (const m of list) if (m.slotId) started.add(m.slotId);
  const key = exerciseKey(baseName(name));
  const all = [s];
  let apart = 0;
  for (const x of Object.values(data.slots).flat()) {
    if (x.id === s.id || x.date < today || x.done || started.has(x.id)) continue;
    if (x.programId === model.id) all.push(x);
    else if (x.planId && x.planId === s.planId) {
      const other = data.programs.find((p) => p.id === modelId(data, x.programId));
      if (other && exerciseKey(baseName(other.name)) === key) apart++;
    }
  }
  return { name, all, apart };
}

/** « 2 séances réglées à part ne changent pas. » */
export const apartLabel = (n: number) => (n > 1 ? `${n} séances réglées à part ne changent pas.` : "1 séance réglée à part ne change pas.");

// ——— Jour et heure (lot 57b) ———

/** Heure écrite d'une séance ; '' sans heure. */
export const slotHour = (s: Pick<Slot, "start" | "untimed">) => (s.untimed ? "" : s.start);

/** Heure proposée à une séance qui n'en a pas : la plus fréquente des séances à venir du programme, sinon 18:00. */
export function suggestedHour(data: Data, s: Slot, today: DayKey): string {
  const count = new Map<string, number>();
  for (const x of s.planId ? planUpcoming(data, s.planId, today) : []) if (slotHour(x)) count.set(x.start, (count.get(x.start) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "18:00";
}

/** Séances de `all` qui suivent « Toutes » pour l'heure : celles qui avaient la même. Une heure différente a été choisie exprès. */
export const sameHour = (all: Slot[], s: Slot) => all.filter((x) => slotHour(x) === slotHour(s));

/** Les 7 jours de la semaine de la séance ; un jour passé n'est pas proposé. */
export function moveDays(s: Slot, today: DayKey): { date: DayKey; open: boolean }[] {
  const monday = mondayOf(s.date);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((date) => ({ date, open: date >= today }));
}

/** « Ce jour-là, tu as déjà Push A. » : autres séances du jour choisi, routine du matin à part. */
export function dayTaken(data: Data, s: Slot, date: DayKey): string {
  const names = (data.slots[date] ?? []).filter((x) => x.id !== s.id && x.kind === "seance" && !x.routineStep).map((x) => x.title);
  if (!names.length) return "Rien d’autre ce jour-là.";
  return `Ce jour-là, tu as déjà ${names.length > 1 ? `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}` : names[0]}.`;
}

/** « 1 séance à une autre heure garde la sienne. » */
export const otherHourLabel = (n: number) => (n > 1 ? `${n} séances à une autre heure gardent la leur.` : "1 séance à une autre heure garde la sienne.");

// ——— Réglages d'un exercice ———

export type DraftField = "sets" | "target" | "load" | "rest";

/** « 4 × 8 à 60 kg » d'un exercice en cours de réglage ; null s'il est incomplet. */
export function draftSummary(d: ExerciseDraft): string | null {
  const r = checkProgramDraft({ name: "x", exercises: [{ ...d, week: undefined }] });
  return r.ok ? exerciseSummary(r.value.exercises[0]) : null;
}

/** Valeur montrée dans le champ : une charge vide se lit 0. */
export const fieldText = (d: ExerciseDraft, f: DraftField) => (f === "load" ? d.load || "0" : d[f]);

/** Nombre lu dans un champ (secondes pour une durée, km pour une distance) ; null si ce n'est pas une valeur permise. */
function readField(d: Pick<ExerciseDraft, "kind">, f: DraftField, text: string): number | null {
  if (f === "sets") return parseCount(text, 1, MAX_SETS);
  if (f === "load") return text.trim() ? parseDecimal(text, 0, MAX_LOAD_KG) : 0;
  if (f === "rest") return parseDuration(text);
  if (d.kind === "duree") return parseDuration(text) || null;
  return d.kind === "distance" ? parseDecimal(text, 0.01, MAX_DISTANCE_KM) : parseCount(text, 1, 9999);
}

/** Le nombre remis en forme (« 1:30 », « 2,5 ») ; une charge à 0 redevient vide, et touchée elle passe avant la dernière fois. */
const withNumber = (d: ExerciseDraft, f: DraftField, n: number): ExerciseDraft => ({
  ...d,
  [f]: f === "load" && !n ? "" : f === "rest" || (f === "target" && d.kind === "duree") ? formatClockInput(n) : decimalInput(n),
  ...(f === "load" ? { loadSet: LOAD_TOUCHED } : {}),
  // Séries réglées en semaine allégée, puis de nouveau une fois la semaine redevenue normale : un réglage comme un autre.
  ...(f === "sets" && d.week && !d.week.light ? { week: undefined } : {}),
});

/** Texte tapé au clavier : le brouillon changé, ou null tant que la valeur n'est pas permise (l'ancienne reste). */
export function typeField(d: ExerciseDraft, f: DraftField, text: string): ExerciseDraft | null {
  const n = readField(d, f, text);
  return n == null ? null : withNumber(d, f, n);
}

/** − et + : 1 série, 1 répétition, 2,5 kg, 15 s de repos, 5 s puis 1 min de durée, 500 m (100 m sous 1 km). */
export function stepField(d: ExerciseDraft, f: DraftField, dir: 1 | -1): ExerciseDraft {
  const now = readField(d, f, d[f]) ?? 0;
  // Au passage d'un palier, « + » puis « − » ramènent à la même valeur.
  const under = (limit: number) => now < limit || (dir < 0 && now === limit);
  const step = f === "load" ? LOAD_STEP : f === "rest" ? 15 : f === "sets" || d.kind === "reps" ? 1 : d.kind === "duree" ? (under(300) ? 5 : 60) : under(1) ? 0.1 : 0.5;
  const min = f === "load" || f === "rest" ? 0 : f === "target" && d.kind !== "reps" ? step : 1;
  const max = f === "sets" ? MAX_SETS : f === "load" ? MAX_LOAD_KG : f === "rest" ? 3600 : d.kind === "distance" ? MAX_DISTANCE_KM : d.kind === "duree" ? 24 * 3600 : 9999;
  return withNumber(d, f, Math.max(min, Math.min(max, now + dir * step)));
}

/** Un exercice créé se compte en répétitions, en durée ou en distance. */
export function setDraftKind(d: ExerciseDraft, kind: ExerciseKind): ExerciseDraft {
  if (d.kind === kind) return d;
  const next = { ...d, kind, target: DEFAULT_TARGET[kind], sets: kind === "distance" ? "1" : "3", load: "", loadSet: undefined };
  return d.week?.light ? lightDraft(next) : next;
}

// ——— Séries d'une séance allégée (lot 57f) ———

const sameExercise = (a: Pick<ExerciseDraft, "name" | "kind">) => (b: Pick<ExerciseDraft, "name" | "kind">) => a.kind === b.kind && exerciseKey(a.name) === exerciseKey(b.name);

/** Autre chose que le nombre de séries a changé : en semaine allégée, lui seul ne concerne que cette séance. */
export const changedBeyondSets = (start: ExerciseDraft[], now: ExerciseDraft[]) => {
  const rest = (list: ExerciseDraft[]) => list.map((d) => ({ ...d, sets: "" }));
  return draftChanged(rest(start), rest(now));
};

/** Le nombre de séries d'un exercice vient de changer ; un exercice ajouté compte s'il a été réglé. */
export const setsChanged = (start: ExerciseDraft[], now: ExerciseDraft[]) =>
  now.some((d) => {
    const before = start.filter(sameExercise(d));
    return before.length ? !before.some((x) => x.sets === d.sets) : byHand(d);
  });

/** Ancien écran, qui ne montre que les séries normales : un nombre réglé à la main reste si on n'a pas touché aux séries. */
export const keepSetsByHand = <T extends Pick<ExerciseValue, "name" | "kind" | "sets">>(p: Program, list: T[]): (T & { setsByHand?: number })[] =>
  list.map((e) => ({ ...e, setsByHand: p.exercises.find((x) => sameExercise(e)(x) && x.sets === e.sets)?.setsByHand }));

/** Séries de cet exercice faites la dernière fois : à la même séance, sinon où que ce soit ; [] si jamais fait. */
export function lastDoneSets(data: Data, s: Pick<Slot, "id" | "date" | "programId">, typeId: string | null | undefined): Measure[] {
  let sets = lastSets(data, s, typeId);
  for (let i = data.workouts.length - 1; typeId && i >= 0 && !sets.length; i--) {
    const w = data.workouts[i];
    if (w.slotId !== s.id) sets = (data.measures[w.date] ?? []).filter((m) => m.slotId === w.slotId && m.typeId === typeId);
  }
  return sets;
}

/** « 4 × 8 à 60 kg » vraiment fait la dernière fois (`lastDoneSets`) ; '' si jamais fait. */
export function lastTime(data: Data, s: Pick<Slot, "id" | "date" | "programId">, d: Pick<ExerciseDraft, "name" | "kind">): string {
  if (d.kind === "intervalles") return "";
  const sets = lastDoneSets(data, s, findExercise(data.measureTypes, d.name, d.kind)?.id);
  return sets.length ? doneSummary(d, sets) : "";
}

/**
 * Charge que la séance proposera pour cet exercice (lot 65a, `nextLoad`) : la préparation la montre au lieu de la
 * charge prévue. null : pas de charge à montrer (durée, distance).
 */
export function comingLoad(data: Data, s: Pick<Slot, "id" | "date" | "programId">, d: Pick<ExerciseDraft, "name" | "kind" | "load" | "loadSet">): ProposedLoad | null {
  if (d.kind !== "reps") return null;
  return nextLoad(data, s, { kind: d.kind, load: readField(d, "load", d.load), loadSet: d.loadSet, measureTypeId: findExercise(data.measureTypes, d.name, d.kind)?.id ?? null });
}

/** Brouillon tel qu'il est montré : avec la charge que la séance proposera. */
export const withLoad = (d: ExerciseDraft, p: ProposedLoad | null): ExerciseDraft => (p ? { ...d, load: p.load ? decimalInput(p.load) : "" } : d);

/** Réglage fait sur le brouillon montré (`withLoad`) : tant que la charge n'est pas touchée, celle du programme ne change pas. */
export const keepLoad = (before: ExerciseDraft, next: ExerciseDraft): ExerciseDraft =>
  next.loadSet === LOAD_TOUCHED || next.kind !== before.kind ? next : { ...next, load: before.load };

// ——— « Ajouter un exercice » ———

/** Ordre des types à l'écran. */
export const TYPE_TABS: readonly ExerciseType[] = ["Pull", "Push", "Jambes", "Gainage", "Cardio"];

/**
 * Type d'une séance d'après son nom (« Pull A ») ; `sure` faux quand le nom ne le dit pas (« Haut du corps ») : c'est
 * alors le type de la plupart de ses exercices, et la liste propose aussi les autres.
 */
export function sessionExerciseType(data: Pick<Data, "measureTypes">, name: string, list: Pick<ExerciseDraft, "name" | "kind">[]): { type: ExerciseType; sure: boolean } {
  const named = guessExerciseType(baseName(name));
  if (named) return { type: named, sure: true };
  const types = list.map((d) => {
    const known = findExercise(data.measureTypes, d.name, d.kind);
    return known ? exerciseTypeOf(known) : guessExerciseType(d.name);
  });
  const count = (t: ExerciseType) => types.filter((x) => x === t).length;
  return { type: TYPE_TABS.reduce((a, b) => (count(b) > count(a) ? b : a)), sure: false };
}

/** Exercices dont le nom contient ce qui est tapé (accents, majuscules et tirets ignorés), tous types confondus. */
export function searchTiles(tiles: ExerciseTile[], query: string): ExerciseTile[] {
  const key = exerciseKey(query);
  return key ? tiles.filter((t) => exerciseKey(t.name).includes(key)) : [];
}

/** Nom à créer, avec sa majuscule ; null s'il est vide ou si un exercice porte déjà ce nom. */
export function newExerciseName(tiles: ExerciseTile[], query: string): string | null {
  const [name, key] = [query.trim(), exerciseKey(query)];
  return key && !tiles.some((t) => exerciseKey(t.name) === key) ? name.charAt(0).toUpperCase() + name.slice(1) : null;
}

export const newExerciseDraft = (name: string, type: ExerciseType): ExerciseDraft => ({
  ...NEW_EXERCISE,
  name,
  type,
  ...(type === "Cardio" ? { kind: "duree" as const, sets: "1", target: "30:00", rest: "0:00" } : {}),
});
