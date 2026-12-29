// Onglet Semaine : « Planning tenu » (lot 47), puis sept lignes qui ne montrent que ce qui sort de la routine (lot 63a).
import { addDays, mondayOf, range } from "./dates";
import { isTask, mustDecide, pendingCopy } from "./late";
import { movesAsCopy } from "./move";
import { planBalance } from "./planning";
import { plannedOccurrences } from "./recurring";
import { slotRecords } from "./seances";
import { fold } from "./search";
import type { Data, DayKey, Slot, WeekTask } from "./types";

/** passe : jour fini ; vide : rien de prévu, ce jour-là ou aujourd'hui. */
export type WeekPlanState = "passe" | "aujourdhui" | "avenir" | "vide";

export interface WeekPlanDay {
  day: DayKey;
  state: WeekPlanState;
  done: number;
  total: number;
  /** Part tenue, de 0 à 100 ; null pour un jour à venir ou sans rien de prévu */
  pct: number | null;
}

export interface WeekPlan {
  days: WeekPlanDay[];
  /** Total fait / total prévu des jours passés ; null s'il n'y a encore rien à compter (le lundi, par exemple) */
  pct: number | null;
}

const share = (done: number, total: number) => (total ? Math.round((done / total) * 100) : null);

/** Données d'un jour avec ses blocs répétés pas encore créés (l'appli ne les crée qu'en ouvrant le jour). */
function withPlanned(data: Data, day: DayKey): Data {
  let n = 0;
  return { ...data, slots: { ...data.slots, [day]: [...(data.slots[day] ?? []), ...plannedOccurrences(data, day, () => `prevu-${n++}`)] } };
}

/**
 * Activités manquées un autre jour que celui où elles sont maintenant : de `from` à la veille de `to`. Une tâche reportée
 * (`carried`), et depuis le lot 63a une séance ou un rendez-vous raté, puis recalé depuis Semaine.
 */
const missedElsewhere = (data: Data) =>
  Object.values(data.slots)
    .flat()
    .filter((s) => s.carried && !s.skipped && !s.routineStep)
    .map((slot) => {
      const from = slot.carriedFrom ?? addDays(slot.date, -slot.carried!);
      return { slot, from, to: addDays(from, slot.carried!) };
    });

/**
 * « Planning tenu » : `planBalance` de chaque jour, plus deux choses qu'il ne voit pas dans un jour passé :
 * - une tâche reportée a changé de date ; elle compte comme non tenue chacun des `carried` jours qui précèdent ;
 * - un bloc répété n'est créé qu'en ouvrant le jour ; prévu un jour où l'appli est restée fermée, il compte aussi.
 * Déplacée ensuite à la main, elle garde ses jours manqués là où ils étaient (`carriedFrom`, lot 53). Une tâche à heure
 * fixe ratée compte ce jour-là ; sa copie, seulement à partir du lendemain.
 */
export function weekPlan(data: Data, monday: DayKey, today: DayKey): WeekPlan {
  const carried = missedElsewhere(data);
  const days = range(monday, addDays(monday, 6)).map((day): WeekPlanDay => {
    const { done, total: kept } = planBalance(withPlanned(data, day), day);
    if (day > today) return { day, state: "avenir", done, total: kept, pct: null };
    const total = kept + (day < today ? carried.filter((c) => c.from <= day && day < c.to && c.slot.date !== day).length : 0);
    const pct = share(done, total);
    if (pct == null) return { day, state: "vide", done, total, pct };
    return day === today ? { day, state: "aujourdhui", done, total, pct } : { day, state: "passe", done, total, pct };
  });
  const past = days.filter((d) => d.state === "passe");
  const sum = (f: (d: WeekPlanDay) => number) => past.reduce((a, d) => a + f(d), 0);
  return { days, pct: share(sum((d) => d.done), sum((d) => d.total)) };
}

/** recale : raté ce jour-là, puis mis à un autre jour ou fait depuis (`to`). */
export type WeekItemState = "fait" | "rate" | "recale" | "avenir";

/** Une activité dans la ligne ou le panneau d'un jour. */
export interface WeekItem {
  /** Unique dans son jour */
  key: string;
  /** Le bloc lui-même ; reporté ou recalé, il est maintenant à un autre jour que `day` */
  slot: Slot;
  day: DayKey;
  state: WeekItemState;
  to: DayKey | null;
}

export interface WeekLine extends WeekPlanDay {
  /** Tout ce qui sort de la routine : par heure, sans heure à la fin */
  items: WeekItem[];
  /** La ligne du jour : une tâche reportée plusieurs jours n'y est qu'au premier */
  line: WeekItem[];
  /** « Ce qui revient chaque jour », habitudes à une heure comprises : pas affiché, mais compté dans le pourcentage */
  routine: { done: number; total: number };
}

/** Revient au moins ce nombre de jours dans la semaine : c'est la routine. */
const ROUTINE_DAYS = 5;

/**
 * Ce qui fait partie de la routine de la semaine. Une répétition se juge sur ses jours prévus, pas sur ceux qui restent :
 * commencée un jeudi ou coupée par un jour off, elle ne vient pas remplir les lignes. Une séance de programme n'en fait jamais partie.
 */
function routineOf(data: Data, days: DayKey[]): (s: Slot) => boolean {
  const rules = new Set(data.rules.filter((r) => r.type !== "custom" || new Set(r.days).size >= ROUTINE_DAYS).map((r) => r.id));
  const seen = new Map<string, Set<DayKey>>();
  const name = (s: Slot) => fold(s.title.trim());
  for (const day of days) for (const s of withPlanned(data, day).slots[day]) if (!s.skipped && !s.routineStep) seen.set(name(s), (seen.get(name(s)) ?? new Set()).add(day));
  return (s) => !s.planId && (!!s.habitId || rules.has(s.ruleId ?? "") || (seen.get(name(s))?.size ?? 0) >= ROUTINE_DAYS);
}

/** Calée : à un jour à venir, ou aujourd'hui à une heure. Reportée par Aube, une tâche arrive aujourd'hui sans heure : elle attend encore. */
const isPlaced = (s: Slot, today: DayKey) => s.date > today || (s.date === today && !s.untimed);

/** Où est maintenant une tâche à heure fixe ratée : sa copie (lot 53), si elle est faite ou calée à un autre jour. */
function copyDay(data: Data, s: Slot, today: DayKey): DayKey | null {
  if (!s.copied) return null;
  const root = s.copyOf ?? s.id;
  const copy = Object.values(data.slots).flat().find((x) => x.copyOf === root && x.id !== s.id && !x.copied && !x.skipped);
  return copy && copy.date !== s.date && (copy.done || isPlaced(copy, today)) ? copy.date : null;
}

const byTime = (a: WeekItem, b: WeekItem) => Number(!!a.slot.untimed) - Number(!!b.slot.untimed) || a.slot.start.localeCompare(b.slot.start);

/** Les sept jours de l'onglet Semaine, et « Planning tenu ». */
export function weekView(data: Data, monday: DayKey, today: DayKey): { pct: number | null; days: WeekLine[] } {
  const plan = weekPlan(data, monday, today);
  const isRoutine = routineOf(data, plan.days.map((d) => d.day));
  const elsewhere = missedElsewhere(data).filter(({ slot }) => !isRoutine(slot));
  const days = plan.days.map((d): WeekLine => {
    const { day } = d;
    const slots = withPlanned(data, day).slots[day].filter((s) => !s.skipped && !s.routineStep);
    const own = slots
      .filter((s) => !isRoutine(s))
      .map((slot): WeekItem => {
        const missed = !slot.done && (day < today || (day === today && (!!slot.copied || !!data.sessionFails[day]?.includes(slot.id))));
        const to = missed ? copyDay(data, slot, today) : null;
        return { key: slot.id, slot, day, state: slot.done ? "fait" : to ? "recale" : missed ? "rate" : "avenir", to };
      });
    const gone = day < today ? elsewhere.filter((x) => x.from <= day && day < x.to && x.slot.date !== day) : [];
    // Une tâche en attente aujourd'hui n'est pas recalée : c'est Aube qui la reporte chaque matin. Avec une heure, elle l'est.
    const past = gone.map(({ slot }): WeekItem => {
      const waiting = isTask(slot) && !slot.done && !isPlaced(slot, today);
      const to = waiting ? copyDay(data, slot, today) : slot.date;
      return { key: `${slot.id}-${day}`, slot, day, state: to ? "recale" : "rate", to };
    });
    // Copie d'une tâche dont le jour raté est dans la semaine : cette ligne-là la montre déjà.
    const first = new Set(gone.filter((x) => (day === x.from || day === monday) && !(x.slot.copyOf && x.from > monday)).map((x) => x.slot.id));
    const kept = slots.filter(isRoutine);
    return {
      ...d,
      items: [...own, ...past].sort(byTime),
      line: [...own, ...past.filter((x) => first.has(x.slot.id))].sort(byTime),
      routine: { done: kept.filter((s) => s.done).length, total: kept.length },
    };
  });
  return { pct: plan.pct, days };
}

/** Déjà notée : la déplacer emporterait ses séries à un autre jour. Reportée 3 fois : elle se fait ou se supprime (lot 54b). */
export type Stuck = "notee" | "reportee" | null;
export function weekStuck(data: Data, s: Slot, today: DayKey): Stuck {
  const r = slotRecords(data, s.id);
  if (r.sets || r.workout) return "notee";
  return mustDecide(s, today) ? "reportee" : null;
}

/**
 * Comment une activité change de jour depuis Semaine (lot 63a) : « copie » pour une tâche ratée, comme au lot 53 ; « trace »
 * pour le reste, déplacé pour ne pas compter un échec et une séance de trop (lot 48d), mais toujours raté le jour prévu.
 */
export function weekMove(data: Pick<Data, "sessionFails" | "workouts">, s: Slot, today: DayKey, now: string): "copie" | "trace" | "simple" {
  if (!movesAsCopy(data, s, today, now)) return "simple";
  return isTask(s) ? "copie" : "trace";
}

// ——— À caler cette semaine (lot 63b) ———

/** Tâches sans jour, au plus ; les ratés ne comptent pas. */
export const WEEK_TASKS_MAX = 6;

/** Une activité à caler : un raté de la semaine, ou une tâche qui n'a pas encore de jour. */
export type ToPlace = { key: string; title: string } & ({ missed: WeekItem; task: null } | { missed: null; task: WeekTask });

/**
 * Tâches sans jour de la semaine affichée. Celles des semaines passées restent dans la semaine en cours : en attendant le
 * point du dimanche (lot 62c), qui demandera quoi en faire, aucune ne doit se perdre.
 */
export const weekTasksOf = (data: Pick<Data, "weekTasks">, monday: DayKey, today: DayKey): WeekTask[] =>
  data.weekTasks.filter((t) => t.week === monday || (monday === mondayOf(today) && t.week < monday));

/**
 * « À caler » : les ratés de la semaine en cours, puis les tâches sans jour. N'y sont pas : une séance déjà notée, qui ne
 * bouge pas, et une tâche ratée dont la suite est déjà calée ou supprimée. Ratée plusieurs jours, elle n'y est qu'une fois.
 */
export function toPlace(data: Data, days: WeekLine[], monday: DayKey, today: DayKey): ToPlace[] {
  const seen = new Set<string>();
  const waits = ({ slot, state }: WeekItem) => {
    if (state !== "rate" || weekStuck(data, slot, today) === "notee") return false;
    const root = slot.copyOf ?? slot.id;
    if (seen.has(root)) return false;
    if (slot.copied) {
      const copy = pendingCopy(data.slots, slot);
      if (!copy || isPlaced(copy, today)) return false;
    }
    seen.add(root);
    return true;
  };
  const missed = monday === mondayOf(today) ? days.flatMap((d) => d.line).filter(waits) : [];
  return [
    ...missed.map((x) => ({ key: x.key, title: x.slot.title, missed: x, task: null })),
    ...weekTasksOf(data, monday, today).map((x) => ({ key: x.id, title: x.title, missed: null, task: x })),
  ];
}

/** Le bloc à cocher aujourd'hui pour une tâche ratée qui attend encore ; null : elle se coche au jour raté (« C'était fait »). */
export function waitingToday(data: Data, x: WeekItem, today: DayKey): Slot | null {
  const live = pendingCopy(data.slots, x.slot) ?? x.slot;
  return isTask(live) && live.date === today && !live.done ? live : null;
}

// ——— Deux rangées par ligne ———

/** Largeur prudente d'un texte, par lettre, en part de sa taille : Android ne la donne qu'une fois le texte dessiné. */
const letter = (ch: string) => (/[iljtfrI.,:;!'’|()\s-]/.test(ch) ? 0.36 : /[mwMW%]/.test(ch) ? 0.9 : /[A-ZÀ-Ý]/.test(ch) ? 0.7 : 0.58);
export const textWidth = (text: string, size: number) => [...text].reduce((sum, ch) => sum + letter(ch), 0) * size;

/**
 * Range des activités sur deux rangées au plus. Ce qui ne tient pas passe dans « +2 » : le fait se cache d'abord, puis
 * l'à venir, le raté en dernier ; à égalité, le plus tard dans la journée. Un nom trop long laisse sa place à « +2 »
 * et finit par « … » ; « +2 » n'est jamais seul sur sa rangée : la dernière activité y descend avec lui.
 */
export function fitLine(widths: number[], states: WeekItemState[], room: number, more: (hidden: number) => number): { rows: number[][]; hidden: number } {
  const rank = (i: number) => ({ fait: 0, recale: 0, avenir: 1, rate: 2 })[states[i]];
  const leave = widths.map((_, i) => i).sort((a, b) => rank(a) - rank(b) || b - a);
  let shown = widths.map((_, i) => i);
  const most = room - more(widths.length);
  for (;;) {
    const hidden = widths.length - shown.length;
    const rows: number[][] = [[]];
    let used = 0;
    const put = (w: number) => {
      if (used && used + w > room) {
        rows.push([]);
        used = 0;
      }
      used += w;
    };
    for (const i of shown) {
      put(Math.min(widths[i], most));
      rows.at(-1)!.push(i);
    }
    if (hidden) put(more(hidden));
    if (rows.length <= 2 || shown.length <= 1) {
      if (rows.length > 1 && !rows.at(-1)!.length) rows.at(-1)!.push(rows.at(-2)!.pop()!);
      return { rows: rows.filter((r) => r.length).slice(0, 2), hidden };
    }
    shown = shown.filter((i) => i !== leave[hidden]);
  }
}
