import { fromKey, weekday } from "./dates";
import { WEEKDAYS_FR } from "./program-import";
import { formatSeconds } from "./timer";
import type { Cell, SheetSpec } from "./xlsx";
import type { Data, Exercise, Plan } from "./types";
import { formatDistance } from "./workout";

// ——— Lot P2a : un programme en tableau (une ligne par exercice), modèle à remplir pour le réimport (P2b) ———

export const PLAN_SHEET_COLUMNS = ["Semaine", "Jour", "Heure", "Séance", "Exercice", "Type", "Séries", "Reps / durée / distance", "kg", "Repos (s)", "Note"];
const WIDTHS = [9, 11, 8, 22, 26, 10, 7, 22, 7, 10, 36];

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Colonne « Reps / durée / distance » : un nombre pour des répétitions, un texte pour le reste
 * (« 45 s », « 1 min 30 », « 5 km », « 400 m », « intervalles ») : Excel ne le transforme pas en heure.
 */
export function exerciseTargetCell(e: Pick<Exercise, "kind" | "target">): Cell {
  if (e.kind === "reps") return e.target;
  if (e.kind === "duree") return formatSeconds(e.target);
  if (e.kind === "distance") return formatDistance(e.target);
  return "intervalles";
}

/** Numéro de semaine (1 = semaine du lundi de départ) d'une date du programme. */
export const planWeekOf = (plan: Pick<Plan, "start">, date: string) =>
  Math.floor(Math.round((fromKey(date).getTime() - fromKey(plan.start).getTime()) / 86400000) / 7) + 1;

/**
 * Lignes du tableau d'un programme : toutes ses séances (faites ou à venir), dans l'ordre des dates,
 * une ligne par exercice de leur modèle. Une séance sans modèle connu garde une ligne sans exercice.
 */
export function planSheetRows(data: Pick<Data, "slots" | "programs">, plan: Plan): Cell[][] {
  const sessions = Object.values(data.slots)
    .flat()
    .filter((s) => s.planId === plan.id && !s.skipped)
    .sort((a, b) => (a.date + (a.start || "99")).localeCompare(b.date + (b.start || "99")));
  const rows: Cell[][] = [];
  for (const s of sessions) {
    const base: Cell[] = [planWeekOf(plan, s.date), capital(WEEKDAYS_FR[(weekday(s.date) + 6) % 7]), s.start || null, s.title.trim()];
    const model = data.programs.find((p) => p.id === s.programId);
    if (!model?.exercises.length) {
      rows.push(base);
      continue;
    }
    for (const e of model.exercises)
      rows.push([...base, e.name, null, e.kind === "intervalles" ? 1 : e.sets, exerciseTargetCell(e), e.kind === "reps" && e.load ? e.load : null, e.kind === "intervalles" ? null : e.restSec, e.note?.trim() || null]);
  }
  return rows;
}

/** Nom du fichier : « Prépa 10 km.xlsx » (caractères interdits dans un nom de fichier retirés). */
export const planSheetFileName = (plan: Pick<Plan, "name">) => `${plan.name.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim() || "Programme"}.xlsx`;

const HELP: string[] = [
  "Carnet d'aube · programme en tableau",
  "",
  "Une ligne par exercice. Les lignes d'une même séance répètent Semaine, Jour, Heure et Séance.",
  "Semaine : 1 = semaine du lundi de départ du programme.",
  "Jour : Lundi … Dimanche.",
  "Heure : 18:30, ou vide pour une séance sans heure fixe.",
  "Séance : nom du modèle de séance (ex. Push A). Un nom qui contient « deload » est la version allégée.",
  "Type : Push, Pull, Jambes, Gainage ou Cardio (facultatif).",
  "Séries : nombre de séries.",
  "Reps / durée / distance : 12 (répétitions), 45 s ou 1 min 30 (durée), 5 km ou 400 m (distance), intervalles (séquence gardée dans l'appli).",
  "kg : charge en kilos, vide = sans charge.",
  "Repos (s) : repos entre les séries, en secondes (90 = 1 min 30).",
  "Note : consigne courte (facultatif).",
];

/** Classeur d'un programme : feuille « Programme » puis feuille « Aide ». */
export function planWorkbook(data: Pick<Data, "slots" | "programs">, plan: Plan): SheetSpec[] {
  return [
    { name: "Programme", rows: [PLAN_SHEET_COLUMNS, ...planSheetRows(data, plan)], widths: WIDTHS, header: true },
    { name: "Aide", rows: HELP.map((l) => [l]), widths: [110] },
  ];
}
