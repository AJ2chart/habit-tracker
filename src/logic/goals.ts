import { addDays, fromKey, monthEnd, plural, toKey } from "./dates";
import { pathDays } from "./habit-path";
import { booksByDay, readingLevels } from "./reading";
import { exerciseKey, exerciseList, singular } from "./exercises";
import { sessionProgram } from "./seances";
import type { Data, DayKey, Exercise, Goal, Measure, MeasureType } from "./types";

// ——— Lot 62a : un objectif est une ligne d'arrivée (« 50 kg aux dips », « VAE »), une étoile dans le ciel de sa composante ———
// Trois sortes, d'après ce qui est rempli : sans chiffre, il avance par étapes ; avec un chiffre et un exercice, ses séances
// le mesurent ; avec un chiffre seul, il se note à la main.

export const GOAL_AREAS = ["Sport", "Santé", "Travail", "Finances", "Perso"] as const;
export const GOALS_MAX = 7;
/** « N'avance plus » : aucun progrès depuis 4 semaines (à confirmer à l'usage). */
export const STALL_DAYS = 28;
/** Il faut 4 semaines de recul pour annoncer un rythme. */
const PACE_DAYS = 28;
/** « Trop lent » (lot 62d1) : l'arrivée prévue couvre moins de 80 % du chemin entre le départ et le but. */
const ENOUGH = 0.8;
/** En dessous, un rythme par mois ne veut plus rien dire : « Il te reste 5 kg et 9 jours ». */
export const LAST_DAYS = 14;
export const MONTH_DAYS = 365.25 / 12;
/** Au-delà, une perte de poids coûte aussi du muscle : part du poids de départ, par semaine. Repère général, pas un avis médical. */
const FAST_LOSS = 0.007;
/** Le rythme se lit sur la même période que la courbe : quatre mois. */
const CHART_MONTHS = 4;

/** Ce qu'un exercice mesure, d'après l'unité de l'objectif. */
export type GoalMetric = "charge" | "reps" | "distance";
export const goalMetric = (unit: string): GoalMetric | null => (unit === "kg" ? "charge" : unit === "km" || unit === "m" ? "distance" : unit === "" ? "reps" : null);

export const goalKind = (g: Pick<Goal, "target" | "typeId">): "etapes" | "seances" | "chiffre" => (g.target == null ? "etapes" : g.typeId ? "seances" : "chiffre");
/** Noté à la main dans Sport : le meilleur compte (80 puis 85 kg font 85). Ailleurs, les montants s'ajoutent. */
export const isBest = (g: Pick<Goal, "area">) => g.area === "Sport";
/** Suivi depuis un point de départ (82 kg, pour arriver à 75) : le dernier chiffre noté compte. */
export const isReading = (g: Pick<Goal, "start" | "target" | "typeId">): g is Goal & { start: number; target: number } => g.start != null && goalKind(g) === "chiffre";
/** Les chiffres notés s'ajoutent (épargne, livres lus) : jugés par mois finis (lot 62d1). */
export const isSum = (g: Goal) => goalKind(g) === "chiffre" && !isBest(g) && !isReading(g);
/** Des livres à lire : Aube sait passer des pages par jour aux livres finis (lot 62e2). */
export const isBooks = (g: Goal) => isSum(g) && !/\b(ecrire|publier|vendre|traduire|imprimer)\b/.test(plain(g.title)) && (/^(livres?|bouquins?|romans?)$/.test(plain(g.unit)) || (!g.unit && /\b(lire|lecture|livres?)\b/.test(plain(g.title))));
/** 1 : le chiffre doit monter, -1 : il doit baisser. */
const direction = (g: Goal) => (isReading(g) && g.start > g.target ? -1 : 1);

const round = (n: number) => Math.round(n * 1000) / 1000;
/** « 10 000 », « 37,5 » (espaces insécables). */
export const goalNumber = (n: number) => {
  const [whole, cents] = String(Math.round(n * 100) / 100).split(".");
  return whole.replace(/\B(?=(\d{3})+$)/g, "\u00a0") + (cents ? `,${cents}` : "");
};
export const goalAmount = (n: number, unit: string) => (unit ? `${goalNumber(n)}\u00a0${unit}` : goalNumber(n));

/** Ce que vaut une série pour l'objectif ; null si elle ne compte pas (charge sans répétition). */
export function setTowards(metric: GoalMetric, unit: string, s: Pick<Measure, "value" | "load">): number | null {
  if (!(s.value > 0)) return null;
  if (metric === "charge") return s.load ?? 0;
  return metric === "distance" && unit === "km" ? round(s.value / 1000) : s.value;
}

/** Exercice qui mesure l'objectif aujourd'hui : fusionné depuis (lot 31b), celui qui l'a repris. */
export function goalExercise(types: MeasureType[], typeId: string | null): MeasureType | undefined {
  let t = types.find((x) => x.id === typeId);
  for (let n = 0; t?.mergedInto && n < 20; n++) t = types.find((x) => x.id === t!.mergedInto);
  return t;
}

/** Où en était l'objectif, jour après jour : une entrée à chaque avancée (ou recul noté à la main), la valeur d'alors. */
export function progressDays(data: Pick<Data, "measures" | "measureTypes">, g: Goal): { day: DayKey; value: number }[] {
  const reading = isReading(g);
  const out: { day: DayKey; value: number }[] = reading ? [{ day: g.createdOn, value: g.start }] : [];
  let now = reading ? g.start : 0;
  const add = (day: DayKey, value: number) => {
    if (value === now) return;
    now = value;
    if (out.at(-1)?.day === day) out[out.length - 1].value = value;
    else out.push({ day, value });
  };
  const kind = goalKind(g);
  if (kind === "etapes") {
    const done = g.steps.flatMap((s) => (s.doneOn ? [s.doneOn] : [])).sort();
    done.forEach((day, i) => add(day, i + 1));
  } else if (kind === "seances") {
    const metric = goalMetric(g.unit);
    const id = goalExercise(data.measureTypes, g.typeId)?.id;
    if (metric && id)
      for (const day of Object.keys(data.measures).sort())
        for (const m of data.measures[day]) if (m.typeId === id) add(day, Math.max(now, setTowards(metric, g.unit, m) ?? 0));
  } else for (const a of g.amounts) add(a.date, reading ? a.amount : isBest(g) ? Math.max(now, a.amount) : round(now + a.amount));
  return out;
}

/** Pourquoi l'étoile est rouge : plus aucun progrès, date passée, ou rythme trop lent pour la date. */
export type GoalTrouble = "arret" | "date" | "rythme";

export interface GoalView {
  goal: Goal;
  kind: ReturnType<typeof goalKind>;
  current: number;
  /** Doit baisser (poids) : de `start` à `total` */
  down: boolean;
  /** Chiffre visé, ou nombre d'étapes (0 : pas encore découpé) */
  total: number;
  /** 0 à 1 */
  share: number;
  done: boolean;
  trouble: GoalTrouble | null;
  /** Dernier jour où il a avancé ; null = jamais */
  lastProgress: DayKey | null;
  /** Jours sans avancer (depuis la création s'il n'a jamais avancé) */
  still: number;
  /** Jour d'arrivée au rythme des quatre derniers mois ; null si on ne sait pas encore */
  eta: DayKey | null;
  /** Rythme par mois des quatre derniers mois, dans le sens du chiffre (un poids qui baisse : négatif) ; null si on ne sait pas encore */
  pace: number | null;
  /** Jour où le rythme sera connu ; null s'il l'est déjà */
  paceOn: DayKey | null;
  /** Valeur prévue au jour visé, jamais plus loin que le but ; null sans date ou sans rythme */
  forecast: number | null;
  /** « pas de dips depuis 4 semaines » ; '' si l'exercice a été fait depuis */
  absent: string;
  /** Mois par mois, pour les chiffres qui s'ajoutent avec une date */
  monthly: GoalMonthly | null;
  /** Fin des quatre derniers mois et ce qui était atteint ; null avant le premier chiffre */
  months: { month: DayKey; value: number | null }[];
}

export const daysBetween = (a: DayKey, b: DayKey) => Math.round((fromKey(b).getTime() - fromKey(a).getTime()) / 86_400_000);
/** 1er du mois, `n` mois plus tôt. */
export const monthsBack = (day: DayKey, n: number): DayKey => {
  const d = fromKey(day);
  return toKey(new Date(d.getFullYear(), d.getMonth() - n, 1));
};

/** Mois entiers entre deux jours : janvier → mars = 2. */
export const monthsBetween = (a: DayKey, b: DayKey) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
export type GoalData = Pick<Data, "measures" | "measureTypes" | "daysOff"> & Partial<Pick<Data, "habits" | "checks">>;
/** Jours écoulés de `a` à `b`, sans ceux marqués Vacances. */
export const activeDays = (data: GoalData, a: DayKey, b: DayKey) => daysBetween(a, b) - Object.keys(data.daysOff).filter((d) => data.daysOff[d] === "vacances" && d > a && d <= b).length;

/** Épargne, livres… avec une date : ce qu'il faut ce mois-ci, et ce qu'a donné le mois fini. */
export interface GoalMonthly {
  /** Premier mois qui compte (créé après le 15 : le suivant) */
  first: DayKey;
  started: boolean;
  /** Montant de base : il ne descend jamais */
  base: number;
  /** À mettre ce mois-ci : le montant de base, plus s'il y a du retard */
  need: number;
  /** Déjà mis ce mois-ci */
  now: number;
  /** Mois qui restent, celui-ci compris */
  left: number;
  /** Mois entre deux chiffres quand il en faut moins d'un par mois (3 livres dans l'année : 4), sinon 1 */
  every: number;
  /** `need` : ce qu'il fallait ce mois-là, s'il n'est pas le même chaque mois (livres) */
  last: { month: DayKey; value: number; missed: boolean; need?: number } | null;
  /** En retard sur le total : « 30 € de plus : il manquait 334 € en janvier. » */
  late: { more: number; short: number; month: DayKey; only: boolean } | null;
  ahead: number;
  /** Livres : jour prévu du prochain livre fini, quand il n'en faut pas ce mois-ci */
  next?: DayKey;
}

type Months = { empty: boolean; forecast: number | null; slow: boolean; monthly: GoalMonthly | null };
const sumOf = (list: Goal["amounts"]) => round(list.reduce((n, a) => n + a.amount, 0));
/** « Trop lent » pour des livres : pas pour un seul livre de retard. */
const BOOKS_LATE = 2;

/**
 * Livres avec une habitude reliée (lot 62e2) : chaque mois demande ce que les paliers permettent, pas une part égale, que
 * les petits paliers du début feraient passer pour du retard. Null sans habitude comptée en pages.
 */
function bookPlan(data: GoalData, goal: Goal, today: DayKey) {
  const { due, habitFrom: from } = goal;
  const habit = data.habits?.find((h) => h.id === goal.habitId);
  const levels = habit && readingLevels(habit);
  if (!levels || !from || !due || due < from || !isBooks(goal)) return null;
  const books = booksByDay(levels, pathDays({ checks: data.checks ?? {} }, habit, addDays(from, -1)), daysBetween(from, due) + 1);
  const noted = goal.amounts.filter((a) => a.date <= today);
  // Déjà lus quand le plan a commencé : le chemin part de là.
  const stock = sumOf(noted.filter((a) => a.date <= from));
  const paid = noted.filter((a) => a.date > from);
  const aim = Math.max(0, round(goal.target! - stock));
  /** Livres entiers prévus au soir de ce jour */
  const planned = (day: DayKey) => (day < from ? 0 : Math.min(aim, Math.floor(books[Math.min(books.length - 1, daysBetween(from, day))] + 1e-9)));
  return { due, from, books, stock, paid, aim, planned };
}

function bookMonths(data: GoalData, goal: Goal, today: DayKey): Months | null {
  const plan = bookPlan(data, goal, today);
  if (!plan || plan.due < today) return null;
  const { due, from, books, stock, paid, aim, planned } = plan;
  const total = sumOf;
  const month = monthsBack(today, 0);
  const first = monthsBack(from, 0);
  const inMonth = (m: DayKey) => {
    const value = total(paid.filter((a) => a.date.slice(0, 7) === m.slice(0, 7)));
    const need = planned(monthEnd(m)) - planned(addDays(m, -1));
    return { month: m, value, need, missed: value < need };
  };
  const months = Array.from({ length: Math.max(0, monthsBetween(first, month)) }, (_, i) => inMonth(monthsBack(first, -i)));
  const now = inMonth(month);
  const before = total(paid.filter((a) => a.date < month));
  const expected = planned(addDays(month, -1));
  const short = round(expected - before);
  const left = monthsBetween(month, due) + 1;
  const need = Math.max(0, Math.min(round(aim - before), now.need + (short > 0 ? Math.ceil(short / left) : 0)));
  const last = months.at(-1);
  const missed = months.filter((m) => m.missed);
  // Jugé sur les mois finis ; rattrapé depuis, le mois en cours éteint le rouge, il ne l'allume jamais.
  const read = total(paid);
  const behind = Math.min(short, round(planned(today) - read));
  const ratio = expected > 0 ? Math.max(before / expected, read / planned(today)) : 1;
  const reach = Math.min(aim, books.at(-1)!) * ratio;
  const late = behind >= BOOKS_LATE;
  const next = need > 0 ? -1 : books.findIndex((n) => Math.floor(n + 1e-9) >= read + 1);
  return {
    empty: late && !!last && last.value <= 0 && now.value <= 0,
    // Un seul livre de retard ne dit rien de l'arrivée : pas d'annonce.
    forecast: expected > 0 && (behind <= 0 || late) ? Math.min(goal.target!, stock + Math.floor(reach + 1e-9)) : null,
    slow: late && reach < ENOUGH * aim - 1e-6,
    monthly: {
      first, started: true, base: now.need, need, left, every: 1,
      now: now.value,
      last: last?.need ? last : null,
      late: short > 0 && need > now.need ? { more: round(need - now.need), short, month: missed[0].month, only: missed.length === 1 && round(missed[0].need - missed[0].value) === short } : null,
      ahead: Math.max(0, -short),
      ...(next < 0 ? {} : { next: addDays(from, next) }),
    },
  };
}

/** Premier mois qui compte : créé après le 15, le suivant. */
function firstMonth(goal: Goal): DayKey {
  const created = monthsBack(goal.createdOn, Number(goal.createdOn.slice(8)) > 15 ? -1 : 0);
  return goal.due && goal.due < created ? monthsBack(goal.due, 0) : created;
}

/** Le montant de base, et ce qui était déjà là ; null si aucun mois ne compte. */
function sumPlan(goal: Goal, today: DayKey) {
  const first = firstMonth(goal);
  const count = goal.due ? monthsBetween(first, goal.due) + 1 : 0;
  if (count < 1) return null;
  const noted = goal.amounts.filter((a) => a.date <= today);
  // Noté le jour de la création : plus qu'un mois de versement, c'était déjà là avant et le montant de base en tient compte.
  const entry = sumOf(noted.filter((a) => a.date === goal.createdOn));
  const stock = entry > Math.ceil(goal.target! / count) ? entry : 0;
  const paid = stock ? noted.filter((a) => a.date !== goal.createdOn) : noted;
  const aim = round(goal.target! - stock);
  const base = Math.ceil(round(aim / count));
  const every = aim > 0 && aim < count ? Math.floor(count / aim) : 1;
  return { first, count, stock, paid, aim, base, every };
}

/** Ce qui était prévu à la fin de chaque mois, jusqu'au jour visé : les marches de la courbe (lot 62d2). `stock` : ce qui était déjà là au départ. */
export function plannedMonths(data: GoalData, goal: Goal, today: DayKey): { stock: number; months: { day: DayKey; value: number }[] } {
  const books = bookPlan(data, goal, today);
  const plan = books ? null : sumPlan(goal, today);
  const [from, due] = [books?.from ?? plan?.first, goal.due];
  const already = (books ?? plan)?.stock ?? 0;
  if (!from || !due) return { stock: already, months: [] };
  const months = Array.from({ length: monthsBetween(from, due) + 1 }, (_, i) => {
    const end = monthEnd(monthsBack(from, -i));
    const day = end < due ? end : due;
    if (books) return { day, value: books.stock + books.planned(day) };
    const { count, stock, aim, base, every } = plan!;
    return { day, value: stock + (i === count - 1 ? aim : every > 1 ? Math.floor((aim * (i + 1)) / count) : Math.min(aim, base * (i + 1))) };
  });
  return { stock: already, months };
}

/** Chiffres qui s'ajoutent : jugés sur les mois finis seulement, pour que le jour du versement ne compte pas. */
function sumMonths(goal: Goal, today: DayKey): Months {
  const total = sumOf;
  const noted = goal.amounts.filter((a) => a.date <= today);
  const inMonth = (list: Goal["amounts"], month: DayKey) => total(list.filter((a) => a.date.slice(0, 7) === month.slice(0, 7)));
  const first = firstMonth(goal);
  const month = monthsBack(today, 0);
  const started = month >= first;
  const ended = started ? monthsBetween(first, month) : 0;
  const nothing = (n: number) => ended >= n && inMonth(noted, month) <= 0 && Array.from({ length: n }, (_, i) => inMonth(noted, monthsBack(month, i + 1))).every((x) => x <= 0);
  const plan = sumPlan(goal, today);
  if (!plan || goal.due! < today) return { empty: nothing(1), forecast: null, slow: false, monthly: null };
  const { count, stock, paid, aim, base, every } = plan;
  const before = total(started ? paid.filter((a) => a.date < month) : paid);
  const left = count - ended;
  const short = round(base * ended - before);
  const rest = round(aim - before);
  const need = Math.min(rest, short > 0 ? Math.max(base, Math.ceil(round(rest / left))) : base);
  const months = Array.from({ length: ended }, (_, i) => {
    const m = monthsBack(first, -i);
    const value = inMonth(paid, m);
    return { month: m, value, missed: value < base };
  });
  const missed = months.filter((m) => m.missed);
  // Un mois en cours déjà meilleur que la moyenne compte tout de suite : il éteint le rouge, il ne l'allume jamais.
  const judged = ended >= every;
  const mean = judged ? months.reduce((n, m) => n + m.value, 0) / ended : 0;
  const reach = Math.max(before + mean * left, total(paid) + mean * (left - 1));
  return {
    empty: nothing(every),
    forecast: judged ? Math.min(goal.target!, stock + reach) : null,
    slow: judged && reach < ENOUGH * aim - 1e-6,
    monthly: {
      first, started, base, need, left, every,
      now: started ? inMonth(paid, month) : 0,
      last: months.at(-1) ?? null,
      late: short > 0 && need > base ? { more: round(need - base), short, month: missed[0].month, only: missed.length === 1 && round(base - missed[0].value) === short } : null,
      ahead: Math.max(0, -short),
    },
  };
}

export function goalView(data: GoalData, goal: Goal, today: DayKey): GoalView {
  const kind = goalKind(goal);
  const days = progressDays(data, goal).filter((d) => d.day <= today);
  const at = (day: DayKey) => days.findLast((d) => d.day <= day)?.value ?? null;
  const current = at(today) ?? 0;
  const total = kind === "etapes" ? goal.steps.length : goal.target!;
  const way = direction(goal);
  const done = total > 0 && (total - current) * way <= 0;
  const sum = isSum(goal) ? (bookMonths(data, goal, today) ?? sumMonths(goal, today)) : null;
  // Suivi depuis un départ : un chiffre qui repart dans l'autre sens n'est pas un progrès, seul un nouveau meilleur l'est.
  // Une somme : un retrait n'en est pas un non plus.
  let best = goal.start ?? 0;
  const forward = isReading(goal) ? days.filter((d) => (d.value - best) * way > 0 && ((best = d.value), true)) : sum ? days.filter((d, i) => d.value > (days[i - 1]?.value ?? 0)) : days;
  const lastProgress = forward.at(-1)?.day ?? null;
  const since = lastProgress ?? goal.createdOn;
  const still = Math.max(0, daysBetween(since, today));

  // Rythme : ce qui a été gagné depuis le début de la courbe, ou depuis le premier chiffre s'il est plus récent. Une somme
  // part de zéro à la création ; un meilleur résultat, de sa première valeur. Les vacances ne comptent pas (lot 62d1).
  let eta: DayKey | null = null;
  let pace: number | null = null;
  let paceOn: DayKey | null = null;
  let forecast = sum?.forecast ?? null;
  let slow = !!sum?.slow;
  if (kind !== "etapes" && !done) {
    const firstDay = days[0]?.day ?? goal.createdOn;
    const first = sum && goal.createdOn < firstDay ? goal.createdOn : firstDay;
    const open = monthsBack(today, CHART_MONTHS - 1);
    const from = first > open ? first : open;
    const span = activeDays(data, from, today);
    const gained = current - (at(from) ?? 0);
    if (span < PACE_DAYS) for (paceOn = today; activeDays(data, from, paceOn) < PACE_DAYS; ) paceOn = addDays(paceOn, 1);
    else if (days.length) {
      // Une somme notée dès le premier jour a été gagnée avant ce jour-là : on ne sait pas en combien de temps.
      if (gained * way > 0) eta = addDays(today, Math.min(36_500, Math.ceil(((total - current) * span) / gained)));
      pace = (gained / span) * MONTH_DAYS;
      if (!sum && goal.due && goal.due >= today) {
        const reach = current + (gained / span) * daysBetween(today, goal.due);
        const origin = isReading(goal) ? goal.start : (at(goal.createdOn) ?? 0);
        forecast = (total - reach) * way <= 0 ? total : reach;
        slow = (forecast - origin) * way < ENOUGH * (total - origin) * way - 1e-6;
      }
    }
  }
  const trouble: GoalTrouble | null = done ? null : goal.due && goal.due < today ? "date" : (sum ? sum.empty : activeDays(data, since, today) >= STALL_DAYS) ? "arret" : slow ? "rythme" : null;
  const months = Array.from({ length: CHART_MONTHS }, (_, i) => {
    const month = monthsBack(today, CHART_MONTHS - 1 - i);
    return { month, value: at(monthEnd(month) < today ? monthEnd(month) : today) };
  });
  const share = isReading(goal) ? (current - goal.start) / (total - goal.start) : total > 0 ? current / total : 0;
  const absent = kind === "seances" && !done ? absentText(data, goal, today) : "";
  return { goal, kind, current, down: way < 0, total, share: Math.max(0, Math.min(1, share)), done, trouble, lastProgress, still, eta, pace, paceOn, forecast, absent, monthly: sum?.monthly ?? null, months };
}

/** « Dips » → « dips », mais « RDL » reste tel quel. */
export const lowerName = (name: string) => (/^\p{Lu}(?!\p{Lu})/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name);
/** « de dips », « d’abdos » */
export const ofExercise = (name: string) => `${/^[aeiou]/.test(plain(name)) ? "d’" : "de "}${lowerName(name)}`;

/** « pas de dips depuis 4 semaines », « pas fait depuis… » si le nom est long ; vacances non comptées ; '' si l'exercice a été fait depuis. */
function absentText(data: GoalData, goal: Goal, today: DayKey): string {
  const type = goalExercise(data.measureTypes, goal.typeId);
  if (!type) return "";
  const last = Object.keys(data.measures).filter((d) => d <= today && data.measures[d].some((m) => m.typeId === type.id)).sort().at(-1) ?? goal.createdOn;
  if (activeDays(data, last, today) < STALL_DAYS) return "";
  // Un nom long ferait deux lignes, et il est déjà en haut de la page.
  const what = type.name.length > 12 ? "fait" : ofExercise(type.name);
  return `pas ${what} depuis ${stillText(daysBetween(last, today))}`;
}

export interface GoalArea {
  name: string;
  goals: GoalView[];
}

/** Les composantes qui ont un objectif, dans l'ordre fixe, chacune avec ses objectifs dans l'ordre de création. */
export function goalAreas(data: GoalData & Pick<Data, "goals">, today: DayKey): GoalArea[] {
  return GOAL_AREAS.map((name) => ({ name, goals: data.goals.filter((g) => g.area === name).map((g) => goalView(data, g, today)) })).filter((a) => a.goals.length);
}

/** Composante montrée à l'ouverture : la première où quelque chose coince, sinon la première. */
export const openingArea = (areas: GoalArea[]): string | null => (areas.find((a) => a.goals.some((g) => g.trouble)) ?? areas[0])?.name ?? null;

/** « 40 sur 50 kg », « 1 sur 3 étapes », « encore 4 kg » (depuis un départ), « Atteint ». */
export function goalValue(v: GoalView): string {
  if (v.done) return "Atteint";
  if (v.kind === "etapes") return v.total ? `${v.current} sur ${plural(v.total, "étape")}` : "à découper";
  if (isReading(v.goal)) return `encore ${goalAmount(Math.abs(v.total - v.current), v.goal.unit)}`;
  return `${goalNumber(v.current)} sur ${goalAmount(v.total, v.goal.unit)}`;
}

/** Le même, en titre. */
export const goalHeading = (v: GoalView) => goalValue(v).replace(/^./, (x) => x.toUpperCase());

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export const monthOf = (day: DayKey) => MONTHS[Number(day.slice(5, 7)) - 1];
export const shortMonth = (day: DayKey) => ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."][Number(day.slice(5, 7)) - 1];

/** « juin 2027 », « fin 2027 », « 15 mars 2027 ». */
export function dueText(due: DayKey): string {
  const [y, , d] = due.split("-");
  if (due.endsWith("-12-31")) return `fin ${y}`;
  return `${due === monthEnd(due) ? "" : `${Number(d) === 1 ? "1er" : Number(d)} `}${monthOf(due)} ${y}`;
}

/** Après « pour » : « juin 2027 », « le 15 mars 2027 ». */
export const forDue = (due: DayKey) => dueText(due).replace(/^(?=\d)/, "le ");

/** « 5 semaines » (depuis 4 semaines), « 12 jours », « aujourd'hui ». */
const stillText = (n: number) => (n >= STALL_DAYS ? plural(Math.floor(n / 7), "semaine") : plural(n, "jour"));
export const agoText = (n: number) => (n === 0 ? "aujourd’hui" : n === 1 ? "hier" : `il y a ${stillText(n)}`);

/** « en mai », « en mars 2028, trop tard », « dans plus de 10 ans » ; '' si le rythme n'est pas connu. */
export function etaText(v: GoalView, today: DayKey): string {
  if (!v.eta) return "";
  const late = v.goal.due && v.eta > v.goal.due ? ", trop tard" : "";
  if (daysBetween(today, v.eta) > 3650) return `dans plus de 10 ans${late}`;
  // Le mois seul tant qu'il ne peut pas être celui de l'an prochain.
  const near = v.eta < monthsBack(today, -11);
  return `en ${monthOf(v.eta)}${near ? "" : ` ${v.eta.slice(0, 4)}`}${late}`;
}

/** Unités qui finissent par « s » même pour un seul. */
const SAME_ALONE = /^(fois|mois|pas|bras|repas|temps|cours|poids)$/i;
/** « 834 € », « 1 livre », « 12 livres », « 2 reps ». */
export const said = (g: Goal, n: number) => {
  const unit = g.unit || (goalKind(g) === "seances" ? "reps" : "");
  return goalAmount(n, Math.abs(n) >= 2 ? unit : unit.split(" ").map((w) => (w.length > 3 && !SAME_ALONE.test(w) ? w.replace(/s$/, "") : w)).join(" "));
};
/** À 0,5 près, à l'unité au-dessus de 10. */
export const rough = (n: number) => (Math.abs(n) > 10 ? Math.round(n) : Math.round(n * 2) / 2);
/** « +8 kg », « −3,5 kg », « moins de 0,5 kg » ; `bare` : sans l'unité ; `tenths` : au dixième. */
export function paceText(g: Goal, n: number, bare = false, tenths = false): string {
  const x = tenths ? Math.round(n * 10) / 10 : rough(n);
  const low = !x && Math.abs(n) > 0.001;
  const size = low ? 0.5 : Math.abs(x);
  return `${low ? "moins de " : x > 0 ? "+" : x < 0 ? "−" : ""}${bare ? goalNumber(size) : said(g, size)}`;
}
/** Ce qu'il faut par mois d'ici la date */
const needPace = (v: GoalView, today: DayKey) => ((v.total - v.current) / daysBetween(today, v.goal.due!)) * MONTH_DAYS;
/** Trop lent, mais les deux rythmes arrondis se lisent pareil (« −0,5 » et « −0,5 », en rouge) : au dixième, l'écart se voit. */
const needsTenths = (v: GoalView, today: DayKey) => v.trouble === "rythme" && v.pace != null && paceText(v.goal, v.pace) === paceText(v.goal, needPace(v, today));
/** « fin juin », « fin 2027 », « le 15 mars » ; avec l'année si elle prête à confusion, ou si `today` n'est pas donné. */
function atDue(due: DayKey, today?: DayKey): string {
  if (due.endsWith("-12-31")) return `fin ${due.slice(0, 4)}`;
  const text = due === monthEnd(due) ? `fin ${dueText(due)}` : forDue(due);
  return today && due < monthsBack(today, -11) ? text.slice(0, -5) : text;
}
export const inTime = (v: GoalView) => v.forecast === v.total;
/** « 37 kg » : l'arrivée prévue */
export function forecastValue(v: GoalView): string {
  // Un petit chemin (82 à 75 kg) se lit au demi près ; des répétitions, une somme ou des kilomètres, à l'unité.
  const fine = goalMetric(v.goal.unit) !== "reps" && !isSum(v.goal) && Math.abs(v.total - (v.goal.start ?? 0)) <= 10;
  return said(v.goal, fine ? Math.round(v.forecast! * 2) / 2 : Math.round(v.forecast!));
}
/** « 37 kg fin juin » */
export const forecastText = (v: GoalView, today?: DayKey) => `${forecastValue(v)} ${atDue(v.goal.due!, today)}`;
const capital = (s: string) => s.replace(/^./, (x) => x.toUpperCase());

export interface GoalFact {
  label: string;
  value: string;
  bad: boolean;
}

/** Les lignes de la page d'un objectif chiffré (lot 62d1) : ce qu'il faut, ce qui est fait. Avec une date, où ça mène se lit sur la courbe (62d2). */
export function goalFacts(v: GoalView, today: DayKey): GoalFact[] {
  const { goal, monthly: m } = v;
  const fact = (label: string, value: string, bad = false): GoalFact[] => (value ? [{ label, value, bad }] : []);
  if (v.done) return [];
  const stopped = fact("Dernier progrès", v.lastProgress ? agoText(v.still) : "aucun", true);
  if (v.kind === "etapes" || !goal.due || goal.due < today) return v.trouble === "arret" ? stopped : fact("À ce rythme", etaText(v, today));
  if (m) {
    if (m.every > 1) return [...fact("Il te faut", `${said(goal, 1)} tous les ${m.every} mois`), ...(v.trouble === "arret" ? stopped : [])];
    return [
      ...fact("Il te faut", m.started ? "" : `${said(goal, m.need)} ${m.left > 1 ? "par mois, dès" : "en"}\u00a0${monthOf(m.first)}`),
      ...fact(v.current ? "Prochain livre fini" : "Premier livre fini", m.next ? `vers le ${dayOf(m.next)}` : ""),
      ...(m.last && !m.late ? fact(capital(monthOf(m.last.month)), `${goalNumber(m.last.value)} sur ${said(goal, m.last.need ?? m.base)}`, m.last.missed) : []),
      ...fact("En avance de", m.ahead ? said(goal, m.ahead) : ""),
    ];
  }
  const left = daysBetween(today, goal.due);
  const short = left < LAST_DAYS;
  const rest = v.total - v.current;
  return [
    ...(short ? fact("Il te reste", `${said(goal, Math.abs(rest))}${left ? ` et ${plural(left, "jour")}` : ", dernier jour"}`) : fact("Il te faut", `${paceText(goal, needPace(v, today), false, needsTenths(v, today))} par mois`)),
    ...(v.absent
      ? fact("Tu fais", v.absent, true)
      : v.trouble === "arret"
        ? stopped
        : short
          ? []
          : v.pace != null
            ? fact("Tu fais", `${paceText(goal, v.pace, false, needsTenths(v, today))} par mois`)
            : v.paceOn && v.paceOn <= goal.due
              ? fact("Tu fais", `à voir le ${dayOf(v.paceOn)}`)
              : []),
  ];
}

/** « 26 janvier », « 1er mars » */
const dayOf = (day: DayKey) => `${Number(day.slice(8)) === 1 ? "1er" : Number(day.slice(8))} ${monthOf(day)}`;

/** « 30 € de plus : il manquait 334 € en janvier. » ; '' sans retard. */
export function goalLate(v: GoalView): string {
  const l = v.monthly?.late;
  return l ? `${said(v.goal, l.more)} de plus\u00a0: il manquait ${said(v.goal, l.short)} ${l.only ? "en" : "depuis"} ${monthOf(l.month)}.` : "";
}

/** Ce mois-ci : « 300 » « sur 834 € », et la part de la barre ; null si le mois n'a rien à montrer. */
export function goalThisMonth(v: GoalView): { now: string; need: string; share: number } | null {
  const m = v.monthly;
  if (!m || v.done || !m.started || m.every > 1 || m.need <= 0) return null;
  return { now: goalNumber(m.now), need: said(v.goal, m.need), share: Math.max(0, Math.min(1, m.now / m.need)) };
}

/** Sous le titre du ciel : « Pour juin 2027 » ; la date passée se lit au passé. */
export const goalDue = (v: GoalView) => (!v.goal.due ? "" : v.trouble === "date" ? `C’était pour ${forDue(v.goal.due)}` : `Pour ${forDue(v.goal.due)}`);

/** Objectif sur lequel le titre s'arrête : arrêté, date passée, trop lent, sinon le moins avancé ; null si tout est atteint. */
export function goalInFront(goals: GoalView[]): GoalView | null {
  const left = goals.filter((g) => !g.done);
  for (const t of ["arret", "date", "rythme"] as const) {
    const found = left.filter((g) => g.trouble === t);
    if (found.length) return found.reduce((a, b) => (b.still > a.still ? b : a));
  }
  return left.length ? left.reduce((a, b) => (b.share < a.share ? b : a)) : null;
}

const STILL: Record<string, string> = { charge: "au même poids", reps: "au même nombre", distance: "sans aller plus loin", etapes: "sans étape faite", chiffre: "sans avancer" };

/** Les trois lignes du ciel. `bad` : la petite ligne est en rouge clair. */
export function goalsTitle(area: GoalArea, today: DayKey): { sub: string; title: string; note: string; bad: boolean; id: string | null } {
  const v = goalInFront(area.goals);
  const n = area.goals.length;
  if (!v) return { sub: `${area.name}, ${n > 1 ? "tous atteints" : "atteint"}`, title: `${n} sur ${n}`, note: "Vise plus haut.", bad: false, id: null };
  const lead = v.trouble === "arret" ? "N’avance plus" : v.trouble === "date" ? "Date passée" : v.trouble === "rythme" ? "Trop lent" : n > 1 ? "Le moins avancé" : "En cours";
  const eta = etaText(v, today);
  const note =
    v.trouble === "arret"
      ? `${stillText(v.still)} ${STILL[v.kind === "seances" ? goalMetric(v.goal.unit)! : v.kind]}`
      : v.trouble === "date"
        ? goalDue(v)
        : v.forecast != null
          ? inTime(v)
            ? "À ce rythme, tu y es à temps"
            : `À ce rythme\u00a0: ${forecastText(v, today)}`
          : eta && !v.goal.due
            ? `À ce rythme, ${eta}`
            : goalDue(v);
  return { sub: `${lead}\u00a0: ${v.goal.title}`, title: v.kind === "etapes" && v.total ? `${v.current} sur ${v.total}` : goalHeading(v), note, bad: !!v.trouble, id: v.goal.id };
}

/** Ce que dit le nombre en grand sur la page d'un objectif. */
export function goalMeasureLabel(v: GoalView): string {
  if (v.kind === "etapes") return "Étapes faites";
  if (isReading(v.goal)) return `${v.goal.amounts.length ? "Dernier chiffre" : "Départ"}\u00a0: ${goalAmount(v.current, v.goal.unit)}`;
  if (v.kind === "chiffre") return isBooks(v.goal) ? "Livres finis" : isBest(v.goal) ? "Meilleur résultat" : v.goal.unit === "€" ? "Mis de côté" : "Déjà fait";
  return { charge: "Meilleure charge", reps: "Meilleure série", distance: "Plus longue sortie" }[goalMetric(v.goal.unit)!];
}

/** Prochaine séance prévue qui contient l'exercice : « lundi, Push A », « aujourd'hui, Push A », « 12 janv., Push A ». */
export function nextSessionFor(data: Data, goal: Goal, today: DayKey): string {
  const id = goalExercise(data.measureTypes, goal.typeId)?.id;
  if (!id) return "";
  for (const day of Object.keys(data.slots).filter((d) => d >= today).sort()) {
    const s = [...data.slots[day]].sort((a, b) => a.start.localeCompare(b.start)).find((x) => x.kind === "seance" && !x.done && !x.skipped && sessionProgram(data, x)?.exercises.some((e) => e.measureTypeId === id));
    if (!s) continue;
    const n = daysBetween(today, day);
    const when = n === 0 ? "aujourd’hui" : n === 1 ? "demain" : fromKey(day).toLocaleDateString("fr-FR", n < 7 ? { weekday: "long" } : { day: "numeric", month: "short" });
    return `${when}, ${s.title}`;
  }
  return "";
}

// ——— La fiche : créer ou modifier ———

export interface GoalDraft {
  title: string;
  /** « 50 kg », « 10 000 € » ; vide = par étapes */
  aim: string;
  /** « 82 kg » ; vide = les chiffres notés s'ajoutent */
  start: string;
  /** « juin 2027 » ; vide = sans date */
  due: string;
  /** Choisie à la main ; null = devinée d'après le texte */
  area: string | null;
  /** Exercice choisi à la main ; undefined = reconnu d'après le nom, null = noté à la main */
  typeId: string | null | undefined;
}
export const NEW_GOAL: GoalDraft = { title: "", aim: "", start: "", due: "", area: null, typeId: undefined };
export const GOAL_TITLE_MAX = 60;

export const goalDraft = (g: Goal): GoalDraft => ({ title: g.title, aim: g.target == null ? "" : goalAmount(g.target, g.unit).replace(/\u00a0/g, " "), start: g.start == null ? "" : goalAmount(g.start, g.unit).replace(/\u00a0/g, " "), due: g.due ? dueText(g.due) : "", area: g.area, typeId: g.target == null ? undefined : g.typeId });

const REPS = /^(r[eé]p(s|\.|[eé]titions?)?|reps?|fois|d.affil[eé]e)$/i;

/** « 10 000 € » → 10000 et « € » ; « 20 reps » → 20, sans unité ; null si aucun nombre n'est lu, ou s'il vaut 0. */
export function parseAim(text: string): { target: number; unit: string } | null {
  const m = /\d+(?:[\s\u00a0\u202f]\d{3})*(?:[.,]\d+)?/.exec(text);
  if (!m) return null;
  const rest = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim();
  if (/\d/.test(rest)) return null;
  const digits = m[0].replace(/[\s\u00a0\u202f]/g, "");
  // « 10.000 € » : le point sépare les milliers d'une somme.
  const target = Number(/^\d{1,3}\.\d{3}$/.test(digits) && /€|euro/i.test(rest) ? digits.replace(".", "") : digits.replace(",", "."));
  if (!(target > 0) || target > 99_999_999) return null;
  const unit = /^(kg|kilos?|kilogrammes?)$/i.test(rest) ? "kg" : /^(km|kilom[eè]tres?)$/i.test(rest) ? "km" : /^(m|m[eè]tres?)$/i.test(rest) ? "m" : /^euros?$/i.test(rest) ? "€" : REPS.test(rest) ? "" : rest.slice(0, 12).trim();
  return { target: Math.round(target * 100) / 100, unit };
}

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** « juin 2027 », « fin 2027 », « juin », « 15 mars 2027 », « 15/03/2027 » → dernier jour de la période ; null si illisible. */
export function parseDue(text: string, today: DayKey): DayKey | null {
  const t = plain(text).replace(/^(pour|avant|en|d'ici|d’ici|le)\s+/, "").replace(/\s+/g, " ").trim();
  const valid = (y: number, m: number, d: number) => {
    const day = toKey(new Date(y, m - 1, d));
    return y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && Number(day.slice(8)) === d ? day : null;
  };
  const year = /^(?:fin )?(\d{4})$/.exec(t);
  if (year) return valid(Number(year[1]), 12, 31);
  const numbers = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (numbers) return valid(Number(numbers[3]), Number(numbers[2]), Number(numbers[1]));
  const m = /^(?:fin )?(?:(\d{1,2})(?:er)? )?([a-z]{3,9})\.?(?: (\d{4}))?$/.exec(t);
  if (!m) return null;
  const found = MONTHS.map((x, i) => ({ i, name: plain(x) })).filter((x) => x.name.startsWith(m[2]));
  // « jui » : juin ou juillet ? On ne devine pas.
  if (found.length !== 1) return null;
  const month = found[0].i + 1;
  const make = (y: number) => (m[1] ? valid(y, month, Number(m[1])) : monthEnd(`${y}-${String(month).padStart(2, "0")}-01`));
  if (m[3]) return Number(m[3]) >= 2000 && Number(m[3]) <= 2100 ? make(Number(m[3])) : null;
  const y = Number(today.slice(0, 4));
  const day = make(y);
  return day && day < today ? make(y + 1) : day;
}

/** Ce qui se mesure tel quel, sans s'ajouter : il faut un départ, sinon 82 kg ferait « Atteint » pour 75. */
const NEEDS_START = /^(kg|%|cm|mm|bpm)$/i;

/** Mots qui ne disent pas de quel exercice il s'agit. */
const VAGUE = new Set(["leste", "lestee", "affilee", "suite", "serie", "max", "kg", "km", "rep", "un", "une", "a", "au", "aux", "avec", "de", "du", "des", "d", "la", "le", "les", "en", "sans", "faire", "sur", "poids", "corp"]);
/** Même exercice sous un autre nom : le premier mot remplace les suivants. */
const SAME: [string, RegExp][] = [
  ["traction", /\b(pull up|chin up)\b/g],
  ["pompe", /\bpush up\b/g],
  ["course", /\b(semi marathon|marathon|courir|footing|running|run|jogging|trail)\b/g],
  ["developpe couche", /\bbench press\b/g],
  ["souleve terre", /\bdeadlift\b/g],
];
function telling(name: string): Set<string> {
  let t = singular(name);
  for (const [word, re] of SAME) t = t.replace(re, word);
  return new Set(t.split(" ").filter((w) => w && !VAGUE.has(w)));
}

/** Exercices des séances qui se notent comme l'objectif (kilos et répétitions, ou distance), par ordre alphabétique. */
export function goalExercises(data: Pick<Data, "programs" | "measureTypes" | "measures">, unit: string): MeasureType[] {
  const metric = goalMetric(unit);
  if (!metric) return [];
  return exerciseList(data)
    .map((x) => x.type)
    .filter((t) => t.kind === "nombre" && (t.unit === "m") === (metric === "distance"));
}

/** Exercice reconnu dans le nom : le même nom, sinon celui qui partage le plus de mots parlants, le plus noté d'abord. */
export function recognizeExercise(data: Pick<Data, "programs" | "measureTypes" | "measures">, title: string, unit: string): MeasureType | null {
  const list = goalExercises(data, unit);
  const key = exerciseKey(title);
  const same = list.find((t) => exerciseKey(t.name) === key);
  if (same || !key) return same ?? null;
  const words = telling(title);
  const sets = new Map(exerciseList(data).map((x) => [x.type.id, x.sets]));
  const scored = list
    .map((t) => {
      const other = telling(t.name);
      const shared = [...words].filter((w) => other.has(w)).length;
      return { t, score: shared / Math.max(1, new Set([...words, ...other]).size), sets: sets.get(t.id) ?? 0 };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.sets - a.sets);
  return scored[0]?.t ?? null;
}

const SPORT = /\b(dip|squat|traction|pompe|souleve|cour(se|ir)|marathon|footing|developpe|gainage|muscu\w*|sport|velo|natation|nager|trail|triathlon|curl|rowing|10 km)\b/;
const MONEY = /€|euro|epargn|economis|argent|rembours|salaire|livret|bourse|mettre de cote/;
const HEALTH = /\b(poids|peser|pesee|maigrir|perdre|tour de taille|sante|tension|cholesterol|sommeil|dormir|tabac|cigarettes?|fumer|dentiste|medecin|kine|operation|bilan sanguin|mal|blessure)\b/;
const STUDY = /\b(travail|emploi|promotion|entretien|vae|labo|titre|tssr|diplome|examen|certif\w*|dossier|jury|stage|cours|reseau|linux|windows)\b/;

/** « Dans quoi ? » d'après le texte ; `exercise` : un exercice a été reconnu. */
export function guessArea(title: string, aim: string, exercise: boolean): string {
  const t = `${plain(title)} ${singular(title)}`;
  if (MONEY.test(`${t} ${plain(aim)}`)) return "Finances";
  if (exercise) return "Sport";
  if (HEALTH.test(t)) return "Santé";
  if ( SPORT.test(t) || /\bkm\b/.test(plain(aim))) return "Sport";
  return STUDY.test(t) ? "Travail" : "Perso";
}

export interface GoalPlan {
  title: string;
  area: string;
  target: number | null;
  start: number | null;
  /** « Tu pars de combien ? » est demandé */
  asksStart: boolean;
  unit: string;
  due: DayKey | null;
  typeId: string | null;
  /** Exercices proposés à la place de celui reconnu ; vide si l'objectif n'est pas un chiffre de sport */
  exercises: MeasureType[];
  /** Phrase sous les champs : ce que la fiche a compris, ou ce qui manque */
  say: string;
  /** Un champ est illisible ou la composante est pleine : la phrase est en rouge clair */
  wrong: boolean;
  /** À la place de `say`, dès que le but et la date sont lus : ce qu'il faut, et où mène le rythme (lot 62d1) */
  lines: { text: string; bad: boolean }[];
  /** Poids à perdre trop vite : date plus sage, à poser d'un toucher (« mars 2027 ») */
  wiser: string;
  /** Aube a un plan à proposer une fois l'objectif créé (lot 62e1) : « Voir mon plan » */
  asks: boolean;
  canSave: boolean;
}

/** Ce qu'Aube sait proposer pour un objectif (lot 62e1) ; null : rien à demander (atteint, sans date, chiffre qu'elle ne sait pas planifier). */
export type PlanKind = "seances" | "epargne" | "poids" | "etapes" | "livres" | "habitude";
export function planKind(v: GoalView, today: DayKey): PlanKind | null {
  const { goal } = v;
  if (v.done) return null;
  if (v.kind === "etapes") return "etapes";
  if (v.kind === "seances") return goal.due && goal.due >= today ? "seances" : null;
  if (isReading(goal)) return goal.unit === "kg" && goal.area === "Santé" ? "poids" : null;
  if (!isSum(goal) || !v.monthly) return null;
  // Une habitude mène à un chiffre qui s'ajoute (lot 62e2) ; de l'argent se met de côté, une fois par mois.
  if (goal.unit !== "€") return isBooks(goal) ? "livres" : "habitude";
  return v.monthly.every === 1 ? "epargne" : null;
}

/** Ce que la fiche a compris de la saisie. `editing` : l'objectif modifié, qui garde sa place dans sa composante. */
export function goalPlan(data: GoalData & Pick<Data, "goals" | "programs">, d: GoalDraft, editing: Goal | null, today: DayKey): GoalPlan {
  const title = d.title.replace(/\s+/g, " ").trim();
  const aim = d.aim.trim() ? parseAim(d.aim) : null;
  const due = d.due.trim() ? parseDue(d.due, today) : null;
  const exercises = aim ? goalExercises(data, aim.unit) : [];
  const chosen = d.typeId ? goalExercise(data.measureTypes, d.typeId) : undefined;
  const type = d.typeId === null ? null : ((chosen && exercises.find((t) => t.id === chosen.id)) ?? (aim ? recognizeExercise(data, title, aim.unit) : null));
  const area = d.area ?? (title ? guessArea(title, d.aim, !!type) : "");
  const full = !!area && data.goals.filter((g) => g.area === area && g.id !== editing?.id).length >= GOALS_MAX;
  const sport = area === "Sport";
  const typeId = sport ? (type?.id ?? null) : null;
  // Sport garde le meilleur résultat, Finances additionne : pas de départ à demander.
  const asksStart = !!aim && !!area && !sport && area !== "Finances";
  const from = asksStart && d.start.trim() ? parseAim(d.start) : null;
  const wrong =
    d.aim.trim() && !aim
      ? "Écris un nombre, par exemple « 50 kg », ou laisse vide pour avancer par étapes."
      : d.due.trim() && !due
        ? "Date pas comprise. Écris par exemple « juin 2027 »."
        : asksStart && d.start.trim() && (!from || (from.unit && from.unit !== aim.unit))
          ? `Départ pas compris. Écris par exemple « ${goalNumber(aim.target)}${aim.unit ? ` ${aim.unit}` : ""} ».`
          : from && from.target === aim!.target
            ? "Le départ et l’arrivée sont les mêmes."
            : due && due < today && due !== editing?.due
              ? "Cette date est déjà passée."
              : full
                ? `${GOALS_MAX} objectifs dans ${area}, c’est le maximum.`
                : "";
  const missing = asksStart && !from && NEEDS_START.test(aim.unit);
  const say = wrong || (!title ? "" : !aim ? "Tu coches des étapes." : missing ? "Écris d’où tu pars." : from ? `De ${goalNumber(from.target)} à ${goalAmount(aim.target, aim.unit)}. Tu notes où tu en es.` : typeId ? "Mesuré par tes séances. Rien à noter." : sport ? "Tu notes tes résultats toi-même." : "Tu notes le chiffre toi-même.");
  const values = { title, area, target: aim?.target ?? null, start: from?.target ?? null, unit: aim?.unit ?? "", due, typeId };
  const draft: Goal = { ...(editing ?? { id: "", createdOn: today, steps: [], amounts: [] }), ...values };
  const canSave = !!title && !!area && !wrong && !missing;
  const told = canSave && aim ? goalAdvice(data, draft, today) : { lines: [], wiser: "" };
  return { ...values, ...told, asks: canSave && !editing && !!planKind(goalView(data, draft, today), today), asksStart, exercises: sport ? exercises : [], say, wrong: !!wrong, canSave };
}

/** Ce que la fiche répond avant même de créer : elle informe, sans jamais empêcher « Créer ». */
function goalAdvice(data: GoalData, g: Goal, today: DayKey): Pick<GoalPlan, "lines" | "wiser"> {
  const v = goalView(data, g, today);
  const line = (text: string, bad = false) => ({ text, bad });
  if (v.done) return { lines: v.kind === "seances" ? [line(`Déjà atteint\u00a0: ${goalMeasureLabel(v).toLowerCase()}, ${said(g, v.current)}.`)] : [], wiser: "" };
  if (!g.due || g.due < today) return { lines: [], wiser: "" };
  const m = v.monthly;
  if (m) {
    if (m.need <= 0) return { lines: [], wiser: "" };
    const when = m.left > 1 ? ` par mois${!m.started ? `, dès ${monthOf(m.first)}` : g.createdOn === today ? ", dès ce mois-ci" : ""}` : m.started ? " ce mois-ci" : ` en ${monthOf(m.first)}`;
    return { lines: [line(`Il te faut ${m.every > 1 ? `${said(g, 1)} tous les ${m.every} mois` : `${said(g, m.need)}${when}`}.`)], wiser: "" };
  }
  const [need, ...rest] = goalFacts(v, today);
  // Sans rythme connu, la fiche n'en dit rien : « à voir le 26 janvier » attend la page de l'objectif.
  const doing = v.pace != null && rest.some((f) => f.label === "Tu fais" && !f.bad);
  const lines = [line(`${need.label} ${need.value}.${doing ? ` Tu fais ${paceText(g, v.pace!, true, needsTenths(v, today))}.` : ""}`)];
  // Perdre du poids trop vite : la phrase prend la place du rythme, pour ne pas charger la fiche.
  if (g.area === "Santé" && g.unit === "kg" && v.down) {
    const days = ((v.current - v.total) / (g.start! * FAST_LOSS)) * 7;
    if (daysBetween(today, g.due) < days - 1e-6) return { lines: [...lines, line("Trop rapide\u00a0: tu perdrais aussi du muscle.", true)], wiser: dueText(monthEnd(addDays(today, Math.ceil(days - 1e-6)))) };
  }
  const stop = rest.find((f) => f.bad);
  if (stop) lines.push(line(`${stop.label}\u00a0: ${stop.value}.`, true));
  else if (v.forecast != null) lines.push(inTime(v) ? line("À ce rythme, tu y es à temps.") : line(`À ce rythme\u00a0: ${forecastText(v)}.`, v.trouble === "rythme"));
  return { lines, wiser: "" };
}

/** « 200 », « 1 500,50 », « -50 » (corriger) ; null si illisible ou nul. */
export function parseGoalAmount(text: string): number | null {
  const t = text.replace(/[\s\u00a0\u202f€]/g, "").replace("−", "-").replace(",", ".");
  if (!/^[+-]?\d{1,8}(\.\d{1,2})?$/.test(t)) return null;
  return Number(t) || null;
}

/**
 * Ligne grise d'une série face à l'objectif de l'exercice (lot 62b) : « Dernière fois : 6 à 40 kg (objectif : 50) ».
 * `reached` : la série réglée l'atteint. Déjà atteint, ou exercice sans objectif : la ligne ne change pas.
 */
export function goalLine(data: GoalData & Pick<Data, "goals">, e: Pick<Exercise, "measureTypeId" | "kind">, set: Pick<Measure, "value" | "load">, last: string, today: DayKey): { text: string; reached: boolean } {
  const goals = !e.measureTypeId || (e.kind !== "reps" && e.kind !== "distance") ? [] : data.goals.filter((g) => goalKind(g) === "seances" && goalExercise(data.measureTypes, g.typeId)?.id === e.measureTypeId && !goalView(data, g, today).done);
  if (!goals.length) return { text: last, reached: false };
  if (goals.some((g) => (setTowards(goalMetric(g.unit)!, g.unit, set) ?? 0) >= g.target!)) return { text: "Objectif atteint avec cette série", reached: true };
  // Deux objectifs pour le même exercice (lesté, et d'affilée) : celui qui se compte comme la dernière série, sinon le premier.
  const same = (g: Goal) => new RegExp(`\\s${g.unit || "reps?"}$`).test(last);
  const g = goals.find(same) ?? goals[0];
  const aim = goalAmount(g.target!, g.unit || (g.target! > 1 ? "reps" : "rep"));
  return { text: last ? `${last} (objectif\u00a0: ${same(g) ? goalNumber(g.target!) : aim})` : `Objectif\u00a0: ${aim}`, reached: false };
}
