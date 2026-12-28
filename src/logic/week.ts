// Onglet Semaine (lot 47) : planning tenu, ligne des séances, des habitudes, et le jour choisi en deux lignes.
import { addDays, range } from "./dates";
import { dayFinding, daySummary, type DaySummary } from "./days";
import { eveningSessions, type EveningLine } from "./evening";
import { planBalance } from "./planning";
import { plannedOccurrences } from "./recurring";
import type { Data, DayKey } from "./types";

/** Sous ce pourcentage, le soleil d'un jour passé est rouge clair, posé sur l'horizon. */
export const PLAN_LOW = 50;

/** passe : jour fini ; aujourdhui : monte au fil de la journée ; avenir : contour clair ; vide : rien de prévu, petit contour gris. */
export type WeekPlanState = "passe" | "aujourdhui" | "avenir" | "vide";

export interface WeekPlanDay {
  day: DayKey;
  state: WeekPlanState;
  done: number;
  total: number;
  /** Part tenue, de 0 à 100 ; null pour un jour à venir ou sans rien de prévu */
  pct: number | null;
  /** Rouge clair : seulement un jour passé sous 50 %, jamais aujourd'hui */
  low: boolean;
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
 * « Planning tenu » : `planBalance` de chaque jour, plus deux choses qu'il ne voit pas dans un jour passé :
 * - une tâche reportée a changé de date ; elle compte comme non tenue chacun des `carried` jours qui précèdent ;
 * - un bloc répété n'est créé qu'en ouvrant le jour ; prévu un jour où l'appli est restée fermée, il compte aussi.
 * Déplacée ensuite à la main, elle garde ses jours manqués là où ils étaient (`carriedFrom`, lot 53). Une tâche à heure
 * fixe ratée compte ce jour-là ; sa copie, seulement à partir du lendemain.
 */
export function weekPlan(data: Data, monday: DayKey, today: DayKey): WeekPlan {
  const carried = Object.values(data.slots)
    .flat()
    .filter((s) => s.carried && !s.skipped && !s.routineStep)
    .map((s) => {
      const from = s.carriedFrom ?? addDays(s.date, -s.carried!);
      return { from, to: addDays(from, s.carried!) };
    });
  const days = range(monday, addDays(monday, 6)).map((day): WeekPlanDay => {
    const { done, total: kept } = planBalance(withPlanned(data, day), day);
    if (day > today) return { day, state: "avenir", done, total: kept, pct: null, low: false };
    const total = kept + (day < today ? carried.filter((c) => c.from <= day && day < c.to).length : 0);
    const pct = share(done, total);
    if (pct == null) return { day, state: "vide", done, total, pct, low: false };
    return day === today ? { day, state: "aujourdhui", done, total, pct, low: false } : { day, state: "passe", done, total, pct, low: pct < PLAN_LOW };
  });
  const past = days.filter((d) => d.state === "passe");
  const sum = (f: (d: WeekPlanDay) => number) => past.reduce((a, d) => a + f(d), 0);
  return { days, pct: share(sum((d) => d.done), sum((d) => d.total)) };
}

/** Hauteur d'un soleil, de 0 (posé sur l'horizon) à 1 : sous 50 %, à peine levé ; au-dessus, d'autant plus haut que le planning est tenu. */
export const sunHeight = (pct: number) => (pct < PLAN_LOW ? (pct / PLAN_LOW) * 0.1 : 0.3 + ((pct - PLAN_LOW) / (100 - PLAN_LOW)) * 0.7);

/** Un jour de la semaine, sous son soleil. */
export interface WeekColumn extends WeekPlanDay {
  /** ✓ faite, ✕ notée en échec ou pas faite un jour passé, « prevue » (à faire), null : aucune. Hors routine du matin. */
  session: "faite" | "echec" | "prevue" | null;
  sleepMin: number | null;
  mood: DaySummary["mood"];
  /** Habitudes faites sur toutes les habitudes suivies ; null si rien n'est noté ce jour-là. `failed` : au moins un échec noté */
  habits: { done: number; total: number; failed: number } | null;
  /** Le jour en une ligne, sous son nom et son pourcentage */
  fact: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
/** Au-delà, la ligne du jour n'ajoute plus rien : le reste est dans la fiche. */
const FACT_MAX = 48;
const NAME_MAX = 24;

function dayFact(d: WeekPlanDay, s: DaySummary, sessions: EveningLine[], failedHabits: string[]): string {
  if (d.state === "avenir") return d.total ? `${plural(d.total, "activité prévue", "activités prévues")}.` : "Rien de prévu.";
  const past = d.state === "passe";
  // Un échec se dit seulement s'il est noté ; une séance passée sans note est « pas faite ».
  const missed = sessions.filter((x) => x.state === "echec" || (past && x.state === null));
  const facts = missed.map((x) => `${x.name.length > NAME_MAX ? "Séance" : x.name} : ${x.state === "echec" ? "échec" : "pas faite"}`);
  if (d.state === "vide") facts.unshift("Rien de prévu");
  const finding = dayFinding(s);
  if (finding) facts.push(finding);
  if (failedHabits.length) facts.push(failedHabits.length === 1 && failedHabits[0].length <= NAME_MAX ? `${failedHabits[0]} : échec` : plural(failedHabits.length, "habitude en échec", "habitudes en échec"));
  const left = d.total - d.done - missed.length;
  if (d.state === "aujourdhui") facts.push(d.done === d.total ? "Tout est fait" : `${d.done} sur ${d.total} pour l’instant`);
  else if (past && left > 0) facts.push(plural(left, missed.length ? "autre activité pas faite" : "activité pas faite", missed.length ? "autres activités pas faites" : "activités pas faites"));
  else if (past && d.done === d.total) facts.push("Tout le planning est tenu");
  let line = `${facts[0]}.`;
  for (const f of facts.slice(1)) if (`${line} ${f}.`.length <= FACT_MAX) line += ` ${f}.`;
  return line.replace(/ :/g, "\u00a0:");
}

/** Les sept jours de l'onglet Semaine et le pourcentage de la semaine. */
export function weekView(data: Data, monday: DayKey, today: DayKey): { pct: number | null; columns: WeekColumn[] } {
  const plan = weekPlan(data, monday, today);
  const habits = data.habits.filter((h) => !h.archived);
  const columns = plan.days.map((d): WeekColumn => {
    const s = daySummary(data, d.day);
    const full = withPlanned(data, d.day);
    const sessions = eveningSessions(full, d.day);
    const routine = new Set((data.slots[d.day] ?? []).filter((x) => x.routineStep).map((x) => x.id));
    // Séance libre finie dont le bloc a été retiré : faite quand même.
    const done = sessions.some((x) => x.state === "fait") || data.workouts.some((w) => w.date === d.day && w.durationSec != null && !routine.has(w.slotId ?? ""));
    const lost = sessions.some((x) => x.state === "echec" || (x.state === null && d.day < today));
    const fails = data.fails[d.day] ?? [];
    const failed = habits.filter((h) => fails.includes(h.id)).map((h) => h.name);
    return {
      ...d,
      session: lost ? "echec" : sessions.some((x) => x.state === null) ? "prevue" : done ? "faite" : null,
      sleepMin: s.sleepMin,
      mood: s.mood,
      habits: s.habitsDone || failed.length ? { done: s.habitsDone, total: s.habitsTotal, failed: failed.length } : null,
      fact: dayFact(d, s, sessions, failed),
    };
  });
  return { pct: plan.pct, columns };
}
