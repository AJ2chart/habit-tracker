// Routine du matin (lot 44a) : une seule activité faite d'étapes dans l'ordre — check-in, pratique, séance, habitude.
import { daysBefore, nameAt } from "./habit-path";
import { presetById, type PresetId } from "./intervals";
import { parsePractice, parseTiles, practicePreset, TILE_NAMES, type TileId, type TileSettings } from "./tiles";
import type { Data, DayKey, RecurringRule, Slot } from "./types";

/**
 * Une étape. `id` se déduit de ce qu'elle lance : la même étape retirée puis remise garde son avancement du jour.
 * Une habitude garde sa durée (minuteur) ou sa séquence d'intervalles d'avant le lot 44a ; la séquence prime.
 */
export type RoutineStep =
  | { kind: "checkin"; id: "checkin" }
  /** `practice` : « tuile:préréglage » ; `label` et `hint` sont relus dans les réglages des tuiles, jamais enregistrés */
  | { kind: "practice"; id: string; practice: string; label: string; hint: string }
  | { kind: "session"; id: string; programId: string }
  | { kind: "habit"; id: string; habitId: string; minutes?: number; preset?: PresetId };

/** Étape gardée avec un jour (nom de ce jour-là) : la routine peut changer ensuite sans réécrire le passé. */
export interface RoutineDayStep {
  id: string;
  kind: RoutineStep["kind"];
  label: string;
  habitId?: string;
}

/** Une étape de la routine du matin, faite ou non ce jour-là. */
export interface MorningItem {
  key: string;
  label: string;
  done: boolean;
  kind: RoutineStep["kind"];
  /** Sous le nom de l'étape mise en avant : « Carré 4-4-4-4 », « 10 min »… */
  hint?: string;
  /** Habitude à cocher, pour les étapes « habitude » */
  habitId?: string;
  /** Étape minutée (méditation…) : durée en minutes */
  durationMin?: number;
  /** Étape qui lance un préréglage d'intervalles */
  preset?: PresetId;
  /** Pratique d'une tuile, « tuile:préréglage » */
  practice?: string;
  /** Modèle de séance */
  programId?: string;
}

/** Limite du matin : un bloc de l'après-midi ou du soir n'est pas la routine. */
const NOON = "12:00";

export const ROUTINE_NAME = "Routine du matin";
export const CHECKIN_STEP: RoutineStep = { kind: "checkin", id: "checkin" };
export const habitStep = (habitId: string, extra: { minutes?: number; preset?: PresetId } = {}): RoutineStep => ({ kind: "habit", id: `habit-${habitId}`, habitId, ...extra });
export const sessionStep = (programId: string): RoutineStep => ({ kind: "session", id: `session-${programId}`, programId });

/** Étape « pratique » : « Respiration », « Étirements » ; les autres portent le nom de leur tuile. */
export function practiceStep(tiles: Record<TileId, TileSettings>, practice: string): RoutineStep | null {
  const p = practicePreset(tiles, practice);
  if (!p) return null;
  return { kind: "practice", id: `practice-${practice}`, practice, label: p.preset.breath ? "Respiration" : p.tile === "stretching" ? "Étirements" : TILE_NAMES[p.tile], hint: p.preset.name };
}

/** Durée d'étape acceptée : de 1 à 180 minutes, nombre entier. */
export const MAX_STEP_MIN = 180;
export const isStepDuration = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_STEP_MIN;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Étapes enregistrées (réglage `morning_steps`). Avant le lot 44a, c'était une « routine à cocher » : étapes fixes,
 * habitudes, durées et séquences ; elle est reprise telle quelle, le check-in d'abord. Étape abîmée : ignorée.
 */
export function parseRoutine(s: Record<string, string>): RoutineStep[] {
  let raw: unknown;
  try {
    raw = s.morning_steps ? JSON.parse(s.morning_steps) : null;
  } catch {
    raw = null;
  }
  if (!isObject(raw)) return [CHECKIN_STEP];
  const habit = (id: unknown, minutes: unknown, preset: unknown): RoutineStep | null =>
    typeof id !== "string" ? null : habitStep(id, typeof preset === "string" && presetById(preset) ? { preset: preset as PresetId } : isStepDuration(minutes) ? { minutes } : {});
  let steps: (RoutineStep | null)[];
  if (Array.isArray(raw.routine)) {
    const tiles = parseTiles(s);
    steps = raw.routine.filter(isObject).map((x) =>
      x.kind === "checkin"
        ? CHECKIN_STEP
        : x.kind === "practice" && typeof x.practice === "string"
          ? practiceStep(tiles, x.practice)
          : x.kind === "session" && typeof x.programId === "string"
            ? sessionStep(x.programId)
            : x.kind === "habit"
              ? habit(x.habitId, x.minutes, x.preset)
              : null,
    );
  } else {
    // « journal » (énergie du matin, avant le lot 8) s'est fondu dans le check-in ; « plan » n'existe plus (lot 43).
    const old = Array.isArray(raw.steps) ? (raw.steps as unknown[]) : ["sleep"];
    const durations = isObject(raw.durations) ? raw.durations : {};
    const sequences = isObject(raw.sequences) ? raw.sequences : {};
    steps = [
      old.includes("sleep") || old.includes("journal") ? CHECKIN_STEP : null,
      ...(Array.isArray(raw.habits) ? (raw.habits as unknown[]) : []).map((id) => habit(id, durations[String(id)], sequences[String(id)])),
    ];
  }
  const seen = new Set<string>();
  return steps.filter((x): x is RoutineStep => !!x && !seen.has(x.id) && !!seen.add(x.id));
}

/** Étapes à enregistrer : seulement ce qui ne se déduit pas (ni identifiant, ni nom d'une pratique). */
export const serializeRoutine = (steps: RoutineStep[]): string =>
  JSON.stringify({
    routine: steps.map((x) =>
      x.kind === "practice"
        ? { kind: x.kind, practice: x.practice }
        : x.kind === "session"
          ? { kind: x.kind, programId: x.programId }
          : x.kind === "habit"
            ? { kind: x.kind, habitId: x.habitId, minutes: x.minutes, preset: x.preset }
            : { kind: x.kind },
    ),
  });

/**
 * « Ce matin » noté : la nuit et l'énergie (avant déc. 2026, l'humeur du matin en tenait lieu ; toujours
 * comptée pour les anciens jours).
 */
export const isMorningEntryDone = (data: Data, day: DayKey) =>
  !!data.sleep[day] && (data.morning[day]?.energy != null || data.morning[day]?.mood != null);

/** Bloc Séance d'une étape de la routine : gardé pour ses séries, absent des listes du jour. */
export const isRoutineSlot = (s: Pick<Slot, "routineStep">) => !!s.routineStep;

/** Tuile d'une étape « pratique ». */
const stepTile = (i: MorningItem) => parsePractice(i.practice)?.tile;

/** Étape faite ce jour-là. Chaque genre a sa source : saisie du matin, habitude cochée, bloc de la séance, ou coche de l'étape. */
export function isStepDone(data: Data, day: DayKey, step: Pick<RoutineDayStep, "id" | "kind" | "habitId">): boolean {
  if (step.kind === "checkin") return isMorningEntryDone(data, day);
  if (step.kind === "habit") return !!step.habitId && (data.checks[day] ?? []).includes(step.habitId);
  // Séance qui porte le nom d'une habitude (lot 44d) : l'une cochée, l'autre l'est aussi.
  if (step.kind === "session" && step.habitId && (data.checks[day] ?? []).includes(step.habitId)) return true;
  if (step.kind === "session") return (data.slots[day] ?? []).some((s) => s.routineStep === step.id && s.done);
  return (data.routineChecks[day] ?? []).includes(step.id);
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();

/** Nom court d'une étape : la routine est déjà « du matin » (« Morning push ups » → « Push ups », « Respiration 🌬️ » → « Respiration »). */
export function stepName(name: string): string {
  const short = name
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/(^|\s)(du matin|morning)(?=\s|$)/giu, "$1")
    .replace(/\s+/g, " ")
    .trim();
  return short ? short.charAt(0).toUpperCase() + short.slice(1) : name;
}

/** Étapes réglées, dans l'ordre, faites ou non ce jour-là. Une habitude archivée ou un modèle disparu n'y est pas. */
export function morningChecklist(data: Data, day: DayKey, m: { routine: RoutineStep[] }): MorningItem[] {
  return m.routine.flatMap((x): MorningItem[] => {
    const base = { key: x.id, kind: x.kind, done: isStepDone(data, day, x) };
    if (x.kind === "checkin") return [{ ...base, label: "Check-in", hint: "Nuit et énergie · 30 s" }];
    if (x.kind === "practice") return [{ ...base, label: x.label, hint: x.hint, practice: x.practice }];
    if (x.kind === "session") {
      const p = data.programs.find((y) => y.id === x.programId);
      if (!p) return [];
      const label = stepName(p.name);
      const habitId = data.habits.find((h) => !h.archived && fold(stepName(h.name)) === fold(label) && !m.routine.some((y) => y.kind === "habit" && y.habitId === h.id))?.id;
      const own = habitId ? { habitId, done: isStepDone(data, day, { ...x, habitId }) } : {};
      return [{ ...base, ...own, label, hint: `${p.exercises.length} exercice${p.exercises.length > 1 ? "s" : ""}`, programId: p.id }];
    }
    const h = data.habits.find((y) => y.id === x.habitId && !y.archived);
    if (!h) return [];
    const how = x.preset ? { preset: x.preset, hint: presetById(x.preset)?.name } : x.minutes ? { durationMin: x.minutes, hint: `${x.minutes} min` } : { hint: "Habitude du matin" };
    return [{ ...base, label: stepName(nameAt(h, daysBefore(data, h, day))), habitId: h.id, ...how }];
  });
}

/**
 * « Modifier » une séance de la routine (lot 57e1) : `sub` sous le titre, `from` dans le message du retour. Faite ou
 * commencée, elle garde son prévu du jour ; l'après-midi, « ce matin » serait faux.
 */
export function routineEditTiming(state: { done: boolean; started: boolean; now: string }): { sub: string; from: string } {
  if (state.done) return { sub: "Déjà fait : ça comptera dès demain.", from: "dès demain" };
  if (state.started) return { sub: "Déjà commencé : ça comptera dès demain.", from: "dès demain" };
  const from = state.now < NOON ? "dès ce matin" : "dès aujourd’hui";
  return { sub: `Tes changements comptent ${from}.`, from };
}

/** Une routine commence à deux étapes, ou une seule autre que le check-in ; le check-in seul reste une activité du Matin. */
export const isRoutine = (items: Pick<MorningItem, "kind">[]) => items.some((i) => i.kind !== "checkin");

/** Ce qui est gardé avec le jour, pour l'Analyse et les jours passés ; [] sans routine. */
export const routineSnapshot = (items: MorningItem[]): RoutineDayStep[] =>
  isRoutine(items) ? items.map((i) => ({ id: i.key, kind: i.kind, label: i.label, ...(i.habitId ? { habitId: i.habitId } : {}) })) : [];

/** « 2 sur 4 » ; « faite » une fois finie. */
export function routineProgress(items: Pick<MorningItem, "done">[]): string {
  const done = items.filter((i) => i.done).length;
  return done === items.length ? "faite" : `${done} sur ${items.length}`;
}

/** « Reste Étirements, Push ups », ou « Pas fait : … » une fois le matin passé (`over`, lot 45c) ; "" quand tout est fait. */
export function routineLeft(items: Pick<MorningItem, "done" | "label">[], over = false): string {
  const left = items.filter((i) => !i.done).map((i) => i.label);
  return left.length ? `${over ? "Pas fait\u00a0:" : "Reste"} ${left.join(", ")}` : "";
}

/** L'étape a un écran à elle (minuteur, respiration, intervalles, séance, saisie) ; sinon, une habitude à cocher. */
export const stepOpens = (i: MorningItem) => i.kind !== "habit" || !!i.preset || !!i.durationMin;

/** Réglage : répétitions que l'utilisateur a choisi de garder malgré la routine (identifiants, en JSON). */
export const ROUTINE_KEPT_KEY = "routine_kept_rules";
export function parseKeptRules(s: Record<string, string>): string[] {
  try {
    const v: unknown = JSON.parse(s[ROUTINE_KEPT_KEY] ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Blocs répétés du matin (ou sans heure) qui font la même chose qu'une étape : même habitude, même tuile, même modèle
 * de séance ou même nom. Proposés à l'arrêt dans Réglages, jamais arrêtés sans demander ; `kept` : déjà gardés.
 */
export function routineDuplicates(data: Data, today: DayKey, items: MorningItem[], kept: string[] = []): { rule: RecurringRule; step: string }[] {
  return data.rules.flatMap((rule) => {
    if ((rule.until && rule.until < today) || kept.includes(rule.id)) return [];
    const step = matchStep(data, items, rule);
    return step ? [{ rule, step: step.label }] : [];
  });
}

/** Étape qui fait la même chose qu'un bloc du matin (ou sans heure) : même habitude, même tuile, même modèle de séance ou même nom. */
export function matchStep(data: Data, items: MorningItem[], block: Pick<Slot, "title" | "start" | "untimed" | "habitId" | "practice" | "programId">): MorningItem | undefined {
  if (!block.untimed && block.start >= NOON) return undefined;
  const modelOf = (id: string | null | undefined) => data.programs.find((p) => p.id === id)?.sourceId ?? id;
  const tile = parsePractice(block.practice)?.tile;
  const name = fold(stepName(block.title));
  return items.find((i) => {
    const own = stepTile(i);
    return (
      i.kind !== "checkin" &&
      ((!!i.habitId && i.habitId === block.habitId) ||
        (!!tile && tile === own) ||
        (!!i.programId && !!block.programId && modelOf(block.programId) === modelOf(i.programId)) ||
        fold(i.label) === name ||
        (!!own && fold(TILE_NAMES[own]) === name))
    );
  });
}

/**
 * Blocs déjà faits aujourd'hui dont la répétition s'est arrêtée au profit de la routine : ils comptent comme étape faite
 * (vu au lot 44d : respiration faite, puis routine réglée ; l'étape restait à faire et le bloc s'affichait en double).
 */
export function doneBeforeRoutine(data: Data, today: DayKey, items: MorningItem[]): { slotId: string; step: MorningItem }[] {
  return (data.slots[today] ?? []).flatMap((s) => {
    const until = data.rules.find((r) => r.id === s.ruleId)?.until;
    const step = s.done && !s.skipped && !isRoutineSlot(s) && until && until < today ? matchStep(data, items, s) : undefined;
    return step ? [{ slotId: s.id, step }] : [];
  });
}
