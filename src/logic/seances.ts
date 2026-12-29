// Séances (chantier Séances, S1) : ce qui a été fait, prévu, noté.
import { addDays, fromKey, mondayOf, plural } from "./dates";
import { planTotalSec } from "./intervals";
import { formatDuration } from "./sleep";
import { exerciseKey } from "./exercises";
import { setLabel } from "./live-set";
import { formatClock, formatSeconds } from "./timer";
import { decimalInput, formatDistance, formatLoad, MAX_DISTANCE_KM, MAX_LOAD_KG, fillSets, LOAD_TOUCHED, opensSession, parseCount, parseDecimal, parseDuration, shareLabel, slotMeasures, sumSets } from "./workout";
import type { Data, DayKey, Exercise, Measure, Plan, Program, Slot, Workout } from "./types";

const isSession = (s: Slot) => s.kind === "seance" && !s.skipped;

/** Séance faite : bloc coché, ou séance finie (durée enregistrée). */
export const sessionDone = (data: Data, s: Slot) => s.done || data.workouts.some((w) => w.slotId === s.id && w.durationSec != null);

/** « Faire maintenant » (lot 52) : séance avec modèle, d'un jour passé, pas faite. Elle passe à aujourd'hui, sans copie. */
export const canCatchUp = (data: Data, s: Slot, today: DayKey) => opensSession(s) && s.date < today && !sessionDone(data, s);

/** Une valeur de série : répétitions, durée ou distance. */
function setValue(kind: Exercise["kind"], v: number): string {
  if (kind === "duree" || kind === "intervalles") return formatSeconds(v);
  if (kind === "distance") return formatDistance(v);
  return String(v);
}

type SetRow = Pick<Measure, "value" | "load"> & { seconds?: number | null };

/** Séries consécutives à la même charge ; une charge absente vaut 0. */
export function loadGroups<T extends Pick<Measure, "load">>(sets: T[]): { load: number; sets: T[] }[] {
  const groups: { load: number; sets: T[] }[] = [];
  for (const m of sets) {
    const load = m.load ?? 0;
    const last = groups.at(-1);
    if (last?.load === load) last.sets.push(m);
    else groups.push({ load, sets: [m] });
  }
  return groups;
}

/**
 * Ce qui a été fait pour un exercice, une partie par charge, dans l'ordre (lot 65a) : « 4 × 8 à 70 kg », « 8, 8, 7, 6 à
 * 70 kg », « 3 × 10 à 39 kg, puis 10 à 45 kg ». Une seule série : « 1 × 8 », car « 8 » ou « 8 à 70 kg » se lirait mal ;
 * une durée ou une distance reste seule (« 5,25 km en 27:18 »). « — » si aucune série notée.
 */
export function doneSummary(e: Pick<Exercise, "kind">, sets: SetRow[]): string {
  if (!sets.length) return "—";
  const reps = e.kind === "reps";
  // Distance : le temps mis, s'il est noté.
  const text = (m: SetRow) => setValue(e.kind, m.value) + (e.kind === "distance" && m.seconds ? ` en ${formatClock(m.seconds)}` : "");
  const groups = reps ? loadGroups(sets) : [{ load: 0, sets }];
  return groups
    .map((g, i) => {
      const vals = g.sets.map(text);
      const alone = vals.length === 1 && (!reps || i > 0);
      const base = alone ? vals[0] : vals.every((v) => v === vals[0]) ? `${vals.length} × ${vals[0]}` : vals.join(", ");
      return g.load ? `${base} à ${formatLoad(g.load)}` : groups.length > 1 ? `${base} sans poids` : base;
    })
    .join(", puis ");
}

/** Séries à faire ce jour-là : le nombre réglé à la main (lot 57f), sinon une de moins en semaine allégée (au moins 1). */
export const daySets = (e: { sets: number; setsByHand?: number | null }, light: boolean) => e.setsByHand ?? (light ? Math.max(1, e.sets - 1) : e.sets);

/** La séance est allégée par sa semaine deload ; un modèle déjà « deload » (sans version normale) ne l'est pas deux fois. */
export const isDeloadSession = (s: Pick<Slot, "deload">, p: Pick<Program, "id" | "name" | "sourceId"> | undefined) => !!s.deload && !!p && !isDeload(p.name) && !isFreeSession(p);

/** Nom d'une séance libre (lot P3b), tant qu'elle n'est pas gardée comme modèle. */
export const FREE_SESSION = "Séance libre";

/** Séance libre : composée avec les tuiles, sans modèle. Elle est sa propre origine (`sourceId`), donc absente des listes. */
export const isFreeSession = (p: Pick<Program, "id" | "sourceId"> | undefined) => !!p && p.sourceId === p.id;

/** Programme d'un bloc Séance tel qu'il se fait ce jour-là (copie « juste aujourd'hui » comprise, séries réduites en semaine deload ou réglées à la main). */
export const sessionProgram = (data: Data, s: Slot): Program | undefined => {
  const p = s.programId ? data.programs.find((x) => x.id === s.programId) : undefined;
  const light = isDeloadSession(s, p);
  return p && (light || p.exercises.some((e) => e.setsByHand)) ? { ...p, exercises: p.exercises.map((e) => ({ ...e, sets: daySets(e, light) })) } : p;
};

/** Séries notées pour ce bloc, groupées par exercice du modèle (dans l'ordre du modèle). */
export function doneExercises(data: Data, s: Slot): { name: string; summary: string }[] {
  const program = sessionProgram(data, s);
  if (!program) return [];
  const measures = (data.measures[s.date] ?? []).filter((m) => m.slotId === s.id);
  return program.exercises.map((e) => ({ name: e.name, summary: doneSummary(e, measures.filter((m) => m.typeId === e.measureTypeId)) }));
}

/** Séries prévues et faites, exercice par exercice, d'une séance faite ; null si le prévu ou les séries manquent. */
function plannedAndDone(data: Data, s: Slot): { sets: number[]; counts: number[] } | null {
  const planned = data.workouts.find((w) => w.slotId === s.id)?.planned;
  if (!planned?.length || !sessionDone(data, s)) return null;
  const noted = (data.measures[s.date] ?? []).filter((m) => m.slotId === s.id).map((m) => m.typeId);
  if (!noted.length) return null;
  // Exercice réuni avec un autre depuis : ses séries ont changé de type.
  const now = new Map(data.measureTypes.map((t) => [t.id, t.mergedInto ?? t.id]));
  return { sets: planned.map((e) => e.sets), counts: fillSets(planned.map((e) => ({ typeId: now.get(e.typeId) ?? e.typeId, sets: e.sets })), noted) };
}

/**
 * Séance finie avant la fin (lot 58b) : « 5 sur 7 », exercices finis sur prévus ce jour-là. '' si elle est complète, pas
 * faite, sans série notée, ou d'avant le lot 33 (prévu inconnu).
 */
export function partialLabel(data: Data, s: Slot): string {
  const x = plannedAndDone(data, s);
  return x ? shareLabel(x.sets, x.counts) : "";
}

/** « Arrêtée à 1 série sur 20 » (lot 65a) : une séance finie avant la fin ne se lit pas comme une réussite. '' sinon. */
export function stoppedLabel(data: Data, s: Slot): string {
  const x = plannedAndDone(data, s);
  return x && shareLabel(x.sets, x.counts) ? stoppedAt(sumSets(x.counts), sumSets(x.sets)) : "";
}
export const stoppedAt = (done: number, total: number) => `Arrêtée à ${plural(done, "série")} sur ${total}`;

/** « Push A, 5 sur 7 » : nom d'une séance faite, qui n'est jamais montrée comme complète si elle ne l'est pas. */
export const doneTitle = (data: Data, s: Slot): string => [s.title, partialLabel(data, s)].filter(Boolean).join(", ");

/** « Reprendre » une séance finie avant la fin : le jour même seulement ; après, « Modifier » la corrige. */
export const canResume = (data: Data, s: Slot, today: DayKey): boolean => s.date === today && opensSession(s) && !!partialLabel(data, s);

/** Modèles de séance listés (ni archivés, ni copies « juste aujourd'hui »). */
export const sessionModels = (data: Pick<Data, "programs">): Program[] => data.programs.filter((p) => !p.archived && !p.sourceId);

/**
 * Écran Modèles rangé par programme (lot 29) : un groupe par programme non retiré qui a des modèles (en cours, puis
 * à venir, puis terminés, chacun par date de début), puis les modèles sans programme (`plan` null, toujours présent).
 */
export function modelGroups(data: Pick<Data, "programs" | "imports">, today: DayKey): { plan: Plan | null; models: Program[] }[] {
  const models = sessionModels(data);
  const rank = (p: Plan) => (p.start > today ? 1 : today < addDays(p.start, p.weeks * 7) ? 0 : 2);
  const groups = data.imports
    .filter((p) => !p.removed)
    .sort((a, b) => rank(a) - rank(b) || a.start.localeCompare(b.start))
    .map((plan) => ({ plan, models: models.filter((m) => m.planId === plan.id) }))
    .filter((g) => g.models.length);
  const grouped = new Set(groups.flatMap((g) => g.models));
  return [...groups, { plan: null, models: models.filter((m) => !grouped.has(m)) }];
}

/** Historique : les séances faites, la plus récente d'abord. */
export function sessionHistory(data: Data): HistoryItem[] {
  const slots = Object.values(data.slots).flat();
  const live = slots.filter((s) => isSession(s) && sessionDone(data, s));
  const ids = new Set(live.map((s) => s.id));
  // Séance finie dont le bloc a été supprimé ou retiré du planning : encore comptée dans l'Analyse, donc listée ici
  // (« bloc retiré du planning ») pour pouvoir la supprimer (S5).
  const removed: HistoryItem[] = data.workouts
    .filter((w) => w.durationSec != null && !ids.has(w.slotId))
    .map((w) => {
      const slot = slots.find((s) => s.id === w.slotId);
      const p = data.programs.find((x) => x.id === w.programId);
      const model = p?.sourceId ? (data.programs.find((x) => x.id === p.sourceId) ?? p) : p;
      return {
        id: w.slotId,
        date: w.date,
        start: slot?.start ?? "",
        end: slot?.end ?? "",
        title: slot?.title ?? model?.name ?? "Séance",
        habitId: null,
        ruleId: null,
        done: true,
        kind: "seance",
        untimed: !slot?.start,
        programId: w.programId,
        routineStep: slot?.routineStep,
        removed: true,
      };
    });
  return [...live, ...removed].sort((a, b) => b.date.localeCompare(a.date) || (b.start || "99").localeCompare(a.start || "99"));
}

/** Ligne de l'Historique : une séance faite ; `removed` = son bloc a été supprimé ou retiré du planning. */
export type HistoryItem = Slot & { removed?: boolean };

// ——— S5 : garde-fous ———

/** Ce qui est noté pour un bloc : nombre de séries et séance commencée (durée, ressenti). */
export function slotRecords(data: Data, slotId: string): { sets: number; workout: boolean } {
  let sets = 0;
  for (const list of Object.values(data.measures)) for (const m of list) if (m.slotId === slotId) sets++;
  return { sets, workout: data.workouts.some((w) => w.slotId === slotId) };
}

/** Phrase de la question avant de supprimer un bloc déjà noté : « 6 séries notées et la durée de la séance ». */
export function recordsLabel(r: { sets: number; workout: boolean }): string {
  const sets = r.sets ? `${r.sets} série${r.sets > 1 ? "s" : ""} notée${r.sets > 1 ? "s" : ""}` : "";
  return [sets, r.workout ? "la durée de la séance" : ""].filter(Boolean).join(" et ");
}

/** Question avant « Annuler la séance » (lot 41). */
export function cancelSessionLabel(sets: number): string {
  return `${sets > 1 ? `${sets} séries notées seront effacées` : "1 série notée sera effacée"}. La séance redevient prévue.`;
}

/** Séance sans heure, pas encore faite, déjà prévue ce jour-là (à planifier plutôt que d'en ajouter une autre). */
export function untimedSession(data: Data, date: DayKey): Slot | undefined {
  return (data.slots[date] ?? []).find((s) => isSession(s) && s.untimed && !s.routineStep && !sessionDone(data, s));
}

/** Délai sous lequel une série validée juste après la précédente demande confirmation (double toucher). */
export const DOUBLE_TAP_MS = 2000;

/** « 30 min 14 · ressenti 7/10 » : durée réelle et ressenti d'une séance faite (vide si rien de noté). */
export function doneLength(data: Data, s: Slot): string {
  const w = data.workouts.find((x) => x.slotId === s.id);
  return [w?.durationSec ? formatSeconds(w.durationSec) : "", w?.rpe ? `ressenti ${w.rpe}/10` : ""].filter(Boolean).join(" · ");
}

// ——— S2 : note de séance, durée estimée ———

/** Modèle d'origine d'un programme (une copie « juste aujourd'hui » compte pour son modèle). */
export function modelId(data: Pick<Data, "programs">, programId: string | null | undefined): string | null {
  if (!programId) return null;
  return data.programs.find((p) => p.id === programId)?.sourceId ?? programId;
}

/** Séances finies du même modèle que ce bloc, sans lui, de la plus récente à la plus ancienne. */
function sameModel(data: Data, s: Slot): Workout[] {
  const model = modelId(data, s.programId);
  if (!model) return [];
  return data.workouts.filter((w) => w.slotId !== s.id && w.durationSec != null && w.date <= s.date && modelId(data, w.programId) === model).reverse();
}

/** Nom d'une séance pour la reconnaître d'une fois sur l'autre : « Push A » = « push-a » (accents, majuscules, espaces ignorés). */
const sessionKey = (data: Pick<Data, "programs">, programId: string | null | undefined) => {
  const name = data.programs.find((p) => p.id === programId)?.name;
  return name ? exerciseKey(name) : "";
};

/**
 * Séries notées pour un exercice à la dernière séance du même nom (« Push A ») ou du même modèle, sans ce bloc :
 * la plus récente où cet exercice a des séries (séance finie ou non), dans l'ordre où elles ont été faites. [] si aucune.
 * Une séance libre (lot P3b) n'a pas de « même séance » : c'est la dernière fois que l'exercice a été fait, où que ce soit.
 */
export function lastSets(data: Pick<Data, "programs" | "workouts" | "measures">, s: Pick<Slot, "id" | "date" | "programId">, typeId: string | null | undefined): Measure[] {
  if (!typeId) return [];
  const model = modelId(data, s.programId);
  const key = sessionKey(data, s.programId);
  if (!model && !key) return [];
  const free = isFreeSession(data.programs.find((p) => p.id === s.programId));
  const same = (w: Workout) => free || (!!model && modelId(data, w.programId) === model) || (!!key && sessionKey(data, w.programId) === key);
  const past = data.workouts.filter((w) => w.slotId !== s.id && w.date <= s.date && same(w));
  for (let i = past.length - 1; i >= 0; i--) {
    const w = past[i];
    const sets = (data.measures[w.date] ?? []).filter((m) => m.slotId === w.slotId && m.typeId === typeId);
    if (sets.length) return sets;
  }
  return [];
}

/**
 * La charge prévue a été réglée à la main en préparant, et pas encore faite (lot 57b) : elle passe avant celle de la
 * dernière fois. Réglée pour cette séance seulement, elle tient jusqu'à elle, même si une autre est faite entre-temps ;
 * réglée pour toutes, elle vaut pour la prochaine, et la suivante repart de ce qui a été fait. `last` : `lastSets`.
 */
export function loadByHand(data: Pick<Data, "workouts" | "measures">, s: Pick<Slot, "id" | "programId">, e: Pick<Exercise, "kind" | "loadSet" | "measureTypeId">, last: Pick<Measure, "date" | "time">[]): boolean {
  const at = e.loadSet;
  if (e.kind !== "reps" || !at) return false;
  if (at !== "seance") return !last.some((m) => `${m.date} ${m.time}` >= at);
  // Bloc dupliqué : la même liste, déjà faite dans l'autre séance.
  return !data.workouts.some((w) => w.slotId !== s.id && w.programId === s.programId && (data.measures[w.date] ?? []).some((m) => m.slotId === w.slotId && m.typeId === e.measureTypeId));
}

/** Charge proposée pour une série, et d'où elle vient quand ce n'est pas celle de la dernière fois. */
export interface ProposedLoad {
  load: number;
  /** « programme » : réglée en préparant ; « avant » : changée à une série de cette séance ; '' : rien à expliquer */
  from: "" | "programme" | "avant";
}

/**
 * Charge proposée pour la série qui suit `noted`, les séries déjà notées de cet exercice dans la séance (lots 20 et 65a).
 * Tant que rien ne change : la charge réglée en préparant (`byHand`), sinon celle de la même série la dernière fois (sans
 * charge compris), sinon celle de la série d'avant, sinon la charge prévue. Dès qu'une série a été notée à une autre
 * charge que celle proposée, la dernière notée reste pour les suivantes, zéro compris. Tout se déduit des séries
 * notées : séance quittée puis reprise, ou série corrigée, le résultat est le même. `justSet` : la charge vient d'être
 * réglée par « Modifier la séance », elle passe aussi avant la série d'avant.
 */
export function proposedLoad({ last, noted, planned, byHand, justSet }: { last: Pick<Measure, "load">[]; noted: Pick<Measure, "load">[]; planned: number | null | undefined; byHand?: boolean; justSet?: boolean }): ProposedLoad {
  const kg = (i: number) => noted[i]?.load ?? 0;
  const base = (i: number) => (byHand ? (planned ?? 0) : last[i] ? (last[i].load ?? 0) : i > 0 ? kg(i - 1) : (planned ?? 0));
  const i = noted.length;
  const changed = !justSet && noted.some((_, k) => kg(k) !== base(k));
  const load = changed ? kg(i - 1) : base(i);
  const same = !last[i] || load === (last[i].load ?? 0);
  return { load, from: same ? "" : changed ? "avant" : "programme" };
}

/** Charge que la séance proposera pour cet exercice : la même partout, de la préparation à la série. */
export function nextLoad(data: Pick<Data, "workouts" | "measures" | "programs">, s: Pick<Slot, "id" | "date" | "programId">, e: Pick<Exercise, "kind" | "load" | "loadSet" | "measureTypeId">): ProposedLoad {
  const last = lastSets(data, s, e.measureTypeId);
  const noted = slotMeasures(data.measures[s.date] ?? [], s.id).filter((m) => m.typeId === e.measureTypeId);
  return proposedLoad({ last, noted, planned: e.load, byHand: loadByHand(data, s, e, last), justSet: e.loadSet === LOAD_TOUCHED });
}

/** Exercices d'une séance à faire, avec la charge qu'elle proposera au lieu de la charge prévue. */
export const withNextLoads = (data: Data, s: Slot, p: Program): Program => ({ ...p, exercises: p.exercises.map((e) => (e.kind === "reps" ? { ...e, load: nextLoad(data, s, e).load || null } : e)) });

/** « Réglé dans ton programme » : d'où vient la charge affichée ; '' quand c'est celle de la dernière fois. */
export const loadOrigin = (p: ProposedLoad): string => ({ "": "", programme: "Réglé dans ton programme", avant: "Ton poids de la série d’avant" })[p.from];

/** Ligne grise d'une série : « Dernière fois : 8 à 70 kg » (la même série la dernière fois) ; '' si elle n'existait pas. */
export function lastSetLabel(e: Pick<Exercise, "kind">, last: (Pick<Measure, "value" | "load"> & { seconds?: number | null })[], set: number): string {
  return last[set] && e.kind !== "intervalles" ? `Dernière fois : ${setLabel(e, last[set])}` : "";
}

/**
 * Note de la séance d'avant, du même modèle ('' si elle n'en a pas). Plus rien ne la recopie d'une séance à l'autre (lot 58d) :
 * remonter plus loin montrerait indéfiniment une vieille note comme si elle était de la dernière fois.
 */
export const previousNote = (data: Data, s: Slot): string => sameModel(data, s)[0]?.note ?? "";

/** « Ta note du 26 décembre » : au-dessus de `previousNote`, dans la préparation (lot 65b1). */
export const previousNoteTitle = (data: Data, s: Slot): string => {
  const day = sameModel(data, s)[0]?.date;
  return day ? `Ta note du ${fromKey(day).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}` : "";
};

/** À l'effort, une répétition de plus sur dix (10 %) vaut environ 3 % de charge. */
const LOAD_WEIGHT = 3;

/** Un exercice qui a bougé depuis la dernière fois : « + 2,5 kg », « − 3 reps », « 1 min 20 plus vite ». */
export interface Gap {
  name: string;
  up: boolean;
  text: string;
}

/**
 * « Depuis la dernière fois » (lot 58d) : les trois plus gros écarts, hausses d'abord. Pour chaque exercice, autant de séries
 * des deux côtés (les premières) : une séance écourtée ou une semaine allégée ne passe pas pour une baisse. Kilos si la charge
 * la plus lourde a changé, sinon répétitions, durée ou distance ; à distance égale, le temps mis. Le plus gros écart se juge
 * en proportion, seule façon de comparer des kilos et des répétitions ; 1 % de charge en vaut 3 de répétitions. [] : rien n'a bougé ; null : rien à comparer.
 */
export function sinceLast(data: Data, s: Slot): Gap[] | null {
  const mine = slotMeasures(data.measures[s.date] ?? [], s.id);
  const gaps: (Gap & { size: number })[] = [];
  const seen = new Set<string>();
  let compared = false;
  for (const e of sessionProgram(data, s)?.exercises ?? []) {
    const typeId = e.measureTypeId;
    if (!typeId || seen.has(typeId)) continue;
    seen.add(typeId);
    const last = lastSets(data, s, typeId);
    const now = mine.filter((m) => m.typeId === typeId).slice(0, last.length);
    if (!now.length) continue;
    compared = true;
    const before = last.slice(0, now.length);
    const add = (diff: number, base: number, text: string, up = diff > 0, weight = 1) => gaps.push({ name: e.name, up, text, size: base ? (weight * Math.abs(diff)) / base : 1 });
    const signed = (diff: number, text: string) => `${diff > 0 ? "+" : "−"}\u00a0${text}`;
    const heaviest = (list: Measure[]) => Math.max(...list.map((m) => m.load ?? 0));
    const total = (list: Measure[]) => list.reduce((n, m) => n + m.value, 0);
    const time = (list: Measure[]) => (list.every((m) => m.seconds) ? list.reduce((n, m) => n + m.seconds!, 0) : 0);
    const kg = Math.round((heaviest(now) - heaviest(before)) * 100) / 100;
    const diff = total(now) - total(before);
    const size = Math.abs(diff);
    if (e.kind === "reps" && kg) add(kg, heaviest(before), signed(kg, formatLoad(Math.abs(kg))), kg > 0, LOAD_WEIGHT);
    else if (diff) add(diff, total(before), signed(diff, e.kind === "reps" ? plural(size, "rep") : e.kind === "distance" ? formatDistance(size) : formatSeconds(size)));
    else if (e.kind === "distance" && time(now) && time(before) && time(now) !== time(before)) {
      const sec = time(now) - time(before);
      add(sec, time(before), `${formatSeconds(Math.abs(sec))} plus ${sec < 0 ? "vite" : "lent"}`, sec < 0);
    }
  }
  if (!compared) return null;
  return gaps
    .sort((a, b) => b.size - a.size)
    .slice(0, 3)
    .sort((a, b) => Number(b.up) - Number(a.up))
    .map(({ name, up, text }) => ({ name, up, text }));
}

/** Temps d'un exercice sans les repos, en secondes : ~3 s par répétition, durée prévue, 6 min/km, séquence. */
function exerciseSec(e: Exercise): number {
  if (e.kind === "intervalles") return e.intervals ? planTotalSec(e.intervals) : e.target;
  if (e.kind === "reps") return e.sets * e.target * 3;
  if (e.kind === "distance") return e.sets * e.target * 0.36;
  return e.sets * e.target;
}

/**
 * Durée estimée d'une séance, en minutes arrondies à 5 : moyenne des 3 dernières séances réelles du même modèle ;
 * à défaut, calcul (exercices et repos prévus). null sans modèle ou sans exercice.
 */
export function estimateMinutes(data: Data, s: Slot): number | null {
  const program = sessionProgram(data, s);
  if (!program?.exercises.length) return null;
  const last = sameModel(data, s)
    .filter((w) => (w.durationSec ?? 0) > 0)
    .slice(0, 3);
  const sec = last.length
    ? last.reduce((n, w) => n + (w.durationSec ?? 0), 0) / last.length
    : program.exercises.reduce((n, e) => n + exerciseSec(e) + e.restSec * e.sets, 0);
  return Math.max(5, Math.round(sec / 300) * 5);
}

/** « ~55 min », « ~1 h 15 » ; vide sans estimation. */
export function estimateLabel(data: Data, s: Slot): string {
  const m = estimateMinutes(data, s);
  return m == null ? "" : `~${formatDuration(m)}`;
}

/** « cette semaine », « semaine prochaine », « semaine dernière », « dans 3 semaines », « il y a 2 semaines ». */
export function weekRelative(day: DayKey, today: DayKey): string {
  const n = Math.round((fromKey(mondayOf(day)).getTime() - fromKey(mondayOf(today)).getTime()) / (7 * 86_400_000));
  if (n === 0) return "cette semaine";
  if (n === 1) return "semaine prochaine";
  if (n === -1) return "semaine dernière";
  return n > 0 ? `dans ${n} semaines` : `il y a ${-n} semaines`;
}

/** « 7 – 13 déc. », « 28 déc. – 3 janv. » : du lundi au dimanche de la semaine qui contient `day`. */
export function weekRange(day: DayKey): string {
  const monday = mondayOf(day);
  const sunday = addDays(monday, 6);
  const f = (k: DayKey, month: boolean) => fromKey(k).toLocaleDateString("fr-FR", month ? { day: "numeric", month: "short" } : { day: "numeric" });
  const sameMonth = monday.slice(0, 7) === sunday.slice(0, 7);
  return `${f(monday, !sameMonth)} – ${f(sunday, true)}`;
}

// ——— S2b : « Modifier » une séance faite ———

/** Une série en cours de correction (champs texte) ; id null = série ajoutée. */
export interface SetDraft {
  id: string | null;
  /** Répétitions, durée (« 0:45 ») ou distance en km (« 5,25 ») */
  value: string;
  /** Charge en kg (répétitions) ; vide = sans charge */
  load: string;
  /** Temps mis (distance), « 27:18 » ; vide = non noté */
  time: string;
}

export interface WorkoutEditDraft {
  groups: { exerciseId: string; name: string; kind: Exercise["kind"]; typeId: string; sets: SetDraft[] }[];
  /** Durée de la séance, « 54:12 » ou « 54 » (minutes) */
  duration: string;
  rpe: number | null;
  note: string;
}

/** Une série vide prête à remplir : la dernière de l'exercice recopiée, sinon la valeur prévue. */
export function newSetDraft(e: Pick<Exercise, "kind" | "target" | "load">, last?: SetDraft): SetDraft {
  if (last) return { ...last, id: null };
  const value = e.kind === "reps" ? String(e.target) : e.kind === "distance" ? decimalInput(e.target / 1000) : formatClock(e.target);
  return { id: null, value, load: e.kind === "reps" && e.load ? decimalInput(e.load) : "", time: "" };
}

/** Brouillon de correction d'une séance faite : ses séries notées par exercice du modèle, durée, ressenti, note. */
export function workoutEditDraft(data: Data, s: Slot): WorkoutEditDraft {
  const program = sessionProgram(data, s);
  const w = data.workouts.find((x) => x.slotId === s.id);
  const measures = (data.measures[s.date] ?? []).filter((m) => m.slotId === s.id);
  const groups = (program?.exercises ?? [])
    .filter((e) => e.measureTypeId)
    .map((e) => ({
      exerciseId: e.id,
      name: e.name,
      kind: e.kind,
      typeId: e.measureTypeId!,
      sets: measures
        .filter((m) => m.typeId === e.measureTypeId)
        .map((m) => ({
          id: m.id,
          value: e.kind === "reps" ? String(m.value) : e.kind === "distance" ? decimalInput(m.value / 1000) : formatClock(m.value),
          load: m.load ? decimalInput(m.load) : "",
          time: e.kind === "distance" && m.seconds ? formatClock(m.seconds) : "",
        })),
    }));
  return { groups, duration: w?.durationSec != null ? formatClock(w.durationSec) : "", rpe: w?.rpe ?? null, note: w?.note ?? "" };
}

export interface WorkoutEdit {
  sets: { id: string | null; typeId: string; value: number; load: number | null; seconds: number | null }[];
  durationSec: number | null;
  rpe: number | null;
  note: string;
}

/** Durée de séance : « 54 » (minutes), « 54:12 » (minutes:secondes) ; vide = non notée. */
function parseSessionDuration(t: string): number | null | undefined {
  const v = t.trim();
  if (!v) return null;
  let m = /^(\d{1,3})$/.exec(v);
  if (m) return Number(m[1]) * 60;
  m = /^(\d{1,3}):([0-5]\d)$/.exec(v);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  return undefined;
}

/** Vérifie une correction : chaque série lisible, sinon un message qui dit laquelle. */
export function checkWorkoutEdit(d: WorkoutEditDraft): { ok: true; value: WorkoutEdit } | { ok: false; error: string } {
  const sets: WorkoutEdit["sets"] = [];
  for (const g of d.groups) {
    for (const [i, set] of g.sets.entries()) {
      const where = `${g.name}, série ${i + 1}`;
      let value: number | null;
      let seconds: number | null = null;
      if (g.kind === "reps") value = parseCount(set.value, 0, 9999);
      else if (g.kind === "distance") {
        const km = parseDecimal(set.value, 0, MAX_DISTANCE_KM);
        value = km == null ? null : Math.round(km * 1000);
        if (set.time.trim()) {
          seconds = parseDuration(set.time);
          if (seconds == null) return { ok: false, error: `${where} : temps invalide (ex. 27:18).` };
        }
      } else value = parseDuration(set.value);
      if (value == null) return { ok: false, error: `${where} : ${g.kind === "reps" ? "nombre de répétitions" : g.kind === "distance" ? "distance" : "durée"} invalide.` };
      let load: number | null = null;
      if (g.kind === "reps" && set.load.trim()) {
        load = parseDecimal(set.load, 0, MAX_LOAD_KG);
        if (load == null) return { ok: false, error: `${where} : charge invalide (en kg, ex. 62,5).` };
      }
      sets.push({ id: set.id, typeId: g.typeId, value, load: load || null, seconds });
    }
  }
  const durationSec = parseSessionDuration(d.duration);
  if (durationSec === undefined) return { ok: false, error: "Durée invalide (en minutes, ex. 54 ou 54:12)." };
  if (d.rpe != null && (!Number.isInteger(d.rpe) || d.rpe < 1 || d.rpe > 10)) return { ok: false, error: "Ressenti invalide (1 à 10)." };
  return { ok: true, value: { sets, durationSec, rpe: d.rpe, note: d.note.trim() } };
}

/** Résumé d'un modèle de séance dans la fiche : « 6 exercices · ~55 min ». */
export function modelSummary(data: Data, programId: string): string {
  const p = data.programs.find((x) => x.id === programId);
  if (!p) return "";
  const probe = { id: "", date: "", start: "", end: "", title: "", habitId: null, ruleId: null, done: false, programId } satisfies Slot;
  const est = estimateLabel(data, probe);
  return [plural(p.exercises.length, "exercice"), est].filter(Boolean).join(" · ");
}

/** Durée estimée d'un modèle, en minutes (null sans estimation) : donne la fin d'une séance à son choix. */
export function modelMinutes(data: Data, programId: string): number | null {
  return estimateMinutes(data, { id: "", date: "", start: "", end: "", title: "", habitId: null, ruleId: null, done: false, programId });
}

/** Modèle « deload » (semaine allégée) : son nom contient « deload », majuscules et accents ignorés (« Pull A – Déload »). */
export const isDeload = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .includes("deload");

/** Choix du modèle d'une séance (lot 15b) : programme du moment d'abord, versions normales et deload à part, puis le reste. */
export interface ModelChoices {
  /** Programme en cours le jour du bloc, à défaut le prochain à venir ; null sans programme importé */
  plan: Plan | null;
  /** Le programme n'a pas encore commencé ce jour-là */
  upcoming: boolean;
  normal: Program[];
  deload: Program[];
  others: Program[];
}

export function modelChoices(data: Pick<Data, "programs" | "imports">, day: DayKey, current?: string | null): ModelChoices {
  // Ni archivés ni copies « juste aujourd'hui », sauf le modèle déjà lié au bloc ; jamais une séance libre (elle a sa ligne à elle).
  const models = data.programs.filter((p) => !isFreeSession(p) && ((!p.archived && !p.sourceId) || p.id === current));
  const plans = data.imports.filter((p) => !p.removed).sort((a, b) => a.start.localeCompare(b.start));
  const end = (p: Plan) => addDays(p.start, p.weeks * 7);
  const running = plans.find((p) => p.start <= day && day < end(p) && models.some((m) => m.planId === p.id));
  const next = running ? undefined : plans.find((p) => p.start > day && models.some((m) => m.planId === p.id));
  const plan = running ?? next ?? null;
  const inPlan = plan ? models.filter((m) => m.planId === plan.id) : [];
  return {
    plan,
    upcoming: !running && !!plan,
    normal: inPlan.filter((m) => !isDeload(m.name)),
    deload: inPlan.filter((m) => isDeload(m.name)),
    others: models.filter((m) => !inPlan.includes(m)),
  };
}
