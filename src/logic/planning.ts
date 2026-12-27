// Planning du jour (lot 3) : catégories, répétition choisie dans l'éditeur, liste « À faire aujourd'hui »
// (tâches sans heure et habitudes sans bloc), report des tâches, ligne « maintenant » de la frise.
import { weekday } from "./dates";
import type { FlowItem } from "./blocks";
import type { Category, Data, DayKey, Habit, RecurringRule, RuleType, Slot } from "./types";

// ——— Catégories ———

export const CATEGORY_NAME_MAX = 20;

/** Couleurs proposées pour une catégorie (lisibles sur le fond noir ; le jaune reste celui de l'appli). */
export const CATEGORY_COLORS = ["#4F8EF7", "#3DDC84", "#B57BFF", "#FF8A3D", "#FF5C8A", "#2EC4C9", "#E8E8E8", "#A0785A"] as const;

/** Catégorie d'un bloc (archivée comprise : la couleur reste affichée), ou undefined. */
export const categoryOf = (data: Pick<Data, "categories">, id: string | null | undefined): Category | undefined =>
  id ? data.categories.find((c) => c.id === id) : undefined;

/** Catégories proposées dans l'éditeur : celles en cours, et celle du bloc même si elle a été archivée depuis. */
export const categoryChoices = (data: Pick<Data, "categories">, current?: string | null) =>
  data.categories.filter((c) => !c.archived || c.id === current);

// ——— Répétition dans l'éditeur ———

/** Choix de répétition de l'éditeur. « Chaque semaine » = le jour de la semaine du bloc. */
export type RepeatChoice = "once" | "daily" | "weekdays" | "weekly" | "custom";

export const REPEAT_CHOICES: { value: RepeatChoice; label: string }[] = [
  { value: "once", label: "Jamais" },
  { value: "daily", label: "Chaque jour" },
  { value: "weekdays", label: "Jours de semaine" },
  { value: "weekly", label: "Chaque semaine" },
  { value: "custom", label: "Jours au choix" },
];

const WEEK: [number, string][] = [[1, "Lun"], [2, "Mar"], [3, "Mer"], [4, "Jeu"], [5, "Ven"], [6, "Sam"], [0, "Dim"]];
/** Valeur de la ligne « Répétition » : les jours au choix en clair, « Lun, Mer », « Sauf Dim » (lot 55a). */
export function repeatRowLabel(repeat: RepeatChoice, days: number[]): string {
  const names = (keep: boolean) => WEEK.filter(([d]) => days.includes(d) === keep).map(([, n]) => n).join(", ");
  if (repeat !== "custom" || !days.length) return REPEAT_CHOICES.find((r) => r.value === repeat)?.label ?? "";
  const n = WEEK.filter(([d]) => days.includes(d)).length;
  return n === 7 ? "Chaque jour" : n > 4 ? `Sauf ${names(false)}` : names(true);
}

/** Choix à afficher pour un bloc : celui de sa répétition (un seul jour = « Chaque semaine »), sinon « Jamais ». */
export function repeatChoiceOf(rule: Pick<RecurringRule, "type" | "days"> | null | undefined): RepeatChoice {
  if (!rule) return "once";
  if (rule.type === "custom") return rule.days.length === 1 ? "weekly" : "custom";
  return rule.type;
}

/** Choix de l'éditeur → type et jours enregistrés de la répétition (null pour « Jamais »). */
export function ruleShape(choice: RepeatChoice, days: number[], day: DayKey): { type: RuleType; days: number[] } | null {
  if (choice === "once") return null;
  if (choice === "weekly") return { type: "custom", days: [weekday(day)] };
  if (choice === "custom") return { type: "custom", days: [...new Set(days)].sort((a, b) => a - b) };
  return { type: choice, days: [] };
}

/** Description d'un bloc : la sienne, sinon celle de sa répétition. */
export function slotNote(data: Pick<Data, "rules">, s: Slot): string {
  if (s.note) return s.note;
  return (s.ruleId ? data.rules.find((r) => r.id === s.ruleId)?.note : "") ?? "";
}

// ——— À faire aujourd'hui ———

export type TodoItem = { kind: "slot"; slot: Slot } | { kind: "habit"; habit: Habit; done: boolean };

/**
 * Liste « À faire aujourd'hui » : les tâches et blocs sans heure du jour, puis les habitudes qui n'ont
 * aucun bloc ce jour-là (une habitude planifiée à une heure est dans la frise, pas ici).
 * Les tâches d'abord, puis les habitudes ; dans chaque groupe, ce qui reste à faire passe avant ce qui
 * est coché, l'ordre d'origine étant gardé sinon.
 */
export function todoItems(data: Data, day: DayKey): TodoItem[] {
  const slots = (data.slots[day] ?? []).filter((s) => !s.skipped && !s.routineStep);
  const planned = new Set(slots.map((s) => s.habitId).filter(Boolean));
  const checked = data.checks[day] ?? [];
  const tasks = slots.filter((s) => s.untimed).map((slot): TodoItem => ({ kind: "slot", slot }));
  const habits = data.habits.filter((h) => !h.archived && !planned.has(h.id)).map((habit): TodoItem => ({ kind: "habit", habit, done: checked.includes(habit.id) }));
  const isDone = (i: TodoItem) => (i.kind === "slot" ? i.slot.done : i.done);
  const sort = (l: TodoItem[]) => [...l.filter((i) => !isDone(i)), ...l.filter(isDone)];
  return [...sort(tasks), ...sort(habits)];
}

/** En-tête de la carte « À faire » : tâches restantes, tout fait (liste non vide), habitudes cochées / actives ce jour. */
export interface TodoSummary {
  tasksLeft: number;
  allDone: boolean;
  habitsDone: number;
  habitsTotal: number;
}

/** Résumé de la carte « À faire » ; les habitudes comptent toutes, y compris celles planifiées dans la frise. */
export function todoSummary(data: Data, day: DayKey, items: TodoItem[]): TodoSummary {
  const active = data.habits.filter((h) => !h.archived);
  const checked = data.checks[day] ?? [];
  const left = (i: TodoItem) => (i.kind === "slot" ? !i.slot.done : !i.done);
  return {
    tasksLeft: items.filter((i) => i.kind === "slot" && left(i)).length,
    allDone: items.length > 0 && !items.some(left),
    habitsDone: active.filter((h) => checked.includes(h.id)).length,
    habitsTotal: active.length,
  };
}

/**
 * Bilan du soir (lot 9) : blocs du planning faits sur prévus ce jour-là, avec ou sans heure,
 * sauf ceux sautés. Calculé à l'affichage, jamais enregistré ; les habitudes n'y sont pas (Volt les compte).
 */
export function planBalance(data: Data, day: DayKey): { done: number; total: number } {
  const slots = (data.slots[day] ?? []).filter((s) => !s.skipped && !s.routineStep);
  return { done: slots.filter((s) => s.done).length, total: slots.length };
}

/** Texte du bilan du soir : « 3 faites sur 4 », ou « Aucun bloc au planning ». */
export const planBalanceLabel = ({ done, total }: { done: number; total: number }) =>
  total ? `${done} ${done > 1 ? "faites" : "faite"} sur ${total}` : "Aucun bloc au planning";

/** Âge d'une tâche reportée, à droite de son titre (lot 51b) : « 7 j ». */
export const taskAgeLabel = (n: number | undefined) => (n && n > 0 ? `${n} j` : "");
/** Le même, dit par le lecteur d'écran : « depuis 7 jours ». */
export const taskAgeSpoken = (n: number | undefined) => (n && n > 0 ? `depuis ${n} jour${n > 1 ? "s" : ""}` : "");
/** Indicateur discret d'une tâche reportée : « reportée ×2 », ou "" si jamais reportée. */
export const carriedLabel = (n: number | undefined) => (n && n > 0 ? `reportée ×${n}` : "");

// ——— Frise : ligne « maintenant » ———

/**
 * Place de la ligne « maintenant » dans la frise : avant le premier élément qui commence après `now`
 * (à la fin si tout est passé). Un bloc en cours (commencé, pas fini) reste au-dessus de la ligne.
 */
export function nowIndex(items: FlowItem[], now: string): number {
  const i = items.findIndex((it) => it.time > now);
  return i === -1 ? items.length : i;
}
