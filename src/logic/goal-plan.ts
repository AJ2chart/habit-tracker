// « Ton plan » (lot 62e1) : une question par objectif, et la réponse arrive dans le planning. Rien de nouveau dans la base :
// ce qu'un plan crée porte son objectif dans son identifiant (« but:<objectif>:mois:2027-01:5 »).
import { addDays, monthEnd, weekday } from "./dates";
import { weekdayName } from "./days";
import { activeDays, dueText, forDue, goalAmount, goalExercise, goalMetric, goalNumber, goalView, inTime, LAST_DAYS, lowerName, MONTH_DAYS, daysBetween, monthOf, monthsBack, monthsBetween, ofExercise, paceText, planKind, rough, said, shortMonth, type GoalView, type PlanKind } from "./goals";
import { habitAsk, goalHabit, READING_QUESTION } from "./goal-habit";
import { toMin } from "./program-import";
import { plannedOccurrences } from "./recurring";
import { slotNoted } from "./relief";
import { sessionProgram } from "./seances";
import type { Data, DayKey, Goal, Slot } from "./types";

const PREFIX = "but";
/** « but:<objectif>: » : début de l'identifiant de tout ce que son plan a créé. */
export const planPrefix = (goalId: string) => `${PREFIX}:${goalId}:`;
export const monthTaskId = (goalId: string, month: string, day: number) => `${planPrefix(goalId)}mois:${month}:${day}`;
export const weighRuleId = (goalId: string, id: string) => `${planPrefix(goalId)}pesee:${id}`;
export const stepSlotId = (goalId: string, stepId: string, date: DayKey) => `${planPrefix(goalId)}etape:${stepId}:${date}`;
/** Une tâche ratée puis recopiée (lot 53) garde son lien par la première de la lignée. */
const linkOf = (s: Slot) => s.copyOf ?? s.id;

/** Toutes les tâches créées par le plan d'un objectif, celles mises de côté comprises. */
const planSlots = (data: Pick<Data, "slots" | "skipped">, goalId: string): Slot[] => [data.slots, data.skipped].flatMap((x) => Object.values(x).flat()).filter((s) => linkOf(s).startsWith(planPrefix(goalId)));
const waiting = (s: Slot, today: DayKey) => !s.done && !s.copied && s.date >= today;

// ——— Épargne : un montant par mois ———

const monthKey = (day: DayKey) => day.slice(0, 7);
const cents = (n: number) => Math.round(n * 100) / 100;

/** Ce qu'il faut mettre chaque mois jusqu'à la date, celui-ci compris s'il compte déjà ; 0 : rien. */
export function monthShares(v: GoalView, today: DayKey): Map<string, number> {
  const out = new Map<string, number>();
  const m = v.monthly;
  if (!m) return out;
  let rest = Math.max(0, v.total - v.current);
  let left = m.left;
  if (m.started) {
    out.set(monthKey(today), v.done ? 0 : Math.max(0, m.need));
    rest -= Math.min(rest, Math.max(0, m.need - m.now));
    left--;
  }
  const from = m.started ? monthsBack(today, -1) : m.first;
  const each = left > 0 ? Math.max(m.base, Math.ceil(cents(rest / left))) : 0;
  for (let i = 0; i < left; i++) {
    const amount = cents(Math.min(each, rest));
    out.set(monthKey(monthsBack(from, -i)), amount);
    rest -= amount;
  }
  return out;
}

export const savingTitle = (amount: number, unit: string) => `Mettre ${goalAmount(amount, unit)} de côté`;
const SAVING = /^Mettre .+ de côté$/;

export interface MonthTask {
  id: string;
  date: DayKey;
  title: string;
}

/** Une tâche par mois, le `day` ; un mois déjà payé, ou qui a déjà sa tâche, n'en reçoit pas. Jour déjà passé : aujourd'hui. */
export function monthTasks(data: Pick<Data, "slots" | "skipped">, v: GoalView, today: DayKey, day: number): MonthTask[] {
  const { goal, monthly: m } = v;
  const has = new Set(planSlots(data, goal.id).map((s) => linkOf(s).split(":")[3]));
  const paid = m?.started && m.now >= m.need ? monthKey(today) : null;
  return [...monthShares(v, today)]
    .filter(([month, amount]) => amount > 0 && month !== paid && !has.has(month))
    .map(([month, amount]) => {
      const on = `${month}-${String(day).padStart(2, "0")}`;
      const date = on < today ? today : goal.due && on > goal.due ? goal.due : on;
      return { id: monthTaskId(goal.id, month, day), date, title: savingTitle(amount, goal.unit) };
    });
}

export interface PlanChange {
  id: string;
  title: string;
  skipped: boolean;
}

/**
 * Tâches d'épargne à venir à remettre d'accord avec le montant du mois. Mois où il ne faut plus rien : la tâche est mise de
 * côté, pas effacée, et revient si un chiffre est corrigé. Un titre réécrit à la main reste ; un mois fini ne change plus.
 */
export function planChanges(data: Data, today: DayKey): PlanChange[] {
  return data.goals.flatMap((g) => {
    const list = planSlots(data, g.id).filter((s) => waiting(s, today) && linkOf(s).split(":")[2] === "mois" && linkOf(s).split(":")[3] >= monthKey(today));
    if (!list.length) return [];
    const v = goalView(data, g, today);
    if (!v.monthly) return [];
    const shares = monthShares(v, today);
    return list.flatMap((s) => {
      const amount = shares.get(linkOf(s).split(":")[3]) ?? 0;
      const title = amount > 0 && SAVING.test(s.title) ? savingTitle(amount, g.unit) : s.title;
      const skipped = amount <= 0;
      return title === s.title && skipped === !!s.skipped ? [] : [{ id: s.id, title, skipped }];
    });
  });
}

/** Date repoussée : les mois ajoutés au bout reçoivent leur tâche, le même jour que les autres. */
export function addedMonths(data: Data, goal: Goal, today: DayKey): MonthTask[] {
  const last = planSlots(data, goal.id).map((s) => linkOf(s).split(":")).filter((x) => x[2] === "mois").sort((a, b) => a[3].localeCompare(b[3])).at(-1);
  if (!last) return [];
  return monthTasks(data, goalView(data, goal, today), today, Number(last[4])).filter((t) => t.id.split(":")[3] > last[3]);
}

// ——— Le chemin jusqu'au but, et ses repères ———

/** Part du chemin faite à la part `t` du temps : charges et répétitions ralentissent (60 % à mi-temps), la distance va droit. */
export const goalPathShare = (goal: Pick<Goal, "unit">, t: number) => (goalMetric(goal.unit) === "distance" ? t : t * (1.4 - 0.4 * t));

export interface GoalMark {
  when: string;
  value: string;
}

/** Quatre mois au plus : le premier, les tiers, le dernier. */
const spread = <T,>(list: T[]) => [...new Set([1, Math.ceil(list.length / 3), Math.ceil((2 * list.length) / 3), list.length])].map((n) => list[n - 1]);

/** « janv. » ; avec l'année si le même mois peut revenir. */
const markMonth = (day: DayKey, today: DayKey, due: DayKey) => `${shortMonth(day)}${monthsBetween(today, due) > 12 ? ` ${day.slice(0, 4)}` : ""}`;

/** Repères d'un objectif mesuré par les séances, de la charge du moment au but, arrondis à ce qu'on peut charger. */
export function sessionMarks(v: GoalView, today: DayKey, due: DayKey): GoalMark[] {
  const { goal, current, total } = v;
  const way = daysBetween(today, due);
  if (way < LAST_DAYS) return [];
  const step = goal.unit === "kg" ? 2.5 : goal.unit === "km" ? (total - current > 10 ? 1 : 0.5) : goal.unit === "m" ? 100 : 1;
  const ends: DayKey[] = [];
  for (let day = monthEnd(today); day < due; day = monthEnd(addDays(day, 1))) if (daysBetween(today, day) >= LAST_DAYS) ends.push(day);
  const out: GoalMark[] = [];
  let before = current;
  for (const day of spread([...ends.filter((d) => monthKey(d) !== monthKey(due)), due])) {
    const at = day === due ? total : Math.round((current + (total - current) * goalPathShare(goal, daysBetween(today, day) / way)) / step) * step;
    // Un petit écart : pas deux repères au même chiffre, ni au but avant l'heure.
    if (day !== due && (at <= before || at >= total)) continue;
    out.push({ when: markMonth(day, today, due), value: day === due ? goalAmount(total, goal.unit) : goalNumber(at) });
    before = at;
  }
  return out;
}

function savingMarks(v: GoalView, today: DayKey): GoalMark[] {
  let sum = v.current;
  const months = [...monthShares(v, today)].map(([month, amount], i) => {
    sum += v.monthly!.started && i === 0 ? Math.max(0, amount - v.monthly!.now) : amount;
    return { day: `${month}-01`, sum: Math.min(v.total, cents(sum)) };
  });
  return spread(months).map(({ day, sum: n }, i, all) => ({ when: markMonth(day, today, v.goal.due!), value: i === all.length - 1 ? goalAmount(n, v.goal.unit) : goalNumber(n) }));
}

// ——— La question ———

export type GoalAnswer =
  | { do: "seance"; sessions: { id: string; label: string }[] }
  | { do: "programme" }
  | { do: "garder" }
  | { do: "date"; due: DayKey }
  | { do: "mois"; day: number }
  | { do: "pesee"; weekday: number }
  | { do: "etape"; date: DayKey; start: string; end: string }
  /** `id` null : une nouvelle, dans sa fiche */
  | { do: "habitude"; id: string | null };

export interface GoalChoice {
  label: string;
  hint: string;
  /** Repères sous le choix, puis ce qu'il fera */
  marks: GoalMark[];
  says: string;
  answer: GoalAnswer;
}

export interface GoalAsk {
  kind: PlanKind;
  /** Constat, en gris */
  fact: string;
  question: string;
  choices: GoalChoice[];
  /** Étape proposée d'office : la prochaine pas encore faite */
  step: string;
}

const capital = (s: string) => s.replace(/^./, (x) => x.toUpperCase());

/** Où en est le rythme : assez rapide, trop lent, ou pas encore connu. */
function sessionPace(v: GoalView, today: DayKey): "assez" | "lent" | "inconnu" {
  if (v.trouble || v.absent) return "lent";
  if (v.pace == null) return "inconnu";
  // Un peu juste pour la date, mais d'un écart qui ne se lit pas : c'est assez.
  return inTime(v) || rough(needed(v, today)) <= rough(v.pace) ? "assez" : "lent";
}
const needed = (v: GoalView, today: DayKey) => ((v.total - v.current) / Math.max(1, daysBetween(today, v.goal.due!))) * MONTH_DAYS;

/** Fois par semaine depuis 4 semaines, vacances non comptées ; `some` : au moins une. */
function perWeek(data: Data, typeId: string, today: DayKey): { some: boolean; times: number } {
  const from = addDays(today, -28);
  const count = Object.keys(data.measures).filter((d) => d > from && d <= today && data.measures[d].some((m) => goalExercise(data.measureTypes, m.typeId)?.id === typeId)).length;
  return { some: count > 0, times: Math.round((count * 7) / Math.max(7, activeDays(data, from, today))) };
}

/** Au-delà, une séance de plus du même exercice n'est plus un conseil. */
const TIMES_MAX = 3;
const COMING_DAYS = 14;

/** Séances à venir sans cet exercice, une fois chacune : « Jeudi, Pull A ». */
function openSessions(data: Data, typeId: string, today: DayKey): { id: string; label: string }[] {
  const seen = new Set<string>();
  return Object.keys(data.slots)
    .filter((d) => d >= today && d <= addDays(today, COMING_DAYS))
    .sort()
    .flatMap((d) => [...data.slots[d]].sort((a, b) => a.start.localeCompare(b.start)))
    .filter((s) => {
      const p = s.kind === "seance" && !s.done && !s.routineStep && !slotNoted(data, s) ? sessionProgram(data, s) : undefined;
      if (!p || seen.has(s.title) || p.exercises.some((e) => goalExercise(data.measureTypes, e.measureTypeId ?? null)?.id === typeId)) return false;
      return !!seen.add(s.title);
    })
    .slice(0, 3)
    .map((s) => ({ id: s.id, label: `${capital(dayName(s.date, today))}, ${s.title}` }));
}

/** « demain », « samedi », « samedi 9 janvier » (dans plus de 6 jours). */
function dayName(day: DayKey, today: DayKey): string {
  const n = daysBetween(today, day);
  return n === 0 ? "aujourd’hui" : n === 1 ? "demain" : n < 7 ? weekdayName(day) : `${weekdayName(day)} ${Number(day.slice(8)) === 1 ? "1er" : Number(day.slice(8))} ${monthOf(day)}`;
}

function askSessions(data: Data, v: GoalView, today: DayKey): Omit<GoalAsk, "kind" | "step"> {
  const { goal } = v;
  const due = goal.due!;
  const type = goalExercise(data.measureTypes, goal.typeId);
  const state = sessionPace(v, today);
  const { some, times } = type ? perWeek(data, type.id, today) : { some: false, times: 0 };
  const name = type?.name ?? goal.title;
  const often = times ? `${times} fois par semaine` : "moins d’une fois par semaine";
  // « des dips », mais pas « des développé couché ».
  const doing = !some ? (v.absent ? `${capital(v.absent)}.` : `Pas encore ${ofExercise(name)}.`) : /^\S*[^s\s]s\b/.test(name) ? `Tu fais des ${lowerName(name)} ${often}.` : `${name}\u00a0: ${often}.`;
  const plainPace = (n: number) => paceText(goal, n).replace(/^\+/, "");
  const left = daysBetween(today, due);
  const gain = v.pace == null || !some ? "" : v.pace <= 0 || v.trouble === "arret" ? " Tu n’avances plus." : ` Tu gagnes ${plainPace(v.pace)} par mois.`;
  const need = left < LAST_DAYS ? ` Il te reste ${said(goal, v.total - v.current)}${left ? ` et ${left} jour${left > 1 ? "s" : ""}` : ", dernier jour"}.` : gain.includes("gagnes") ? ` Il en faut ${goalNumber(rough(needed(v, today)))}.` : ` Il te faut ${plainPace(needed(v, today))} par mois.`;
  const marks = sessionMarks(v, today, due);
  const sessions = type && times < TIMES_MAX ? openSessions(data, type.id, today) : [];
  const more: GoalChoice[] = sessions.length ? [{ label: `Une ${times ? `${times + 1}e ` : ""}séance ${ofExercise(name)} par semaine`, hint: "Aube ouvre la séance, tu l’ajoutes", marks, says: "", answer: { do: "seance", sessions } }] : [];
  const keep: GoalChoice = { label: "Garder mes séances", hint: state === "assez" ? "Rien à changer" : "Ton rythme se verra au bout de 4 semaines", marks, says: "", answer: { do: "garder" } };
  const claude: GoalChoice = { label: "Un nouveau programme avec Claude", hint: "Il part de tes charges et de ce but", marks: [], says: "Envoie-lui le message, puis importe sa réponse dans Nouveau programme.", answer: { do: "programme" } };
  const reach = v.eta && v.eta > due && daysBetween(today, v.eta) < 3650 ? monthEnd(v.eta) : null;
  const later: GoalChoice[] = reach && state === "lent" && gain.includes("gagnes") ? [{ label: `Garder mes séances, viser ${dueText(reach)}`, hint: "La date que ton rythme permet", marks: sessionMarks(v, today, reach), says: "", answer: { do: "date", due: reach } }] : [];
  if (state === "assez") return { fact: `${doing}${gain} C’est assez.`, question: "Tu gardes ce rythme ?", choices: [keep, claude] };
  if (state === "inconnu") return { fact: `${doing}${need}`, question: "Tu commences comment ?", choices: [...more, keep, claude] };
  return { fact: `${doing}${gain}${need}`, question: "Tu changes quoi ?", choices: [...more, claude, ...later] };
}

function askSaving(v: GoalView, today: DayKey): Omit<GoalAsk, "kind" | "step"> {
  const { goal } = v;
  const shares = [...monthShares(v, today)].filter(([month, n]) => n > 0 && !(v.monthly!.started && month === monthKey(today) && v.monthly!.now >= n));
  const [first, last] = [`${shares[0]?.[0]}-01`, `${shares.at(-1)?.[0]}-01`];
  const amount = shares[0]?.[1] ?? 0;
  const years = first.slice(0, 4) !== last.slice(0, 4);
  const month = (d: DayKey) => `${monthOf(d)}${years ? ` ${d.slice(0, 4)}` : ""}`;
  const title = savingTitle(amount, goal.unit);
  const marks = savingMarks(v, today);
  const one = shares.length < 2;
  return {
    fact: one ? `${goalAmount(amount, goal.unit)} en ${month(first)}.` : `${goalAmount(amount, goal.unit)} par mois, ${/^[ao]/.test(monthOf(first)) ? "d’" : "de "}${month(first)} à ${month(last)}.`,
    question: "Tu les mets de côté quel jour ?",
    choices: [1, 5, 28].map((day) => {
      const on = day === 1 ? "1er" : `${day}`;
      const tasks = `« ${title} » arrive dans tes tâches`;
      return { label: day === 1 ? "Le 1er du mois" : `Le ${day}`, hint: "", marks, says: one ? `${tasks}.` : `${tasks} le ${on} de chaque mois.`, answer: { do: "mois", day } };
    }),
  };
}

const WEIGH_DAYS: [number, string][] = [[1, "lundi"], [3, "mercredi"], [6, "samedi"]];
export const WEIGH_TITLE = "Me peser";

/** Heures essayées pour une étape, la première libre gagne ; une heure chacune. */
const STEP_HOURS = { weekend: ["10:00", "14:00", "16:00"], semaine: ["18:30", "20:00"] };
const hourAfter = (start: string) => `${String(Number(start.slice(0, 2)) + 1).padStart(2, "0")}${start.slice(2)}`;

/** Un créneau libre le week-end et un en semaine, à partir de demain, le plus proche d'abord. */
export function stepMoments(data: Data, today: DayKey): { date: DayKey; start: string; end: string }[] {
  const find = (weekend: boolean) => {
    const days = Array.from({ length: COMING_DAYS }, (_, i) => addDays(today, i + 1)).filter((d) => [0, 6].includes(weekday(d)) === weekend);
    const hours = STEP_HOURS[weekend ? "weekend" : "semaine"];
    for (const date of days) {
      const busy = [...(data.slots[date] ?? []), ...plannedOccurrences(data, date, () => "")].filter((s) => !s.untimed && s.start);
      const start = hours.find((h) => busy.every((s) => toMin(s.end) <= toMin(h) || toMin(s.start) >= toMin(h) + 60));
      if (start) return { date, start, end: hourAfter(start) };
    }
    return { date: days[0], start: hours[0], end: hourAfter(hours[0]) };
  };
  return [find(true), find(false)].sort((a, b) => a.date.localeCompare(b.date));
}

/** La question de « Ton plan » ; null si Aube n'a rien à proposer. */
export function goalAsk(data: Data, v: GoalView, today: DayKey): GoalAsk | null {
  const kind = planKind(v, today);
  if (!kind) return null;
  if (kind === "seances") return { kind, step: "", ...askSessions(data, v, today) };
  if (kind === "livres") return { kind, step: "", fact: "", question: READING_QUESTION, choices: [] };
  if (kind === "habitude") return { kind, step: "", ...habitAsk(data, v, today) };
  if (kind === "epargne") return { kind, step: "", ...askSaving(v, today) };
  if (kind === "poids")
    return {
      kind,
      step: "",
      fact: "Pesé le même jour, au réveil, le chiffre se compare d’une semaine à l’autre.",
      question: "Tu te pèses quel jour ?",
      choices: WEIGH_DAYS.map(([day, name]) => ({ label: capital(name), hint: "", marks: [], says: `« ${WEIGH_TITLE} » arrive chaque ${name} dans ton planning.`, answer: { do: "pesee", weekday: day } })),
    };
  return {
    kind,
    step: v.goal.steps.find((s) => !s.doneOn)?.title ?? "",
    fact: v.current ? "Une étape à la fois : cale la prochaine." : "Cet objectif avance par étapes. Une seule suffit pour démarrer.",
    question: v.current ? "Par quoi tu continues ?" : "Par quoi tu commences ?",
    choices: stepMoments(data, today).map((m) => ({ label: `${capital(dayName(m.date, today))}, ${m.start} à ${m.end}`, hint: "", marks: [], says: `arrive ${dayName(m.date, today)} dans ton planning.`, answer: { do: "etape", ...m } })),
  };
}

/** « Faire mon plan » sur la page de l'objectif : rien de son plan n'est à venir, et la question se pose encore. */
export function needsPlan(data: Data, v: GoalView, today: DayKey): boolean {
  const kind = planKind(v, today);
  if (!kind) return false;
  if (kind === "seances") return sessionPace(v, today) !== "assez";
  if (kind === "livres" || kind === "habitude") return !goalHabit(data, v.goal);
  if (kind === "poids") return !data.rules.some((r) => r.id.startsWith(planPrefix(v.goal.id)) && (!r.until || r.until >= today));
  if (planSlots(data, v.goal.id).some((s) => waiting(s, today) && !s.skipped)) return false;
  return kind === "etapes" || monthTasks(data, v, today, 1).length > 0;
}

/** Ce que le message à Claude ajoute : le but, la date et la charge du moment, rien d'autre. */
export function claudeAim(data: Data, v: GoalView): string {
  const { goal } = v;
  const name = goalExercise(data.measureTypes, goal.typeId)?.name ?? goal.title;
  return `Mon but\u00a0: ${said(goal, v.total)} (${name})${goal.due ? ` pour ${forDue(goal.due)}` : ""}. ${v.current ? `Aujourd’hui, mon meilleur\u00a0: ${said(goal, v.current)}.` : "Je pars de zéro."}`;
}

