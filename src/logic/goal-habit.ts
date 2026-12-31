// L'habitude qui mène à un objectif (lot 62e2) : combien de pages par jour pour tant de livres, et ce que les deux se disent.
import { addDays, plural } from "./dates";
import { daysBetween, isBooks, said, type GoalView } from "./goals";
import type { GoalAsk } from "./goal-plan";
import { doneDays, countDays, habitsFull, markOf, trackOf, type HabitTrack, type MarkedDay } from "./habit-track";
import { nameAt, daysBefore, pathDays, rampSteps, stageAt } from "./habit-path";
import { splitQuantity, type HabitPlan } from "./habit-form";
import { isChecked } from "./habits";
import { booksByDay, booksText, pagesText, readingMinutes, stageDays } from "./reading";
import { plannedOccurrences } from "./recurring";
import { fold } from "./search";
import type { Data, DayKey, Goal, Habit, Ramp, RecurringRule, Slot } from "./types";

/** L'habitude reliée, tant qu'elle est suivie. */
export const goalHabit = (data: Pick<Data, "habits">, g: Goal): Habit | undefined => (g.habitId ? data.habits.find((h) => h.id === g.habitId && !h.archived) : undefined);

/** Répétitions en cours d'une habitude : son activité dans le planning. */
export const habitRules = (data: Pick<Data, "rules">, habitId: string, today: DayKey): RecurringRule[] => data.rules.filter((r) => r.habitId === habitId && (!r.until || r.until >= today));

/** Prochaine activité d'une répétition, pas encore faite : celle à ouvrir pour « Changer l'heure ». Pas forcément déjà créée. */
export function nextOccurrence(data: Data, r: RecurringRule, today: DayKey): Slot | undefined {
  for (let i = 0; i < 15; i++) {
    const day = addDays(today, i);
    const s = [...(data.slots[day] ?? []), ...plannedOccurrences(data, day, () => r.id)].find((x) => x.ruleId === r.id && !x.done);
    if (s) return s;
  }
}

/** « faite 1 jour sur 7 », sur les 30 derniers jours ; '' avant une semaine de suivi. */
function often(t: HabitTrack, today: DayKey): string {
  const days = lastDays(t, t.start, today);
  if (days.length < 7) return "";
  const n = countDays(days, 7).held;
  return `faite ${plural(n ? Math.max(1, Math.round((n * 7) / days.length)) : 0, "jour")} sur\u00a07`;
}

/** Les 30 derniers jours suivis depuis `from` ; aujourd'hui ne compte pas tant qu'il n'est pas noté. */
const lastDays = (t: HabitTrack, from: DayKey, today: DayKey): MarkedDay[] =>
  Array.from({ length: 31 }, (_, i) => addDays(today, i - 30))
    .filter((k) => k >= from)
    .map((day) => ({ day, mark: markOf(t, day, today) }))
    .filter((d) => d.mark !== "hors" && (d.day !== today || d.mark !== "vide"))
    .slice(-30);

// ——— Livres : la plus petite allure qui suffit ———

export const READING_QUESTION = "Tu lis combien, en ce moment ?";
export const READ_NOW = [
  { label: "5 ou moins", pages: 5 },
  { label: "10 pages par jour", pages: 10 },
  { label: "20 ou plus", pages: 20 },
];
export const READING_HOUR = "21:00";
const PAGES_MAX = 60;
/** Au-delà, le chiffre exact n'apprend plus rien. */
const PAGES_SHOWN = 100;

export interface ReadingPlan {
  /** Marches de l'escalier, avec leur premier jour ; une seule : le départ suffit */
  steps: { pages: number; minutes: number; from: DayKey }[];
  /** Trop de pages par jour : ce qu'il faudrait, à la place de l'escalier */
  tooMuch: string;
  says: string;
  /** « Lire 5 pages », ce qui est à faire le premier jour */
  title: string;
  /** Ce qui sera écrit : l'habitude, son activité (`minutes` du premier palier) et le premier jour */
  habit: Pick<HabitPlan, "fields" | "base">;
  minutes: number;
  first: DayKey;
  /** Cinq habitudes déjà : il faut d'abord en arrêter une */
  needsStop: boolean;
}

/** L'habitude de lecture déjà là, quantité ignorée (« Lire 20 pages ») : celle qui est suivie, sinon la dernière arrêtée. */
export function readingHabit(data: Pick<Data, "habits">): Habit | undefined {
  const list = data.habits.filter((h) => ["lire", "lecture"].includes(fold(splitQuantity(h.name)?.name ?? h.name.trim())));
  return list.find((h) => !h.archived) ?? list.at(-1);
}

/** « Tu as déjà « Lire 20 pages », faite 1 jour sur 7. » ; '' sans habitude de lecture. */
export function readingFact(data: Data, today: DayKey): string {
  const h = readingHabit(data);
  if (!h) return "";
  const name = `« ${nameAt(h, daysBefore(data, h, today))} »`;
  if (h.archived) return `Tu reprends ${name}, avec son historique.`;
  const n = often(trackOf(data, h, today), today);
  return `Tu as déjà ${name}${n ? `, ${n}` : ""}.`;
}

/** Plan de lecture pour finir les livres qui restent, en partant de `pages` par jour, à `hour`. */
export function readingPlan(data: Data, v: GoalView, pages: number, hour: string, today: DayKey, now: string): ReadingPlan {
  const first = hour < now ? addDays(today, 1) : today;
  const days = daysBetween(first, v.goal.due!) + 1;
  const books = Math.ceil(v.total - v.current);
  const levels = (to: number) => (to === pages ? [pages] : rampSteps({ from: pages, to }));
  let to = pages;
  while (to <= PAGES_SHOWN && !((booksByDay(levels(to), 0, days).at(-1) ?? 0) >= books)) to += 5;

  const base = readingHabit(data) ?? null;
  const verb = base ? (splitQuantity(base.name)?.name ?? base.name.trim()) : "Lire";
  const ramp: Ramp | null = to > pages ? { from: pages, to, unit: "pages" } : null;
  // Même chemin, encore à son premier palier : il continue. Sinon il repart à 0, l'historique reste (règle du 56b).
  const done = base ? pathDays(data, base, addDays(first, -1)) : 0;
  const same = !!ramp && base?.ramp?.from === ramp.from && base.ramp.to === ramp.to && base.ramp.unit === ramp.unit && stageAt(done) === 0;
  const restart = !!ramp && !!base && !same;
  const track = base ? trackOf(data, base, today) : null;
  const anchored = !!track && !restart && track.anchored;
  const steps = stageDays(levels(to), same ? done : 0, days).map((s) => ({ pages: s.pages, minutes: readingMinutes(s.pages), from: addDays(first, s.at) }));
  return {
    steps,
    tooMuch: to > PAGES_MAX ? `Il faudrait ${to > PAGES_SHOWN ? `plus de ${PAGES_SHOWN}` : to} pages par jour. Baisse le but ou repousse la date.` : "",
    says: `En lisant 9 jours sur 10, tu finis ${booksText(books)} de 300\u00a0pages.${restart && track && doneDays(track, today) ? " Tu repars à 0, ton historique\u00a0reste." : ""}`,
    title: `${verb} ${pagesText(pages)}`,
    habit: {
      base,
      fields: {
        name: ramp ? verb : `${verb} ${pagesText(pages)}`,
        after: base?.after ?? "",
        perWeek: 7,
        ramp,
        pathFrom: restart ? (isChecked(data, today, base.id) ? addDays(today, 1) : first) : (base?.pathFrom ?? null),
        anchored,
      },
    },
    minutes: readingMinutes(pages),
    first,
    needsStop: !anchored && !(track && !base!.archived && !track.anchored) && habitsFull(data, today),
  };
}

// ——— Un autre chiffre : Aube ne sait pas le convertir, l'utilisateur dit quelle habitude y mène ———

export function habitAsk(data: Data, v: GoalView, today: DayKey): Pick<GoalAsk, "fact" | "question" | "choices"> {
  const m = v.monthly!;
  const each = m.every > 1 ? `${said(v.goal, 1)} tous les ${m.every} mois` : `${said(v.goal, m.need)} ${m.left > 1 ? "par mois" : "ce mois-ci"}`;
  const choice = (label: string, hint: string, id: string | null) => ({ label, hint, marks: [], says: "", answer: { do: "habitude" as const, id } });
  return {
    fact: `Il te faut ${each}.`,
    question: "Quelle habitude t’y mène ?",
    choices: [...data.habits.filter((h) => !h.archived).map((h) => choice(nameAt(h, daysBefore(data, h, today)), often(trackOf(data, h, today), today).replace(/^./, (x) => x.toUpperCase()), h.id)), choice("Une nouvelle habitude", "Elle démarre petit, puis elle monte", null)],
  };
}

// ——— Reliés dans les deux sens ———

export interface GoalHabitLine {
  habit: Habit;
  /** « Lire 10 pages, à 21:00 » */
  label: string;
  /** « 27 jours sur 30 », depuis que l'habitude mène à l'objectif */
  held: string;
  /** Sous 70 %, à partir d'une semaine */
  bad: boolean;
  /** Les 7 derniers jours */
  week: MarkedDay[];
}

/** L'habitude reliée, sur la page de l'objectif ; null s'il n'y en a pas. */
export function goalHabitLine(data: Data, g: Goal, today: DayKey): GoalHabitLine | null {
  const habit = goalHabit(data, g);
  if (!habit) return null;
  const track = trackOf(data, habit, today);
  const from = g.habitFrom ?? track.start;
  const days = lastDays(track, from, today);
  const n = countDays(days, habit.perWeek);
  const hour = habitRules(data, habit.id, today).find((r) => !r.untimed)?.start;
  return {
    habit,
    label: `${nameAt(habit, daysBefore(data, habit, today)).replace(/(\d) (?=\S+$)/, "$1\u00a0")}${hour ? `, à\u00a0${hour}` : ""}`,
    held: days.length ? `${plural(n.held, "jour")} sur ${days.length}` : from > today ? "dès demain" : "dès aujourd’hui",
    bad: days.length >= 7 && n.held * 10 < n.goal * 7,
    week: Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((day) => ({ day, mark: day < from ? "hors" : markOf(track, day, today) })),
  };
}

/** Sur la page de l'habitude : « Mène à 20 livres », « 2 finis ». */
export const goalLead = (v: GoalView): { label: string; value: string } => ({
  label: `Mène à ${said(v.goal, v.total)}`,
  value: isBooks(v.goal) ? (v.current ? `${v.current} fini${v.current >= 2 ? "s" : ""}` : "aucun fini") : v.done ? "atteint" : `${v.current} sur ${v.total}`,
});
