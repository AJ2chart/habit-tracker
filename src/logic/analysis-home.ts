import { habitCauses, type CauseLine } from "./causes";
import { range } from "./dates";
import { commonPoints, hardDays, moodDays, moodTile, periodStart, RELIABLE_DAYS, signed, sportStats, sportTile, type MoodFactor, type Period } from "./days";
import { allHabitStats, habitTile, type HabitStats } from "./habit-stats";
import { sleepStats, sleepTile } from "./sleep-stats";
import { formatDuration } from "./sleep";
import type { Data, DayKey } from "./types";

// ——— Accueil de l'Analyse (lot 49) : le relief de l'humeur, ce qui pèse le plus, une ligne par composante ———

/** Points du relief au plus : au-delà (« Tout »), chaque point est la moyenne de plusieurs jours. */
export const RELIEF_POINTS = 90;

const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

/**
 * Humeur du soir (0 à 4), moyenne sur 3 jours, du premier au dernier soir noté de la période. Un trou est relié en
 * pente douce entre ses deux bords : jamais un creux, qui se lirait comme un mauvais jour. Vide sous 2 soirs notés.
 */
export function moodRelief(data: Data, from: DayKey, to: DayKey): number[] {
  const noted = moodDays(data, from, to);
  if (noted.length < 2) return [];
  const raw = range(noted[0], noted[noted.length - 1]).map((k) => data.journal[k]?.mood ?? null);
  const near = raw.map((_, i) => {
    const known = raw.slice(Math.max(0, i - 1), i + 2).filter((m) => m != null);
    return known.length ? mean(known) : null;
  });
  let last = 0;
  const full = near.map((v, i) => {
    if (v != null) {
      last = i;
      return v;
    }
    const next = near.findIndex((x, j) => j > i && x != null);
    return near[last]! + ((near[next]! - near[last]!) * (i - last)) / (next - last);
  });
  if (full.length <= RELIEF_POINTS) return full;
  return Array.from({ length: RELIEF_POINTS }, (_, i) => mean(full.slice(Math.floor((i * full.length) / RELIEF_POINTS), Math.floor(((i + 1) * full.length) / RELIEF_POINTS))));
}

/** Le relief à la position `x` (0 à gauche, 1 à droite), arrondi entre deux points. */
export function reliefAt(points: number[], x: number): number {
  const at = Math.max(0, Math.min(1, x)) * (points.length - 1);
  const i = Math.min(points.length - 2, Math.floor(at));
  const u = at - i;
  return points[i] + (points[i + 1] - points[i]) * u * u * (3 - 2 * u);
}

/** Sous cet écart d'humeur (en points sur 5), rien ne « pèse » : il reste dans la liste, pas en grand dans le ciel. */
export const NOTABLE_GAP = 0.2;

/** Titre du ciel : le plus gros écart, bon ou mauvais ; sinon, ce qui manque pour le dire. */
export function heaviest(factors: MoodFactor[], noted: number): { title: string; line: string } {
  const f = factors[0];
  if (!f || Math.abs(f.delta) < NOTABLE_GAP)
    return !f && noted < RELIABLE_DAYS
      ? { title: "Trop peu de soirs notés", line: "Note ton humeur chaque soir" }
      : { title: "Rien de marquant", line: "Aucun écart net sur la période" };
  const gap = `Humeur ${signed(f.delta)}`;
  if (f.key === "short-night") return { title: "Nuits courtes", line: `${gap} après moins de 6 h` };
  if (f.key === "sport") return { title: "Séances", line: `${gap} les jours de séance` };
  return { title: f.label, line: `${gap} les jours ${f.key.startsWith("habit:") ? "où c’est fait" : "avec cette étiquette"}` };
}

export interface HabitsLine {
  value: string;
  /** Au moins un échec noté : chiffre en rouge clair */
  bad: boolean;
  line: string;
  /** L'habitude à regarder : le plus d'échecs, sinon la plus tenue ; null si rien n'est noté */
  focus: HabitStats | null;
  causes: CauseLine[];
}

export interface TextLine {
  value: string;
  facts: string[];
}

export interface AnalysisLines {
  habits: HabitsLine;
  sport: TextLine;
  sleep: TextLine;
  mood: TextLine;
}

const sentence = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
const out5 = (n: number) => `${n.toFixed(1).replace(".", ",")}/5`;
/** Causes montrées sur l'accueil ; toutes sont dans le détail de l'habitude. */
const TOP_CAUSES = 3;

/** Le chiffre clé et l'essentiel de chaque composante. Une donnée absente se dit « pas noté », jamais comme un zéro ou un échec. */
export function analysisLines(data: Data, period: Period, today: DayKey): AnalysisLines {
  const from = periodStart(data, period, today);

  const stats = allHabitStats(data, period, today);
  const failed = stats.reduce((n, s) => n + s.failed, 0);
  const [focus] = stats.filter((s) => s.held + s.failed > 0).sort((a, b) => b.failed - a.failed || b.held - a.held);
  const habit = habitTile(stats);
  const habits: HabitsLine = {
    value: !stats.length ? "aucune suivie" : !focus ? "pas notées" : failed ? `${failed} échec${failed > 1 ? "s" : ""}` : "aucun échec noté",
    bad: failed > 0,
    line: stats.length ? `${habit.value} ${habit.unit}, ${habit.line}.` : "Ajoute une habitude avec le « + » du journal du soir.",
    focus: focus ?? null,
    causes: focus ? habitCauses(data, focus.habit, period, today).lines.slice(0, TOP_CAUSES) : [],
  };

  const s = sportStats(data, from, today);
  const sportT = sportTile(s, period);
  const sport: TextLine = {
    value: s.sessions ? `${sportT.value} ${sportT.unit}` : "aucune séance",
    facts: [sentence(sportT.line), ...(s.totalMin ? [`${formatDuration(s.totalMin)} au total.`] : [])],
  };

  const n = sleepStats(data, period, today);
  const byLength = n?.moodByLength;
  const sleep: TextLine = n
    ? {
        value: `${formatDuration(n.minutes)} par nuit`,
        facts: [
          sentence(sleepTile(n).line),
          ...(byLength?.ready ? [`Humeur du soir\u00a0: ${out5(byLength.b.value)} après moins de 6 h, ${out5(byLength.a.value)} sinon.`] : []),
        ],
      }
    : { value: "pas noté", facts: ["La nuit se note le matin, dans Aujourd’hui."] };

  const hard = hardDays(data, from, today, today);
  const top = commonPoints(hard)?.[0];
  const moodT = moodTile(hard, today);
  const mood: TextLine = !moodDays(data, from, today).length
    ? { value: "pas notée", facts: ["L’humeur se note le soir, dans le journal."] }
    : {
        value: hard.length ? `${moodT.value} ${moodT.unit}` : "aucun jour difficile",
        facts: hard.length ? [`Le ${moodT.line.replace(/\.$/, "")}.`, ...(top ? [`Point commun\u00a0: ${top.label}, ${top.count} fois sur ${top.total}.`] : [])] : ["Aucun soir noté « Difficile » ou « Bof » sur la période."],
      };

  return { habits, sport, sleep, mood };
}
