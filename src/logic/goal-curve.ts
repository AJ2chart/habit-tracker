import { addDays } from "./dates";
import { daysBetween, forecastText, forecastValue, goalAmount, goalMetric, inTime, isReading, isSum, monthsBack, monthsBetween, plannedMonths, progressDays, shortMonth, type GoalData, type GoalView } from "./goals";
import type { DayKey, Goal } from "./types";

// ——— La courbe d'un objectif : quatre mois sans date, jusqu'au jour visé avec une date (lot 62d2) ———

/** Part du chemin faite à la part `t` du temps : charges et répétitions ralentissent (60 % à mi-temps), la distance et un poids vont droit. */
export const goalPathShare = (goal: Pick<Goal, "unit" | "start" | "target" | "typeId">, t: number) => (goalMetric(goal.unit) === "distance" || isReading(goal) ? t : t * (1.4 - 0.4 * t));

export const CHART_HEIGHT = 164;
/** Hauteur de la ligne d'arrivée, et du départ. */
const TOP = 32;
const FLOOR = 128;
/** Ligne d'arrivée en bas : son chiffre se lit dessous, au-dessus des mois. */
const FLOOR_DOWN = 112;
/** Haut de la ligne des mois : rien d'autre n'y descend. */
const MONTHS_TOP = CHART_HEIGHT - 18;
const EDGE = 16;
/** Deux points ne se collent jamais, et il y en a six au plus. */
const GAP = 16;
const POINTS_MAX = 6;
const LABEL_HEIGHT = 18;
/** Largeur d'un caractère à 13 px, comptée large. */
const CHAR = 8;

export type Spot = [x: number, y: number];
/** Texte posé sur la courbe : `x` est son bord gauche, ou son bord droit (`right`). */
export interface ChartLabel {
  text: string;
  x: number;
  y: number;
  align: "left" | "center" | "right";
}
export interface GoalChart {
  /** Ce qui est fait : un trait plein et un point par valeur */
  done: Spot[];
  /** Le chemin prévu, en gris fin ; vide sans date */
  path: Spot[];
  /** Où ça mène au rythme du moment ; null si on ne sait pas. `label` null : le but est atteint à temps, ou à un arrondi près */
  ahead: { to: Spot; label: ChartLabel | null } | null;
  /** Hauteur de la ligne d'arrivée */
  finish: number;
  aim: ChartLabel;
  months: ChartLabel[];
  spoken: string;
}

const widthOf = (text: string) => text.length * CHAR;
/** Le texte touche-t-il un de ces traits, à 2 px près, 6 de côté pour le rond du bout ? */
export function touches(l: ChartLabel, line: Spot[]): boolean {
  const w = widthOf(l.text);
  const left = l.align === "right" ? l.x - w : l.align === "center" ? l.x - w / 2 : l.x;
  const inside = ([x, y]: Spot) => x > left - 6 && x < left + w + 6 && y > l.y - 2 && y < l.y + LABEL_HEIGHT + 2;
  return line.some((p, i) => {
    const q = line[i + 1] ?? p;
    const n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 2));
    return Array.from({ length: n + 1 }, (_, k): Spot => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]).some(inside);
  });
}
/** Contour d'un texte, pour qu'un autre ne le touche pas. */
const boxOf = (l: ChartLabel): Spot[] => {
  const [a, b] = l.align === "right" ? [l.x - widthOf(l.text), l.x] : [l.x, l.x + widthOf(l.text)];
  return [0, 6, 12, LABEL_HEIGHT].flatMap((dy): Spot[] => [[a, l.y + dy], [b, l.y + dy]]);
};

export function goalChart(data: GoalData, v: GoalView, today: DayKey, width: number): GoalChart {
  const { goal } = v;
  const end = goal.due && goal.due > today ? goal.due : today;
  return goal.due && daysBetween(goal.createdOn, end) > 0 ? untilDue(data, v, today, end, width) : lastMonths(v, width);
}

/** Échelle verticale : `low` en bas, `high` en haut. */
const scale = (v: GoalView, values: number[]) => {
  const low = Math.min(v.total, ...values);
  const high = Math.max(v.total, ...values);
  const floor = v.down ? FLOOR_DOWN : FLOOR;
  return (n: number) => floor - ((Math.max(low, n) - low) / (high - low || 1)) * (floor - TOP);
};

/** Sans date : la fin des quatre derniers mois, un point par mois. */
function lastMonths(v: GoalView, width: number): GoalChart {
  const { unit } = v.goal;
  const values = v.months.flatMap((m) => (m.value == null ? [] : [m.value]));
  // Depuis un départ, l'échelle va du départ à l'arrivée (82 à 75 kg) ; sinon elle part de zéro.
  const yOf = scale(v, [v.current, v.goal.start ?? 0, ...values]);
  const xOf = (i: number) => EDGE + (i * (width - EDGE * 2)) / (v.months.length - 1);
  // Le chiffre visé se lit là où la courbe ne passe pas : atteint ce mois-ci, à gauche ; atteint avant, sous la ligne.
  const last = v.months.at(-2)?.value;
  const before = last != null && (v.down ? last <= v.total : last >= v.total);
  // Au-dessus de la ligne ; un chiffre qui baisse l'atteint par le haut : tout s'inverse.
  const [clear, other] = v.down ? [6, -22] : [-22, 6];
  const finish = yOf(v.total);
  const text = goalAmount(v.total, unit);
  const right = !v.done || before;
  return {
    done: v.months.flatMap((m, i): Spot[] => (m.value == null ? [] : [[xOf(i), yOf(m.value)]])),
    path: [],
    ahead: null,
    finish,
    aim: { text, x: right ? width : 0, y: finish + (v.done && before ? other : clear), align: right ? "right" : "left" },
    months: v.months.map((m, i) => ({ text: shortMonth(m.month), x: xOf(i), y: MONTHS_TOP, align: "center" })),
    spoken: `${v.months.map((m) => `${shortMonth(m.month)} : ${m.value == null ? "rien" : goalAmount(m.value, unit)}`).join(", ")}. Objectif : ${text}`,
  };
}

/** Avec une date : de la création au jour visé, ou à aujourd'hui s'il est passé. */
function untilDue(data: GoalData, v: GoalView, today: DayKey, end: DayKey, width: number): GoalChart {
  const { goal, total } = v;
  const { createdOn: from, unit } = goal;
  const due = goal.due!;
  const span = daysBetween(from, end);
  const xOf = (day: DayKey) => EDGE + (daysBetween(from, day) / span) * (width - EDGE * 2);

  // Ce qui est fait : la valeur à la création, chaque avancée, et aujourd'hui.
  const days = progressDays(data, goal).filter((d) => d.day <= today);
  const start = days.findLast((d) => d.day <= from)?.value ?? goal.start ?? 0;
  const all = [{ day: from, value: start }, ...days.filter((d) => d.day > from)];
  if (all.at(-1)!.day < today) all.push({ day: today, value: v.current });
  const gap = Math.max(GAP, (xOf(today) - EDGE) / (POINTS_MAX - 1));
  const kept = [all.at(-1)!];
  for (const p of all.slice(0, -1).reverse()) {
    const room = xOf(kept[0].day) - xOf(p.day) >= gap - 1e-6;
    // Le départ reste montré, quitte à enlever un point trop près de lui.
    if (room && (p === all[0] || xOf(p.day) - EDGE >= gap - 1e-6)) kept.unshift(p);
  }

  const path = plannedPath(data, v, today, start);
  const reached = !v.done && v.forecast != null && !v.absent && v.trouble !== "arret" ? v.forecast : null;
  const yOf = scale(v, [start, ...kept.map((p) => p.value), ...path.map((p) => p.value), ...(reached == null ? [] : [reached])]);
  const done = kept.map((p): Spot => [xOf(p.day), yOf(p.value)]);
  const grey = path.map((p): Spot => [xOf(p.day), yOf(p.value)]);
  const finish = yOf(total);
  const last = done.at(-1)!;

  // À temps : les pointillés s'arrêtent sur la ligne d'arrivée, le jour où ils la touchent.
  const early = reached != null && inTime(v) && v.eta && v.eta < due;
  const to: Spot | null = reached == null ? null : [xOf(early ? v.eta! : due), yOf(reached)];
  const dots = to && to[0] - last[0] >= GAP ? to : null;
  const curve = dots ? [...done, dots] : done;

  // Chaque texte se pose à la première place libre.
  const free = (list: ChartLabel[], ...lines: Spot[][]) => list.find((l) => l.y >= 0 && l.y + LABEL_HEIGHT <= MONTHS_TOP && !lines.some((x) => touches(l, x)));
  const text = goalAmount(total, unit);
  const [clear, other] = v.down ? [6, -24] : [-22, 6];
  const spots = [clear, other].flatMap((dy): ChartLabel[] => [{ text, x: width, y: finish + dy, align: "right" }, { text, x: 0, y: finish + dy, align: "left" }]);
  const aim = free(spots, curve, grey) ?? free(spots, curve) ?? spots[0];
  let label: ChartLabel | null = null;
  // Arrondie, elle se lit comme le but : il est déjà écrit.
  if (dots && !inTime(v) && forecastValue(v) !== text) {
    const near = v.down ? [-24, 6, -32, 14, -40, 22, -48, 30] : [6, -24, 14, -32, 22, -40, 30, -48];
    const places = [width, dots[0] - 8, dots[0] - 32, dots[0] - 64].flatMap((x) => [...near, -9].map((dy): ChartLabel => ({ text: forecastValue(v), x, y: dots[1] + dy, align: "right" })))
      // Jamais de l'autre côté de la ligne d'arrivée : il n'y est pas.
      .filter((l) => (v.down ? l.y + LABEL_HEIGHT <= finish : l.y >= finish));
    const line: Spot[] = [[0, finish], [width, finish]];
    label = free(places, curve, grey, line, boxOf(aim)) ?? free(places, curve, line, boxOf(aim)) ?? places[0];
  }
  return {
    done,
    path: grey,
    ahead: dots ? { to: dots, label } : null,
    finish,
    aim,
    months: monthLabels(from, end, width, xOf),
    spoken: `${kept.map((p) => `${p.day === today ? "Aujourd’hui" : `${Number(p.day.slice(8))} ${shortMonth(p.day)}`} : ${goalAmount(p.value, unit)}`).join(", ")}. Objectif : ${text}${reached == null ? "" : `. À ce rythme${inTime(v) ? ", tu y es à temps" : ` : ${forecastText(v, today)}`}`}`,
  };
}

/** Le chemin prévu du départ au but : en marches pour ce qui s'ajoute, sinon une ligne qui ralentit ou va droit. */
function plannedPath(data: GoalData, v: GoalView, today: DayKey, start: number): { day: DayKey; value: number }[] {
  const { goal, total } = v;
  const from = goal.createdOn;
  const due = goal.due!;
  const way = daysBetween(from, due);
  if (way <= 0 || (v.down ? start <= total : start >= total)) return [];
  if (isSum(goal)) {
    // Un versement noté à la création, trop petit pour compter comme déjà là, est celui du premier mois : le chemin part de zéro.
    const { stock, months } = plannedMonths(data, goal, today);
    let level = stock;
    const out = [{ day: from, value: level }];
    for (const m of months) {
      if (m.day <= from) continue;
      out.push({ day: m.day, value: level }, { day: m.day, value: m.value });
      level = m.value;
    }
    return out;
  }
  const n = goalPathShare(goal, 0.5) === 0.5 ? 1 : Math.min(20, way);
  return Array.from({ length: n + 1 }, (_, i) => {
    const day = addDays(from, Math.round((way * i) / n));
    return { day, value: start + (total - start) * goalPathShare(goal, daysBetween(from, day) / way) };
  });
}

/** Quatre mois au plus ; l'année aux deux bouts si elle change. Moins de deux mois : les deux dates. */
function monthLabels(from: DayKey, end: DayKey, width: number, xOf: (day: DayKey) => number): ChartLabel[] {
  const n = monthsBetween(from, end);
  const y = MONTHS_TOP;
  const day = (d: DayKey) => `${Number(d.slice(8))} ${shortMonth(d)}`;
  const month = (d: DayKey, year: boolean) => `${shortMonth(d)}${year ? ` ${d.slice(0, 4)}` : ""}`;
  const years = from.slice(0, 4) !== end.slice(0, 4);
  const short = daysBetween(from, end) < 60;
  const ends: ChartLabel[] = [
    { text: short ? day(from) : month(from, years), x: 0, y, align: "left" },
    { text: short ? day(end) : month(end, years), x: width, y, align: "right" },
  ];
  if (short) return ends;
  // Au-delà de deux ans : l'année seule, à son 1er janvier.
  const januaries = Array.from({ length: Number(end.slice(0, 4)) - Number(from.slice(0, 4)) }, (_, i) => `${Number(from.slice(0, 4)) + i + 1}-01-01`);
  const thirds = (list: DayKey[]) => (list.length < 3 ? list : [list[Math.round(list.length / 3) - 1], list[Math.round((2 * list.length) / 3) - 1]]);
  const inside = [...new Set([Math.round(n / 3), Math.round((2 * n) / 3)])].filter((i) => i > 0 && i < n).map((i) => monthsBack(from, -i));
  const between = (n > 24 ? thirds(januaries) : inside).map((d): ChartLabel => (n > 24 ? { text: d.slice(0, 4), x: xOf(d), y, align: "center" } : { text: shortMonth(d), x: xOf(addDays(d, 15)), y, align: "center" }));
  // Un mois sans place à côté des autres n'est pas écrit.
  const out = [ends[0]];
  let edge = widthOf(ends[0].text);
  for (const m of between) {
    const half = widthOf(m.text) / 2;
    if (m.x - half < edge || m.x + half > width - widthOf(ends[1].text)) continue;
    out.push(m);
    edge = m.x + half;
  }
  return [...out, ends[1]];
}
