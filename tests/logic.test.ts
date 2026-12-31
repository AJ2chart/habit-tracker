import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import ts from "typescript";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import * as L from "../src/logic";
import type { Data, NotepadNote, Slot } from "../src/logic";
import { machineCount, mergeResults, PARTS, selectParts, splitParts } from "./e2e/parties.mjs";
import { changedBlocks } from "./migrations.mjs";
import { addRanges, declarations, pack, unpack, zoneAt, zones } from "./e2e/couverture.mjs";

let passed = 0;
const t = (name: string, fn: () => void) => {
  fn();
  passed++;
  console.log("ok -", name);
};

const empty = (): Data => ({ habits: [], checks: {}, checkTimes: {}, fails: {}, sessionFails: {}, failCauses: {}, causes: [], rules: [], slots: {}, journal: {}, goals: [], reviews: {}, weekTasks: [], sleep: {}, morning: {}, plans: {}, notes: {}, routineChecks: {}, routineDays: {}, daysOff: {}, measureTypes: [], measures: {}, skipped: {}, programs: [], categories: [], workouts: [], imports: [], notepad: [] });

t("dates", () => {
  assert.equal(L.mondayOf("2026-11-23"), "2026-11-23"); // lundi
  assert.equal(L.mondayOf("2026-11-29"), "2026-11-23"); // dimanche
  assert.equal(L.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(L.monthEnd("2028-02-10"), "2028-02-29");
  assert.equal(L.sameDayLastYear("2028-02-29"), "2027-02-28");
  assert.equal(L.range("2026-11-28", "2026-12-02").length, 5);
});

t("règles de répétition", () => {
  const base = { id: "r", title: "x", start: "07:00", end: "08:00", habitId: null, days: [] as number[], from: "2026-11-01" };
  assert.ok(L.ruleMatches({ ...base, type: "weekdays" }, "2026-11-23"));
  assert.ok(!L.ruleMatches({ ...base, type: "weekdays" }, "2026-11-22"));
  assert.ok(L.ruleMatches({ ...base, type: "custom", days: [1] }, "2026-11-23"));
  assert.ok(!L.ruleMatches({ ...base, type: "daily" }, "2026-10-31"));
  assert.ok(!L.ruleMatches({ ...base, type: "daily", until: "2026-11-20" }, "2026-11-23"));
  assert.equal(L.ruleLabel({ ...base, type: "custom", days: [1] }), "Tous les lundis");
  assert.equal(L.ruleLabel({ ...base, type: "custom", days: [5, 1, 3] }), "lun, mer, ven");
  let n = 0;
  const occ = L.missingOccurrences("2026-11-23", [{ ...base, type: "daily", habitId: "h" }], [], () => true, () => "s" + n++);
  assert.equal(occ.length, 1);
  assert.equal(occ[0].done, true);
  assert.equal(L.missingOccurrences("2026-11-23", [{ ...base, type: "daily" }], occ.map((s) => ({ ...s, ruleId: "r" })), () => false, () => "z").length, 0);
});

t("séries et alertes", () => {
  const d = empty();
  d.habits = [{ id: "h", name: "Lecture", perWeek: 7 }, { id: "s", name: "Sport", perWeek: 3 }];
  d.checks = { "2026-11-20": ["h"], "2026-11-19": ["h"], "2026-11-18": ["h"] };
  assert.equal(L.streak(d, "h", "2026-11-21"), 3);
  assert.equal(L.streak(d, "h", "2026-11-22"), 0);
  assert.deepEqual(L.brokenStreaks(d, "2026-11-23").map((h) => h.id), ["h"]);
  assert.deepEqual(L.brokenStreaks(d, "2026-11-22").map((h) => h.id), []);
});


t("recherche", () => {
  assert.equal(L.highlight("Réunion d'équipe", "reunion")?.find((s) => s.match)?.text, "Réunion");
  assert.equal(L.highlight("abc", "x"), null);
  const d = empty();
  d.journal["2026-11-20"] = { date: "2026-11-20", mood: 1, energy: 1, text: "Dentiste à 17h #santé" };
  d.slots["2026-11-21"] = [{ id: "1", date: "2026-11-21", start: "11:00", end: "11:30", title: "RDV banque", habitId: null, ruleId: null, done: true, note: "Taux 3,4 %" }];
  d.reviews["2026-11-16"] = { weekStart: "2026-11-16", good: "", hard: "Trop de réunions", change: "" };
  assert.equal(L.search(d, "dentiste")[0].date, "2026-11-20");
  assert.equal(L.search(d, "taux")[0].hits[0].kind, "note");
  assert.equal(L.search(d, "reunions")[0].date, "2026-11-22");
  assert.deepEqual(L.tagsOf("Fatigué #Sommeil et #écrans #sommeil"), ["sommeil", "écrans"]);
});

t("analyse des jours difficiles", () => {
  const d = empty();
  d.habits = [{ id: "m", name: "Méditation", perWeek: 7 }];
  const today = "2026-11-23";
  for (let i = 1; i <= 20; i++) {
    const k = L.addDays(today, -i);
    const bad = i % 4 === 0;
    d.journal[k] = { date: k, mood: bad ? 0 : 4, energy: bad ? 0 : 3, text: bad ? "#sommeil" : "#famille" };
    if (!bad) d.checks[k] = ["m"];
  }
  const ins = L.computeInsights(d, today)!;
  assert.equal(ins.badDays, 5);
  assert.equal(ins.habits[0].bad, 0);
  assert.equal(ins.habits[0].good, 100);
  assert.deepEqual(ins.energy, { bad: 0, good: 3 });
  assert.equal(ins.badTags[0].tag, "sommeil");
  assert.equal(ins.goodTags[0].tag, "famille");
  assert.equal(L.computeInsights(empty(), today), null);
});

console.log(`\n${passed} groupes de tests réussis`);

console.log(`\n${passed} groupes de tests réussis (avec périodes)`);

t("questions du matin : réglages lus, abîmés, absents", () => {
  // Absent : questions de départ ; liste vide gardée (toutes supprimées).
  assert.deepEqual(L.parseMorningSettings({}).questions, L.DEFAULT_QUESTIONS);
  assert.deepEqual(L.parseQuestions(undefined), L.DEFAULT_QUESTIONS);
  assert.deepEqual(L.parseQuestions("[]"), []);
  // Illisible ou pas une liste : questions de départ.
  for (const bad of ["pas du json", "{}", "null", "42", '"texte"']) assert.deepEqual(L.parseQuestions(bad), L.DEFAULT_QUESTIONS, bad);
  // Entrées abîmées, vides, en double ou qui reprennent l'identifiant de la priorité : écartées ; libellés nettoyés.
  const qs = L.parseQuestions(
    JSON.stringify([
      { id: "a", label: "  Une  " },
      { id: "a", label: "doublon" },
      { id: "priority", label: "pirate" },
      { id: "b", label: "   " },
      { id: 3, label: "x" },
      null,
      "texte",
      { id: "c", label: "x".repeat(500) },
    ]),
  );
  assert.deepEqual(qs.map((q) => q.id), ["a", "c"]);
  assert.equal(qs[0].label, "Une");
  assert.equal(qs[1].label.length, L.MAX_QUESTION_LENGTH);
  // 5 au plus (2 de départ + 3 en plus).
  const many = Array.from({ length: 9 }, (_, i) => ({ id: `q${i}`, label: `Q${i}` }));
  assert.equal(L.parseQuestions(JSON.stringify(many)).length, L.MAX_QUESTIONS);
  assert.equal(L.MAX_QUESTIONS, 5);
  // Aller-retour par la table settings ; renommer garde l'identifiant (donc les réponses).
  const m = { ...L.DEFAULT_MORNING, questions: [{ id: "obstacle", label: "Ce qui me bloque" }, { id: "q1", label: "Nouvelle" }] };
  const back = L.parseMorningSettings(L.serializeMorningSettings(m));
  assert.deepEqual(back.questions, m.questions);
  assert.deepEqual(back, m);
  // Nouvel identifiant : jamais un déjà pris, ni celui de la priorité.
  const id = L.newQuestionId([{ id: "q1", label: "" }], 1);
  assert.notEqual(id, "q1");
  assert.ok(!L.DEFAULT_QUESTIONS.some((q) => q.id === L.newQuestionId(L.DEFAULT_QUESTIONS)));
});

t("réponses du matin : lecture robuste", () => {
  assert.deepEqual(L.parseAnswers('{"a":"oui","b":"","c":3,"d":null}'), { a: "oui" });
  for (const bad of [null, undefined, "", "abîmé", "[1,2]", "null", "7"]) assert.deepEqual(L.parseAnswers(bad as string), {}, String(bad));
});

t("recherche dans les réponses du matin", () => {
  const d = empty();
  d.morning["2026-11-20"] = { date: "2026-11-20", mood: null, energy: null, note: "Dossier urgent", answers: { obstacle: "Les réunions", ancienne: "Réunion supprimée" }, priorityKept: null };
  const r = L.search(d, "reunion", { obstacle: "Ce qui pourrait me freiner" });
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].hits.map((h) => [h.kind, h.label]), [["morning", "Ce qui pourrait me freiner"], ["morning", undefined]]);
  assert.deepEqual(L.search(d, "dossier")[0].hits.map((h) => [h.kind, h.label]), [["morning", "Ma priorité du jour"]]);
  // Un jour avec seulement des réponses compte comme noté.
  d.morning["2026-11-21"] = { date: "2026-11-21", mood: null, energy: null, note: "", answers: { gratitude: "Le soleil" }, priorityKept: null };
  assert.ok(L.isDayNoted(d, "2026-11-21"));
});


console.log(`${passed} groupes au total`);

t("sommeil", () => {
  assert.equal(L.sleepMinutes("23:30", "07:00"), 450);
  assert.equal(L.sleepMinutes("00:30", "07:00"), 390);
  assert.equal(L.formatDuration(450), "7 h 30");
  assert.equal(L.formatDuration(420), "7 h");
  assert.equal(L.bedtimeOffset("23:00"), -60);
  assert.equal(L.bedtimeSpread([{ bed: "23:00" }, { bed: "23:00" }, { bed: "23:00" }] as never), 0);
  const d = empty();
  const today = "2026-11-23";
  for (let i = 1; i <= 20; i++) {
    const k = L.addDays(today, -i);
    const bad = i % 4 === 0;
    d.journal[k] = { date: k, mood: bad ? 0 : 4, energy: null, text: "" };
    d.sleep[k] = { date: k, bed: bad ? "01:30" : "23:00", wake: "07:00", quality: bad ? 1 : 3, awakenings: null };
  }
  const s = L.computeInsights(d, today)!.sleep!;
  assert.equal(s.badMinutes, 330);
  assert.equal(s.goodMinutes, 480);
  assert.equal(s.shortNightBadRate, 100);
  assert.equal(s.normalNightBadRate, 0);
});
console.log(`${passed} groupes au total (avec sommeil)`);

t("rappel du soir", () => {
  const r = { ...L.DEFAULT_REMINDER, enabled: true };
  assert.deepEqual(L.reminderTimes(r), ["21:00"]);
  assert.deepEqual(L.reminderTimes({ ...r, repeat: 60, until: "23:00" }), ["21:00", "22:00", "23:00"]);
  assert.deepEqual(L.reminderTimes({ ...r, repeat: 30, until: "22:00" }), ["21:00", "21:30", "22:00"]);
  const d = empty();
  const now = new Date(2026, 10, 23, 20, 0);
  assert.equal(L.plannedReminders(d, r, now, 3).length, 3);
  d.journal["2026-11-23"] = { date: "2026-11-23", mood: 3, energy: null, text: "" };
  const p = L.plannedReminders(d, r, now, 3);
  assert.equal(p.length, 2);
  assert.equal(p[0].day, "2026-11-24");
  assert.ok(!L.isDayFilled(d, "2026-11-23", "mood_note"));
  assert.equal(L.plannedReminders(d, r, new Date(2026, 10, 24, 22, 0), 1).length, 0);
  assert.equal(L.plannedReminders(d, { ...r, enabled: false }, now).length, 0);
  assert.deepEqual(L.parseReminderSettings({ reminder_enabled: "1", reminder_time: "20:30", reminder_repeat: "45" }), { ...L.DEFAULT_REMINDER, enabled: true, time: "20:30" });
});
console.log(`${passed} groupes au total (avec rappels)`);

t("rappel du matin", () => {
  const m = { ...L.DEFAULT_MORNING, enabled: true };
  const d = empty();
  const now = new Date(2026, 10, 23, 7, 0);
  assert.equal(L.plannedMorning(d, m, now, 2).length, 2);
  assert.match(L.morningMessage(d, "2026-11-23", m).body, /check-in/);
  d.rules = [{ id: "r", title: "Travail profond", start: "09:00", end: "11:00", habitId: null, type: "weekdays", days: [], from: "2026-11-01" }];
  assert.match(L.morningMessage(d, "2026-11-24", m).body, /1er créneau à 09:00 Travail profond/);
  d.sleep["2026-11-23"] = { date: "2026-11-23", bed: "23:00", wake: "07:00", quality: 3, awakenings: null };
  // Lot 8 : « Nuit et énergie » demande aussi l'énergie.
  assert.ok(!L.isMorningDone(d, "2026-11-23", m));
  d.morning["2026-11-23"] = { date: "2026-11-23", mood: null, energy: 2, note: "", answers: {}, priorityKept: null };
  assert.ok(L.isMorningDone(d, "2026-11-23", m));
  assert.equal(L.plannedMorning(d, m, now, 2)[0].day, "2026-11-24");
  assert.deepEqual(L.parseMorningSettings({ morning_enabled: "1", morning_sticky: "0" }), { ...L.DEFAULT_MORNING, enabled: true, sticky: false });
});
console.log(`${passed} groupes au total (avec matin)`);

t("pistes de l'analyse", () => {
  const d = empty();
  d.habits = [{ id: "m", name: "Méditation", perWeek: 7 }];
  const today = "2026-11-23";
  for (let i = 1; i <= 20; i++) {
    const k = L.addDays(today, -i);
    const bad = i % 4 === 0;
    d.journal[k] = { date: k, mood: bad ? 0 : 4, energy: bad ? 0 : 3, text: bad ? "#sommeil" : "#famille" };
    d.sleep[k] = { date: k, bed: bad ? "01:30" : "23:00", wake: "07:00", quality: null, awakenings: null };
    if (!bad) d.checks[k] = ["m"];
  }
  const tips = L.insightTips(L.computeInsights(d, today)!, d);
  assert.ok(tips.length >= 3 && tips.length <= 5);
  assert.match(tips[0], /Méditation|nuit|dors/);
  assert.ok(tips.some((t) => /5 h 30.*8 h/.test(t)));
  assert.deepEqual(L.insightReadiness(d, today), { noted: 20, bad: 5, good: 15 });
});
console.log(`${passed} groupes au total (avec pistes)`);

t("routine du matin configurable", () => {
  // Ancien réglage repris, puis nouveau format.
  assert.deepEqual(L.parseMorningSettings({ morning_criteria: "sleep_plan" }).routine, [L.CHECKIN_STEP]);
  assert.deepEqual(L.parseMorningSettings({}).routine, [L.CHECKIN_STEP]);
  const m = { ...L.DEFAULT_MORNING, enabled: true, routine: [L.CHECKIN_STEP, L.habitStep("h"), L.habitStep("gone")] };
  const back = L.parseMorningSettings(L.serializeMorningSettings(m));
  assert.deepEqual(back, m);
  assert.deepEqual(L.parseMorningSettings({ morning_steps: "pas du json" }).routine, [L.CHECKIN_STEP]);

  const d = empty();
  const day = "2026-11-24";
  d.habits = [{ id: "h", name: "Étirements", perWeek: 7 }];
  // "gone" n'existe pas : ignorée.
  assert.equal(L.morningChecklist(d, day, m).length, 2);
  assert.equal(L.isMorningDone(d, day, m), false);
  d.sleep[day] = { date: day, bed: "23:00", wake: "07:00", quality: 3, awakenings: 0 };
  d.morning[day] = { date: day, mood: 3, energy: null, note: "" };
  assert.equal(L.isMorningDone(d, day, m), false);
  assert.match(L.morningMessage(d, day, m).body, /étirements/);
  d.checks[day] = ["h"];
  assert.equal(L.isMorningDone(d, day, m), true);
  // Aucune étape : rien à rappeler.
  assert.equal(L.isMorningDone(empty(), day, { ...m, routine: [] }), true);
  // Pas de rappel programmé pour un matin déjà fait.
  assert.equal(L.plannedMorning(d, { ...m, time: "08:00" }, new Date(2026, 10, 24, 6, 0), 1).length, 0);
});

console.log(`${passed} groupes au total (avec matin)`);

t("étiquettes suggérées", () => {
  const d = empty();
  d.journal["2026-11-20"] = { date: "2026-11-20", mood: 2, energy: null, text: "Long #Travail puis #lecture" };
  d.journal["2026-11-21"] = { date: "2026-11-21", mood: 2, energy: null, text: "#travail encore" };
  d.morning["2026-11-21"] = { date: "2026-11-21", mood: 2, energy: null, note: "#lecture au réveil #yoga" };
  const s = L.suggestTags(d);
  assert.deepEqual(s.slice(0, 3), ["lecture", "travail", "yoga"]);
  assert.equal(s.filter((x) => L.fold(x) === "travail").length, 1); // pas de doublon avec la base
  d.journal["2026-11-22"] = { date: "2026-11-22", mood: 2, energy: null, text: "#reunions sans accent" };
  assert.equal(L.suggestTags(d).filter((x) => L.fold(x) === "reunions").length, 1); // accents ignorés
  assert.ok(s.includes("stress"));
  assert.equal(L.toggleTag("", "stress"), "#stress");
  assert.equal(L.toggleTag("Journée longue ", "stress"), "Journée longue #stress");
  assert.equal(L.toggleTag("Journée #stress longue", "stress"), "Journée longue");
  assert.equal(L.toggleTag("#stressé mais ok", "stress"), "#stressé mais ok #stress"); // autre mot : ajoutée
  assert.equal(L.toggleTag("Beaucoup de #Réunions", "réunions"), "Beaucoup de");
});
console.log(`${passed} groupes au total (avec étiquettes)`);

t("notes rapides", () => {
  const d = empty();
  d.notes["2026-11-24"] = [{ id: "n", date: "2026-11-24", time: "14:30", text: "Réunion tendue #stress" }];
  assert.equal(L.suggestTags(d)[0], "stress");
  const r = L.search(d, "tendue");
  assert.equal(r.length, 1);
  assert.equal(r[0].hits[0].label, "14:30");
});

t("champ d'heure : décalage et saisie", () => {
  assert.equal(L.shiftTime("23:30", 60), "00:30");
  assert.deepEqual(L.splitTime("09:58"), [10, 0]);
  assert.deepEqual(L.splitTime(""), [0, 0]); // valeur manquante
  // Saisie au clavier
  assert.equal(L.normalizeTime("2330"), "23:30");
  assert.equal(L.isValidTime(L.normalizeTime("2575")), false);
});

t("créneau en cours / ensuite", () => {
  const s = (id: string, start: string, end: string, done = false) => ({ id, date: "2026-11-25", start, end, title: id, habitId: null, ruleId: null, done, note: "" });
  const slots = [s("b", "14:00", "15:00"), s("a", "09:00", "11:00"), s("c", "16:00", "17:00", true)];
  assert.deepEqual(L.currentOrNext(slots, "10:00"), { slot: slots[1], current: true });
  assert.deepEqual(L.currentOrNext(slots, "11:00"), { slot: slots[0], current: false }); // fin exclue
  assert.equal(L.currentOrNext(slots, "16:30"), null); // le seul restant est déjà fait
  assert.equal(L.currentOrNext([], "10:00"), null);
});

t("jour noté dans le journal", () => {
  const d = empty();
  assert.equal(L.isDayNoted(d, "2026-11-25"), false);
  d.notes["2026-11-25"] = [{ id: "n", date: "2026-11-25", time: "10:00", text: "x" }];
  assert.equal(L.isDayNoted(d, "2026-11-25"), true);
  d.morning["2026-11-24"] = { date: "2026-11-24", mood: null, energy: null, note: "" };
  assert.equal(L.isDayNoted(d, "2026-11-24"), false); // entrée vide
  d.morning["2026-11-24"].mood = 2;
  assert.equal(L.isDayNoted(d, "2026-11-24"), true);
});

t("données extrêmes", () => {
  const d = empty();
  const long = "x".repeat(5000) + " #" + "é".repeat(200);
  d.habits = Array.from({ length: 60 }, (_, i) => ({ id: `h${i}`, name: `Habitude ${i} ${"très longue ".repeat(5)}`, perWeek: 7 }));
  for (const k of L.range("2025-11-26", "2026-11-25")) {
    d.journal[k] = { date: k, mood: (k.charCodeAt(9) % 5) as L.Mood, energy: 2, text: long };
    d.morning[k] = { date: k, mood: 3, energy: 1, note: "#fatigue" };
    d.notes[k] = Array.from({ length: 30 }, (_, i) => ({ id: `${k}-${i}`, date: k, time: "12:00", text: `#tag${i % 40}` }));
  }
  const tags = L.suggestTags(d);
  assert.ok(tags.length >= 40);
  assert.equal(new Set(tags.map(L.fold)).size, tags.length);
  assert.ok(L.morningChecklist(d, "2026-11-25", { routine: [L.CHECKIN_STEP, ...d.habits.map((h) => L.habitStep(h.id))] }).length === 61);
  assert.ok(L.search(d, "tag1").length > 0);
  assert.equal(L.toggleTag(long, "fatigue").endsWith("#fatigue"), true);
});

console.log(`${passed} groupes au total`);

t("sommeil", () => {
  assert.equal(L.sleepMinutes("23:30", "07:00"), 450);
  assert.equal(L.sleepMinutes("00:30", "07:00"), 390);
  assert.equal(L.formatDuration(450), "7 h 30");
  assert.equal(L.formatDuration(420), "7 h");
  assert.equal(L.bedtimeOffset("23:00"), -60);
  assert.equal(L.bedtimeSpread([{ bed: "23:00" }, { bed: "23:00" }, { bed: "23:00" }] as never), 0);
  const d = empty();
  const today = "2026-11-23";
  for (let i = 1; i <= 20; i++) {
    const k = L.addDays(today, -i);
    const bad = i % 4 === 0;
    d.journal[k] = { date: k, mood: bad ? 0 : 4, energy: null, text: "" };
    d.sleep[k] = { date: k, bed: bad ? "01:30" : "23:00", wake: "07:00", quality: bad ? 1 : 3, awakenings: null };
  }
  const s = L.computeInsights(d, today)!.sleep!;
  assert.equal(s.badMinutes, 330);
  assert.equal(s.goodMinutes, 480);
  assert.equal(s.shortNightBadRate, 100);
  assert.equal(s.normalNightBadRate, 0);
});
console.log(`${passed} groupes au total (avec sommeil)`);

t("rappel du soir", () => {
  const r = { ...L.DEFAULT_REMINDER, enabled: true };
  assert.deepEqual(L.reminderTimes(r), ["21:00"]);
  assert.deepEqual(L.reminderTimes({ ...r, repeat: 60, until: "23:00" }), ["21:00", "22:00", "23:00"]);
  assert.deepEqual(L.reminderTimes({ ...r, repeat: 30, until: "22:00" }), ["21:00", "21:30", "22:00"]);
  const d = empty();
  const now = new Date(2026, 10, 23, 20, 0);
  assert.equal(L.plannedReminders(d, r, now, 3).length, 3);
  d.journal["2026-11-23"] = { date: "2026-11-23", mood: 3, energy: null, text: "" };
  const p = L.plannedReminders(d, r, now, 3);
  assert.equal(p.length, 2);
  assert.equal(p[0].day, "2026-11-24");
  assert.ok(!L.isDayFilled(d, "2026-11-23", "mood_note"));
  assert.equal(L.plannedReminders(d, r, new Date(2026, 10, 24, 22, 0), 1).length, 0);
  assert.equal(L.plannedReminders(d, { ...r, enabled: false }, now).length, 0);
  assert.deepEqual(L.parseReminderSettings({ reminder_enabled: "1", reminder_time: "20:30", reminder_repeat: "45" }), { ...L.DEFAULT_REMINDER, enabled: true, time: "20:30" });
});
console.log(`${passed} groupes au total (avec rappels)`);

t("rappel du matin", () => {
  const m = { ...L.DEFAULT_MORNING, enabled: true };
  const d = empty();
  const now = new Date(2026, 10, 23, 7, 0);
  assert.equal(L.plannedMorning(d, m, now, 2).length, 2);
  assert.match(L.morningMessage(d, "2026-11-23", m).body, /check-in/);
  d.rules = [{ id: "r", title: "Travail profond", start: "09:00", end: "11:00", habitId: null, type: "weekdays", days: [], from: "2026-11-01" }];
  assert.match(L.morningMessage(d, "2026-11-24", m).body, /1er créneau à 09:00 Travail profond/);
  d.sleep["2026-11-23"] = { date: "2026-11-23", bed: "23:00", wake: "07:00", quality: 3, awakenings: null };
  // Lot 8 : « Nuit et énergie » demande aussi l'énergie.
  assert.ok(!L.isMorningDone(d, "2026-11-23", m));
  d.morning["2026-11-23"] = { date: "2026-11-23", mood: null, energy: 2, note: "", answers: {}, priorityKept: null };
  assert.ok(L.isMorningDone(d, "2026-11-23", m));
  assert.equal(L.plannedMorning(d, m, now, 2)[0].day, "2026-11-24");
  assert.deepEqual(L.parseMorningSettings({ morning_enabled: "1", morning_sticky: "0" }), { ...L.DEFAULT_MORNING, enabled: true, sticky: false });
});
console.log(`${passed} groupes au total (avec matin)`);

t("pistes de l'analyse", () => {
  const d = empty();
  d.habits = [{ id: "m", name: "Méditation", perWeek: 7 }];
  const today = "2026-11-23";
  for (let i = 1; i <= 20; i++) {
    const k = L.addDays(today, -i);
    const bad = i % 4 === 0;
    d.journal[k] = { date: k, mood: bad ? 0 : 4, energy: bad ? 0 : 3, text: bad ? "#sommeil" : "#famille" };
    d.sleep[k] = { date: k, bed: bad ? "01:30" : "23:00", wake: "07:00", quality: null, awakenings: null };
    if (!bad) d.checks[k] = ["m"];
  }
  const tips = L.insightTips(L.computeInsights(d, today)!, d);
  assert.ok(tips.length >= 3 && tips.length <= 5);
  assert.match(tips[0], /Méditation|nuit|dors/);
  assert.ok(tips.some((t) => /5 h 30.*8 h/.test(t)));
  assert.deepEqual(L.insightReadiness(d, today), { noted: 20, bad: 5, good: 15 });
});
console.log(`${passed} groupes au total (avec pistes)`);

t("routine du matin configurable", () => {
  // Ancien réglage repris, puis nouveau format.
  assert.deepEqual(L.parseMorningSettings({ morning_criteria: "sleep_plan" }).routine, [L.CHECKIN_STEP]);
  assert.deepEqual(L.parseMorningSettings({}).routine, [L.CHECKIN_STEP]);
  const m = { ...L.DEFAULT_MORNING, enabled: true, routine: [L.CHECKIN_STEP, L.habitStep("h"), L.habitStep("gone")] };
  const back = L.parseMorningSettings(L.serializeMorningSettings(m));
  assert.deepEqual(back, m);
  assert.deepEqual(L.parseMorningSettings({ morning_steps: "pas du json" }).routine, [L.CHECKIN_STEP]);

  const d = empty();
  const day = "2026-11-24";
  d.habits = [{ id: "h", name: "Étirements", perWeek: 7 }];
  // "gone" n'existe pas : ignorée.
  assert.equal(L.morningChecklist(d, day, m).length, 2);
  assert.equal(L.isMorningDone(d, day, m), false);
  d.sleep[day] = { date: day, bed: "23:00", wake: "07:00", quality: 3, awakenings: 0 };
  d.morning[day] = { date: day, mood: 3, energy: null, note: "" };
  assert.equal(L.isMorningDone(d, day, m), false);
  assert.match(L.morningMessage(d, day, m).body, /étirements/);
  d.checks[day] = ["h"];
  assert.equal(L.isMorningDone(d, day, m), true);
  // Aucune étape : rien à rappeler.
  assert.equal(L.isMorningDone(empty(), day, { ...m, routine: [] }), true);
  // Pas de rappel programmé pour un matin déjà fait.
  assert.equal(L.plannedMorning(d, { ...m, time: "08:00" }, new Date(2026, 10, 24, 6, 0), 1).length, 0);
});

console.log(`${passed} groupes au total (avec matin)`);

t("étiquettes suggérées", () => {
  const d = empty();
  d.journal["2026-11-20"] = { date: "2026-11-20", mood: 2, energy: null, text: "Long #Travail puis #lecture" };
  d.journal["2026-11-21"] = { date: "2026-11-21", mood: 2, energy: null, text: "#travail encore" };
  d.morning["2026-11-21"] = { date: "2026-11-21", mood: 2, energy: null, note: "#lecture au réveil #yoga" };
  const s = L.suggestTags(d);
  assert.deepEqual(s.slice(0, 3), ["lecture", "travail", "yoga"]);
  assert.equal(s.filter((x) => L.fold(x) === "travail").length, 1); // pas de doublon avec la base
  d.journal["2026-11-22"] = { date: "2026-11-22", mood: 2, energy: null, text: "#reunions sans accent" };
  assert.equal(L.suggestTags(d).filter((x) => L.fold(x) === "reunions").length, 1); // accents ignorés
  assert.ok(s.includes("stress"));
  assert.equal(L.toggleTag("", "stress"), "#stress");
  assert.equal(L.toggleTag("Journée longue ", "stress"), "Journée longue #stress");
  assert.equal(L.toggleTag("Journée #stress longue", "stress"), "Journée longue");
  assert.equal(L.toggleTag("#stressé mais ok", "stress"), "#stressé mais ok #stress"); // autre mot : ajoutée
  assert.equal(L.toggleTag("Beaucoup de #Réunions", "réunions"), "Beaucoup de");
});
console.log(`${passed} groupes au total (avec étiquettes)`);

t("notes rapides", () => {
  const d = empty();
  d.notes["2026-11-24"] = [{ id: "n", date: "2026-11-24", time: "14:30", text: "Réunion tendue #stress" }];
  assert.equal(L.suggestTags(d)[0], "stress");
  const r = L.search(d, "tendue");
  assert.equal(r.length, 1);
  assert.equal(r[0].hits[0].label, "14:30");
});

t("champ d'heure : décalage et saisie", () => {
  assert.equal(L.shiftTime("23:30", 60), "00:30");
  assert.deepEqual(L.splitTime("09:58"), [10, 0]);
  assert.deepEqual(L.splitTime(""), [0, 0]); // valeur manquante
  // Saisie au clavier
  assert.equal(L.normalizeTime("2330"), "23:30");
  assert.equal(L.isValidTime(L.normalizeTime("2575")), false);
});

t("créneau en cours / ensuite", () => {
  const s = (id: string, start: string, end: string, done = false) => ({ id, date: "2026-11-25", start, end, title: id, habitId: null, ruleId: null, done, note: "" });
  const slots = [s("b", "14:00", "15:00"), s("a", "09:00", "11:00"), s("c", "16:00", "17:00", true)];
  assert.deepEqual(L.currentOrNext(slots, "10:00"), { slot: slots[1], current: true });
  assert.deepEqual(L.currentOrNext(slots, "11:00"), { slot: slots[0], current: false }); // fin exclue
  assert.equal(L.currentOrNext(slots, "16:30"), null); // le seul restant est déjà fait
  assert.equal(L.currentOrNext([], "10:00"), null);
});

t("jour noté dans le journal", () => {
  const d = empty();
  assert.equal(L.isDayNoted(d, "2026-11-25"), false);
  d.notes["2026-11-25"] = [{ id: "n", date: "2026-11-25", time: "10:00", text: "x" }];
  assert.equal(L.isDayNoted(d, "2026-11-25"), true);
  d.morning["2026-11-24"] = { date: "2026-11-24", mood: null, energy: null, note: "" };
  assert.equal(L.isDayNoted(d, "2026-11-24"), false); // entrée vide
  d.morning["2026-11-24"].mood = 2;
  assert.equal(L.isDayNoted(d, "2026-11-24"), true);
});

t("données extrêmes", () => {
  const d = empty();
  const long = "x".repeat(5000) + " #" + "é".repeat(200);
  d.habits = Array.from({ length: 60 }, (_, i) => ({ id: `h${i}`, name: `Habitude ${i} ${"très longue ".repeat(5)}`, perWeek: 7 }));
  for (const k of L.range("2025-11-26", "2026-11-25")) {
    d.journal[k] = { date: k, mood: (k.charCodeAt(9) % 5) as L.Mood, energy: 2, text: long };
    d.morning[k] = { date: k, mood: 3, energy: 1, note: "#fatigue" };
    d.notes[k] = Array.from({ length: 30 }, (_, i) => ({ id: `${k}-${i}`, date: k, time: "12:00", text: `#tag${i % 40}` }));
  }
  const tags = L.suggestTags(d);
  assert.ok(tags.length >= 40);
  assert.equal(new Set(tags.map(L.fold)).size, tags.length);
  assert.ok(L.morningChecklist(d, "2026-11-25", { routine: [L.CHECKIN_STEP, ...d.habits.map((h) => L.habitStep(h.id))] }).length === 61);
  assert.ok(L.search(d, "tag1").length > 0);
  assert.equal(L.toggleTag(long, "fatigue").endsWith("#fatigue"), true);
});

t("chrono de repos : temps restant calculé depuis l'heure de fin, +15 s, passer", () => {
  const t0 = 1_000_000;
  let c = L.startCountdown(t0, 90);
  assert.equal(L.remainingSec(c, t0), 90);
  assert.equal(L.formatClock(L.remainingSec(c, t0)), "1:30");
  assert.equal(L.remainingSec(c, t0 + 400), 90); // arrondi au-dessus : 89,6 s → 90
  assert.equal(L.remainingSec(c, t0 - 120_000), 90); // heure pas encore rafraîchie : jamais plus que le total
  assert.equal(L.remainingSec(c, t0 + 43_000), 47);
  assert.equal(L.formatClock(47), "0:47");
  assert.ok(Math.abs(L.countdownProgress(c, t0 + 45_000) - 0.5) < 1e-9);
  // +15 s : ajouté au restant, et à la durée totale (l'avancement ne recule pas brutalement)
  c = L.addSeconds(c, t0 + 43_000, 15);
  assert.equal(L.remainingSec(c, t0 + 43_000), 62);
  assert.equal(c.totalMs, 105_000);
  assert.deepEqual(L.countdownAlarm(c, t0 + 43_000), new Date(t0 + 105_000)); // la notification suit
  // fini : 0, jamais négatif ; plus de notification à programmer
  assert.equal(L.remainingSec(c, t0 + 200_000), 0);
  assert.ok(L.isFinished(c, t0 + 105_000));
  assert.equal(L.countdownAlarm(c, t0 + 105_000), null);
  // +15 s après la fin : repart pour 15 s à partir de maintenant
  const late = L.addSeconds(c, t0 + 200_000, 15);
  assert.equal(L.remainingSec(late, t0 + 200_000), 15);
  assert.ok(L.countdownProgress(late, t0 + 200_000) < 1);
  // « Passer » = la série suivante, sans attendre : rien à programmer pour un chrono à 0
  assert.equal(L.countdownAlarm(L.startCountdown(t0, 0), t0), null);
});

t("repos : fin vue en direct ou constatée au retour (« Repos terminé »)", () => {
  const t0 = 2_000_000;
  const c = L.startCountdown(t0, 90);
  // Écran affiché, appli ouverte, fin constatée au tic suivant : retour à la série comme avant.
  assert.equal(L.restEndSeenLive(c, t0 + 90_250, true), true);
  // Retour d'un autre écran ou de l'arrière-plan après la fin : pas vu en direct → « Repos terminé ».
  assert.equal(L.restEndSeenLive(c, t0 + 90_000 + L.LIVE_END_MS, true), false);
  assert.equal(L.restEndSeenLive(c, t0 + 400_000, true), false);
  // Écran caché (autre onglet) ou appli en arrière-plan : jamais vu en direct, même pile à l'heure.
  assert.equal(L.restEndSeenLive(c, t0 + 90_250, false), false);
});

t("chrono : reprise après arrière-plan, pause et reprise (méditation)", () => {
  const t0 = 5_000_000;
  const c = L.startCountdown(t0, 600);
  // L'appli dort 3 min 20 en arrière-plan : aucun tic reçu, le temps restant est quand même juste.
  assert.equal(L.remainingSec(c, t0 + 200_000), 400);
  assert.equal(L.formatLongClock(400), "06:40");
  assert.equal(L.elapsedMs(c, t0 + 200_000), 200_000);
  // Pause : le temps se fige, même longtemps ; pas de notification en pause.
  const p = L.pauseCountdown(c, t0 + 200_000);
  assert.ok(L.isPaused(p));
  assert.equal(L.remainingSec(p, t0 + 900_000), 400);
  assert.equal(L.countdownAlarm(p, t0 + 900_000), null);
  assert.equal(L.pauseCountdown(p, t0 + 950_000), p); // deux pauses de suite : sans effet
  // Reprise : repart du temps figé ; la fin est reprogrammée.
  const r = L.resumeCountdown(p, t0 + 900_000);
  assert.equal(L.remainingSec(r, t0 + 900_000), 400);
  assert.deepEqual(L.countdownAlarm(r, t0 + 900_000), new Date(t0 + 1_300_000));
  assert.equal(L.elapsedMs(r, t0 + 1_000_000), 300_000); // la pause ne compte pas dans la durée faite
  assert.equal(L.resumeCountdown(r, t0), r);
  // +15 s en pause : ajouté au temps figé
  assert.equal(L.remainingSec(L.addSeconds(p, t0, 15), t0 + 999_999), 415);
  // Inspire / Expire, 4 s chacun
  assert.deepEqual([0, 3999, 4000, 7999, 8000].map(L.breathPhase), ["Inspire", "Inspire", "Expire", "Expire", "Inspire"]);
  assert.equal(L.formatSeconds(45), "45 s");
  assert.equal(L.formatSeconds(90), "1 min 30");
  assert.equal(L.formatSeconds(120), "2 min");
});

const workout = (): import("../src/logic").Program => ({
  id: "p",
  name: "Haut du corps",
  exercises: [
    { id: "e1", name: "Pompes", kind: "reps", sets: 4, target: 15, restSec: 90, measureTypeId: "tp" },
    { id: "e2", name: "Gainage", kind: "duree", sets: 3, target: 45, restSec: 45, measureTypeId: "tg" },
    { id: "e3", name: "Tractions", kind: "reps", sets: 3, target: 8, restSec: 120, measureTypeId: "tt" },
  ],
});

t("séance : position, repos, « Ensuite », reprise d'après les séries déjà notées", () => {
  const p = workout();
  assert.equal(L.totalSets(p), 10);
  assert.deepEqual(L.sessionPosition(p, [0, 0, 0], null), { ex: 0, set: 0 });
  assert.deepEqual(L.sessionPosition(p, [3, 0, 0], null), { ex: 0, set: 3 });
  assert.deepEqual(L.sessionPosition(p, [4, 0, 0], null), { ex: 1, set: 0 });
  assert.deepEqual(L.sessionPosition(p, [4, 3, 2], null), { ex: 2, set: 2 });
  assert.equal(L.sessionPosition(p, [4, 3, 3], null), null);
  assert.equal(L.sessionPosition({ ...p, exercises: [] }, [], null), null);
  assert.equal(L.exerciseSummary(p.exercises[0]), "4 × 15");
  assert.equal(L.exerciseSummary(p.exercises[1]), "3 × 45 s");
  assert.equal(L.restAfter(p, [3, 0, 0], 0), 90); // repos propre à l'exercice, même avant le suivant
  assert.equal(L.restAfter(p, [4, 0, 0], 1), 45);
  assert.equal(L.restAfter(p, [4, 3, 2], 2), 0); // toute dernière série : pas de repos
  assert.equal(L.restAfter(p, [3, 3, 3], 0), 0); // même faite dans un autre ordre
  const m = (typeId: string, slotId: string | null) => ({ id: typeId + slotId, date: "2026-12-04", typeId, value: 10, time: "18:00", slotId });
  const measures = [m("tp", "s1"), m("tp", "s1"), m("tp", "s2"), m("autre", "s1"), m("tp", null)];
  assert.equal(L.setsDoneForSlot(p, measures, "s1"), 2); // seulement ce bloc et les exercices du programme
  assert.equal(L.setsDoneForSlot(p, Array.from({ length: 15 }, () => m("tp", "s1")), "s1"), 4); // jamais au-delà de l'exercice
  // Lots 41 et 58b : la série à annuler ou corriger est la dernière notée, quel que soit l'ordre des exercices.
  assert.equal(L.lastNotedExercise(p, [m("tp", "s1"), m("tg", "s1")], "s1"), 1);
  assert.equal(L.lastNotedExercise(p, [m("tt", "s1"), m("tp", "s1")], "s1"), 0);
  assert.equal(L.lastNotedExercise(p, [m("tg", "s1"), m("autre", "s1"), m("tp", "s2")], "s1"), 1);
  assert.equal(L.lastNotedExercise(p, [m("tp", "s2")], "s1"), null);
  // À cheval sur minuit : 00:01 vient après 23:58, même rangé avant.
  const at = (typeId: string, time: string) => ({ ...m(typeId, "s1"), time });
  assert.equal(L.lastNotedExercise(p, [at("tg", "00:01"), at("tp", "23:40"), at("tp", "23:58")], "s1"), 1);
  assert.equal(L.lastNotedExercise(p, [at("tp", "07:10"), at("tg", "18:00")], "s1"), 1);
  assert.ok(L.opensSession({ kind: "seance", programId: "p" }));
  assert.ok(!L.opensSession({ kind: "seance", programId: null }));
  // Aperçu de la séance (fiche du bloc, liste pendant la séance).
  const st = (counts: number[], current: number | null) => L.sessionProgress(p, counts, current).map((x) => `${x.state}:${x.done}`).join(" ");
  assert.equal(st([0, 0, 0], null), "à venir:0 à venir:0 à venir:0"); // pas commencée : aucun « en cours »
  assert.equal(st([1, 0, 0], 2), "à venir:1 à venir:0 en cours:0"); // laissé à 1 sur 4
  assert.equal(st([4, 3, 2], 2), "fait:4 fait:3 en cours:2");
  assert.equal(st([4, 3, 3], null), "fait:4 fait:3 fait:3");
  assert.deepEqual(L.sessionProgress({ ...p, exercises: [] }, [], null), []);
  assert.equal(L.restLabel(p.exercises[0]), "repos 1 min 30");
  assert.equal(L.restLabel({ restSec: 0, sets: 3, kind: "reps" }), "");
  assert.equal(L.restLabel({ restSec: 60, sets: 1, kind: "intervalles" }), "");
  assert.ok(!L.opensSession({ kind: "tache", programId: "p" }));
});

t("lot 58b : changer d'exercice, revenir au premier pas fini, même exercice deux fois, séance modifiée en route", () => {
  const p = workout();
  const [push, core, pull] = p.exercises;
  // Banc pris après 1 série sur 4 : on passe aux tractions, puis Aube ramène aux pompes.
  assert.deepEqual(L.sessionPosition(p, [1, 0, 0], pull), { ex: 2, set: 0 });
  assert.deepEqual(L.openExercisesAfter(p, [1, 0, 0], 2), [0, 1]); // « Ensuite » annonce les pompes
  assert.deepEqual(L.sessionPosition(p, [1, 0, 3], pull), { ex: 0, set: 1 });
  assert.deepEqual(L.sessionPosition(p, [1, 0, 1], push), { ex: 0, set: 1 }); // y revenir avant la fin
  assert.deepEqual(L.openExercisesAfter(p, [4, 3, 1], 2), []);
  // Appli fermée entre les deux : reprise sur l'exercice de la dernière série notée, s'il n'est pas fini.
  const m = (typeId: string) => ({ id: typeId, date: "2026-12-27", typeId, value: 8, time: "18:00", slotId: "s" });
  const reopen = (types: string[]) => {
    const measures = types.map(m);
    const last = L.lastNotedExercise(p, measures, "s");
    return L.sessionPosition(p, L.setsByExercise(p, measures, "s"), last === null ? null : p.exercises[last]);
  };
  assert.deepEqual(reopen(["tp", "tt"]), { ex: 2, set: 1 });
  assert.deepEqual(reopen(["tp", "tt", "tt", "tt"]), { ex: 0, set: 1 });
  assert.deepEqual(reopen([]), { ex: 0, set: 0 });
  // Le même exercice deux fois se remplit dans l'ordre, même si le second est touché ; fini, retour au premier pas fini.
  const twice = { ...p, exercises: [core, push, { ...pull, sets: 2 }, { ...push, id: "e4", sets: 2 }] };
  const noted = (n: number) => L.setsByExercise(twice, Array.from({ length: n }, () => m("tp")), "s");
  assert.deepEqual([noted(3), noted(5), noted(9)], [[0, 3, 0, 0], [0, 4, 0, 1], [0, 4, 0, 2]]);
  assert.deepEqual(L.sessionPosition(twice, noted(3), twice.exercises[3]), { ex: 1, set: 3 });
  assert.deepEqual(L.sessionPosition(twice, noted(4), push), { ex: 0, set: 0 });
  assert.deepEqual(L.sessionPosition(twice, noted(5), twice.exercises[3]), { ex: 3, set: 1 });
  // Séance modifiée en route : nouvelle copie, donc nouveaux identifiants ; l'exercice est retrouvé par son type, sinon le premier pas fini.
  const copy = { ...p, exercises: [pull, push].map((e) => ({ ...e, id: `n${e.id}` })) };
  assert.deepEqual(L.sessionPosition(copy, [0, 1], push), { ex: 1, set: 1 });
  assert.deepEqual(L.sessionPosition(copy, [0, 1], core), { ex: 0, set: 0 }); // retiré
  assert.equal(L.setsDoneForSlot(copy, [m("tg"), m("tp")], "s"), 1); // ses séries ne comptent plus dans la séance
  assert.equal(L.shareLabel([4, 3, 3], [4, 0, 1]), "1 sur 3");
  assert.equal(L.shareLabel([4, 3, 3], [1, 0, 0]), "0 sur 3");
  assert.equal(L.shareLabel([4, 3, 3], [4, 3, 3]), "");
});

t("saisie d'un programme : durées tapées, erreurs simples, aller-retour", () => {
  for (const [txt, sec] of [["90", 90], ["1:30", 90], ["0:45", 45], ["45 s", 45], ["2 min", 120], ["1 min 30", 90], ["1min30s", 90], [" 0 ", 0]] as const)
    assert.equal(L.parseDuration(txt), sec, txt);
  for (const txt of ["", "abc", "1:75", "-5", "1,5 min", "1 min 75"]) assert.equal(L.parseDuration(txt), null, txt);
  assert.equal(L.parseCount("4", 1, 20), 4);
  assert.equal(L.parseCount("0", 1, 20), null);
  assert.equal(L.parseCount("21", 1, 20), null);
  assert.equal(L.parseCount("2.5", 1, 20), null);
  const ok = L.checkProgramDraft({
    name: " Haut ",
    exercises: [
      { ...L.NEW_EXERCISE, name: " Pompes ", kind: "reps", sets: "4", target: "15", rest: "1:30" },
      { ...L.NEW_EXERCISE, name: "Gainage", kind: "duree", sets: "3", target: "0:45", rest: "" },
    ],
  });
  assert.deepEqual(ok, {
    ok: true,
    value: {
      name: "Haut",
      exercises: [
        { name: "Pompes", kind: "reps", sets: 4, target: 15, restSec: 90, load: null, note: "", intervals: null },
        { name: "Gainage", kind: "duree", sets: 3, target: 45, restSec: 0, load: null, note: "", intervals: null },
      ],
    },
  });
  const err = (d: Partial<L.ProgramDraft>, ex: Partial<L.ExerciseDraft> = {}) => {
    const r = L.checkProgramDraft({ name: "P", exercises: [{ ...L.NEW_EXERCISE, name: "A", ...ex }], ...d });
    return r.ok ? "" : r.error;
  };
  assert.equal(err({ name: " " }), "Donne un nom à la séance.");
  assert.equal(err({ exercises: [] }), "Ajoute au moins un exercice.");
  assert.equal(err({}, { name: "" }), "Exercice 1 : donne-lui un nom.");
  assert.equal(err({}, { sets: "0" }), "Exercice 1 : nombre de séries entre 1 et 20.");
  assert.equal(err({}, { target: "x" }), "Exercice 1 : nombre de répétitions invalide.");
  assert.equal(err({}, { kind: "duree", target: "0" }), "Exercice 1 : durée par série invalide (ex. 0:45 ou 45).");
  assert.equal(err({}, { rest: "beaucoup" }), "Exercice 1 : temps de repos invalide (ex. 1:30 ou 90).");
  // Programme enregistré → brouillon → vérifié : mêmes valeurs.
  const back = L.checkProgramDraft(L.programToDraft(workout()));
  assert.ok(back.ok);
  if (back.ok) assert.deepEqual(back.value.exercises.map((e) => [e.name, e.sets, e.target, e.restSec]), workout().exercises.map((e) => [e.name, e.sets, e.target, e.restSec]));
});

t("routine : étape minutée (méditation), durées réglées et relues", () => {
  const m = L.parseMorningSettings({ morning_steps: JSON.stringify({ steps: [], habits: ["h1", "h2"], durations: { h1: 10, h2: 0, h3: 5, h4: "x", h5: 181 } }) });
  assert.deepEqual(m.routine, [L.habitStep("h1", { minutes: 10 }), L.habitStep("h2")]); // valeurs abîmées ignorées, h3 hors routine
  assert.deepEqual(L.parseMorningSettings(L.serializeMorningSettings(m)).routine, m.routine);
  const data = empty();
  data.habits = [{ id: "h1", name: "Méditation", perWeek: 7 }, { id: "h2", name: "Étirements", perWeek: 7 }];
  const items = L.morningChecklist(data, "2026-12-04", m);
  assert.deepEqual(items.map((i) => [i.label, i.durationMin]), [["Méditation", 10], ["Étirements", undefined]]);
});

console.log(`${passed} groupes au total`);

t("pluriels en français", () => {
  assert.equal(L.plural(0, "créneau", "créneaux"), "0 créneau");
  assert.equal(L.plural(1, "jour"), "1 jour");
  assert.equal(L.plural(2, "jour"), "2 jours");
  assert.equal(L.plural(12, "créneau", "créneaux"), "12 créneaux");
});

t("jours off et vacances : les règles liées au travail ne créent pas de bloc", () => {
  const base = { start: "09:00", end: "17:00", habitId: null, days: [] as number[], from: "2026-11-01", type: "weekdays" as const };
  const rules = [
    { ...base, id: "w", title: "Bureau", work: true, kind: "tache" as const, reminderMin: 15 },
    { ...base, id: "s", title: "Sport", type: "daily" as const },
  ];
  let n = 0;
  const id = () => `o${n++}`;
  const day = "2026-12-01"; // mardi
  // Jour normal : les deux règles.
  assert.deepEqual(L.missingOccurrences(day, rules, [], () => false, id).map((s) => s.ruleId), ["w", "s"]);
  assert.deepEqual(L.missingOccurrences(day, rules, [], () => false, id, null).map((s) => s.ruleId), ["w", "s"]);
  // Jour off et vacances : seule la règle non liée au travail.
  assert.deepEqual(L.missingOccurrences(day, rules, [], () => false, id, "off").map((s) => s.ruleId), ["s"]);
  assert.deepEqual(L.missingOccurrences(day, rules, [], () => false, id, "vacances").map((s) => s.ruleId), ["s"]);
  // Le week-end, la règle « en semaine » ne s'applique de toute façon pas.
  assert.deepEqual(L.missingOccurrences("2026-12-05", rules, [], () => false, id).map((s) => s.ruleId), ["s"]);
  // Type, rappel et valeurs par défaut recopiés dans le bloc.
  const [w, sp] = L.missingOccurrences(day, rules, [], () => false, id);
  assert.deepEqual([w.kind, w.untimed, w.reminderMin], ["tache", false, 15]);
  assert.deepEqual([sp.kind, sp.untimed, sp.reminderMin], ["tache", false, null]);

  // Créneaux prévus (rappel du matin, semaine) : le jour off est respecté.
  const d = empty();
  d.rules = rules;
  d.daysOff[day] = "vacances";
  assert.deepEqual(L.slotsForDay(d, day).map((s) => s.title), ["Sport"]);
  assert.deepEqual(L.slotsForDay(d, "2026-12-02").map((s) => s.title), ["Bureau", "Sport"]);
  // Un bloc déjà enregistré ce jour-là reste visible (jamais modifié par le calcul).
  d.slots[day] = [{ id: "x", date: day, start: "09:00", end: "17:00", title: "Bureau", habitId: null, ruleId: "w", done: true }];
  assert.deepEqual(L.slotsForDay(d, day).map((s) => s.title), ["Bureau", "Sport"]);
});

t("blocs sans heure : tri, bloc en cours, libellé, rappel du matin et recherche", () => {
  const rule = { id: "r", title: "Réviser TSSR", start: "", end: "", untimed: true, kind: "rdv" as const, habitId: null, type: "daily" as const, days: [] as number[], from: "2026-11-01" };
  const [o] = L.missingOccurrences("2026-12-01", [rule], [], () => false, () => "o");
  assert.deepEqual([o.start, o.end, o.untimed, o.kind], ["", "", true, "rdv"]);
  // Une règle sans heure dont les heures n'ont pas été vidées donne quand même un bloc sans heure.
  const [o2] = L.missingOccurrences("2026-12-01", [{ ...rule, start: "07:00", end: "08:00" }], [], () => false, () => "o");
  assert.deepEqual([o2.start, o2.end], ["", ""]);

  const s = (id: string, start: string, end: string, untimed = false) => ({ id, date: "2026-12-01", start: untimed ? "" : start, end: untimed ? "" : end, title: id, habitId: null, ruleId: null, done: false, untimed });
  const list = [s("b", "10:00", "11:00"), s("j1", "", "", true), s("a", "08:00", "09:00"), s("j2", "", "", true)];
  assert.deepEqual(L.sortSlots(list).map((x) => x.id), ["j1", "j2", "a", "b"]);
  assert.equal(L.currentOrNext(list, "08:30")?.slot.id, "a");
  assert.equal(L.currentOrNext(list, "07:00")?.slot.id, "a"); // le prochain avec une heure, pas un bloc « dans la journée »
  assert.equal(L.currentOrNext([s("j", "", "", true)], "07:00"), null);
  assert.equal(L.slotTimeLabel(list[1]), "Dans la journée");
  assert.equal(L.slotTimeLabel(list[0]), "10:00–11:00");

  const d = empty();
  d.slots["2026-12-01"] = list;
  const m = { ...L.DEFAULT_MORNING, routine: [] };
  assert.match(L.morningMessage(d, "2026-12-01", m).body, /1er créneau à 08:00 a/);
  d.slots["2026-12-01"] = [s("j1", "", "", true)];
  assert.doesNotMatch(L.morningMessage(d, "2026-12-01", m).body, /1er créneau/);
  d.slots["2026-12-01"] = [{ ...s("Courses", "", "", true), note: "Lait" }];
  const hits = L.search(d, "lait")[0].hits;
  assert.equal(hits[0].label, "Journée · Courses");
});

t("Volt : charge de la routine, puis de la journée", () => {
  const item = (key: string, done: boolean, label = key) => ({ key, label, done });
  // Routine aux deux tiers : 66 %, la prochaine étape est proposée.
  let v = L.voltState([item("sleep", true), item("habit-l", true), item("habit-m", false, "Méditation")], [], "07:12");
  assert.deepEqual([v.phase, v.percent], ["routine", 67]);
  assert.equal(v.message, "Encore « Méditation » et la routine est chargée à bloc.");
  assert.equal(v.next?.kind === "step" && v.next.item.key, "habit-m");
  // Plusieurs étapes restantes : libellés d'action pour les étapes connues.
  v = L.voltState([item("sleep", false), item("habit-l", false), item("journal", true)], [], "07:00");
  assert.deepEqual([v.percent, v.message, v.next?.label], [33, "Encore 2 étapes pour charger la routine à bloc.", "Noter la nuit"]);
  assert.equal(L.voltStepLabel(item("journal", false)), "Énergie du matin");
  // Rien de fait : 0 %.
  assert.equal(L.voltState([item("sleep", false)], [], "07:00").percent, 0);

  // Routine faite : Volt suit la journée.
  const s = (id: string, start: string, end: string, done = false, untimed = false) => ({ id, date: "2026-12-03", start: untimed ? "" : start, end: untimed ? "" : end, title: id, habitId: null, ruleId: null, done, untimed });
  const slots = [s("a", "08:00", "09:00", true), s("b", "10:00", "11:00"), s("c", "14:00", "15:00"), s("j", "", "", false, true)];
  v = L.voltState([item("sleep", true)], slots, "10:30");
  assert.deepEqual([v.phase, v.percent, v.message], ["journee", 25, "Routine faite. Blocs faits : 1/4."]);
  assert.equal(v.next?.kind === "slot" && v.next.slot.id, "b"); // le bloc en cours
  assert.equal((L.voltState([], slots, "15:30").next as { slot: { id: string } }).slot.id, "j"); // plus de bloc à heure : un bloc « dans la journée »
  // Sans routine : pas de « Routine faite ».
  assert.equal(L.voltState([], slots, "10:30").message, "Blocs faits : 1/4.");
  // Tout fait.
  v = L.voltState([item("sleep", true)], slots.map((x) => ({ ...x, done: true })), "16:00");
  assert.deepEqual([v.percent, v.message, v.next], [100, "Routine faite. Journée chargée à bloc.", null]);
  // Rien de prévu : proposer d'ajouter un bloc ; charge pleine si la routine est faite.
  v = L.voltState([], [], "09:00");
  assert.deepEqual([v.percent, v.message, v.next?.kind], [0, "Rien de prévu pour l’instant.", "add"]);
  assert.equal(L.voltState([item("sleep", true)], [], "09:00").percent, 100);
  // Les blocs retirés ne comptent pas.
  assert.equal(L.voltState([], [s("x", "08:00", "09:00", true), { ...s("y", "10:00", "11:00"), skipped: true }], "09:30").percent, 100);
});

t("Volt : habitudes comptées dans la charge, journal du soir à 21:00", () => {
  const s = (id: string, start: string, done = false) => ({ id, date: "2026-12-03", start, end: start.replace(/^(\d\d)/, (h) => String(Number(h) + 1).padStart(2, "0")), title: id, habitId: null, ruleId: null, done });
  const slots = [s("a", "08:00", true), s("b", "10:00")];
  // 1 bloc sur 2 + 2 habitudes sur 3 : 3 sur 5 = 60 %.
  let v = L.voltState([], slots, "10:30", { habitsDone: 2, habitsTotal: 3 });
  assert.equal(v.percent, 60);
  assert.equal(v.message, "Blocs faits : 1/2."); // le message parle toujours des blocs
  assert.equal(v.next?.kind === "slot" && v.next.slot.id, "b");
  // Sans habitude : les blocs seuls, comme avant.
  assert.equal(L.voltState([], slots, "10:30", { habitsDone: 0, habitsTotal: 0 }).percent, 50);
  // Habitudes seules (aucun bloc).
  v = L.voltState([], [], "09:00", { habitsDone: 1, habitsTotal: 4 });
  assert.deepEqual([v.percent, v.next?.kind], [25, "add"]);
  // Valeurs incohérentes bornées : jamais plus de 100 %.
  assert.equal(L.voltState([], [s("x", "08:00", true)], "09:00", { habitsDone: 9, habitsTotal: 1 }).percent, 100);
  // À 21:00, journal pas écrit : Volt le propose avant le bloc restant, et même quand tout est fait.
  v = L.voltState([], slots, "21:00", { eveningDue: true });
  assert.deepEqual([v.next?.kind, v.next?.label], ["journal", "Journal du soir"]);
  assert.equal(L.voltState([], slots.map((x) => ({ ...x, done: true })), "21:30", { eveningDue: true }).next?.kind, "journal");
  assert.equal(L.voltState([], [], "21:30", { eveningDue: true }).next?.kind, "journal");
  // La routine du matin pas faite garde la main (le check-in s'impose).
  assert.equal(L.voltState([{ key: "sleep", label: "Nuit notée", done: false }], slots, "21:30", { eveningDue: true }).phase, "routine");
  // Journal dû : aujourd'hui, à partir de 21:00, pas encore écrit.
  assert.equal(L.isEveningDue("2026-12-03", "2026-12-03", "20:59", false), false);
  assert.equal(L.isEveningDue("2026-12-03", "2026-12-03", "21:00", false), true);
  assert.equal(L.isEveningDue("2026-12-03", "2026-12-03", "23:10", true), false);
  assert.equal(L.isEveningDue("2026-12-02", "2026-12-03", "22:00", false), false);
});

t("roue d'heure : valeur la plus proche", () => {
  const mins = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, "0"));
  assert.equal(L.nearestIndex(mins, "00"), 0);
  assert.equal(L.nearestIndex(mins, "12"), 2); // 07:12 : la roue montre 10 sans changer l'heure
  assert.equal(L.nearestIndex(mins, "13"), 3);
  assert.equal(L.nearestIndex(mins, "59"), 11);
  assert.equal(L.nearestIndex(["00", "01", "23"], "23"), 2);
});

t("frise du jour : check-in au réveil, blocs, journal du soir", () => {
  const s = (id: string, start: string, untimed = false) => ({ id, date: "2026-12-03", start, end: start, title: id, habitId: null, ruleId: null, done: false, untimed });
  const order = (f: ReturnType<typeof L.dayFlow>) => f.map((i) => (i.kind === "slot" ? i.slot.id : `${i.kind}@${i.time}`));
  const slots = [s("c", "14:00"), s("a", "04:00"), s("j", "", true), s("late", "22:15"), s("nine", "21:00")];
  // Check-in toujours en premier (même avant un bloc plus matinal), journal à 21:00 entre les blocs, blocs sans heure exclus.
  assert.deepEqual(order(L.dayFlow(slots, "05:30", "2026-12-03", "2026-12-03")), ["checkin@05:30", "a", "c", "nine", "journal@21:00", "late"]);
  // Journée vide : check-in et journal seulement.
  assert.deepEqual(order(L.dayFlow([], "07:00", "2026-12-03", "2026-12-03")), ["checkin@07:00", "journal@21:00"]);
  // Jour passé : même frise ; jour à venir : les blocs seuls.
  assert.equal(L.dayFlow([], "07:00", "2026-12-01", "2026-12-03").length, 2);
  assert.deepEqual(order(L.dayFlow(slots, "07:00", "2026-12-05", "2026-12-03")), ["a", "c", "nine", "late"]);
  // Résumé du check-in.
  assert.equal(L.checkInSummary("7 h 30", "Énergie 4/5"), "nuit 7 h 30 · énergie 4/5");
  assert.equal(L.checkInSummary(null, null), "nuit à noter · énergie à noter");
});

t("arc de la journée : du réveil au coucher", () => {
  const d = empty();
  // Sans nuit notée : 07:00 → 23:00 ; avec le rappel du matin activé : son heure.
  assert.deepEqual(L.dayArc(d, "2026-12-03", "07:00"), { wake: "07:00", bed: "23:00", progress: 0 });
  assert.equal(L.dayArc(d, "2026-12-03", "15:00").progress, 0.5);
  assert.equal(L.dayArc(d, "2026-12-03", "06:00", { enabled: true, time: "06:00" }).wake, "06:00");
  assert.equal(L.dayArc(d, "2026-12-03", "06:00", { enabled: false, time: "06:00" }).wake, "07:00");
  // Avant le réveil : 0 ; après le coucher : 1.
  assert.equal(L.dayArc(d, "2026-12-03", "05:00").progress, 0);
  assert.equal(L.dayArc(d, "2026-12-03", "23:30").progress, 1);
  // Nuit notée : réveil de ce jour, coucher de la dernière nuit (après minuit : nuit suivante).
  d.sleep["2026-12-03"] = { date: "2026-12-03", bed: "00:30", wake: "06:30", quality: null, awakenings: null };
  const arc = L.dayArc(d, "2026-12-03", "00:15");
  assert.deepEqual([arc.wake, arc.bed], ["06:30", "00:30"]);
  assert.ok(arc.progress > 0.98 && arc.progress < 1); // 00:15, juste avant le coucher
  assert.equal(L.dayArc(d, "2026-12-03", "18:30").progress, 0.6666666666666666);
  // Une nuit future n'est pas prise pour le coucher.
  d.sleep["2026-12-05"] = { date: "2026-12-05", bed: "21:00", wake: "05:00", quality: null, awakenings: null };
  assert.equal(L.dayArc(d, "2026-12-03", "12:00").bed, "00:30");
});

t("rappels avant les blocs : délai, blocs faits, retirés, sans heure, passés, répétitions et jours off", () => {
  const d = empty();
  const day = "2026-12-03"; // jeudi
  const slot = (id: string, start: string, reminderMin: number | null, extra = {}) => ({ id, date: day, start, end: "23:59", title: id, habitId: null, ruleId: null, done: false, reminderMin, ...extra });
  d.slots[day] = [
    slot("Dentiste", "17:45", 30),
    slot("Fait", "18:00", 10, { done: true }),
    slot("Sans rappel", "19:00", null),
    slot("Sans heure", "", 15, { untimed: true }),
    slot("Passé", "08:05", 10),
  ];
  d.skipped[day] = [slot("Retiré", "20:00", 10, { ruleId: "r2", skipped: true })];
  d.rules = [
    { id: "r1", title: "TSSR", start: "18:30", end: "20:00", habitId: null, type: "daily", days: [], from: "2026-12-01", reminderMin: 60 },
    { id: "r2", title: "Retiré", start: "20:00", end: "21:00", habitId: null, type: "daily", days: [], from: "2026-12-01", reminderMin: 10 },
    { id: "r3", title: "Bureau", start: "09:00", end: "17:00", habitId: null, type: "weekdays", days: [], from: "2026-12-01", reminderMin: 15, work: true },
  ];
  d.daysOff["2026-12-04"] = "vacances";
  const now = new Date(2026, 11, 3, 8, 0);
  const r = L.plannedBlockReminders(d, now, 2);
  const show = r.map((x) => `${x.day} ${String(x.at.getHours()).padStart(2, "0")}:${String(x.at.getMinutes()).padStart(2, "0")} ${x.title}`);
  assert.deepEqual(show, [
    "2026-12-03 08:45 Bureau dans 15 min", // répétition pas encore créée aujourd'hui
    "2026-12-03 17:15 Dentiste dans 30 min",
    "2026-12-03 17:30 TSSR dans 1 h",
    "2026-12-04 17:30 TSSR dans 1 h", // demain en vacances : pas de Bureau ; Retiré n'est retiré qu'aujourd'hui
    "2026-12-04 19:50 Retiré dans 10 min",
  ]);
  assert.equal(r[1].body, "17:45–23:59");
  assert.equal(r[0].id, "2026-12-03-r3"); // identifiant stable pour une répétition
  assert.equal(r[1].id, "2026-12-03-Dentiste");
  assert.equal(new Set(r.map((x) => x.id)).size, r.length);
  // Juste après le rappel du dentiste : il n'est plus reprogrammé.
  assert.ok(!L.plannedBlockReminders(d, new Date(2026, 11, 3, 17, 16), 1).some((x) => x.title.startsWith("Dentiste")));
  // Libellés et valeurs par défaut.
  assert.deepEqual(L.REMINDER_CHOICES.map(L.reminderLabel), ["Aucun", "À l’heure", "5 min", "15 min", "30 min"]);
  assert.equal(L.reminderLabel(90), "90 min");
  assert.deepEqual(L.BLOCK_KINDS.map((k) => L.KIND_LABELS[k]), ["Tâche", "RDV", "Séance"]); // lot 15 : TSSR et Routine retirés
  assert.deepEqual(L.BLOCK_KINDS.map((k) => L.DEFAULT_REMINDER_BY_KIND[k]), [null, 30, 15]);
  assert.equal(r[0].block, "r3");
  // Rappel déjà affiché : enlevé si le bloc est coché, retiré ou supprimé, gardé sinon.
  assert.equal(L.isBlockReminderObsolete(d, day, "Dentiste"), false);
  assert.equal(L.isBlockReminderObsolete(d, day, "r1"), false); // répétition pas encore créée : toujours prévue
  assert.equal(L.isBlockReminderObsolete(d, day, "Fait"), true); // coché
  assert.equal(L.isBlockReminderObsolete(d, day, "r2"), true); // retiré juste aujourd'hui
  assert.equal(L.isBlockReminderObsolete(d, day, "Supprimé"), true);
  assert.equal(L.isBlockReminderObsolete(d, "2026-12-04", "r3"), true); // jour de vacances : bloc lié au travail en pause
});

t("blocs retirés « juste aujourd'hui » : jamais recréés par la répétition", () => {
  const d = empty();
  const day = "2026-12-03";
  d.rules = [{ id: "r", title: "Sport", start: "18:00", end: "19:00", habitId: null, type: "daily", days: [], from: "2026-12-01", measureIds: ["m1"] }];
  let n = 0;
  const [o] = L.plannedOccurrences(d, day, () => `o${n++}`);
  assert.deepEqual(o.measureIds, ["m1"]); // mesures à noter recopiées
  d.skipped[day] = [{ ...o, skipped: true }];
  assert.equal(L.plannedOccurrences(d, day, () => "x").length, 0);
  assert.deepEqual(L.slotsForDay(d, day), []);
  assert.equal(L.slotsForDay(d, "2026-12-04").length, 1); // le lendemain, la répétition reprend
});

t("lot 15 : fiche Nouveau bloc — trois types, lignes Quand et Rappel, résumé du modèle, rappel par défaut", () => {
  assert.deepEqual(L.BLOCK_KINDS.map((k) => L.KIND_LABELS[k]), ["Tâche", "RDV", "Séance"]);
  assert.equal(L.DEFAULT_REMINDER_BY_KIND.seance, 15);
  assert.equal(L.whenLabel({ date: "2026-12-15", untimed: true, start: "09:00", end: "10:00" }), "Mar. 15 déc. · Sans heure");
  assert.equal(L.whenLabel({ date: "2026-12-17", untimed: false, start: "14:00", end: "14:45" }), "Jeu. 17 déc. · 14:00 → 14:45");
  assert.deepEqual([null, 0, 30, 60].map(L.reminderRowLabel), ["Aucun", "À l’heure", "30 min avant", "1 h avant"]);
  const model = { programs: [{ id: "p", name: "Pull B", exercises: [{ id: "e", name: "Tractions", kind: "reps" as const, sets: 3, target: 10, restSec: 90, measureTypeId: null }] }], workouts: [], slots: {} };
  assert.equal(L.modelSummary(model as never, "p"), "Tractions, 3 × 10");
  assert.equal(L.modelMinutes(model as never, "p"), 5);
  assert.equal(L.modelSummary(model as never, "absent"), "");
  assert.equal(L.DEFAULT_REMINDER_BY_KIND.rdv, 30);
  assert.equal(L.DEFAULT_REMINDER_BY_KIND.tache, null);
  assert.deepEqual(L.REMINDER_CHOICES.map(L.reminderLabel), ["Aucun", "À l’heure", "5 min", "15 min", "30 min"]);
});




console.log(`${passed} groupes au total (avec séances)`);

// ——— Lot 2 (déc. 2026) : questions renommées, priorité épinglée, étiquettes, rappels répétés, énergie ———

t("questions du matin : anciens libellés mis à jour, réponses gardées", () => {
  const old = L.parseQuestions(JSON.stringify([
    { id: "obstacle", label: "Ce qui pourrait me freiner" },
    { id: "gratitude", label: "Une chose pour laquelle je suis reconnaissant" },
  ]));
  assert.deepEqual(old, L.DEFAULT_QUESTIONS);
  // Renommées à la main : pas touchées.
  const mine = L.parseQuestions(JSON.stringify([{ id: "obstacle", label: "Mes pièges" }, { id: "gratitude", label: "Merci pour…" }]));
  assert.deepEqual(mine.map((q) => q.label), ["Mes pièges", "Merci pour…"]);
  // « motivation » déjà là : la question reconnaissance n'est pas remplacée (pas de doublon).
  const both = L.upgradeQuestions([{ id: "motivation", label: "Ce qui me motive aujourd’hui" }, { id: "gratitude", label: "Une chose pour laquelle je suis reconnaissant" }]);
  assert.deepEqual(both.map((q) => q.id), ["motivation", "gratitude"]);
  // Libellés des réponses enregistrées.
  assert.equal(L.answerLabel("gratitude", L.DEFAULT_QUESTIONS), "Une chose pour laquelle je suis reconnaissant");
  assert.equal(L.answerLabel("obstacle", L.DEFAULT_QUESTIONS), "Ce qui pourrait faire dérailler ma journée");
  assert.equal(L.answerLabel("obstacle.parade", L.DEFAULT_QUESTIONS), "Ma parade");
  assert.equal(L.answerLabel("xyz", L.DEFAULT_QUESTIONS), "Autre question");
  // Un nouvel identifiant n'en reprend jamais un retiré.
  assert.notEqual(L.newQuestionId([], parseInt("gratitude".slice(1), 36)), "gratitude");
});

t("priorité épinglée : bloc du planning, sinon ancienne priorité écrite", () => {
  const d = empty();
  const k = "2026-12-04";
  const slot = { id: "s1", date: k, start: "", end: "", title: "Dossier Martin", habitId: null, ruleId: null, done: false, untimed: true, kind: "tache" } as never;
  d.slots[k] = [slot];
  d.morning[k] = { date: k, mood: null, energy: 3, note: "", answers: {}, priorityKept: null, prioritySlot: "s1" };
  assert.equal(L.priorityText(d, k), "Dossier Martin");
  assert.equal(L.priorityId(d, k), "s1");
  // Bloc retiré ce jour-là : plus de priorité.
  d.slots[k] = [{ ...(slot as object), skipped: true } as never];
  assert.equal(L.priorityText(d, k), "");
  assert.equal(L.priorityId(d, k), null);
  // Bloc supprimé : pareil.
  d.slots[k] = [];
  assert.equal(L.priorityText(d, k), "");
  // Ancienne priorité écrite (avant déc. 2026) : toujours lue.
  d.morning[k] = { date: k, mood: 2, energy: null, note: "  Finir le rapport ", answers: {}, priorityKept: 2, prioritySlot: null };
  assert.equal(L.priorityText(d, k), "Finir le rapport");
  assert.equal(L.priorityId(d, k), null);
  assert.equal(L.priorityText(d, "2026-12-05"), "");
});

t("étiquettes : 6 plus utilisées, recherche, nettoyage", () => {
  const d = empty();
  const today = "2026-12-06";
  d.journal[today] = { date: today, mood: 2, energy: null, text: "#stress #rush #stress" } as never;
  d.journal["2026-12-01"] = { date: "2026-12-01", mood: 2, energy: null, text: "#stress #nature" } as never;
  d.morning[today] = { date: today, mood: null, energy: 2, note: "", answers: { obstacle: "réunion #réunions" }, priorityKept: null };
  d.journal["2026-08-01"] = { date: "2026-08-01", mood: 2, energy: null, text: "#vieux #vieux #vieux #vieux" } as never;
  const top = L.topTags(d, today);
  assert.equal(top.length, 6);
  assert.equal(top[0], "stress");
  // À égalité, la plus récente d'abord ; une étiquette vieille de plus de 60 jours ne passe pas devant.
  assert.ok(top.indexOf("rush") < top.indexOf("nature"));
  assert.ok(!top.slice(0, 4).includes("vieux"));
  assert.ok(L.tagCounts(d).get("réunions") === 1, "les réponses du matin comptent");
  // Recherche : commence par, puis contient, accents ignorés.
  assert.deepEqual(L.searchTags(["mistral", "stress", "sport"], "st"), ["stress", "mistral"]);
  assert.deepEqual(L.searchTags(["stress", "anxiété", "détresse"], "RESS"), ["stress", "détresse"]);
  assert.deepEqual(L.searchTags(["anxiété"], "#ANXIETE"), ["anxiété"]);
  assert.deepEqual(L.searchTags(["stress"], "   "), []);
  assert.equal(L.cleanTag("  #Mal de tête! "), "mal-de-tête");
  assert.equal(L.cleanTag("##"), "");
  assert.equal(L.cleanTag("x".repeat(50)).length, 30);
  // Tag avec tiret (créé depuis « Chercher ou créer un tag ») : ajouté puis retiré sans planter (bug vu au contrôle visuel).
  assert.equal(L.toggleTag("Les réunions", "zz-éclair"), "Les réunions #zz-éclair");
  assert.equal(L.toggleTag("Les réunions #zz-éclair", "zz-éclair"), "Les réunions");
  assert.equal(L.toggleTag("#mal-de-tête-forte", "mal-de-tête"), "#mal-de-tête-forte #mal-de-tête");
});

t("rappel du matin insistant : répété toutes les 20 min, 6 fois", () => {
  const at = new Date(2026, 11, 7, 8, 0);
  const all = L.morningRepeats(at, true, new Date(2026, 11, 7, 7, 0));
  assert.equal(all.length, 1 + L.MORNING_REPEATS);
  assert.equal(all[1].at.getMinutes(), L.MORNING_REPEAT_EVERY_MIN);
  assert.equal(all.at(-1)!.repeat, L.MORNING_REPEATS);
  // Seules les heures à venir restent.
  assert.deepEqual(L.morningRepeats(at, true, new Date(2026, 11, 7, 8, 30)).map((r) => r.repeat), [2, 3, 4, 5, 6]);
  // Mode non insistant : une seule fois.
  assert.equal(L.morningRepeats(at, false, new Date(2026, 11, 7, 7, 0)).length, 1);
  // Check-in fait (énergie notée) : plus de rappel ce jour-là.
  const d = empty();
  const m = { ...L.DEFAULT_MORNING, enabled: true };
  const now = new Date(2026, 11, 7, 7, 0);
  assert.equal(L.plannedMorning(d, m, now, 1).length, 1);
  d.sleep["2026-12-07"] = { date: "2026-12-07", bed: "23:00", wake: "07:00", quality: null, awakenings: 1 };
  assert.equal(L.plannedMorning(d, m, now, 1).length, 1); // nuit seule : pas encore fait
  d.morning["2026-12-07"] = { date: "2026-12-07", mood: null, energy: 2, note: "", answers: {}, priorityKept: null };
  assert.equal(L.plannedMorning(d, m, now, 1).length, 0);
  // Après l'heure, le jour reste prévu tant qu'un rappel répété est à venir.
  assert.equal(L.plannedMorning(empty(), m, new Date(2026, 11, 7, 9, 30), 1).length, 1);
  assert.equal(L.plannedMorning(empty(), m, new Date(2026, 11, 7, 11, 0), 1).length, 0);
});

t("lot 8 : une seule étape « Nuit et énergie » ; l'ancienne étape « Énergie du matin » s'y fond", () => {
  const steps = (old: string[]) => L.parseMorningSettings({ morning_steps: JSON.stringify({ steps: old, habits: [] }) }).routine.map((x) => x.id);
  assert.deepEqual(steps(["journal"]), ["checkin"]);
  assert.deepEqual(steps(["sleep", "journal", "plan"]), ["checkin"]); // lot 43 : « plan » n'existe plus
  assert.deepEqual(steps(["plan"]), []);
  const d = empty();
  const day = "2026-12-12";
  const m = { ...L.DEFAULT_MORNING, enabled: true };
  assert.equal(L.morningChecklist(d, day, m).length, 1);
  // Énergie seule : pas fait ; nuit seule : pas fait ; les deux : fait.
  d.morning[day] = { date: day, mood: null, energy: 0, note: "", answers: {}, priorityKept: null };
  assert.equal(L.isMorningEntryDone(d, day), false);
  d.sleep[day] = { date: day, bed: "23:40", wake: "06:50", quality: null, awakenings: 1 };
  assert.equal(L.isMorningEntryDone(d, day), true);
  assert.equal(L.isMorningDone(d, day, m), true);
  // Ancien jour : l'humeur du matin tient lieu d'énergie.
  d.morning[day] = { date: day, mood: 3, energy: null, note: "", answers: {}, priorityKept: null };
  assert.equal(L.isMorningEntryDone(d, day), true);
  // Énergie retirée et pas d'humeur : plus fait.
  d.morning[day] = { date: day, mood: null, energy: null, note: "", answers: {}, priorityKept: null };
  assert.equal(L.isMorningEntryDone(d, day), false);
});

// ——— Lot 3 : planning du jour ———

t("lot 3 : rappels à l'heure, 5, 15, 30 min ; anciens rappels lisibles", () => {
  assert.equal(L.reminderText(0), "rappel à l’heure");
  assert.equal(L.reminderText(5), "rappel 5 min avant");
  assert.equal(L.reminderText(60), "rappel 1 h avant"); // ancien choix, toujours affiché
  assert.equal(L.reminderText(null), "");
  const base = { id: "s", date: "2026-12-03", start: "18:00", end: "19:00", title: "Course", habitId: null, ruleId: null, done: false };
  // Notification « à l'heure » : pas de « dans À l'heure ».
  const d = empty();
  d.slots["2026-12-03"] = [{ ...base, reminderMin: 0 }];
  const [r] = L.plannedBlockReminders(d, new Date(2026, 11, 3, 17, 0), 1);
  assert.equal(r.title, "Course : c’est l’heure");
  assert.equal(r.at.getHours(), 18);
});

t("lot 15c : doublons d'exercices — clé (tirets, accents, majuscules), noms proches, paires proposées", () => {
  assert.equal(L.exerciseKey("Pull-ups"), L.exerciseKey("pull ups"));
  assert.equal(L.exerciseKey("Fâce PULL"), L.exerciseKey("face pull"));
  assert.equal(L.exerciseKey("Développé couché"), "developpecouche");
  assert.ok(L.likelySame("Face pull", "Face pull poulie"));
  assert.ok(L.likelySame("Extension triceps poulie", "Extension triceps à la poulie"));
  assert.ok(!L.likelySame("Extension triceps poulie", "Extension triceps corde"));
  assert.ok(!L.likelySame("Pompes", "Pompes diamant")); // un seul mot : trop vague pour proposer
  assert.ok(!L.likelySame("Tirage vertical", "Vertical Pull")); // traduction : fusion à la main
  const t = (id: string, name: string, kind: "nombre" | "duree" = "nombre", unit = "répétitions") => ({ id, name, kind, unit });
  const ex = (id: string) => ({ id: `e${id}`, name: id, kind: "reps" as const, sets: 3, target: 10, restSec: 60, measureTypeId: id });
  const data = {
    measureTypes: [t("a", "Pull ups"), t("b", "Pull-ups"), t("c", "Face pull"), t("d", "Face pull poulie"), t("e", "Gainage", "duree", ""), t("f", "Gainage latéral", "duree", ""), t("g", "Course", "nombre", "m"), t("h", "Orphelin"), { ...t("z", "Archivé"), archived: true }],
    programs: [
      { id: "p1", name: "Pull A", exercises: ["a", "c", "e", "g", "z"].map(ex) },
      { id: "p2", name: "Pull B", exercises: ["b", "d", "f"].map(ex) },
      { id: "p3", name: "Vieux", archived: true, exercises: ["a"].map(ex) },
    ],
    measures: { "2026-12-01": [{ id: "m1", date: "2026-12-01", typeId: "b", value: 8, time: "18:00" }, { id: "m2", date: "2026-12-01", typeId: "b", value: 7, time: "18:02" }] },
  };
  const list = L.exerciseList(data as never);
  // Seulement les exercices d'un modèle (ni « Orphelin », ni l'archivé), par ordre alphabétique ; modèles archivés non comptés.
  assert.deepEqual(list.map((x) => x.type.name), ["Course", "Face pull", "Face pull poulie", "Gainage", "Gainage latéral", "Pull ups", "Pull-ups"]);
  assert.deepEqual(list.find((x) => x.type.id === "a")!.models, ["Pull A"]);
  assert.equal(list.find((x) => x.type.id === "b")!.sets, 2);
  // Paires : on garde par défaut celui qui a le plus de séries ; durée et répétitions jamais mêlées.
  assert.deepEqual(L.duplicateSuggestions(list).map(([k, d]) => [k.type.id, d.type.id]), [["c", "d"], ["b", "a"]]);
  assert.ok(!L.canMerge(t("x", "Gainage", "duree", ""), t("y", "Gainage", "nombre")));
  assert.ok(!L.canMerge(t("x", "Course", "nombre", "m"), t("y", "Course")));
});

t("lot 15b : choix du modèle — programme en cours, versions deload (tirets, accents, majuscules), autres modèles", () => {
  for (const n of ["Pull A deload", "PULL B – DÉLOAD", "Legs-Deload", "Déload push"]) assert.equal(L.isDeload(n), true, n);
  for (const n of ["Pull A", "Dead lift", "Load up"]) assert.equal(L.isDeload(n), false, n);
  const ex = [{ id: "e", name: "Tractions", kind: "reps" as const, sets: 3, target: 10, restSec: 90, measureTypeId: null }];
  const programs = [
    { id: "pa", name: "Pull A", exercises: ex, planId: "ppl" },
    { id: "pad", name: "Pull A – Déload", exercises: ex, planId: "ppl" },
    { id: "fb", name: "Full body", exercises: ex },
    { id: "old", name: "Ancien", exercises: ex, archived: true },
    { id: "copy", name: "Pull A", exercises: ex, sourceId: "pa" },
    { id: "nx", name: "Force A", exercises: ex, planId: "next" },
  ];
  const imports = [
    { id: "ppl", name: "PPL", weeks: 2, start: "2026-12-07" },
    { id: "next", name: "Force", weeks: 4, start: "2027-01-04" },
    { id: "gone", name: "Retiré", weeks: 4, start: "2026-12-01", removed: true },
  ];
  const ids = (ps: { id: string }[]) => ps.map((p) => p.id);
  const now = L.modelChoices({ programs, imports }, "2026-12-15");
  assert.deepEqual([now.plan?.id, now.upcoming, ids(now.normal), ids(now.deload), ids(now.others)], ["ppl", false, ["pa"], ["pad"], ["fb", "nx"]]);
  // Après la fin du programme : le suivant, à venir ; archivé proposé seulement s'il est déjà lié au bloc.
  const later = L.modelChoices({ programs, imports }, "2026-12-21", "old");
  assert.deepEqual([later.plan?.id, later.upcoming, ids(later.normal), ids(later.others)], ["next", true, ["nx"], ["pa", "pad", "fb", "old"]]);
  // Sans programme importé : tout dans « autres ».
  const none = L.modelChoices({ programs, imports: [] }, "2026-12-15");
  assert.deepEqual([none.plan, ids(none.others)], [null, ["pa", "pad", "fb", "nx"]]);
});

t("lot 3 : répétition choisie dans l'éditeur (chaque semaine = jour du bloc)", () => {
  assert.deepEqual(L.REPEAT_CHOICES.map((r) => r.label), ["Jamais", "Chaque jour", "Jours de semaine", "Chaque semaine", "Jours au choix"]);
  assert.equal(L.ruleShape("once", [], "2026-12-07"), null);
  assert.deepEqual(L.ruleShape("weekly", [3, 4], "2026-12-07"), { type: "custom", days: [1] }); // lundi
  assert.deepEqual(L.ruleShape("custom", [5, 1, 5], "2026-12-07"), { type: "custom", days: [1, 5] });
  assert.deepEqual(L.ruleShape("weekdays", [2], "2026-12-07"), { type: "weekdays", days: [] });
  assert.equal(L.repeatChoiceOf(null), "once");
  assert.equal(L.repeatChoiceOf({ type: "custom", days: [2] }), "weekly");
  assert.equal(L.repeatChoiceOf({ type: "custom", days: [2, 4] }), "custom");
  assert.equal(L.repeatChoiceOf({ type: "daily", days: [] }), "daily");
});

t("lot 3 : liste À faire (tâches puis habitudes, cochées en bas de chaque groupe)", () => {
  const d = empty();
  const day = "2026-12-06";
  d.habits = [
    { id: "h1", name: "Lecture", perWeek: 7 },
    { id: "h2", name: "Méditer", perWeek: 7 },
    { id: "h3", name: "Archivée", perWeek: 7, archived: true },
    { id: "h4", name: "Sport du soir", perWeek: 3 },
  ];
  const s = (id: string, extra: Partial<L.Slot>): L.Slot => ({ id, date: day, start: "", end: "", title: id, habitId: null, ruleId: null, done: false, untimed: true, ...extra });
  d.slots[day] = [
    s("Courses", { done: true }),
    s("Appeler", { carried: 2 }),
    s("Sport", { untimed: false, start: "18:00", end: "19:00", habitId: "h4" }), // habitude planifiée à une heure : dans la frise
  ];
  d.checks[day] = ["h2"];
  const items = L.todoItems(d, day);
  const names = items.map((i) => (i.kind === "slot" ? i.slot.title : i.habit.name));
  assert.deepEqual(names, ["Appeler", "Courses", "Lecture", "Méditer"]);
  const med = items.find((i) => i.kind === "habit" && i.habit.id === "h2");
  assert.ok(med?.kind === "habit" && med.done); // habitude cochée : même donnée que les stats
  assert.equal(L.carriedLabel(2), "reportée ×2");
  assert.equal(L.carriedLabel(0), "");
  assert.equal(L.carriedLabel(undefined), "");
  // Base vide : rien.
  assert.deepEqual(L.todoItems(empty(), day), []);
  // En-tête de la carte : 1 tâche restante (Appeler), habitudes 1/3 (l'archivée ne compte pas,
  // celle planifiée dans la frise compte).
  assert.deepEqual(L.todoSummary(d, day, items), { tasksLeft: 1, allDone: false, habitsDone: 1, habitsTotal: 3 });
  // Plus de tâche restante mais une habitude à cocher : pas encore « tout est fait ».
  d.slots[day][1].done = true;
  assert.deepEqual(L.todoSummary(d, day, L.todoItems(d, day)), { tasksLeft: 0, allDone: false, habitsDone: 1, habitsTotal: 3 });
  d.checks[day] = ["h1", "h2", "h4"];
  assert.deepEqual(L.todoSummary(d, day, L.todoItems(d, day)), { tasksLeft: 0, allDone: true, habitsDone: 3, habitsTotal: 3 });
  // Liste vide : jamais « tout est fait ».
  assert.deepEqual(L.todoSummary(empty(), day, []), { tasksLeft: 0, allDone: false, habitsDone: 0, habitsTotal: 0 });
});

t("bilan du soir : blocs du planning faits sur prévus (lot 9)", () => {
  const d = empty();
  const day = "2026-12-13";
  const s = (id: string, extra: Partial<L.Slot>): L.Slot => ({ id, date: day, start: "09:00", end: "10:00", title: id, habitId: null, ruleId: null, done: false, ...extra });
  assert.deepEqual(L.planBalance(d, day), { done: 0, total: 0 });
  assert.equal(L.planBalanceLabel(L.planBalance(d, day)), "Aucun bloc au planning");
  d.slots[day] = [
    s("Réunion", { done: true }),
    s("Courses", { untimed: true, start: "", end: "", done: true }), // sans heure : compte aussi
    s("Sport", { habitId: "h1", done: true }),
    s("Appeler", {}),
    s("Ménage", { skipped: true }), // sauté : ne compte pas
  ];
  assert.deepEqual(L.planBalance(d, day), { done: 3, total: 4 });
  assert.equal(L.planBalanceLabel(L.planBalance(d, day)), "3 faites sur 4");
  assert.equal(L.planBalanceLabel({ done: 1, total: 2 }), "1 faite sur 2");
  assert.equal(L.planBalanceLabel({ done: 0, total: 1 }), "0 faite sur 1");
  // Les autres jours ne comptent pas.
  assert.deepEqual(L.planBalance(d, "2026-12-12"), { done: 0, total: 0 });
});

t("lot 3 : ligne « maintenant » dans la frise", () => {
  const f = [
    { kind: "checkin" as const, time: "07:00" },
    { kind: "journal" as const, time: "21:00" },
  ];
  assert.equal(L.nowIndex(f, "06:00"), 0);
  assert.equal(L.nowIndex(f, "07:00"), 1); // le check-in de 07:00 est commencé : au-dessus
  assert.equal(L.nowIndex(f, "12:30"), 1);
  assert.equal(L.nowIndex(f, "22:00"), 2);
  assert.equal(L.nowIndex([], "12:00"), 0);
});

t("lot 3 : description et catégorie d'un bloc répété", () => {
  const d = empty();
  d.rules = [{ id: "r", title: "Sport", start: "18:00", end: "19:00", habitId: null, type: "daily", days: [], from: "2026-12-01", note: "Gourde", categoryId: "cat-sport" }];
  d.categories = [
    { id: "cat-sport", name: "Sport", color: "#3DDC84", position: 0 },
    { id: "old", name: "Ancienne", color: "#E8E8E8", position: 1, archived: true },
  ];
  const [o] = L.plannedOccurrences(d, "2026-12-03", () => "o");
  assert.equal(o.categoryId, "cat-sport"); // catégorie recopiée
  assert.equal(L.slotNote(d, o), "Gourde"); // description de la répétition
  assert.equal(L.slotNote(d, { ...o, note: "Juste ce jour" }), "Juste ce jour");
  assert.equal(L.categoryOf(d, "cat-sport")!.name, "Sport");
  assert.equal(L.categoryOf(d, null), undefined);
  assert.deepEqual(L.categoryChoices(d).map((c) => c.id), ["cat-sport"]);
  assert.deepEqual(L.categoryChoices(d, "old").map((c) => c.id), ["cat-sport", "old"]); // celle du bloc reste proposée
});

t("lot 3 : « Ressenti au réveil », question fixe en tête", () => {
  assert.equal(L.WAKE_QUESTION.label, "Ressenti au réveil");
  assert.equal(L.answerLabel("wake", []), "Ressenti au réveil");
  // Jamais dans les questions réglables (même si une ancienne liste l'y mettait).
  assert.deepEqual(L.parseQuestions(JSON.stringify([{ id: "wake", label: "x" }, { id: "obstacle", label: "Ce qui pourrait me freiner" }])).map((q) => q.id), ["obstacle"]);
  assert.notEqual(L.newQuestionId([], 0), "wake");
  // Ses tags comptent comme les autres (accents, tirets, majuscules).
  const d = empty();
  d.morning["2026-12-06"] = { date: "2026-12-06", mood: null, energy: 2, note: "", answers: { wake: "Groggy #Mal-de-tête #fatigue" }, priorityKept: null };
  assert.deepEqual(L.topTags(d, "2026-12-06", 2), ["fatigue", "mal-de-tête"]);
});

t("lot 4 : intervalles à plat, position dans le temps, résumé, préréglages, séquence abîmée refusée", () => {
  const plan: L.IntervalPlan = { warmupSec: 60, groups: [{ repeat: 2, steps: [{ name: "Effort", sec: 30 }, { name: "Récup", sec: 15 }] }], cooldownSec: 0, sound: "bip" };
  const flat = L.flattenPlan(plan);
  assert.deepEqual(flat.map((i) => [i.name, i.sec, i.startSec, i.round]), [
    ["Échauffement", 60, 0, undefined],
    ["Effort", 30, 60, "1/2"],
    ["Récup", 15, 90, "1/2"],
    ["Effort", 30, 105, "2/2"],
    ["Récup", 15, 135, "2/2"],
  ]);
  assert.equal(L.planTotalSec(plan), 150);
  assert.deepEqual(L.intervalAt(flat, 0), { index: 0, leftSec: 60 });
  assert.deepEqual(L.intervalAt(flat, 59.5), { index: 0, leftSec: 0.5 });
  assert.deepEqual(L.intervalAt(flat, 60), { index: 1, leftSec: 30 });
  assert.deepEqual(L.intervalAt(flat, 149), { index: 4, leftSec: 1 });
  assert.equal(L.intervalAt(flat, 150), null);
  assert.equal(L.planSummary(plan), "échauffement 1 min, 2 × (Effort 30 s · Récup 15 s)");
  const totals = Object.fromEntries(L.INTERVAL_PRESETS.map((p) => [p.id, [L.planTotalSec(p.plan), L.flattenPlan(p.plan).length, p.plan.sound]]));
  assert.deepEqual(totals, { "hiit-30-30": [600, 20, "bip"], "hiit-45-15": [720, 24, "bip"], stretching: [360, 8, "bip"], meditation: [600, 1, "gong"] });
  assert.deepEqual(L.parsePlan(JSON.parse(JSON.stringify(plan))), plan);
  for (const bad of [null, {}, { groups: [] }, { groups: [{ repeat: 0, steps: [{ name: "A", sec: 1 }] }] }, { groups: [{ repeat: 1, steps: [{ name: " ", sec: 5 }] }] }, { groups: [{ repeat: 1, steps: [{ name: "A", sec: 0 }] }] }, { groups: [{ repeat: 99, steps: [{ name: "A", sec: 1 }, { name: "B", sec: 1 }, { name: "C", sec: 1 }] }] }])
    assert.equal(L.parsePlan(bad), null, JSON.stringify(bad));
  assert.equal(L.readPlan("{pas du json"), null);
  assert.equal(L.presetById("meditation")?.name, "Méditation 10 min");
});

t("lot 4 : chrono raccourci (−15 s) sans passer sous zéro, et saut à un intervalle", () => {
  const t0 = 1_000_000;
  let c = L.startCountdown(t0, 60);
  c = L.addSeconds(c, t0 + 10_000, -15);
  assert.equal(L.remainingSec(c, t0 + 10_000), 35);
  assert.equal(L.countdownProgress(c, t0 + 10_000), 10 / 45);
  c = L.addSeconds(c, t0 + 10_000, -60);
  assert.ok(L.isFinished(c, t0 + 10_000));
  const p = L.pauseCountdown(L.startCountdown(t0, 20), t0 + 5_000);
  assert.equal(L.remainingSec(L.addSeconds(p, t0, -30), t0), 0);
  const s = L.setRemaining(L.startCountdown(t0, 150), t0 + 10_000, 90_000);
  assert.equal(L.remainingSec(s, t0 + 10_000), 90);
  assert.equal(L.elapsedMs(s, t0 + 10_000), 60_000);
  assert.equal(L.remainingSec(L.setRemaining(L.pauseCountdown(L.startCountdown(t0, 150), t0), t0, 45_000), t0 + 99_999), 45);
});

t("lot 4 : modes charge, distance et intervalles dans l'éditeur ; résumés, allure", () => {
  const ex = (e: Partial<L.ExerciseDraft>) => L.checkProgramDraft({ name: "M", exercises: [{ ...L.NEW_EXERCISE, name: "A", ...e }] });
  const r = ex({ load: "12,5", note: "  Banc incliné  " });
  assert.ok(r.ok && r.value.exercises[0].load === 12.5 && r.value.exercises[0].note === "Banc incliné");
  const zero = ex({ load: "0" });
  assert.ok(zero.ok && zero.value.exercises[0].load === null);
  assert.deepEqual(ex({ load: "lourd" }), { ok: false, error: "Exercice 1 : charge invalide, en kg (ex. 12,5)." });
  const d = ex({ kind: "distance", target: "0,4", sets: "6" });
  assert.ok(d.ok && d.value.exercises[0].target === 400);
  assert.deepEqual(ex({ kind: "distance", target: "loin" }), { ok: false, error: "Exercice 1 : distance invalide, en km (ex. 5 ou 0,4)." });
  const iv = ex({ kind: "intervalles", sets: "9", rest: "2:00" });
  assert.ok(iv.ok);
  if (iv.ok) assert.deepEqual([iv.value.exercises[0].sets, iv.value.exercises[0].target, iv.value.exercises[0].restSec], [1, 600, 0]);
  const ivErr = (intervals: Partial<L.IntervalDraft>) => {
    const res = ex({ kind: "intervalles", intervals: { ...L.NEW_INTERVALS, ...intervals } });
    return res.ok ? "" : res.error;
  };
  assert.equal(ivErr({ warmup: "x" }), "Exercice 1 : échauffement invalide (ex. 0:30 ou 30).");
  assert.equal(ivErr({ groups: [] }), "Exercice 1 : ajoute au moins un groupe d’intervalles.");
  assert.equal(ivErr({ groups: [{ repeat: "0", steps: [{ name: "E", dur: "30" }] }] }), "Exercice 1 : nombre de répétitions entre 1 et 99.");
  assert.equal(ivErr({ groups: [{ repeat: "2", steps: [{ name: " ", dur: "30" }] }] }), "Exercice 1 : donne un nom à l’intervalle 1.");
  assert.equal(ivErr({ groups: [{ repeat: "2", steps: [{ name: "E", dur: "0" }] }] }), "Exercice 1 : durée de « E » invalide (ex. 0:30 ou 30).");
  // Modèle enregistré → brouillon → vérifié : mêmes valeurs dans les 4 modes.
  const plan = L.INTERVAL_PRESETS[2].plan;
  const prog: L.Program = {
    id: "p",
    name: "Mix",
    exercises: [
      { id: "1", name: "Squat", kind: "reps", sets: 3, target: 10, restSec: 90, measureTypeId: null, load: 42.5, note: "Lent" },
      { id: "2", name: "Course", kind: "distance", sets: 1, target: 5250, restSec: 0, measureTypeId: null },
      { id: "3", name: "Planche", kind: "duree", sets: 3, target: 45, restSec: 30, measureTypeId: null },
      { id: "4", name: "Stretching", kind: "intervalles", sets: 1, target: 360, restSec: 0, measureTypeId: null, intervals: plan },
    ],
  };
  const back = L.checkProgramDraft(L.programToDraft(prog));
  assert.ok(back.ok);
  if (back.ok)
    assert.deepEqual(
      back.value.exercises.map((e) => [e.kind, e.sets, e.target, e.restSec, e.load, e.note, e.intervals]),
      prog.exercises.map((e) => [e.kind, e.sets, e.target, e.restSec, e.load ?? null, e.note ?? "", e.intervals ?? null]),
    );
  assert.equal(L.exerciseSummary(prog.exercises[0]), "3 × 10 à 42,5 kg");
  assert.equal(L.exerciseSummary(prog.exercises[1]), "5,25 km");
  assert.equal(L.exerciseSummary({ kind: "distance", sets: 6, target: 400 }), "6 × 400 m");
  assert.equal(L.exerciseSummary(prog.exercises[3]), "Chat-vache 45 s · Enfant 45 s · Chien tête en bas 45 s · Fente basse gauche 45 s · Fente basse droite 45 s · Pigeon gauche 45 s · Pigeon droite 45 s · Pince assise 45 s");
  assert.equal(L.paceSecPerKm(1500, 5000), 300);
  assert.equal(L.paceSecPerKm(null, 5000), null);
  assert.equal(L.formatPace(312), "5:12 /km");
  assert.equal(L.parseDecimal("12,5", 0, 999), 12.5);
  assert.equal(L.parseDecimal("1e3", 0, 9999), null);
});

t("lot 4 : lecture JSON avec lignes, identique à JSON.parse sur un texte valide", () => {
  const txt = '{\n  "a": [1, -2.5e1, "x\\u00e9\\n"],\n  "b": { "c": true, "d": null, "e": false }\n}';
  const { value, lines } = L.readJsonWithLines(txt);
  assert.deepEqual(value, JSON.parse(txt));
  assert.equal(lines.get("a.2"), 2);
  assert.equal(lines.get("b.c"), 3);
  const errLine = (t: string) => {
    try {
      L.readJsonWithLines(t);
      return "ok";
    } catch (e) {
      return `${(e as { line: number }).line}: ${(e as Error).message}`;
    }
  };
  assert.equal(errLine('{\n "a": 1,\n}'), "3: virgule en trop avant « } »");
  assert.equal(errLine('[1,\n2,\n]'), "3: virgule en trop avant « ] »");
  assert.equal(errLine('{\n "a": “x”\n}'), "2: guillemets typographiques (“ ” ou « ») : il faut des guillemets droits \"");
  assert.equal(errLine('{"a" 1}'), "1: « : » attendu après \"a\"");
  assert.equal(errLine('{"a": 1} x'), "1: texte en trop après la fin du programme : « x »");
  assert.equal(errLine('{"a": "x'), "1: guillemet fermant manquant");
  assert.equal(errLine('{"a": tru}'), "1: valeur attendue, trouvé « t »");
});

t("lot 4 : import d'un programme — erreurs lisibles avec la ligne, dates des séances, aperçu", () => {
  const prog = (over: string) => `{
  "version": 1,
  "nom": "Test",
  "semaines": 2,
  "modeles": [
    {
      "id": "a",
      "nom": "Haut",
      "exercices": [
        { "nom": "Pompes", "mode": "reps", "series": 3, "reps": 12, "charge": 0, "repos": "1:00", "note": "Lent" },
        { "nom": "Course", "mode": "distance", "distance": 5 },
        { "nom": "Gainage", "mode": "duree", "series": 3, "duree": "0:45", "repos": 30 }
      ]
    }
  ],
  "seances": [
    { "semaine": 1, "jour": "lundi", "modele": "a", "heure": "18h30" },
    { "semaine": 2, "jour": 7, "modele": "a" }${over}
  ]
}`;
  const ok = L.parseProgram(prog(""));
  assert.ok(ok.ok, JSON.stringify(ok));
  if (!ok.ok) return;
  assert.deepEqual(ok.program.models[0].exercises.map((e) => [e.name, e.kind, e.sets, e.target, e.restSec, e.load, e.note]), [
    ["Pompes", "reps", 3, 12, 60, null, "Lent"],
    ["Course", "distance", 1, 5000, 0, null, ""],
    ["Gainage", "duree", 3, 45, 30, null, ""],
  ]);
  assert.deepEqual(L.datedSessions(ok.program, "2026-12-07").map((s) => [s.date, s.start, s.end]), [
    ["2026-12-07", "18:30", "19:30"],
    ["2026-12-20", "", ""],
  ]);
  assert.equal(L.defaultPlanStart("2026-12-07"), "2026-12-07"); // lundi
  assert.equal(L.defaultPlanStart("2026-12-06"), "2026-12-07"); // dimanche → lendemain
  assert.equal(L.defaultPlanStart("2026-12-08"), "2026-12-14");

  const errs = (t: string) => {
    const r = L.parseProgram(t);
    return r.ok ? [] : r.errors;
  };
  assert.deepEqual(errs(prog(',\n    { "semaine": 3, "jour": "lundi", "modele": "a" }')), ["Ligne 19 : séance 3 : « semaine » doit être un nombre entier entre 1 et 2."]);
  assert.deepEqual(errs(prog(',\n    { "semaine": 1, "jour": "lunid", "modele": "b", "serie": 1 }')), [
    "Ligne 19 : séance 3 : champ inconnu « serie » (champs possibles : semaine, jour, modele, heure, duree).",
    "Ligne 19 : séance 3 : « jour » doit être un jour de la semaine (\"lundi\" … \"dimanche\") ou un nombre de 1 (lundi) à 7.",
    "Ligne 19 : séance 3 : « modele » \"b\" ne correspond à aucun « id » de « modeles ».",
  ]);
  assert.deepEqual(errs(prog(",")), ["Ligne 19 : virgule en trop avant « ] »."]);
  assert.deepEqual(errs(prog("").replace('"reps": 12', '"reps": "douze"')), [
    "Ligne 10 : séance « Haut », exercice 1 (« Pompes ») : « reps » (répétitions par série) doit être un nombre entier positif.",
  ]);
  assert.deepEqual(errs(prog("").replace('"mode": "distance"', '"mode": "velo"')), [
    "Ligne 11 : séance « Haut », exercice 2 (« Course ») : « mode » doit valoir \"reps\", \"duree\", \"distance\" ou \"intervalles\".",
  ]);
  assert.deepEqual(errs(prog("").replace('"version": 1', '"version": 2')), ["Ligne 2 : « version » doit valoir 1 (seule version connue)."]);
  assert.deepEqual(errs(prog("").replace('"heure": "18h30"', '"heure": "23:30", "duree": 90')), ["Ligne 17 : séance 1 : la séance finirait après minuit : avance l’heure ou raccourcis la durée."]);
  assert.deepEqual(errs(""), ["Colle le texte du programme (il commence par « { »)."]);
  assert.deepEqual(errs("[]"), ["Ligne 1 : le programme doit être un objet entre { }."]);
  const iv = L.parseProgram(prog("").replace('{ "nom": "Course", "mode": "distance", "distance": 5 }', '{ "nom": "HIIT", "mode": "intervalles", "intervalles": { "echauffement": "5:00", "groupes": [ { "repetitions": 10, "etapes": [ { "nom": "Effort", "duree": 30 }, { "nom": "Récup", "duree": "0:30" } ] } ] } }'));
  assert.ok(iv.ok && iv.program.models[0].exercises[1].target === 900 && iv.program.models[0].exercises[1].intervals?.warmupSec === 300);
  assert.deepEqual(errs(prog("").replace('{ "nom": "Course", "mode": "distance", "distance": 5 }', '{ "nom": "HIIT", "mode": "intervalles", "intervalles": { "groupes": [ { "repetitions": 10, "etapes": [ { "nom": "Effort", "duree": "trente" } ] } ] } }')), [
    "Ligne 11 : séance « Haut », exercice 2 (« HIIT ») : durée de « Effort » invalide (ex. 0:30 ou 30).",
  ]);
});

t("lot 4 : étape du matin liée à un préréglage d'intervalles (prime sur la durée), réglage relu et nettoyé", () => {
  const m = L.parseMorningSettings({ morning_steps: JSON.stringify({ steps: [], habits: ["h1", "h2"], durations: { h1: 10 }, sequences: { h1: "stretching", h2: "inconnu", h3: "meditation" } }) });
  assert.deepEqual(m.routine, [L.habitStep("h1", { preset: "stretching" }), L.habitStep("h2")]);
  assert.deepEqual(L.parseMorningSettings(L.serializeMorningSettings(m)).routine, m.routine);
  const data = empty();
  data.habits = [{ id: "h1", name: "Étirements", perWeek: 7 }];
  const item = L.morningChecklist(data, "2026-12-07", m)[0];
  assert.deepEqual([item.preset, item.durationMin], ["stretching", undefined]);
});

t("lot 4 : glisser-déposer — place d'arrivée et déplacement dans la liste", () => {
  const rows = [0, 1, 2, 3].map((i) => ({ y: i * 70, height: 64 }));
  assert.equal(L.dropIndex(rows, 0, 0), 0);
  assert.equal(L.dropIndex(rows, 0, 38), 0); // bord bas pas encore au milieu du 2e (102)
  assert.equal(L.dropIndex(rows, 0, 40), 1); // bord bas passé sous le milieu du 2e : une demi-ligne suffit
  assert.equal(L.dropIndex(rows, 0, 80), 1);
  assert.equal(L.dropIndex(rows, 2, -36), 2); // bord haut (104) pas encore au-dessus du milieu du 2e (102)
  assert.equal(L.dropIndex(rows, 2, -40), 1);
  assert.equal(L.dropIndex(rows, 0, 500), 3);
  assert.equal(L.dropIndex(rows, 3, -500), 0);
  assert.equal(L.dropIndex(rows, 2, -80), 1);
  assert.equal(L.dropIndex([], 0, 10), 0);
  assert.deepEqual(L.moveItem(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(L.moveItem(["a", "b", "c", "d"], 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(L.moveItem(["a", "b"], 1, 9), ["a", "b"]);
  assert.deepEqual(L.moveItem(["a", "b"], 5, 0), ["a", "b"]);
});

t("lot 57d1 : le programme est trouvé dans la réponse de Claude, et un texte incomplet est dit comme tel", () => {
  const json = `{\n  "version": 1,\n  "nom": "Force {été}",\n  "semaines": 1,\n  "modeles": [{ "id": "a", "nom": "Pull A", "exercices": [{ "nom": "Tractions", "mode": "reps", "reps": 8 }] }],\n  "seances": [{ "semaine": 1, "jour": "lundi", "modele": "a" }]\n}`;
  assert.deepEqual(L.readPaste("  \n"), { state: "vide" });
  for (const text of [json, `Voici {ton} programme :\n\n\`\`\`json\n${json}\n\`\`\`\n\nDis-moi si {ça} va }`]) {
    const r = L.readPaste(text);
    assert.ok(r.state === "ok" && r.program.name === "Force {été}", JSON.stringify(r));
  }
  assert.deepEqual(L.readPaste("Bonjour, quel est ton objectif ?"), { state: "faux", cut: "rien", errors: [] });
  const cut = L.readPaste(json.slice(0, 150));
  assert.ok(cut.state === "faux" && cut.cut === "bout" && cut.errors.length === 1);
  // Une virgule oubliée et une accolade en moins : l'erreur garde sa ligne.
  const hole = L.readPaste(json.replace('"version": 1,', '"version": 1').slice(0, -1));
  assert.ok(hole.state === "faux" && !hole.cut && hole.errors[0].startsWith("Ligne 3 : "), JSON.stringify(hole));
  // La ligne se compte depuis la première accolade, avec ou sans phrase avant.
  const bad = L.readPaste(`Voici :\n\n${json.replace("lundi", "jeudis")}`);
  assert.ok(bad.state === "faux" && !bad.cut && bad.errors[0].startsWith("Ligne 6 : "), JSON.stringify(bad));
  assert.match(L.fixForClaude(["Ligne 6 : faux."]), /première accolade[^]*- Ligne 6 : faux\./);
});

t("lot 57d1 : une heure par séance de la semaine, et ce qui change d'une semaine à l'autre", () => {
  const ex = (reps: number) => [{ nom: "Tractions", mode: "reps", series: 3, reps }];
  const read = (modeles: [string, string, number][], seances: [number, string, string, string?][], semaines: number) => {
    const r = L.parseProgram(JSON.stringify({ version: 1, nom: "P", semaines, modeles: modeles.map(([id, nom, reps]) => ({ id, nom, exercices: ex(reps) })), seances: seances.map(([semaine, jour, modele, heure]) => ({ semaine, jour, modele, ...(heure ? { heure } : {}) })) }));
    assert.ok(r.ok, JSON.stringify(r));
    return r.ok ? r.program : (undefined as never);
  };
  // Sans aucun programme : 18:00 partout, posé sur toutes les semaines.
  const same = read([["a", "Pull A", 8]], [[1, "lundi", "a"], [2, "lundi", "a"]], 2);
  const rows = L.planRows(same, empty(), null);
  assert.deepEqual(rows.map((r) => [r.weekday, r.name, r.exercises, r.hour]), [[0, "Pull A", 1, "18:00"]]);
  assert.deepEqual(L.weekChanges(same, rows), []);
  assert.deepEqual(L.withHours(same, [{ ...rows[0], hour: "07:15" }]).sessions.map((s) => s.time), ["07:15", "07:15"]);
  assert.deepEqual(L.withHours(same, [{ ...rows[0], hour: "" }]).sessions.map((s) => s.time), [null, null]);
  assert.equal(L.lateRow({ ...rows[0], hour: "23:00" }), "");
  assert.notEqual(L.lateRow({ ...rows[0], hour: "23:05" }), "");
  // Progression, semaine allégée, séances qui alternent.
  const p = read(
    [["a", "Push A", 8], ["a3", "Push A · S3", 5], ["d", "Push A deload", 8], ["b", "Pull A", 8], ["c", "Pull B", 9]],
    [[1, "lundi", "a"], [2, "lundi", "a"], [3, "lundi", "a3"], [4, "lundi", "d"], [1, "mercredi", "b"], [2, "mercredi", "c"], [3, "mercredi", "b"], [4, "mercredi", "c"]],
    4,
  );
  const r = L.planRows(p, empty(), null);
  assert.deepEqual(r.map((x) => x.name), ["Push A", "Pull A, Pull B"]);
  assert.deepEqual(L.weekChanges(p, r), ["Semaine 4 allégée.", "Push A change en semaine 3.", "Mercredi\u00a0: Pull A semaines 1 et 3, Pull B semaines 2 et 4."]);
  // Deux séances un même jour : une ligne chacune, jamais proposées à la même heure.
  const two = read([["a", "Pull A", 8], ["c", "Course", 9]], [[1, "samedi", "a"], [1, "samedi", "c", "10:00"], [1, "dimanche", "a"], [1, "dimanche", "c"]], 1);
  assert.deepEqual(L.planRows(two, empty(), null).map((x) => [x.weekday, x.name, x.hour]), [[5, "Course", "10:00"], [5, "Pull A", "18:00"], [6, "Pull A", "18:00"], [6, "Course", ""]]);
  // La même séance deux fois le même jour garde deux lignes.
  const twice = read([["a", "Pull A", 8]], [[1, "samedi", "a", "09:00"], [1, "samedi", "a", "17:00"]], 1);
  assert.deepEqual(L.planRows(twice, empty(), null).map((x) => x.hour), ["09:00", "17:00"]);
});

t("lot 57d2 : le tableau du programme en cours le remplace ou devient le suivant, un fichier sans numéro fait un nouveau", () => {
  const plan = { id: "pl", name: "Force", weeks: 4, start: "2026-11-23", deloadWeeks: [4] };
  const today = "2026-12-02"; // mercredi de la semaine 2
  const ex = (o: Partial<L.Exercise>): L.Exercise => ({ id: "e", name: "Squat", kind: "reps", sets: 4, target: 8, restSec: 90, measureTypeId: null, load: 40, note: "", ...o });
  const push = { id: "m1", name: "Push A", planId: "pl", exercises: [ex({})] };
  const slots: Data["slots"] = {};
  for (let w = 0; w < 4; w++)
    for (const [d, start] of [[0, "18:30"], [3, ""]] as const) {
      const date = L.addDays(plan.start, w * 7 + d);
      slots[date] = [{ id: date, date, start, end: start && "19:15", untimed: !start, title: "Push A", habitId: null, ruleId: null, done: date < today, kind: "seance", programId: "m1", planId: "pl" } as Slot];
    }
  const data = { ...empty(), programs: [push], slots, imports: [plan] } as unknown as Data;
  const book = L.planWorkbook(data, plan);
  const read = (sheets: L.SheetSpec[], name: string, d = data, day = today) => {
    const r = L.readPlanFile(L.buildXlsx(sheets), name, d, day);
    assert.ok(r.ok, JSON.stringify(r));
    return r.ok ? r.value : (undefined as never);
  };
  const good = (r: ReturnType<typeof L.firstRecap>) => {
    assert.ok(r.ok, JSON.stringify(r));
    return r.ok ? r.value : (undefined as never);
  };
  // Le numéro est dans une feuille masquée, et revient à la lecture.
  assert.match(strFromU8(unzipSync(L.buildXlsx(book))["xl/workbook.xml"]), /name="Aube" sheetId="3" state="hidden"/);
  const file = read(book, "msf:1234");
  assert.deepEqual([file.from?.id, file.target?.id, file.name], ["pl", "pl", "Force"]);

  // Remplacer : seulement ce qui reste, sans signaler les premiers jours, déjà passés ; une séance sans heure le reste.
  const re = good(L.firstRecap(data, file, today));
  assert.equal(re.replace?.value.replaced, 5);
  assert.deepEqual(re.rows.map((r) => [r.weekday, r.hour, r.sessions.length]), [[0, "18:30", 2], [3, "", 3]]);
  assert.deepEqual(L.recapChanges(re, re.program, re.rows), ["Semaine 4 allégée."]);
  const moved = L.withRecapHours(re.replace!.value, L.withHours(re.program, L.touchedRows(re.rows, [{ ...re.rows[0], hour: "07:00" }, re.rows[1]])));
  assert.deepEqual(moved.sessions.map((s) => [s.date, s.start, s.end, s.untimed]), [
    ["2026-12-03", "", "", true],
    ["2026-12-07", "07:00", "07:45", false],
    ["2026-12-10", "", "", true],
    ["2026-12-14", "07:00", "07:45", false],
    ["2026-12-17", "", "", true],
  ]);

  // Nouveau programme : toutes les semaines, la durée et la semaine allégée comprises.
  const next = good(L.sheetRecap(data, file, false, today));
  assert.equal(next.replace, undefined);
  assert.deepEqual([next.program.name, next.program.weeks, next.program.sessions.length, next.program.deloadWeeks], ["Force", 4, 8, [4]]);
  assert.equal(next.program.sessions[0].durationMin, 45);
  assert.deepEqual(L.recapChanges(next, next.program, next.rows), ["Semaine 4 allégée."]);

  // Deux premières semaines effacées, une heure et un type changés sur une ligne : rien n'est perdu.
  const rows = book[0].rows.filter((r, i) => !i || Number(r[0]) > 2).map((r) => [...r]);
  rows[1][2] = "07:00";
  rows[2][5] = "Gainage";
  const cut = good(L.sheetRecap(data, read([{ ...book[0], rows }, ...book.slice(1)], "x.xlsx"), false, today));
  assert.deepEqual([cut.program.weeks, cut.program.deloadWeeks, cut.program.sessions.map((s) => s.week)], [2, [2], [1, 1, 2, 2]]);
  assert.deepEqual(L.recapChanges(cut, cut.program, cut.rows), ["Squat passe en Gainage, dans toute l’appli.", "Semaine 2 allégée.", "Lundi, Push A\u00a0: 18:30 en semaine 2."]);
  assert.equal(cut.program.models[0].exercises[0].type, "Gainage");
  // L'heure touchée dans Aube vaut pour toutes les semaines ; pas touchée, chaque semaine garde la sienne.
  assert.deepEqual(L.withHours(cut.program, L.touchedRows(cut.rows, cut.rows)).sessions.map((s) => s.time), ["07:00", null, "18:30", null]);
  assert.deepEqual(L.withHours(cut.program, L.touchedRows(cut.rows, [{ ...cut.rows[0], hour: "06:00" }, cut.rows[1]])).sessions.map((s) => s.time), ["06:00", null, "06:00", null]);

  // Ancien fichier sans numéro : nouveau programme, qui peut quand même remplacer celui en cours.
  const old = read(book.slice(0, 2), "Force-Été (2).xlsx");
  assert.deepEqual([old.from, old.target?.id, old.name], [null, "pl", "Force-Été"]);
  assert.equal(good(L.firstRecap(data, old, today)).replace, undefined);
  assert.equal(good(L.sheetRecap(data, old, true, today)).replace?.value.replaced, 5);
  // Programme fini ou retiré : nouveau seulement ; sans aucun programme aussi.
  assert.equal(read(book, "x.xlsx", data, "2027-01-04").target, null);
  assert.equal(read(book, "x.xlsx", { ...data, imports: [{ ...plan, removed: true }] }).target, null);
  assert.deepEqual([read(book, "Force.xlsx", empty()).target, read(book, "msf:12", empty()).name], [null, "Mon programme"]);
  // Tout est passé dans le tableau : rien à remplacer, donc un nouveau programme.
  const past = read([{ ...book[0], rows: book[0].rows.filter((r, i) => !i || r[0] === 1) }, ...book.slice(1)], "x.xlsx");
  assert.equal(good(L.firstRecap(data, past, today)).replace, undefined);
  // Séance qui finirait après minuit : la ligne d'Excel, même après avoir effacé des semaines.
  rows[1][2] = "23:30";
  const late = L.sheetRecap(data, read([{ ...book[0], rows }, ...book.slice(1)], "x.xlsx"), false, today);
  assert.deepEqual(late, { ok: false, errors: ["Ligne 2 : la séance « Push A » de 23:30 finirait après minuit : avance l’heure."] });
});

t("lot 57d1 : le mode d'emploi envoyé à Claude est celui de docs/format-programme.md, sans rien du journal", () => {
  const doc = readFileSync(new URL("../docs/format-programme.md", import.meta.url), "utf8").trim();
  assert.equal(L.PROGRAM_FORMAT, doc, "lancer node scripts/format-programme.mjs");
  const data = empty();
  data.journal = { "2026-12-01": { mood: 1, energy: 1, text: "SECRET" } } as never;
  const text = L.askClaude(data, "2026-12-07", null);
  assert.ok(text.includes(doc) && !text.includes("Mes exercices") && !text.includes("SECRET"));
});

t("lot 4 : l'exemple de docs/format-programme.md est accepté tel quel (4 modèles, 8 séances)", () => {
  const doc = readFileSync(new URL("../docs/format-programme.md", import.meta.url), "utf8");
  const json = /```json\n([\s\S]*?)\n```/.exec(doc)?.[1];
  assert.ok(json, "bloc ```json absent de la documentation");
  const r = L.parseProgram(json);
  assert.ok(r.ok, r.ok ? "" : r.errors.join(" / "));
  if (!r.ok) return;
  assert.equal(r.program.models.length, 4);
  assert.equal(r.program.sessions.length, 8);
  const squat = r.program.models[0].exercises[0];
  assert.deepEqual([squat.sets, squat.target, squat.load, squat.restSec, squat.note], [4, 8, 40, 90, "Dos droit, talons au sol"]);
  assert.equal(r.program.models[1].exercises[0].target, 300 + 600 + 300);
  assert.equal(r.program.models[2].exercises[0].target, 5000);
  assert.equal(r.program.models[3].exercises[0].intervals?.sound, "gong");
  assert.equal(L.datedSessions(r.program, "2026-12-07")[0].date, "2026-12-07");
});

console.log(`${passed} groupes au total (avec lots 3 et 4)`);

t("phase A2 : écran plein au réveil — prochain matin pas fait, à l'heure exacte du rappel", () => {
  const m = { ...L.DEFAULT_MORNING, enabled: true, time: "07:30" };
  const d = empty();
  // Avant l'heure : aujourd'hui à 07:30.
  let w = L.wakeScreenTarget(d, m, new Date(2026, 11, 7, 6, 0));
  assert.equal(w?.day, "2026-12-07");
  assert.equal(w?.at.getHours(), 7);
  assert.equal(w?.at.getMinutes(), 30);
  // Heure passée (même si les rappels répétés restent) : pas d'écran plein en retard, c'est le lendemain.
  w = L.wakeScreenTarget(d, m, new Date(2026, 11, 7, 7, 45));
  assert.equal(w?.day, "2026-12-08");
  // Check-in d'aujourd'hui fait avant l'heure : écran du lendemain.
  d.sleep["2026-12-07"] = { date: "2026-12-07", bed: "23:00", wake: "06:50", quality: 3, awakenings: null };
  d.morning["2026-12-07"] = { date: "2026-12-07", mood: null, energy: 3, note: "", answers: {}, priorityKept: null };
  assert.equal(L.wakeScreenTarget(d, m, new Date(2026, 11, 7, 7, 0))?.day, "2026-12-08");
  // Check-in du lendemain déjà fait aussi (cas limite) : le surlendemain.
  d.sleep["2026-12-08"] = { date: "2026-12-08", bed: "23:00", wake: "06:50", quality: 3, awakenings: null };
  d.morning["2026-12-08"] = { date: "2026-12-08", mood: null, energy: 3, note: "", answers: {}, priorityKept: null };
  assert.equal(L.wakeScreenTarget(d, m, new Date(2026, 11, 7, 7, 0))?.day, "2026-12-09");
  // Passage de mois et d'année.
  assert.equal(L.wakeScreenTarget(empty(), m, new Date(2026, 11, 31, 9, 0))?.day, "2027-01-01");
  // Rappel du matin coupé : jamais d'écran plein.
  assert.equal(L.wakeScreenTarget(empty(), { ...m, enabled: false }, new Date(2026, 11, 7, 6, 0)), null);
});
console.log(`${passed} groupes au total (avec écran plein au réveil)`);

// ——— Lot 5 : Semaine, Analyse, Journal ———
const night = (date: string, bed: string, wake: string) => ({ date, bed, wake, quality: null, awakenings: null });
const evening = (date: string, mood: L.Mood | null, energy: L.Energy | null, text = "") => ({ date, mood, energy, text });
const morningOf = (date: string, energy: L.Energy | null, answers: Record<string, string> = {}) => ({ date, mood: null, energy, note: "", answers, priorityKept: null });
const seance = (id: string, date: string, done = false): L.Slot => ({ id, date, start: "18:00", end: "19:00", title: "Séance", habitId: null, ruleId: null, done, kind: "seance" });

t("lot 5 : résumé d'un jour (sommeil, énergie, humeur, sport, habitudes, étiquettes)", () => {
  const d = empty();
  const k = "2026-12-07";
  d.habits = [{ id: "h1", name: "Lecture", perWeek: 7 }, { id: "h2", name: "Méditer", perWeek: 7 }, { id: "h3", name: "Vieille", perWeek: 7, archived: true }];
  d.checks[k] = ["h1", "h3"];
  d.sleep[k] = night(k, "23:30", "06:10");
  d.morning[k] = morningOf(k, 3, { q1: "Réunion #Rush" });
  d.journal[k] = evening(k, 1, 1, "Journée lourde #mal-de-tête #stress");
  d.notes[k] = [{ id: "n", date: k, time: "12:00", text: "pause #stress" }];
  d.slots[k] = [seance("s1", k), seance("s2", k, true)];
  d.workouts = [{ id: "w", slotId: "s1", date: k, programId: null, planId: null, durationSec: 45 * 60, rpe: null }];
  const s = L.daySummary(d, k);
  assert.equal(s.sleepMin, 400);
  assert.equal(s.energyAm, 3);
  assert.equal(s.mood, 1);
  assert.ok(s.sport);
  assert.equal(s.sportMin, 45);
  assert.equal(s.sessionsPlanned, 2);
  assert.equal(s.sessionsDone, 2); // une séance finie (s1), un bloc coché (s2)
  assert.equal(s.habitsDone, 1); // l'archivée ne compte pas
  assert.equal(s.habitsTotal, 2);
  assert.deepEqual(s.tags.sort(), ["mal-de-tête", "rush", "stress"]); // sans doublon, minuscules
  // Séance cochée sans durée, aucune habitude : « Séance faite ».
  // Jour vide : tout est absent, rien ne casse.
  const e = L.daySummary(empty(), k);
  assert.deepEqual([e.sleepMin, e.energyAm, e.mood, e.sport, e.sportMin, e.habitsTotal], [null, null, null, false, null, 0]);
  // Couleurs du sommeil et durées compactes.
  assert.deepEqual([4 * 60, 5 * 60 + 30, 6 * 60 + 10, 6 * 60 + 45, 7 * 60, 10 * 60].map(L.sleepLevel), [0, 1, 2, 3, 4, 4]);
  assert.deepEqual([45, 60, 400, 125].map(L.compactDuration), ["45'", "1h", "6h40", "2h05"]);
  assert.ok(L.isHardMood(1) && L.isHardMood(0) && !L.isHardMood(2) && !L.isHardMood(null));
});

t("lot 5 : ce qui pèse sur l'humeur (facteurs ≥ 4 jours, top 6, écart signé)", () => {
  const d = empty();
  const today = "2026-12-20";
  d.habits = [{ id: "h", name: "Marche", perWeek: 7 }];
  // 10 jours : les 5 premiers avec séance et marche, humeur 3 ; les 5 suivants avec #rush, humeur 1.
  for (let i = 0; i < 10; i++) {
    const k = L.addDays("2026-12-01", i);
    const good = i < 5;
    d.journal[k] = evening(k, good ? 3 : 1, null, good ? "" : "#Rush");
    if (good) {
      d.slots[k] = [seance(`s${i}`, k, true)];
      d.checks[k] = ["h"];
    } else d.fails[k] = ["h"];
  }
  // #rare : 3 jours seulement → ignoré.
  for (const i of [0, 1, 2]) d.journal[L.addDays("2026-12-01", i)].text += " #rare";
  const f = L.moodFactors(d, "2026-11-21", today);
  const byKey = Object.fromEntries(f.map((x) => [x.key, x]));
  assert.equal(byKey.sport.delta, 2);
  assert.equal(byKey["habit:h"].delta, 2);
  assert.equal(byKey["tag:rush"].delta, -2);
  assert.equal(byKey["tag:rush"].label, "#rush");
  assert.equal(byKey["tag:rush"].days.length, 5);
  assert.equal(byKey["tag:rush"].days[0], "2026-12-10"); // le plus récent d'abord
  assert.ok(!byKey["tag:rare"]);
  assert.ok(!byKey["short-night"]); // aucune nuit notée
  assert.equal(L.signed(0.8), "+0,8");
  assert.equal(L.signed(-1.25), "−1,3");
  assert.equal(L.signed(0), "0,0");
  // Top 6 au plus, triés par force.
  for (let i = 0; i < 8; i++) for (let j = 0; j < 10; j++) d.journal[L.addDays("2026-12-01", j)].text += j % 2 === i % 2 ? ` #t${i}` : "";
  const many = L.moodFactors(d, "2026-11-21", today);
  assert.equal(many.length, 6);
  assert.ok(many.every((x, i) => i === 0 || Math.abs(many[i - 1].delta) >= Math.abs(x.delta)));
  assert.deepEqual(L.moodFactors(empty(), "2026-11-21", today), []);
});

t("lot 5 : jours difficiles, 30 jours, période et bandeau", () => {
  const d = empty();
  const today = "2026-12-10";
  d.journal["2026-12-08"] = evening("2026-12-08", 1, null, "#dispute");
  d.journal["2026-12-05"] = evening("2026-12-05", 3, null);
  d.journal["2026-12-02"] = evening("2026-12-02", 0, null);
  d.sleep["2026-12-08"] = night("2026-12-08", "00:30", "05:45");
  d.notes["2026-12-07"] = [{ id: "n", date: "2026-12-07", time: "21:00", text: "#Alcool" }];
  d.slots["2026-12-07"] = [seance("a", "2026-12-07")];
  d.slots["2026-12-08"] = [seance("b", "2026-12-08"), seance("c", "2026-12-08", true)];
  const h = L.hardDays(d, "2026-11-11", today, today);
  assert.deepEqual(h.map((x) => x.day), ["2026-12-08", "2026-12-02"]);
  assert.equal(h[0].sleepMin, 315);
  assert.equal(h[0].skippedBefore, 1);
  assert.equal(h[0].skipped, 1);
  assert.deepEqual(h[0].tagsBefore, ["alcool"]);
  assert.deepEqual(h[0].tags, ["dispute"]);
  assert.equal(h[1].sleepMin, null);
  // Séance du jour même pas encore faite : pas « sautée ».
  d.slots[today] = [seance("t", today)];
  d.journal[today] = evening(today, 0, null);
  assert.equal(L.hardDays(d, today, today, today)[0].skipped, 0);
  // 30 jours : du plus ancien au plus récent, aujourd'hui compris.
  const g = L.glance(d, today);
  assert.equal(g.length, 30);
  assert.equal(g[29].day, today);
  assert.equal(g[0].day, "2026-11-11");
  assert.equal(g.find((p) => p.day === "2026-12-08")!.sport, true);
  assert.equal(L.glanceIndex(30, 0), 0);
  assert.equal(L.glanceIndex(30, 1), 29);
  assert.equal(L.glanceIndex(30, 1.4), 29);
  assert.equal(L.glanceIndex(30, -0.2), 0);
  assert.equal(L.glanceIndex(30, 0.5), 15);
  // Période : 30 j = aujourd'hui et les 29 jours d'avant ; « Tout » part de la première donnée.
  assert.equal(L.periodStart(d, "30", today), "2026-11-11");
  assert.equal(L.periodStart(d, "90", today), "2026-09-12");
  assert.equal(L.periodStart(d, "all", today), "2026-12-02");
  assert.equal(L.periodStart(empty(), "all", today), today);
  assert.equal(L.moodDays(d, "2026-11-11", today).length, 4);
  assert.ok(L.moodDays(d, "2026-11-11", today).length < L.RELIABLE_DAYS); // bandeau affiché
});

t("lot 31 : extrait de la note du soir et points communs des jours difficiles", () => {
  assert.equal(L.noteExcerpt("  Journée\n\nlongue  #stress "), "Journée longue #stress");
  assert.equal(L.noteExcerpt("Trop de #stress"), "Trop de #stress");
  for (const x of [undefined, null, "", " \n ", "#mal-de-tête #Été", "#stress, #été."]) assert.equal(L.noteExcerpt(x), null);
  const d = empty();
  const today = "2026-12-20";
  const hard = ["2026-12-02", "2026-12-06", "2026-12-10", "2026-12-14"];
  for (const k of hard) d.journal[k] = evening(k, 1, null);
  const points = () => L.commonPoints(L.hardDays(d, "2026-12-01", today, today));
  const lines = () => points()!.map((p) => `${p.label} ${p.count} sur ${p.total}`);
  assert.deepEqual(points(), []); // rien en commun
  // Nuits : la 4e n'est pas notée, elle ne compte pas dans le total ; 6 h pile n'est pas une nuit courte.
  d.sleep[hard[0]] = night(hard[0], "00:00", "05:59");
  assert.deepEqual(lines(), []); // une seule fois : pas un point commun
  d.sleep[hard[1]] = night(hard[1], "00:00", "05:00");
  d.sleep[hard[2]] = night(hard[2], "00:00", "06:00");
  assert.deepEqual(lines(), ["Nuit de moins de 6 h 2 sur 3"]);
  // Séance sautée la veille et le jour même : un seul jour compté.
  d.slots["2026-12-05"] = [seance("a", "2026-12-05")];
  d.slots[hard[1]] = [seance("b", hard[1])];
  d.slots[hard[3]] = [seance("c", hard[3])];
  // Étiquette à tiret, accent et majuscules : la veille compte, et une seule fois si elle est là les deux jours.
  d.journal[hard[0]].text = "Dur #Mal-De-Tête";
  d.journal["2026-12-01"] = evening("2026-12-01", 3, null, "#mal-de-tête");
  d.journal["2026-12-05"] = evening("2026-12-05", 3, null, "#mal-de-tête");
  d.journal[hard[2]].text = "#mal-de-tête #rare";
  assert.deepEqual(lines(), ["#mal-de-tête 3 sur 4", "Nuit de moins de 6 h 2 sur 3", "Séance sautée la veille ou le jour même 2 sur 4"]);
  // Au plus 5 lignes ; sous la moitié, rien ; moins de 4 jours difficiles, pas de carte.
  for (const k of hard) d.journal[k].text = "#a #b #c #d #e #f";
  assert.deepEqual(points()!.map((p) => p.label), ["#a", "#b", "#c", "#d", "#e"]);
  delete d.journal[hard[3]];
  assert.equal(points(), null);
});

t("lot 5 : sport sur la période (séances, période précédente, progression, semaines)", () => {
  const d = empty();
  d.measureTypes = [{ id: "mt", name: "Squat", unit: "", kind: "nombre" }];
  d.programs = [{ id: "p", name: "Jambes", exercises: [{ id: "e", name: "Squat", kind: "reps", sets: 3, target: 10, restSec: 60, measureTypeId: "mt", load: 40 }] }];
  const add = (k: string, load: number, id: string) => {
    d.slots[k] = [seance(id, k, true)];
    d.workouts.push({ id: `w${id}`, slotId: id, date: k, programId: "p", planId: null, durationSec: 40 * 60, rpe: null });
    d.measures[k] = [{ id: `m${id}`, date: k, typeId: "mt", value: 10, time: "18:10", slotId: id, load }];
  };
  add("2026-11-20", 35, "a"); // période précédente
  add("2026-12-02", 40, "b");
  add("2026-12-06", 45, "c");
  const s = L.sportStats(d, "2026-12-01", "2026-12-14");
  assert.equal(s.sessions, 2);
  assert.equal(s.previous, 1);
  assert.equal(s.totalMin, 80);
  assert.deepEqual(s.exercises, [{ typeId: "mt", name: "Squat", line: "1 × 10 à 40 kg → 1 × 10 à 45 kg", delta: { text: "+5 kg", trend: 1 }, times: 2 }]);
  assert.equal(s.weeks.length, 3); // 30 nov., 7 déc., 14 déc.
  assert.equal(s.weeks[0].sessions, 2);
  assert.equal(s.weeks[0].minutes, 80);
  const none = L.sportStats(empty(), "2026-12-01", "2026-12-14");
  assert.deepEqual([none.sessions, none.previous, none.exercises.length], [0, 0, 0]);
});

t("lot 32 : progression d'un exercice (séries × reps, charge, durée, distance, écart en clair)", () => {
  type Sets = [value: number, load?: number][];
  /** Une séance finie par jour, puis la ligne de l'exercice sur la période. */
  const trend = (kind: "reps" | "duree" | "distance" | "intervalles", days: Sets[], unfinished?: Sets) => {
    const d = empty();
    d.measureTypes = [{ id: "mt", name: "Exo", unit: "", kind: "nombre" }];
    d.programs = [{ id: "p", name: "P", exercises: [{ id: "e", name: "Exo", kind, sets: 4, target: 8, restSec: 60, measureTypeId: "mt" }] }];
    [...days, ...(unfinished ? [unfinished] : [])].forEach((sets, i) => {
      const k = `2026-12-0${i + 1}`;
      d.workouts.push({ id: `w${i}`, slotId: `s${i}`, date: k, programId: "p", planId: null, durationSec: i < days.length ? 1800 : null, rpe: null });
      d.measures[k] = sets.map(([value, load], n) => ({ id: `m${i}-${n}`, date: k, typeId: "mt", value, time: "18:10", slotId: `s${i}`, load: load ?? null }));
    });
    const [e] = L.sportStats(d, "2026-12-01", "2026-12-14").exercises;
    return [e.line, e.delta?.text ?? null, e.delta?.trend ?? null, e.times];
  };
  const x = (n: number, value: number, load?: number): Sets => Array.from({ length: n }, () => [value, load]);
  // Fin du lot : une hausse de reps à charge égale est un progrès.
  assert.deepEqual(trend("reps", [x(4, 8, 39), x(4, 9, 39), x(4, 10, 39)]), ["4 × 8 → 4 × 10 à 39 kg", "+2 rép.", 1, 3]);
  assert.deepEqual(trend("reps", [x(4, 8, 39), x(4, 8, 39)]), ["4 × 8 à 39 kg", "stable", 0, 2]);
  assert.deepEqual(trend("reps", [x(4, 8, 39)]), ["4 × 8 à 39 kg", null, null, 1]);
  assert.deepEqual(trend("reps", [x(4, 8, 40), x(4, 8, 42.5)]), ["4 × 8 à 40 kg → 4 × 8 à 42,5 kg", "+2,5 kg", 1, 2]);
  // Charge en hausse, reps en baisse : les deux, sans conclure.
  assert.deepEqual(trend("reps", [x(4, 10, 39), x(4, 8, 44)]), ["4 × 10 à 39 kg → 4 × 8 à 44 kg", "+5 kg · −2 rép.", 0, 2]);
  assert.deepEqual(trend("reps", [x(4, 10, 39), x(3, 8, 39)]), ["4 × 10 → 3 × 8 à 39 kg", "−1 série · −2 rép.", -1, 2]);
  assert.deepEqual(trend("reps", [x(3, 10), x(5, 10)]), ["3 × 10 → 5 × 10", "+2 séries", 1, 2]);
  assert.deepEqual(trend("reps", [x(3, 10), x(3, 10, 5)]), ["3 × 10 → 3 × 10 à 5 kg", "+5 kg", 1, 2]);
  // Séries inégales : étendue, et écart sur le total.
  assert.deepEqual(trend("reps", [[[8, 39], [8, 39], [6, 39]], x(3, 8, 39)]), ["3 × 6–8 → 3 × 8 à 39 kg", "+2 rép. au total", 1, 2]);
  assert.deepEqual(trend("reps", [[[8, 35], [8, 39]], x(2, 8, 39)]), ["2 × 8 à 35–39 kg → 2 × 8 à 39 kg", "+32 kg soulevés au total", 1, 2]);
  // Durée, intervalles et distance dans leur unité.
  assert.deepEqual(trend("duree", [x(3, 45), x(3, 75)]), ["3 × 45 s → 3 × 1 min 15", "+30 s", 1, 2]);
  assert.deepEqual(trend("intervalles", [x(1, 600), x(1, 480)]), ["10 min → 8 min", "−2 min", -1, 2]);
  assert.deepEqual(trend("distance", [x(1, 5000), x(1, 6500)]), ["5 km → 6,5 km", "+1,5 km", 1, 2]);
  // Une séance en cours (1 série notée sur 4) ne compte pas.
  assert.deepEqual(trend("reps", [x(4, 8, 39), x(4, 10, 39)], x(1, 10, 39)), ["4 × 8 → 4 × 10 à 39 kg", "+2 rép.", 1, 2]);
});

t("lot 33 : détail d'un exercice (record, courbe, prévu gardé, fusion, exercice retiré des modèles)", () => {
  const d = empty();
  d.measureTypes = ["mt", "old"].map((id) => ({ id, name: id === "mt" ? "Tirage" : "Tirage serré", unit: "", kind: "nombre" as const, mergedInto: id === "old" ? "mt" : null }));
  // Aucun modèle n'a plus l'exercice : son genre vient du prévu des séances.
  const add = (k: string, sets: [number, number?][], planned: L.PlannedExercise[] | null, durationSec: number | null = 1800) => {
    d.workouts.push({ id: `w${k}`, slotId: k, date: k, programId: "p", planId: null, durationSec, rpe: null, planned });
    d.measures[k] = sets.map(([value, load], n) => ({ id: `${k}-${n}`, date: k, typeId: "mt", value, time: "18:10", slotId: k, load: load ?? null }));
  };
  const plan = (typeId: string, sets: number, target: number, load: number | null): L.PlannedExercise => ({ typeId, kind: "reps", sets, target, load });
  add("2026-10-01", [[6, 50]], null);
  add("2026-12-01", [[10, 39], [8, 39]], null);
  add("2026-12-05", [[10, 39], [10, 39]], [plan("old", 2, 10, 39)]); // prévu sous l'ancien nom, fusionné depuis
  add("2026-12-08", [[12, 50], [12, 50]], [plan("mt", 1, 12, 50), plan("mt", 1, 15, null)]);
  add("2026-12-09", [[12, 50]], [plan("mt", 2, 12, 50)]);
  add("2026-12-10", [[1, 200]], [plan("mt", 2, 12, 50)], null); // pas finie
  const x = L.exerciseDetail(d, "mt", "2026-11-15", "2026-12-14")!;
  assert.deepEqual([x.name, x.metric, x.unknownPlan], ["Tirage", "Volume", true]);
  assert.deepEqual(x.record, { text: "12 rép. à 50 kg", date: "2026-12-08" }); // premier jour où il est atteint
  assert.deepEqual(x.sessions.map((s) => [s.date, s.value, s.valueText, s.done, s.planned]), [
    ["2026-12-01", 702, "702 kg", "2 × 8–10 à 39 kg", null],
    ["2026-12-05", 780, "780 kg", "2 × 10 à 39 kg", "2 × 10 à 39 kg"],
    ["2026-12-08", 1200, "1\u00a0200 kg", "2 × 12 à 50 kg", "1 × 12 à 50 kg + 1 × 15"],
    ["2026-12-09", 600, "600 kg", "1 × 12 à 50 kg", "2 × 12 à 50 kg"],
  ]);
  // Une séance sans charge parmi les autres : total des répétitions, sinon la courbe tomberait à 0.
  add("2026-12-11", [[20]], []);
  const mixed = L.exerciseDetail(d, "mt", "2026-12-09", "2026-12-14")!;
  assert.deepEqual([mixed.metric, mixed.unknownPlan, ...mixed.sessions.map((s) => [s.valueText, s.planned])], ["Répétitions", false, ["12 rép.", "2 × 12 à 50 kg"], ["20 rép.", null]]);
  // Rien sur la période : le record reste ; jamais fait : null.
  const none = L.exerciseDetail(d, "mt", "2026-12-12", "2026-12-14")!;
  assert.deepEqual([none.record.date, none.sessions, none.unknownPlan], ["2026-12-08", [], false]);
  assert.equal(L.exerciseDetail(d, "autre", "2026-12-01", "2026-12-14"), null);
});

t("lot 30 : tuiles de l'accueil Analyse (accords, avant, dernier jour difficile, période)", () => {
  const sport = (sessions: number, previous: number, p: "30" | "90" | "all" = "30") => {
    const x = L.sportTile({ sessions, previous }, p);
    return `${x.value} ${x.unit} · ${x.line}`;
  };
  assert.equal(sport(12, 10), "12 séances · 2 de plus qu’avant");
  assert.equal(sport(1, 4, "90"), "1 séance · 3 de moins qu’avant");
  assert.equal(sport(5, 5), "5 séances · autant qu’avant");
  assert.equal(sport(0, 0), "0 séance · aucune sur la période");
  assert.equal(sport(0, 2), "0 séance · 2 de moins qu’avant");
  assert.equal(sport(40, 0, "all"), "40 séances · depuis le début"); // rien avant : pas de comparaison trompeuse
  const mood = (days: string[]) => {
    const x = L.moodTile(days.map((day) => ({ day })), "2026-12-22");
    return `${x.value} ${x.unit} · ${x.line}`;
  };
  assert.equal(mood(["2026-12-17", "2026-12-08", "2026-12-02"]), "3 jours difficiles · dernier : jeu. 17");
  assert.equal(mood(["2026-11-30"]), "1 jour difficile · dernier : lun. 30 nov.");
  assert.equal(mood(["2025-12-17"]), "1 jour difficile · dernier : mer. 17 déc.");
  assert.equal(mood([]), "0 jour difficile · aucun sur la période");
  assert.deepEqual(["30", "90", "all", undefined, "7", ["90"]].map(L.parsePeriod), ["30", "90", "all", "30", "30", "30"]);
});

/** Lot 56a : une habitude suivie depuis `createdOn`, faite aux jours `held`. */
const tracked = (createdOn: string, perWeek: number, held: string[], today: string, failed: string[] = []) => {
  const d = empty();
  d.habits.push({ id: "h", name: "Lire", perWeek, createdOn });
  for (const k of held) d.checks[k] = ["h"];
  for (const k of failed) d.fails[k] = ["h"];
  return { d, track: L.habitTracks(d, today)[0] };
};

t("lots 49b et 56a : fait, échec, pas noté et pas suivi, en semaine et au calendrier", () => {
  const today = "2026-11-25"; // mercredi ; lundi 23
  const d = empty();
  d.habits.push({ id: "lire", name: "Lire", perWeek: 5, createdOn: "2026-11-10" }, { id: "vieille", name: "Vieille", perWeek: 7, createdOn: "2024-01-15" }, { id: "archivée", name: "Archivée", perWeek: 7, createdOn: "2026-01-01", archived: true });
  for (const k of ["2026-11-10", "2026-11-11", "2026-11-23"]) d.checks[k] = ["lire"];
  d.fails["2026-11-24"] = ["lire"];
  const tracks = L.habitTracks(d, today);
  assert.deepEqual(tracks.map((x) => x.habit.id), ["lire", "vieille"]); // sans routine, sans archivée
  const [lire, vieille] = tracks;

  // Aujourd'hui vide, jours à venir jamais « pas notés » ; une autre semaine par n'importe lequel de ses jours.
  assert.deepEqual(L.weekMarks(lire, today, today).map((x) => x.mark), ["fait", "echec", "vide", "hors", "hors", "hors", "hors"]);
  assert.deepEqual(L.weekMarks(lire, "2026-11-12", today).map((x) => x.mark), ["hors", "fait", "fait", "vide", "vide", "vide", "vide"]);

  // Calendrier : le 1er novembre 2026 est un dimanche ; on remonte jusqu'au mois de création, jamais dans l'avenir.
  const nov = L.monthCalendar(lire, "2026-11-01", today);
  assert.deepEqual([nov.blanks, nov.days.length, nov.previous, nov.next], [6, 30, false, false]);
  assert.deepEqual([8, 9, 22, 23, 24, 25].map((i) => nov.days[i].mark), ["hors", "fait", "fait", "echec", "vide", "hors"]);
  const old = L.monthCalendar(vieille, "2024-01-01", today);
  assert.deepEqual([old.blanks, old.previous, old.next], [0, false, true]);
  assert.equal(L.monthCalendar(vieille, "2026-11-01", today).previous, true);

  // Routine : en tête ; une étape sautée est un échec les jours passés, pas encore aujourd'hui.
  const step = { ...L.habitStep("lire"), label: "Lire" } as never;
  for (const k of ["2026-11-23", "2026-11-24", today]) d.routineDays[k] = [step];
  const routine = L.habitTracks(d, today)[0];
  assert.equal(routine.habit.id, L.ROUTINE_ID);
  assert.deepEqual(L.weekMarks(routine, today, today).map((x) => x.mark), ["fait", "echec", "vide", "hors", "hors", "hors", "hors"]);
});

t("lot 56a : chemin de 66 jours à 0, 1, 65, 66 et 70 jours ; un jour raté ne fait pas reculer", () => {
  const today = "2026-12-27";
  const days = (n: number) => L.range(L.addDays(today, 1 - n), today).slice(0, n);
  const at = (n: number, failed: string[] = []) => {
    const { track } = tracked("2026-09-01", 7, n ? days(n) : [], today, failed);
    const done = L.doneDays(track, today);
    return [done, L.pathShare(done)];
  };
  assert.deepEqual(at(0), [0, 0]);
  assert.deepEqual(at(1), [1, 1 / 66]);
  assert.deepEqual(at(65), [65, 65 / 66]);
  assert.deepEqual(at(66), [66, 1]);
  assert.deepEqual(at(70), [70, 1]);
  assert.deepEqual(at(1, ["2026-12-20", "2026-12-21"]), [1, 1 / 66]);
  assert.deepEqual([L.pathPoint(0), L.pathPoint(1)], [{ x: 34, y: 138 }, { x: 352, y: 52 }]); // le bas du chemin et le drapeau des images
});

t("lot 56a : jours faits face à l'objectif ramené aux jours suivis, et la moins faite", () => {
  const today = "2026-12-27"; // dimanche ; lundi 21
  // Commencée le 4 : 24 jours suivis en décembre.
  const lire = tracked("2026-12-04", 7, ["2026-12-06", "2026-12-18", "2026-12-20", "2026-12-26"], today).track;
  const month = (x: L.HabitTrack, perWeek: number) => L.countDays(L.monthCalendar(x, "2026-12-01", today).days, perWeek);
  assert.deepEqual(month(lire, 7), { held: 4, failed: 0, blank: 20, total: 24, goal: 24 });
  // Visée 4 fois par semaine : 24 jours suivis → 14 ; une semaine → 4 ; commencée samedi → 1.
  assert.equal(month(lire, 4).goal, 14);
  assert.deepEqual([L.countDays(L.weekMarks(lire, today, today), 4).goal, L.countDays(L.weekMarks(tracked("2026-12-26", 4, [], today).track, today, today), 4).goal], [4, 1]);
  assert.equal(L.countDays(L.weekMarks(tracked("2026-12-27", 1, [], today).track, today, today), 1).goal, 1); // jamais 0
  // Pas encore suivie : ni soleil, ni « moins faite ».
  const none = L.countDays(L.weekMarks(lire, "2026-11-30", "2026-11-30"), 7);
  assert.deepEqual([none.total, none.goal, L.heldLevel(none)], [0, 0, null]);
  const count = (held: number, goal: number): L.DayCount => ({ held, failed: 0, blank: 0, total: 7, goal });
  assert.equal(L.heldLevel(count(5, 4)), 1); // au-delà de l'objectif, le soleil ne monte plus
  assert.equal(L.leastDone([none, count(3, 7), count(2, 4), count(3, 7)]), 1);
  assert.equal(L.leastDone([none]), -1);
});

t("lot 56a : on complète les 7 derniers jours, pas le 8e, ni avant le début, ni la routine", () => {
  const today = "2026-12-27";
  const { d, track } = tracked("2026-12-01", 7, ["2026-12-21"], today);
  assert.deepEqual(["2026-12-20", "2026-12-21", "2026-12-22", today, "2026-12-28"].map((k) => L.canFill(track, k, today)), [false, true, true, true, false]);
  assert.equal(L.canFill(tracked("2026-12-26", 7, [], today).track, "2026-12-25", today), false);
  d.routineDays["2026-12-26"] = [{ ...L.habitStep("h"), label: "Lire" } as never];
  assert.equal(L.canFill(L.habitTracks(d, today)[0], "2026-12-26", today), false);
});

t("lot 56a : cinq habitudes au plus, archivées et ancrées non comptées", () => {
  const today = "2026-12-27";
  const habits = (n: number): L.Habit[] => Array.from({ length: n }, (_, i) => ({ id: `h${i}`, name: `H${i}`, perWeek: 7, createdOn: "2026-12-01" }));
  const old: L.Habit = { id: "x", name: "X", perWeek: 7, createdOn: "2026-12-01", archived: true };
  assert.deepEqual([4, 5, 6].map((n) => L.habitsFull({ ...empty(), habits: [...habits(n), old] }, today)), [false, true, true]);
  assert.equal(L.habitsFull({ ...empty(), habits: [...habits(4), { ...old, archived: false, anchored: true }] }, today), false);
});

/** `n` jours de suite jusqu'à `last` compris. */
const runOf = (n: number, last: string) => L.range(L.addDays(last, 1 - n), last);

t("lot 56b : paliers à 21, 22 et 44 jours, noms, unité au singulier", () => {
  const today = "2026-12-27";
  const ramp = { from: 5, to: 20, unit: "pages" };
  assert.deepEqual([L.rampSteps(ramp), L.rampSteps({ from: 10, to: 40 }), L.rampSteps({ from: 1, to: 2 })], [[5, 10, 20], [10, 20, 40], [1, 1, 2]]);
  assert.deepEqual([0, 21, 22, 43, 44, 66, 200].map(L.stageAt), [0, 0, 1, 1, 2, 2, 2]);
  const h: L.Habit = { id: "h", name: "Lire", perWeek: 7, after: "le dîner", ramp };
  assert.deepEqual([21, 22, 44].map((n) => L.labelAt(h, n)), ["Lire 5 pages, après le dîner", "Lire 10 pages, après le dîner", "Lire 20 pages, après le dîner"]);
  assert.equal(L.labelAt({ id: "n", name: "NFP", perWeek: 7 }, 50), "NFP");
  assert.deepEqual([L.quantity(1, "pages"), L.quantity(2, "pages"), L.quantity(1, "fois"), L.quantity(1, "L d’eau"), L.quantity(1, "verres d’eau")], ["1 page", "2 pages", "1 fois", "1 L d’eau", "1 verre d’eau"]);

  // Le soir : cocher le 22e jour ne change pas le palier demandé ce soir-là ; le suivant commence le lendemain.
  const d = { ...empty(), habits: [h] };
  for (const k of runOf(22, today)) d.checks[k] = ["h"];
  assert.equal(L.eveningHabits(d, today, [])[0].name, "Lire 5 pages, après le dîner");
  assert.equal(L.eveningHabits(d, L.addDays(today, 1), [])[0].name, "Lire 10 pages, après le dîner");
  // Dans la routine du matin : le palier, sans le moment.
  assert.equal(L.morningChecklist(d, L.addDays(today, 1), { routine: [L.habitStep("h")] })[0].label, "Lire 10 pages");
});

t("lot 56b : la quantité du nom remplit les paliers", () => {
  assert.deepEqual(L.splitQuantity("Lire 20 pages"), { name: "Lire", to: 20, unit: "pages" });
  assert.deepEqual(L.splitQuantity("Méditer 30min"), { name: "Méditer", to: 30, unit: "min" });
  assert.deepEqual(L.splitQuantity("Boire 2 L d’eau"), { name: "Boire", to: 2, unit: "L d’eau" });
  assert.deepEqual(["NFP", "Morning push ups", "20 pages", "Boire 2,5 L", "Se coucher à 22 h", "Demi-tour 4", ""].map(L.splitQuantity), Array(7).fill(null));
  const h = (name: string, ramp: L.Ramp | null = null): L.Habit => ({ id: "h", name, perWeek: 7, ramp });
  assert.deepEqual([h("Lire 20 pages"), h("Lire 1 page"), h("NFP"), h("Lire 20 pages", { from: 1, to: 2, unit: "x" })].map(L.lighterStart), ["5 pages", null, null, null]);
  const on = L.toggleSmall({ ...L.NEW_HABIT, name: "Lire 20 pages" }, null);
  assert.deepEqual([on.draft.name, on.draft.from, on.draft.to, on.draft.unit], ["Lire", "5", "20", "pages"]);
  assert.deepEqual(L.toggleSmall(on.draft, on.was), { draft: { ...L.NEW_HABIT, name: "Lire 20 pages" }, was: null });
  // Paliers écrits à la main : éteindre puis rallumer les garde.
  const hand = { ...L.NEW_HABIT, name: "Lire", small: true, from: "3", to: "9", unit: "pages" };
  assert.deepEqual(L.toggleSmall(L.toggleSmall(hand, null).draft, null).draft, hand);
});

t("lot 56b : la fiche — chemin remis à zéro, départ trop grand, nom déjà pris, reprise, place à faire", () => {
  const today = "2026-12-27";
  const lire: L.Habit = { id: "lire", name: "Lire 20 pages", perWeek: 7, createdOn: "2026-12-04" };
  const d = { ...empty(), habits: [lire] };
  for (const k of ["2026-12-06", "2026-12-18", "2026-12-20", "2026-12-26"]) d.checks[k] = ["lire"];
  const start = L.habitDraft(lire);
  const small = L.toggleSmall(start, null).draft;
  const plan = (x: L.HabitDraft, h: L.Habit | null = lire, data = d) => L.habitPlan(data, x, h, h ? L.habitDraft(h) : L.NEW_HABIT, today);

  assert.equal(plan(start).canSave, false); // rien de changé
  assert.equal(plan(start).path.done, 4);
  const p = plan(small);
  assert.deepEqual([p.canSave, p.fields.name, p.fields.ramp, p.fields.pathFrom, p.path], [true, "Lire", { from: 5, to: 20, unit: "pages" }, today, { done: 0, steps: ["5 pages", "10 pages", "20 pages"], anchored: false }]);
  assert.equal(p.say, "Le chemin repart à 0. Tes 4 jours faits restent au calendrier.");
  // Déjà fait aujourd'hui : ce jour appartient à l'ancien chemin.
  d.checks[today] = ["lire"];
  assert.equal(plan(small).fields.pathFrom, "2026-12-28");
  delete d.checks[today];
  // Changer les chiffres, ou retirer les paliers : le chemin continue.
  const ramped: L.Habit = { ...lire, name: "Lire", ramp: { from: 5, to: 20, unit: "pages" }, pathFrom: "2026-12-20" };
  const d2 = { ...d, habits: [ramped] };
  for (const x of [{ ...L.habitDraft(ramped), to: "30" }, { ...L.habitDraft(ramped), small: false }]) {
    const q = plan(x, ramped, d2);
    assert.deepEqual([q.canSave, q.fields.pathFrom, q.path.done], [true, "2026-12-20", 2]);
  }
  assert.deepEqual([["20", "20"], ["30", "20"], ["0", "20"], ["", "20"], ["5", ""]].map(([from, to]) => plan({ ...small, from, to }).canSave), Array(5).fill(false));
  assert.equal(plan({ ...small, unit: " " }).canSave, false);
  assert.equal(plan({ ...small, from: "20" }).say, "Le départ doit être plus petit que l’allure de croisière.");
  assert.equal(plan({ ...small, from: "19" }).canSave, true);
  assert.equal(plan({ ...start, name: "  " }).canSave, false);
  assert.equal(plan({ ...start, after: " Après  le dîner " }).fields.after, "le dîner");

  // Créer : nom d'une habitude suivie, refusé ; d'une habitude arrêtée, repris (majuscules et accents ignorés).
  const neuf = (name: string, more: Partial<L.HabitDraft> = {}) => ({ ...L.NEW_HABIT, name, ...more });
  assert.deepEqual([plan(neuf("LIRE  20 pages"), null).canSave, plan(neuf("LIRE  20 pages"), null).say], [false, "Tu suis déjà « Lire 20 pages »."]);
  const old: L.Habit = { id: "old", name: "Écrire-mal-de-tête", perWeek: 7, createdOn: "2026-11-01", archived: true, pauses: [{ from: "2026-12-01", to: null }] };
  const d3 = { ...d, habits: [lire, old], checks: { ...d.checks, "2026-11-20": ["old"], "2026-11-21": ["old"] } };
  const back = plan(neuf("ecrire-MAL-de-tete"), null, d3);
  assert.deepEqual([back.base?.id, back.canSave, back.path.done, back.say], ["old", true, 2, "Tu la reprends avec tes 2 jours faits."]);
  assert.equal(plan(neuf("ecrire-MAL-de-tete", { small: true, from: "1", to: "4", unit: "lignes" }), null, d3).say, "Tu la reprends. Le chemin repart à 0. Tes 2 jours faits restent au calendrier.");
  assert.equal(plan(neuf("Marcher"), null, d3).base, null);

  // La 6e, nouvelle ou reprise, demande d'en arrêter une ; modifier l'une des cinq, non.
  const five = { ...d3, habits: [lire, old, ...["a", "b", "c", "e"].map((id): L.Habit => ({ id, name: id, perWeek: 7, createdOn: "2026-12-01" }))] };
  assert.deepEqual([plan(neuf("Marcher"), null, five), plan(neuf("Écrire-mal-de-tête"), null, five), plan(small, lire, five)].map((x) => x.needsStop), [true, true, false]);
  // Une ancrée à qui on pose des paliers repart de zéro, donc reprend une place.
  const solid: L.Habit = { id: "s", name: "Méditer 20 min", perWeek: 7, createdOn: "2026-10-01", anchored: true };
  const six = { ...five, habits: [...five.habits, solid] };
  assert.deepEqual([L.toggleSmall(L.habitDraft(solid), null).draft, { ...L.habitDraft(solid), perWeek: 5 }].map((x) => [plan(x, solid, six).needsStop, plan(x, solid, six).fields.anchored]), [[true, false], [false, true]]);
});

t("lot 56b : ancrée à 66 jours faits et 70 % des 30 derniers jours, une fois pour toutes", () => {
  const today = "2026-12-27";
  const at = (perWeek: number, held: string[], habit: Partial<L.Habit> = {}) => {
    const { d } = tracked(L.addDays(today, -119), perWeek, held, today);
    Object.assign(d.habits[0], habit);
    return L.habitTracks(d, today)[0];
  };
  assert.deepEqual([65, 66].map((n) => at(7, runOf(n, today)).anchored), [false, true]);
  // 66 jours faits, dont 20 ou 21 sur les 30 derniers : le dernier est fait aujourd'hui.
  const spread = (recent: number) => [...runOf(66 - recent, L.addDays(today, -40)), ...runOf(recent, today)];
  assert.deepEqual([20, 21].map((n) => at(7, spread(n)).anchored), [false, true]);
  assert.deepEqual(L.heldLately(at(7, spread(20)), today), { held: 20, need: 21 });
  assert.equal(L.notYet({ held: 20, need: 21 }), "Pas encore ancrée\u00a0: 20 jours faits sur les 30 derniers, il en faut 21.");
  // Visée 4 fois par semaine : 17 jours sur 30, donc 12 suffisent.
  assert.deepEqual([11, 12].map((n) => at(4, spread(n)).anchored), [false, true]);
  // Elle retombe : elle garde son drapeau, son compte le dit.
  const fallen = at(7, runOf(70, L.addDays(today, -20)));
  assert.deepEqual([fallen.anchored, L.heldLately(fallen, today)], [true, { held: 11, need: 21 }]);
  // Aujourd'hui pas encore noté ne compte pas contre elle.
  assert.deepEqual(L.heldLately(at(7, runOf(30, L.addDays(today, -1))), today), { held: 30, need: 21 });
  // Reparti à zéro : les jours d'avant ne comptent plus. Un arrêt n'efface pas les jours ratés d'avant lui.
  assert.equal(at(7, runOf(80, today), { pathFrom: L.addDays(today, -10) }).anchored, false);
  const paused = [...runOf(60, L.addDays(today, -60)), ...runOf(5, L.addDays(today, -31)), today];
  assert.equal(at(7, paused, { pauses: [{ from: L.addDays(today, -30), to: L.addDays(today, -1) }] }).anchored, false);
  assert.deepEqual([L.pathTitle(65, false), L.pathTitle(66, false), L.pathTitle(70, false), L.pathTitle(70, true)], ["65 jours sur 66", "66 jours sur 66", "70 jours faits", "Ancrée"]);
});

t("lot 56b : « 2 jours sans », la plus longue absence d'abord", () => {
  const today = "2026-12-27";
  const y = (n: number) => L.addDays(today, -n);
  const gap = (perWeek: number, held: string[], failed: string[] = []) => L.daysWithout(tracked("2026-12-01", perWeek, held, today, failed).track, today);
  assert.deepEqual([gap(7, [y(2)]), gap(7, [y(3)]), gap(7, [y(3)], [y(1)]), gap(7, [y(3), today]), gap(6, [y(9)])], [1, 2, 2, 0, 0]);
  assert.equal(L.daysWithout(tracked(y(2), 7, [], today).track, today), 2); // jamais avant son début
  const d = empty();
  d.habits.push(...["a", "b", "c"].map((id): L.Habit => ({ id, name: id, perWeek: 7, createdOn: "2026-12-01" })));
  Object.assign(d.checks, { [y(1)]: ["a"], [y(3)]: ["b"], [y(5)]: ["c"] });
  assert.deepEqual(L.longestGap(L.habitTracks(d, today), today), { index: 2, days: 4 });
  d.checks[y(1)] = ["a", "b", "c"];
  assert.deepEqual(L.longestGap(L.habitTracks(d, today), today), { index: -1, days: 0 });
});

t("lot 56b : les jours d'arrêt ne sont pas « pas notés »", () => {
  const today = "2026-12-27";
  const { d } = tracked("2026-12-01", 7, ["2026-12-05", "2026-12-24"], today);
  d.habits[0].pauses = [{ from: "2026-12-05", to: "2026-12-23" }];
  const [track] = L.habitTracks(d, today);
  assert.deepEqual(["2026-12-04", "2026-12-05", "2026-12-06", "2026-12-23", "2026-12-24", "2026-12-25"].map((k) => L.markOf(track, k, today)), ["vide", "fait", "hors", "hors", "fait", "vide"]);
  assert.equal(L.canFill(track, "2026-12-23", today), false);
  assert.equal(L.countDays(L.monthCalendar(track, "2026-12-01", today).days, 7).total, 9);
  assert.equal(L.daysWithout(track, today), 2);
  assert.deepEqual([L.habitStats(d, d.habits[0], "all", today).total, L.habitStats(d, d.habits[0], "all", today).held], [9, 2]);
});

t("grille de 7 jours : jamais de cases en septième de largeur (Android arrondit, la 7e passe à la ligne)", () => {
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"));
  assert.ok(files.length > 50);
  assert.deepEqual(files.filter((f) => /100\s*\/\s*7|14\.2[89]\d*%/.test(readFileSync(`src/${f}`, "utf8"))), []);
});

t("lot 56a : nom court sous un soleil", () => {
  const names = { "Routine du matin": "Routine", "Lire 20 pages": "Lire", "Morning push ups": "Push ups", NFP: "NFP", "Méditation du matin avec respiration": "Méditation", "Mal-de-tête noté": "Mal-de-tête", "ÉCRIRE UN PEU": "ÉCRIRE", Anticonstitutionnellement: "Anticonstit…" };
  for (const [name, short] of Object.entries(names)) assert.equal(L.shortHabitName(name), short);
});

t("lot 56a : pourquoi tu échoues, sur le mois affiché", () => {
  const today = "2026-12-27";
  const { d } = tracked("2026-10-01", 7, ["2026-12-10"], today, ["2026-11-20", "2026-12-02", "2026-12-05", "2026-12-06"]);
  d.causes = ["téléphone", "fatigue"].map((name, position) => ({ id: name, name, position, settledOn: null }));
  d.failCauses = { "2026-11-20": { h: ["fatigue"] }, "2026-12-02": { h: ["téléphone"] }, "2026-12-05": { h: ["téléphone"], autre: ["fatigue"] } };
  const at = (from: string, to: string, ask: boolean) => L.failReasons(d, "h", from, to, today, ask).map((x) => [x.name, x.count, x.askAfter]);
  assert.deepEqual(at("2026-12-01", "2026-12-31", true), [["téléphone", 2, null], ["sans cause", 1, null]]);
  assert.deepEqual(at("2026-11-01", "2026-11-30", false), [["fatigue", 1, null]]);
  assert.deepEqual(at("2026-10-01", "2026-10-31", false), []);
  // « Réglée ? » : absente depuis plus de 30 jours, soirs remplis ; demandée ce mois-ci seulement.
  delete d.failCauses["2026-12-05"].autre;
  d.failCauses["2026-12-06"] = { h: ["téléphone"] };
  for (let i = 0; i < 30; i++) d.journal[L.addDays(today, -i)] = { date: L.addDays(today, -i), mood: 3, energy: null, text: "" };
  assert.deepEqual(at("2026-12-01", "2026-12-31", true), [["téléphone", 3, null], ["fatigue", 0, 37]]);
  assert.deepEqual(at("2026-12-01", "2026-12-31", false), [["téléphone", 3, null]]);
});

t("lot 34 : habitudes dans le temps (semaines, tendance, semaine en cours, humeur, tuile)", () => {
  const today = "2026-11-25"; // mercredi ; lundi 23
  const d = empty();
  const habit = (id: string, weeks: number[], extra: Partial<L.Habit> = {}) => {
    const first = L.addDays("2026-11-23", -7 * (weeks.length - 1));
    const h: L.Habit = { id, name: id, perWeek: 5, createdOn: first, ...extra };
    d.habits.push(h);
    weeks.forEach((n, w) => {
      for (let i = 0; i < n; i++) (d.checks[L.addDays(first, 7 * w + i)] ??= []).push(id);
    });
    return h;
  };
  const trend = (h: L.Habit, p: L.Period = "30", day = today) => L.habitTrend(L.habitStats(d, h, p, day));

  // Semaine à peine commencée (0 jour) : montrée, mais jamais une baisse.
  const lecture = habit("Lecture", [4, 4, 4, 4, 0]);
  assert.equal(trend(lecture), "stable");
  const s = L.habitStats(d, lecture, "30", today); // période : mar. 27 oct. → mer. 25 nov.
  assert.deepEqual(s.weeks.map((w) => [w.week, w.count, w.reached, w.current]), [
    ["2026-10-26", 4, false, false], ["2026-11-02", 4, false, false], ["2026-11-09", 4, false, false], ["2026-11-16", 4, false, false], ["2026-11-23", 0, false, true],
  ]);
  assert.deepEqual([s.held, s.total], [15, 30]); // le lundi 26 oct. est hors période
  // Du lundi au dimanche de la semaine en cours, la tendance ne bouge pas, même le dernier jour.
  for (let i = 0; i < 7; i++) assert.equal(trend(lecture, "90", L.addDays("2026-11-23", i)), "stable");

  // Hausse ou baisse dès un jour par semaine d'écart, pas en dessous.
  assert.equal(trend(habit("un de plus", [4, 4, 5, 5, 0])), "en hausse");
  assert.equal(trend(habit("un de moins", [4, 4, 3, 3, 7])), "en baisse");
  assert.equal(trend(habit("un demi", [4, 4, 4, 5, 0])), "stable");
  // Une semaine coupée par le début de la période ne compte pas dans la tendance (0 la semaine du 26 oct.).
  assert.equal(L.habitStats(d, habit("coupée", [0, 5, 5, 5, 0]), "30", today).delta, 0);
  assert.equal(trend(d.habits.at(-1)!, "90"), "en hausse");

  // Rien sous 3 semaines complètes ; une habitude créée en milieu de semaine n'a pas de première semaine complète.
  assert.equal(trend(habit("deux", [2, 7, 0])), null);
  assert.equal(trend(habit("trois", [2, 7, 7, 0])), "en hausse");
  const mid = habit("milieu", [0, 7, 7, 0], { createdOn: "2026-11-05" });
  assert.equal(trend(mid), null);
  assert.deepEqual([L.habitStats(d, mid, "30", today).held, L.habitStats(d, mid, "30", today).total], [14, 21]); // depuis sa création
  // Un jour coché avant la création (jour passé coché après coup) avance le début ; créée aujourd'hui : 0 sur 1.
  assert.equal(L.habitStart(d, { ...lecture, createdOn: "2026-11-20" }, today), "2026-10-26");
  const fresh = L.habitStats(d, habit("neuve", [0], { createdOn: today }), "all", today);
  assert.deepEqual([fresh.held, fresh.total, fresh.weeks.length, fresh.delta], [0, 1, 1, null]);

  // « Tout » part du début de l'habitude, même sans journal ; 12 barres au plus ; objectif atteint = barre pleine.
  const long = L.habitStats(d, habit("longue", Array(20).fill(5)), "all", today);
  assert.deepEqual([long.weeks.length, long.weeks.every((w) => w.reached), long.total], [12, true, 19 * 7 + 3]);

  // Humeur : 4 jours avec et 2 sans au moins, seulement depuis le début de l'habitude.
  const mood = habit("humeur", [0, 0, 4, 0], { createdOn: "2026-11-09" }); // cochée du 16 au 19
  const evenings = (days: [string, number][]) => days.forEach(([k, m]) => (d.journal[k] = { date: k, mood: m as never, energy: null as never, text: "" }));
  evenings([["2026-11-01", 0], ["2026-11-16", 3], ["2026-11-17", 3], ["2026-11-18", 4], ["2026-11-20", 2]]);
  d.fails["2026-11-20"] = ["humeur"];
  d.fails["2026-11-21"] = ["humeur"];
  assert.equal(L.habitStats(d, mood, "30", today).mood, null); // 3 avec, 1 échec
  evenings([["2026-11-19", 4]]);
  assert.equal(L.habitStats(d, mood, "30", today).mood, null); // 4 avec, 1 échec (le 1er nov. est avant l'habitude)
  evenings([["2026-11-21", 1]]);
  assert.deepEqual(L.habitStats(d, mood, "30", today).mood, { withAvg: 4.5, withDays: 4, withoutAvg: 2.5, withoutDays: 2 });
  evenings([["2026-11-22", 4], ["2026-11-23", 4]]); // soirs notés, habitude pas notée : d'aucun côté
  const m = L.habitStats(d, mood, "30", today);
  assert.deepEqual(m.mood, { withAvg: 4.5, withDays: 4, withoutAvg: 2.5, withoutDays: 2 });
  assert.deepEqual([m.held, m.failed, m.total], [4, 2, 17]);
  d.fails["2026-11-07"] = ["humeur"]; // un échec noté après coup avance aussi le début
  assert.equal(L.habitStart(d, mood, today), "2026-11-07");

  // Tuile : l'habitude qui bouge le plus, archivées exclues.
  const tile = (list: [string, number | null][]) => {
    const x = L.habitTile(list.map(([name, delta]) => ({ habit: { id: name, name, perWeek: 7 }, delta })));
    return `${x.value} ${x.unit} · ${x.line}`;
  };
  assert.equal(tile([["Lecture", 1.5], ["Méditation", -2.5], ["Eau", null]]), "3 habitudes suivies · Méditation en baisse");
  assert.equal(tile([["Lecture", 0.5], ["Eau", null]]), "2 habitudes suivies · pas de grand changement");
  assert.equal(tile([["Eau", null]]), "1 habitude suivie · tendance après 3 semaines complètes");
  assert.equal(tile([]), "0 habitude suivie · aucune pour l’instant");
  assert.equal(tile([["Lecture d’au moins vingt pages le soir", 2]]), "1 habitude suivie · Lecture d’au moins vingt… en hausse");
  const active = L.allHabitStats(d, "30", today).length;
  habit("archivée", [7, 7, 7, 0], { archived: true });
  assert.equal(L.allHabitStats(d, "30", today).length, active);
});

t("lot 45b2 : une nuit ou une habitude pas notée n'entre d'aucun côté d'une comparaison", () => {
  const today = "2026-12-20";
  const d = empty();
  d.habits = [{ id: "h", name: "Marche", perWeek: 7 }];
  const day = (i: number) => L.addDays("2026-12-01", i);
  // 4 jours faits après une nuit courte (humeur 1) ; 6 soirs notés (humeur 4) sans nuit ni habitude notées.
  for (let i = 0; i < 10; i++) {
    d.journal[day(i)] = evening(day(i), i < 4 ? 1 : 4, null);
    if (i >= 4) continue;
    d.checks[day(i)] = ["h"];
    d.sleep[day(i)] = night(day(i), "01:00", "06:00");
  }
  const factors = () => Object.fromEntries(L.moodFactors(d, day(0), today).map((f) => [f.key, f.delta]));
  assert.deepEqual(factors(), {});
  // Deux jours vraiment notés de l'autre côté : la comparaison ne se fait que sur eux (3, pas 4).
  for (const i of [4, 5]) {
    d.journal[day(i)] = evening(day(i), 3, null);
    d.fails[day(i)] = ["h"];
    d.sleep[day(i)] = night(day(i), "23:00", "07:00");
  }
  assert.deepEqual(factors(), { "habit:h": -2, "short-night": -2 });

  // Routine : un matin sans routine gardée est inconnu, pas « sans ».
  const steps = [{ id: "habit-h", kind: "habit" as const, label: "Marche", habitId: "h" }, { id: "habit-x", kind: "habit" as const, label: "Eau", habitId: "h" }];
  for (let i = 0; i < 5; i++) d.routineDays[day(i)] = steps; // 5 matins gardés, puis 5 inconnus
  assert.equal(L.routineSkips(d, day(0), today, today).known, 5);
});

t("lot 45b2 : causes d'une habitude (période d'avant, réglées, « Réglée ? »)", () => {
  const today = "2026-12-30"; // 30 jours : du 1er au 30 déc. ; avant : du 1er au 30 nov.
  const d = empty();
  const h: L.Habit = { id: "h", name: "Lire", perWeek: 7, createdOn: "2026-10-01" };
  d.habits = [h];
  d.causes = ["téléphone", "fatigue", "flemme", "jamais"].map((name, position) => ({ id: name, name, position, settledOn: name === "flemme" ? "2026-12-01" : null }));
  const fail = (k: string, ...causes: string[]) => {
    d.fails[k] = ["h"];
    if (causes.length) d.failCauses[k] = { h: causes };
  };
  const lines = (p: L.Period = "30") => L.habitCauses(d, h, p, today).lines.map((x) => [x.name, x.count, x.previous, x.settled, x.askAfter]);
  assert.deepEqual(L.habitCauses(d, h, "30", today).lines, []);

  fail("2026-11-02", "téléphone", "fatigue");
  fail("2026-11-30", "fatigue", "flemme"); // il y a 30 jours pile
  fail("2026-12-01", "téléphone"); // premier jour de la période
  // Échecs suivis depuis le 2 nov. : un jour manque à la période d'avant, on ne compare pas encore.
  assert.deepEqual(lines(), [["téléphone", 1, null, false, null], ["flemme", 0, null, true, null]]);
  assert.equal(L.habitCauses(d, h, "30", today).comparedOn, "2026-12-31");
  fail("2026-11-01", "téléphone");
  assert.deepEqual(lines(), [["téléphone", 1, 2, false, null], ["fatigue", 0, 2, false, null], ["flemme", 0, 1, true, null]]);
  assert.equal(L.habitCauses(d, h, "30", today).comparedOn, null);
  // Habitude plus récente que la période d'avant : pas de comparaison non plus. « Tout » : rien avant.
  assert.equal(L.habitCauses({ ...d, checks: {}, fails: { "2026-10-01": ["autre"], "2026-12-01": ["h"] } }, { ...h, createdOn: "2026-11-15" }, "30", today).lines[0].previous, null);
  assert.deepEqual([lines("all").map((x) => x[1]), L.habitCauses(d, h, "all", today).comparedOn], [[3, 2, 1], null]);

  // « Réglée ? » pour fatigue (30 jours) : il faut des soirs remplis et l'habitude faite entre-temps.
  const ask = () => L.habitCauses(d, h, "30", today).lines.find((x) => x.name === "fatigue")!.askAfter;
  d.checks["2026-12-10"] = ["h"];
  for (let i = 0; i < 24; i++) d.journal[L.addDays(today, -i)] = evening(L.addDays(today, -i), 3, null);
  assert.equal(ask(), null); // 24 soirs
  d.journal["2026-12-01"] = evening("2026-12-01", null, null, "une note suffit");
  assert.equal(ask(), 30);
  delete d.checks["2026-12-10"];
  assert.equal(ask(), null); // jamais faite depuis
  d.checks["2026-12-10"] = ["h"];
  fail("2026-12-15"); // échec sans cause : on ne sait pas
  assert.equal(ask(), null);
  delete d.fails["2026-12-15"];
  // Réglée, elle le serait partout : revue ailleurs (séance), ou autre habitude jamais refaite, pas de question.
  d.failCauses["2026-12-20"] = { seance: ["fatigue"] };
  assert.equal(ask(), null);
  delete d.failCauses["2026-12-20"];
  d.habits.push({ id: "autre", name: "Courir", perWeek: 3 });
  d.fails["2026-11-05"] = ["autre"];
  d.failCauses["2026-11-05"] = { autre: ["fatigue"] };
  assert.equal(ask(), null);
  d.checks["2026-12-12"] = ["autre"];
  assert.equal(ask(), 30);
  d.causes[1].settledOn = today;
  assert.equal(ask(), null);
});

t("lot 35 : sommeil (moyenne, nuits courtes, réveils, barres par nuit ou par semaine, tuile)", () => {
  const today = "2026-12-23"; // mercredi
  const d = empty();
  assert.equal(L.sleepStats(d, "30", today), null);
  assert.deepEqual(L.sleepTile(null), { value: 0, unit: "nuit notée", line: "aucune sur la période" });
  const put = (k: string, bed: string, wake: string, awakenings: number | null) => (d.sleep[k] = { ...night(k, bed, wake), awakenings });
  put("2026-12-23", "23:00", "07:00", 2); // 8 h
  put("2026-12-22", "00:00", "06:00", null); // 6 h pile : pas courte
  put("2026-12-21", "00:00", "05:59", 1); // courte
  put("2026-12-13", "00:00", "04:00", 0); // courte
  put("2026-11-23", "23:00", "09:00", 0); // hors des 30 jours
  const s = L.sleepStats(d, "30", today)!;
  assert.deepEqual([s.nights, s.minutes, s.short, s.awakenings], [4, 360, 2, 1]); // réveils : sur les 3 nuits où ils sont notés
  assert.deepEqual([s.by, s.bars.length, s.bars[0].day, s.bars[29].minutes, s.bars[0].minutes], ["nuit", 30, "2026-11-24", 480, null]);
  assert.deepEqual(L.sleepTile(s), { value: "6 h", unit: "par nuit en moyenne", line: "2 nuits de moins de 6 h" });
  assert.equal(L.sleepTile({ minutes: 450, short: 1 }).line, "1 nuit de moins de 6 h");
  assert.equal(L.sleepTile({ minutes: 450, short: 0 }).line, "aucune nuit de moins de 6 h");
  const w = L.sleepStats(d, "90", today)!;
  assert.equal(w.by, "semaine");
  assert.deepEqual(w.bars.slice(-5).map((b) => [b.day, b.minutes]), [["2026-11-23", 600], ["2026-11-30", null], ["2026-12-07", 240], ["2026-12-14", null], ["2026-12-21", 400]]);
  put("2023-01-10", "23:00", "07:00", 0);
  assert.equal(L.sleepStats(d, "all", today)!.bars.length, L.SLEEP_WEEKS);
  delete d.sleep["2026-12-23"];
  delete d.sleep["2026-12-21"];
  delete d.sleep["2026-12-13"];
  assert.equal(L.sleepStats(d, "30", today)!.awakenings, null);
});

t("lot 35 : humeur du soir selon la nuit et les réveils, aucun chiffre sans assez de jours (4 d'un côté, 2 de l'autre)", () => {
  const today = "2026-12-23";
  const d = empty();
  const add = (i: number, wake: string, awakenings: number | null, mood: L.Mood | null) => {
    const k = L.addDays(today, -i);
    d.sleep[k] = { ...night(k, "00:00", wake), awakenings };
    d.journal[k] = evening(k, mood, null);
  };
  const s = () => L.sleepStats(d, "30", today)!;
  for (const i of [1, 2, 3, 4]) add(i, "07:00", 0, 3);
  add(5, "05:00", 3, 0);
  add(6, "05:00", null, null); // humeur non notée : ne compte pas
  d.journal["2026-12-10"] = evening("2026-12-10", 0, null); // nuit non notée : ne compte pas
  assert.deepEqual(s().moodByLength, { ready: false, missing: [0, 1] });
  assert.deepEqual(s().moodByAwakenings, { ready: false, missing: [0, 1] });
  add(6, "05:00", null, 1); // réveils non notés : compte pour la durée seulement
  assert.deepEqual(s().moodByLength, { ready: true, a: { days: 4, value: 4 }, b: { days: 2, value: 1.5 } });
  assert.deepEqual(s().moodByAwakenings, { ready: false, missing: [0, 1] });
  add(6, "05:00", 2, 1);
  assert.deepEqual(s().moodByAwakenings, { ready: true, a: { days: 4, value: 4 }, b: { days: 2, value: 1.5 } });
  // 3 et 3 : il en faut 4 d'un côté. Le côté le plus fourni peut être celui des nuits courtes.
  add(4, "05:00", 0, 3);
  assert.deepEqual(s().moodByLength, { ready: false, missing: [1, 0] });
  add(3, "05:00", 0, 3);
  assert.equal(s().moodByLength.ready, true);

  assert.equal(L.missingLine([0, 1], "soir", ["x", "après une nuit de moins de 6 h"]), "Pas encore de quoi comparer\u00a0: il manque 1 soir après une nuit de moins de 6 h.");
  assert.equal(L.missingLine([4, 2], "nuit", ["avec séance", "sans séance"]), "Pas encore de quoi comparer\u00a0: il manque 4 nuits avec séance et 2 nuits sans séance.");
});

t("lot 35 : effet du sport (nuit rattachée à la séance de la veille, énergie, séances faites selon la nuit d'avant)", () => {
  const from = "2026-12-01";
  const today = "2026-12-14";
  const d = empty();
  const long = (k: string) => (d.sleep[k] = night(k, "23:00", "07:00")); // 8 h
  const short = (k: string) => (d.sleep[k] = night(k, "00:00", "05:00")); // 5 h
  const e = () => L.sportEffects(d, from, today);
  assert.deepEqual(e().night, { ready: false, missing: [4, 2] });
  // Séances les 2, 4, 6 et 8 : les nuits du 3, 5, 7 et 9 les suivent ; celle du jour même est la nuit d'avant.
  for (const n of [2, 4, 6, 8]) {
    d.slots[`2026-12-0${n}`] = [seance(`s${n}`, `2026-12-0${n}`, true)];
    short(`2026-12-0${n}`);
    long(`2026-12-0${n + 1}`);
    d.morning[`2026-12-0${n + 1}`] = morningOf(`2026-12-0${n + 1}`, 3);
  }
  // Nuit du 1er : sa veille est hors période, elle ne compte pas. Sans séance la veille : 2, 4, 6 et 8.
  long("2026-12-01");
  assert.deepEqual(e().night, { ready: true, a: { days: 4, value: 480 }, b: { days: 4, value: 300 } });
  d.morning["2026-12-02"] = morningOf("2026-12-02", 1);
  d.morning["2026-12-04"] = morningOf("2026-12-04", null); // énergie non notée
  assert.deepEqual(e().energy, { ready: false, missing: [0, 1] });
  d.morning["2026-12-04"] = morningOf("2026-12-04", 0);
  assert.deepEqual(e().energy, { ready: true, a: { days: 4, value: 4 }, b: { days: 2, value: 1.5 } });

  // Séances selon la nuit d'avant : 4 après une nuit courte, il en faut 2 après une nuit de 6 h ou plus.
  d.slots["2026-12-09"] = [seance("s9", "2026-12-09")];
  d.slots["2026-12-12"] = [seance("s12", "2026-12-12", true)]; // nuit non notée
  d.slots[today] = [seance("s14", today)]; // aujourd'hui : elle peut encore se faire
  long(today);
  assert.deepEqual(e().sessions, { ready: false, missing: [1, 0] });
  d.slots["2026-12-11"] = [seance("s11", "2026-12-11", true), { ...seance("s11b", "2026-12-11"), skipped: true }]; // retirée : pas prévue
  long("2026-12-11");
  assert.deepEqual(e().sessions, { ready: true, a: { days: 2, value: { done: 1, planned: 2 } }, b: { days: 4, value: { done: 4, planned: 4 } } });
});

t("Journal : regroupement par mois et résumé (jours, difficiles, avec sport)", () => {
  const d = empty();
  d.journal["2026-12-02"] = evening("2026-12-02", 0, null, "dure");
  d.journal["2026-12-01"] = evening("2026-12-01", 4, null, "top");
  d.slots["2026-12-01"] = [seance("s1", "2026-12-01", true)];
  d.journal["2026-11-30"] = evening("2026-11-30", 2, null, "moyen");
  const g = L.journalMonths(d, ["2026-12-02", "2026-12-01", "2026-11-30"]);
  assert.deepEqual(g.map((m) => [m.month, m.days, m.hard, m.sport]), [
    ["2026-12", ["2026-12-02", "2026-12-01"], 1, 1],
    ["2026-11", ["2026-11-30"], 0, 0],
  ]);
  assert.equal(L.journalMonthLine(g[0]), "2 jours · 1 difficile · 1 avec sport");
  assert.equal(L.journalMonthLine(g[1]), "1 jour");
  assert.deepEqual(L.journalMonths(d, []), []);
  // Lot 50 : un jour vide de la liste ne compte pas dans « N jours ».
  assert.equal(L.journalMonthLine(L.journalMonths(d, ["2026-12-03", "2026-12-02", "2026-12-01"])[0]), "2 jours · 1 difficile · 1 avec sport");
});

t("lot 5 : Journal — recherche texte et #étiquette (tirets, accents, majuscules), filtres", () => {
  const d = empty();
  const today = "2026-12-10";
  d.journal["2026-12-09"] = evening("2026-12-09", 0, null, "Migraine #Mal-de-Tête, dentiste");
  d.journal["2026-12-08"] = evening("2026-12-08", 3, null, "Belle journée #nature");
  d.journal["2026-12-07"] = evening("2026-12-07", 1, null, "Rien de spécial #mal-de-tete-bis");
  d.morning["2026-12-06"] = morningOf("2026-12-06", 2, { q: "Réunion #Nature" });
  d.slots["2026-12-05"] = [seance("s", "2026-12-05", true)]; // séance seule, sans note : listée
  d.journal["2026-12-11"] = evening("2026-12-11", 0, null, "à venir"); // futur : jamais listé
  const all = L.journalDays(d, today, "", { kind: "all" });
  assert.deepEqual(all, ["2026-12-09", "2026-12-08", "2026-12-07", "2026-12-06", "2026-12-05"]);
  // #étiquette : correspondance exacte, accents, majuscules et tirets compris.
  assert.deepEqual(L.journalDays(d, today, "#mal-de-tête", { kind: "all" }), ["2026-12-09"]);
  assert.deepEqual(L.journalDays(d, today, "#MAL-DE-TETE", { kind: "all" }), ["2026-12-09"]);
  assert.deepEqual(L.journalDays(d, today, "#nature", { kind: "all" }), ["2026-12-08", "2026-12-06"]);
  assert.deepEqual(L.journalDays(d, today, "#", { kind: "all" }), all); // « # » seul : tout
  // Texte libre (accents ignorés).
  assert.deepEqual(L.journalDays(d, today, "DENTISTE", { kind: "all" }), ["2026-12-09"]);
  assert.deepEqual(L.journalDays(d, today, "journee", { kind: "all" }), ["2026-12-08"]);
  // Filtres, et filtre + recherche.
  assert.deepEqual(L.journalDays(d, today, "", { kind: "hard" }), ["2026-12-09", "2026-12-07"]);
  assert.deepEqual(L.journalDays(d, today, "", { kind: "sport" }), ["2026-12-05"]);
  assert.deepEqual(L.journalDays(d, today, "", { kind: "tag", tag: "Nature" }), ["2026-12-08", "2026-12-06"]);
  assert.deepEqual(L.journalDays(d, today, "réunion", { kind: "tag", tag: "nature" }), ["2026-12-06"]);
  assert.deepEqual(L.journalDays(d, today, "#nature", { kind: "hard" }), []);
  assert.deepEqual(L.frequentTags(d, today, 2), ["nature", "mal-de-tête"]); // à égalité : ordre alphabétique
  assert.deepEqual(L.journalDays(empty(), today, "x", { kind: "hard" }), []);
  assert.equal(L.weekdayName("2026-12-07"), "lundi");
});

t("lot 6 : widgets, blocs de chaque jour et charge de Volt", () => {
  // Charge de Volt : même formule que la carte de l'appli.
  assert.equal(L.voltCharge([], 0, 0), 0);
  assert.equal(L.voltCharge([], 0, 0, true), 100); // rien à faire, routine faite
  assert.equal(L.voltCharge([{ done: true }, { done: false }], 1, 2), 50);
  assert.equal(L.voltCharge([{ done: true }, { done: true, skipped: true }], 0, 0), 100); // bloc retiré : ne compte pas
  assert.equal(L.voltCharge([{ done: false }], 5, 2), 67); // habitudes bornées au total
  assert.equal(L.voltCharge([{ done: false }], -3, 1), 0);
  assert.equal(L.voltCharge([{ done: true }, { done: false }, { done: false }], 0, 0), 33);

  const d = empty();
  d.categories = [{ id: "c1", name: "Sport", color: "#3DDC84" } as (typeof d.categories)[number]];
  d.habits = [
    { id: "h1", name: "Eau", perWeek: 7 },
    { id: "h2", name: "Lire", perWeek: 7 },
    { id: "h3", name: "Vieille", perWeek: 7, archived: true },
  ];
  const slot = (id: string, date: string, start: string, end: string, extra: Partial<L.Slot> = {}): L.Slot => ({ id, date, start, end, title: id, habitId: null, ruleId: null, done: false, ...extra });
  // Mardi 8 déc. 2026 : un bloc fait, un à venir, une tâche sans heure, un bloc retiré « juste aujourd'hui ».
  d.slots["2026-12-08"] = [
    slot("Course", "2026-12-08", "07:00", "08:00", { done: true, categoryId: "c1" }),
    slot("Réunion", "2026-12-08", "14:00", "15:00"),
    slot("Appeler", "2026-12-08", "", "", { untimed: true }),
    slot("Retiré", "2026-12-08", "10:00", "11:00", { skipped: true, ruleId: "r2" }),
  ];
  d.checks["2026-12-08"] = ["h1", "h3"]; // l'habitude archivée ne compte pas
  // Répétitions : tous les jours (pas encore créée), et une liée au travail.
  const rule = (id: string, extra: Partial<L.RecurringRule>): L.RecurringRule => ({ id, title: id, start: "09:00", end: "09:30", habitId: null, type: "daily", days: [], from: "2026-12-01", ...extra });
  d.rules = [rule("Méditer", {}), rule("r2", { title: "Bureau", start: "10:00", end: "11:00", type: "weekdays", work: true, categoryId: "c1" })];
  d.daysOff["2026-12-09"] = "off" as (typeof d.daysOff)[string];

  // Blocs du jour : sans heure d'abord, retirés exclus, répétition « Méditer » ajoutée ; « Bureau » retiré ce jour-là.
  assert.deepEqual(L.dayBlocks(d, "2026-12-08").map((s) => s.title), ["Appeler", "Course", "Méditer", "Réunion"]);
  // Jour off : la répétition liée au travail ne crée rien.
  assert.deepEqual(L.dayBlocks(d, "2026-12-09").map((s) => s.title), ["Méditer"]);
  // Jour suivant : les deux répétitions.
  assert.deepEqual(L.dayBlocks(d, "2026-12-10").map((s) => s.title), ["Méditer", "Bureau"]);
  // Week-end : pas de « Bureau » (jours de semaine seulement).
  assert.deepEqual(L.dayBlocks(d, "2026-12-12").map((s) => s.title), ["Méditer"]);
  // Les blocs du planning ne sont pas modifiés.
  assert.equal(d.slots["2026-12-10"], undefined);

  const snap = L.widgetSnapshot(d, new Date(2026, 11, 8, 23, 59));
  assert.equal(snap.format, 1);
  assert.equal(snap.days.length, L.WIDGET_DAYS);
  assert.deepEqual(snap.days.map((x) => x.day), ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"]);
  assert.deepEqual(snap.days.map((x) => x.label), ["Mar 8", "Mer 9", "Jeu 10", "Ven 11", "Sam 12", "Dim 13", "Lun 14"]);
  const today = snap.days[0];
  // 4 blocs (1 fait) + 2 habitudes actives (1 cochée) : 2/6 = 33 %.
  assert.equal(today.charge, 33);
  assert.deepEqual(today.blocks[0], { key: "Appeler", start: "", end: "", untimed: true, title: "Appeler", color: "", done: false, moment: "", icon: "tache" });
  assert.deepEqual(today.blocks[1], { key: "Course", start: "07:00", end: "08:00", untimed: false, title: "Course", color: "#3DDC84", done: true, moment: "matin", icon: "seance" });
  // Répétition pas encore créée : la clé est la règle (pour ouvrir le bloc une fois créé).
  assert.equal(today.blocks[2].key, "Méditer");
  // Jours à venir : rien de fait, habitudes à 0.
  assert.equal(snap.days[2].charge, 0);
  assert.equal(snap.days[2].blocks[1].color, "#3DDC84");
  // Changement d'année et de mois.
  assert.deepEqual(L.widgetSnapshot(d, new Date(2026, 11, 29, 0, 1)).days.map((x) => x.day).slice(2, 5), ["2026-12-31", "2027-01-01", "2027-01-02"]);

  // Titre tel quel (accents, tirets, majuscules), espaces ramassés, coupé à 80 caractères.
  d.slots["2026-12-11"] = [slot("long", "2026-12-11", "08:00", "09:00", { title: "  Prépa   10-km #mal-de-tête ÉTÉ " + "x".repeat(200) })];
  const long = L.widgetSnapshot(d, new Date(2026, 11, 8)).days[3].blocks.find((b) => b.key === "long")!;
  assert.equal(long.title.length, L.WIDGET_TITLE_MAX);
  assert.ok(long.title.startsWith("Prépa 10-km #mal-de-tête ÉTÉ x"));

  // Confidentialité : la copie ne contient que les blocs, jamais le journal, l'humeur, le sommeil ni les notes.
  d.journal["2026-12-08"] = { date: "2026-12-08", mood: 1, energy: 2, text: "SECRET-JOURNAL" };
  d.sleep["2026-12-08"] = { bed: "23:00", wake: "07:00" } as (typeof d.sleep)[string];
  d.notes["2026-12-08"] = [{ id: "n", date: "2026-12-08", time: "10:00", text: "SECRET-NOTE" } as (typeof d.notes)[string][number]];
  const json = JSON.stringify(L.widgetSnapshot(d, new Date(2026, 11, 8)));
  assert.ok(!json.includes("SECRET"));
  assert.deepEqual(Object.keys(JSON.parse(json)).sort(), ["days", "format"]);
  // Lot 19d (décision du 16 déc.) : bornes des temps et habitudes du jour ajoutées, rien d'autre.
  assert.deepEqual(Object.keys(JSON.parse(json).days[0]).sort(), ["blocks", "charge", "day", "eveningStart", "habits", "label", "morningEnd"]);
  assert.deepEqual(Object.keys(JSON.parse(json).days[0].habits[0]).sort(), ["done", "icon", "initial", "name"]);

  // Bloc ouvert depuis le widget : par identifiant, sinon l'occurrence créée de la règle ; jamais un bloc retiré.
  const occ = [slot("s1", "2026-12-10", "09:00", "09:30", { ruleId: "Méditer" }), slot("s2", "2026-12-10", "10:00", "11:00", { ruleId: "r2", skipped: true })];
  assert.equal(L.findWidgetBlock(occ, "s1")?.id, "s1");
  assert.equal(L.findWidgetBlock(occ, "Méditer")?.id, "s1");
  assert.equal(L.findWidgetBlock(occ, "r2"), undefined);
  assert.equal(L.findWidgetBlock(occ, "inconnu"), undefined);
});
console.log(`${passed} groupes au total (avec lot 6)`);

// Chantier « fluidité » : les données partagées ne sont relues qu'après une écriture, selon les tables touchées.
t("tables modifiées par une requête", () => {
  assert.deepEqual(L.tablesWritten("INSERT INTO journal_entries (date) VALUES (?)"), ["journal_entries"]);
  assert.deepEqual(L.tablesWritten("insert or replace into day_plans (date) values (?)"), ["day_plans"]);
  assert.deepEqual(L.tablesWritten("INSERT OR IGNORE INTO habit_checks (habit_id, date) VALUES (?, ?)"), ["habit_checks"]);
  assert.deepEqual(L.tablesWritten("UPDATE slots SET done = ?, updated_at = datetime('now') WHERE id = ?"), ["slots"]);
  assert.deepEqual(L.tablesWritten("DELETE FROM `days_off` WHERE date = ?"), ["days_off"]);
  // « DO UPDATE SET » n'est pas une table ; « updated_at » ou « Mise-à-jour » dans le texte ne comptent pas.
  assert.deepEqual(L.tablesWritten("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"), ["settings"]);
  assert.deepEqual(L.tablesWritten("SELECT updated_at, 'Mise-à-jour' FROM slots"), []);
  assert.deepEqual(L.tablesWritten("DELETE FROM measures; UPDATE Goals SET archived = 1"), ["measures", "goals"]);
  assert.deepEqual(L.tablesWritten("ALTER TABLE slots ADD COLUMN note TEXT"), ["*"]);
  assert.deepEqual(L.tablesWritten("BEGIN"), []);
});
console.log(`${passed} groupes au total (avec fluidité)`);

// Fluidité, lot F3 : rappels et widgets reprogrammés seulement si une donnée qui les concerne a changé.
t("changements qui concernent les rappels", () => {
  assert.equal(L.affectsReminders(["measures"]), false);
  assert.equal(L.affectsReminders(["workouts", "program_exercises", "program_plans", "star_goals", "goal_steps", "goal_amounts", "weekly_reviews", "week_tasks", "notepad_notes", "routine_days", "habit_fails", "session_fails", "fail_causes", "causes"]), false);
  for (const t of ["slots", "recurring_rules", "habit_checks", "habits", "journal_entries", "sleep_entries", "morning_entries", "day_plans", "day_notes", "days_off", "categories", "measure_types", "settings", "programs", "routine_checks", "jour", "*"])
    assert.equal(L.affectsReminders(["measures", t]), true, t);
  assert.equal(L.affectsReminders([]), false);
  // Garde-fou : les fichiers qui calculent rappels et widgets ne lisent pas ces données. S'ils se mettent à le faire,
  // retirer la table de OUTSIDE_REMINDERS (src/logic/changes.ts), sinon les rappels ne seraient plus à jour.
  // `programs` : lu depuis le lot 44a (nom d'une séance de la routine dans le rappel du matin).
  const files = ["logic/reminders", "logic/routine", "logic/blocks", "logic/widgets", "logic/recurring", "logic/planning", "logic/questions", "logic/intervals", "logic/timer", "logic/dates", "notifications/reminders", "notifications/wake-screen", "widgets/sync"];
  for (const f of files) {
    const src = readFileSync(`src/${f}.ts`, "utf8");
    assert.doesNotMatch(src, /\.(measures|workouts|imports|goals|reviews|notepad|routineDays|fails|sessionFails|failCauses|causes)\b/, `src/${f}.ts lit une donnée hors rappels`);
  }
});
// ——— Lot 23 : bloc-notes ———

t("lot 23 : bloc-notes (lignes, aperçu, tri, recherche, date, colonnes, hors widgets)", () => {
  const note = (id: string, o: Partial<NotepadNote> = {}): NotepadNote => ({ id, icon: null, title: "", body: "", pinned: false, createdAt: "2026-12-01 08:00:00", updatedAt: "2026-12-01 08:00:00", ...o });
  // Texte et cases mélangés, aller-retour sans perte.
  const body = "Pour samedi\n[ ] Lait\n[x] Pain\n[X] Riz\n[ ]\nfin";
  const lines = L.parseNoteBody(body);
  assert.deepEqual(lines.map((l) => [l.kind, l.text, l.done]), [["text", "Pour samedi", false], ["check", "Lait", false], ["check", "Pain", true], ["check", "Riz", true], ["check", "", false], ["text", "fin", false]]);
  assert.equal(L.writeNoteBody(lines), "Pour samedi\n[ ] Lait\n[x] Pain\n[x] Riz\n[ ] \nfin");
  assert.deepEqual(L.noteChecks(note("a", { body })), { total: 3, done: 2 });
  // Aperçu : 4 lignes au plus, sans lignes vides ni cases cochées.
  const list = note("l", { body: "[x] Fait\n[ ] Un\n\n[ ] Deux\n[ ] Trois\n[ ] Quatre\n[ ] Cinq" });
  const p = L.notePreview(list);
  assert.deepEqual(p.lines.map((l) => l.text), ["Un", "Deux", "Trois", "Quatre"]);
  assert.equal(p.more, true);
  assert.equal(L.notePreview(note("c", { body: "[ ] Un" })).more, false);
  // Titre affiché : titre, sinon première ligne, sinon « Note sans titre ».
  assert.equal(L.noteTitle(note("t", { title: "  Courses " })), "Courses");
  assert.equal(L.noteTitle(note("t", { body: "\n[ ] Lait" })), "Lait");
  assert.equal(L.noteTitle(note("t")), "Note sans titre");
  // Heure si modifiée aujourd'hui, date sinon, avec l'année si ce n'est pas la même.
  assert.equal(L.noteWhen("2026-12-20 09:05:07", "2026-12-20"), "09:05");
  assert.equal(L.noteWhen("2026-12-12 09:05:07", "2026-12-20"), "12 déc.");
  assert.equal(L.noteWhen("2025-11-03 09:05:07", "2026-12-20"), "3 nov. 2025");
  assert.equal(L.noteStampOf(new Date(2026, 0, 2, 3, 4, 5)), "2026-01-02 03:04:05");
  assert.equal(L.noteDay("2026-01-02 03:04:05"), "2026-01-02");
  // Épinglées et récentes, dernière modification d'abord.
  const notes = [
    note("old", { title: "Vieille", updatedAt: "2026-11-01 10:00:00" }),
    note("pin", { title: "Courses", pinned: true, updatedAt: "2026-11-02 10:00:00" }),
    note("new", { title: "Neuve", body: "Idée #mal-de-tête", updatedAt: "2026-12-19 10:00:00" }),
    note("été", { title: "ÉTÉ à la mer", body: "[ ] Crème", updatedAt: "2026-12-18 10:00:00" }),
  ];
  const all = L.notepadSections(notes);
  assert.deepEqual(all.pinned.map((n) => n.id), ["pin"]);
  assert.deepEqual(all.recent.map((n) => n.id), ["new", "été", "old"]);
  assert.equal(notes[0].id, "old"); // la liste reçue n'est pas triée sur place
  // Recherche : titre et texte, sans tenir compte des accents ni des majuscules ; tirets, # et caractères spéciaux.
  const ids = (q: string) => { const r = L.notepadSections(notes, q); return [...r.pinned, ...r.recent].map((n) => n.id); };
  assert.deepEqual(ids("ete"), ["new", "été"]); // « tête » contient aussi « ete »
  assert.deepEqual(ids("ete a la"), ["été"]);
  assert.deepEqual(ids("Été À"), ["été"]);
  assert.deepEqual(ids("#MAL-DE-TÊTE"), ["new"]);
  assert.deepEqual(ids("mal-de"), ["new"]);
  assert.deepEqual(ids("crème"), ["été"]);
  assert.deepEqual(ids("[ ]"), []); // les marques de case ne sont pas du texte
  assert.deepEqual(ids("(.*"), []);
  assert.deepEqual(ids("   "), ["pin", "new", "été", "old"]);
  // Deux colonnes : chaque tuile dans la plus courte, dans l'ordre.
  assert.deepEqual(L.twoColumns([5, 1, 1, 1, 3, 2], (x) => x), [[5, 2], [1, 1, 1, 3]]);
  assert.deepEqual(L.twoColumns([], (x: number) => x), [[], []]);
  assert.ok(L.tileWeight(note("w", { body: "x".repeat(500) })) > L.tileWeight(note("w", { body: "x" })));
  // Le bloc-notes n'entre jamais dans la copie lue par les widgets.
  const d = empty();
  d.notepad = [note("secret", { title: "Titre secret", body: "Texte secret" })];
  assert.doesNotMatch(JSON.stringify(L.widgetSnapshot(d, new Date(2026, 11, 20))), /secret/);
});

t("lot 23b : éditeur d'une note (blocs, cases cochées en fin de liste, icônes, dates)", () => {
  // Lignes de texte qui se suivent : un seul bloc ; aller-retour sans perte.
  const body = "Pour samedi\nau marché\n[ ] Lait\n[ ] Pain\nAprès\n[x] Riz";
  const b = L.toBlocks(body);
  assert.deepEqual(b.map((x) => [x.kind, x.text, x.done]), [["text", "Pour samedi\nau marché", false], ["check", "Lait", false], ["check", "Pain", false], ["text", "Après", false], ["check", "Riz", true]]);
  assert.equal(L.fromBlocks(b), body);
  assert.equal(new Set(b.map((x) => x.key)).size, b.length);
  assert.deepEqual(L.toBlocks("").map((x) => [x.kind, x.text]), [["text", ""]]);
  // Une case ne garde pas de retour à la ligne (sinon elle deviendrait du texte).
  assert.equal(L.fromBlocks([{ key: "k", kind: "check", text: "a\nb", done: false }]), "[ ] a b");
  // Cocher : la case part en fin de liste ; décocher : elle revient juste avant les cochées.
  const lait = b[1].key;
  const t1 = L.toggleBlock(b, lait);
  assert.deepEqual(t1.map((x) => x.text), ["Pour samedi\nau marché", "Pain", "Après", "Riz", "Lait"]);
  assert.equal(t1[4].done, true);
  const t2 = L.toggleBlock(t1, b[4].key); // décoche « Riz »
  assert.deepEqual(t2.map((x) => `${x.text}${x.done ? "✓" : ""}`), ["Pour samedi\nau marché", "Pain", "Après", "Riz", "Lait✓"]);
  assert.deepEqual(L.toggleBlock(b, b[0].key).map((x) => x.key), b.map((x) => x.key)); // un texte ne se coche pas
  assert.deepEqual(b.map((x) => x.text)[1], "Lait"); // la liste reçue n'est pas modifiée
  // Ajouter une case : après la case touchée (Entrée), sinon avant les cochées ; un texte vide devient la case.
  const a1 = L.addCheckBlock(t1, t1[1].key);
  assert.deepEqual(a1.blocks.map((x) => x.text), ["Pour samedi\nau marché", "Pain", "", "Après", "Riz", "Lait"]);
  assert.equal(a1.blocks[2].key, a1.key);
  const a2 = L.addCheckBlock(t1);
  assert.deepEqual(a2.blocks.map((x) => `${x.kind}:${x.text}`), ["text:Pour samedi\nau marché", "check:Pain", "text:Après", "check:", "check:Riz", "check:Lait"]);
  const fresh = L.toBlocks("");
  const a3 = L.addCheckBlock(fresh);
  assert.deepEqual(a3.blocks.map((x) => x.kind), ["check"]);
  assert.equal(a3.key, fresh[0].key);
  // Effacer une case vide : le curseur va au bloc d'avant ; jamais de note sans bloc.
  const r1 = L.removeBlock(a1.blocks, a1.key);
  assert.equal(r1.blocks.length, 5);
  assert.equal(r1.focus, a1.blocks[1].key);
  assert.equal(L.removeBlock(a3.blocks, a3.key).blocks.length, 1);
  // Note vide : ni titre ni texte.
  assert.equal(L.isBlankNote("  ", L.toBlocks("\n[ ] ")), true);
  assert.equal(L.isBlankNote("", L.toBlocks("[ ] x")), false);
  assert.equal(L.isBlankNote("Titre", fresh), false);
  // Icônes : 17, clés uniques, une clé inconnue n'affiche rien.
  assert.equal(L.NOTE_ICONS.length, 17);
  assert.equal(new Set(L.NOTE_ICONS.map(([k]) => k)).size, 17);
  assert.equal(L.noteIconSymbol("panier"), "shopping_cart");
  assert.equal(L.noteIconSymbol("sport"), "exercise");
  assert.equal(L.noteIconSymbol("valise"), null);
  assert.equal(L.noteIconSymbol(null), null);
  // Chaque icône existe dans la collection dessinée sur Android et le web.
  const symbols = JSON.parse(readFileSync("node_modules/expo-symbols/build/android/symbols.json", "utf8"));
  for (const [, name] of L.NOTE_ICONS) assert.ok(name in symbols, name);
  for (const name of ["add_reaction", "check_box"]) assert.ok(name in symbols, name);
  // « Créée le … · modifiée … ».
  assert.equal(L.noteDates({ createdAt: "2026-12-18 09:00:00", updatedAt: "2026-12-18 09:00:30" }, "2026-12-20"), "Créée le 18 déc.");
  assert.equal(L.noteDates({ createdAt: "2026-12-18 09:00:00", updatedAt: "2026-12-20 07:05:00" }, "2026-12-20"), "Créée le 18 déc. · modifiée à 07:05");
  assert.equal(L.noteDates({ createdAt: "2025-12-18 09:00:00", updatedAt: "2026-12-19 07:05:00" }, "2026-12-20"), "Créée le 18 déc. 2025 · modifiée le 19 déc.");
});

t("lot 38 : icônes au trait à la place des caractères, police livrée avec l'appli (hors connexion)", () => {
  const symbols = JSON.parse(readFileSync("node_modules/expo-symbols/build/android/symbols.json", "utf8"));
  const read = (f: string) => readFileSync(f, "utf8");
  const settings = read("src/app/reglages/index.tsx");
  const icons = [...settings.matchAll(/<SettingsRow icon="([^"]+)" title="([^"]+)"/g)].map((m) => [m[2], m[1]]);
  assert.deepEqual(icons, [
    ["Matin", "wb_twilight"], ["Soir", "bedtime"], ["Catégories", "palette"],
    ["Tâches répétées", "repeat"], ["Sauvegarde", "download"], ["Confidentialité", "lock"],
  ]);
  for (const name of [...icons.map((x) => x[1]), "settings", "search", "edit"]) assert.ok(name in symbols, name);
  // Les anciens caractères ne reviennent pas dans ces écrans.
  for (const f of ["src/app/reglages/index.tsx", "src/app/(tabs)/index.tsx", "src/app/(tabs)/journal.tsx", "src/app/bloc-notes.tsx", "src/components/today/day-lists.tsx"])
    assert.doesNotMatch(read(f), /[⚙☀☾◉↻⇩⌕✎]/u, f);
  // Hors connexion : la police du trait léger est un fichier embarqué avec l'appli, jamais une adresse internet.
  assert.match(read("node_modules/expo-symbols/build/android/weights/light/index.js"), /from '@expo-google-fonts\/material-symbols\/300Light'/);
  assert.match(read("node_modules/@expo-google-fonts/material-symbols/300Light/index.js"), /require\(["']\.\/[^"']+\.ttf["']\)/);
});

t("lot 23c : notes du bloc-notes dans « Notes du jour »", () => {
  const note = (id: string, createdAt: string, updatedAt: string): NotepadNote => ({ id, icon: null, title: id, body: "", pinned: false, createdAt, updatedAt });
  const notes = [
    note("creee", "2026-12-20 18:00:00", "2026-12-20 18:00:00"),
    note("modifiee", "2026-12-01 08:00:00", "2026-12-20 07:30:00"),
    note("creee-puis-modifiee-demain", "2026-12-20 12:15:00", "2026-12-21 09:00:00"),
    note("autre", "2026-12-02 08:00:00", "2026-12-03 08:00:00"),
  ];
  assert.deepEqual(L.notepadOfDay(notes, "2026-12-20").map((x) => `${x.time} ${x.note.id}`), ["07:30 modifiee", "12:15 creee-puis-modifiee-demain", "18:00 creee"]);
  assert.deepEqual(L.notepadOfDay(notes, "2026-12-21").map((x) => `${x.time} ${x.note.id}`), ["09:00 creee-puis-modifiee-demain"]);
  assert.deepEqual(L.notepadOfDay(notes, "2026-12-01").map((x) => x.note.id), ["modifiee"]);
  assert.deepEqual(L.notepadOfDay([], "2026-12-20"), []);
  assert.equal(notes[0].id, "creee"); // la liste reçue n'est pas triée sur place
});

// ——— Chantier Séances, S1 : onglet Séances ———

t("S1 : ce qui a été fait par exercice (séries identiques ou non, charge, durée, distance)", () => {
  const reps = { kind: "reps" as const };
  assert.equal(L.doneSummary(reps, [{ value: 8, load: 70 }, { value: 8, load: 70 }, { value: 8, load: 70 }, { value: 8, load: 70 }]), "4 × 8 à 70 kg");
  assert.equal(L.doneSummary(reps, [{ value: 8, load: 70 }, { value: 8, load: 70 }, { value: 7, load: 70 }, { value: 6, load: 67.5 }]), "8, 8, 7 à 70 kg, puis 6 à 67,5 kg");
  // Lot 65a : une partie par charge, dans l'ordre (le curl du 29 déc. se lisait « 10, 10, 8, 8 à 32 kg »).
  const at = (...sets: [number, number | null][]) => L.doneSummary(reps, sets.map(([value, load]) => ({ value, load })));
  assert.equal(at([10, 39], [10, 39], [10, 39], [10, 45]), "3 × 10 à 39 kg, puis 10 à 45 kg");
  assert.equal(at([10, 27], [10, 27], [8, 32], [8, 32]), "2 × 10 à 27 kg, puis 2 × 8 à 32 kg");
  assert.equal(at([8, null], [7, null], [7, 0], [6, null]), "8, 7, 7, 6");
  assert.equal(at([8, null], [8, null], [6, 10]), "2 × 8 sans poids, puis 6 à 10 kg");
  assert.equal(at([8, 40], [8, 50], [8, 40]), "1 × 8 à 40 kg, puis 8 à 50 kg, puis 8 à 40 kg");
  assert.equal(L.doneSummary(reps, [{ value: 12 }, { value: 12 }, { value: 12 }]), "3 × 12");
  assert.equal(L.doneSummary(reps, [{ value: 8 }]), "1 × 8");
  assert.equal(L.doneSummary({ kind: "duree" }, [{ value: 45 }, { value: 40 }]), "45 s, 40 s");
  assert.equal(L.doneSummary({ kind: "distance" }, [{ value: 5250 }]), "5,25 km");
  assert.equal(L.doneSummary({ kind: "distance" }, [{ value: 5250, seconds: 1638 }]), "5,25 km en 27:18");
  assert.equal(L.doneSummary(reps, []), "—");
  assert.equal(L.doneSummary(reps, [{ value: 8, load: 70 }]), "1 × 8 à 70 kg"); // « 8 à 70 kg » se lirait comme un intervalle
});

t("S1 : résumé d'une séance prévue (exercices, séries, semaine du programme)", () => {
  const d = empty();
  d.programs = [{ id: "p", name: "Pull B", planId: "pl", exercises: [
    { id: "e1", name: "Tractions", kind: "reps", sets: 4, target: 8, restSec: 90, measureTypeId: "t1" },
    { id: "e2", name: "Rowing", kind: "reps", sets: 3, target: 10, restSec: 90, measureTypeId: "t2", load: 40 },
  ] }];
  d.imports = [{ id: "pl", name: "Force", weeks: 8, start: "2026-11-23" }];
  const s = { id: "s", date: "2026-12-10", start: "18:00", end: "19:00", title: "Pull B", habitId: null, ruleId: null, done: false, kind: "seance" as const, programId: "p" };
  d.imports[0].removed = true;
  d.measures["2026-12-10"] = [
    { id: "m1", date: "2026-12-10", typeId: "t1", value: 8, time: "18:05", slotId: "s" },
    { id: "m2", date: "2026-12-10", typeId: "t1", value: 7, time: "18:08", slotId: "s" },
    { id: "m3", date: "2026-12-10", typeId: "t2", value: 10, time: "18:20", slotId: "autre" },
  ];
  assert.deepEqual(L.doneExercises(d, s), [{ name: "Tractions", summary: "8, 7" }, { name: "Rowing", summary: "—" }]);
});

t("S1b : modèles listés, historique des séances faites", () => {
  const d = empty();
  d.programs = [
    { id: "p", name: "Pull", exercises: [] },
    { id: "q", name: "Vieux", exercises: [], archived: true },
    { id: "r", name: "Pull", exercises: [], sourceId: "p" },
  ];
  assert.deepEqual(L.sessionModels(d).map((p) => p.id), ["p"]);
  const s = (id: string, date: string, start: string, done = false) => ({ id, date, start, end: start ? "19:00" : "", title: id, habitId: null, ruleId: null, done, kind: "seance" as const, untimed: !start });
  d.slots["2026-12-07"] = [s("a", "2026-12-07", "18:00", true), s("b", "2026-12-07", "07:00", true), { ...s("t", "2026-12-07", "08:00", true), kind: "tache" as const }];
  d.slots["2026-12-08"] = [s("c", "2026-12-08", ""), s("d", "2026-12-08", "07:00")];
  d.workouts = [
    { id: "w", slotId: "c", date: "2026-12-08", programId: null, planId: null, durationSec: 1814, rpe: 7 },
    { id: "x", slotId: "d", date: "2026-12-08", programId: null, planId: null, durationSec: null, rpe: null }, // commencée, pas finie
  ];
  assert.deepEqual(L.sessionHistory(d).map((x) => x.id), ["c", "a", "b"]);
  assert.equal(L.doneLength(d, d.slots["2026-12-08"][0]), "30 min, ressenti 7 sur 10");
  assert.equal(L.doneLength(d, d.slots["2026-12-07"][0]), "");
});

t("lot 65b4 : la séance du jour faite tient en une ligne ; « Modifier » ne s'étire pas sur Android", () => {
  const d = empty();
  d.programs = [{ id: "p", name: "Pull A", exercises: [{ id: "e", name: "Tractions", kind: "reps", sets: 4, target: 8, restSec: 90, load: null, measureTypeId: "t1" }] }];
  const s = { id: "s", date: "2026-12-10", start: "18:00", end: "19:00", title: "Pull A", habitId: null, ruleId: null, done: true, kind: "seance" as const, programId: "p" };
  const line = (durationSec: number | null, rpe: number | null) => {
    d.workouts = [{ id: "w", slotId: "s", date: s.date, programId: "p", planId: null, durationSec, rpe, planned: [{ typeId: "t1", sets: 4 }] }];
    return L.doneLine(d, s);
  };
  assert.equal(line(53 * 60, 8), "53 min, ressenti 8 sur 10");
  assert.equal(line(35 * 60, null), "Séance faite, 35 min");
  assert.equal(line(null, 8), "Séance faite, ressenti 8 sur 10");
  assert.equal(line(null, null), "Séance faite");
  d.workouts = [];
  assert.equal(L.doneLine(d, s), "Séance faite"); // cochée sans chrono
  // Finie avant la fin : jamais dite « faite ».
  d.measures[s.date] = [{ id: "m1", date: s.date, typeId: "t1", value: 8, time: "18:05", slotId: "s" }];
  assert.equal(line(12 * 60, null), "Séance arrêtée, 12 min");
  assert.equal(line(12 * 60, 6), "Séance arrêtée, 12 min"); // sur une seule ligne à 360 px
  assert.equal(line(null, null), "Séance arrêtée");
  // Android donnait à « Modifier » toute la ligne : un bouton d'une rangée placée dans une rangée ne s'étire pas.
  const short = /\bshort: \{([^}]*)\}/.exec(readFileSync("src/components/session/climb-lines.tsx", "utf8"));
  assert.ok(short, "style « short » introuvable");
  assert.ok(!/flex/.test(short[1]), short[1]);
});

t("lot 20 : séries de la dernière séance du même nom (Push A), charge préremplie série par série, ligne grise", () => {
  const d = empty();
  d.programs = [
    { id: "p", name: "Push A", exercises: [{ id: "e", name: "Développé couché", kind: "reps", sets: 3, target: 8, restSec: 90, load: 50, measureTypeId: "dc" }] },
    { id: "pc", name: "Push A", exercises: [], sourceId: "p" }, // copie « juste aujourd'hui »
    { id: "p2", name: "push-a", exercises: [] }, // même nom, autre modèle (programme réimporté), écrit autrement
    { id: "q", name: "Push B", exercises: [] },
  ];
  const s = (id: string, date: string, programId: string) => ({ id, date, start: "18:00", end: "19:00", title: id, habitId: null, ruleId: null, done: false, kind: "seance" as const, programId });
  const w = (slotId: string, date: string, programId: string) => ({ id: `w${slotId}`, slotId, date, programId, planId: null, durationSec: 3000, rpe: null });
  const m = (slotId: string, date: string, value: number, load: number | null, typeId = "dc") => ({ id: `${slotId}-${value}-${load}`, date, typeId, value, time: "18:10", slotId, load });
  const today = s("now", "2026-12-10", "p");
  assert.deepEqual(L.lastSets(d, today, "dc"), []);
  assert.equal(L.lastSetLabel({ kind: "reps" }, [], 0), "");
  d.workouts = [w("a", "2026-12-01", "pc"), w("b", "2026-12-03", "q"), w("c", "2026-12-05", "p2"), w("f", "2026-12-12", "p")];
  d.measures["2026-12-01"] = [m("a", "2026-12-01", 8, 60), m("a", "2026-12-01", 8, 62.5)];
  d.measures["2026-12-03"] = [m("b", "2026-12-03", 10, 99)]; // Push B : jamais reprise
  d.measures["2026-12-05"] = [m("c", "2026-12-05", 5, 20, "autre")]; // même nom, mais pas cet exercice
  d.measures["2026-12-12"] = [m("f", "2026-12-12", 1, 200)]; // séance future : ignorée
  // La plus récente où l'exercice a des séries : la copie du 1er (le 5 n'en a pas pour cet exercice).
  assert.deepEqual(L.lastSets(d, today, "dc").map((x) => x.load), [60, 62.5]);
  d.measures["2026-12-05"].push(m("c", "2026-12-05", 7, 65), m("c", "2026-12-05", 6, null));
  assert.deepEqual(L.lastSets(d, today, "dc").map((x) => [x.value, x.load]), [[7, 65], [6, null]]); // même nom, écrit autrement
  assert.deepEqual(L.lastSets(d, today, null), []);
  // Sa propre séance n'est jamais « la dernière fois ».
  d.workouts.push(w("now", "2026-12-10", "p"));
  d.measures["2026-12-10"] = [m("now", "2026-12-10", 3, 100)];
  assert.deepEqual(L.lastSets(d, today, "dc").map((x) => x.load), [65, null]);
  // Charge : même série la dernière fois, sinon la série d'avant aujourd'hui, sinon le modèle, sinon rien.
  const last = L.lastSets(d, today, "dc");
  const kg = (n: number, planned: number | null, byHand = false, noted: number[] = []) => {
    const p = L.proposedLoad({ last: n < 0 ? [] : last, noted: noted.map((load) => ({ load })), planned, byHand });
    return [p.load, p.from];
  };
  assert.deepEqual(kg(0, 50), [65, ""]);
  assert.deepEqual(kg(0, 50, false, [65]), [0, ""]); // sans charge la dernière fois à cette série : pareil
  assert.deepEqual(kg(0, 50, false, [70]), [70, "avant"]); // changée : elle reste pour les suivantes
  assert.deepEqual(kg(0, 50, false, [70, 70]), [70, ""]); // série qui n'existait pas la dernière fois : rien à comparer
  assert.deepEqual(kg(-1, 50), [50, ""]);
  assert.deepEqual(kg(-1, null), [0, ""]);
  // Lot 57b : réglée à la main, la charge prévue passe avant la dernière fois.
  assert.deepEqual(kg(0, 62.5, true), [62.5, "programme"]);
  assert.deepEqual(kg(0, 62.5, true, [60]), [60, "avant"]);
  assert.deepEqual(kg(0, null, true), [0, "programme"]);
  const byHand = (loadSet?: string, x = {}) => L.loadByHand(d, { ...today, programId: "copie" }, { kind: "reps", measureTypeId: "dc", loadSet, ...x }, last);
  const done = `${last[0].date} ${last[0].time}`;
  assert.deepEqual([byHand(), byHand("seance"), byHand("2000-01-01 00:00"), byHand(done), byHand("2099-01-01 00:00"), byHand("seance", { kind: "duree" })], [false, true, false, false, true, false]);
  assert.equal(L.loadByHand(d, today, { kind: "reps", measureTypeId: "dc", loadSet: "seance" }, last), false); // même liste, déjà faite dans une autre séance
  assert.equal(L.lastSetLabel({ kind: "reps" }, last, 0), "Dernière fois : 7 à 65 kg");
  assert.equal(L.lastSetLabel({ kind: "reps" }, last, 1), "Dernière fois : 6 reps");
  assert.equal(L.lastSetLabel({ kind: "reps" }, last, 2), "");
  assert.equal(L.lastSetLabel({ kind: "reps" }, [{ value: 8, load: 72.5 }], 0), "Dernière fois : 8 à 72,5 kg");
  assert.equal(L.lastSetLabel({ kind: "duree" }, [{ value: 45, load: null }], 0), "Dernière fois : 45 s"); // comme la carte de la séance
  assert.equal(L.lastSetLabel({ kind: "distance" }, [{ value: 5250, load: null, seconds: 1638 }], 0), "Dernière fois : 5,25 km en 27:18");
  assert.equal(L.lastSetLabel({ kind: "intervalles" }, [{ value: 600, load: null }], 0), "");
});

t("Lot 65a : charge proposée, série après série", () => {
  const load = (kg: number) => ({ load: kg });
  /** Charges proposées pour 4 séries ; `change` : ce qui est mis à la main à certaines séries. */
  const run = (last: number[], change: Record<number, number> = {}, x: { planned?: number; byHand?: boolean } = {}) => {
    const noted: { load: number }[] = [];
    const out: number[] = [];
    for (let i = 0; i < 4; i++) {
      out.push(L.proposedLoad({ last: last.map(load), noted, planned: x.planned, byHand: x.byHand }).load);
      noted.push(load(change[i] ?? out[i]));
    }
    return out;
  };
  assert.deepEqual(run([39, 39, 39, 45]), [39, 39, 39, 45]); // sans changement, rien ne bouge
  assert.deepEqual(run([39, 39, 39, 45], { 1: 41 }), [39, 39, 41, 41]); // changée : elle reste
  assert.deepEqual(run([27, 27, 27, 27], { 0: 0 }), [27, 0, 0, 0]); // remise à zéro : un vrai choix
  assert.deepEqual(run([27, 27, 27, 27], { 0: 32, 2: 27 }), [27, 32, 32, 27]);
  assert.deepEqual(run([0, 0, 0, 0], { 0: 10 }), [0, 10, 10, 10]); // lest ajouté
  assert.deepEqual(run([], {}, { planned: 40 }), [40, 40, 40, 40]);
  assert.deepEqual(run([27, 27], { 1: 30 }, { planned: 25, byHand: true }), [25, 25, 30, 30]);
  // « Corriger la dernière série » : la série corrigée compte, dans les deux sens.
  const after = (noted: number[]) => L.proposedLoad({ last: [27, 27, 27].map(load), noted: noted.map(load), planned: null });
  assert.deepEqual([after([32]), after([27])], [{ load: 32, from: "avant" }, { load: 27, from: "" }]);
  // Réglée en pleine séance par « Modifier la séance » : elle passe avant la série d'avant.
  assert.deepEqual(L.proposedLoad({ last: [27, 27].map(load), noted: [load(30)], planned: 20, byHand: true, justSet: true }), { load: 20, from: "programme" });
  assert.deepEqual(["", "programme", "avant"].map((from) => L.loadOrigin({ load: 1, from } as L.ProposedLoad)), ["", "Réglé dans ton programme", "Ton poids de la série d’avant"]);
});

t("Lot 58a : pose du bonhomme d'après le nom, sinon d'après le type", () => {
  const pose = (name: string, type: Parameters<typeof L.poseOf>[1] = null, kind?: Parameters<typeof L.poseOf>[2]) => L.poseOf(name, type, kind);
  const expected: Record<string, string> = {
    "Développé couché": "couche", "DEVELOPPE COUCHE": "couche", "Développé militaire": "press", "Développé incliné avec haltères, prise neutre": "couche", "Bench press": "couche",
    "Overhead press": "press", "Élévations latérales": "halt", Oiseau: "halt", "Extension triceps": "curl", "Curl incliné": "curl", "Curl marteau": "curl",
    Tractions: "pull", "Pull-ups": "pull", "Face pull": "halt",
    // Lot 65b3 : à la poulie, assis ; barre et tirage menton restent debout, l'appareil de cardio reste une course.
    "Tirage vertical": "pulley", "Tirage poitrine": "pulley", Tirage: "pulley", "Lat pull-down": "pulley", "Lat pulldown": "pulley", "TIRAGE HORIZONTAL": "rameur", "Tirage horizontal": "rameur", "Seated row": "rameur", "Rowing assis à la poulie": "rameur", "Tirage menton": "row",
    "Back extension": "lombaire", "Back-extensions": "lombaire", "Extensions lombaires": "lombaire", "Gainage lombaire": "gainage", Superman: "gainage", "Triceps pushdown": "curl",
    "Ring dips": "ring", Dips: "ring", Squat: "squat", "Leg press": "squat", "Presse à cuisses": "squat", Fentes: "squat", "Leg curl": "squat",
    "Rowing barre": "row", "Soulevé de terre": "row", Rameur: "course", "Rowing machine": "course", Pompes: "pompe", "Push-ups": "pompe", "Pompes inclinées": "pompe",
    Planche: "gainage", Gainage: "gainage", "Relevés de jambes": "gainage", "Pallof press": "gainage", Footing: "course", Vélo: "course", Fractionné: "course",
  };
  for (const [name, want] of Object.entries(expected)) assert.equal(pose(name), want, name);
  // Un nom inconnu prend la pose de son type ; sans type, celle de sa façon de se compter.
  assert.deepEqual(L.EXERCISE_TYPES.map((x) => pose("Zercher", x)), ["press", "pull", "squat", "gainage", "course"]);
  assert.deepEqual([pose("Zercher"), pose("Zercher", null, "duree"), pose("Zercher", null, "distance"), pose("Zercher", null, "intervalles")], ["press", "gainage", "course", "course"]);
  // Chaque nom de la bibliothèque a une pose qui va avec son type : jamais debout barre en l'air pour des jambes ou une course.
  const fits: Record<string, string[]> = {
    Push: ["press", "couche", "halt", "curl", "ring", "pompe"], Pull: ["pull", "pulley", "rameur", "row", "curl", "halt"], Jambes: ["squat", "row"], Gainage: ["gainage", "lombaire"], Cardio: ["course", "pompe"],
  };
  for (const [type, names] of L.GUESSES) for (const name of names) assert.ok(fits[type].includes(pose(name, type)), `${name} (${type}) : ${pose(name, type)}`);
});

t("Lot 58a : nombres d'une série, au toucher et au clavier", () => {
  const reps = { kind: "reps" as const, target: 8 };
  const v = { value: 8, load: 60, seconds: null };
  assert.deepEqual(L.setFields(reps, true).map((f) => [f.key, f.unit]), [["load", "kg"], ["value", "reps"]]);
  assert.equal(L.setFields(reps, false)[0].unit, "kg de lest"); // ni charge prévue, ni dernière fois
  // Lot 65b3 : sans charge la dernière fois, un poids est du lest, ajouté pendant la séance ou réglé avant ; jamais fait, le prévu décide.
  assert.deepEqual([L.isWeighted([{ load: null }, { load: 0 }], 5), L.isWeighted([{ load: null }, { load: 5 }], null), L.isWeighted([], 40), L.isWeighted([], null)], [false, true, true, false]);
  assert.equal(L.setFieldText(reps, "load", { ...v, load: 62.5 }), "62,5");
  assert.equal(L.typeSetField(reps, "load", v, "62,5")?.load, 62.5);
  for (const bad of ["", "abc", "-2", "1000"]) assert.equal(L.typeSetField(reps, "load", v, bad), null, bad);
  assert.equal(L.typeSetField(reps, "value", v, "7,5"), null);
  assert.equal(L.stepSetField(reps, "load", { ...v, load: 1 }, -1).load, 0); // jamais en dessous de 0
  assert.equal(L.stepSetField(reps, "value", v, 1).value, 9);
  // Durée : en secondes, ou en minutes quand elle est longue.
  const plank = { kind: "duree" as const, target: 45 };
  const long = { kind: "duree" as const, target: 1200 };
  assert.deepEqual([L.setFields(plank, false)[0].unit, L.setFields(long, false)[0].unit], ["s", "min"]);
  assert.equal(L.stepSetField(plank, "value", { ...v, value: 45 }, 1).value, 50);
  assert.equal(L.setFieldText(long, "value", { ...v, value: 1230 }), "20,5");
  assert.equal(L.typeSetField(long, "value", v, "18")?.value, 1080);
  assert.equal(L.stepSetField(long, "value", { ...v, value: 1200 }, -1).value, 1140);
  // Distance et temps : le clavier des nombres n'a pas de « : ».
  const run = { kind: "distance" as const, target: 5000 };
  assert.equal(L.typeSetField(run, "value", v, "5,25")?.value, 5250);
  assert.deepEqual(["27:18", "27,18", "27.18", "27"].map((x) => L.typeSetField(run, "seconds", v, x)?.seconds), [1638, 1638, 1638, 1620]);
  assert.equal(L.typeSetField(run, "seconds", v, "27,75"), null);
  assert.equal(L.typeSetField(run, "seconds", { ...v, seconds: 90 }, "")?.seconds, null); // vidé : plus noté
  assert.equal(L.setFieldText(run, "seconds", v), "");
  assert.equal(L.stepSetField(run, "seconds", { ...v, value: 5000 }, 1).seconds, 1800); // première fois : 6 min au km
  assert.equal(L.stepSetField(run, "seconds", v, 1, 1638).seconds, 1638); // sinon la dernière fois
  assert.equal(L.stepSetField(run, "seconds", { ...v, seconds: 1638 }, 1).seconds, 1653);
  // Textes du repos.
  assert.deepEqual(L.nextSetText({ kind: "reps", target: 10 }, 30), { main: "30 kg", times: "10" });
  assert.deepEqual([L.nextSetText({ kind: "reps", target: 10 }, 0).main, L.nextSetText(plank, 0).main, L.nextSetText(run, 0).main], ["10 reps", "45 s", "5 km"]);
  assert.deepEqual([L.setLabel(reps, { value: 1, load: null }), L.setLabel(reps, { value: 8, load: 50 })], ["1 rep", "8 à 50 kg"]);
  // Lot 58c : un retex tient en une phrase, sans retour à la ligne ni espace en trop.
  assert.deepEqual(["  Coudes serrés,\n pause en bas ", " \n ", "a".repeat(89) + " bc"].map(L.cleanRetex), ["Coudes serrés, pause en bas", "", "a".repeat(89)]);
  assert.deepEqual(["Développé couché", "Élévations latérales", "TRX row", "L-sit"].map(L.inSentence), ["développé couché", "élévations latérales", "TRX row", "l-sit"]);
});

t("S2 : note « pour la prochaine fois » reprise du même modèle (copie du jour comprise), effacée = rien", () => {
  const d = empty();
  d.programs = [
    { id: "p", name: "Pull", exercises: [{ id: "e", name: "Tractions", kind: "reps", sets: 4, target: 8, restSec: 90, measureTypeId: "t" }] },
    { id: "pc", name: "Pull", exercises: [], sourceId: "p" }, // copie « juste aujourd'hui »
    { id: "q", name: "Push", exercises: [] },
  ];
  const s = (id: string, date: string, programId: string) => ({ id, date, start: "18:00", end: "19:00", title: id, habitId: null, ruleId: null, done: false, kind: "seance" as const, programId });
  const w = (slotId: string, date: string, programId: string, note: string | null | undefined, durationSec: number | null = 3000) => ({ id: `w${slotId}`, slotId, date, programId, planId: null, durationSec, rpe: null, note });
  const today = s("now", "2026-12-10", "p");
  assert.equal(L.previousNote(d, today), "");
  d.workouts = [w("a", "2026-12-01", "p", "Forme au rowing"), w("b", "2026-12-03", "pc", null), w("c", "2026-12-05", "q", "Pas celle-ci")];
  assert.equal(L.previousNote(d, today), ""); // lot 58d : la dernière fois (le 3, une copie) n'a pas de note, une plus vieille ne ressort pas
  d.workouts.push(w("b2", "2026-12-04", "pc", "Ajouter des dips"));
  assert.equal(L.previousNote(d, today), "Ajouter des dips"); // une nouvelle note remplace l'ancienne
  assert.equal(L.previousNoteTitle(d, today), "Ta note du 4 décembre"); // le jour de cette séance-là (lot 65b1)
  // Onglet Séances (lot 65b3) : sur une seule ligne, retours à la ligne compris.
  d.workouts.at(-1)!.note = "Ajouter\n des dips ";
  assert.deepEqual(L.previousNoteLine(d, today), { note: "Ajouter des dips", when: "Ta note du 4 décembre" });
  d.workouts.push(w("e", "2026-12-06", "p", ""));
  assert.equal(L.previousNote(d, today), ""); // effacée
  assert.equal(L.previousNoteLine(d, today), null);
  d.workouts.push(w("now", "2026-12-10", "p", "La mienne"));
  // Une séance future ou commencée sans être finie ne compte pas.
  d.workouts.push(w("f", "2026-12-12", "p", "Futur"), w("g", "2026-12-09", "p", "Pas finie", null));
  assert.equal(L.previousNote(d, today), "");
});

t("lot 65b3 : deux colonnes d'exercices, plus large du côté du long résumé quand l'autre a la place", () => {
  const e = (name: string, summary: string) => ({ name, summary });
  const pull = [e("Pull-ups", "4 × 8"), e("Tirage vertical", "4 × 8 à 45 kg"), e("Tirage horizontal", "4 × 8 à 45 kg"), e("Curl biceps", "2 × 10 à 27 kg, puis 2 × 8 à 32 kg"), e("Back extension", "10, 12, 12, 12")];
  assert.equal(L.pairSummary(pull[3].summary), "2\u00a0×\u00a010\u00a0à\u00a027\u00a0kg, 2\u00a0×\u00a08\u00a0à\u00a032\u00a0kg");
  assert.equal(L.pairSummary("1 × 8 à 5 kg, puis 8 à 7,5 kg"), "1\u00a0×\u00a08\u00a0à\u00a05\u00a0kg, 1\u00a0×\u00a08\u00a0à\u00a07,5\u00a0kg"); // une seule série : son nombre est écrit
  assert.equal(L.pairSummary("—"), "pas fait");
  assert.deepEqual(L.pairColumns(pull), [2, 3]);
  assert.deepEqual(L.pairColumns([pull[3], pull[0]]), [3, 2]);
  assert.deepEqual(L.pairColumns(pull.slice(0, 3)), [1, 1]);
  assert.deepEqual(L.pairColumns([pull[0], pull[1], pull[3]]), [1, 1]); // seul sur sa rangée : il a déjà toute la largeur
  assert.deepEqual(L.pairColumns([e("Développé couché incliné", "4 × 8"), pull[3]]), [1, 1]); // l'autre colonne a besoin de sa place
  assert.deepEqual(L.pairColumns([]), [1, 1]);
});

t("lot 58d : depuis la dernière fois", () => {
  const e = (name: string, o = {}) => ({ id: name, name, kind: "reps" as const, sets: 3, target: 10, restSec: 60, measureTypeId: name, ...o });
  const list = [e("Couché"), e("Dips"), e("Squat"), e("Curl"), e("Planche", { kind: "duree" }), e("Footing", { kind: "distance", sets: 1 })];
  const slot = (id: string, date: string) => ({ id, date, start: "18:00", end: "19:00", title: "Push A", habitId: null, ruleId: null, done: true, kind: "seance" as const, programId: "p" });
  type Sets = Record<string, [number, number?, number?][]>;
  const gaps = (before: Sets, now: Sets, o: object = {}, exercises: object[] = list) => {
    const notes = (slotId: string, date: string, sets: Sets) => Object.entries(sets).flatMap(([typeId, l]) => l.map(([value, load, seconds], i) => ({ id: `${slotId}${typeId}${i}`, date, typeId, value, time: "18:10", slotId, load: load ?? null, seconds: seconds ?? null })));
    const w = (id: string, date: string) => ({ id, slotId: id, date, programId: "p", planId: null, durationSec: 1800, rpe: null });
    const today = { ...slot("b", "2026-12-08"), ...o };
    const data = {
      ...empty(),
      programs: [{ id: "p", name: "Push A", exercises }],
      slots: { "2026-12-01": [slot("a", "2026-12-01")], "2026-12-08": [today] },
      workouts: [...(Object.keys(before).length ? [w("a", "2026-12-01")] : []), w("b", "2026-12-08")],
      measures: { "2026-12-01": notes("a", "2026-12-01", before), "2026-12-08": notes("b", "2026-12-08", now) },
    } as unknown as Data;
    return L.sinceLast(data, today)?.map((g) => `${g.up ? "↑" : "↓"} ${g.name} ${g.text.replace(/\u00a0/g, " ")}`) ?? null;
  };
  // Hausse et baisse : kilos si la charge la plus lourde a changé (même avec plus de répétitions), sinon répétitions.
  assert.deepEqual(gaps({ Couché: [[8, 50], [8, 50]], Dips: [[10], [9]] }, { Couché: [[6, 52.5], [6, 50]], Dips: [[9], [9]] }), ["↑ Couché + 2,5 kg", "↓ Dips − 1 rep"]);
  assert.deepEqual(gaps({ Dips: [[10], [9]] }, { Dips: [[12], [10]] }), ["↑ Dips + 3 reps"]);
  assert.deepEqual(gaps({ Dips: [[10]] }, { Dips: [[10, 5]] }), ["↑ Dips + 5 kg"]); // premier lest
  // Égalité, première fois, exercice jamais fait avant.
  assert.deepEqual(gaps({ Couché: [[8, 50]] }, { Couché: [[8, 50]] }), []);
  assert.deepEqual(gaps({ Dips: [[10], [8]] }, { Dips: [[9], [9]] }), []);
  assert.equal(gaps({}, { Couché: [[8, 50]] }), null);
  assert.equal(gaps({ Dips: [[10]] }, { Couché: [[8, 50]] }), null);
  // Finie avant la fin ou semaine allégée : autant de séries des deux côtés, pas de fausse baisse.
  assert.deepEqual(gaps({ Couché: [[8, 50], [8, 55], [8, 60]], Dips: [[10]] }, { Couché: [[8, 50]] }), []);
  assert.deepEqual(gaps({ Dips: [[10], [9], [8]] }, { Dips: [[11], [9]] }, { deload: true }), ["↑ Dips + 1 rep"]);
  assert.deepEqual(gaps({ Dips: [[10], [9]] }, { Dips: [[10], [9], [8]] }), []); // une série de plus que la dernière fois
  // Durée, distance ; à distance égale, le temps mis.
  assert.deepEqual(gaps({ Planche: [[45], [45]] }, { Planche: [[60], [90]] }), ["↑ Planche + 1 min"]);
  assert.deepEqual(gaps({ Footing: [[5000, 0, 1500]] }, { Footing: [[5250, 0, 1600]] }), ["↑ Footing + 250 m"]);
  assert.deepEqual(gaps({ Footing: [[5000, 0, 1500]] }, { Footing: [[5000, 0, 1420]] }), ["↑ Footing 1 min 20 plus vite"]);
  assert.deepEqual(gaps({ Footing: [[5000, 0, 1500]] }, { Footing: [[5000, 0, 1510]] }), ["↓ Footing 10 s plus lent"]);
  assert.deepEqual(gaps({ Footing: [[5000]] }, { Footing: [[5000, 0, 1510]] }), []);
  // Trois lignes au plus, les plus gros écarts en proportion, hausses d'abord.
  const many = [{ Couché: [[8, 100]], Dips: [[10]], Squat: [[10, 50]], Curl: [[10, 10]] }, { Couché: [[8, 102.5]], Dips: [[5]], Squat: [[10, 60]], Curl: [[10, 11]] }] as [Sets, Sets];
  assert.deepEqual(gaps(...many), ["↑ Squat + 10 kg", "↑ Curl + 1 kg", "↓ Dips − 5 reps"]);
  // Une charge montée d'un cran passe avant une répétition de plus par série.
  const step: Sets = { Couché: [[8, 40]], Dips: [[10]], Squat: [[14, 15]], Curl: [[10, 10]] };
  assert.deepEqual(gaps(step, { Couché: [[8, 42.5]], Dips: [[11]], Squat: [[15, 15]], Curl: [[5, 10]] }), ["↑ Couché + 2,5 kg", "↑ Dips + 1 rep", "↓ Curl − 5 reps"]);
  // Le même exercice deux fois dans la séance : une seule ligne.
  assert.deepEqual(gaps({ Dips: [[10], [10]] }, { Dips: [[11], [11]] }, {}, [e("Dips", { sets: 1 }), { ...e("Dips", { sets: 1 }), id: "x" }]), ["↑ Dips + 2 reps"]);
});

t("S2 : durée estimée (moyenne des 3 dernières, sinon calcul arrondi à 5 min)", () => {
  const d = empty();
  d.programs = [
    { id: "p", name: "Force", exercises: [
      { id: "a", name: "Squat", kind: "reps", sets: 4, target: 8, restSec: 120, measureTypeId: "t1" }, // 96 + 480 s
      { id: "b", name: "Gainage", kind: "duree", sets: 3, target: 45, restSec: 60, measureTypeId: "t2" }, // 135 + 180 s
      { id: "c", name: "Footing", kind: "distance", sets: 1, target: 5000, restSec: 0, measureTypeId: "t3" }, // 1800 s
      { id: "e", name: "HIIT", kind: "intervalles", sets: 1, target: 1, restSec: 0, measureTypeId: "t4", intervals: { warmupSec: 60, groups: [{ repeat: 4, steps: [{ name: "Effort", sec: 30 }, { name: "Repos", sec: 30 }] }], cooldownSec: 0, sound: "bip" } }, // 300 s
    ] },
    { id: "vide", name: "Vide", exercises: [] },
  ];
  const s = { id: "s", date: "2026-12-10", start: "18:00", end: "19:00", title: "Force", habitId: null, ruleId: null, done: false, kind: "seance" as const, programId: "p" };
  assert.equal(L.estimateMinutes(d, s), 50); // 2991 s ≈ 49,9 min
  assert.equal(L.estimateLabel(d, s), "~50 min");
  const w = (id: string, date: string, sec: number | null) => ({ id, slotId: id, date, programId: "p", planId: null, durationSec: sec, rpe: null });
  d.workouts = [w("1", "2026-11-01", 9999), w("2", "2026-12-01", 3000), w("3", "2026-12-03", 3300), w("4", "2026-12-05", 3600), w("5", "2026-12-08", null)];
  assert.equal(L.estimateMinutes(d, s), 55); // 3 dernières finies : 50, 55, 60 min
  d.workouts.push(w("6", "2026-12-09", 4500));
  assert.equal(L.estimateLabel(d, s), "~1 h 05"); // (3300 + 3600 + 4500) / 3 = 3800 s ≈ 63 min → 65
  assert.equal(L.estimateMinutes(d, { ...s, programId: "vide" }), null);
  assert.equal(L.estimateMinutes(d, { ...s, programId: null }), null);
});

t("S2 : semaines de l'onglet Séances (relative, dates)", () => {
  assert.equal(L.weekRelative("2026-12-13", "2026-12-07"), "cette semaine");
  assert.equal(L.weekRelative("2026-12-14", "2026-12-13"), "semaine prochaine");
  assert.equal(L.weekRelative("2026-12-06", "2026-12-07"), "semaine dernière");
  assert.equal(L.weekRelative("2027-01-04", "2026-12-10"), "dans 4 semaines");
  assert.equal(L.weekRelative("2026-11-16", "2026-12-10"), "il y a 3 semaines");
  assert.equal(L.weekRange("2026-12-10"), "7 – 13 déc.");
  assert.equal(L.weekRange("2026-12-30"), "28 déc. – 3 janv.");
});

t("S2b, lot 65b2 : corriger une séance faite (ce qui est noté, ajout de série, une série sur sa ligne)", () => {
  const d = empty();
  d.programs = [{ id: "p", name: "Mix", exercises: [
    { id: "a", name: "Développé-couché à l'élastique", kind: "reps", sets: 3, target: 8, restSec: 90, measureTypeId: "t1", load: 60 },
    { id: "b", name: "Gainage", kind: "duree", sets: 2, target: 45, restSec: 30, measureTypeId: "t2" },
    { id: "c", name: "Footing", kind: "distance", sets: 1, target: 5000, restSec: 0, measureTypeId: "t3" },
    { id: "e", name: "Note libre", kind: "reps", sets: 1, target: 1, restSec: 0, measureTypeId: null },
  ] }];
  const s = { id: "s", date: "2026-12-08", start: "18:00", end: "19:00", title: "Mix", habitId: null, ruleId: null, done: true, kind: "seance" as const, programId: "p" };
  d.measures["2026-12-08"] = [
    { id: "m1", date: "2026-12-08", typeId: "t1", value: 8, time: "18:05", slotId: "s", load: 62.5 },
    { id: "m2", date: "2026-12-08", typeId: "t2", value: 45, time: "18:20", slotId: "s" },
    { id: "m3", date: "2026-12-08", typeId: "t3", value: 5250, time: "18:40", slotId: "s", seconds: 1638 },
    { id: "m4", date: "2026-12-08", typeId: "t1", value: 99, time: "20:00", slotId: "autre" },
  ];
  d.workouts = [{ id: "w", slotId: "s", date: "2026-12-08", programId: "p", planId: null, durationSec: 3254, rpe: 7, note: "Dips" }];
  const edit = L.workoutEdit(d, s);
  assert.deepEqual(edit, {
    sets: [
      { id: "m1", typeId: "t1", value: 8, load: 62.5, seconds: null },
      { id: "m2", typeId: "t2", value: 45, load: null, seconds: null },
      { id: "m3", typeId: "t3", value: 5250, load: null, seconds: 1638 },
    ], // ni la série d'un autre bloc, ni l'exercice sans mesure
    durationSec: 3254,
    rpe: 7,
    note: "Dips",
  });
  // Ajouter une série : la dernière recopiée, sinon ce qui était prévu.
  const [a, b, c] = d.programs[0].exercises;
  assert.deepEqual(L.addedSet(a, "t1", d.measures["2026-12-08"][0]), { id: null, typeId: "t1", value: 8, load: 62.5, seconds: null });
  assert.deepEqual(L.addedSet(a, "t1"), { id: null, typeId: "t1", value: 8, load: 60, seconds: null });
  assert.deepEqual(L.addedSet(a, "t1", { value: 6, load: null }), { id: null, typeId: "t1", value: 6, load: null, seconds: null }); // sans poids : le prévu ne revient pas
  assert.deepEqual(L.addedSet(b, "t2"), { id: null, typeId: "t2", value: 45, load: null, seconds: null });
  assert.deepEqual(L.addedSet(c, "t3", d.measures["2026-12-08"][2]), { id: null, typeId: "t3", value: 5250, load: null, seconds: 1638 });
  // Une série sur sa ligne.
  assert.deepEqual(L.setCells(a, { value: 8, load: 62.5 }), { main: "8 reps", end: "62,5 kg" });
  assert.deepEqual(L.setCells(a, { value: 1, load: null }).end, "sans poids");
  assert.deepEqual(L.setCells(b, { value: 45 }), { main: "45 s", end: "" });
  assert.deepEqual(L.setCells(c, { value: 5250, seconds: 1638 }), { main: "5,25 km", end: "27:18" });
  // Durée en minutes entières, au moins une ; jamais notée : rien.
  assert.deepEqual([3254, 20, null, undefined].map((x) => L.wholeMinutes(x)), [54, 1, null, null]);
  assert.equal(L.dayTitle("2026-12-08", "2026-12-29"), "Mardi 8 décembre");
  assert.equal(L.dayTitle("2026-12-08", "2027-01-02"), "Mardi 8 décembre 2026");
});

t("lot 65b2 : un exercice présent deux fois, ses séries ne se lisent qu'une fois", () => {
  const d = empty();
  const e = (id: string, typeId: string) => ({ id, name: id, kind: "reps" as const, sets: 2, target: 8, restSec: 60, measureTypeId: typeId });
  d.programs = [{ id: "p", name: "Mix", exercises: [e("a", "t1"), e("b", "t2"), e("c", "t1")] }];
  const s = { id: "s", date: "2026-12-08", start: "18:00", end: "19:00", title: "Mix", habitId: null, ruleId: null, done: true, kind: "seance" as const, programId: "p" };
  d.measures["2026-12-08"] = [1, 2, 3, 4, 5].map((n) => ({ id: `m${n}`, date: "2026-12-08", typeId: "t1", value: n, time: `18:0${n}`, slotId: "s" }));
  assert.deepEqual(L.doneSets(d, s).map((x) => x.sets.map((m) => m.value)), [[1, 2], [], [3, 4, 5]]); // en trop : au dernier
  assert.equal(L.workoutEdit(d, s).sets.length, 5);
});

t("Lot 18 : pratique d'un bloc (tuile:préréglage, préréglage supprimé → défaut, libellé)", () => {
  const def = L.parseTiles({});
  assert.equal(L.practiceKey("meditation", "med-10"), "meditation:med-10");
  assert.deepEqual(L.parsePractice("fractionne:hiit-45-15"), { tile: "fractionne", presetId: "hiit-45-15" });
  // Identifiant de préréglage avec tirets, deux-points, accents et majuscules : gardé tel quel.
  assert.deepEqual(L.parsePractice("stretching:Étirements-Soir:2"), { tile: "stretching", presetId: "Étirements-Soir:2" });
  for (const v of [null, undefined, "", "yoga:x", "Meditation:med-10"]) assert.equal(L.parsePractice(v), null);
  assert.equal(L.practicePreset(def, null), null);
  assert.equal(L.practicePreset(def, "meditation:med-20")?.preset.minutes, 20);
  assert.equal(L.practiceLabel(def, "meditation:med-10"), "Méditation · 10 min");
  assert.equal(L.practiceLabel(def, "fractionne:hiit-45-15"), "Fractionné · 45/15 × 12");
  assert.equal(L.practiceLabel(def, null), "Aucune");
  // Préréglage supprimé plus tard : le bloc garde la tuile et prend le préréglage par défaut.
  const tiles = { ...def, meditation: L.removePreset({ ...def.meditation, defaultId: "med-5" }, "med-10") };
  assert.deepEqual([L.practicePreset(tiles, "meditation:med-10")?.tile, L.practicePreset(tiles, "meditation:med-10")?.preset.id], ["meditation", "med-5"]);
  assert.equal(L.practiceLabel(tiles, "meditation:med-10"), "Méditation · 5 min");
  assert.equal(L.practicePreset(def, "stretching")?.preset.id, "stretching-8");
});

t("S3 : tuiles « Lancer » (préréglages, défaut, réglages abîmés, habitude proposée)", () => {
  const def = L.parseTiles({});
  assert.deepEqual(L.TILE_IDS.map((id) => L.presetHint(L.defaultPreset(def[id]))), ["6 min", "10 min", "30/30"]);
  assert.deepEqual(def.meditation.presets.map((p) => `${p.name} · ${L.presetHint(p)}`), ["10 min · 10 min", "5 min · 5 min", "20 min · 20 min", "Respiration 4-7-8 · 6 min", "Carré 4-4-4-4 · 3 min", "2-5-2-5 · 2 min"]);
  assert.deepEqual(L.parseTiles({ [L.TILES_KEY]: "{pas du json" }), def);
  // Préréglage abîmé retiré ; défaut disparu → premier ; tuile vide → origine ; habitude gardée.
  const raw = {
    v: 2,
    meditation: { presets: [{ id: "x", name: "", minutes: 5 }, { id: "y", name: "Courte", minutes: 3 }, { id: "z", name: "Trop", minutes: 999 }], defaultId: "x", habitId: "h1" },
    stretching: { presets: [], defaultId: "a" },
    fractionne: { presets: [{ id: "f", name: "Tabata", plan: { warmupSec: 0, groups: [{ repeat: 8, steps: [{ name: "Effort", sec: 20 }, { name: "Récup", sec: 10 }] }], cooldownSec: 0, sound: "bip" } }], defaultId: "f", habitId: 3 },
  };
  const t = L.parseTiles({ [L.TILES_KEY]: JSON.stringify(raw) });
  assert.deepEqual(t.meditation, { presets: [{ id: "y", name: "Courte", minutes: 3 }], defaultId: "y", habitId: "h1" });
  assert.deepEqual(t.stretching, def.stretching);
  assert.equal(t.fractionne.habitId, null);
  assert.equal(L.presetHint(t.fractionne.presets[0]), "4 min");
  // Aller-retour par les réglages.
  assert.deepEqual(L.parseTiles(L.serializeTiles(t)), t);
  // Retirer : jamais le dernier ; le défaut passe au premier restant.
  assert.deepEqual(L.removePreset(t.meditation, "y"), t.meditation);
  const m = L.removePreset(def.meditation, "med-10");
  assert.deepEqual([m.presets.length, m.defaultId], [5, "med-5"]);
  assert.equal(L.removePreset(def.meditation, "med-20").defaultId, "med-10");
  // Habitude proposée : même nom, accents et majuscules ignorés ; jamais une archivée.
  const habits = [{ id: "a", name: "MEDITATION ", perWeek: 7, archived: true }, { id: "b", name: " méditation", perWeek: 7 }, { id: "c", name: "Fractionné-court", perWeek: 2 }];
  assert.equal(L.suggestedHabit(habits, "meditation")?.id, "b");
  assert.equal(L.suggestedHabit(habits, "fractionne"), undefined);
  assert.equal(L.linkedHabit(habits, { ...def.meditation, habitId: "a" }), undefined); // archivée
  assert.equal(L.linkedHabit(habits, { ...def.meditation, habitId: "b" })?.name, " méditation");
});

t("Lot 21 : préréglages de respiration (mode Respiration, ajoutés aux anciens réglages une seule fois)", () => {
  const def = L.defaultTiles();
  const breath = def.meditation.presets.filter((p) => p.breath).map((p) => [p.name, L.presetScreen(p)]);
  assert.deepEqual(breath, [["Respiration 4-7-8", "/respiration"], ["Carré 4-4-4-4", "/respiration"], ["2-5-2-5", "/respiration"]]);
  assert.equal(L.presetScreen(def.meditation.presets[0]), "/meditation");
  assert.equal(L.presetScreen(def.fractionne.presets[0]), "/intervalles");
  const carre = def.meditation.presets.find((p) => p.id === "breath-carre")!;
  assert.equal(L.planSummary(carre.plan!), "10 × (Inspire 4 s · Bloque 4 s · Expire 4 s · Bloque 4 s)");
  assert.equal(L.planSummary(def.meditation.presets.find((p) => p.id === "breath-2525")!.plan!), "10 × (Inspire 2 s · Bloque 5 s · Expire 2 s · Bloque 5 s)");
  // Réglages enregistrés avant le lot 21 (sans version) : 4-7-8 en mode Respiration, carré et 2-5-2-5 ajoutés,
  // sans « Rétablir les préréglages d'origine » ; le reste (défaut, habitude, autres préréglages) ne change pas.
  const old = JSON.parse(JSON.stringify(def));
  old.meditation.presets = old.meditation.presets.filter((p: { id: string }) => !["breath-carre", "breath-2525"].includes(p.id)).map(({ breath: _b, ...p }: { breath?: true }) => p);
  old.meditation.defaultId = "med-20";
  old.meditation.habitId = "h1";
  const up = L.parseTiles({ [L.TILES_KEY]: JSON.stringify(old) });
  assert.deepEqual(up.meditation.presets.map((p) => `${p.name}${p.breath ? " (R)" : ""}`), ["10 min", "5 min", "20 min", "Respiration 4-7-8 (R)", "Carré 4-4-4-4 (R)", "2-5-2-5 (R)"]);
  assert.deepEqual([up.meditation.defaultId, up.meditation.habitId], ["med-20", "h1"]);
  // Une fois réenregistré, un préréglage supprimé ne revient pas.
  const saved = L.parseTiles(L.serializeTiles({ ...up, meditation: L.removePreset(up.meditation, "breath-2525") }));
  assert.deepEqual(saved.meditation.presets.map((p) => p.id), ["med-10", "med-5", "med-20", "breath-478", "breath-carre"]);
  // Nom déjà pris (majuscules, accents, espaces ignorés) ou tuile pleine : rien n'est ajouté.
  const taken = { meditation: { presets: [{ id: "a", name: " carré 4-4-4-4", minutes: 5 }], defaultId: "a", habitId: null } };
  assert.deepEqual(L.parseTiles({ [L.TILES_KEY]: JSON.stringify(taken) }).meditation.presets.map((p) => p.id), ["a", "breath-2525"]);
  const full = { meditation: { presets: Array.from({ length: L.PRESETS_MAX }, (_, i) => ({ id: `m${i}`, name: `M ${i}`, minutes: i + 1 })), defaultId: "m0", habitId: null } };
  assert.equal(L.parseTiles({ [L.TILES_KEY]: JSON.stringify(full) }).meditation.presets.length, L.PRESETS_MAX);
  // Modifier un préréglage de respiration le garde en mode Respiration.
  const d = L.presetDraft("meditation", carre);
  d.name = "Carré lent";
  const r = L.savePresetDraft(def.meditation, "meditation", d, "breath-carre", () => "x");
  assert.ok(r.ok && r.value.presets.find((p) => p.id === "breath-carre")?.breath);
});

t("Lot 21 : créer un préréglage de respiration (cycles, Inspire, Bloque, Expire, Bloque)", () => {
  const def = L.defaultTiles();
  // Lecture d'un préréglage existant : 4-7-8 → rétention poumons pleins 7 s, aucune poumons vides.
  const p478 = def.meditation.presets.find((p) => p.id === "breath-478")!;
  assert.equal(L.presetDraft("meditation", p478).mode, "breath");
  assert.deepEqual(L.presetDraft("meditation", p478).breath, { cycles: "19", inhale: "4", holdIn: "7", exhale: "8", holdOut: "0" });
  assert.deepEqual(L.planToBreath(def.meditation.presets.find((p) => p.id === "breath-2525")!.plan!), { cycles: "10", inhale: "2", holdIn: "5", exhale: "2", holdOut: "5" });
  // Nouveau préréglage en mode Respiration : séquence Inspire / Bloque / Expire, rétention à 0 (ou vide) sautée.
  const d = { ...L.presetDraft("meditation"), name: "Cohérence-Été 5-5", mode: "breath" as const, breath: { cycles: "30", inhale: "5", holdIn: "0", exhale: "5", holdOut: "" } };
  const r = L.savePresetDraft(def.meditation, "meditation", d, null, () => "custom-b");
  assert.ok(r.ok);
  if (!r.ok) return;
  const made = r.value.presets.at(-1)!;
  assert.deepEqual([made.id, made.name, made.breath, L.presetScreen(made), L.presetHint(made)], ["custom-b", "Cohérence-Été 5-5", true, "/respiration", "5 min"]);
  assert.equal(L.planSummary(made.plan!), "30 × (Inspire 5 s · Expire 5 s)");
  assert.deepEqual(L.parseTiles(L.serializeTiles({ ...def, meditation: r.value })).meditation.presets.at(-1), made);
  // Repasser en séquence : plus en mode Respiration.
  const seq = L.savePresetDraft(r.value, "meditation", { ...L.presetDraft("meditation", made), mode: "sequence" }, "custom-b", () => "x");
  assert.ok(seq.ok && !seq.value.presets.at(-1)!.breath);
  // Erreurs : cycles, inspiration ou expiration absentes, durées hors bornes ou non entières.
  const err = (b: Partial<L.BreathDraft>) => {
    const x = L.checkBreathDraft({ ...L.NEW_BREATH, ...b });
    return x.ok ? "" : x.error;
  };
  assert.equal(err({ cycles: "0" }), "Nombre de cycles entre 1 et 99.");
  assert.equal(err({ cycles: "abc" }), "Nombre de cycles entre 1 et 99.");
  assert.equal(err({ inhale: "0" }), "Inspire : entre 1 et 60 secondes.");
  assert.equal(err({ exhale: "" }), "Expire : entre 1 et 60 secondes.");
  assert.equal(err({ holdIn: "61" }), "Bloque : entre 0 et 60 secondes.");
  assert.equal(err({ holdOut: "2,5" }), "Bloque : entre 0 et 60 secondes.");
  assert.equal(err({}), "");
  // Séquence saisie avant le lot 21 (« Hold » en anglais, retour au calme) passée en Respiration : durées reprises.
  const old = { id: "b", name: "Breath 😮‍💨🫁", plan: { warmupSec: 0, groups: [{ repeat: 12, steps: [{ name: "Inspire", sec: 3 }, { name: "Hold", sec: 5 }, { name: "Expire", sec: 3 }, { name: "Hold", sec: 5 }] }], cooldownSec: 300, sound: "gong" as const } };
  assert.equal(L.presetDraft("meditation", old).mode, "sequence");
  assert.deepEqual(L.presetDraft("meditation", old).breath, { cycles: "12", inhale: "3", holdIn: "5", exhale: "3", holdOut: "5" });
  assert.deepEqual(L.presetDraft("meditation", { ...old, plan: { ...old.plan, groups: [{ repeat: 10, steps: [{ name: "Effort", sec: 30 }] }] } }).breath, L.NEW_BREATH);
  // Respiration réservée à la tuile Méditation : ailleurs, le brouillon reste une séquence.
  assert.ok(!L.presetDraft("stretching", made).breath || L.presetDraft("stretching", made).mode === "sequence");
});

t("Lot 21 : mode Respiration (cercle, phase, points des secondes, cycles)", () => {
  const plan = L.defaultTiles().meditation.presets.find((p) => p.id === "breath-carre")!.plan!;
  const at = (s: number) => L.breathAt(plan, s)!;
  // Inspire : le cercle grossit du plus petit au plein ; Bloque : reste plein ; Expire : rétrécit ; Bloque : reste petit.
  assert.deepEqual([at(0).name, at(0).scale, at(0).second, at(0).seconds, at(0).cycle, at(0).cycles], ["Inspire", L.BREATH_MIN, 1, 4, 1, 10]);
  assert.ok(at(1).scale < at(2).scale && at(2).scale < at(3).scale);
  assert.deepEqual([at(4).name, at(4).kind, at(4).scale, at(7.9).second], ["Bloque", "hold", L.BREATH_MAX, 4]);
  assert.ok(at(9).scale < L.BREATH_MAX && at(11).scale < at(9).scale);
  assert.deepEqual([at(12).name, at(12).scale, at(15).scale], ["Bloque", L.BREATH_MIN, L.BREATH_MIN]);
  assert.deepEqual([at(16).name, at(16).cycle], ["Inspire", 2]);
  assert.equal(at(159.9).cycle, 10);
  assert.equal(L.breathAt(plan, 160), null);
  // 4-7-8 : « Retiens » est une rétention, cercle plein.
  const p478 = L.defaultTiles().meditation.presets.find((p) => p.id === "breath-478")!.plan!;
  assert.deepEqual([L.breathAt(p478, 5)!.name, L.breathAt(p478, 5)!.scale], ["Retiens", L.BREATH_MAX]);
  // Noms reconnus sans tenir compte des accents ni des majuscules ; le reste est une rétention.
  assert.deepEqual(["INSPIRER", " expiration", "Expire-lent", "Pause"].map(L.breathKind), ["in", "out", "out", "hold"]);
  // Rétention en tout début de séquence : cercle petit.
  const holdFirst = { warmupSec: 0, groups: [{ repeat: 1, steps: [{ name: "Bloque", sec: 2 }, { name: "Inspire", sec: 2 }] }], cooldownSec: 0, sound: "gong" as const };
  assert.deepEqual([L.breathAt(holdFirst, 1)!.scale, L.breathAt(holdFirst, 1)!.cycles], [L.BREATH_MIN, 1]);
  assert.deepEqual([L.breathTotalLabel(160), L.breathTotalLabel(140), L.breathTotalLabel(10)], ["≈ 3 min", "≈ 2 min", "≈ 1 min"]);
});

t("Lot 44c : l'animation du soleil garde le rythme exact (même taille à tout instant que le calcul, sans saut entre deux phases)", () => {
  const plan = L.defaultTiles().meditation.presets.find((p) => p.id === "breath-carre")!.plan!;
  for (let s = 0; s < 160; s += 0.37) {
    const b = L.breathAt(plan, s)!;
    // L'animation part de l'avancement exact et va à vitesse constante jusqu'au bout de la phase, dans `leftSec` secondes.
    assert.ok(Math.abs(b.progress * b.seconds + b.leftSec - b.seconds) < 1e-6, `${s} s : ${b.progress}, ${b.leftSec}`);
    assert.ok(Math.abs(L.breathScale(b.from, b.to, b.progress) - b.scale) < 1e-9);
    assert.equal(b.index, Math.floor(s / 4));
    // La phase suivante commence à la taille où celle-ci finit.
    const next = L.breathAt(plan, s + b.leftSec + 1e-6);
    if (next) assert.ok(Math.abs(next.from - b.to) < 1e-9);
  }
});

t("S3 : pratiques chronométrées hors séance dans l'Analyse", () => {
  const d = empty();
  d.measureTypes = [
    { id: "med", name: "Méditation", unit: "", kind: "duree" },
    { id: "str", name: "Stretching", unit: "", kind: "duree" },
    { id: "poids", name: "Poids", unit: "kg", kind: "nombre" as never },
  ];
  d.measures["2026-12-01"] = [
    { id: "1", date: "2026-12-01", typeId: "med", value: 600, time: "07:00" },
    { id: "2", date: "2026-12-01", typeId: "str", value: 360, time: "18:00" },
    { id: "3", date: "2026-12-01", typeId: "str", value: 45, time: "18:30", slotId: "seance" }, // série d'une séance : non
    { id: "4", date: "2026-12-01", typeId: "poids", value: 78, time: "07:00" },
  ];
  d.measures["2026-12-02"] = [{ id: "5", date: "2026-12-02", typeId: "med", value: 300, time: "07:00" }];
  d.measures["2026-11-01"] = [{ id: "6", date: "2026-11-01", typeId: "med", value: 300, time: "07:00" }]; // hors période
  assert.deepEqual(L.practicesBetween(d, "2026-11-30", "2026-12-06"), [
    { typeId: "med", name: "Méditation", times: 2, minutes: 15 },
    { typeId: "str", name: "Stretching", times: 1, minutes: 6 },
  ]);
  assert.deepEqual(L.sportStats(d, "2026-11-30", "2026-12-06").practices.length, 2);
});

t("S3b : tuiles, créer et modifier un préréglage (minuteur, séquence, erreurs, nom en double)", () => {
  const t = L.defaultTiles();
  let n = 0;
  const id = () => `custom-${++n}`;
  // Méditation : minuteur simple par défaut ; les autres tuiles : séquence.
  assert.equal(L.presetDraft("meditation").mode, "minutes");
  assert.equal(L.presetDraft("meditation").intervals.sound, "gong");
  assert.equal(L.presetDraft("fractionne").mode, "sequence");
  assert.equal(L.presetDraft("fractionne").intervals.sound, "bip");
  const d = { ...L.presetDraft("meditation"), name: "  15 min du soir ", minutes: "15" };
  const r = L.savePresetDraft(t.meditation, "meditation", d, null, id);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.value.presets.at(-1), { id: "custom-1", name: "15 min du soir", minutes: 15 });
  assert.equal(r.value.defaultId, "med-10"); // le défaut ne change pas
  assert.equal(t.meditation.presets.length, 6); // l'original n'est pas modifié sur place
  // Erreurs : nom vide, nom en double (accents et majuscules ignorés), minutes hors bornes, séquence invalide.
  const err = (dd: typeof d, i: string | null = null) => { const x = L.savePresetDraft(r.value, "meditation", dd, i, id); return x.ok ? "" : x.error; };
  assert.equal(err({ ...d, name: " " }), "Donne un nom au préréglage.");
  assert.equal(err({ ...d, name: "15 MIN DU SOIR" }), "Un préréglage s’appelle déjà « 15 MIN DU SOIR ».");
  assert.equal(err({ ...d, name: "Réveil-Doux", minutes: "0" }), "Durée en minutes, entre 1 et 180.");
  assert.equal(err({ ...d, name: "Réveil-Doux", minutes: "181" }), "Durée en minutes, entre 1 et 180.");
  assert.match(err({ ...d, name: "Seq", mode: "sequence", intervals: { ...d.intervals, groups: [{ repeat: "3", steps: [{ name: "Inspire", dur: "abc" }] }] } }), /^Séquence : durée de « Inspire » invalide/);
  assert.equal(err(d, "inconnu"), "Ce préréglage n’existe plus.");
  // Garder son propre nom en modifiant : pas un doublon.
  assert.ok(L.savePresetDraft(r.value, "meditation", { ...d, minutes: "16" }, "custom-1", id).ok);
  // Modifier un minuteur en séquence (Méditation) : remplacé à sa place, même id.
  const seq = { ...L.presetDraft("meditation", t.meditation.presets[0]), mode: "sequence" as const };
  const r2 = L.savePresetDraft(r.value, "meditation", seq, "med-10", id);
  assert.ok(r2.ok && r2.value.presets[0].id === "med-10" && !!r2.value.presets[0].plan && r2.value.presets[0].minutes === undefined);
  // Fractionné : pas de minuteur simple, même si le brouillon le demande ; « 30/30 » gardé si la séquence ne change pas.
  const f = L.presetDraft("fractionne", t.fractionne.presets[0]);
  assert.equal(f.mode, "sequence");
  const same = L.savePresetDraft(t.fractionne, "fractionne", { ...f, name: "30/30 renommé" }, "hiit-30-30", id);
  assert.ok(same.ok && same.value.presets[0].short === "30/30" && same.value.presets[0].name === "30/30 renommé");
  const changed = L.savePresetDraft(t.fractionne, "fractionne", { ...f, intervals: { ...f.intervals, groups: [{ ...f.intervals.groups[0], repeat: "8" }] } }, "hiit-30-30", id);
  assert.ok(changed.ok && changed.value.presets[0].short === undefined && changed.value.presets[0].plan!.groups[0].repeat === 8);
  const forced = L.savePresetDraft(t.fractionne, "fractionne", { ...f, name: "Court", mode: "minutes" }, null, id);
  assert.ok(forced.ok && forced.value.presets.at(-1)!.plan && forced.value.presets.at(-1)!.minutes === undefined);
  // Nombre maximal de préréglages.
  const full = { ...t.meditation, presets: Array.from({ length: L.PRESETS_MAX }, (_, i) => ({ id: `p${i}`, name: `P${i}`, minutes: 5 })) };
  assert.equal(L.savePresetDraft(full, "meditation", d, null, id).ok, false);
  // Relu tel quel après sauvegarde.
  const all = { ...t, meditation: r.value };
  assert.deepEqual(L.parseTiles(L.serializeTiles(all)), all);
});

t("S4 : heure tapée à l'import (18h, 7H05, vide, illisible), séance datée avec sa fin", () => {
  assert.deepEqual([" 18h ", "7:05", "21H30", "18", "25:00", "18-30", ""].map(L.parseHour), ["18:00", "07:05", "21:30", "18:00", null, null, null]);
  const p: L.ImportedProgram = {
    name: "Force",
    weeks: 1,
    models: [{ key: "push", name: "Push", exercises: [] }],
    sessions: [{ week: 1, weekday: 0, model: "push", time: "18:00", durationMin: 60 }, { week: 1, weekday: 2, model: "push", time: null, durationMin: 60 }],
  };
  assert.deepEqual(L.datedSessions(p, "2026-12-14").map((s) => [s.date, s.start, s.end]), [["2026-12-14", "18:00", "19:00"], ["2026-12-16", "", ""]]);
});

t("P1 : séances à venir d'un programme importé, ni faites ni commencées", () => {
  const d = empty();
  const slot = (id: string, date: string, start: string, end: string, extra: Partial<Slot> = {}): Slot => ({
    id, date, start, end, title: "Push", habitId: null, ruleId: null, done: false, kind: "seance", untimed: !start, planId: "p1", ...extra,
  });
  // 14 déc. 2026 = lundi.
  d.slots = {
    "2026-12-07": [slot("passe", "2026-12-07", "", "")],
    "2026-12-14": [slot("a", "2026-12-14", "18:00", "19:00"), slot("autre", "2026-12-14", "09:00", "10:00", { planId: null })],
    "2026-12-15": [slot("fait", "2026-12-15", "", "", { done: true }), slot("mesure", "2026-12-15", "", "")],
    "2026-12-16": [slot("b", "2026-12-16", "", "", { title: " Jambes " })],
    "2026-12-19": [slot("c1", "2026-12-19", "10:00", "11:00"), slot("c2", "2026-12-19", "17:00", "18:30", { title: "Pull" })],
    "2026-12-21": [slot("d", "2026-12-21", "18:00", "19:00")],
    "2026-12-27": [slot("e", "2026-12-27", "", "")],
  };
  d.workouts = [{ id: "w", slotId: "commencee", date: "2026-12-14", programId: null, planId: "p1", durationSec: null, rpe: null }];
  d.measures = { "2026-12-15": [{ id: "m", date: "2026-12-15", typeId: "t", value: 1, time: "08:00", slotId: "mesure" } as never] };
  d.slots["2026-12-14"].push(slot("commencee", "2026-12-14", "", ""));
  const up = L.planUpcoming(d, "p1", "2026-12-14");
  // Passée, faite, commencée, avec une mesure ou d'un autre programme : écartées ; ordre du planning.
  assert.deepEqual(up.map((s) => s.id), ["a", "b", "c1", "c2", "d", "e"]);
});

t("S5 : garde-fous séances (séance au bloc retiré dans l'Historique, ce qui est noté, séance sans heure à planifier)", () => {
  const d = empty();
  d.programs = [{ id: "p", name: "Pull A", exercises: [] }, { id: "pc", name: "Pull A", exercises: [], sourceId: "p" }];
  const s = (id: string, date: string, start: string, extra = {}) => ({ id, date, start, end: start ? "19:00" : "", title: id, habitId: null, ruleId: null, done: false, kind: "seance" as const, untimed: !start, programId: "p", ...extra });
  d.slots["2026-12-08"] = [s("live", "2026-12-08", "18:00", { done: true }), s("skip", "2026-12-08", "", { skipped: true, ruleId: "r", title: "Pull training" })];
  d.workouts = [
    { id: "w1", slotId: "live", date: "2026-12-08", programId: "p", planId: null, durationSec: 600, rpe: null },
    { id: "w2", slotId: "skip", date: "2026-12-08", programId: "p", planId: null, durationSec: 300, rpe: null }, // bloc retiré « juste aujourd'hui »
    { id: "w3", slotId: "gone", date: "2026-12-09", programId: "pc", planId: null, durationSec: 900, rpe: 6 }, // bloc supprimé
    { id: "w4", slotId: "gone2", date: "2026-12-09", programId: null, planId: null, durationSec: null, rpe: null }, // pas finie : non
  ];
  const h = L.sessionHistory(d);
  assert.deepEqual(h.map((x) => [x.id, x.title, !!x.removed]), [["gone", "Pull A", true], ["skip", "Pull training", true], ["live", "live", false]]);
  // Tout ce qui est compté dans l'Analyse se retrouve dans l'Historique (rien de caché qu'on ne puisse supprimer).
  assert.equal(L.sessionsBetween(d, "2026-12-01", "2026-12-31").length, h.length);
  // Ce qui est noté pour un bloc.
  d.measures["2026-12-08"] = [
    { id: "m1", date: "2026-12-08", typeId: "t", value: 8, time: "18:10", slotId: "live" },
    { id: "m2", date: "2026-12-08", typeId: "t", value: 8, time: "18:12", slotId: "live" },
    { id: "m3", date: "2026-12-08", typeId: "t", value: 8, time: "18:12" },
  ];
  assert.deepEqual(L.slotRecords(d, "live"), { sets: 2, workout: true });
  assert.deepEqual(L.slotRecords(d, "rien"), { sets: 0, workout: false });
  assert.equal(L.recordsLabel({ sets: 2, workout: true }), "2 séries notées et la durée de la séance");
  assert.equal(L.recordsLabel({ sets: 1, workout: false }), "1 série notée");
  assert.equal(L.recordsLabel({ sets: 0, workout: true }), "la durée de la séance");
  // Lot 41 : question avant « Annuler la séance ».
  // Lot 65b2 : l'unité reste avec son nombre ; « 11 séances » n'est pas « 11 s ».
  assert.equal(L.glued("1 × 9 à 40 kg, puis 3 × 45 s"), "1 × 9 à 40\u00a0kg, puis 3 × 45\u00a0s");
  assert.equal(L.glued("11 séances faites. Arrêtée à 6 séries sur 17"), "11 séances faites. Arrêtée à 6 séries\u00a0sur\u00a017");
  assert.equal(L.cancelSessionLabel(1), "1 série notée sera effacée. La séance redevient prévue.");
  assert.equal(L.cancelSessionLabel(5), "5 séries notées seront effacées. La séance redevient prévue.");
  // Séance sans heure déjà prévue : ni faite, ni retirée, ni à heure fixe.
  d.slots["2026-12-10"] = [s("timed", "2026-12-10", "07:00"), s("donecard", "2026-12-10", "", { done: true }), s("free", "2026-12-10", "")];
  assert.equal(L.untimedSession(d, "2026-12-10")?.id, "free");
  assert.equal(L.untimedSession(d, "2026-12-08"), undefined); // retirée
  assert.equal(L.untimedSession(d, "2026-12-11"), undefined);
  assert.equal(L.DOUBLE_TAP_MS, 2000);
});

console.log(`${passed} groupes au total (avec lot F3)`);

t("lot 14 : état des lignes de l'accueil de Réglages", () => {
  assert.equal(L.reminderStatus(true, "06:30"), "06:30");
  assert.equal(L.reminderStatus(false, "06:30"), "Désactivé");
  const now = new Date("2026-12-14T10:00:00");
  assert.equal(L.backupStatus(null, now), "Jamais");
  assert.equal(L.backupStatus("pas une date", now), "Jamais");
  assert.equal(L.backupStatus("2026-12-12T18:00:00", now), "12 déc.");
  assert.match(L.backupStatus("2025-03-02T18:00:00", now), /^2 mars 2025$/);
  // Bug vu au lot 14 : une sauvegarde « dans le futur » (horloge qui a reculé) affichait « il y a -18 jour ».
  assert.equal(L.daysSinceBackup("2026-12-30T10:00:00", now.getTime()), 0);
  assert.equal(L.daysSinceBackup("2026-12-12T09:00:00", now.getTime()), 2);
  assert.equal(L.daysSinceBackup(null, now.getTime()), null);
  assert.equal(L.daysSinceBackup("pas une date", now.getTime()), null);
  // Lot 36a : rappel sur Aujourd'hui à partir de 14 jours, ou sans aucune sauvegarde.
  assert.equal(L.backupReminder(null, now.getTime()), "Aucune sauvegarde pour l’instant");
  assert.equal(L.backupReminder("2026-12-01T10:00:00", now.getTime()), null);
  assert.equal(L.backupReminder("2026-11-30T10:00:00", now.getTime()), "Dernière sauvegarde il y a 14 jours");
  assert.equal(L.backupReminder("2026-12-30T10:00:00", now.getTime()), null);
  const base = { title: "x", end: "09:00", habitId: null, days: [] as number[], from: "2026-11-01", type: "daily" as const };
  const rules = [
    { ...base, id: "b", start: "08:00" },
    { ...base, id: "a", start: "07:00", until: "2026-12-14" },
    { ...base, id: "fini", start: "06:00", until: "2026-12-13" },
  ];
  assert.deepEqual(L.activeRules(rules, "2026-12-14").map((r) => r.id), ["a", "b"]);
  assert.deepEqual(rules.map((r) => r.id), ["b", "a", "fini"]); // jamais trié sur place
});
console.log(`${passed} groupes au total (avec lot 14)`);

t("lot 37 : check-in oublié — manqué une fois le Matin passé, nommé en premier dans le repli", () => {
  const day = "2026-12-15";
  const d = empty();
  const slot = (id: string, start: string, end: string, done = false): L.Slot => ({ id, date: day, start, end, title: id, habitId: null, ruleId: null, done });
  const input = { day, today: day, now: "10:00", wake: "06:30", checkInDone: false, journalDone: false };
  const matin = (extra: Partial<typeof input> = {}) => L.dayMoments(d, { ...input, ...extra })[0];
  const missed = (m: L.Moment, today = day, now = "10:00") => L.isMissed(m.items[0], day, today, now);
  // Matin en cours : pas encore manqué, c'est l'activité en cours.
  const early = matin({ now: "07:59" });
  assert.equal(missed(early, day, "07:59"), false);
  assert.equal(L.missedCheckIn(early), null);
  assert.equal(L.currentActivity(early, day, day, "07:59")?.key, "checkin");
  // Matin passé (la Journée commence à 08:00), ou jour passé quelle que soit l'heure.
  assert.equal(missed(matin({ now: "08:00" }), day, "08:00"), true);
  assert.equal(L.foldSummary(matin()), "Check-in non fait");
  const past = matin({ today: "2026-12-16", now: "05:00" });
  assert.equal(missed(past, "2026-12-16", "05:00"), true);
  assert.equal(L.foldSummary(past), "Check-in non fait");
  // Fait : plus manqué, résumé habituel.
  assert.equal(L.missedCheckIn(matin({ checkInDone: true })), null);
  assert.equal(L.foldSummary(matin({ checkInDone: true })), "Check-in");
  // D'autres activités manquées : le check-in d'abord ; ce qui est fait n'est pas compté.
  d.slots[day] = [slot("A", "06:45", "07:00"), slot("B", "07:00", "07:30"), slot("C", "07:30", "07:45", true)];
  assert.equal(L.foldSummary(matin()), "Check-in non fait · +2");
  assert.equal(L.foldSummary(matin({ checkInDone: true })), "2 faits · 2 non faits");
  // Le journal du soir d'un jour passé n'est pas concerné.
  const soir = L.dayMoments(d, { ...input, today: "2026-12-16" })[2];
  assert.equal(L.isMissed(soir.items[0], day, "2026-12-16", "05:00"), false);
  assert.equal(L.foldSummary(soir), "1 non fait");
});

t("lot 43 : check-in fait = nuit et énergie, même avec un ancien réglage qui contient l'étape planning", () => {
  const day = "2026-12-15";
  const d = empty();
  const old = L.parseMorningSettings({ morning_enabled: "1", morning_time: "08:00", morning_steps: JSON.stringify({ steps: ["sleep", "plan", "journal"], habits: [] }) });
  assert.deepEqual(old.routine, [L.CHECKIN_STEP]);
  assert.doesNotMatch(L.serializeMorningSettings(old).morning_steps, /plan/); // disparaît à la prochaine modification
  const before = new Date(2026, 11, 15, 6, 0);
  const moments = (now: string) => L.dayMoments(d, { day, today: day, now, wake: "06:30", checkInDone: L.isMorningEntryDone(d, day), journalDone: false });
  const current = (now: string) => moments(now).map((m) => L.currentActivity(m, day, day, now)?.key).filter(Boolean);
  // Rien de noté, ou la nuit seule : pas fait, rappel et écran plein prévus ce matin-là.
  d.sleep[day] = { date: day, bed: "23:00", wake: "06:30", quality: null, awakenings: 0 };
  assert.equal(L.isMorningEntryDone(d, day), false);
  assert.equal(L.plannedMorning(d, old, before, 1).length, 1);
  assert.equal(L.wakeScreenTarget(d, old, before)?.day, day);
  assert.deepEqual(current("07:00"), ["checkin"]);
  assert.deepEqual(current("21:23"), ["journal"]); // un check-in oublié ne prend jamais le bouton jaune du soir
  // Nuit et énergie, planning jamais validé : fait partout, matin et soir.
  d.morning[day] = { date: day, mood: null, energy: 2, note: "", answers: {}, priorityKept: null };
  assert.deepEqual(d.plans, {});
  assert.equal(L.isMorningDone(d, day, old), true);
  assert.equal(L.plannedMorning(d, old, before, 1).length, 0);
  assert.notEqual(L.wakeScreenTarget(d, old, before)?.day, day);
  assert.deepEqual(current("07:00"), []);
  assert.deepEqual(current("21:23"), ["journal"]);
  for (const now of ["07:00", "21:23"]) assert.equal(L.missedCheckIn(moments(now)[0]), null);
  assert.equal(L.foldSummary(moments("21:23")[0]), "Check-in");
});

t("lot 16a : Aujourd'hui en trois temps (bornes, jour sans travail, bloc à cheval)", () => {
  const rule = { id: "w", title: "Travail", start: "08:15", end: "18:00", habitId: null, type: "weekdays" as const, days: [], from: "2026-11-01", work: true };
  const slot = (id: string, start: string, end: string, extra: Partial<L.Slot> = {}): L.Slot => ({ id, date: "2026-12-15", start, end, title: id, habitId: null, ruleId: null, done: false, ...extra });
  const d = empty();
  d.rules = [rule];
  d.slots["2026-12-15"] = [
    slot("Travail", "08:15", "18:00", { ruleId: "w" }),
    slot("Pull A", "07:00", "08:00", { kind: "seance" }),
    slot("A cheval", "07:30", "09:00"),
    slot("RDV", "14:00", "14:30", { kind: "rdv" }),
    slot("TSSR", "18:30", "19:30"),
    slot("Tard", "21:30", "22:00"),
    slot("Sans heure", "", "", { untimed: true }),
  ];
  // Bornes : du premier au dernier bloc « lié au travail ».
  assert.deepEqual(L.workBounds(d, "2026-12-15"), { start: "08:15", end: "18:00", worked: true });
  const input = { day: "2026-12-15", today: "2026-12-15", now: "10:42", wake: "06:00", checkInDone: true, journalDone: false };
  const [matin, journee, soir] = L.dayMoments(d, input);
  assert.deepEqual(matin.items.map((a) => a.title), ["Check-in", "Pull A", "A cheval"]); // à cheval : rangé par son début
  assert.deepEqual(journee.items.map((a) => a.title), ["Travail", "RDV"]);
  assert.deepEqual(soir.items.map((a) => a.title), ["TSSR", "Journal", "Tard"]); // journal à 21:00, à sa place
  assert.deepEqual([matin.state, journee.state, soir.state], ["past", "current", "future"]);
  assert.equal(matin.range, "06:00 – 09:00");
  assert.equal(L.momentRange([{ ...matin.items[1], time: "07:00", end: "08:00" }, { ...matin.items[1], time: "05:00", end: "05:30" }]), "05:00 – 08:00");
  assert.equal(journee.range, "08:15 – 18:00");
  assert.equal(L.momentOf("18:00", { start: "08:15", end: "18:00" }), "soir"); // la fin du travail ouvre le Soir
  assert.equal(L.momentOf("08:15", { start: "08:15", end: "18:00" }), "journee");
  // Activité en cours : la première pas faite et pas manquée ; un bloc fini pas fait est manqué.
  assert.equal(L.currentActivity(journee, "2026-12-15", "2026-12-15", "10:42")?.title, "Travail");
  const late = L.dayMoments(d, { ...input, now: "21:10" });
  assert.deepEqual(late.map((m) => m.state), ["past", "past", "current"]);
  assert.equal(L.isMissed(late[2].items[0], "2026-12-15", "2026-12-15", "21:10"), true);
  assert.equal(L.currentActivity(late[2], "2026-12-15", "2026-12-15", "21:10")?.title, "Journal");
  assert.equal(L.foldSummary(late[0]), "1 fait · 2 non faits");
  assert.equal(L.foldSummary({ ...late[1], items: [{ ...late[1].items[0], done: false }] }), "1 non fait");
  // Jour sans travail (samedi) : heures habituelles des répétitions « lié au travail ».
  d.slots["2026-12-19"] = [slot("Courses", "10:00", "11:00", { date: "2026-12-19" }), slot("Ciné", "19:00", "21:00", { date: "2026-12-19" })];
  assert.deepEqual(L.workBounds(d, "2026-12-19"), { start: "08:15", end: "18:00", worked: false });
  const sam = L.dayMoments(d, { ...input, day: "2026-12-19", today: "2026-12-19" });
  assert.deepEqual(sam.map((m) => m.items.map((a) => a.title)), [["Check-in"], ["Courses"], ["Ciné", "Journal"]]);
  // Sans aucune répétition « lié au travail » : 08:00 – 18:00 ; une répétition finie ou pas commencée ne compte pas.
  assert.deepEqual(L.workBounds(empty(), "2026-12-19"), { start: "08:00", end: "18:00", worked: false });
  d.rules = [{ ...rule, until: "2026-12-01" }, { ...rule, id: "x", from: "2027-01-01", start: "05:00" }];
  assert.deepEqual(L.workBounds({ ...d, slots: {} }, "2026-12-19"), { start: "08:00", end: "18:00", worked: false });
  // Jour passé : tout replié ; jour à venir : ni check-in ni journal, tout à venir.
  assert.deepEqual(L.dayMoments(d, { ...input, today: "2026-12-16" }).map((m) => m.state), ["past", "past", "past"]);
  const next = L.dayMoments(d, { ...input, today: "2026-12-14" });
  assert.deepEqual(next.map((m) => m.state), ["future", "future", "future"]);
  assert.ok(!next.flat().some((m) => m.items.some((a) => a.kind === "checkin" || a.kind === "journal")));
  // Une seule activité faite : son nom dans le repli.
  assert.equal(L.foldSummary({ key: "journee", label: "Journée", state: "past", range: "", items: [{ ...journee.items[0], done: true }] }), "Travail");
  // Icônes : table dans l'ordre (séance, pratique, travail, catégorie puis titre, type).
  const cats = { rules: [rule], habits: [{ id: "hm", name: "Méditation", perWeek: 7 }], categories: [{ id: "c", name: "TSSR", color: "#fff", position: 0 }, { id: "t", name: "Travail", color: "#fff", position: 1 }, { id: "l", name: "Lecture", color: "#fff", position: 2 }] };
  assert.equal(L.slotIcon(cats, slot("Pull A", "07:00", "08:00", { kind: "seance", categoryId: "t" })), "seance");
  assert.equal(L.slotIcon(cats, slot("Calme", "06:15", "06:30", { habitId: "hm" })), "meditation"); // habitude liée
  assert.equal(L.slotIcon(cats, slot("Étirements du soir", "21:00", "21:15")), "stretching");
  assert.equal(L.slotIcon(cats, slot("HIIT", "18:00", "18:20", { ruleId: "w" })), "fractionne"); // pratique avant travail
  assert.equal(L.slotIcon(cats, slot("Réunion", "08:00", "18:00", { ruleId: "w", categoryId: "c" })), "travail"); // travail avant catégorie
  // Lot 18 : la pratique du bloc donne l'icône de sa tuile, avant l'habitude, le titre et le travail ; la séance reste haltère.
  assert.equal(L.slotIcon(cats, slot("Lecture", "21:00", "21:15", { practice: "stretching:stretching-8", categoryId: "l" })), "stretching");
  assert.equal(L.slotIcon(cats, slot("Calme", "06:15", "06:30", { habitId: "hm", practice: "fractionne:hiit-30-30" })), "fractionne");
  assert.equal(L.slotIcon(cats, slot("Pause", "09:00", "09:10", { ruleId: "w", practice: "meditation:préréglage-supprimé" })), "meditation");
  assert.equal(L.slotIcon(cats, slot("Pull A", "07:00", "08:00", { kind: "seance", practice: "meditation:med-10" })), "seance");
  assert.equal(L.slotIcon(cats, slot("Cours", "18:30", "19:30", { categoryId: "c", practice: "yoga:x" })), "ordinateur"); // tuile inconnue : ignorée
  assert.equal(L.slotIcon(cats, slot("Cours", "18:30", "19:30", { categoryId: "c" })), "ordinateur");
  assert.equal(L.slotIcon(cats, slot("Roman", "18:00", "18:30", { categoryId: "l" })), "livre");
  assert.equal(L.slotIcon(cats, slot("Lire 20 pages", "18:00", "18:30")), "livre"); // titre sans catégorie
  assert.equal(L.slotIcon(cats, slot("Dossier", "10:00", "11:00", { categoryId: "t" })), "travail");
  assert.equal(L.slotIcon(cats, slot("Dentiste", "14:00", "14:30", { kind: "rdv" })), "rdv");
  assert.equal(L.slotIcon(cats, slot("Courses", "14:00", "14:30")), "tache");
  assert.equal(L.routineIcon({ key: "h", kind: "habit", label: "Stretching", done: false, preset: "stretching" }), "stretching");
  assert.equal(L.routineIcon({ key: "h", kind: "habit", label: "Bouger", done: false, preset: "hiit-30-30" }), "fractionne");
  assert.equal(L.routineIcon({ key: "h", kind: "habit", label: "Respirer", done: false, durationMin: 10 }), "meditation");
  assert.equal(L.routineIcon({ key: "h", kind: "habit", label: "Eau", done: false }), "tache");
  assert.deepEqual([matin.items[0].icon, late[2].items.find((a) => a.kind === "journal")?.icon], ["checkin", "journal"]);
  // Temps restant et avancement d'un bloc en cours.
  assert.equal(L.remainingLabel("08:15", "18:00", "10:42"), "reste 7 h 18");
  assert.equal(L.remainingLabel("08:15", "18:00", "17:35"), "reste 25 min");
  assert.equal(L.remainingLabel("08:15", "18:00", "07:00"), "");
  assert.deepEqual([0, 1, 9].map(L.lateLabel), ["", "(1\u00a0j)", "(9\u00a0j)"]); // lot 53
  assert.deepEqual([0, 1, 9].map(L.lateSpoken), ["", "1 jour de retard", "9 jours de retard"]);
  assert.ok(Math.abs(L.slotProgress("08:15", "18:00", "10:42") - 147 / 585) < 1e-9);
});
t("lot 17 : signaux des chronos, une catégorie Android par cas", () => {
  const ch = L.SIGNAL_CHANNELS;
  assert.deepEqual(Object.values(ch).map((c) => c.name), ["Fin de repos", "Intervalles", "Méditation"]);
  // Identifiants nouveaux et distincts : le son d'un canal Android ne change plus une fois créé.
  const ids = Object.values(ch).map((c) => c.id);
  assert.equal(new Set(ids).size, 3);
  for (const id of ids) assert.ok(!L.OLD_SIGNAL_CHANNELS.includes(id));
  assert.deepEqual(L.OLD_SIGNAL_CHANNELS, ["chrono", "intervalles-bip", "intervalles-gong"]);
  // Fin de repos et intervalles : bip et bandeau ; méditation : gong, importance « par défaut » (son et vibration, sans bandeau).
  assert.equal(ch.repos.sound, "bip.wav");
  assert.equal(ch.intervalles.sound, "bip.wav");
  assert.equal(ch.meditation.sound, "gong.wav");
  assert.equal(ch.repos.importance, "high");
  assert.equal(ch.intervalles.importance, "high");
  assert.equal(ch.meditation.importance, "default");
  for (const c of Object.values(ch)) assert.ok(c.vibration.some((ms, i) => i % 2 === 1 && ms > 0), c.name);
  // Seuls bip.wav et gong.wav sont livrés (app.json).
  const app = readFileSync("app.json", "utf8");
  for (const c of Object.values(ch)) assert.ok(app.includes(`./assets/sounds/${c.sound}`), c.sound);
  // Une séquence sonne selon le son choisi.
  assert.equal(L.intervalSignal("gong"), "meditation");
  assert.equal(L.intervalSignal("bip"), "intervalles");
  // Appli ouverte : bandeau pour la fin de repos et les rappels, pas pour intervalles ni méditation.
  assert.equal(L.signalBanner("repos"), true);
  assert.equal(L.signalBanner("intervalles"), false);
  assert.equal(L.signalBanner("meditation"), false);
  assert.equal(L.signalBanner(undefined), true);
  // Les écrans passent bien par ces catégories (aucun ancien canal écrit en dur).
  const src = ["src/notifications/timer.ts", "src/app/seance.tsx", "src/app/meditation.tsx", "src/app/intervalles.tsx"].map((f) => readFileSync(f, "utf8")).join("\n");
  for (const old of L.OLD_SIGNAL_CHANNELS) assert.ok(!src.includes(`'${old}'`), old);
  assert.ok(readFileSync("src/app/meditation.tsx", "utf8").includes("'meditation');"));
  assert.ok(readFileSync("src/app/seance.tsx", "utf8").includes("'repos');"));
});
t("lot 22 : signaux des séquences à l'heure exacte (3-5-3-5 ×25), écran ouvert ou notifications, jamais en double", () => {
  // Bug vu sur le téléphone le 20 déc. 2026 : gong en plein « Hold » au lieu du changement d'étape.
  const plan = {
    warmupSec: 0,
    cooldownSec: 0,
    sound: "gong" as const,
    groups: [{ repeat: 25, steps: [{ name: "Inspire", sec: 3 }, { name: "Hold", sec: 5 }, { name: "Expire", sec: 3 }, { name: "Hold vide", sec: 5 }] }],
  };
  const flat = L.flattenPlan(plan);
  const start = 1_000_000;
  const total = flat.reduce((n, i) => n + i.sec, 0);
  assert.equal(total, 400);
  const changes = L.intervalChanges(flat, start + total * 1000, "Méditation · 3-5-3-5");
  assert.equal(changes.length, flat.length + 1);
  // Chaque signal tombe pile au moment où l'écran passe à l'étape (même calcul que le chrono).
  for (const [i, c] of changes.entries()) {
    const elapsed = (c.at - start) / 1000;
    if (i < flat.length) {
      assert.equal(elapsed, flat[i].startSec);
      assert.equal(L.intervalAt(flat, elapsed)?.index, i, `signal ${i} au début de « ${flat[i].name} »`);
      if (i > 0) assert.equal(L.intervalAt(flat, elapsed - 0.001)?.index, i - 1);
    } else assert.equal(L.intervalAt(flat, elapsed), null);
  }
  assert.deepEqual(changes.slice(0, 2).map((c) => c.at - start), [0, 3000]);
  assert.equal(changes[1].title, "Hold · 1/25");
  assert.equal(changes[1].body, "5 s · ensuite Expire");
  assert.deepEqual(changes.at(-1), { at: start + 400_000, title: "Terminé", body: "Méditation · 3-5-3-5" });
  // Départ : le premier intervalle sonne aussi ; reprise ou retour dans l'appli : rien de passé n'est rejoué.
  assert.equal(L.upcomingChanges(changes, start + 5, true)[0].at, start);
  assert.equal(L.upcomingChanges(changes, start + 5)[0].at, start + 3000);
  assert.equal(L.upcomingChanges(changes, start + 3000).length, changes.length - 2);
  assert.equal(L.upcomingChanges(changes, start + 400_000).length, 0);
  // Écran : appli ouverte → l'appli joue elle-même son et vibration à l'heure exacte (lot 22b : une notification,
  // même immédiate, gardait 1 s de retard sur le téléphone) ; arrière-plan → notifications programmées, annulées
  // au retour (jamais deux signaux). Le mode Respiration reste sans signal.
  const screen = readFileSync("src/app/intervalles.tsx", "utf8");
  for (const k of ["useSignalSound", "Vibration.vibrate", "scheduleIntervalChanges", "cancelIntervalChanges", "AppState.addEventListener", "intervalChanges("]) assert.ok(screen.includes(k), k);
  const sound = readFileSync("src/hooks/use-signal-sound.ts", "utf8");
  assert.ok(sound.includes("mixWithOthers") && sound.includes("playsInSilentMode: false"));
  // Lecteur audio sans micro ni lecture en arrière-plan ; brique native = version Android passée (1.8.2).
  const app = JSON.parse(readFileSync("app.json", "utf8")).expo;
  const audio = app.plugins.find((x: unknown) => Array.isArray(x) && x[0] === "expo-audio");
  assert.deepEqual(audio?.[1], { microphonePermission: false, recordAudioAndroid: false, enableBackgroundPlayback: false });
  assert.ok(!JSON.stringify(app.android ?? {}).includes("RECORD_AUDIO"));
  assert.notEqual(app.version, "1.8.1");
  assert.ok(!/useSignalSound|scheduleIntervalChanges|Vibration/.test(readFileSync("src/app/respiration.tsx", "utf8")));
});
t("dépendances : chaque brique Expo demandée par une bibliothèque est installée directement", () => {
  // Vu au Contrôle béton du lot 22b : expo-audio demande expo-asset ; sans lui, plantage possible hors d'Expo Go.
  const deps = JSON.parse(readFileSync("package.json", "utf8")).dependencies as Record<string, string>;
  for (const name of Object.keys(deps)) {
    let pkg: { peerDependencies?: Record<string, string>; peerDependenciesMeta?: Record<string, { optional?: boolean }> };
    try {
      pkg = JSON.parse(readFileSync(`node_modules/${name}/package.json`, "utf8"));
    } catch {
      continue;
    }
    // Une brique facultative (expo-dev-client pour expo-updates…) n'est pas exigée.
    for (const peer of Object.keys(pkg.peerDependencies ?? {}))
      if (peer.startsWith("expo-") && !pkg.peerDependenciesMeta?.[peer]?.optional) assert.ok(deps[peer], `${name} demande ${peer}`);
  }
});
t("lot 19c : widget « Ajout rapide » en 2×1, deux moitiés égales (icône et mot), sans bouton étiré", () => {
  const res = "modules/aube-widgets/android/src/main/res";
  const info = readFileSync(`${res}/xml/aube_widget_quick_info.xml`, "utf8");
  assert.ok(info.includes('android:targetCellWidth="2"'), "2 cases de large");
  assert.ok(info.includes('android:targetCellHeight="1"'), "1 case de haut");
  assert.ok(info.includes('android:minWidth="110dp"'), "largeur minimale de 2 cases");
  const layout = readFileSync(`${res}/layout/aube_widget_quick.xml`, "utf8");
  // Bug de la 1.8.0 : boutons « pilule » étirés sur toute la hauteur du widget, devenus d'énormes ovales.
  assert.ok(!layout.includes("@drawable/aube_widget_btn"), "pas de bouton pilule étiré");
  const icons = (layout.match(/<ImageView[^>]*>/g) ?? []).filter((v) => v.includes("android:src="));
  assert.equal(icons.length, 2, "deux icônes");
  for (const v of icons) assert.ok(v.includes('android:layout_width="28dp"') && v.includes('android:layout_height="28dp"'), "icône de taille fixe");
  assert.ok(layout.includes("@drawable/aube_widget_ic_note") && layout.includes("@drawable/aube_widget_ic_task"), "icônes note et tâche");
  assert.ok(layout.includes('android:text="Note"') && layout.includes('android:text="Tâche"'), "un mot sous chaque icône");
  assert.ok(layout.includes('android:layout_weight="1"'), "moitiés égales");
  // Liens inchangés, posés par WidgetRender.quick sur chaque moitié.
  const render = readFileSync("modules/aube-widgets/android/src/main/java/com/al/aubewidgets/WidgetRender.kt", "utf8");
  assert.ok(render.includes("R.id.aube_widget_quick_note, open(ctx, WidgetPlan.noteQuery())"));
  assert.ok(render.includes("R.id.aube_widget_quick_task, open(ctx, WidgetPlan.taskQuery())"));
});
t("widgets Android : aucun élément <View> nu (refusé par Android, le widget ne se chargerait pas)", () => {
  const dir = "modules/aube-widgets/android/src/main/res/layout";
  for (const f of readdirSync(dir)) assert.ok(!/<View[\s>]/.test(readFileSync(`${dir}/${f}`, "utf8")), f);
});
t("widgets Android : chaque élément utilisé par le dessin existe (identifiant, mise en page, icône, couleur)", () => {
  // Un nom absent ne se voit qu'à la fabrication de la version Android (lot 19d : format étroit refait).
  const res = "modules/aube-widgets/android/src/main/res";
  const files = (d: string) => readdirSync(`${res}/${d}`).map((f) => f.replace(/\.xml$/, ""));
  const all = readdirSync(res).flatMap((d) => readdirSync(`${res}/${d}`).map((f) => readFileSync(`${res}/${d}/${f}`, "utf8"))).join("\n");
  const known: Record<string, Set<string>> = {
    id: new Set([...all.matchAll(/@\+id\/(\w+)/g)].map((m) => m[1])),
    layout: new Set(files("layout")),
    drawable: new Set(files("drawable")),
    color: new Set([...all.matchAll(/<color name="(\w+)"/g)].map((m) => m[1])),
    string: new Set([...all.matchAll(/<string name="(\w+)"/g)].map((m) => m[1])),
    xml: new Set(files("xml")),
  };
  const src = "modules/aube-widgets/android/src/main/java/com/al/aubewidgets";
  let n = 0;
  for (const f of readdirSync(src)) {
    for (const m of readFileSync(`${src}/${f}`, "utf8").matchAll(/\bR\.(\w+)\.(\w+)/g)) {
      assert.ok(known[m[1]]?.has(m[2]), `${f} : R.${m[1]}.${m[2]} introuvable`);
      n++;
    }
  }
  assert.ok(n > 40, `${n} éléments seulement : la recherche ne trouve plus le code`);
  // Le format étroit (lot 19d) a ses propres lignes, et l'ancienne ligne sur deux étages n'existe plus.
  for (const l of ["aube_widget_day_narrow", "aube_widget_n_fold", "aube_widget_n_current", "aube_widget_n_line", "aube_widget_n_habit_on", "aube_widget_n_habit_off", "aube_widget_n_habit_more"]) {
    assert.ok(known.layout.has(l), l);
  }
  assert.ok(!known.layout.has("aube_widget_row_block_narrow"));
  // Volt est retiré du format étroit ; fond gris doux, pas de fond noir.
  const narrow = readFileSync(`${res}/layout/aube_widget_day_narrow.xml`, "utf8");
  assert.ok(!/volt/i.test(narrow.replace(/<!--[\s\S]*?-->/g, "")));
  assert.match(narrow, /@drawable\/aube_widget_soft_bg/);
});
t("lot 19d : copie du widget Journée — temps des blocs, bornes, icônes, habitudes du jour", () => {
  const d = empty();
  d.categories = [{ id: "c1", name: "Lecture", color: "#4FC3F7" } as (typeof d.categories)[number]];
  d.habits = [
    { id: "h1", name: "  méditation   du matin ", perWeek: 7 },
    { id: "h2", name: "Lire", perWeek: 7 },
    { id: "h3", name: "étirements", perWeek: 7 },
    { id: "h4", name: "Eau", perWeek: 7 },
    { id: "h5", name: "Ancienne", perWeek: 7, archived: true },
    { id: "h6", name: "Mal-de-tête ÉTÉ", perWeek: 7 },
    { id: "h7", name: "Planifiée", perWeek: 7 },
  ];
  const slot = (id: string, start: string, end: string, extra: Partial<L.Slot> = {}): L.Slot => ({ id, date: "2026-12-16", start, end, title: id, habitId: null, ruleId: null, done: false, ...extra });
  const rule = (id: string, extra: Partial<L.RecurringRule>): L.RecurringRule => ({ id, title: id, start: "09:00", end: "17:30", habitId: null, type: "daily", days: [], from: "2026-12-01", ...extra });
  // Travail de 09:00 à 17:30 ce jour-là : Matin avant 09:00, Soir à partir de 17:30.
  d.rules = [rule("Bureau", { work: true })];
  d.slots["2026-12-16"] = [
    slot("travail", "09:00", "17:30", { ruleId: "Bureau", title: "Bureau" }),
    slot("Séance jambes", "07:00", "08:00", { kind: "seance" }),
    slot("Roman", "12:30", "13:00", { categoryId: "c1" }),
    slot("Dentiste", "17:30", "18:00", { kind: "rdv" }),
    slot("Appel", "", "", { untimed: true }),
    slot("Planifiée", "20:00", "20:30", { habitId: "h7" }),
  ];
  d.checks["2026-12-16"] = ["h2", "h5"];
  const day = L.widgetSnapshot(d, new Date(2026, 11, 16, 12, 0)).days[0];
  assert.equal(day.morningEnd, "09:00");
  assert.equal(day.eveningStart, "17:30");
  const by = (title: string) => day.blocks.find((b) => b.title === title)!;
  assert.deepEqual([by("Séance jambes").moment, by("Séance jambes").icon], ["matin", "seance"]);
  assert.deepEqual([by("Bureau").moment, by("Bureau").icon], ["journee", "travail"]);
  assert.deepEqual([by("Roman").moment, by("Roman").icon], ["journee", "livre"]);
  // Un bloc qui commence pile à la fin de la Journée est du Soir, comme sur Aujourd'hui.
  assert.deepEqual([by("Dentiste").moment, by("Dentiste").icon], ["soir", "rdv"]);
  assert.deepEqual([by("Appel").moment, by("Appel").icon], ["", "tache"]);
  // Même temps que l'écran Aujourd'hui (dayMoments) pour chaque bloc à heure fixe.
  const moments = L.dayMoments(d, { day: "2026-12-16", today: "2026-12-16", now: "12:00", wake: "06:30", checkInDone: false, journalDone: false });
  for (const m of moments) for (const a of m.items) if (a.kind === "slot") assert.equal(by(a.title).moment, m.key, a.title);
  // Habitudes du jour : ordre de la liste, sans l'archivée ni celle déjà planifiée en bloc ; icône déduite du nom
  // (accents, tirets, majuscules ignorés), sinon l'initiale ; nom aux espaces ramassés.
  assert.deepEqual(day.habits, [
    { name: "méditation du matin", icon: "meditation", initial: "M", done: false },
    { name: "Lire", icon: "livre", initial: "L", done: true },
    { name: "étirements", icon: "stretching", initial: "É", done: false },
    { name: "Eau", icon: "", initial: "E", done: false },
    { name: "Mal-de-tête ÉTÉ", icon: "", initial: "M", done: false },
  ]);
  assert.equal(L.nameIcon("SÉANCE de Muscu"), "seance");
  assert.equal(L.nameIcon("Eau"), null);
  // Nom très long coupé ; un jour à venir n'a aucune habitude cochée.
  d.habits[3] = { id: "h4", name: "x".repeat(200), perWeek: 7 };
  const snap = L.widgetSnapshot(d, new Date(2026, 11, 16, 12, 0));
  assert.equal(snap.days[0].habits[3].name.length, L.WIDGET_HABIT_MAX);
  assert.ok(snap.days[1].habits.every((h) => !h.done));
  // Jour sans travail ni répétition liée au travail : bornes habituelles 08:00 – 18:00.
  d.rules = [];
  assert.deepEqual([L.widgetSnapshot(d, new Date(2026, 11, 20)).days[0].morningEnd, L.widgetSnapshot(d, new Date(2026, 11, 20)).days[0].eveningStart], ["08:00", "18:00"]);
});
t("lot 25 : retour dans une feuille — question, sous-page, saisie modifiée", () => {
  const A = L.sheetCloseAction;
  // Question posée : le retour vaut « Continuer », quoi qu'il y ait derrière.
  assert.equal(A({ asking: true, hasBack: true, dirty: true }), "continue");
  assert.equal(A({ asking: true, hasBack: false, dirty: true }), "continue");
  // Sous-page (Quand, Répétition…) : page précédente, même modifiée (choix gardé).
  assert.equal(A({ asking: false, hasBack: true, dirty: true }), "back");
  assert.equal(A({ asking: false, hasBack: true, dirty: false }), "back");
  // Page principale : question si modifiée, fermeture sinon.
  assert.equal(A({ asking: false, hasBack: false, dirty: true }), "ask");
  assert.equal(A({ asking: false, hasBack: false, dirty: false }), "close");
  // Saisie comparée sans tenir compte de l'ordre des champs ; listes, champs vides et accents comptent.
  assert.equal(L.draftChanged({ a: 1, b: "x" }, { b: "x", a: 1 }), false);
  assert.equal(L.draftChanged({ start: "09:00", days: [1] }, { start: "09:15", days: [1] }), true);
  assert.equal(L.draftChanged({ days: [1, 3] }, { days: [3, 1] }), true);
  assert.equal(L.draftChanged({ title: "" }, { title: " " }), true);
  assert.equal(L.draftChanged({ title: "Mal-de-tête" }, { title: "Mal-de-tête" }), false);
  assert.equal(L.draftChanged({ title: "ÉTÉ" }, { title: "été" }), true);
  assert.equal(L.draftChanged({ breath: { cycles: "10" }, id: null }, { id: null, breath: { cycles: "10" } }), false);
});

t("P2a : programme en tableau (.xlsx)", () => {
  const plan = { id: "pl", name: "Prépa / 10 km", weeks: 2, start: "2026-11-23" };
  const ex = (o: Partial<L.Exercise>): L.Exercise => ({ id: "e", name: "Squat", kind: "reps", sets: 4, target: 8, restSec: 90, measureTypeId: null, ...o });
  const push = { id: "m1", name: "Push A", exercises: [ex({ load: 40, note: "Dos droit" }), ex({ name: "Gainage", kind: "duree", sets: 3, target: 45, restSec: 30 }), ex({ name: "Footing", kind: "distance", sets: 1, target: 5000, restSec: 0 })] };
  const hiit = { id: "m2", name: "HIIT", exercises: [ex({ name: "Fractionné 30/30", kind: "intervalles", sets: 1, target: 1200, restSec: 0 })] };
  const slot = (id: string, date: string, start: string, programId: string | null, extra: Partial<Slot> = {}): Slot =>
    ({ id, date, start, end: start ? "19:30" : "", title: programId === "m2" ? "HIIT" : "Push A", habitId: null, ruleId: null, done: false, kind: "seance", programId, planId: "pl", ...extra }) as Slot;
  const data = {
    ...empty(),
    programs: [push, hiit],
    slots: {
      "2026-12-02": [slot("b", "2026-12-02", "", "m2")],
      "2026-11-23": [slot("a", "2026-11-23", "18:30", "m1", { done: true }), slot("x", "2026-11-23", "07:00", "m1", { planId: "autre" })],
      "2026-11-25": [slot("s", "2026-11-25", "18:30", "m1", { skipped: true })],
      "2026-12-06": [slot("c", "2026-12-06", "10:00", null)],
    },
  };
  const rows = L.planSheetRows(data, plan);
  // Séance faite comprise, séance d'un autre programme et séance retirée exclues ; ordre des dates.
  assert.deepEqual(rows, [
    [1, "Lundi", "18:30", "Push A", "Squat", "Jambes", 4, 8, 40, 90, "Dos droit"],
    [1, "Lundi", "18:30", "Push A", "Gainage", "Gainage", 3, "45 s", null, 30, null],
    [1, "Lundi", "18:30", "Push A", "Footing", "Cardio", 1, "5 km", null, 0, null],
    [2, "Mercredi", null, "HIIT", "Fractionné 30/30", "Cardio", 1, "intervalles", null, null, null],
    [2, "Dimanche", "10:00", "Push A"],
  ]);
  assert.equal(L.exerciseTargetCell({ kind: "duree", target: 90 }), "1 min 30");
  assert.equal(L.parseDuration(String(L.exerciseTargetCell({ kind: "duree", target: 90 }))), 90);
  assert.equal(L.exerciseTargetCell({ kind: "distance", target: 400 }), "400 m");
  assert.equal(L.planWeekOf(plan, "2026-11-29"), 1);
  assert.equal(L.planWeekOf(plan, "2026-11-30"), 2);
  assert.equal(L.planWeekOf({ start: "2027-03-22" }, "2027-03-29"), 2); // passage à l'heure d'été
  assert.equal(L.planSheetFileName(plan), "Prépa 10 km.xlsx");
  assert.equal(L.columnName(0), "A");
  assert.equal(L.columnName(25), "Z");
  assert.equal(L.columnName(26), "AA");
  // Fichier : zip lisible, deux feuilles, en-tête figé, texte échappé (accents, tirets, majuscules, & < ").
  const book = L.planWorkbook({ ...data, programs: [{ ...push, name: "Push & <Mal-de-tête> \"É\"" }, hiit] }, plan);
  const files = unzipSync(L.buildXlsx(book));
  for (const f of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]) assert.ok(files[f], f);
  const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
  assert.match(strFromU8(files["xl/workbook.xml"]), /name="Programme".*name="Aide"/);
  assert.match(sheet, /state="frozen"/);
  assert.match(sheet, /<c r="A1" t="inlineStr" s="1"><is><t xml:space="preserve">Semaine<\/t>/);
  assert.match(sheet, /<c r="I2"><v>40<\/v><\/c>/);
  assert.match(sheet, /<c r="H5" t="inlineStr"><is><t xml:space="preserve">intervalles<\/t>/);
  assert.ok(!/<c r="I4"/.test(sheet), "cellule vide non écrite");
  const named = L.buildXlsx([{ name: "A/B", rows: [["Push & <Mal-de-tête> \"É\"\u0001"]] }]);
  const xml = strFromU8(unzipSync(named)["xl/worksheets/sheet1.xml"]);
  assert.match(xml, /Push &amp; &lt;Mal-de-tête&gt; &quot;É&quot;<\/t>/);
  assert.match(strFromU8(unzipSync(named)["xl/workbook.xml"]), /name="A B"/);
});

/** Classeur « comme Excel » : textes en chaînes partagées (avec texte riche), nombres, heures en fraction de jour. */
const excelLike = (rows: (string | number | null)[][], sheetName = "Programme") => {
  const shared: string[] = [];
  const sheet = rows
    .map((row, r) => `<row r="${r + 1}" spans="1:11">${row
      .map((v, c) => {
        const ref = `${L.columnName(c)}${r + 1}`;
        if (v === null) return `<c r="${ref}" s="2"/>`;
        if (typeof v === "number") return `<c r="${ref}" s="3"><v>${v}</v></c>`;
        shared.push(v.replace(/&/g, "&amp;").replace(/</g, "&lt;"));
        return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`;
      })
      .join("")}</row>`)
    .join("");
  const enc = (s: string) => strToU8(s);
  return zipSync({
    "[Content_Types].xml": enc("<Types/>"),
    "xl/workbook.xml": enc(`<workbook xmlns:r="x"><sheets><sheet name="Aide" sheetId="2" r:id="rId9"/><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": enc('<Relationships><Relationship Id="rId1" Type="w" Target="/xl/worksheets/sheet1.xml"/><Relationship Id="rId9" Type="w" Target="worksheets/sheet2.xml"/></Relationships>'),
    "xl/sharedStrings.xml": enc(`<sst>${shared.map((s, i) => (i === 0 ? `<si><r><rPr><b/></rPr><t>${s.slice(0, 3)}</t></r><r><t xml:space="preserve">${s.slice(3)}</t></r><rPh><t>x</t></rPh></si>` : `<si><t>${s}</t></si>`)).join("")}</sst>`),
    "xl/worksheets/sheet1.xml": enc(`<worksheet><sheetData>${sheet}</sheetData></worksheet>`),
    "xl/worksheets/sheet2.xml": enc('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Aide</t></is></c></row></sheetData></worksheet>'),
  });
};

t("P2b : lecture d'un tableau modifié dans Excel", () => {
  const H = L.PLAN_SHEET_COLUMNS;
  // Lecture brute : chaînes partagées (texte riche), cellules vides sautées, colonnes repérées par leur lettre.
  const book = L.readXlsx(excelLike([H, [1, "Lundi", 0.770833333, "Push A", "Squat", null, 4, 8, 42.5, 90, "Dos & <droit>"]]));
  assert.deepEqual(book.map((s) => s.name), ["Aide", "Programme"]);
  assert.deepEqual(book[1].rows[1], { line: 2, cells: [1, "Lundi", 0.770833333, "Push A", "Squat", null, 4, 8, 42.5, 90, "Dos & <droit>"] });
  assert.equal(book[1].rows[0].cells[0], "Semaine");
  assert.equal(L.columnIndex("AB12"), 27);
  // Heures et durées qu'Excel a transformées en nombres.
  assert.equal(L.sheetHour(0.770833333), "18:30");
  assert.equal(L.sheetHour("18h"), "18:00");
  assert.equal(L.sheetHour("07:05:00"), "07:05");
  assert.equal(L.sheetHour(18), "18:00");
  assert.equal(L.sheetHour(null), null);
  assert.equal(L.sheetHour("midi"), undefined);
  assert.deepEqual(L.sheetTarget(0.0625), { kind: "duree", target: 90 }); // « 1:30 » tapé = 1 min 30
  assert.deepEqual(L.sheetTarget("1 min 30"), { kind: "duree", target: 90 });
  assert.deepEqual(L.sheetTarget("45 s"), { kind: "duree", target: 45 });
  assert.deepEqual(L.sheetTarget(12), { kind: "reps", target: 12 });
  assert.deepEqual(L.sheetTarget("12"), { kind: "reps", target: 12 });
  assert.deepEqual(L.sheetTarget("5,5 km"), { kind: "distance", target: 5500 });
  assert.deepEqual(L.sheetTarget("400 m"), { kind: "distance", target: 400 });
  assert.deepEqual(L.sheetTarget("Intervalles"), { kind: "intervalles", target: 0 });
  assert.equal(L.sheetTarget(12.5), null);
  assert.equal(L.sheetTarget("beaucoup"), null);

  // Séances regroupées (mêmes Semaine, Jour, Heure, Séance), colonnes repérées par leur nom dans n'importe quel ordre,
  // accents, tirets et majuscules dans les noms et les jours.
  const ok = L.parsePlanSheet(excelLike([
    ["SÉANCE", "semaine", "JOUR", "Heure", "Exercice", "Type", "Séries", "Reps / durée / distance", "Kg", "Repos (s)", "Note"],
    ["Push-A Élan", 1, "lundi", 0.770833333, "Pull-ups", "push", 4, 8, 42.5, 0.0625, "Dos droit"],
    ["Push-A Élan", 1, "Lun", 0.770833333, "Gainage", null, 3, "45 s", null, 30, null],
    ["Cardio", "2", 3, null, "Footing", "CARDIO", null, "5 km", null, null, null],
  ]));
  assert.ok(ok.ok, JSON.stringify(ok));
  if (!ok.ok) return;
  assert.deepEqual(ok.sessions.map((s) => [s.line, s.week, s.weekday, s.time, s.title, s.exercises.length]), [
    [2, 1, 0, "18:30", "Push-A Élan", 2],
    [4, 2, 2, null, "Cardio", 1],
  ]);
  assert.deepEqual(ok.sessions[0].exercises[0], { line: 2, name: "Pull-ups", kind: "reps", sets: 4, target: 8, restSec: 90, load: 42.5, note: "Dos droit", type: "Push" });
  assert.deepEqual(ok.sessions[1].exercises[0], { line: 4, name: "Footing", kind: "distance", sets: 1, target: 5000, restSec: 0, load: null, note: "", type: "Cardio" });

  // Erreurs avec le numéro de ligne d'Excel (lignes vides comprises dans la numérotation).
  const bad = L.parsePlanSheet(excelLike([H, [0, "Lundi", null, "Push", "Squat", null, 4, 8, null, 90, null], [], [1, "Lunedi", "25:00", "", "Squat", "Bras", 30, "beaucoup", 10, "long", null], [1, "Mardi", null, "Course", "Footing", null, 1, "5 km", 10, 0, null]]));
  assert.ok(!bad.ok);
  if (bad.ok) return;
  assert.deepEqual(bad.errors.slice(0, 2), ["Ligne 2 : « Semaine » doit être un nombre entier de 1 à 52.", "Ligne 4 : « Jour » doit être un jour de la semaine (Lundi … Dimanche)."]);
  assert.ok(bad.errors.some((e) => e.startsWith("Ligne 4 : « Heure »")));
  assert.ok(bad.errors.some((e) => e.startsWith("Ligne 4 : « Séance » vide")));
  assert.equal(bad.errors.length, 8); // 8 messages au plus
  const loadOnRun = L.parsePlanSheet(excelLike([H, [1, "Mardi", null, "Course", "Footing", null, 1, "5 km", 10, 0, null]]));
  assert.deepEqual(loadOnRun, { ok: false, errors: ["Ligne 2 : « kg » ne va qu’avec des répétitions : laisse la case vide pour une durée, une distance ou des intervalles."] });
  assert.deepEqual(L.parsePlanSheet(excelLike([["Semaine", "Jour", "Exercice"]])), {
    ok: false,
    errors: ["Ligne 1 : colonnes « Séance », « Reps / durée / distance » introuvables dans l’en-tête. Pars du tableau donné par « Exporter en tableau »."],
  });
  assert.deepEqual(L.parsePlanSheet(excelLike([H])), { ok: false, errors: ["Ligne 2 : aucune ligne d’exercice sous l’en-tête."] });
  // Heure changée sur une seule ligne de la séance : refusé, au lieu d'en faire deux ; matin et soir restent possibles.
  const line = (time: string | null, name: string, title = "Push A") => [1, "Lundi", time, title, name, null, 3, 8, null, 60, null];
  assert.deepEqual(L.parsePlanSheet(excelLike([H, line("08:15", "Dips"), line("07:00", "Pompes"), line("07:00", "Squat")])), {
    ok: false,
    errors: ["Ligne 3 : « Push A » n’a pas la même heure qu’à la ligne 2. Mets la même heure sur toutes ses lignes."],
  });
  assert.ok(!L.parsePlanSheet(excelLike([H, line(null, "Dips"), line("07:00", "Pompes", "push a")])).ok);
  const twice = L.parsePlanSheet(excelLike([H, line("07:00", "Dips"), line("07:00", "Pompes"), line("18:00", "Dips"), line("18:00", "Pompes")]));
  assert.ok(twice.ok && twice.sessions.length === 2);
  assert.ok(!L.parsePlanSheet(strToU8("Semaine;Jour")).ok); // CSV ou vieux .xls : pas un .xlsx
  assert.match((L.parsePlanSheet(strToU8("x")) as { errors: string[] }).errors[0], /n’est pas un tableau \.xlsx/);
});

t("P2b : réimport — séances à venir remplacées, variantes, historique gardé", () => {
  const plan = { id: "pl", name: "Prépa", weeks: 2, start: "2026-11-23" };
  const today = "2026-11-25"; // mercredi de la semaine 1
  const ex = (o: Partial<L.Exercise>): L.Exercise => ({ id: "e", name: "Squat", kind: "reps", sets: 4, target: 8, restSec: 90, measureTypeId: null, load: 40, note: "", ...o });
  const hiitPlan = { warmup: 60, cooldown: 0, groups: [{ repeat: 2, steps: [{ name: "Effort", sec: 30 }] }], sound: "bip" as const };
  const push = { id: "m1", name: "Push A", planId: "pl", exercises: [ex({})] };
  const hiit = { id: "m2", name: "HIIT", planId: "pl", exercises: [ex({ name: "Fractionné 30/30", kind: "intervalles", sets: 1, target: 120, restSec: 0, load: null, intervals: hiitPlan })] };
  const slot = (id: string, date: string, start: string, programId: string, extra: Partial<Slot> = {}): Slot =>
    ({ id, date, start, end: start ? "19:15" : "", title: programId === "m2" ? "HIIT" : "Push A", habitId: null, ruleId: null, done: false, kind: "seance", programId, planId: "pl", ...extra }) as Slot;
  const data = {
    ...empty(),
    programs: [push, hiit],
    slots: {
      "2026-11-23": [slot("past", "2026-11-23", "18:30", "m1", { done: true })],
      "2026-11-25": [slot("started", "2026-11-25", "18:30", "m1")],
      "2026-11-27": [slot("u1", "2026-11-27", "18:30", "m1")],
      "2026-11-30": [slot("u2", "2026-11-30", "18:30", "m1"), slot("other", "2026-11-30", "07:00", "m1", { planId: "autre" })],
      "2026-12-02": [slot("u3", "2026-12-02", "", "m2")],
    },
    workouts: [{ id: "w", slotId: "started", date: "2026-11-25", programId: "m1", planId: "pl", durationSec: null, rpe: null }],
  } as unknown as Data;
  const s = (line: number, week: number, weekday: number, time: string | null, title: string, exercises: Partial<L.SheetExercise>[]): L.SheetSession => ({
    line, week, weekday, time, title, exercises: exercises.map((e, i) => ({ line: line + i, name: "Squat", kind: "reps", sets: 4, target: 8, restSec: 90, load: 40, note: "", ...e })),
  });
  const r = L.planReimport(data, plan, [
    s(2, 1, 0, "18:30", "Push A", [{}]), // lundi passé : ignorée
    s(3, 1, 2, "18:30", "push a", [{}]), // mercredi : séance commencée du même nom, ignorée
    s(4, 1, 4, "18:30", "Push A", [{}]),
    s(5, 2, 0, "18:30", "Push A", [{}]),
    s(6, 2, 2, null, "HIIT", [{ name: "fractionne 30-30", kind: "intervalles", sets: 1, target: 0, restSec: 0, load: null }]),
    s(7, 3, 0, "18:00", "Push A", [{ target: 10 }, { name: "Dips", sets: 3, target: 12, load: null }]), // progression semaine 3
    s(9, 3, 4, "18:00", "Push A", [{ target: 10 }, { name: "Dips", sets: 3, target: 12, load: null }]),
    s(11, 3, 5, "10:00", "Jambes", [{ name: "Fentes", target: 12 }]), // nouvelle séance
  ], today);
  assert.ok(r.ok, JSON.stringify(r));
  if (!r.ok) return;
  const v = r.value;
  assert.equal(v.replaced, 3); // u1, u2, u3 ; ni la faite, ni la commencée, ni celle d'un autre programme
  assert.equal(v.ignored, 2);
  assert.equal(v.weeks, 3); // une semaine de plus
  assert.deepEqual(v.models.map((m) => [m.id ?? null, m.name, m.changed]), [
    ["m1", "Push A", false], // 2 séances identiques au modèle : repris sans réécriture
    [null, "Push A · S3", true], // variante de la semaine 3 : modèle à part
    ["m2", "HIIT", false], // intervalles : séquence existante reprise (nom écrit autrement)
    [null, "Jambes", true],
  ]);
  assert.deepEqual(v.models[2].exercises[0].intervals, hiitPlan);
  assert.deepEqual(v.sessions.map((x) => [x.date, x.start, x.end, x.untimed, v.models[x.model].name]), [
    ["2026-11-27", "18:30", "19:15", false, "Push A"], // durée reprise de la séance remplacée (45 min)
    ["2026-11-30", "18:30", "19:15", false, "Push A"],
    ["2026-12-02", "", "", true, "HIIT"],
    ["2026-12-07", "18:00", "18:45", false, "Push A · S3"],
    ["2026-12-11", "18:00", "18:45", false, "Push A · S3"],
    ["2026-12-12", "10:00", "11:00", false, "Jambes"], // nouvelle séance : 60 min par défaut
  ]);
  // La version la plus fréquente garde le nom, même si elle change : le modèle du programme est réécrit.
  const r2 = L.planReimport(data, plan, [s(4, 1, 4, "18:30", "Push A", [{ target: 6 }]), s(5, 2, 0, "18:30", "Push A", [{ target: 6 }]), s(6, 2, 4, "18:30", "Push A", [{}])], today);
  assert.ok(r2.ok);
  if (r2.ok) assert.deepEqual(r2.value.models.map((m) => [m.id ?? null, m.name, m.changed]), [["m1", "Push A", true], [null, "Push A · S2", true]]);
  // Intervalles inconnus, et séance qui finirait après minuit : erreurs avec la ligne.
  const r3 = L.planReimport(data, plan, [s(4, 2, 1, null, "Vélo", [{ name: "Tabata", kind: "intervalles", target: 0 }]), s(8, 2, 3, "23:30", "Push A", [{}])], today);
  assert.deepEqual(r3, {
    ok: false,
    errors: [
      "Ligne 4 : « Tabata » en intervalles n’existe pas encore dans l’appli : crée sa séquence dans l’appli (« Mes séances ») ou en JSON, puis réimporte.",
      "Ligne 8 : la séance « Push A » de 23:30 finirait après minuit : avance l’heure.",
    ],
  });
});

t("P2b : aller-retour — le tableau exporté, relu tel quel, ne change rien", () => {
  const plan = { id: "pl", name: "Prépa", weeks: 1, start: "2026-11-23" };
  const ex = (o: Partial<L.Exercise>): L.Exercise => ({ id: "e", name: "Squat", kind: "reps", sets: 4, target: 8, restSec: 90, measureTypeId: null, ...o });
  const push = { id: "m1", name: "Push A", planId: "pl", exercises: [ex({ load: 42.5, note: "Dos droit" }), ex({ name: "Gainage", kind: "duree", sets: 3, target: 75, restSec: 30 }), ex({ name: "Footing", kind: "distance", sets: 1, target: 5500, restSec: 0 })] };
  const slot = { id: "u", date: "2026-11-26", start: "18:30", end: "19:30", title: "Push A", habitId: null, ruleId: null, done: false, kind: "seance", programId: "m1", planId: "pl" } as Slot;
  const data = { ...empty(), programs: [push], slots: { "2026-11-26": [slot] } };
  const sheet = L.parsePlanSheet(L.buildXlsx(L.planWorkbook(data, plan)));
  assert.ok(sheet.ok, JSON.stringify(sheet));
  if (!sheet.ok) return;
  const r = L.planReimport(data, plan, sheet.sessions, "2026-11-24");
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.value.models.map((m) => [m.id, m.changed]), [["m1", false]]);
  assert.deepEqual(r.value.types, []); // P3b : types exportés, relus tels quels
  assert.deepEqual(r.value.sessions, [{ date: "2026-11-26", start: "18:30", end: "19:30", untimed: false, model: 0 }]);
  assert.equal(r.value.replaced, 1);
});

t("P3a : semaines d'un programme — deload, états, saisie d'une séance, doubles deload", () => {
  const e = (name: string, sets: number) => ({ id: name, name, kind: "reps" as const, sets, target: 10, restSec: 60, load: 40, measureTypeId: name });
  const programs = [
    { id: "a", name: "Push A", planId: "pl", exercises: [e("Développé", 4), e("Dips", 1)] },
    { id: "c", name: "Push A", planId: "pl", sourceId: "a", exercises: [e("Développé", 2)] },
    { id: "o", name: "Légère – Déload", planId: "pl", exercises: [e("Dips", 3)] },
  ];
  const slot = (id: string, date: string, start: string, x = {}) => ({ id, date, start, end: start ? "19:15" : "", title: "Push A", habitId: null, ruleId: null, done: false, kind: "seance" as const, untimed: !start, programId: "a", planId: "pl", ...x });
  const plan = { id: "pl", name: "PPL", weeks: 3, start: "2026-12-07", deloadWeeks: [2] };
  const slots = [
    slot("s1", "2026-12-07", "18:00", { done: true }),
    slot("s2", "2026-12-14", "18:00"),
    slot("s3", "2026-12-15", "18:00", { deload: true }),
    slot("s4", "2026-12-17", "18:30", { deload: true }),
    slot("s5", "2026-12-17", "", { deload: true, programId: "c" }),
    slot("s6", "2027-01-01", "18:00"),
    slot("x", "2026-12-17", "10:00", { planId: undefined }),
  ];
  const by: Record<string, unknown[]> = {};
  for (const s of slots) (by[s.date] ??= []).push(s);
  const data = { programs, slots: by, imports: [plan], workouts: [], measures: { "2026-12-15": [{ id: "m", date: "2026-12-15", typeId: "Dips", value: 8, time: "18:05", slotId: "s3" }] } } as never;
  const weeks = L.planWeeks(data, plan, "2026-12-16");
  assert.deepEqual(weeks.map((w) => [w.week, w.monday, w.deload, w.past, w.sessions.map((x) => `${x.slot.id} ${x.state}`)]), [
    [1, "2026-12-07", false, true, ["s1 faite"]],
    [2, "2026-12-14", true, false, ["s2 passée", "s3 commencée", "s4 à venir", "s5 à venir"]],
    [3, "2026-12-21", false, false, []],
    [4, "2026-12-28", false, false, ["s6 à venir"]], // déplacée après la fin prévue : toujours visible
  ]);
  assert.deepEqual(["2026-12-01", "2026-12-16", "2027-03-01"].map((d) => L.currentPlanWeek(plan, 4, d)), [1, 2, 4]);

  // Une série de moins, au moins 1, mêmes répétitions et charges ; le modèle lui-même ne change pas.
  const s4 = slots[3] as never;
  assert.deepEqual(L.sessionProgram(data, s4)!.exercises.map((x) => [x.sets, x.target, x.load]), [[3, 10, 40], [1, 10, 40]]);
  assert.equal(programs[0].exercises[0].sets, 4);
  // Modèle déjà « deload » : jamais allégé deux fois.
  assert.equal(L.sessionProgram(data, { ...slots[3], programId: "o" } as never)!.exercises[0].sets, 3);

  // Doubles : tirets, accents, majuscules, variante d'un tableau ; jamais d'un programme à l'autre ni sans version normale.
  const m = (id: string, name: string, planId: string | null = "p") => ({ id, name, planId });
  const pairs = L.deloadPairs([m("a", "Push A"), m("b", "Pull-B"), m("1", "PUSH A – Déload"), m("2", "pull b (deload)"), m("3", "Push A deload · S8"), m("4", "Deload"), m("5", "Jambes deload"), m("6", "Push A deload", null)]);
  assert.deepEqual(pairs.map((x) => [x.deload.id, x.normal.id]), [["1", "a"], ["2", "b"], ["3", "a"]]);
});
t("P3b : type d'un exercice deviné d'après son nom (accents, tirets, majuscules, pluriels)", () => {
  const cases: [string, string | null][] = [
    ["Développé couché", "Push"], ["DEVELOPPE-MILITAIRE", "Push"], ["Pompes", "Push"], ["Dips", "Push"], ["Extension triceps à la poulie", "Push"], ["Élévations latérales", "Push"], ["Bench press", "Push"], ["Push-ups", "Push"],
    ["Pull-ups", "Pull"], ["Tractions", "Pull"], ["Tirage vertical", "Pull"], ["Rowing barre", "Pull"], ["Face pull poulie", "Pull"], ["Curl biceps", "Pull"], ["Reverse fly", "Pull"],
    ["Squat", "Jambes"], ["Fentes marchées", "Jambes"], ["Leg curl", "Jambes"], ["Presse à cuisses", "Jambes"], ["Soulevé de terre roumain", "Jambes"], ["Mollets debout", "Jambes"], ["Hip-thrust", "Jambes"],
    ["Planche", "Gainage"], ["Relevé de jambes", "Gainage"], ["Pallof press", "Gainage"], ["Crunchs", "Gainage"],
    ["Course à pied", "Cardio"], ["Rameur", "Cardio"], ["Corde à sauter", "Cardio"], ["Fractionné 45/15 ×12", "Cardio"],
    ["Mal-de-tête", null], ["", null], ["Crow pose", null], // « row » dans un mot : pas un tirage
  ];
  assert.deepEqual(cases.map(([n]) => [n, L.guessExerciseType(n)]), cases);
  assert.equal(L.guessExerciseType("Sortie longue", "m"), "Cardio");
  assert.equal(L.asExerciseType("PUSH"), "Push");
  assert.equal(L.asExerciseType("Bras"), null);
  assert.equal(L.asExerciseType(null), null);
  // Le type choisi passe avant celui deviné ; un exercice fusionné mène à celui qui l'a repris.
  const mt = (id: string, name: string, o = {}) => ({ id, name, unit: "répétitions", kind: "nombre" as const, ...o });
  const types = [mt("d", "Dips", { exerciseType: "Pull" }), mt("v", "Vertical Pull", { archived: true, mergedInto: "t" }), mt("t", "Tirage vertical", { exerciseType: "Cardio" }), mt("z", "Zercher", { archived: true })];
  assert.equal(L.draftExerciseType(types, { name: "dips", kind: "reps" }), "Pull");
  assert.equal(L.draftExerciseType(types, { name: "dips", kind: "reps", type: "Jambes" }), "Jambes");
  assert.equal(L.draftExerciseType(types, { name: "Dips", kind: "duree" }), "Push"); // autre façon de noter : autre exercice
  assert.equal(L.draftExerciseType(types, { name: "vertical-pull", kind: "reps" }), "Cardio");
  assert.equal(L.findExercise(types, "Zercher", "reps"), undefined);
});

t("lot 31b : nom fusionné tapé dans un modèle, annulation proposée", () => {
  const mt = (id: string, name: string, o = {}) => ({ id, name, unit: "répétitions", kind: "nombre" as const, ...o });
  const text = (x: string) => x.replace(/\u00a0/g, " "); // guillemets collés au nom par des espaces insécables
  const warning = (name: string) => text(L.mergedNameWarning(types, name, "reps") ?? "");
  const types = [mt("t", "Tirage vertical"), mt("s", "Tirage-vertical prise serrée", { archived: true, mergedInto: "t", canUndoMerge: true }), mt("l", "Lat pull-down", { archived: true, mergedInto: "t" }), mt("d", "Dips")];
  assert.deepEqual(L.undoableMerges(types, "t").map((x) => x.id), ["s"]);
  assert.match(warning(" TIRAGE VERTICAL prise serree "), /^« TIRAGE VERTICAL prise serree » est fusionné avec « Tirage vertical » : .*sa fiche dans « Mes exercices »\.$/);
  assert.match(warning("Lat pulldown"), /seront notées\.$/); // sans trace : pas d'annulation annoncée
  for (const name of ["Tirage vertical", "tirage-vertical", "Dips", "Nouveau", "", "("]) assert.equal(L.mergedNameWarning(types, name, "reps"), null);
  assert.equal(L.mergedNameWarning(types, "Lat pulldown", "duree"), null); // autre façon de noter : autre exercice
  // Un exercice recréé sous ce nom passe avant l'ancienne fusion.
  assert.equal(L.mergedNameWarning([...types, mt("n", "Lat pull-down")], "Lat pulldown", "reps"), null);
});

t("lot 57e1 : nom d'un exercice, réunir, programmes finis, message de « Modifier » la routine", () => {
  const mt = (id: string, name: string, o = {}) => ({ id, name, unit: "répétitions", kind: "nombre" as const, ...o });
  const types = [mt("p", "Pull-ups"), mt("d", "Dips"), mt("g", "Gainage", { kind: "duree" as const, unit: "" }), mt("x", "Rowing", { archived: true, mergedInto: "p" })];
  const rename = (raw: string, id = "d") => {
    const r = L.renameExerciseTo(types, id, raw);
    return r && [r.name, r.taken?.id ?? null];
  };
  // Vide, inchangé, ou sans une lettre : rien à enregistrer.
  for (const raw of ["", "   ", "Dips", " Dips ", "—"]) assert.equal(rename(raw), null);
  assert.deepEqual(rename("  Dips \n lestés "), ["Dips lestés", null]);
  assert.deepEqual(rename("DIPS"), ["DIPS", null]); // le sien, écrit autrement
  assert.deepEqual(rename("pull ups"), ["pull ups", "p"]); // déjà pris : réunir
  assert.deepEqual(rename("Gainage"), ["Gainage", null]); // autre façon de noter
  assert.deepEqual(rename("Rowing"), ["Rowing", null]); // fusionné, plus dans la liste
  assert.equal(rename("a".repeat(80))![0]!.length, 60);
  assert.equal(rename("Dips", "inconnu"), null);
  assert.equal(L.joinNote(57), "Les 57 séries sont réunies sous ce nom.");
  for (const n of [0, 1]) assert.equal(L.joinNote(n), "Les deux deviennent un seul exercice.");

  const timing = (done: boolean, started: boolean, now: string) => L.routineEditTiming({ done, started, now });
  assert.deepEqual(timing(false, false, "07:00"), { sub: "Tes changements comptent dès ce matin.", from: "dès ce matin" });
  assert.deepEqual(timing(false, false, "18:00"), { sub: "Tes changements comptent dès aujourd’hui.", from: "dès aujourd’hui" });
  assert.deepEqual(timing(true, true, "07:00"), { sub: "Déjà fait : ça comptera dès demain.", from: "dès demain" });
  assert.deepEqual(timing(false, true, "07:00"), { sub: "Déjà commencé : ça comptera dès demain.", from: "dès demain" });

  const plan = (id: string, start: string, o = {}) => ({ id, name: id, start, weeks: 1, slots: [], ...o });
  const slot = (id: string, planId: string, date: string, done: boolean) => ({ id, planId, date, done, kind: "seance", title: "Pull A", start: "07:00", end: "08:00", habitId: null, programId: null });
  const data = {
    ...empty(),
    imports: [plan("Vieux", "2025-12-22"), plan("Force", "2026-11-02"), plan("Retiré", "2026-11-02", { removed: true }), plan("En cours", "2026-11-23"), plan("Vide", "2026-10-05")],
    slots: { "2025-12-22": [slot("v", "Vieux", "2025-12-22", true)], "2026-11-03": [slot("a", "Force", "2026-11-03", true), slot("b", "Force", "2026-11-03", false), slot("r", "Retiré", "2026-11-03", true)], "2026-11-28": [slot("c", "En cours", "2026-11-28", false)] },
  } as unknown as Parameters<typeof L.finishedPlans>[0];
  assert.deepEqual(L.finishedPlans(data, "2026-11-25").map((x) => [x.plan.name, x.dates, x.held]), [["Force", "2 nov. – 8 nov.", "1 sur 2"], ["Vieux", "22 déc. – 28 déc. 2025", "1 sur 1"]]);
});

t("P3b : tuiles (derniers réglages), séance libre, colonne Type du tableau", () => {
  const e = (name: string, o = {}) => ({ id: name, name, kind: "reps" as const, sets: 3, target: 10, restSec: 60, load: 40, measureTypeId: name, ...o });
  const slot = (id: string, date: string, programId: string) => ({ id, date, start: "", end: "", title: id, habitId: null, ruleId: null, done: true, kind: "seance" as const, untimed: true, programId });
  const m = (slotId: string, date: string, typeId: string, load: number | null) => ({ id: slotId + typeId + load, date, typeId, value: 8, time: "18:00", slotId, load });
  const w = (slotId: string, date: string, programId: string) => ({ id: slotId, slotId, date, programId, planId: null, durationSec: 1800, rpe: null });
  const data = {
    ...empty(),
    measureTypes: ["Dips", "Squat", "Zercher", "Poids"].map((n) => ({ id: n, name: n, unit: "répétitions", kind: "nombre" as const })),
    programs: [
      { id: "a", name: "Push A", exercises: [e("Dips", { sets: 4, target: 8 }), e("Squat")] },
      { id: "f1", name: L.FREE_SESSION, sourceId: "f1", exercises: [e("Dips", { sets: 5, target: 5, load: null })] },
      { id: "b", name: "Push B", exercises: [e("Dips", { sets: 2, target: 20 }), e("Zercher", { sets: 6 })] },
      { id: "f2", name: L.FREE_SESSION, sourceId: "f2", exercises: [e("Squat"), e("Dips")] },
    ],
    slots: { "2026-12-01": [slot("s1", "2026-12-01", "a")], "2026-12-03": [slot("s2", "2026-12-03", "f1")], "2026-12-05": [slot("s3", "2026-12-05", "f2")] },
    workouts: [w("s1", "2026-12-01", "a"), w("s2", "2026-12-03", "f1")],
    measures: { "2026-12-01": [m("s1", "2026-12-01", "Dips", 10), m("s1", "2026-12-01", "Squat", 60), m("s1", "2026-12-01", "Squat", 70)], "2026-12-03": [m("s2", "2026-12-03", "Dips", 15)] },
  } as unknown as Data;
  // Dernière fois faite (charge la plus lourde), sinon dernier modèle créé ; « Poids » n'est pas un exercice.
  assert.deepEqual(L.exerciseTiles(data).map((x) => [x.name, x.type, x.summary, x.draft.load]), [
    ["Dips", "Push", "5 × 5 à 15 kg", "15"],
    ["Squat", "Jambes", "3 × 10 à 70 kg", "70"],
    ["Zercher", null, "6 × 10 à 40 kg", "40"],
  ]);
  // Une tuile s'ajoute telle quelle : aucune saisie à compléter.
  assert.ok(L.checkProgramDraft({ name: "x", exercises: L.exerciseTiles(data).map((x) => x.draft) }).ok);

  // Séance libre : jamais listée ni proposée, même liée au bloc ; « dernière fois » par exercice, d'où qu'il vienne.
  assert.deepEqual(data.programs.map((p) => L.isFreeSession(p)), [false, true, false, true]);
  assert.equal(L.isFreeSession({ id: "c", sourceId: "a" }), false); // copie « juste aujourd'hui »
  assert.deepEqual(L.sessionModels(data).map((p) => p.id), ["a", "b"]);
  assert.deepEqual(L.modelChoices(data, "2026-12-05", "f2").others.map((p) => p.id), ["a", "b"]);
  const s3 = data.slots["2026-12-05"][0];
  assert.deepEqual(L.lastSets(data, s3, "Dips").map((x) => x.load), [15]);
  assert.deepEqual(L.lastSets(data, s3, "Squat").map((x) => x.load), [60, 70]);
  assert.equal(L.previousNote({ ...data, workouts: data.workouts.map((x) => ({ ...x, note: "n" })) }, s3), ""); // pas la note d'une autre séance libre
  assert.equal(L.isDeloadSession({ ...s3, deload: true }, data.programs[3]), false);
  assert.deepEqual(L.sessionHistory(data).map((x) => x.id), ["s3", "s2", "s1"]);

  // Colonne Type : seuls les changements sont repris, même corrigés sur une seule ligne ; case vide = inchangé.
  const plan = { id: "pl", name: "P", weeks: 1, start: "2026-12-07" };
  const rows = [L.PLAN_SHEET_COLUMNS, [1, "Lundi", null, "Push A", "Dips", "Push", 3, 10, null, 60, null], [1, "Mardi", null, "Push A", "Dips", "gainage", 3, 10, null, 60, null], [1, "Mardi", null, "Push A", "Squat", null, 3, 10, null, 60, null], [1, "Mardi", null, "Push A", "Zercher", "JAMBES", 3, 10, null, 60, null]];
  const sheet = L.parsePlanSheet(L.buildXlsx([{ name: "Programme", rows } as never]));
  assert.ok(sheet.ok);
  const r = sheet.ok && L.planReimport(data, plan, sheet.sessions, "2026-12-06");
  assert.ok(r && r.ok);
  if (r && r.ok) assert.deepEqual(r.value.types, [{ name: "Dips", kind: "reps", type: "Gainage" }, { name: "Zercher", kind: "reps", type: "Jambes" }]);
});
t("lot 36b : la sauvegarde automatique d'Android est interdite dans le projet Android généré", () => {
  // La copie des widgets (titres des blocs, noms d'habitudes) n'est pas chiffrée : elle ne doit pas partir chez Google.
  // On lit le manifeste calculé par Expo, plugins compris (une bibliothèque pourrait remettre l'autorisation).
  const out = execFileSync(process.execPath, ["node_modules/expo/bin/cli", "config", "--type", "introspect", "--json"], {
    encoding: "utf8",
    env: { ...process.env, EXPO_OFFLINE: "1", EXPO_NO_TELEMETRY: "1" },
    maxBuffer: 1 << 26,
  });
  const config = JSON.parse(out);
  const manifest = config._internal.modResults.android.manifest.manifest;
  assert.equal(manifest.application[0].$["android:allowBackup"], "false");
  // Les manifestes des modules maison sont fusionnés à la fabrication : ils ne la remettent pas non plus.
  for (const m of readdirSync("modules")) assert.ok(!readFileSync(`modules/${m}/android/src/main/AndroidManifest.xml`, "utf8").includes("allowBackup"), m);
  assert.notEqual(config.version, "1.9.1"); // réglage natif = version Android passée
});
console.log(`${passed} groupes au total (avec P3b)`);

// ——— Lot 44a : routine du matin ———
const routineData = () => {
  const d = empty();
  d.habits = [{ id: "h", name: "Eau", perWeek: 7 }, { id: "med", name: "Méditation", perWeek: 7 }];
  d.programs = [{ id: "pu", name: "Push ups", exercises: [] }];
  return d;
};
const settings44 = (routine: unknown[]) => ({ morning_steps: JSON.stringify({ routine }) });
const FOUR = [{ kind: "checkin" }, { kind: "practice", practice: "meditation:breath-carre" }, { kind: "practice", practice: "stretching:stretching-8" }, { kind: "session", programId: "pu" }];

t("lot 44a : l'ancienne routine à cocher est reprise, le nouveau format relu, les étapes abîmées ignorées", () => {
  const old = L.parseRoutine({ morning_steps: JSON.stringify({ steps: ["sleep", "plan"], habits: ["h", "med", "h"], durations: { med: 10 }, sequences: { h: "stretching" } }) });
  assert.deepEqual(old, [L.CHECKIN_STEP, L.habitStep("h", { preset: "stretching" }), L.habitStep("med", { minutes: 10 })]);
  const four = L.parseRoutine(settings44(FOUR));
  assert.deepEqual(four.map((s) => s.id), ["checkin", "practice-meditation:breath-carre", "practice-stretching:stretching-8", "session-pu"]);
  assert.deepEqual(L.parseRoutine({ morning_steps: L.serializeRoutine(four) }), four);
  assert.deepEqual(L.parseRoutine(settings44([null, 3, { kind: "x" }, { kind: "practice", practice: "inconnue:1" }, { kind: "session" }, { kind: "checkin" }, { kind: "checkin" }])), [L.CHECKIN_STEP]);
  // Étapes toutes retirées : elles ne reviennent pas.
  assert.deepEqual(L.parseRoutine(settings44([])), []);
});

t("lot 44a : étapes faites selon leur genre, avancement, ce qui reste ; le check-in seul n'est pas une routine", () => {
  const d = routineData();
  const day = "2026-12-25";
  const m = { routine: L.parseRoutine(settings44([...FOUR, { kind: "habit", habitId: "h" }, { kind: "session", programId: "disparu" }])) };
  const items = () => L.dayRoutine(d, day, day, m);
  assert.deepEqual(items().map((i) => [i.label, i.hint, i.done]), [
    ["Check-in", "Nuit et énergie · 30 s", false],
    ["Respiration", "Carré 4-4-4-4", false],
    ["Étirements", "8 postures × 45 s", false],
    ["Push ups", "0 exercice", false],
    ["Eau", "Habitude du matin", false],
  ]);
  assert.deepEqual(items().map((i) => L.stepOpens(i)), [true, true, true, true, false]);
  assert.deepEqual(items().map((i) => L.routineIcon(i)), ["checkin", "respiration", "stretching", "seance", "tache"]);
  d.sleep[day] = { date: day, bed: "23:00", wake: "06:30", quality: null, awakenings: 0 };
  d.morning[day] = { date: day, mood: null, energy: 2, note: "", answers: {}, priorityKept: null };
  d.routineChecks[day] = ["practice-meditation:breath-carre"];
  const push: L.Slot = { id: "s", date: day, start: "", end: "", untimed: true, title: "Push ups", habitId: null, ruleId: null, done: false, kind: "seance", programId: "pu", routineStep: "session-pu" };
  d.slots[day] = [push];
  // Séance quittée en route : commencée, pas faite.
  d.workouts = [{ id: "w", slotId: "s", date: day, programId: "pu", planId: null, durationSec: null, rpe: null }];
  assert.equal(L.routineProgress(items()), "2 sur 5");
  assert.equal(L.routineLeft(items()), "Reste Étirements, Push ups, Eau");
  assert.equal(L.routineLeft(items(), true), "Pas fait\u00a0: Étirements, Push ups, Eau");
  d.slots[day] = [{ ...push, done: true }];
  d.checks[day] = ["h"];
  d.routineChecks[day].push("practice-stretching:stretching-8");
  assert.equal(L.routineProgress(items()), "faite");
  assert.equal(L.routineLeft(items()), "");
  // Check-in seul : pas de routine. Jour à venir ou d'avant ce lot : aucune.
  assert.deepEqual(L.dayRoutine(d, day, day, { routine: [L.CHECKIN_STEP] }), []);
  assert.deepEqual(L.dayRoutine(d, "2026-12-26", day, m), []);
  assert.deepEqual(L.dayRoutine(d, "2026-12-24", day, m), []);
  // Jour passé : la routine de ce jour-là, pas celle des réglages.
  d.routineDays["2026-12-24"] = [{ id: "checkin", kind: "checkin", label: "Check-in" }, { id: "habit-h", kind: "habit", label: "Boire", habitId: "h" }];
  assert.deepEqual(L.dayRoutine(d, "2026-12-24", day, m).map((i) => i.label), ["Check-in", "Boire"]);
});

t("lot 44a : la routine garde la place le matin, et passe en ligne quand une autre activité commence", () => {
  const d = routineData();
  const day = "2026-12-25";
  const slot = (id: string, start: string, end: string, extra: Partial<L.Slot> = {}): L.Slot => ({ id, date: day, start, end, title: id, habitId: null, ruleId: null, done: false, ...extra });
  const m = { routine: L.parseRoutine(settings44(FOUR)) };
  const cur = (now: string, o = {}) => L.isRoutineCurrent(d, { day, today: day, now, items: L.dayRoutine(d, day, day, m), journalDone: false, ...o });
  assert.equal(cur("11:00"), true); // rien d'autre de prévu : elle attend un réveil tardif
  d.rules = [{ id: "w", title: "Travail", start: "08:30", end: "17:00", habitId: null, type: "daily", days: [], from: "2026-11-01", work: true }];
  d.slots[day] = [slot("Pull A", "07:00", "07:35", { kind: "seance" }), slot("Travail", "08:30", "17:00", { ruleId: "w" })];
  assert.equal(cur("07:10"), true); // l'heure de Pull A est passée, mais rien n'est commencé
  assert.equal(cur("08:30"), false); // travail
  assert.equal(cur("18:00"), false); // elle ne reprend pas la place après
  d.workouts = [{ id: "w1", slotId: "Pull A", date: day, programId: null, planId: null, durationSec: null, rpe: null }];
  assert.equal(cur("07:10"), false); // Pull A entamée
  d.workouts = [];
  d.slots[day][0].done = true;
  assert.equal(cur("07:10"), false);
  d.slots[day] = [];
  assert.equal(cur("21:00"), false); // heure du journal
  assert.equal(cur("10:00", { today: "2026-12-26" }), false);
  // La séance de la routine elle-même ne compte pas comme une autre activité.
  d.slots[day] = [slot("p", "", "", { untimed: true, done: true, kind: "seance", routineStep: "session-pu" })];
  assert.equal(cur("07:10"), true);
  // Bloc coché par une habitude de la routine (même habitude) : pas une autre activité non plus.
  const items: L.MorningItem[] = [{ key: "habit-h", kind: "habit", label: "Boire", done: false, habitId: "h" }];
  d.slots[day] = [slot("lié", "07:00", "07:20", { habitId: "h", done: true })];
  assert.equal(cur("07:10", { items }), true);
  assert.equal(cur("07:10"), false); // habitude hors de la routine : une autre activité
  d.slots[day] = [];
  // Check-in dans la routine : pas répété au Matin.
  assert.deepEqual(L.dayMoments(d, { day, today: day, now: "07:00", wake: "06:00", checkInDone: false, checkInInRoutine: true, journalDone: false })[0].items, []);
});

t("lot 44a : la séance de la routine n'est dans aucune liste du jour, mais reste dans l'Historique et le sport", () => {
  const d = routineData();
  const day = "2026-12-25";
  d.slots[day] = [{ id: "s", date: day, start: "", end: "", untimed: true, title: "Push ups", habitId: null, ruleId: null, done: true, kind: "seance", programId: "pu", routineStep: "session-pu" }];
  assert.deepEqual(L.daySessions(d, day), []);
  assert.equal(L.untimedSession(d, day), undefined);
  assert.deepEqual(L.todoItems(d, day).filter((i) => i.kind === "slot"), []);
  assert.deepEqual(L.planBalance(d, day), { done: 0, total: 0 });
  assert.deepEqual(L.dayBlocks(d, day), []);
  assert.deepEqual(L.sessionHistory(d).map((x) => x.id), ["s"]);
  const sum = L.daySummary(d, day);
  assert.deepEqual([sum.sport, sum.sessionsPlanned, sum.sessionsDone], [true, 0, 0]);
});

t("lot 44a : blocs répétés en double (habitude, tuile, modèle, nom avec accents), du matin seulement, sauf ceux gardés", () => {
  const d = routineData();
  const today = "2026-12-25";
  const rule = (id: string, extra: Partial<L.RecurringRule>): L.RecurringRule => ({ id, title: id, start: "06:30", end: "06:40", habitId: null, type: "daily", days: [], from: "2026-11-01", ...extra });
  d.programs.push({ id: "copie", name: "Push ups", exercises: [], sourceId: "pu" });
  d.rules = [
    rule("respire", { practice: "meditation:med-10" }),
    rule("seance", { kind: "seance", programId: "copie" }),
    rule("nom", { title: "  STRÉTCHING " }),
    rule("habitude", { habitId: "h", untimed: true, start: "", end: "" }),
    rule("soir", { practice: "meditation:med-10", start: "21:00", end: "21:10" }),
    rule("fini", { habitId: "h", until: "2026-12-24" }),
    rule("autre", { title: "Travail" }),
  ];
  const items = L.morningChecklist(d, today, { routine: L.parseRoutine(settings44([...FOUR, { kind: "habit", habitId: "h" }])) });
  assert.deepEqual(L.routineDuplicates(d, today, items).map((x) => [x.rule.id, x.step]), [["respire", "Respiration"], ["seance", "Push ups"], ["nom", "Étirements"], ["habitude", "Eau"]]);
  assert.deepEqual(L.routineDuplicates(d, today, items, L.parseKeptRules({ [L.ROUTINE_KEPT_KEY]: '["respire","nom"]' })).map((x) => x.rule.id), ["seance", "habitude"]);
  assert.deepEqual(L.parseKeptRules({ [L.ROUTINE_KEPT_KEY]: "abîmé" }), []);
});

t("lots 44a et 56a : ce que la routine saute le plus, sans compter aujourd'hui ni un jour inconnu", () => {
  const d = routineData();
  const today = "2026-12-25";
  assert.deepEqual(L.routineSkips(d, "2026-12-01", "2026-12-31", today), { known: 0, held: 0, top: null });
  const steps = [{ id: "habit-h", kind: "habit" as const, label: "Eau", habitId: "h" }, { id: "habit-med", kind: "habit" as const, label: "Méditation", habitId: "med" }];
  for (let i = 0; i <= 8; i++) {
    const k = L.addDays(today, -i);
    if (i === 7) continue; // appli pas ouverte : aucune étape « sautée »
    d.routineDays[k] = steps;
    d.checks[k] = i === 0 ? [] : i <= 2 ? ["h"] : ["h", "med"];
  }
  assert.deepEqual(L.routineSkips(d, "2026-12-01", "2026-12-31", today), { known: 7, held: 5, top: { label: "Méditation", skipped: 2, days: 7 } });
  assert.deepEqual(L.routineSkips(d, "2026-12-17", "2026-12-20", today), { known: 3, held: 3, top: null });
});

// ——— Lot 44b : le ciel d'Aujourd'hui ———
const skyDay = "2026-12-25";
const skySlot = (id: string, start: string, end: string, extra: Partial<L.Slot> = {}): L.Slot => ({ id, date: skyDay, start, end, title: id, habitId: null, ruleId: null, done: false, ...extra });
const steps44b = (done: number): L.MorningItem[] => ["Check-in", "Respiration", "Étirements", "Push ups"].map((label, i) => ({ key: `s${i}`, kind: i ? "habit" : "checkin", label, done: i < done }));
const heroAt = (d: Data, now: string, o: Partial<L.HeroInput> & { checkInDone?: boolean; journalDone?: boolean } = {}) => {
  const day = o.day ?? skyDay;
  const routine = o.routine ?? [];
  const moments = L.dayMoments(d, { day, today: skyDay, now, wake: "06:00", checkInDone: !!o.checkInDone, checkInInRoutine: routine.length > 0, journalDone: !!o.journalDone });
  const current = L.isRoutineCurrent(d, { day, today: skyDay, now, items: routine, journalDone: !!o.journalDone });
  const h = L.dayHero(d, moments, { day, today: skyDay, now, routine, routineCurrent: current, moodLabel: o.moodLabel, habits: o.habits, planned: o.planned, late: o.late });
  return [h.kind, h.sub, h.title];
};
const skyData = () => {
  const d = empty();
  d.rules = [{ id: "w", title: "Travail", start: "08:30", end: "17:00", habitId: null, type: "daily", days: [], from: "2026-11-01", work: true }];
  d.slots[skyDay] = [skySlot("Pull A", "07:00", "07:35"), skySlot("Travail", "08:30", "17:00", { ruleId: "w" }), skySlot("TSSR", "18:30", "20:00")];
  return d;
};

t("lot 44b : l'action du moment, du réveil au coucher (routine, activité, temps libre, journal, bonne nuit)", () => {
  const d = skyData();
  assert.deepEqual(heroAt(d, "06:10", { routine: steps44b(0) }), ["step", "Routine du matin", "Check-in"]);
  assert.deepEqual(heroAt(d, "06:20", { routine: steps44b(2) }), ["step", "Routine du matin, 2 sur 4", "Étirements"]);
  // Routine finie : l'activité du matin qui suit est proposée tout de suite, même en avance.
  assert.deepEqual(heroAt(d, "06:30", { routine: steps44b(4) }), ["activity", "Routine faite, à 07:00", "Pull A"]);
  assert.deepEqual(heroAt(d, "07:10", { routine: steps44b(4) }), ["activity", "Jusqu’à 07:35", "Pull A"]);
  d.slots[skyDay][0].done = true;
  assert.deepEqual(heroAt(d, "07:40", { routine: steps44b(4) }), ["free", "Travail à 08:30", "Temps libre"]);
  assert.deepEqual(heroAt(d, "08:15", { routine: steps44b(4) }), ["activity", "À 08:30", "Travail"]); // un quart d'heure avant
  assert.deepEqual(heroAt(d, "08:30", { routine: steps44b(2) }), ["activity", "Jusqu’à 17:00", "Travail"]); // routine inachevée : au travail
  d.slots[skyDay][1].done = true;
  assert.deepEqual(heroAt(d, "17:45", { routine: steps44b(4) }), ["free", "TSSR à 18:30", "Temps libre"]);
  assert.deepEqual(heroAt(d, "19:00", { routine: steps44b(4) }), ["activity", "Jusqu’à 20:00", "TSSR"]);
  d.slots[skyDay][2].done = true;
  assert.deepEqual(heroAt(d, "20:10", { routine: steps44b(4) }), ["free", "Journal à 21:00", "Temps libre"]);
  assert.deepEqual(heroAt(d, "21:10", { routine: steps44b(4) }), ["activity", "Fais le point sur ta journée.", "Journal"]);
  assert.deepEqual(heroAt(d, "21:10", { routine: steps44b(4), journalDone: true }), ["free", "Planning tenu", "Bonne nuit"]);
  assert.deepEqual(heroAt(empty(), "18:00", { checkInDone: true, journalDone: true }), ["free", "Rien d’autre de prévu", "Temps libre"]);
  // Sans routine : le check-in est l'activité du matin ; oublié, il ne prend pas la place l'après-midi.
  assert.deepEqual(heroAt(empty(), "07:00"), ["activity", "Nuit et énergie · 30 s", "Check-in"]);
  assert.deepEqual(heroAt(empty(), "15:00"), ["free", "Pas fait. Journal à 21:00", "Check-in"]); // lot 51 : le titre le dit
});

t("lot 51 : une activité pas faite passe avant « Temps libre », la plus ancienne d'abord", () => {
  const d = skyData();
  const routine = steps44b(4);
  const at = (now: string, o: Parameters<typeof heroAt>[2] = {}) => heroAt(d, now, { routine, ...o });
  const [pull, work, tssr] = d.slots[skyDay];
  assert.deepEqual(at("07:40"), ["free", "Pas fait. Travail à 08:30", "Pull A"]);
  assert.deepEqual(at("08:15"), ["activity", "Routine faite, à 08:30", "Travail"]); // l'activité du moment reste prioritaire
  assert.deepEqual(at("17:45"), ["free", "Pas fait. TSSR à 18:30", "Pull A"]);
  pull.done = true;
  assert.deepEqual(at("17:45"), ["free", "Pas fait. TSSR à 18:30", "Travail"]);
  work.done = true;
  assert.deepEqual(at("17:45"), ["free", "TSSR à 18:30", "Temps libre"]);
  assert.deepEqual(at("20:10"), ["free", "Pas fait. Journal à 21:00", "TSSR"]);
  assert.deepEqual(at("20:10", { journalDone: true }), ["free", "Pas fait.", "TSSR"]); // plus rien ensuite
  assert.deepEqual(at("21:10"), ["activity", "Fais le point sur ta journée.", "Journal"]);
  assert.deepEqual(at("21:10", { journalDone: true }), ["free", "Pas fait\u00a0: TSSR", "Bonne nuit"]);
  // Le matin, la routine garde la place ; un autre jour, le titre reste celui du jour.
  pull.done = false;
  work.done = false;
  assert.deepEqual(at("07:40", { routine: steps44b(1) })[0], "step");
  assert.equal(at("10:00", { day: "2026-12-24" })[2], "Hier");
});

t("lot 53 : la tâche la plus en retard passe après une activité ratée du jour, avant « Temps libre »", () => {
  const d = skyData();
  const routine = steps44b(4);
  const late = { title: "Ranger le garage", days: 9 };
  const [pull, work, tssr] = d.slots[skyDay];
  assert.deepEqual(heroAt(d, "07:40", { routine, late }), ["free", "Pas fait. Travail à 08:30", "Pull A"]);
  pull.done = true;
  assert.deepEqual(heroAt(d, "07:40", { routine, late }), ["free", "9\u00a0j de retard. Travail à 08:30", "Ranger le garage"]);
  assert.deepEqual(heroAt(d, "08:15", { routine, late })[0], "activity"); // l'activité du moment garde la place
  work.done = tssr.done = true;
  assert.deepEqual(heroAt(d, "20:10", { routine, late, journalDone: true }), ["free", "9\u00a0j de retard.", "Ranger le garage"]);
  assert.equal(heroAt(d, "21:10", { routine, late, journalDone: true })[2], "Bonne nuit");
});

t("lot 53 : à partir de quand une tâche est en retard, et depuis quand", () => {
  const today = "2027-01-02"; // l'année a changé entre-temps
  const s = (extra: Partial<L.Slot>): L.Slot => ({ id: "x", date: today, start: "", end: "", title: "x", habitId: null, ruleId: null, done: false, untimed: true, ...extra });
  const late = (extra: Partial<L.Slot>) => L.lateDays(s(extra), today);
  // Notée à la volée (toutes celles d'avant le lot) : 3 jours ; prévue exprès : dès le lendemain.
  assert.deepEqual([0, 1, 2, 3, 9].map((carried) => late({ carried })), [0, 0, 0, 3, 9]);
  assert.deepEqual([0, 1, 2].map((carried) => late({ carried, placed: true })), [0, 1, 2]);
  assert.equal(late({ origin: "2026-12-24", carried: 1, placed: true }), 9); // compté depuis le départ
  // Reportée à un jour à venir : plus en retard d'ici là.
  assert.equal(late({ date: "2027-01-03", origin: "2026-12-24", placed: true }), 0);
  // Jamais ce qui est fait, à une heure, répété, une habitude, une séance ou un rendez-vous.
  for (const x of [{ done: true }, { untimed: false }, { ruleId: "r" }, { habitId: "h" }, { kind: "seance" as const }, { kind: "rdv" as const }, { routineStep: "e" }]) assert.equal(late({ carried: 9, ...x }), 0, JSON.stringify(x));
  // Les retards d'abord, le plus ancien en haut ; le reste garde son ordre ; un autre jour, aucun retard.
  const list = [s({ id: "a" }), s({ id: "b", carried: 4 }), s({ id: "c", carried: 1 }), s({ id: "d", carried: 9 })];
  assert.deepEqual(L.withLate(list, today, today).map((t) => [t.slot.id, t.late]), [["d", 9], ["b", 4], ["a", 0], ["c", 0]]);
  assert.deepEqual(L.withLate(list, "2027-01-01", today).map((t) => t.late), [0, 0, 0, 0]);
  assert.deepEqual([1, 2, 3, 6, 7, 40].map(L.lateTone), [0, 0, 1, 1, 2, 2]);
});

t("lot 53 : reporter ne remet pas le compteur à zéro ; placer une tâche pas encore due n'est pas un report", () => {
  const today = "2026-12-28";
  const r = (x: Partial<L.Slot>, to: string) => Object.values(L.rescheduled({ date: today, ...x }, to, today));
  assert.deepEqual(r({ carried: 4 }, "2026-12-30"), ["2026-12-24", 1]);
  assert.deepEqual(r({ origin: "2026-12-20", postponed: 2, placed: true }, "2026-12-29"), ["2026-12-20", 3]);
  assert.deepEqual(r({}, "2026-12-29"), ["2026-12-29", 0]); // notée aujourd'hui à la volée, placée demain
  assert.deepEqual(r({ placed: true }, "2026-12-29"), [today, 1]); // prévue aujourd'hui, repoussée
  assert.deepEqual(r({ date: "2026-12-31", placed: true }, "2027-01-02"), ["2027-01-02", 0]); // pas encore due
  assert.deepEqual(r({ date: "2026-12-31", origin: "2026-12-20", postponed: 1, placed: true }, today), ["2026-12-20", 1]); // ramenée à aujourd'hui
  assert.deepEqual(r({ date: "2026-12-27", placed: true }, today), ["2026-12-27", 0]); // ratée hier, refaite aujourd'hui
});

t("lot 54b : « En retard » en montre trois, une tâche gardée pour aujourd'hui passe dans « Tâches »", () => {
  const today = "2026-12-28";
  const s = (id: string, carried: number, extra: Partial<L.Slot> = {}): L.Slot => ({ id, date: today, start: "", end: "", title: id, habitId: null, ruleId: null, done: false, untimed: true, carried, ...extra });
  const split = (slots: L.Slot[], kept: string[] = []) => {
    const { late, rest } = L.splitLate(L.withLate(slots, today, today), kept);
    return [late.map((x) => x.slot.id).join(), rest.map((x) => x.slot.id).join()];
  };
  assert.deepEqual(split([s("a", 0), s("b", 1)]), ["", "a,b"]);
  assert.deepEqual(split([s("a", 0), s("b", 4)]), ["b", "a"]);
  const four = [s("a", 0), s("b", 4), s("c", 9), s("d", 5), s("e", 3)];
  assert.deepEqual(split(four.slice(0, 4)), ["c,d,b", "a"]);
  assert.deepEqual(split(four), ["c,d,b", "e,a"]); // la quatrième reste dans « Tâches »
  assert.deepEqual(split(four, ["c"]), ["d,b,e", "c,a"]); // décidée : la suivante monte
  // Gardées pour aujourd'hui, et pour aujourd'hui seulement.
  const one = L.keepTask(undefined, today, "c");
  assert.deepEqual(L.keptTasks(L.keepTask(one, today, "d"), today), ["c", "d"]);
  assert.deepEqual(L.keptTasks(L.keepTask(one, today, "c"), today), ["c"]);
  assert.deepEqual([L.keptTasks(one, "2026-12-29"), L.keptTasks("", today), L.keptTasks(undefined, today)], [[], [], []]);
  assert.deepEqual(L.keptTasks(L.keepTask(one, "2026-12-29", "e"), "2026-12-29"), ["e"]);
  // Deux reports : encore un possible ; trois : elle se fait ou se supprime.
  assert.deepEqual([undefined, 2, 3, 4].map((postponed) => L.mustDecide(s("x", 9, { postponed }), today)), [false, false, true, true]);
  for (const x of [{ done: true }, { date: "2026-12-29" }, { kind: "seance" as const }, { ruleId: "r" }]) assert.equal(L.mustDecide(s("x", 9, { postponed: 3, ...x }), today), false, JSON.stringify(x));
  // Envoyée à ce soir, elle a une heure : la règle tient toujours.
  assert.equal(L.mustDecide(s("x", 9, { postponed: 3, untimed: false, start: "19:00", end: "20:00" }), today), true);
});

t("lot 51 : l'appui simple coche une activité ordinaire ; séance, pratique, check-in et journal s'ouvrent, un jour à venir aussi", () => {
  const d = empty();
  d.slots[skyDay] = [
    skySlot("Travail", "08:30", "17:00"),
    skySlot("Dentiste", "09:00", "10:00", { kind: "rdv", done: true }),
    skySlot("Pull A", "18:00", "19:00", { kind: "seance", programId: "p" }),
    skySlot("Footing", "19:00", "20:00", { kind: "seance" }),
    skySlot("Méditation", "20:00", "20:10", { practice: "meditation:m10" }),
  ];
  const items = L.dayItems(L.dayMoments(d, { day: skyDay, today: skyDay, now: "12:00", wake: "06:00", checkInDone: false, journalDone: false }));
  const checks = (today: string) => items.filter((a) => L.tapChecks(a, skyDay, today)).map((a) => a.title);
  assert.equal(items.length, 7);
  assert.deepEqual(checks(skyDay), ["Travail", "Dentiste"]);
  assert.deepEqual(checks("2026-12-26"), ["Travail", "Dentiste"]); // jour passé
  assert.deepEqual(checks("2026-12-24"), []); // jour à venir
});

t("lot 44b : autres jours (Hier, Demain, sinon le jour ; résumé et activités prévues au bon nombre)", () => {
  const d = skyData();
  const past = { day: "2026-12-24" };
  assert.deepEqual(heroAt(d, "10:00", { ...past, routine: steps44b(4), moodLabel: "Bien" }), ["past", "Routine 4 sur 4, humeur bien", "Hier"]);
  assert.deepEqual(heroAt(d, "10:00", { day: "2026-12-22", moodLabel: "Super" }), ["past", "Humeur super", "Mardi"]);
  assert.deepEqual(heroAt(d, "10:00", past), ["past", "Rien de noté", "Hier"]);
  assert.deepEqual(heroAt(d, "10:00", { ...past, checkInDone: true }), ["past", "1 activité faite", "Hier"]);
  assert.deepEqual(heroAt(d, "10:00", { ...past, checkInDone: true, journalDone: true }), ["past", "2 activités faites", "Hier"]);
  assert.deepEqual(heroAt(d, "10:00", { day: "2026-12-26", planned: 5 }), ["future", "5 activités prévues", "Demain"]);
  assert.deepEqual(heroAt(d, "10:00", { day: "2026-12-26", planned: 1 }), ["future", "1 activité prévue", "Demain"]);
  assert.deepEqual(heroAt(d, "10:00", { day: "2026-12-27" }), ["future", "Rien de prévu", "Dimanche"]);
});

t("lot 44b : le soleil monte d'un cran par étape quelle que soit l'heure, reste en journée, descend le soir ; lune à 21:00", () => {
  const d = skyData();
  const sky = (now: string, done: number, o: { day?: string } = {}) => L.skyState(d, { day: o.day ?? skyDay, today: skyDay, now, routine: steps44b(done), checkInDone: done > 0 });
  const heights = [0, 1, 2, 3, 4].map((n) => sky("06:30", n).y);
  assert.deepEqual(heights, [338, 313, 288, 263, 238]);
  assert.deepEqual([0, 4].map((n) => sky("06:30", n).light), [0, 1]); // de la nuit au plein jour
  assert.ok(sky("06:30", 0).stars > 0 && sky("06:30", 4).stars === 0);
  assert.deepEqual(sky("10:30", 0), sky("06:30", 0)); // réveil tardif : il part aussi de la nuit
  assert.equal(sky("10:30", 2).y, 288); // au travail : à la hauteur atteinte
  assert.ok(sky("15:00", 3).y < sky("15:00", 2).y); // il monte encore si la routine avance l'après-midi
  assert.equal(sky("17:30", 4).y, 282); // fin de journée : il descend
  assert.equal(sky("17:30", 0).y, 338); // et ne remonte pas s'il était resté bas
  for (const n of [0, 4]) assert.deepEqual([sky("21:00", n).moon, sky("21:00", n).night, sky("21:00", n).stars], [true, 1, 0.9]);
  assert.deepEqual([sky("06:30", 0, { day: "2026-12-24" }).side, sky("06:30", 0, { day: "2026-12-26" }).side], [1, -1]); // du côté d'aujourd'hui
  // Sans routine, c'est le check-in qui fait lever le soleil.
  const bare = (checkInDone: boolean) => L.skyState(d, { day: skyDay, today: skyDay, now: "07:00", routine: [], checkInDone }).y;
  assert.deepEqual([bare(false), bare(true)], [338, 238]);
});
console.log(`${passed} groupes au total (avec lot 44b)`);

// ——— Lot 44d : corrections d'après le téléphone ———
t("lot 44d : nom court d'une étape (« du matin » et émojis retirés, jamais vide)", () => {
  assert.deepEqual(
    ["Morning push ups", "Respiration 🌬️", "Étirements du matin", "Méditation DU MATIN courte", "Morning", "🌬️", "Matinée-ménage", "Pull A"].map(L.stepName),
    ["Push ups", "Respiration", "Étirements", "Méditation courte", "Morning", "🌬️", "Matinée-ménage", "Pull A"],
  );
});
t("lot 44d : bloc déjà fait avant de régler la routine = étape faite ; il ne prend pas la place de la routine", () => {
  const d = routineData();
  const day = "2026-12-26";
  d.rules = [
    { id: "r", title: "Respiration 🌬️", start: "06:05", end: "06:10", habitId: null, type: "daily", days: [], from: "2026-11-01", until: "2026-12-25" },
    { id: "garde", title: "Étirements", start: "06:10", end: "06:20", habitId: null, type: "daily", days: [], from: "2026-11-01" },
  ];
  const slot = (id: string, title: string, start: string, extra: Partial<L.Slot> = {}): L.Slot => ({ id, date: day, start, end: start, title, habitId: null, ruleId: null, done: false, ...extra });
  const done = slot("s", "Respiration 🌬️", "06:05", { ruleId: "r", done: true });
  d.slots[day] = [done, slot("g", "Étirements", "06:10", { ruleId: "garde", done: true }), slot("pull", "Pull A", "07:00")];
  const items = L.morningChecklist(d, day, { routine: L.parseRoutine(settings44(FOUR)) });
  assert.equal(L.matchStep(d, items, done)?.label, "Respiration");
  // La répétition gardée reste un bloc à part ; le même nom le soir n'est pas la routine.
  assert.deepEqual(L.doneBeforeRoutine(d, day, items).map((x) => [x.slotId, x.step.label]), [["s", "Respiration"]]);
  assert.equal(L.matchStep(d, items, { ...done, start: "21:00" }), undefined);
  const current = () => L.isRoutineCurrent(d, { day, today: day, now: "06:19", items, journalDone: false });
  assert.equal(current(), true);
  // Une autre activité faite la prend toujours.
  d.slots[day][2].done = true;
  assert.equal(current(), false);
  // Rattaché : plus de ligne à part.
  d.slots[day][0].routineStep = "practice-meditation:breath-carre";
  assert.deepEqual(L.doneBeforeRoutine(d, day, items), []);
  const lines = L.dayItems(L.dayMoments(d, { day, today: day, now: "06:19", wake: "06:00", checkInDone: true, journalDone: false, checkInInRoutine: true }));
  assert.deepEqual(lines.map((a) => a.title), ["Étirements", "Pull A", "Journal"]);
});

t("lot 44d : habitude du même nom que la séance de la routine : une seule chose à cocher", () => {
  const d = routineData();
  const day = "2026-12-26";
  d.programs[0].name = "Morning push ups";
  d.habits.push({ id: "pompes", name: "morning Push-ups", perWeek: 7 }, { id: "p", name: "Morning push ups", perWeek: 7 });
  const step = () => L.morningChecklist(d, day, { routine: L.parseRoutine(settings44(FOUR)) })[3];
  assert.deepEqual([step().label, step().habitId, step().done], ["Push ups", "p", false]);
  d.checks[day] = ["p"];
  assert.equal(step().done, true);
  // Déjà une étape à elle seule : pas reliée en plus. Archivée : pas du tout.
  assert.equal(L.morningChecklist(d, day, { routine: L.parseRoutine(settings44([...FOUR, { kind: "habit", habitId: "p" }])) })[3].habitId, undefined);
  d.habits[3].archived = true;
  assert.equal(step().habitId, undefined);
});
console.log(`${passed} groupes au total (avec lot 44d)`);

// ——— Lot 44e : séance en cours ou en retard ———
t("lot 44e : séance pas faite gardée dans le ciel jusqu'à l'activité suivante ; « Séance en cours » dès la première série", () => {
  const d = skyData();
  const routine = steps44b(4);
  const at = (now: string) => heroAt(d, now, { routine });
  d.slots[skyDay][0].kind = "seance";
  assert.deepEqual(at("07:10"), ["activity", "Jusqu’à 07:35", "Pull A"]);
  assert.deepEqual(at("07:35"), ["activity", "Pas faite, prévue à 07:00", "Pull A"]);
  assert.deepEqual(at("08:20"), ["activity", "Pas faite, prévue à 07:00", "Pull A"]); // même à moins d'un quart d'heure de la suivante
  assert.deepEqual(at("08:30"), ["activity", "Jusqu’à 17:00", "Travail"]);
  d.slots[skyDay][1].done = true;
  assert.deepEqual(at("17:45"), ["free", "Pas fait. TSSR à 18:30", "Pull A"]); // elle ne revient pas comme activité du moment
  d.slots[skyDay][1].done = false;
  d.workouts = [{ id: "w", slotId: "Pull A", date: skyDay, programId: "p", planId: null, durationSec: null, rpe: null }];
  assert.deepEqual([at("07:10"), at("08:20")], [["activity", "Séance en cours", "Pull A"], ["activity", "Séance en cours", "Pull A"]]);
  assert.deepEqual(at("08:30"), ["activity", "Jusqu’à 17:00", "Travail"]);
  assert.deepEqual(at("17:45")[2], "Travail"); // lot 51 : une séance commencée n'est pas « Pas fait »
  d.slots[skyDay][0].done = true;
  assert.deepEqual(at("07:40"), ["free", "Travail à 08:30", "Temps libre"]);
  // Séance du soir : le journal prend la suite. Une simple tâche ne reste pas.
  d.slots[skyDay][2].kind = "seance";
  assert.deepEqual(at("20:30"), ["activity", "Pas faite, prévue à 18:30", "TSSR"]);
  assert.deepEqual(at("21:00")[2], "Journal");
  d.slots[skyDay][2].kind = "tache";
  assert.deepEqual(at("20:30")[0], "free");
});
console.log(`${passed} groupes au total (avec lot 44e)`);

// ——— Lot 45a1 : journal du soir, habitudes à trois états ———
t("lot 45a1 : fait, échec, pas noté ; un échec ne compte jamais comme fait ; habitudes sans heure, hors routine", () => {
  assert.deepEqual([L.nextHabitState(null), L.nextHabitState("fait"), L.nextHabitState("echec")], ["fait", "echec", null]);
  const day = "2026-12-26";
  const d = empty();
  const habit = (id: string, archived = false) => ({ id, name: id, perWeek: 7, archived, createdOn: "2026-12-01" });
  d.habits = [habit("Lire"), habit("NFP"), habit("Verre d’eau"), habit("Course"), habit("Ancienne", true), habit("Méditation")];
  d.checks[day] = ["Méditation"];
  d.checkTimes[day] = { Méditation: "07:10" };
  d.fails[day] = ["NFP"];
  d.slots[day] = [{ id: "s", date: day, start: "18:00", end: "19:00", title: "Course", habitId: "Course", ruleId: null, done: false, note: "", kind: "tache", untimed: false, reminderMin: null, measureIds: [], programId: null, categoryId: null, practice: null, carried: 0 } as Slot];
  // L'ordre ne dépend pas de l'état : rien ne bouge sous le doigt.
  assert.deepEqual(L.eveningHabits(d, day, ["Verre d’eau"]).map((h) => [h.id, h.state, h.time]), [["Lire", null, null], ["NFP", "echec", null], ["Méditation", "fait", "07:10"]]);
  assert.equal(L.isChecked(d, day, "NFP"), false);
  assert.equal(L.countChecked(d, "NFP", day, day), 0);
  assert.equal(L.habitState(d, "2026-12-20", "NFP"), null); // ancien jour : pas noté
});

t("lot 45a1 : texte gris de la note (échecs d'abord, puis humeur)", () => {
  // Espaces insécables avant « ? » et « : », ramenés ici à des espaces simples.
  const failed = (names: string[]) => names.map((name) => ({ kind: "habitude" as const, name, causes: [] }));
  assert.match(L.eveningPrompt(4, failed(["NFP"])), /^NFP\u00a0: pourquoi as-tu échoué\u00a0\?\nQue changes-tu demain\u00a0\?$/);
  const prompt = (m: L.Mood | null, names: string[]) => L.eveningPrompt(m, failed(names)).replace(/\u00a0/g, " ");
  const next = "\nQue changes-tu demain ?";
  assert.equal(prompt(4, ["NFP"]), `NFP : pourquoi as-tu échoué ?${next}`);
  assert.equal(prompt(null, ["NFP", "Lire"]), `NFP, Lire : pourquoi as-tu échoué ?${next}`);
  assert.equal(prompt(0, ["a", "b", "c"]), `3 habitudes : pourquoi as-tu échoué ?${next}`);
  assert.equal(prompt(0, ["x".repeat(41)]), `1 habitude : pourquoi as-tu échoué ?${next}`);
  assert.deepEqual(([null, 0, 1, 2, 3, 4] as const).map((m) => prompt(m, [])), ["Une note sur ta journée…", ...Array(3).fill("Qu’aurais-tu pu faire mieux ?"), ...Array(2).fill("Qu’as-tu bien fait ?")]);
});
console.log(`${passed} groupes au total (avec lot 45a1)`);

// ——— Lot 51b : la ligne au-dessus de « Bonne nuit » ———
t("lot 51b : le soir, d'abord ce qui n'est pas fait, puis les habitudes qui manquent, jamais l'humeur", () => {
  const night = (d: Data, habits?: { done: number; total: number }) => {
    const [, sub, title] = heroAt(d, "21:10", { routine: steps44b(4), journalDone: true, moodLabel: "Bien", habits });
    assert.equal(title, "Bonne nuit");
    return sub.replace(/\u00a0/g, " ");
  };
  const [part, all] = [{ done: 1, total: 2 }, { done: 2, total: 2 }];
  const d = skyData();
  const [pull, work, tssr] = d.slots[skyDay];
  // Trois, deux, une, puis aucune activité ratée.
  assert.equal(night(d, part), "3 activités pas faites");
  pull.done = true;
  assert.equal(night(d, part), "2 activités pas faites");
  work.done = true;
  assert.equal(night(d, part), "Pas fait : TSSR");
  tssr.done = true;
  assert.equal(night(d, part), "Planning tenu, habitudes 1 sur 2");
  assert.deepEqual([night(d, all), night(d, { done: 0, total: 0 }), night(d)], Array(3).fill("Planning tenu"));
  // Séance laissée en route : pas un oubli, mais le planning n'est pas « tenu » pour autant.
  Object.assign(pull, { done: false, kind: "seance", programId: "p" });
  d.workouts = [{ slotId: pull.id } as never];
  assert.deepEqual([night(d, all), night(d, part)], ["Ta journée est écrite", "Habitudes 1 sur 2"]);
  // Rien au planning ce jour-là.
  assert.deepEqual([night(empty(), part), night(empty(), all), night(empty())], ["Habitudes 1 sur 2", "Ta journée est écrite", "Ta journée est écrite"]);
});
console.log(`${passed} groupes au total (avec lot 51b)`);

// ——— Lot 44f : l'activité du moment reste dans la liste ———
t("lot 44f : « en cours » si l'activité du moment a commencé, sinon son heure ; une séance, à sa première série", () => {
  const d = skyData();
  const label = (title: string, now: string) => {
    const items = L.dayItems(L.dayMoments(d, { day: skyDay, today: skyDay, now, wake: "06:00", checkInDone: true, journalDone: false }));
    return L.currentLabel(d, items.find((a) => a.title === title)!, skyDay, skyDay, now);
  };
  assert.deepEqual([label("Travail", "08:20"), label("Travail", "08:30"), label("Journal", "21:10")], ["08:30", "en cours", "21:00"]);
  Object.assign(d.slots[skyDay][0], { kind: "seance", programId: "p" });
  assert.deepEqual([label("Pull A", "07:10"), label("Pull A", "07:50")], ["07:00", "07:00"]);
  d.workouts = [{ id: "w", slotId: "Pull A", date: skyDay, programId: "p", planId: null, durationSec: null, rpe: null }];
  assert.deepEqual([label("Pull A", "07:10"), label("Pull A", "07:50")], ["en cours", "en cours"]);
});
console.log(`${passed} groupes au total (avec lot 44f)`);

// ——— Lot 45a2 : causes d'un échec ———
t("lot 45a2 : séances pas faites, causes les plus utilisées d'abord sans bouger le soir même, question de la note", () => {
  const day = "2026-12-26";
  const d = empty();
  const slot = (id: string, o: object = {}) => ({ ...skySlot(id, "18:00", "19:00"), id, date: day, kind: "seance", ...o }) as Slot;
  d.slots[day] = [slot("Push A"), slot("Pull A"), slot("Finie"), slot("Cochée", { done: true }), slot("Retirée", { skipped: true }), slot("Matin", { routineStep: "x" }), slot("Tâche", { kind: "tache" })];
  d.workouts = [{ id: "w", slotId: "Finie", date: day, programId: "p", planId: null, durationSec: 1800, rpe: null }];
  d.sessionFails[day] = ["Pull A", "Finie"]; // « Finie » : notée en échec, puis faite
  d.failCauses[day] = { "Pull A": ["b"], Finie: ["a"] };
  assert.deepEqual(L.eveningSessions(d, day).map((l) => [l.name, l.state, l.causes]), [["Push A", null, []], ["Pull A", "echec", ["b"]], ["Finie", "fait", []], ["Cochée", "fait", []]]);

  const cause = (id: string, position: number, settledOn: string | null = null) => ({ id, name: id, position, settledOn });
  d.causes = [cause("a", 0), cause("b", 1), cause("mienne", -1), cause("neuve", -2)];
  d.failCauses["2026-12-20"] = { h: ["b"], s: ["b", "a"] };
  assert.deepEqual(L.eveningCauses(d, day).map((x) => x.id), ["b", "a", "neuve", "mienne"]);
  d.failCauses[day].h = ["mienne", "neuve", "a"]; // choix du soir : même ordre
  d.failCauses[day].z = ["mienne", "a"];
  assert.deepEqual(L.eveningCauses(d, day).map((x) => x.id), ["b", "a", "neuve", "mienne"]);

  assert.equal(L.cleanCause("  Écran   Tard  "), "écran tard");
  assert.equal(L.cleanCause("x".repeat(40)).length, L.CAUSE_MAX);
  assert.equal(L.causeKey("Mal-de-Tête"), L.causeKey("mal de tete"));
  assert.equal(L.causeKey("  "), "");

  const f = (name: string, causes: string[] = [], kind: "habitude" | "seance" = "habitude") => ({ name, causes, kind });
  const prompt = (list: ReturnType<typeof f>[]) => L.eveningPrompt(4, list).replace(/\u00a0/g, " ");
  assert.equal(prompt([f("NFP", ["a"])]), "Que changes-tu demain ?");
  assert.equal(prompt([f("NFP", ["a"]), f("Lire")]), "Lire : pourquoi as-tu échoué ?\nQue changes-tu demain ?");
  assert.match(prompt([f("a"), f("b"), f("Push A", [], "seance")]), /^3 échecs : /);
  assert.match(prompt([f("a", [], "seance"), f("b", [], "seance"), f("c", [], "seance")]), /^3 séances : /);
});

t("lot 47 : planning tenu de la semaine", () => {
  const mon = "2026-12-21";
  const thu = "2026-12-24"; // aujourd'hui
  const s = (id: string, date: string, extra: Partial<Slot> = {}): Slot => ({ id, date, start: "09:00", end: "10:00", title: id, habitId: null, ruleId: null, done: false, ...extra });
  const d = empty();
  d.habits = [{ id: "soir", name: "Lire", perWeek: 7 }]; // habitude du soir : ne compte pas
  d.checks["2026-12-21"] = ["soir"];
  d.slots = {
    "2026-12-21": [
      s("a", mon, { done: true }),
      s("b", mon, { kind: "seance", done: true }),
      s("c", mon, { habitId: "h", done: true }), // habitude à une heure
      s("d", mon),
      s("e", mon, { skipped: true }),
      s("f", mon, { routineStep: "etape", done: true }),
    ],
    "2026-12-22": [s("g", "2026-12-22", { done: true }), s("h", "2026-12-22"), s("i", "2026-12-22")],
    [thu]: [s("j", thu, { done: true }), s("k", thu), s("l", thu), s("m", thu)],
    "2026-12-26": [s("n", "2026-12-26")],
  };
  const w = L.weekPlan(d, mon, thu);
  assert.deepEqual(w.days.map((x) => x.state), ["passe", "passe", "vide", "aujourdhui", "avenir", "avenir", "avenir"]);
  assert.deepEqual(w.days.map((x) => x.pct), [75, 33, null, 25, null, null, null]);
  // Total fait / total prévu des jours passés (4 sur 7), pas la moyenne des jours (54 %) ; aujourd'hui n'y est pas.
  assert.equal(w.pct, 57);
  // Le lendemain, le même jour compte (5 sur 11).
  const next = L.weekPlan(d, mon, "2026-12-25");
  assert.equal(next.pct, 45);
  // Rien à compter : pas de pourcentage, plutôt que 0 %.
  assert.equal(L.weekPlan(d, mon, mon).pct, null);
  assert.equal(L.weekPlan(empty(), mon, thu).pct, null);
});

t("lot 47 : une tâche reportée est non tenue chaque jour manqué", () => {
  const mon = "2026-12-21";
  const task = (date: string, carried: number, done: boolean): Slot => ({ id: "x", date, start: "", end: "", title: "Stocks", habitId: null, ruleId: null, untimed: true, done, carried });
  const totals = (d: Data, monday: string, today: string) => L.weekPlan(d, monday, today).days.map((x) => `${x.done}/${x.total}`);
  // Prévue lundi, faite jeudi : manquée lundi, mardi et mercredi, tenue jeudi.
  const d = empty();
  d.slots["2026-12-24"] = [task("2026-12-24", 3, true)];
  assert.deepEqual(totals(d, mon, "2026-12-25").slice(0, 5), ["0/1", "0/1", "0/1", "1/1", "0/0"]);
  assert.equal(L.weekPlan(d, mon, "2026-12-25").pct, 25);
  // Le jour même, elle ne compte qu'une fois.
  assert.equal(totals(d, mon, "2026-12-24")[3], "1/1");
  // Lot 53 : reportée ensuite à plus tard, ses jours manqués restent où ils étaient.
  const moved = empty();
  moved.slots["2026-12-26"] = [{ ...task("2026-12-26", 2, true), carriedFrom: mon }];
  assert.deepEqual(totals(moved, mon, "2026-12-27").slice(0, 6), ["0/1", "0/1", "0/0", "0/0", "0/0", "1/1"]);
  // Report à cheval sur deux semaines (et sur le changement d'année) : chaque semaine garde ses jours.
  const y = empty();
  y.slots["2027-01-05"] = [task("2027-01-05", 3, false)];
  assert.deepEqual(totals(y, "2026-12-28", "2027-01-05"), ["0/0", "0/0", "0/0", "0/0", "0/0", "0/1", "0/1"]);
  assert.deepEqual(totals(y, "2027-01-04", "2027-01-05").slice(0, 2), ["0/1", "0/1"]);
});

t("lot 47 : bloc répété un jour où l'appli est restée fermée", () => {
  const mon = "2026-12-21";
  const d = empty();
  d.rules = [{ id: "r", title: "Travail", start: "09:00", end: "17:00", habitId: null, type: "daily", days: [], from: "2026-12-22", work: true }];
  d.slots["2026-12-22"] = [{ id: "s", date: "2026-12-22", start: "09:00", end: "17:00", title: "Travail", habitId: null, ruleId: "r", done: true }]; // déjà créé : pas en double
  d.skipped["2026-12-23"] = [{ id: "z", date: "2026-12-23", start: "", end: "", title: "Travail", habitId: null, ruleId: "r", done: false, skipped: true }]; // retiré ce jour-là
  d.daysOff["2026-12-24"] = "off";
  const w = L.weekPlan(d, mon, "2026-12-26");
  assert.deepEqual(w.days.map((x) => `${x.state} ${x.done}/${x.total}`), ["vide 0/0", "passe 1/1", "vide 0/0", "vide 0/0", "passe 0/1", "aujourdhui 0/1", "avenir 0/1"]);
  assert.equal(w.pct, 50);
});
console.log(`${passed} groupes au total (avec lot 45a2)`);

// ——— Lot 45b1 : le lendemain matin ———
t("lot 45b1 : soir oublié à rattraper, note d'un soir d'échec, question « aujourd'hui »", () => {
  const [today, y, before] = ["2027-01-01", "2026-12-31", "2026-12-20"]; // la veille change d'année
  const entry = (mood: L.Mood | null, text = "") => ({ mood, energy: null, text });
  const d = empty();
  assert.deepEqual(L.lastEvening(d, today), { day: y, missing: false, note: null }); // appli neuve : rien à rattraper
  d.journal[before] = entry(3) as never;
  assert.equal(L.lastEvening(d, today).missing, true);
  d.journal[y] = entry(null, "  ") as never; // note effacée : toujours vide
  assert.equal(L.lastEvening(d, today).missing, true);
  d.fails[y] = ["h"]; // habitude notée, mais ni humeur ni note
  assert.deepEqual(L.lastEvening(d, today), { day: y, missing: true, note: null });
  d.journal[y] = entry(null, " Téléphone hors de la chambre ") as never;
  assert.deepEqual(L.lastEvening(d, today), { day: y, missing: false, note: "Téléphone hors de la chambre" });
  d.fails = {};
  assert.equal(L.lastEvening(d, today).note, null); // pas d'échec : la note n'est pas rappelée
  d.slots[y] = [{ ...skySlot("Push A", "18:00", "19:00"), id: "s", date: y, kind: "seance" } as Slot];
  d.sessionFails[y] = ["s"];
  assert.equal(L.lastEvening(d, today).note, "Téléphone hors de la chambre");
  d.slots[y][0].done = true; // séance faite depuis : plus un échec
  assert.equal(L.lastEvening(d, today).note, null);
  assert.equal(L.eveningPrompt(1, [{ kind: "habitude", name: "NFP", causes: ["a"] }], true).replace(/\u00a0/g, " "), "Que changes-tu aujourd’hui ?");
});
// ——— Lot 48a : montagne du programme ———
const climbData = (n: number, perWeek = 6) => {
  const d = empty();
  d.imports = [{ id: "p", name: "Force", weeks: Math.ceil(n / perWeek), start: "2026-11-09" }];
  const ex = { id: "e", name: "Tractions", kind: "reps" as const, sets: 4, target: 8, restSec: 90, measureTypeId: "t", load: null };
  d.programs = [
    { id: "a", name: "Pull A", planId: "p", exercises: [ex] },
    { id: "a3", name: "Pull A · S3", planId: "p", exercises: [ex] },
    { id: "ad", name: "Pull A – Déload", planId: "p", exercises: [ex] },
    { id: "b", name: "Push-A", planId: "p", exercises: [ex] },
  ] as Data["programs"];
  for (let i = 0; i < n; i++) {
    const date = L.addDays("2026-11-09", Math.floor(i / perWeek) * 7 + (i % perWeek));
    const programId = i % 2 ? "b" : i >= 2 * perWeek ? "a3" : "a";
    (d.slots[date] ??= []).push({ id: `s${i}`, date, start: "07:00", end: "08:00", title: i % 2 ? "Push-A" : "Pull A", habitId: null, ruleId: null, done: false, kind: "seance", planId: "p", programId } as Slot);
  }
  return d;
};
const slotOf = (d: Data, id: string) => Object.values(d.slots).flat().find((s) => s.id === id)!;

t("montagne : faite, échec, à venir et place du soleil (lot 48a)", () => {
  const d = climbData(24);
  const today = "2026-11-25"; // mercredi de la 3e semaine : séance 15 sur 24
  for (const id of ["s0", "s1", "s13"]) slotOf(d, id).done = true;
  const c = L.climbOf(d, today)!;
  assert.equal(c.sessions.length, 24);
  assert.equal(c.current, 14);
  assert.deepEqual([c.week, c.weeks], [3, 4]);
  assert.deepEqual([0, 2, 13, 14, 23].map((i) => c.sessions[i].state), ["faite", "echec", "faite", "avenir", "avenir"]);
  // Notée ✕ ce soir : le soleil reste sur elle jusqu'à minuit (lot 48d) ; faite ensuite, ce n'est plus un échec.
  d.sessionFails = { [today]: ["s14"] };
  assert.equal(L.climbOf(d, today)!.sessions[14].state, "echec");
  assert.equal(L.climbOf(d, today)!.current, 14);
  assert.equal(L.climbHead(d, L.climbOf(d, today)!, today).sub, "Échec. Prochaine\u00a0: Push-A, demain 07:00");
  slotOf(d, "s14").done = true;
  assert.equal(L.climbOf(d, today)!.sessions[14].state, "faite");
  assert.deepEqual(L.climbHead(d, L.climbOf(d, today)!, today), { title: "Pull A", sub: "Faite. Prochaine\u00a0: Push-A, demain 07:00", slot: slotOf(d, "s14"), start: false });
});

t("montagne : la séance du jour faite garde le soleil jusqu'à minuit (lot 48d)", () => {
  const d = climbData(24);
  const today = "2026-11-25";
  slotOf(d, "s14").done = true;
  const at = (day: string) => L.climbOf(d, day)!;
  assert.deepEqual([at(today).current, at(today).next!.id], [14, "s15"]);
  assert.deepEqual([at("2026-11-26").current, at("2026-11-26").next!.id], [15, "s15"]); // minuit passé
  // Deux séances le même jour : la première encore à faire, sinon la dernière.
  d.slots[today].push({ ...slotOf(d, "s14"), id: "soir", start: "18:00", end: "19:00", done: false });
  assert.equal(at(today).sessions[at(today).current].slot.id, "soir");
  assert.equal(L.climbHead(d, at(today), today).start, true);
  slotOf(d, "soir").done = true;
  assert.equal(at(today).sessions[at(today).current].slot.id, "soir");
  assert.equal(L.climbHead(d, at(today), today).slot!.id, "soir");
  slotOf(d, "s14").done = false;
  assert.equal(at(today).sessions[at(today).current].slot.id, "s14");
  // Dernière séance du programme : le bilan aussitôt.
  slotOf(d, "s23").done = true;
  const end = at(slotOf(d, "s23").date);
  assert.deepEqual([L.climbFinished(end), end.next], [true, null]);
});

t("rattraper : même séance ratée depuis moins de 7 jours, la plus récente (lot 48d)", () => {
  const d = climbData(24);
  const today = "2026-11-25"; // ratées : Pull A les 9, 11, 13, 16, 18 et 20 nov., Push-A le 24
  const twin = (programId: string | null, title: string, date = today, day = today) => L.missedTwin(d, { programId, title, date }, day)?.id ?? null;
  assert.equal(twin("a3", "Pull A"), "s12"); // lundi 23
  assert.equal(twin("b", "Push-A"), "s13");
  slotOf(d, "s12").done = true;
  assert.equal(twin("a", "Autre titre"), "s10"); // le modèle compte, variantes comprises
  assert.equal(twin(null, "pull a"), "s10"); // séance libre refaite : son titre
  assert.equal(twin(null, "Séance libre"), null);
  slotOf(d, "s10").done = true;
  assert.equal(twin("a", "Pull A"), null); // il y a 7 jours : trop tard
  slotOf(d, "s10").done = false;
  assert.equal(twin("a", "Pull A", "2026-11-19"), null); // posée avant la ratée
  assert.equal(L.missedTwin({ ...d, imports: [] }, { programId: "a", title: "Pull A", date: today }, today), null); // pas de programme
  const missed = slotOf(d, "s10");
  assert.equal(L.caughtProgram(d, missed, missed.programId!), undefined);
  assert.equal(L.caughtProgram(d, missed, "b"), "b");
  assert.equal(L.catchUpNote(missed, today).replace(/\u00a0/g, " "), "Pull A de vendredi n’est pas faite.");
  assert.equal(L.catchUpNote(slotOf(d, "s13"), today).replace(/\u00a0/g, " "), "Push-A d’hier n’est pas faite.");
});

t("montagne : quel programme est en cours (lot 48a)", () => {
  const d = climbData(12);
  assert.equal(L.climbOf(d, "2026-11-08"), null); // pas commencé
  assert.ok(L.climbOf(d, "2026-11-22")); // dernier jour
  assert.ok(L.climbFinished(L.climbOf(d, "2026-11-23")!)); // fini : son bilan (lot 48c)
  // Une séance déplacée après la fin prolonge le programme.
  const moved = slotOf(d, "s11");
  d.slots["2026-11-21"] = d.slots["2026-11-21"].filter((s) => s !== moved);
  d.slots["2026-11-24"] = [{ ...moved, date: "2026-11-24" }];
  const c = L.climbOf(d, "2026-11-23")!;
  assert.equal(c.current, 11);
  assert.deepEqual([c.week, c.weeks], [3, 3]);
  // Retiré, ou sans aucune séance : pas de montagne. Les séances hors programme et de la routine n'y sont pas.
  d.slots["2026-11-24"].push({ ...moved, id: "libre", planId: null }, { ...moved, id: "routine", routineStep: "x" });
  assert.equal(L.climbOf(d, "2026-11-23")!.sessions.length, 12);
  assert.deepEqual(L.besideClimb(d.slots["2026-11-24"], c).map((s) => s.id), ["libre"]);
  assert.equal(L.climbOf({ ...d, slots: {} }, "2026-11-10"), null);
  assert.equal(L.climbOf({ ...d, imports: [{ ...d.imports[0], removed: true }] }, "2026-11-10"), null);
});

t("montagne : titre du jour, d'un jour de repos et au drapeau (lot 48a)", () => {
  const d = climbData(12);
  const at = (day: string) => L.climbHead(d, L.climbOf(d, day)!, day);
  assert.deepEqual([at("2026-11-10").start, at("2026-11-10").title], [true, "Push-A"]);
  assert.match(at("2026-11-10").sub, /^07:00, .+, 1 exercice$/);
  assert.deepEqual([at("2026-11-15").start, at("2026-11-15").title, at("2026-11-15").sub], [false, "Pull A", "Repos aujourd’hui. Demain 07:00"]);
  slotOf(d, "s0").done = true;
  assert.deepEqual([at("2026-11-22").title, at("2026-11-22").sub, at("2026-11-22").slot], ["1 sur 12", "Programme fini, séances tenues", null]);
  const c = L.climbOf(d, "2026-11-22")!;
  assert.equal(c.current, 12);
  assert.equal(L.climbSub(d, c.sessions[1]), "Mardi 10 novembre, échec");
});

t("montagne : séance hors programme, supprimée ou arrêtée, le jour même (lot 65a)", () => {
  const d = climbData(12);
  const rest = "2026-11-15"; // dimanche : rien au programme
  const free = { ...slotOf(d, "s0"), id: "libre", date: rest, title: "Séance libre", planId: null, start: "18:00" } as Slot;
  const head = (beside: Slot[], removed: Slot[] = []) => L.climbHead(d, L.climbOf(d, rest)!, rest, beside, removed);
  // Jamais « Repos aujourd'hui » s'il reste une séance à faire ; faite ou en échec, elle ne prend plus le titre.
  assert.deepEqual([head([free]).title, head([free]).start], ["Séance libre", true]);
  assert.match(head([{ ...free, done: true }]).sub, /^Repos aujourd’hui/);
  d.sessionFails = { [rest]: ["libre"] };
  assert.match(head([free]).sub, /^Repos aujourd’hui/);
  // Supprimée aujourd'hui : à remettre, sauf si la même est déjà là, si c'était une répétition ou si le programme est retiré.
  const day = "2026-11-10";
  const gone = { ...slotOf(d, "s1"), skipped: true } as Slot;
  d.slots[day] = [];
  d.skipped = { [day]: [gone, { ...gone, id: "encore" }, { ...gone, id: "rep", programId: "a", ruleId: "r" }, { ...gone, id: "hors", programId: "a", planId: null }] } as Data["skipped"];
  assert.deepEqual(L.removedToday(d, day).map((s) => s.id), ["s1"]);
  const back = L.climbHead(d, L.climbOf(d, day)!, day, [], L.removedToday(d, day));
  assert.deepEqual([back.title, back.back?.id, back.start, back.sub], ["Pas de séance", "s1", false, "Prochaine\u00a0: Pull A, demain 07:00"]);
  d.slots[day] = [{ ...gone, id: "neuf", skipped: false }];
  assert.deepEqual(L.removedToday(d, day), []);
  d.slots[day] = [];
  assert.deepEqual(L.removedToday({ ...d, imports: [{ ...d.imports[0], removed: true }] }, day), []);
  assert.deepEqual([L.inPlan(d, gone), L.inPlan(d, free), L.inPlan(d, { ...gone, routineStep: "x" })], [true, false, false]);
  // Arrêtée à 1 série sur 7 : dit au titre et dans le parcours, mais comptée faite.
  const s = slotOf(d, "s0");
  s.done = true;
  d.workouts = [{ id: "w", slotId: "s0", date: s.date, programId: "a", planId: "p", durationSec: 600, rpe: null, planned: [{ typeId: "t", sets: 4 }, { typeId: "u", sets: 3 }] }] as unknown as Data["workouts"];
  d.measures = { [s.date]: [{ id: "m", date: s.date, typeId: "t", value: 8, time: "07:10", slotId: "s0", load: null }] } as unknown as Data["measures"];
  assert.equal(L.stoppedLabel(d, s), "Arrêtée à 1 série sur 7");
  const c = L.climbOf(d, s.date)!;
  assert.deepEqual([c.sessions[0].state, L.climbSub(d, c.sessions[0])], ["faite", "Lundi 9 novembre, arrêtée à 1 série sur 7"]);
  assert.equal(L.climbHead(d, c, s.date).sub, "Arrêtée à 1 série sur 7.\nProchaine\u00a0: Pull A, mercredi 07:00"); // la prochaine, une seule fois : elle n'a plus sa ligne (lot 65b3)
  d.workouts[0].planned = [{ typeId: "t", sets: 1 }] as never;
  assert.equal(L.stoppedLabel(d, s), ""); // complète
});

t("montagne : jour de repos, la séance du soleil s'ouvre et ses exercices sont annoncés (lot 61)", () => {
  const d = climbData(12);
  const rest = (day: string) => L.climbRest(L.climbOf(d, day)!, day);
  assert.equal(rest("2026-11-15"), true); // repos, prochaine séance demain
  assert.equal(rest("2026-11-10"), false); // séance à faire
  slotOf(d, "s1").done = true;
  assert.equal(rest("2026-11-10"), false); // séance faite : le soleil reste sur elle
  slotOf(d, "s1").done = false;
  d.sessionFails = { "2026-11-10": ["s1"] };
  assert.equal(rest("2026-11-10"), false); // séance en échec
  d.sessionFails = {};
  assert.equal(rest("2026-11-22"), false); // programme fini
  // Jamais fait : le nombre seul ; déjà fait : ce qui est visé, allègement compris ; sans exercice : pas de ligne.
  const next = slotOf(d, "s6");
  assert.deepEqual(L.plannedExercises(d, next), { count: 1, hint: undefined });
  const first = slotOf(d, "s0");
  d.workouts = [{ id: "w", slotId: "s0", date: first.date, programId: "a", planId: "p", durationSec: 1800, rpe: null }];
  d.measures = { [first.date]: [{ id: "m", date: first.date, typeId: "t", value: 7, time: "07:10", slotId: "s0", load: null, seconds: null }] } as Data["measures"];
  assert.deepEqual(L.plannedExercises(d, next), { count: 1, hint: "Tractions, vise 4 × 8" });
  next.deload = true;
  assert.deepEqual(L.plannedExercises(d, next), { count: 1, hint: "Tractions, deload\u00a0: 3 × 8" });
  assert.equal(L.plannedExercises(d, { ...next, programId: null }), null);
});

t("montagne : points sur le sentier, doigt et semaines (lot 48a)", () => {
  for (const n of [1, 2, 24, 72]) {
    const xs = Array.from({ length: n }, (_, i) => L.climbPoint(i, n));
    for (let i = 1; i < n; i++) assert.ok(xs[i].x > xs[i - 1].x && xs[i].y < xs[i - 1].y + 0.01, "le sentier monte toujours");
    for (let i = 0; i < n; i++) assert.equal(L.nearestSpot(xs[i].x, L.climbSpots(n)), i);
    assert.equal(L.nearestSpot(-50, L.climbSpots(n)), 0);
    assert.equal(L.nearestSpot(900, L.climbSpots(n)), n - 1);
    assert.deepEqual([Math.round(L.climbPoint(n, n).x), Math.round(L.climbPoint(n, n).y)], [322, 138]); // le drapeau
  }
  const d = climbData(24);
  slotOf(d, "s0").done = true;
  const c = L.climbOf(d, "2026-11-10")!;
  assert.equal(L.climbDots(c).length, 24);
  assert.deepEqual(L.climbLabels(c).map((l) => [l.week, l.now]), [[1, true], [2, false], [3, false], [4, false]]);
  // Plus de 30 séances : un point par semaine, rouge dès un échec ; « les autres Pull A » s'ajoutent aux points.
  const long = climbData(72);
  for (let i = 0; i < 6; i++) slotOf(long, `s${i}`).done = true;
  const cl = L.climbOf(long, "2026-11-25")!;
  assert.deepEqual(L.climbDots(cl).map((x) => x.state), ["faite", "echec", "echec", ...Array(9).fill("avenir")]);
  assert.equal(L.climbDots(cl, cl.sessions[0].type).length, 12 + 36);
  const labels = L.climbLabels(cl);
  assert.ok(labels.length <= 7 && labels.every((l, i) => !i || l.x - labels[i - 1].x >= 30));
});

t("montagne : même type de séance, variantes et deload compris (lot 48a)", () => {
  const d = climbData(24);
  slotOf(d, "s18").programId = "ad";
  const c = L.climbOf(d, "2026-11-25")!;
  const pull = c.sessions.filter((s) => s.type === c.sessions[0].type).map((s) => s.slot.id);
  assert.deepEqual(pull, Array.from({ length: 12 }, (_, i) => `s${i * 2}`));
});

t("montagne : cause et décision d'un échec, dernière fois et visé (lot 48a)", () => {
  const d = climbData(24);
  const s = slotOf(d, "s3");
  assert.deepEqual(L.failNotes(d, s), { causes: null, decision: null });
  d.causes = [{ id: "f", name: "fatigue", position: 0, settledOn: null }, { id: "g", name: "téléphone", position: 1, settledOn: "2026-11-20" }];
  d.failCauses = { [s.date]: { s3: ["g", "f"] } };
  d.journal = { [s.date]: { date: s.date, mood: 1, energy: 1, text: " Couché avant 23 h " } };
  assert.deepEqual(L.failNotes(d, s), { causes: "fatigue, téléphone", decision: "Couché avant 23 h" });
  const next = slotOf(d, "s4");
  assert.equal(L.nextAim(d, next), null); // jamais fait
  const first = slotOf(d, "s0");
  d.workouts = [{ id: "w", slotId: "s0", date: first.date, programId: "a", planId: "p", durationSec: 1800, rpe: null }];
  d.measures = { [first.date]: Array.from({ length: 4 }, (_, i) => ({ id: `m${i}`, date: first.date, typeId: "t", value: 7, time: "07:10", slotId: "s0", load: 10, seconds: null })) } as Data["measures"];
  assert.deepEqual(L.nextAim(d, next), { typeId: "t", name: "Tractions", last: "4 × 7 à 10 kg", aim: "vise 4 × 8" });
  d.programs.forEach((p) => (p.exercises[0].load = 10));
  assert.equal(L.nextAim(d, next)!.aim, "vise 4 × 8"); // même charge : dite une fois
  d.programs.forEach((p) => (p.exercises[0].load = 12.5));
  assert.equal(L.nextAim(d, next)!.aim, "vise 4 × 8 à 12,5 kg");
  // Semaine deload : l'allègement est dit, sinon « 3 × 8 » se lit comme un recul (lot 48d).
  next.deload = true;
  assert.equal(L.nextAim(d, next)!.aim, "deload\u00a0: 3 × 8 à 12,5 kg");
  // « 110 kg » ne se confond pas avec « 10 kg ».
  next.deload = false;
  d.programs.forEach((p) => (p.exercises[0].load = 10));
  Object.values(d.measures).flat().forEach((m) => (m.load = 110));
  assert.equal(L.nextAim(d, next)!.aim, "vise 4 × 8 à 10 kg");
  assert.deepEqual(["2026-11-25", "2026-11-26", "2026-11-24", "2026-11-21", "2026-12-12"].map((k) => L.dayWord(k, "2026-11-25")), ["aujourd’hui", "demain", "hier", "samedi", "le 12 déc."]);
});

// ——— Lot 48c : bilan d'un programme fini ———
t("bilan : apparition, 7 jours, séance déplacée et programme suivant (lot 48c)", () => {
  const d = climbData(12); // dernière séance le samedi 21 nov.
  const shown = (day: string) => {
    const c = L.climbOf(d, day);
    return c && (L.climbFinished(c) ? "bilan" : "en cours");
  };
  assert.deepEqual(["2026-11-21", "2026-11-22", "2026-11-28", "2026-11-29"].map(shown), ["en cours", "bilan", "bilan", null]);
  // Dès la dernière séance, faite ou en échec, sans attendre la date de fin.
  const last = slotOf(d, "s11");
  d.sessionFails = { "2026-11-21": ["s11"] };
  assert.equal(shown("2026-11-21"), "bilan");
  d.sessionFails = {};
  last.done = true;
  assert.equal(shown("2026-11-21"), "bilan");
  assert.equal(L.heldLabel(L.climbOf(d, "2026-11-21")!), "1 sur 12");
  assert.equal(L.climbHead(d, L.climbOf(d, "2026-11-21")!, "2026-11-21").start, false);
  // Un échec déplacé à une date à venir remet le programme en cours, même après la fin.
  const moved = slotOf(d, "s10");
  d.slots["2026-11-20"] = [];
  d.slots["2026-11-26"] = [{ ...moved, date: "2026-11-26" }];
  assert.deepEqual(["2026-11-24", "2026-11-27"].map(shown), ["en cours", "bilan"]);
  d.slots["2026-11-26"] = [];
  d.slots["2026-11-20"] = [moved];
  // Le programme suivant remplace le bilan le jour où il commence, pas avant ; le bilan reste calculable (Programmes).
  d.imports.push({ id: "q", name: "Suite", weeks: 1, start: "2026-11-23" });
  d.slots["2026-11-25"] = [{ ...moved, id: "q0", planId: "q", date: "2026-11-25" }];
  assert.deepEqual(["2026-11-22", "2026-11-23", "2026-11-27"].map((day) => L.climbOf(d, day)!.plan.id), ["p", "q", "q"]);
  assert.ok(L.climbFinished(L.planClimb(d, d.imports[0], "2027-02-01")!));
  // Le drapeau est une place de plus pour le doigt.
  assert.deepEqual(L.climbSpots(12, true).at(-1), L.climbPoint(12, 12));
  assert.equal(L.climbSpots(12).length, 12);
});

t("bilan : échecs, causes et progression (lot 48c)", () => {
  const d = climbData(12);
  d.measureTypes = [["t", "Tractions"], ["c", "Couché"], ["f", "Fentes"], ["s", "Squat"], ["m", "Mixte"], ["u", "Une fois"], ["g", "Gainage"]].map(([id, name]) => ({ id, name, unit: "", kind: "nombre" })) as Data["measureTypes"];
  d.programs[0].exercises = d.measureTypes.map((x) => ({ id: x.id, name: x.name, kind: x.id === "g" ? "duree" : "reps", sets: 4, target: 8, restSec: 90, measureTypeId: x.id, load: null })) as never;
  const done = (id: string, sets: Record<string, [number, number, number?]>) => {
    const s = slotOf(d, id);
    s.done = true;
    d.workouts.push({ id: `w${id}`, slotId: id, date: s.date, programId: s.programId!, planId: "p", durationSec: 1800, rpe: null });
    d.measures[s.date] = Object.entries(sets).flatMap(([typeId, [n, value, load]]) =>
      Array.from({ length: n }, (_, i) => ({ id: `${id}${typeId}${i}`, date: s.date, typeId, value, time: "07:10", slotId: id, load: load ?? null, seconds: null }))) as Data["measures"][string];
  };
  const review = () => L.planReview(d, L.climbOf(d, "2026-11-22")!);
  assert.deepEqual([review().fails.length, review().causes, review().exercises, review().best], [12, "pas\u00a0notée\u00a012", [], null]); // rien de fait

  done("s0", { t: [4, 5], c: [4, 5, 40], f: [3, 12], s: [4, 8, 60], m: [4, 8, 40], u: [3, 10], g: [3, 45] });
  done("s6", { t: [4, 8], c: [4, 5, 50], f: [3, 10], s: [4, 8, 60], m: [4, 6, 45], g: [3, 50] });
  // Dernière semaine en deload : une série de moins n'est pas une baisse, et une seule fois hors deload n'est pas comparé.
  slotOf(d, "s8").deload = true;
  done("s8", { t: [3, 8], c: [3, 5, 50], s: [3, 8, 60], u: [2, 10] });
  const r = review();
  const of = (name: string) => r.exercises.find((e) => e.name === name)!;
  assert.deepEqual([of("Tractions").line, of("Tractions").trend], ["4 × 5 → 4 × 8", 1]);
  assert.equal(of("Couché").line, "4 × 5 à 40 kg → 4 × 5 à 50 kg");
  assert.equal(r.best!.name, "Tractions"); // +60 % de répétitions, contre +25 % de kilos et +11 % de durée
  assert.deepEqual([r.up, r.compared, r.stable, r.down], [3, 6, ["Squat"], ["Fentes"]]);
  assert.deepEqual([of("Mixte").trend, of("Mixte").stable, L.reviewHint(of("Mixte"))], [0, false, undefined]); // +5 kg, −2 rép. : montré sans conclure
  assert.deepEqual(["Squat", "Fentes", "Une fois", "Tractions"].map((n) => L.reviewHint(of(n))), ["Sans progrès", "En baisse", "Fait une seule fois", undefined]);
  assert.deepEqual([of("Une fois").line, r.exercises.at(-1)!.name], ["3 × 10", "Une fois"]);
  // Ancien modèle « deload » en double : exclu aussi.
  slotOf(d, "s8").deload = false;
  slotOf(d, "s8").programId = "ad";
  assert.equal(review().exercises.find((e) => e.name === "Tractions")!.line, "4 × 5 → 4 × 8");

  // Causes comptées de la plus fréquente à la moins fréquente ; un échec peut en avoir deux.
  d.causes = ["fatigue", "flemme", "travail", "météo", "genou"].map((name, position) => ({ id: name, name, position, settledOn: null }));
  const cause = (id: string, ...ids: string[]) => ((d.failCauses[slotOf(d, id).date] ??= {})[id] = ids);
  cause("s1", "flemme");
  cause("s2", "fatigue", "flemme");
  assert.equal(review().causes, "flemme\u00a02, fatigue\u00a01, pas\u00a0notée\u00a07"); // insécables : jamais « fatigue / 1 » en fin de ligne (lot 57e2)
  cause("s3", "flemme", "fatigue", "travail", "météo", "genou");
  assert.equal(review().causes, "flemme\u00a03, fatigue\u00a02, travail\u00a01, 2\u00a0autres, pas\u00a0notée\u00a06");
  assert.deepEqual([review().fails[0], review().fails[8]].map((s) => L.failCause(d, s)), ["flemme", "pas notée"]);
  assert.deepEqual([L.someNames(["A"]), L.someNames(["A", "B"]), L.someNames(["A", "B", "C"]), L.someNames(["A", "B", "C", "D"])], ["A", "A, B", "A, B et 1\u00a0autre", "A, B et 2\u00a0autres"]);
});

console.log(`${passed} groupes au total (avec lot 45b1)`);

console.log(`${passed} groupes au total (avec lot 47)`);

// ——— Lot 49 : accueil de l'Analyse ———
t("lot 49 : relief de l'humeur (moyenne sur 3 jours, trous reliés, longue période réduite)", () => {
  const d = empty();
  const note = (k: string, mood: number) => (d.journal[k] = { mood, energy: null, text: "" } as never);
  assert.deepEqual(L.moodRelief(d, "2026-11-01", "2026-11-30"), []);
  note("2026-11-05", 4);
  assert.deepEqual(L.moodRelief(d, "2026-11-01", "2026-11-30"), []); // un seul soir : pas de relief
  note("2026-11-06", 1);
  note("2026-11-07", 1);
  assert.deepEqual(L.moodRelief(d, "2026-11-01", "2026-11-30"), [2.5, 2, 1]); // du premier au dernier soir noté
  note("2026-11-13", 4); // 8 au 12 pas notés : pente entre 1 et 4, jamais un creux
  const r = L.moodRelief(d, "2026-11-01", "2026-11-30");
  assert.equal(r.length, 9);
  assert.deepEqual(r.slice(2), [1, 1, 1.75, 2.5, 3.25, 4, 4]);
  assert.deepEqual([0, 0.5, 1].map((x) => L.reliefAt([0, 4], x)), [0, 2, 4]);
  assert.equal(L.reliefAt(r, 1), 4);
  for (const k of L.range("2025-01-01", "2026-11-30")) note(k, 3);
  const long = L.moodRelief(d, "2025-01-01", "2026-11-30");
  assert.equal(long.length, L.RELIEF_POINTS);
  assert.ok(long.every((v) => v === 3));
});

t("lot 49 : titre du ciel (nuit, séance, habitude, étiquette, pas assez de soirs, rien de net)", () => {
  const f = (key: string, label: string, delta: number) => L.heaviest([{ key, label, delta, days: [] }], 30);
  assert.deepEqual(f("short-night", "Nuit de moins de 6 h", -1.2), { title: "Nuits courtes", line: "Humeur −1,2 après moins de 6 h" });
  assert.deepEqual(f("sport", "Séance faite", 0.8), { title: "Séances", line: "Humeur +0,8 les jours de séance" });
  assert.deepEqual(f("habit:h", "Lecture", 0.5), { title: "Lecture", line: "Humeur +0,5 les jours où c’est fait" });
  assert.deepEqual(f("tag:mal-de-tête", "#mal-de-tête", -2), { title: "#mal-de-tête", line: "Humeur −2,0 les jours avec cette étiquette" });
  assert.equal(L.heaviest([], 20).title, "Trop peu de soirs notés");
  assert.equal(f("tag:x", "#x", 0.1).title, "Rien de marquant");
  assert.equal(f("tag:x", "#x", -0.2).title, "#x");
  assert.equal(L.heaviest([], 21).title, "Rien de marquant");
});

t("lot 49 : lignes de l'Analyse (chiffre clé, pas noté distinct d'un zéro ou d'un échec)", () => {
  const today = "2026-11-25";
  const d = empty();
  const values = () => {
    const x = L.analysisLines(d, "30", today);
    return [x.habits.value, x.sport.value, x.sleep.value, x.mood.value];
  };
  assert.deepEqual(values(), ["aucune suivie", "aucune séance", "pas noté", "pas notée"]);
  const habit = (id: string) => d.habits.push({ id, name: id, perWeek: 5, createdOn: "2026-11-01" } as never);
  habit("lire");
  habit("nfp");
  assert.equal(values()[0], "pas notées");
  d.checks["2026-11-20"] = ["lire"];
  let x = L.analysisLines(d, "30", today).habits;
  assert.deepEqual([x.value, x.bad, x.focus?.habit.id], ["aucun échec noté", false, "lire"]);
  d.causes = ["a", "b", "c", "e"].map((id, position) => ({ id, name: id, position, settledOn: null })) as never;
  d.fails["2026-11-21"] = ["nfp"];
  d.failCauses["2026-11-21"] = { nfp: ["a", "b", "c", "e"] };
  x = L.analysisLines(d, "30", today).habits;
  assert.deepEqual([x.value, x.bad, x.focus?.habit.id, x.causes.length], ["1 échec", true, "nfp", 3]);
  d.fails["2026-11-22"] = ["nfp", "lire"];
  assert.equal(values()[0], "3 échecs");
  d.journal["2026-11-20"] = { mood: 3, energy: null, text: "" } as never;
  assert.equal(values()[3], "aucun jour difficile");
  d.journal["2026-11-21"] = { mood: 0, energy: null, text: "" } as never;
  const mood = L.analysisLines(d, "30", today).mood;
  assert.deepEqual([mood.value, mood.facts[0]], ["1 jour difficile", "Le dernier : sam. 21."]);
  d.sleep["2026-11-20"] = { bed: "00:00", wake: "05:30", awakenings: null, quality: null } as never;
  const sleep = L.analysisLines(d, "30", today).sleep;
  assert.deepEqual([sleep.value, sleep.facts], ["5 h 30 par nuit", ["1 nuit de moins de 6 h."]]); // pas assez de soirs : aucune comparaison
});

// ——— Lot 48b : sans programme, les 30 derniers jours en relief ———
const freeData = (days: string[], title = "Pull B") => {
  const d = empty();
  const ex = { id: "e", name: "Tractions", kind: "reps" as const, sets: 4, target: 8, restSec: 90, measureTypeId: "t", load: null };
  d.programs = [
    { id: "b", name: "Pull B", exercises: [ex] },
    { id: "l", name: "Séance libre", exercises: [ex], sourceId: "l" },
    { id: "vide", name: "Vide", exercises: [] },
  ] as Data["programs"];
  days.forEach((date, i) => (d.slots[date] ??= []).push({ id: `s${i}`, date, start: `${String(7 + i).padStart(2, "0")}:00`, end: "", title, habitId: null, ruleId: null, done: true, kind: "seance", programId: "b" } as Slot));
  return d;
};

t("relief : séances faites des 30 derniers jours, plus haut quand elles sont rapprochées (lot 48b)", () => {
  const d = freeData(["2026-10-26", "2026-10-27", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-25"]);
  d.slots["2026-11-13"] = [{ ...slotOf(d, "s2"), id: "pas-faite", date: "2026-11-13", done: false }];
  d.slots["2026-11-14"] = [{ ...slotOf(d, "s2"), id: "routine", date: "2026-11-14", routineStep: "session-b" }];
  const r = L.sessionRelief(d, "2026-11-25");
  assert.deepEqual(r.sessions.map((s) => s.slot.id), ["s1", "s2", "s3", "s4", "s5"]); // le 26 oct. est sorti des 30 jours
  assert.equal(r.spots.length, 6); // et la place d'aujourd'hui
  assert.ok(r.spots[2].y < r.spots[0].y - 20, "trois jours de suite plus haut qu'une séance seule");
  for (let i = 1; i < 6; i++) assert.ok(r.spots[i].x > r.spots[i - 1].x);
  assert.ok(r.spots[5].x - r.spots[4].x >= 16, "la séance d'aujourd'hui ne se cache pas sous le soleil");
  r.spots.forEach((p, i) => assert.equal(L.nearestSpot(p.x, r.spots), i));
  assert.equal(L.reliefCount(5), "5 séances en 30 jours");
  assert.equal(L.reliefCount(1), "1 séance en 30 jours");
  // Aucune séance : une plaine, le soleil à aujourd'hui.
  const none = L.sessionRelief(empty(), "2026-11-25");
  assert.equal(none.spots.length, 1);
  assert.equal(none.ground(100), none.spots[0].y);
  assert.equal(L.reliefCount(0), "aucune séance en 30 jours");
});

t("relief : plusieurs séances par jour restent séparées et sous le titre (lot 48b)", () => {
  const days = L.range("2026-10-27", "2026-11-25").flatMap((k) => [k, k, k]);
  const r = L.sessionRelief(freeData(days), "2026-11-25");
  assert.equal(r.sessions.length, 90);
  for (let i = 1; i < r.spots.length; i++) assert.ok(r.spots[i].x - r.spots[i - 1].x > 2);
  for (let x = 0; x <= 400; x += 5) assert.ok(r.ground(x) > 145 && r.ground(x) <= 262);
});

t("lot 57e2 : mes séances, hors programme, nom déjà pris, et l'autre programme quand deux se chevauchent", () => {
  const today = "2026-11-25";
  const d = freeData(["2026-11-21"]);
  d.imports = [{ id: "force", name: "Force", weeks: 4, start: "2026-11-02" }, { id: "cardio", name: "Cardio", weeks: 4, start: "2026-11-16" }, { id: "ete", name: "Été", weeks: 4, start: "2026-06-01" }, { id: "parti", name: "Parti", weeks: 4, start: "2026-11-02", removed: true }] as Data["imports"];
  const ex = d.programs[0].exercises[0];
  const p = (id: string, x: object) => ({ id, name: id, exercises: [ex, ex], ...x });
  d.programs.push(...([p("Haut-du-corps léger", {}), p("du programme", { planId: "force" }), p("programme retiré", { planId: "parti" }), p("masquée", { archived: true })] as Data["programs"]));
  assert.deepEqual(L.ownSessions(d).map((x) => x.program.name), ["Haut-du-corps léger", "programme retiré", "Pull B", "Vide"]);
  assert.equal(L.ownSessions(d)[2].line, "Tractions, 4 × 8");
  assert.match(L.ownSessions(d)[0].line, /^2 exercices, environ \d+ min$/);
  assert.ok(L.ownNameTaken(d, " HAUT-DU-CORPS LÉGER ") && L.ownNameTaken(d, "pull b"));
  assert.ok(!L.ownNameTaken(d, "pull b", "b"), "la séance elle-même garde son nom");
  assert.ok(!L.ownNameTaken(d, "masquée") && !L.ownNameTaken(d, "du programme"));
  const slot = (id: string, date: string, planId: string) => (d.slots[date] ??= []).push({ ...slotOf(d, "s0"), id, date, planId, done: false });
  slot("f", "2026-11-27", "force");
  slot("c", "2026-11-28", "cardio");
  slot("e", "2026-06-03", "ete");
  assert.deepEqual([L.otherPlans(d, "force", today).map((x) => x.id), L.otherPlans(d, "cardio", today).map((x) => x.id)], [["cardio"], ["force"]]);
});

t("sans programme : titre, séance prévue aujourd'hui, programme à venir (lot 48b)", () => {
  const today = "2026-11-25";
  const d = freeData(["2026-11-21"]);
  assert.deepEqual(L.freeHead(d, today), { title: "Séance libre", sub: "Aucun programme en cours", slot: null, start: false });
  d.imports = [{ id: "p", name: "Force", weeks: 4, start: "2026-11-30" }] as Data["imports"];
  assert.equal(L.freeHead(d, today).sub, "Ton programme commence lundi");
  assert.equal(L.comingPlan(d, "2026-11-30"), undefined);
  const plan = (id: string, x: Partial<Slot> = {}) => ({ ...slotOf(d, "s0"), id, date: today, start: "18:00", title: id, done: false, ...x });
  d.slots[today] = [plan("sans-modele", { start: "07:00", programId: null }), plan("Push"), plan("Jambes", { start: "19:00" })];
  assert.equal(L.freeHead(d, today).title, "Push"); // un bloc sans exercices n'a rien à commencer
  assert.equal(L.freeHead(d, today).start, true);
  d.measures[today] = [{ id: "m", date: today, typeId: "t", value: 8, time: "19:05", slotId: "Jambes" }] as never;
  assert.equal(L.freeHead(d, today).title, "Jambes"); // déjà commencée : elle passe devant
  d.sessionFails[today] = ["Push", "Jambes"];
  assert.equal(L.freeHead(d, today).title, "Séance libre");
  d.sessionFails[today] = [];
  d.slots[today].forEach((s) => (s.done = true));
  assert.equal(L.freeHead(d, today).title, "Séance libre");
});

t("refaire : la dernière séance faite qui a des exercices ; une séance libre garde son titre comme type (lot 48b)", () => {
  const d = freeData(["2026-11-20", "2026-11-21"]);
  assert.equal(L.lastToRedo(d)?.id, "s1");
  d.slots["2026-11-22"] = [{ ...slotOf(d, "s0"), id: "vide", date: "2026-11-22", programId: "vide" }, { ...slotOf(d, "s0"), id: "sans", date: "2026-11-22", programId: null }];
  assert.equal(L.lastToRedo(d)?.id, "s1");
  assert.equal(L.lastToRedo(empty()), undefined);
  const s = slotOf(d, "s1");
  assert.equal(L.sessionType(d, { ...s, programId: "l", title: "Pull B" }), L.sessionType(d, s));
  assert.notEqual(L.sessionType(d, { ...s, programId: "l", title: "Séance libre" }), L.sessionType(d, s));
});
console.log(`${passed} groupes au total (avec lot 48b)`);
console.log(`${passed} groupes au total (avec lot 49)`);

// ——— Lot 50 : onglet Journal ———
t("lot 50 : ciel des 30 soirs, jours vides de la liste, habitudes tenues", () => {
  const today = "2027-01-10"; // les 30 jours passent d'une année à l'autre
  const d = empty();
  assert.deepEqual(L.withEmptyDays([], today), []);
  assert.equal(L.skyEvenings(d, today).filter((e) => e.written).length, 0);
  d.journal["2026-12-11"] = evening("2026-12-11", 0, null);
  d.journal["2027-01-08"] = evening("2027-01-08", null, null, "Note seule");
  d.journal["2027-01-09"] = evening("2027-01-09", null, null, "  "); // note effacée : pas écrit
  let sky = L.skyEvenings(d, today);
  // Ce soir pas encore écrit : il n'est pas compté comme oublié.
  assert.deepEqual([sky.length, sky[0].day, sky[29].day], [30, "2026-12-11", "2027-01-09"]);
  assert.deepEqual(sky.filter((e) => e.written), [
    { day: "2026-12-11", written: true, mood: 0 },
    { day: "2027-01-08", written: true, mood: null },
  ]);
  assert.deepEqual(L.withEmptyDays(["2027-01-08", "2027-01-06"], today), ["2027-01-09", "2027-01-08", "2027-01-07", "2027-01-06"]);
  assert.deepEqual(L.withEmptyDays([today, "2027-01-08"], today), [today, "2027-01-09", "2027-01-08"]);
  assert.deepEqual(L.withEmptyDays([today], today), [today]);
  d.journal[today] = evening(today, 4, null);
  sky = L.skyEvenings(d, today);
  assert.deepEqual([sky.length, sky[0].day, sky[29]], [30, "2026-12-12", { day: today, written: true, mood: 4 }]);

  const habit = (id: string, archived = false) => ({ id, name: id, perWeek: 7, archived, createdOn: "2026-12-01" });
  d.habits = [habit("a"), habit("b"), habit("vieille", true)] as never;
  assert.equal(L.habitsKept(d, today), null); // rien de noté : ni tenu, ni échec
  d.checks[today] = ["vieille"];
  assert.equal(L.habitsKept(d, today), null);
  d.fails[today] = ["b"];
  assert.equal(L.habitsKept(d, today), "0 sur 2");
  d.checks[today] = ["a", "vieille"];
  assert.equal(L.habitsKept(d, today), "1 sur 2");
});
console.log(`${passed} groupes au total (avec lot 50)`);
t("lot 45c : le matin est passé dès que la Journée commence, ou le lendemain", () => {
  const d = empty();
  d.rules = [];
  d.slots["2026-11-25"] = [{ id: "w", date: "2026-11-25", start: "09:00", end: "17:00", title: "Travail", habitId: null, ruleId: null, done: false, kind: "travail" }];
  const over = (day: string, now: string) => L.isMorningOver(d, day, "2026-11-25", now);
  assert.deepEqual([over("2026-11-25", "07:00"), over("2026-11-25", "09:30"), over("2026-11-24", "07:00"), over("2026-11-26", "12:00")], [false, true, true, false]);
});

t("lot 45c : rappel du matin répété, accord des mois", () => {
  const m = { ...L.DEFAULT_MORNING, enabled: true };
  assert.equal(L.morningMessage(empty(), "2026-11-23", m).title, "Routine du matin. Commence maintenant.");
  assert.equal(L.morningMessage(empty(), "2026-11-23", m, true).title, "Routine du matin pas finie. Fais-la maintenant.");
});
console.log(`${passed} groupes au total (avec lot 45c)`);
t("lot 52 : « Ce soir », « Demain », copie d'une activité déjà passée", () => {
  const today = "2026-11-25";
  const slot = (p: object = {}) => ({ id: "s", date: today, start: "14:00", end: "14:45", title: "Bloc", habitId: null, ruleId: null, done: false, ...p }) as L.Slot;
  assert.deepEqual(["08:00", "19:00", "19:01", "20:00", "20:30", "21:00", "21:01"].map(L.tonightTime), ["19:00", "19:00", "20:00", "20:00", "21:00", "21:00", null]);
  // Ce soir : même durée, jamais au-delà de minuit ; une tâche sans heure prend une heure.
  assert.deepEqual(L.moveTarget(slot(), "soir", today, "10:00"), { date: today, start: "19:00", end: "19:45", untimed: false });
  assert.deepEqual(L.moveTarget(slot({ start: "", end: "", untimed: true }), "soir", today, "10:00"), { date: today, start: "19:00", end: "20:00", untimed: false });
  assert.equal(L.moveTarget(slot({ start: "09:00", end: "17:00" }), "soir", today, "20:30")!.end, "23:59");
  assert.equal(L.moveTarget(slot({ start: "23:30", end: "00:15" }), "soir", today, "10:00")!.end, "19:45");
  // Demain : même heure, et sans heure si elle n'en avait pas. « Demain » part d'aujourd'hui, même vu un autre jour.
  assert.deepEqual(L.moveTarget(slot(), "demain", today, "22:00"), { date: "2026-11-26", start: "14:00", end: "14:45", untimed: false });
  assert.deepEqual(L.moveTarget(slot({ start: "", end: "", untimed: true }), "demain", today, "10:00"), { date: "2026-11-26", start: "", end: "", untimed: true });
  assert.equal(L.moveTarget(slot({ date: "2026-11-20" }), "demain", today, "10:00")!.date, "2026-11-26");
  // Pas proposé : soirée trop avancée, déjà à cette place, activité faite.
  assert.equal(L.moveTarget(slot(), "soir", today, "21:01"), null);
  assert.equal(L.moveTarget(slot({ start: "19:00", end: "20:00" }), "soir", today, "10:00"), null);
  assert.equal(L.moveTarget(slot({ date: "2026-11-26" }), "demain", today, "10:00"), null);
  assert.equal(L.moveTarget(slot({ done: true }), "demain", today, "10:00"), null);
  // Copie dès que l'heure de fin est passée, comme « pas fait » ; échec noté ou séries notées aussi.
  const d = empty();
  assert.deepEqual(["14:30", "14:44", "14:45", "18:00"].map((now) => L.movesAsCopy(d, slot(), today, now)), [false, false, true, true]);
  assert.equal(L.movesAsCopy(d, slot({ date: "2026-11-24", start: "", end: "", untimed: true }), today, "08:00"), true);
  assert.equal(L.movesAsCopy(d, slot({ start: "", end: "", untimed: true }), today, "23:00"), false);
  assert.equal(L.movesAsCopy({ ...d, sessionFails: { [today]: ["s"] } }, slot(), today, "08:00"), true);
  assert.equal(L.movesAsCopy({ ...d, workouts: [{ slotId: "s" } as never] }, slot(), today, "08:00"), true);
  assert.deepEqual(L.copyMoment(slot({ date: "2026-11-20" }), today, "10:20"), { date: today, start: "11:00", end: "11:45", untimed: false });
});
t("lot 52 : « Faire maintenant » pour une séance ratée d'un jour passé seulement", () => {
  const today = "2026-11-25";
  const s = (p: object = {}) => ({ id: "s", date: "2026-11-24", start: "18:00", end: "19:00", title: "Pull A", habitId: null, ruleId: null, done: false, kind: "seance", programId: "p", ...p }) as L.Slot;
  assert.equal(L.canCatchUp(empty(), s(), today), true);
  assert.equal(L.canCatchUp({ ...empty(), sessionFails: { "2026-11-24": ["s"] } }, s(), today), true); // échec noté le soir
  assert.deepEqual([{ done: true }, { date: today }, { date: "2026-11-26" }, { programId: null }, { kind: "tache" }].map((p) => L.canCatchUp(empty(), s(p), today)), [false, false, false, false, false]);
  assert.equal(L.canCatchUp({ ...empty(), workouts: [{ slotId: "s", durationSec: 1800 } as never] }, s(), today), false);
});
t("lot 55a : jours au choix écrits en clair dans la fiche", () => {
  assert.deepEqual(
    [["once", [1]], ["weekdays", []], ["custom", [3, 1]], ["custom", [0]], ["custom", [1, 2, 3, 4, 5, 6]], ["custom", [0, 1, 3, 4, 5]], ["custom", [0, 1, 2, 3, 4, 5, 6]], ["custom", []]].map(([r, d]) => L.repeatRowLabel(r as never, d as number[])),
    ["Jamais", "Jours de semaine", "Lun, Mer", "Dim", "Sauf Dim", "Sauf Mar, Sam", "Chaque jour", "Jours au choix"],
  );
});
t("lot 54a : tâche faite du texte sélectionné", () => {
  const text = "Jambes lourdes, il faut appeler le garage à 14 h.\n\n  Écrire à\n  Léa demain";
  const pick = (part: string) => L.selectedTask(text, text.indexOf(part), text.indexOf(part) + part.length);
  assert.equal(pick("appeler le garage à 14 h"), "Appeler le garage à 14 h"); // majuscule ; aucune heure reconnue
  assert.equal(pick(" garage "), "Garage"); // espaces pris avec le mot
  assert.equal(pick("Écrire à\n  Léa"), "Écrire à Léa"); // plusieurs lignes : une tâche
  assert.equal(L.selectedTask("écrire", 0, 6), "Écrire");
  assert.equal(L.selectedTask(text, 6, 0), "Jambes"); // sélection à l'envers
  assert.equal(L.selectedTask(text, 0, 0), ""); // curseur seul
  assert.equal(pick("\n\n"), ""); // rien que des retours à la ligne
  assert.equal(L.selectedTask("Court", 40, 60), ""); // texte raccourci avant que la sélection suive
  assert.equal(L.selectedTask("", 0, 0), "");
});
t("lot 54a : mots, heure de la première frappe, étiquettes à part et lues partout", () => {
  assert.deepEqual(["", "  ", "Mal", "L’eau : 2 verres ?"].map(L.wordLabel), ["0 mot", "0 mot", "1 mot", "3 mots"]);
  assert.equal(L.wordCount(Array.from({ length: 800 }, (_, i) => `mot${i}`).join("\n")), 800);
  assert.deepEqual(L.prepareText("Bien dormi", "", "07:40"), { prepare: "Bien dormi", "prepare.at": "07:40" });
  assert.deepEqual(L.prepareText("Bien dormi. Suite", "07:40", "09:00")["prepare.at"], "07:40");
  assert.deepEqual(L.prepareText(" \n", "07:40", "09:00"), { prepare: "", "prepare.at": "" });
  const day = "2026-11-25";
  const d = empty();
  d.morning[day] = { date: day, mood: null, energy: null, note: "", priorityKept: null, answers: { ...L.prepareText("Jambes lourdes ce matin", "", "07:40"), ...L.prepareTags(["mal-de-tête", "rêve"]) } };
  assert.deepEqual(L.preparedOf(d, day), { text: "Jambes lourdes ce matin", tags: ["mal-de-tête", "rêve"], at: "07:40" });
  assert.deepEqual(L.dayTags(d, day), ["mal-de-tête", "rêve"]);
  assert.deepEqual(L.topTags(d, day, 2).sort(), ["mal-de-tête", "rêve"]);
  assert.equal(L.answerLabel("prepare", []), "Prépare ta journée");
  const labels = { prepare: "Prépare ta journée" };
  assert.deepEqual(L.journalDays(d, day, "lourdes", { kind: "all" }, labels), [day]); // par un mot
  for (const q of ["#Mal-de-tete", "#rêve"]) assert.deepEqual(L.journalDays(d, day, q, { kind: "all" }), [day]); // par une étiquette
  assert.deepEqual(L.journalDays(d, day, "", { kind: "tag", tag: "rêve" }), [day]);
  assert.deepEqual(L.search(d, "07:40"), []); // l'heure n'est pas une réponse
});
t("lot 54a : quand le ciel propose « Prépare ta journée »", () => {
  const day = "2026-11-25";
  const slot = (start: string, end: string, p: object = {}) => ({ id: start, date: day, start, end, title: `Bloc ${start}`, habitId: null, ruleId: null, done: false, ...p }) as L.Slot;
  const steps = (...done: boolean[]) => done.map((x, i) => ({ key: `s${i}`, kind: i ? "habit" : "checkin", label: `Étape ${i}`, done: x }) as L.MorningItem);
  const hero = (now: string, routine: L.MorningItem[], o: { slots?: L.Slot[]; prepare?: boolean; checkIn?: boolean } = {}) => {
    const d = { ...empty(), slots: { [day]: o.slots ?? [slot("10:00", "11:00")] } };
    const moments = L.dayMoments(d, { day, today: day, now, wake: "07:00", checkInDone: o.checkIn ?? routine[0]?.done ?? false, checkInInRoutine: routine.length > 0, journalDone: false });
    const h = L.dayHero(d, moments, { day, today: day, now, routine, routineCurrent: L.isRoutineCurrent(d, { day, today: day, now, items: routine, journalDone: false }), prepare: o.prepare ?? true });
    return `${h.sub} / ${h.title}`;
  };
  const go = "Routine faite / Prépare ta journée";
  assert.equal(hero("07:30", steps(true, true)), go);
  assert.equal(hero("09:55", steps(true, true)), go); // l'activité suivante n'a pas commencé
  assert.equal(hero("10:05", steps(true, true)), "Jusqu’à 11:00 / Bloc 10:00"); // une activité en cours garde le ciel
  assert.equal(hero("11:05", steps(true, true)), go); // même avec une activité pas faite
  assert.equal(hero("18:30", steps(true, true)), "Pas fait. Journal à 21:00 / Bloc 10:00"); // plus le soir
  assert.notEqual(hero("07:30", steps(true, true), { prepare: false }), go); // plus après « C'est parti »
  assert.equal(hero("07:30", steps(true, false)), "Routine du matin, 1 sur 2 / Étape 1"); // la routine d'abord
  assert.equal(hero("09:30", steps(true, false), { slots: [slot("08:30", "09:00", { done: true })] }), "Routine du matin, 1 sur 2 / Prépare ta journée"); // laissée en route, matin passé
  assert.equal(hero("07:30", [], { checkIn: false }), "Nuit et énergie · 30 s / Check-in"); // sans routine : après le check-in
  assert.equal(hero("07:30", [], { checkIn: true }), "Check-in fait / Prépare ta journée");
});
console.log(`${passed} groupes au total (avec lots 54a et 55a)`);
t("lot 57a : semaine d'un programme, séances visées par « Toutes », deux séances le même jour, semaine allégée", () => {
  const e = (name: string, sets: number) => ({ id: name, name, kind: "reps" as const, sets, target: 8, restSec: 60, load: 40, measureTypeId: name });
  const programs = [
    { id: "a", name: "Pull A", planId: "pl", exercises: [e("Tractions", 4), e("Curl", 3)] },
    { id: "c", name: "Pull A", planId: "pl", sourceId: "a", exercises: [e("Tractions", 2)] },
    { id: "v", name: "Pull A · S3", planId: "pl", exercises: [e("Tractions", 5)] },
    { id: "p", name: "Push A", planId: "pl", exercises: [e("Dips", 3)] },
    { id: "z", name: "Pull A", planId: "autre", exercises: [e("Tractions", 1)] },
  ];
  const slot = (id: string, date: string, start: string, programId = "a", x = {}) => ({ id, date, start, end: start ? "19:15" : "", title: "Pull A", habitId: null, ruleId: null, done: false, kind: "seance" as const, untimed: !start, programId, planId: "pl", ...x });
  const slots = [
    slot("fait", "2026-12-07", "18:00", "a", { done: true }),
    slot("rate", "2026-12-08", "18:00"),
    slot("croix", "2026-12-09", "07:00"),
    slot("cours", "2026-12-09", "12:00"),
    slot("soir", "2026-12-11", "18:00"),
    slot("matin", "2026-12-11", "07:00", "p"),
    slot("allegee", "2026-12-14", "18:00", "a", { deload: true }),
    slot("part", "2026-12-16", "18:00", "c"),
    slot("variante", "2026-12-18", "18:00", "v"),
    slot("ailleurs", "2026-12-19", "18:00", "z", { planId: "autre" }),
  ];
  const by: Record<string, unknown[]> = {};
  for (const s of slots) (by[s.date] ??= []).push(s);
  const plan = { id: "pl", name: "PPL", weeks: 2, start: "2026-12-07", deloadWeeks: [2] };
  const today = "2026-12-09";
  const data = { ...empty(), programs, slots: by, imports: [plan], sessionFails: { [today]: ["croix"] }, measures: { [today]: [{ id: "m", date: today, typeId: "Tractions", value: 7, load: 40, time: "12:05", slotId: "cours" }] } } as unknown as Data;
  const days = L.planWeeks(data, plan as never, today).map((w) => L.weekDays(data, w, today));
  assert.deepEqual(days[0].map((d) => `${d.date.slice(8)} ${d.sessions.map((s) => `${s.slot.id} ${s.state}`).join(", ")}`), ["07 fait faite", "08 rate ratée", "09 croix ratée, cours à venir", "10 ", "11 matin à venir, soir à venir", "12 ", "13 "]);
  assert.deepEqual(days.flat().flatMap((d) => d.sessions.map((s) => s.line)), [
    "2 exercices, 7 séries", "2 exercices, 7 séries", "2 exercices, 7 séries", "2 exercices, 7 séries, commencée", "1 exercice, 3 séries", "2 exercices, 7 séries",
    "2 exercices, 5 séries", "1 exercice, 2 séries, modifiée", "1 exercice, 5 séries",
  ]);
  const at = (id: string) => slots.find((s) => s.id === id) as unknown as Slot;
  const coming = (id: string) => {
    const r = L.comingSessions(data, at(id), today);
    return { ...r, all: r.all.length };
  };
  assert.deepEqual(coming("soir"), { name: "Pull A", all: 3, apart: 2 }); // croix (pas commencée), soir, allégée ; à part : copie et variante
  assert.deepEqual(coming("part"), { name: "Pull A", all: 4, apart: 1 }); // elle revient avec les autres
  assert.deepEqual(coming("variante"), { name: "Pull A · S3", all: 1, apart: 4 });
  assert.deepEqual(coming("rate"), { name: "Pull A", all: 1, apart: 0 }); // passée : elle seule
  assert.deepEqual([L.apartLabel(1), L.apartLabel(2)], ["1 séance réglée à part ne change pas.", "2 séances réglées à part ne changent pas."]);
  assert.equal(L.planProgram(data, slots[0] as unknown as Slot)?.id, "a");
  // Lot 57b : « Toutes » pour l'heure ne prend que les séances à la même heure ; les jours passés ne sont pas proposés.
  assert.deepEqual(L.sameHour(L.comingSessions(data, at("soir"), today).all, at("soir")).map((s) => s.id), ["soir", "allegee"]);
  assert.deepEqual([L.otherHourLabel(1), L.otherHourLabel(2)], ["1 séance à une autre heure garde la sienne.", "2 séances à une autre heure gardent la leur."]);
  assert.deepEqual(L.moveDays(at("soir"), today).map((d) => `${d.date.slice(8)}${d.open ? "" : " passé"}`), ["07 passé", "08 passé", "09", "10", "11", "12", "13"]);
  assert.equal(L.dayTaken(data, at("soir"), "2026-12-10"), "Rien d’autre ce jour-là.");
  assert.equal(L.dayTaken(data, at("soir"), "2026-12-14"), "Ce jour-là, tu as déjà Pull A.");
  assert.equal(L.dayTaken(data, at("part"), "2026-12-09"), "Ce jour-là, tu as déjà Pull A et Pull A.");
  assert.equal(L.dayTaken(data, at("matin"), "2026-12-11"), "Ce jour-là, tu as déjà Pull A."); // elle-même ne compte pas
  assert.equal(L.suggestedHour(data, at("soir"), today), "18:00");
  assert.equal(L.suggestedHour(empty(), at("soir"), today), "18:00");
  assert.deepEqual(L.timeAt(at("soir"), "07:05"), { id: "soir", start: "07:05", end: "08:20", untimed: false }); // durée gardée
  assert.deepEqual(L.timeAt(at("soir"), "23:30"), { id: "soir", start: "23:30", end: "23:59", untimed: false });
  assert.deepEqual(L.timeAt(at("soir"), ""), { id: "soir", start: "", end: "", untimed: true });
  assert.equal(L.timeAt({ ...at("soir"), start: "", end: "", untimed: true }, "18:00").end, "19:00");
  assert.equal(L.planProgram(data, { ...slots[0], planId: null } as unknown as Slot), undefined);
});
t("lot 57a : réglages d'un exercice (− et +, clavier, façon de compter)", () => {
  const d: L.ExerciseDraft = { ...L.NEW_EXERCISE, name: "Rowing", sets: "4", target: "8", load: "60", rest: "1:30" };
  const step = (x: L.ExerciseDraft, f: L.DraftField, dir: 1 | -1) => L.stepField(x, f, dir)[f];
  assert.equal(L.draftSummary(d), "4 × 8 à 60 kg");
  assert.deepEqual([step(d, "sets", 1), step(d, "target", -1), step(d, "load", 1), step(d, "rest", -1)], ["5", "7", "62,5", "1:15"]);
  assert.deepEqual([step({ ...d, sets: "1" }, "sets", -1), step({ ...d, sets: "20" }, "sets", 1), step({ ...d, load: "2,5" }, "load", -1), step({ ...d, rest: "0:10" }, "rest", -1)], ["1", "20", "", "0:00"]);
  assert.equal(L.fieldText({ ...d, load: "" }, "load"), "0");
  const time = { ...d, kind: "duree" as const, target: "5:00" };
  assert.deepEqual([step(time, "target", 1), step(time, "target", -1), step({ ...time, target: "0:45" }, "target", 1), step({ ...time, target: "0:05" }, "target", -1)], ["6:00", "4:55", "0:50", "0:05"]);
  // Lot 57b : seule une charge touchée est marquée ; la marque suit la vérification.
  assert.deepEqual([L.stepField(d, "load", 1).loadSet, L.typeField(d, "load", "62")?.loadSet, L.stepField(d, "sets", 1).loadSet, L.typeField(d, "target", "9")?.loadSet], [L.LOAD_TOUCHED, L.LOAD_TOUCHED, undefined, undefined]);
  const checked = L.checkProgramDraft({ name: "x", exercises: [L.stepField(d, "load", 1), d] });
  assert.deepEqual(checked.ok && checked.value.exercises.map((e) => e.loadSet), [L.LOAD_TOUCHED, undefined]);
  const km = { ...d, kind: "distance" as const, target: "1" };
  assert.deepEqual([step(km, "target", 1), step(km, "target", -1), step({ ...km, target: "0,1" }, "target", -1)], ["1,5", "0,9", "0,1"]);
  // Clavier : la valeur est remise en forme ; une saisie impossible ne change rien.
  assert.deepEqual([L.typeField(d, "load", "62.5")?.load, L.typeField(d, "load", "")?.load, L.typeField(d, "rest", "90")?.rest, L.typeField(d, "target", "012")?.target], ["62,5", "", "1:30", "12"]);
  for (const [f, text] of [["sets", ""], ["sets", "0"], ["sets", "21"], ["target", "abc"], ["load", "-5"], ["load", "12,"], ["rest", "1:7"]] as const) assert.equal(L.typeField(d, f, text), null, `${f} ${text}`);
  assert.equal(L.typeField(time, "target", "0"), null);
  assert.deepEqual([L.setDraftKind(d, "distance").target, L.setDraftKind(d, "duree").load, L.setDraftKind(d, "reps")], ["5", "", d]);
  // Lot 57e2 : un exercice créé peut se compter en intervalles, prêt à enregistrer, et revenir aux répétitions.
  const hiit = L.setDraftKind(d, "intervalles");
  assert.ok(L.draftSummary(hiit));
  assert.equal(L.draftSummary(L.setDraftKind(hiit, "reps")), "3 × 10");
  // Aucun réglage ne fabrique un exercice refusé à l'enregistrement.
  for (const kind of ["reps", "duree", "distance"] as const) for (const f of ["sets", "target", "load", "rest"] as const) for (const dir of [1, -1] as const) {
    let x = L.setDraftKind(d, kind);
    for (let i = 0; i < 40; i++) x = L.stepField(x, f, dir);
    assert.ok(L.draftSummary(x), `${kind} ${f} ${dir}`);
  }
});
t("lot 57f : semaine allégée, les séries affichées sont celles à faire, et un nombre réglé reste exact", () => {
  const e = (name: string, sets: number, x = {}) => ({ id: name, name, kind: "reps" as const, sets, target: 8, restSec: 90, load: null, measureTypeId: name, ...x });
  const plan = { warmupSec: 0, groups: [{ repeat: 2, steps: [{ name: "Vite", sec: 30 }] }], cooldownSec: 0, sound: true };
  const p: L.Program = { id: "p", name: "Push A", exercises: [e("Mal-de-tête", 4), e("Dips", 1), e("Pompes", 3, { setsByHand: 5 }), e("Vélo", 1, { kind: "intervalles", intervals: plan, target: 60 })] };
  const day = (deload: boolean) => L.sessionProgram({ programs: [p] } as unknown as Data, { programId: "p", deload } as Slot)!.exercises.map((x) => x.sets);
  assert.deepEqual([day(true), day(false)], [[3, 1, 5, 1], [4, 1, 5, 1]]); // interrupteur coupé : le nombre réglé reste

  // Rien touché : le brouillon affiche les mêmes nombres et rend exactement ce qui était enregistré.
  const saved = (list: L.ExerciseDraft[]) => {
    const r = L.checkProgramDraft({ name: "x", exercises: list });
    return r.ok ? r.value.exercises.map((x) => [x.sets, x.setsByHand]) : r.error;
  };
  for (const light of [true, false]) {
    assert.deepEqual(L.sessionDrafts(p, light).map((d) => Number(d.sets)), day(light));
    assert.deepEqual(saved(L.sessionDrafts(p, light)), [[4, undefined], [1, undefined], [3, 5], [1, undefined]]);
  }
  const start = L.sessionDrafts(p, true);
  assert.equal(L.draftSummary(start[0]), "3 × 8");
  assert.deepEqual(start.map(L.byHand), [false, false, true, false]);

  // Un exercice réglé, les autres non ; revenir au nombre allégé annule ; exercice à 1 série.
  const up = L.stepField(start[0], "sets", 1);
  assert.deepEqual([saved([up, start[1]]), saved([L.stepField(up, "sets", -1)]), saved([L.stepField(start[1], "sets", 1)]), saved([L.typeField(start[2], "sets", "2")!])], [[[4, 4], [1, undefined]], [[4, undefined]], [[1, 2]], [[3, undefined]]]);
  assert.equal(L.draftSummary(up), "4 × 8");
  // Semaine redevenue normale : y toucher est un réglage ordinaire.
  assert.deepEqual(saved([L.stepField(L.sessionDrafts(p, false)[2], "sets", 1)]), [[6, undefined]]);

  // Séries seules, ou avec autre chose.
  const heavier = L.stepField(start[0], "load", 1);
  const changed = (d: L.ExerciseDraft) => [L.changedBeyondSets(start, [d, ...start.slice(1)]), L.setsChanged(start, [d, ...start.slice(1)])];
  assert.deepEqual([changed(start[0]), changed(up), changed(heavier), changed(L.stepField(up, "load", 1))], [[false, false], [false, true], [true, false], [true, true]]);
  // Exercice ajouté : une série de moins aussi, et réglé seulement si on y touche.
  const added = L.lightDraft(L.newExerciseDraft("Écarté", "Push"));
  assert.deepEqual([added.sets, added.week, L.setsChanged(start, [...start, added]), L.setsChanged(start, [...start, L.stepField(added, "sets", 1)])], ["2", { normal: 3, light: true }, false, true]);
  assert.deepEqual([L.setDraftKind(added, "duree").sets, L.setDraftKind(added, "distance").sets], ["2", "1"]);
  // Phrase de la semaine allégée (lot 65b1) : elle dit ce qui a été gardé, sans mentir s'il y a de tout.
  const week = (...list: [sets: number, normal: number][]) => L.lightLabel(list.map(([sets, normal]) => ({ ...L.NEW_EXERCISE, sets: String(sets), week: { normal, light: true } })));
  assert.deepEqual(
    [week([3, 4], [2, 3]), week([4, 4], [4, 4]), week([4, 4], [3, 3]), week([4, 4], [3, 4]), week([5, 4]), L.lightLabel([])],
    ["Semaine allégée : une série de moins, déjà comptée.", "Semaine allégée, mais tu as gardé tes 4 séries.", "Semaine allégée, mais tu as gardé toutes tes séries.", "Semaine allégée, mais tu as réglé certaines séries.", "Semaine allégée, mais tu as réglé certaines séries.", "Semaine allégée : une série de moins, déjà comptée."],
  );
});
t("lot 57a : « Ajouter un exercice » (type de la séance, recherche, création, dernière fois, Legs)", () => {
  assert.deepEqual([L.typeLabel("Jambes"), L.typeLabel("Pull"), L.asExerciseType("legs"), L.asExerciseType("JAMBES"), L.asExerciseType("autre")], ["Legs", "Pull", "Jambes", "Jambes", null]);
  const type = (id: string, name: string, exerciseType: string | null = null) => ({ id, name, unit: "reps", kind: "nombre", archived: false, exerciseType });
  const data = { ...empty(), measureTypes: [type("t", "Relevé de jambes", "Gainage"), type("m", "Mal-de-tête", "Pull"), type("s", "Squat")] } as unknown as Data;
  const of = (name: string, ...list: string[]) => L.sessionExerciseType(data, name, list.map((n) => ({ name: n, kind: "reps" as const })));
  assert.deepEqual(of("Pull A · S3"), { type: "Pull", sure: true });
  assert.deepEqual(of("Legs B").type, "Jambes");
  assert.deepEqual(of("Séance du mardi", "Squat", "Relevé de jambes", "Squat"), { type: "Jambes", sure: false });
  assert.equal(of("Séance du mardi").sure, false);
  const tile = (name: string): L.ExerciseTile => ({ id: name, name, type: null, summary: "", draft: { ...L.NEW_EXERCISE, name } });
  const tiles = ["Relevé de jambes", "Mal-de-tête", "Rowing barre"].map(tile);
  const find = (q: string) => L.searchTiles(tiles, q).map((x) => x.name);
  assert.deepEqual([find("RELEVE"), find("mal de tete"), find("mal-de-tête"), find("zzz"), find("  "), find("(")], [["Relevé de jambes"], ["Mal-de-tête"], ["Mal-de-tête"], [], [], []]);
  assert.deepEqual([L.newExerciseName(tiles, " rowing "), L.newExerciseName(tiles, "ROWING BARRE"), L.newExerciseName(tiles, " - "), L.newExerciseName(tiles, "écarté")], ["Rowing", null, null, "Écarté"]);
  assert.equal(L.draftSummary(L.newExerciseDraft("Vélo", "Cardio")), "30 min");
  assert.equal(L.draftSummary(L.newExerciseDraft("Écarté", "Push")), "3 × 10");

  // « Dernière fois » : la même séance d'abord, sinon la dernière où l'exercice a été fait.
  const e = { id: "e", name: "Squat", kind: "reps" as const, sets: 3, target: 8, restSec: 60, load: 60, measureTypeId: "s" };
  const slot = (id: string, date: string, programId: string) => ({ id, date, start: "18:00", end: "19:00", title: programId, habitId: null, ruleId: null, done: date < "2026-12-10", kind: "seance", programId, planId: "pl" });
  const m = (slotId: string, date: string, value: number) => ({ id: slotId, date, typeId: "s", value, load: 60, time: "18:10", slotId });
  const w = (slotId: string, date: string, programId: string) => ({ slotId, date, programId, startedAt: 0, durationSec: 60 });
  const full = {
    ...data,
    programs: [{ id: "A", name: "Legs A", exercises: [e] }, { id: "B", name: "Legs B", exercises: [e] }, { id: "C", name: "Legs C", exercises: [e] }],
    slots: { "2026-12-01": [slot("x", "2026-12-01", "A")], "2026-12-03": [slot("y", "2026-12-03", "B")] },
    measures: { "2026-12-01": [m("x", "2026-12-01", 7)], "2026-12-03": [m("y", "2026-12-03", 9)] },
    workouts: [w("x", "2026-12-01", "A"), w("y", "2026-12-03", "B")],
  } as unknown as Data;
  const last = (programId: string, name = "Squat") => L.lastTime(full, slot("n", "2026-12-10", programId) as unknown as Slot, { name, kind: "reps" });
  assert.ok(last("A").includes("7") && !last("A").includes("9"), last("A"));
  assert.ok(last("C").includes("9"), last("C"));
  assert.equal(last("C", "Jamais fait"), "");
});
t("lot 65b2 : toucher une séance : elle se prépare, elle continue ou elle se relit, du programme ou non", () => {
  const today = "2026-12-10";
  const program = { id: "a", name: "Pull A", exercises: [{ id: "e", name: "Squat", kind: "reps", sets: 3, target: 8, restSec: 60, load: 60, measureTypeId: "s" }] };
  const s = (x: Partial<Slot> = {}) => ({ id: "n", date: today, start: "07:00", end: "08:00", title: "Pull A", kind: "seance", programId: "a", planId: "p", done: false, skipped: false, ruleId: null, habitId: null, ...x }) as unknown as Slot;
  const data = { ...empty(), programs: [program] } as unknown as Data;
  for (const x of [{}, { start: "", end: "", untimed: true }, { date: "2026-12-12" }, { date: "2026-12-09" }, { planId: null }]) assert.equal(L.sessionOpening(data, s(x)), "preparer");
  assert.equal(L.sessionOpening(data, s({ done: true })), "faite");
  assert.equal(L.sessionOpening(data, s({ done: true, planId: null })), "faite");
  const begun = { ...data, measures: { [today]: [{ id: "m", date: today, typeId: "s", value: 8, load: 60, time: "07:10", slotId: "n" }] } } as unknown as Data;
  assert.equal(L.sessionOpening(begun, s()), "reprendre");
  assert.equal(L.sessionOpening(begun, s({ done: true })), "faite");
});

// ——— Lot 57c : nouveau programme ———
const planFixture = () => {
  const ex = (name: string, load: number | null = null, sets = 4) => ({ id: name, name, kind: "reps", sets, target: 8, restSec: 90, load, loadSet: load ? "2026-11-01 10:00" : undefined, measureTypeId: name });
  const programs = [
    { id: "a", name: "Pull A", planId: "p", exercises: [ex("Tractions"), ex("Rowing", 40)] },
    { id: "a3", name: "Pull A · S3", planId: "p", exercises: [ex("Rowing", 99)] },
    { id: "ad", name: "Pull A deload", planId: "p", exercises: [ex("Rowing", 20, 2)] },
    { id: "apart", name: "Pull A", planId: "p", sourceId: "a", exercises: [ex("Rowing", 77)] },
    { id: "l", name: "Jambes", planId: "p", exercises: [ex("Squat", 60)] },
    { id: "vide", name: "Vide", planId: "p", exercises: [] },
  ];
  const start = "2026-11-02";
  let n = 0;
  const slot = (day: number, programId: string, hour: string, x: Partial<Slot> = {}) => ({ id: `s${n++}`, date: L.addDays(start, day), start: hour, end: hour ? L.toHM(L.toMin(hour) + 45) : "", untimed: !hour, title: programs.find((p) => p.id === programId)!.name, kind: "seance", programId, planId: "p", done: false, ruleId: null, habitId: null, ...x }) as unknown as Slot;
  const list = [
    // Semaine 1 : Jambes déplacée au jeudi ; 2 : la semaine courante ; 3 : la même, avec une variante ; 4 : allégée ; 5 : Pull A réglée à part, une heure changée.
    slot(0, "a", "18:00"), slot(3, "l", "07:00"),
    slot(7, "a", "18:00"), slot(9, "l", "07:00"), slot(11, "a", "07:00"),
    slot(14, "a3", "18:00"), slot(16, "l", "07:00"), slot(18, "a", "07:00"),
    slot(21, "ad", "18:00"), slot(23, "l", "07:00"), slot(24, "a", "07:00"),
    slot(28, "apart", "19:30"), slot(30, "l", "07:00"), slot(32, "a", "07:00"), slot(32, "vide", "20:00"),
  ];
  const slots: Record<string, Slot[]> = {};
  for (const s of list) (slots[s.date] ??= []).push(s);
  const plan = { id: "p", name: "Force", weeks: 5, start, deloadWeeks: [4] };
  const types = ["Tractions", "Rowing", "Squat"].map((name) => ({ id: name, name, unit: "répétitions", kind: "nombre" }));
  return { data: { ...empty(), programs, slots, imports: [plan], measureTypes: types } as unknown as Data, plan, list };
};

t("lot 57c : semaine la plus courante du dernier programme, charges vraiment soulevées", () => {
  const today = "2026-12-04";
  const { data, plan, list } = planFixture();
  // Rowing : 40 prévu, 47,5 fait à la dernière Pull A, puis 30 dans une autre séance, qui ne compte pas.
  const done = (slot: Slot, typeId: string, load: number) => {
    (data.workouts as unknown[]).push({ id: `w${slot.id}`, slotId: slot.id, date: slot.date, programId: slot.programId, planId: "p", durationSec: 60, rpe: null });
    (data.measures[slot.date] ??= []).push({ id: `m${slot.id}`, date: slot.date, typeId, value: 8, load, time: "07:10", slotId: slot.id } as never);
  };
  done(list[2], "Rowing", 45);
  done(list[7], "Rowing", 47.5);
  done(list[12], "Rowing", 30);
  assert.equal(L.lastPlan(data, today)?.id, "p");
  const w = L.typicalWeek(data, plan, today);
  assert.deepEqual(w.entries.map((e) => [e.weekday, e.name, e.hour, e.min]), [[0, "Pull A", "18:00", 45], [2, "Jambes", "07:00", 45], [4, "Pull A", "07:00", 45]]);
  assert.deepEqual(w.sessions.map((s) => [s.name, s.from, s.drafts.map((d) => [d.name, d.sets, d.load, d.loadSet])]), [
    ["Pull A", "a", [["Tractions", "4", "", undefined], ["Rowing", "4", "47,5", undefined]]],
    ["Jambes", "l", [["Squat", "4", "60", undefined]]],
  ]);
  // Rien que des semaines allégées : elles servent quand même, sous le nom normal.
  const light = L.typicalWeek(data, { ...plan, deloadWeeks: [1, 2, 3, 4, 5] }, today);
  assert.deepEqual(light.entries.map((e) => e.name), ["Pull A", "Jambes", "Pull A"]);
  // Retiré, vide ou absent : pas de « Mon dernier programme ». Un programme à venir passe après celui en cours.
  assert.equal(L.lastPlan({ ...data, imports: [{ ...plan, removed: true }] }, today), null);
  assert.equal(L.lastPlan({ ...data, slots: {} }, today), null);
  assert.equal(L.lastPlan(empty(), today), null);
  assert.equal(L.lastPlan(data, "2026-10-01")?.id, "p");
  assert.equal(L.usualHour(data, plan), "07:00");
  assert.equal(L.usualHour(empty(), null), "18:00");
});

t("lot 57c : noms libres, même séance deux jours, heures, retrait", () => {
  assert.equal(L.freeSessionName("Pull", []), "Pull A");
  assert.equal(L.freeSessionName("Pull", ["pull-a", "PULL B", "Push C"]), "Pull C");
  assert.equal(L.freeSessionName("Jambes", ["Jambes"]), "Legs A");
  assert.equal(L.freeSessionName("Hybride", ["Hybride A"]), "Hybride B");
  assert.equal(L.freeSessionName("Push", Array.from({ length: 26 }, (_, i) => `Push ${String.fromCharCode(65 + i)}`)), "Push 27");
  const draft = (name: string) => ({ ...L.NEW_EXERCISE, name });
  const pull = { name: "Pull A", drafts: [draft("Tractions")] };
  let w = L.placeSession(L.EMPTY_WEEK, 4, pull, "18:00");
  w = L.placeSession(w, 0, pull, "18:00");
  w = L.placeSession(w, 2, pull, "07:00");
  assert.deepEqual(L.EMPTY_WEEK, { sessions: [], entries: [] });
  assert.deepEqual([w.sessions.length, w.entries.map((e) => e.weekday)], [1, [0, 2, 4]]);
  assert.equal(L.daysLabel(L.sameEntries(w, w.entries[0])), "Lundi et vendredi");
  assert.equal(L.daysLabel(w.entries), "Lundi, mercredi et vendredi");
  // L'heure suit les jours qui avaient la même ; les exercices, tous les jours de cette séance.
  const edited = L.editEntry(w, w.entries[0], [draft("Rowing")], "19:00");
  assert.deepEqual(edited.entries.map((e) => e.hour), ["19:00", "07:00", "19:00"]);
  assert.deepEqual(edited.sessions[0].drafts.map((d) => d.name), ["Rowing"]);
  assert.equal(w.entries[0].hour, "18:00");
  // Retirée d'un jour, elle reste les autres ; retirée partout, son nom redevient libre.
  let less = L.removeEntry(w, w.entries[1]);
  assert.deepEqual([less.entries.length, less.sessions.length], [2, 1]);
  for (const _ of [0, 1]) less = L.removeEntry(less, less.entries[0]);
  assert.deepEqual(less, { sessions: [], entries: [] });

  const r = L.buildNewPlan({ ...edited, entries: [...edited.entries, { weekday: 6, name: "Pull A", hour: "23:30", min: 60 }, { weekday: 5, name: "Pull A", hour: "", min: 60 }] }, 4, "X");
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual([r.program.sessions.length, r.program.weeks, r.program.models.length], [20, 4, 1]);
  const dated = L.datedSessions(r.program, "2027-01-04");
  assert.equal(dated[0].date, "2027-01-04");
  assert.equal(dated.find((s) => s.start === "23:30")!.end, "23:59"); // jamais après minuit
  assert.deepEqual([dated.find((s) => !s.time)!.start, dated.find((s) => !s.time)!.end], ["", ""]);
  assert.equal(L.buildNewPlan(L.EMPTY_WEEK, 4, "X").ok, false);
  const bad = L.buildNewPlan(L.placeSession(L.EMPTY_WEEK, 0, { name: "Pull A", drafts: [{ ...draft("Curl"), target: "0" }] }, ""), 4, "X");
  assert.ok(!bad.ok && bad.error.startsWith("Pull A. Exercice 1"));
});

t("lot 57c : lundi de début, chevauchement, séances à reprendre", () => {
  const { data, plan } = planFixture();
  // Force : du 2 novembre au dimanche 6 décembre.
  assert.deepEqual(L.newPlanStart(data, "2026-11-25"), { min: "2026-11-30", start: "2026-12-07" });
  assert.deepEqual(L.newPlanStart(data, "2026-12-07"), { min: "2026-12-07", start: "2026-12-07" }); // fini : aujourd'hui, un lundi
  assert.deepEqual(L.newPlanStart(data, "2026-12-09"), { min: "2026-12-14", start: "2026-12-14" });
  assert.deepEqual(L.newPlanStart(empty(), "2026-12-30"), { min: "2027-01-04", start: "2027-01-04" });
  // Séance déplacée après la dernière semaine : le nouveau commence après elle.
  const late = { ...data, slots: { ...data.slots, "2026-12-08": [{ ...data.slots["2026-12-04"][0], id: "tard", date: "2026-12-08" }] } };
  assert.equal(L.newPlanStart(late, "2026-11-25").start, "2026-12-14");
  assert.equal(L.newPlanStart({ ...data, imports: [{ ...plan, removed: true }] }, "2026-11-25").start, "2026-11-30");
  assert.equal(L.overlapNote(data, "2026-12-07", 4, "2026-11-25"), "");
  assert.equal(L.overlapNote(data, "2026-11-30", 4, "2026-11-25"), "Force finit le 6 décembre\u00a0: les deux programmes se chevauchent.");
  assert.equal(L.planSpan("2027-01-04", 4), "Du lundi 4 janvier au dimanche 31 janvier");
  assert.equal(L.newPlanName("2027-01-04"), "Programme du 4 janvier");
  assert.deepEqual([L.clampWeeks(0), L.clampWeeks(4), L.clampWeeks(99)], [1, 4, L.MAX_PLAN_WEEKS]);
  // Ni variante, ni version allégée, ni séance vide.
  assert.deepEqual(L.planChoices(data, plan).map((x) => [x.model.id, x.start, x.end]), [["a", "07:00", "07:45"], ["l", "07:00", "07:45"]]);
  assert.equal(L.freeSessionName("Pull", L.planNames(data, plan)), "Pull B");
  assert.deepEqual(L.newTimes("23:30"), { start: "23:30", end: "23:59", untimed: false });
  assert.deepEqual(L.newTimes(""), { start: "", end: "", untimed: true });
});
console.log(`${passed} groupes au total (avec le nouveau programme)`);

t("contrôle visuel : aucune partie oubliée, aucune machine en panne passée sous silence (lot 64a)", () => {
  const all = selectParts("");
  assert.equal(new Set(all).size, PARTS.length);
  assert.deepEqual(selectParts("retex, fin"), ["retex", "fin"]);
  assert.ok(selectParts("seances").includes("bilan"));
  assert.throws(() => selectParts("retexx"), /inconnue/);
  // Chaque partie sur une seule machine, parts équilibrées, partie sans durée mesurée comprise.
  const shares = splitParts(all, 4, { slow: 300, timed: 200, empty: 200, extreme: 100 });
  assert.deepEqual(shares.flat().sort(), [...all].sort());
  assert.deepEqual(splitParts(["a", "b", "c", "d"], 2, { a: 90, b: 50, c: 30, d: 20 }), [["a"], ["b", "c", "d"]]);
  assert.deepEqual(splitParts(["a"], 3, {}), [["a"], [], []]);
  // Lot 66b1 : assez de machines pour finir vite, jamais plus que de parties ni que dix.
  assert.equal(machineCount(["a"], { a: 900 }), 1);
  assert.equal(machineCount(["a", "b"], { a: 100, b: 100 }), 2);
  assert.equal(machineCount(["a", "b"], { a: 20, b: 30 }), 1);
  const seconds = JSON.parse(readFileSync("tests/e2e/durees.json", "utf8"));
  assert.equal(machineCount(["preparer", "tour"], seconds), 2); // petit correctif en moins de 5 min
  assert.equal(machineCount(all, seconds), 10);
  assert.deepEqual(all.filter((n: string) => !(n in seconds)), [], "partie sans durée mesurée : tests/e2e/durees.json");
  assert.deepEqual(selectParts("extreme").length, 5);
  assert.deepEqual(selectParts("extreme-petit"), ["extreme-petit"]);
  // Toute fonction de partie écrite dans tests/e2e/parties est bien lancée.
  const visual = readFileSync("tests/e2e/visual.mjs", "utf8");
  const run = visual.slice(visual.indexOf("const RUN = {"));
  const files = readdirSync("tests/e2e/parties").map((f) => readFileSync(`tests/e2e/parties/${f}`, "utf8"));
  const passes = files.flatMap((x) => [...x.matchAll(/^(?:export )?async function (\w+Pass)\(browser/gm)].map((m) => m[1]));
  assert.ok(passes.length > 40, "parties introuvables");
  for (const name of passes) assert.ok(run.includes(name), `${name} jamais lancée`);
  const ran = (machine: string, ...names: string[]) => ({ machine, issues: [], parts: names.map((name) => ({ name, seconds: 1, alerts: 0 })) });
  const kinds = (r: { issues: { kind: string }[] }) => r.issues.map((i) => i.kind);
  assert.deepEqual(kinds(mergeResults(["a", "b"], [ran("1", "a"), ran("2", "b")], { lint: "success" })), []);
  assert.deepEqual(kinds(mergeResults(["a", "b"], [ran("1", "a")])), ["partie non contrôlée"]);
  assert.deepEqual(kinds(mergeResults(["a"], [ran("1", "a"), ran("2", "a")])), ["partie en double"]);
  assert.deepEqual(kinds(mergeResults(["a"], [ran("1", "a")], { lint: "failure", tests: "" })), ["vérification du code", "vérification du code"]);
});
t("lot 66b1 : la carte du contrôle nomme chaque morceau d'un fichier", () => {
  const text = 'import a from "a";\nexport const x = 1, y = () => x;\nexport function f() {}\ntype T = 1;\nexport default function Ecran() {}\ncallNow();\n';
  const found = declarations("src/a.tsx", text);
  assert.deepEqual(found.map((d) => d.name), ["x", "y", "f", "T", "Ecran", "(hors fonction)"]);
  assert.equal(text.slice(found[2].start, found[2].end), "export function f() {}");
  assert.deepEqual(declarations("src/b.ts", "export default () => 1;").map((d) => d.name), ["(hors fonction)"]);
});
t("lot 66b2 : la carte descend jusqu'aux zones (fonctions et conditions)", () => {
  const text = "const Ecran = () => {\n  const f = () => a();\n  if (vide) return null;\n  return ouvert && x ? <B onPress={() => c()} /> : d;\n};";
  const list = zones(declarations("src/a.tsx", text)[0].node);
  assert.deepEqual(list.map((z) => [text.slice(z.start, z.end).slice(0, 12), z.parent]), [["{\n  const f ", -1], ["a()", 0], ["return null;", 0], ["x", 0], ["<B onPress={", 0], ["c()", 4], ["d", 0]]);
  assert.deepEqual([zoneAt(list, text.indexOf("c()")), zoneAt(list, text.indexOf("vide")), zoneAt(list, 0)], [5, 0, -1]);
  // Une fonction jamais lancée dans un code qui a tourné ; un second relevé s'ajoute au premier.
  const once = addRanges(undefined, [{ startOffset: 0, endOffset: 6, count: 1 }, { startOffset: 2, endOffset: 5, count: 0 }]);
  assert.deepEqual([...once], [1, 1, 0, 0, 0, 1]);
  assert.deepEqual([...addRanges(once, [{ startOffset: 3, endOffset: 4, count: 2 }])], [1, 1, 0, 1, 0, 1]);
  const ids = ["src/a.tsx#X~0", "src/a.tsx#X~1", "src/a.tsx#X~2", "src/a.tsx#X~11", "src/b.ts#y~3"];
  assert.deepEqual(pack(ids), { "src/a.tsx#X": "0-2,11", "src/b.ts#y": "3" });
  assert.deepEqual(unpack(pack(ids)), ids);
});
console.log(`${passed} groupes au total (avec le contrôle visuel)`);

// ——— Lot 62a : objectifs en ligne d'arrivée ———
{
  const today = "2026-11-25";
  const type = (id: string, name: string, more: object = {}) => ({ id, name, unit: "", kind: "nombre", createdAt: "", ...more }) as unknown as L.MeasureType;
  const goal = (p: Partial<L.Goal> = {}): L.Goal => ({ id: "g", title: "Dips lestés", area: "Sport", target: 50, start: null, unit: "kg", due: null, typeId: "dips", createdOn: "2026-11-25", steps: [], amounts: [], ...p });
  const sets = (d: Data, day: string, typeId: string, ...list: [number, number?][]) =>
    (d.measures[day] ??= []).push(...list.map(([value, load], i) => ({ id: `${day}${typeId}${i}`, date: day, typeId, value, load: load ?? null }) as unknown as L.Measure));
  const sport = () => {
    const d = empty();
    d.measureTypes = [type("dips", "Dips"), type("tractions", "Tractions"), type("course", "Course", { unit: "m" }), type("gainage", "Gainage", { kind: "duree" })];
    d.programs = [{ id: "p", name: "Push A", exercises: d.measureTypes.map((x, position) => ({ id: `e${position}`, name: x.name, kind: x.unit === "m" ? "distance" : x.kind === "duree" ? "duree" : "reps", sets: 3, target: 8, restSec: 60, measureTypeId: x.id, position })) }] as unknown as Data["programs"];
    return d;
  };

  t("lot 62a : charge, répétitions et distance lues dans les séries déjà notées", () => {
    const d = sport();
    sets(d, "2026-10-01", "dips", [8, 30], [6, 37.5], [0, 60]); // 60 kg sans répétition : ne compte pas
    sets(d, "2026-11-20", "dips", [6, 40], [12]);
    sets(d, "2026-11-20", "course", [12_500], [3000]);
    const kg = L.goalView(d, goal(), today);
    assert.deepEqual([kg.kind, kg.current, kg.lastProgress, L.goalValue(kg)], ["seances", 40, "2026-11-20", "40 sur 50\u00a0kg"]);
    assert.equal(L.goalView(d, goal({ unit: "", target: 20 }), today).current, 12);
    const km = L.goalView(d, goal({ unit: "km", target: 42, typeId: "course" }), today);
    assert.deepEqual([km.current, L.goalValue(km)], [12.5, "12,5 sur 42\u00a0km"]);
    assert.equal(L.goalView(d, goal({ unit: "m", target: 20_000, typeId: "course" }), today).current, 12_500);
    // Une série moins lourde ne fait pas reculer ; un exercice sans aucune série reste à 0.
    sets(d, "2026-11-24", "dips", [10, 20]);
    assert.deepEqual([L.goalView(d, goal(), today).current, L.goalView(d, goal(), today).lastProgress, L.goalView(d, goal({ typeId: "tractions" }), today).current], [40, "2026-11-20", 0]);
    // Courbe : la fin de chaque mois, rien avant le premier chiffre.
    assert.deepEqual(L.goalView(d, goal(), today).months.map((m) => m.value), [null, null, 37.5, 40]);
  });

  t("lot 62a : exercices réunis (lot 31b), l'objectif suit celui qui reste", () => {
    const d = sport();
    d.measureTypes.push(type("vieux", "Dips lestés", { mergedInto: "dips", archived: true }));
    sets(d, "2026-11-20", "dips", [5, 45]);
    assert.equal(L.goalView(d, goal({ typeId: "vieux" }), today).current, 45);
    d.goals = [goal({ typeId: "vieux" })];
    assert.deepEqual(L.goalLine(d, { measureTypeId: "dips", kind: "reps" }, { value: 1, load: 50 }, "", today), { text: "Objectif atteint avec cette série", reached: true });
  });

  t("lot 62a : de 1 à 8 objectifs dans une composante", () => {
    const d = sport();
    const draft = { ...L.NEW_GOAL, title: "Dips lestés", aim: "50 kg" };
    for (let n = 1; n <= 8; n++) {
      const plan = L.goalPlan(d, draft, null, today);
      assert.equal(plan.canSave, n <= 7, `${n}e objectif`);
      if (n === 8) assert.deepEqual([plan.say, plan.wrong], ["7 objectifs dans Sport, c’est le maximum.", true]);
      else d.goals.push(goal({ id: `g${n}` }));
      assert.equal(L.goalAreas(d, today)[0].goals.length, Math.min(n, 7));
    }
    // Au complet, on peut encore en modifier un, ou en créer dans une autre composante.
    assert.ok(L.goalPlan(d, draft, d.goals[2], today).canSave);
    assert.ok(L.goalPlan(d, { ...draft, area: "Perso", start: "20 kg" }, null, today).canSave);
  });

  t("lot 62a : « n'avance plus » des deux côtés des 4 semaines, date passée, rythme trop lent", () => {
    const d = sport();
    sets(d, "2026-10-29", "dips", [6, 40]); // 27 jours
    assert.deepEqual([L.goalView(d, goal(), today).still, L.goalView(d, goal(), today).trouble], [27, null]);
    assert.equal(L.goalView(d, goal(), "2026-11-26").trouble, "arret"); // 28 jours
    // Jamais avancé : compté depuis la création.
    assert.equal(L.goalView(d, goal({ typeId: "tractions", createdOn: "2026-10-28" }), today).trouble, "arret");
    assert.equal(L.goalView(d, goal({ typeId: "tractions", createdOn: "2026-10-29" }), today).trouble, null);
    // Atteint : jamais « arrêté », même vieux.
    assert.deepEqual([L.goalView(d, goal({ target: 40 }), "2027-06-01").trouble, L.goalValue(L.goalView(d, goal({ target: 40 }), today))], [null, "Atteint"]);
    assert.equal(L.goalView(d, goal({ due: "2026-11-24" }), today).trouble, "date");
    assert.equal(L.goalView(d, goal({ due: "2026-11-25" }), today).trouble, null);
    // 40 → 45 en 27 jours : pas encore de rythme ; en 28 jours, 5 kg de plus arrivent 28 jours plus tard.
    sets(d, "2026-11-25", "dips", [5, 45]);
    assert.equal(L.goalView(d, goal(), today).eta, null);
    const v = (due: string | null) => L.goalView(d, goal({ due }), "2026-11-26");
    assert.equal(v(null).eta, "2026-12-24");
    // Lot 62d1 : un jour de trop n'est plus « Trop lent » ; moins de 80 % du chemin, si.
    assert.deepEqual([v("2026-12-24").trouble, v("2026-12-23").trouble], [null, null]);
    assert.deepEqual([L.etaText(v("2026-12-23"), "2026-11-26"), L.etaText(v(null), "2026-11-26")], ["en décembre, trop tard", "en décembre"]);
  });

  t("lot 62a : chiffre noté à la main (somme, ou meilleur résultat en Sport) et étapes", () => {
    const amounts = [{ id: "a", date: "2026-09-20", amount: 400 }, { id: "b", date: "2026-10-20", amount: 500 }, { id: "c", date: "2026-11-20", amount: 600 }];
    const money = goal({ title: "Épargner", area: "Finances", target: 10_000, unit: "€", typeId: null, amounts, createdOn: "2026-08-25" });
    const v = L.goalView(empty(), money, today);
    assert.deepEqual([v.kind, v.current, v.months.map((m) => m.value), L.goalValue(v), L.goalMeasureLabel(v)], ["chiffre", 1500, [null, 400, 900, 1500], "1\u00a0500 sur 10\u00a0000\u00a0€", "Mis de côté"]);
    assert.equal(L.goalView(empty(), { ...money, area: "Sport" }, today).current, 600);
    // 0,1 + 0,2 : pas de poussière d'arrondi. Un montant négatif corrige.
    assert.equal(L.goalView(empty(), { ...money, amounts: [0.1, 0.2, -0.3].map((amount, i) => ({ id: `${i}`, date: "2026-11-20", amount })) }, today).current, 0);
    const step = (id: string, doneOn: string | null) => ({ id, title: id, doneOn });
    const vae = (steps: L.GoalStep[]) => L.goalView(empty(), goal({ title: "VAE", area: "Travail", target: null, unit: "", typeId: null, steps }), today);
    assert.deepEqual([[], [step("a", null)], [step("a", "2026-11-20"), step("b", null)], [step("a", "2026-11-20")]].map((s) => [L.goalValue(vae(s)), vae(s).share]), [["à découper", 0], ["0 sur 1 étape", 0], ["1 sur 2 étapes", 0.5], ["Atteint", 1]]);
  });

  t("lot 62a : titre du ciel et composante ouverte", () => {
    const d = sport();
    sets(d, "2026-10-20", "dips", [6, 40]);
    sets(d, "2026-11-20", "tractions", [14]);
    d.goals = [goal({ id: "t", title: "Tractions d’affilée", unit: "", target: 20, typeId: "tractions" }), goal(), goal({ id: "v", title: "VAE", area: "Travail", target: null, unit: "", typeId: null, steps: [{ id: "s", title: "Dossier", doneOn: null }], due: "2027-06-30" })];
    const [s, tssr] = L.goalAreas(d, today);
    assert.deepEqual(L.goalsTitle(s, today), { sub: "N’avance plus\u00a0: Dips lestés", title: "40 sur 50\u00a0kg", note: "5 semaines au même poids", bad: true, id: "g" });
    assert.deepEqual(L.goalsTitle(tssr, today), { sub: "En cours\u00a0: VAE", title: "0 sur 1", note: "Pour juin 2027", bad: false, id: "v" });
    assert.deepEqual(["2027-06-30", "2027-12-31", "2027-03-15", "2027-03-01"].map(L.forDue), ["juin 2027", "fin 2027", "le 15 mars 2027", "le 1er mars 2027"]);
    assert.equal(L.openingArea([tssr, s]), "Sport"); // là où ça coince
    assert.equal(L.openingArea([tssr]), "Travail");
    assert.equal(L.openingArea([]), null);
    d.goals = [goal({ target: 40 }), goal({ id: "t", unit: "", target: 14, typeId: "tractions" })];
    assert.deepEqual(L.goalsTitle(L.goalAreas(d, today)[0], today), { sub: "Sport, tous atteints", title: "2 sur 2", note: "Vise plus haut.", bad: false, id: null });
  });

  t("lot 62a : ce que la fiche comprend", () => {
    const d = sport();
    sets(d, "2026-11-20", "dips", [6, 40]);
    const plan = (p: Partial<L.GoalDraft>) => L.goalPlan(d, { ...L.NEW_GOAL, ...p }, null, today);
    // Fin du lot : « Dips lestés, 50 kg », rien d'autre à taper.
    const dips = plan({ title: "Dips lestés", aim: "50 kg" });
    assert.deepEqual([dips.area, dips.target, dips.unit, dips.typeId, dips.canSave, dips.say], ["Sport", 50, "kg", "dips", true, "Mesuré par tes séances. Rien à noter."]);
    assert.deepEqual([plan({ title: "Marathon", aim: "42 km" }).typeId, plan({ title: "Pull-ups", aim: "20 reps" }).typeId, plan({ title: "Dips", aim: "50 kg", typeId: null }).typeId], ["course", "tractions", null]);
    assert.deepEqual(["Mettre de côté", "VAE", "Apprendre le piano", "Mal-de-dos, étirements"].map((title) => plan({ title }).area), ["Finances", "Travail", "Perso", "Santé"]);
    assert.deepEqual([plan({ title: "Dips", aim: "beaucoup" }).canSave, plan({ title: "Dips", due: "bientôt" }).canSave, plan({ title: "Dips", due: "mars 2020" }).say, plan({}).canSave], [false, false, "Cette date est déjà passée.", false]);
    assert.deepEqual(["50 kg", "50kg", "10 000 €", "10.000 €", "€ 1500,50", "20", "20 reps", "3 à 5 kg", "0 kg", "kg", "12 livres", "42,2 km"].map(L.parseAim), [
      { target: 50, unit: "kg" }, { target: 50, unit: "kg" }, { target: 10_000, unit: "€" }, { target: 10_000, unit: "€" }, { target: 1500.5, unit: "€" }, { target: 20, unit: "" }, { target: 20, unit: "" }, null, null, null, { target: 12, unit: "livres" }, { target: 42.2, unit: "km" },
    ]);
    assert.deepEqual(["juin 2027", "Fin 2027", "2027", "juin", "octobre", "15 mars 2027", "1er mars 2027", "15/03/2027", "août 2027", "févr. 2028", "31 février 2027", "jui 2027", "bientôt"].map((x) => L.parseDue(x, today)), [
      "2027-06-30", "2027-12-31", "2027-12-31", "2027-06-30", "2027-10-31", "2027-03-15", "2027-03-01", "2027-03-15", "2027-08-31", "2028-02-29", null, null, null,
    ]);
    // Rouvrir la fiche redonne ce qu'elle comprend, sans rien changer.
    for (const g of [goal(), goal({ target: 10_000, unit: "€", area: "Finances", typeId: null, due: "2027-12-31" }), goal({ unit: "", target: 20, typeId: "tractions", due: "2027-03-01" }), goal({ target: null, unit: "", typeId: null, area: "Perso", due: "2027-06-30" })]) {
      const back = L.goalPlan(d, L.goalDraft(g), g, today);
      assert.deepEqual([back.title, back.area, back.target, back.unit, back.due, back.typeId], [g.title, g.area, g.target, g.unit, g.due, g.typeId]);
    }
    assert.deepEqual(["200", "1 500,50", "-50", "0", "abc", "12 €", ""].map(L.parseGoalAmount), [200, 1500.5, -50, null, null, 12, null]);
  });

  t("lot 62b : la ligne d'une série face à l'objectif de l'exercice", () => {
    const d = sport();
    sets(d, "2026-11-20", "dips", [6, 40]);
    const line = (value: number, load: number | null, last: string, id = "dips", kind: L.Exercise["kind"] = "reps") => L.goalLine(d, { measureTypeId: id, kind }, { value, load }, last, today);
    const last = "Dernière fois : 6 à 40\u00a0kg";
    assert.deepEqual(line(6, 42.5, last), { text: last, reached: false }); // sans objectif, rien ne change
    d.goals = [goal()];
    assert.deepEqual(line(6, 47.5, last), { text: `${last} (objectif\u00a0: 50)`, reached: false });
    for (const load of [50, 52.5]) assert.deepEqual(line(1, load, last), { text: "Objectif atteint avec cette série", reached: true });
    assert.equal(line(0, 50, last).reached, false); // sans répétition, elle ne compte pas
    assert.deepEqual([line(6, 40, "").text, line(6, 40, "Pas fait la dernière fois").text], ["Objectif\u00a0: 50\u00a0kg", "Pas fait la dernière fois (objectif\u00a0: 50\u00a0kg)"]);
    assert.equal(line(6, 60, last, "tractions").text, last);
    // Déjà atteint : la ligne redevient celle d'avant.
    d.goals = [goal({ target: 40 })];
    assert.deepEqual(line(6, 45, last), { text: last, reached: false });
    // Deux objectifs pour le même exercice : celui qui se compte comme la dernière série ; l'un ou l'autre peut être atteint.
    d.goals = [goal({ id: "r", unit: "", target: 20 }), goal()];
    assert.equal(line(6, 40, last).text, `${last} (objectif\u00a0: 50)`);
    assert.equal(line(6, null, "Dernière fois : 12 reps").text, "Dernière fois : 12 reps (objectif\u00a0: 20)");
    assert.equal(line(6, null, "").text, "Objectif\u00a0: 20\u00a0reps");
    assert.deepEqual([line(20, null, last).reached, line(19, 49, last).reached], [true, false]);
    d.goals = [goal({ unit: "km", target: 10, typeId: "course" })];
    assert.deepEqual([line(10_000, null, "", "course", "distance").reached, line(9999, null, "", "course", "distance").reached], [true, false]);
  });

  t("lot 62b bis : un chiffre suivi depuis un départ, qui baisse ou qui monte", () => {
    const at = (list: [string, number][]) => list.map(([date, amount], i) => ({ id: `${i}`, date, amount }));
    const weight = (list: [string, number][], more: Partial<L.Goal> = {}) => L.goalView(empty(), goal({ title: "Peser 75 kg", area: "Santé", target: 75, start: 82, typeId: null, createdOn: "2026-09-10", amounts: at(list), ...more }), today);
    // Le défaut signalé : 82 noté pour 75 disait « Atteint ».
    const none = weight([]);
    assert.deepEqual([none.done, none.share, L.goalValue(none), L.goalMeasureLabel(none)], [false, 0, "encore 7\u00a0kg", "Départ\u00a0: 82\u00a0kg"]);
    assert.equal(weight([["2026-11-20", 82]]).done, false);
    const v = weight([["2026-10-01", 80], ["2026-11-10", 78], ["2026-11-20", 78.5]]);
    assert.deepEqual([v.current, v.share, L.goalHeading(v), L.goalMeasureLabel(v)], [78.5, 0.5, "Encore 3,5\u00a0kg", "Dernier chiffre\u00a0: 78,5\u00a0kg"]);
    assert.deepEqual([v.lastProgress, v.months.map((m) => m.value)], ["2026-11-10", [null, 82, 80, 78.5]]); // remonter n'est pas un progrès
    // Rythme : 3,5 kg en 76 jours, il en reste 3,5.
    assert.equal(v.eta, "2027-02-09");
    assert.equal(weight([["2026-10-01", 80], ["2026-11-20", 81]]).trouble, "arret");
    assert.equal(weight([["2026-11-20", 84]]).share, 0); // plus haut qu'au départ
    assert.deepEqual([75, 74.2, 75.1].map((x) => L.goalValue(weight([["2026-11-20", x]]))), ["Atteint", "Atteint", "encore 0,1\u00a0kg"]);
    assert.equal(weight([["2026-11-01", 75], ["2026-11-20", 76]]).done, false); // repris : plus atteint
    // Le même, en montant.
    const up = weight([["2026-11-20", 37]], { target: 40, start: 36, unit: "cm" });
    assert.deepEqual([up.done, up.share, L.goalValue(up), up.down], [false, 0.25, "encore 3\u00a0cm", false]);
    // La fiche : départ exigé pour un poids, facultatif ailleurs, jamais demandé en Sport ni en Finances.
    const plan = (p: Partial<L.GoalDraft>) => L.goalPlan(sport(), { ...L.NEW_GOAL, ...p }, null, today);
    const p = plan({ title: "Perdre du poids", aim: "75 kg" });
    assert.deepEqual([p.area, p.asksStart, p.canSave, p.wrong, p.say], ["Santé", true, false, false, "Écris d’où tu pars."]);
    const full = plan({ title: "Perdre du poids", aim: "75 kg", start: "82" });
    assert.deepEqual([full.start, full.canSave, full.say], [82, true, "De 82 à 75\u00a0kg. Tu notes où tu en es."]);
    assert.deepEqual(["82 cm", "beaucoup", "75 kg"].map((start) => plan({ title: "Poids", aim: "75 kg", start }).canSave), [false, false, false]);
    const books = plan({ title: "Lire", aim: "12 livres" });
    assert.deepEqual([books.area, books.asksStart, books.canSave, books.start], ["Perso", true, true, null]);
    assert.deepEqual([plan({ title: "Dips lestés", aim: "50 kg", start: "82" }).start, plan({ title: "Épargner", aim: "100 €", start: "5" }).asksStart], [null, false]);
    const back = L.goalPlan(empty(), L.goalDraft(v.goal), v.goal, today);
    assert.deepEqual([back.start, back.target, back.area, back.canSave], [82, 75, "Santé", true]);
    assert.deepEqual(L.GOAL_AREAS, ["Sport", "Santé", "Travail", "Finances", "Perso"]);
  });

  // ——— Lot 62d1 : le rythme et un rouge fiable ———
  const facts = (v: L.GoalView, day: string) => L.goalFacts(v, day).map((f) => `${f.label} : ${f.value}${f.bad ? " !" : ""}`.replace(/\u00a0/g, " "));
  const pay = (list: [string, number][]) => list.map(([date, amount], i) => ({ id: `${i}`, date, amount }));
  const money = (list: [string, number][], p: Partial<L.Goal> = {}) => goal({ title: "Épargne", area: "Finances", target: 10_000, unit: "€", typeId: null, due: "2027-12-31", createdOn: "2026-12-29", amounts: pay(list), ...p });
  const see = (g: L.Goal, day: string) => L.goalView(empty(), g, day);

  t("lot 62d1 : 834 € par mois, versés le 5 ou le 28, zéro jour rouge", () => {
    for (const on of ["05", "28"]) {
      const g = money(L.range("2027-01-01", "2027-12-31").filter((d) => d.endsWith(`-${on}`)).map((d) => [d, 834]));
      const red = L.range("2026-12-29", "2027-12-31").filter((d) => see(g, d).trouble);
      assert.deepEqual(red, [], `versé le ${on}`);
    }
  });

  t("lot 62d1 : épargne, le montant du mois, le retard et l'avance", () => {
    const month = (g: L.Goal, day: string) => { const m = L.goalThisMonth(see(g, day)); return m && `${m.now} sur ${m.need}`.replace(/\u00a0/g, " "); };
    assert.deepEqual([facts(see(money([]), "2026-12-29"), "2026-12-29"), month(money([]), "2026-12-29")], [["Il te faut : 834 € par mois, dès janvier"], null]);
    assert.deepEqual([month(money([["2027-01-05", 300]]), "2027-01-20"), facts(see(money([["2027-01-05", 300]]), "2027-01-20"), "2027-01-20")], ["300 sur 834 €", []]);
    // Fin du lot : janvier s'arrête à 500, février demande 864.
    const late = see(money([["2027-01-05", 500]]), "2027-02-02");
    assert.deepEqual([month(late.goal, "2027-02-02"), L.goalLate(late).replace(/\u00a0/g, " "), late.trouble, facts(late, "2027-02-02")], ["0 sur 864 €", "30 € de plus : il manquait 334 € en janvier.", "rythme", []]);
    // Un mois en cours déjà bon éteint le rouge sans attendre sa fin.
    assert.equal(see(money([["2027-01-05", 500], ["2027-02-01", 2500]]), "2027-02-02").trouble, null);
    const two = see(money([["2027-01-05", 500], ["2027-02-05", 800]]), "2027-03-02");
    assert.equal(L.goalLate(two).replace(/\u00a0/g, " "), "36 € de plus : il manquait 368 € depuis janvier.");
    // Une prime en janvier : du bonus, le montant ne descend pas, et un mois raté reste raté.
    const bonus = (list: [string, number][], day: string) => see(money([["2027-01-20", 1500], ...list]), day);
    assert.deepEqual([facts(bonus([], "2027-02-10"), "2027-02-10"), month(bonus([], "2027-02-10").goal, "2027-02-10")], [["Janvier : 1 500 sur 834 €", "En avance de : 666 €"], "0 sur 834 €"]);
    const small = bonus([["2027-02-10", 200]], "2027-03-10");
    assert.deepEqual([facts(small, "2027-03-10"), small.trouble], [["Février : 200 sur 834 € !", "En avance de : 32 €"], null]);
    // Un mois fini sans rien : « N'avance plus », jusqu'au prochain versement.
    const none = bonus([], "2027-03-10");
    assert.deepEqual([none.trouble, L.goalLate(none).replace(/\u00a0/g, " ")], ["arret", "16 € de plus : il manquait 168 € depuis février."]);
    assert.equal(bonus([["2027-03-05", 834]], "2027-03-10").trouble, null);
    // Créé le 15 : ce mois compte ; le 16 : le suivant. Pas de rouge avant la fin du premier mois.
    const born = (createdOn: string) => see(money([], { createdOn }), "2027-02-01");
    assert.deepEqual([born("2027-01-15").monthly!.first, born("2027-01-15").monthly!.base, born("2027-01-15").trouble], ["2027-01-01", 834, "arret"]);
    assert.deepEqual([born("2027-01-16").monthly!.first, born("2027-01-16").monthly!.base, born("2027-01-16").trouble], ["2027-02-01", 910, null]);
    // Montant négatif, dernier mois (il ne reste que ce qui manque), déjà épargné à la création.
    assert.equal(L.goalLate(see(money([["2027-01-05", 834], ["2027-01-20", -200]]), "2027-02-02")).replace(/\u00a0/g, " "), "18 € de plus : il manquait 200 € en janvier.");
    const last = L.range("2027-01-01", "2027-11-30").filter((d) => d.endsWith("-05")).map((d): [string, number] => [d, 834]);
    assert.equal(month(money(last), "2027-12-02"), "0 sur 826 €");
    const had = see(money([["2026-12-29", 4000]]), "2027-01-10").monthly!;
    assert.deepEqual([had.base, had.now, had.ahead], [500, 0, 0]);
    // Noté le jour même, pas plus qu'un mois : c'est le versement du mois.
    assert.equal(month(money([["2027-01-04", 834]], { createdOn: "2027-01-04" }), "2027-01-10"), "834 sur 834 €");
    // But baissé après coup : le montant se recalcule. Date déjà dans le mois : tout ce mois-ci.
    assert.equal(see(money([], { target: 6000 }), "2027-01-10").monthly!.base, 500);
    assert.equal(month(money([], { due: "2026-12-31" }), "2026-12-30"), "0 sur 10 000 €");
    // Atteint puis repris.
    assert.deepEqual([see(money([["2027-01-05", 10_000]]), "2027-02-02").done, see(money([["2027-01-05", 10_000], ["2027-02-01", -500]]), "2027-02-02").done], [true, false]);
    // Tout épargné dès la création, puis retiré : aucun montant infini.
    const taken = (day: string) => see(money([["2026-12-29", 10_000], ["2027-01-10", -500]]), day);
    assert.deepEqual([facts(taken("2027-01-20"), "2027-01-20"), month(taken("2027-02-02").goal, "2027-02-02")], [[], "0 sur 46 €"]);
    // Sans date : un mois fini sans rien, au lieu de 28 jours.
    const free = (list: [string, number][], day: string) => see(money(list, { due: null }), day).trouble;
    assert.deepEqual([free([["2027-01-02", 50]], "2027-02-28"), free([["2027-01-02", 50]], "2027-03-01")], [null, "arret"]);
    // Trois livres dans l'année : un mois vide n'est pas un retard, quatre si.
    const books = (list: [string, number][], day: string) => see(money(list, { title: "Lire", area: "Perso", target: 3, unit: "livres" }), day);
    assert.deepEqual([facts(books([], "2027-02-02"), "2027-02-02"), books([], "2027-04-30").trouble, books([], "2027-05-01").trouble, books([["2027-03-05", 1]], "2027-05-01").trouble], [["Il te faut : 1 livre tous les 4 mois"], null, "arret", null]);
  });

  /** Dips : 20 kg le 1er janvier, 30 kg à la mi-avril, 50 visés fin juin. */
  const dips = (load = 30, p: Partial<L.Goal> = {}, between: [string, number][] = [["2027-02-01", 22.5], ["2027-03-10", 27.5]]) => {
    const d = sport();
    for (const [day, kg] of [["2027-01-01", 20], ...between, ["2027-04-15", load]] as [string, number][]) sets(d, day, "dips", [6, kg]);
    return { d, g: goal({ createdOn: "2027-01-01", due: "2027-06-30", ...p }) };
  };

  t("lot 62d1 : « Il te faut », « Tu fais », « À ce rythme », et le rouge sous 80 % du chemin", () => {
    const day = "2027-04-15";
    const { d, g } = dips();
    const v = L.goalView(d, g, day);
    assert.deepEqual([facts(v, day), v.trouble, L.goalDue(v)], [["Il te faut : +8 kg par mois", "Tu fais : +3 kg par mois"], "rythme", "Pour juin 2027"]);
    d.goals = [g];
    assert.deepEqual(L.goalsTitle(L.goalAreas(d, day)[0], day).note, "À ce rythme\u00a0: 37\u00a0kg fin juin");
    // De 20 à 50, le seuil est à 44 : de chaque côté.
    const at = (due: string) => { const x = L.goalView(d, { ...g, due }, day); return [Math.round(x.forecast! * 10) / 10, x.trouble]; };
    assert.deepEqual([at("2027-09-07"), at("2027-09-08")], [[43.9, "rythme"], [44, null]]);
    assert.ok(L.inTime(L.goalView(d, { ...g, due: "2028-12-31" }, day)));
    // Moins de deux semaines : plus de rythme par mois. Sans date : comme avant.
    assert.deepEqual(facts(L.goalView(d, { ...g, target: 35, due: "2027-04-24" }, day), day).slice(0, 1), ["Il te reste : 5 kg et 9 jours"]);
    assert.deepEqual(facts(L.goalView(d, { ...g, due: day }, day), day)[0], "Il te reste : 20 kg, dernier jour");
    assert.deepEqual(facts(L.goalView(d, { ...g, due: null }, day), day), ["À ce rythme : en novembre"]);
    // Une date passée n'invente pas de rythme à tenir.
    assert.deepEqual(L.goalDue(L.goalView(d, { ...g, due: "2027-04-14" }, day)), "C’était pour le 14 avril 2027");
  });

  t("lot 62d1 : pas encore de recul, exercice abandonné, séances sans progrès", () => {
    const d = sport();
    const g = goal({ createdOn: "2026-12-29", due: "2027-06-30" });
    sets(d, "2026-12-29", "dips", [6, 20]);
    const at = (day: string) => L.goalView(d, g, day);
    assert.deepEqual([facts(at("2026-12-29"), "2026-12-29"), at("2026-12-29").trouble], [["Il te faut : +5 kg par mois", "Tu fais : à voir le 26 janvier"], null]);
    assert.deepEqual([at("2027-01-25").trouble, facts(at("2027-01-25"), "2027-01-25")[1]], [null, "Tu fais : à voir le 26 janvier"]);
    assert.deepEqual([at("2027-01-26").trouble, facts(at("2027-01-26"), "2027-01-26").slice(1)], ["arret", ["Tu fais : pas de dips depuis 4 semaines !"]]);
    // Des séances, mais au même poids : le dernier progrès, pas une absence.
    sets(d, "2027-01-20", "dips", [6, 20]);
    assert.deepEqual(facts(at("2027-01-26"), "2027-01-26").slice(1), ["Dernier progrès : il y a 4 semaines !"]);
    // D'anciennes séances donnent un rythme dès la création.
    const { d: old } = dips();
    assert.equal(facts(L.goalView(old, goal({ createdOn: "2027-04-15", due: "2027-06-30" }), "2027-04-15"), "2027-04-15")[1], "Tu fais : +3 kg par mois");
    // Voyelle et exercice réuni.
    d.measureTypes.push(type("abdos", "Abdos"), type("vieux", "Relevés", { mergedInto: "abdos", archived: true }));
    assert.equal(L.goalView(d, goal({ typeId: "vieux", unit: "", createdOn: "2026-12-01" }), "2027-01-26").absent, "pas d’abdos depuis 8 semaines");
    d.measureTypes.push(type("couche", "Développé couché"));
    assert.equal(L.goalView(d, goal({ typeId: "couche", createdOn: "2026-12-01" }), "2027-01-26").absent, "pas fait depuis 8 semaines");
  });

  t("lot 62d1 : deux semaines de vacances ne comptent ni dans le rythme, ni dans les 28 jours", () => {
    const { d, g } = dips();
    const plain = L.goalView(d, g, "2027-04-15").pace!;
    for (const day of L.range("2027-03-15", "2027-03-28")) d.daysOff[day] = "vacances";
    const rested = L.goalView(d, g, "2027-04-15").pace!;
    assert.equal(Math.round((rested / plain) * 90), Math.round((104 / 90) * 90)); // 104 jours, dont 14 de vacances
    const trouble = (day: string) => L.goalView(d, g, day).trouble;
    for (const day of L.range("2027-04-20", "2027-05-03")) d.daysOff[day] = "vacances";
    assert.notEqual(trouble("2027-05-26"), "arret"); // 41 jours, dont 14 de vacances
    assert.equal(trouble("2027-05-27"), "arret");
    // Un jour off n'est pas des vacances.
    for (const day of L.range("2027-04-20", "2027-05-03")) d.daysOff[day] = "off";
    assert.equal(trouble("2027-05-13"), "arret");
  });

  t("lot 62d1 : ce que répond la fiche, sans jamais bloquer « Créer »", () => {
    const day = "2026-12-29";
    const say = (d: Data, p: Partial<L.GoalDraft>, on = day) => { const x = L.goalPlan(d, { ...L.NEW_GOAL, ...p }, null, on); assert.ok(x.canSave); return [...x.lines.map((l) => `${l.text}${l.bad ? " !" : ""}`.replace(/\u00a0/g, " ")), ...(x.wiser ? [`Viser ${x.wiser}`] : [])]; };
    const { d } = dips();
    const aim = { title: "Dips lestés", aim: "50 kg", due: "juin 2027" };
    assert.deepEqual(say(d, aim, "2027-04-15"), ["Il te faut +8 kg par mois. Tu fais +3.", "À ce rythme : 37 kg fin juin 2027. !"]);
    assert.deepEqual(say(d, { ...aim, due: "2028" }, "2027-04-15"), ["Il te faut +1 kg par mois. Tu fais +3.", "À ce rythme, tu y es à temps."]);
    assert.deepEqual(say(d, { ...aim, aim: "30 kg" }, "2027-04-15"), ["Déjà atteint : meilleure charge, 30 kg."]);
    assert.deepEqual(say(d, { ...aim, due: "" }, "2027-04-15"), []);
    assert.deepEqual(say(d, aim, "2027-05-20"), ["Il te faut +15 kg par mois.", "Tu fais : pas de dips depuis 5 semaines. !"]);
    const save = { title: "Épargne", aim: "10 000 €", due: "fin 2027" };
    assert.deepEqual([say(empty(), save), say(empty(), save, "2027-01-10"), say(empty(), { ...save, due: "décembre 2026" }), say(empty(), { ...save, due: "janvier 2027" })], [["Il te faut 834 € par mois, dès janvier."], ["Il te faut 834 € par mois, dès ce mois-ci."], ["Il te faut 10 000 € ce mois-ci."], ["Il te faut 10 000 € en janvier."]]);
    // Poids : 0,7 % de 82 kg par semaine, soit 7 kg en 86 jours au plus vite (25 mars).
    const kilos = (due: string, p = {}) => say(empty(), { title: "Poids", aim: "75 kg", start: "82 kg", due, ...p });
    assert.deepEqual(kilos("février 2027"), ["Il te faut −3,5 kg par mois.", "Trop rapide : tu perdrais aussi du muscle. !", "Viser mars 2027"]);
    assert.deepEqual([kilos("24 mars 2027").length, kilos("25 mars 2027").length], [3, 1]);
    assert.deepEqual(kilos("mars 2027"), ["Il te faut −2,5 kg par mois."]);
    // Seulement un poids en kg qui baisse, dans Santé.
    assert.equal(kilos("février 2027", { area: "Perso" }).length, 1);
    assert.equal(kilos("février 2027", { aim: "90 kg" }).length, 1);
  });

  t("lot 62d1 : le champ en saisie reste au-dessus du bas de la feuille, qui grandit avec la réponse", () => {
    // Invisible sur le web, qui n'a pas de clavier : le bas mesuré doit être ajouté à la hauteur cachée.
    const ui = readFileSync(new URL("../src/components/ui.tsx", import.meta.url), "utf8");
    assert.match(ui, /useKeepFocusedInputVisible\(lift && lift \+ \(footer \? foot : 0\)/);
    assert.match(ui, /onLayout=\{\(e\) => setFoot\(/);
  });

  t("lot 62d1 : un poids qui baisse, jugé sur son chemin", () => {
    const v = (list: [string, number][]) => L.goalView(empty(), goal({ title: "Poids", area: "Santé", target: 75, start: 82, typeId: null, createdOn: "2027-01-01", due: "2027-04-30", amounts: pay(list) }), "2027-03-02");
    const good = v([["2027-02-01", 80], ["2027-03-01", 78]]);
    assert.deepEqual([facts(good, "2027-03-02"), good.trouble], [["Il te faut : −1,5 kg par mois", "Tu fais : −2 kg par mois"], null]);
    const slow = v([["2027-03-01", 81]]);
    assert.deepEqual([facts(slow, "2027-03-02"), slow.trouble], [["Il te faut : −3 kg par mois", "Tu fais : −0,5 kg par mois"], "rythme"]);
    const up = v([["2027-02-20", 81], ["2027-03-01", 83]]);
    assert.deepEqual(facts(up, "2027-03-02").slice(1), ["Tu fais : +0,5 kg par mois"]);
  });

  // ——— Lot 62d2 : la courbe jusqu'au but ———
  const chart = (d: L.Data, g: L.Goal, day: string, w = 361) => L.goalChart(d, L.goalView(d, g, day), day, w);
  const flat = (x: string) => x.replace(/\u00a0/g, " ");

  t("lot 62d2 : des dips en retard vont à 37 kg, en avance ils s'arrêtent sur la ligne", () => {
    const { d, g } = dips();
    const day = "2027-04-15";
    const c = chart(d, g, day);
    assert.equal(flat(c.ahead!.label!.text), "37 kg");
    assert.deepEqual(c.months.map((m) => m.text), ["janv.", "mars", "avr.", "juin"]);
    assert.match(flat(c.spoken), /Aujourd’hui : 30 kg\. Objectif : 50 kg\. À ce rythme : 37 kg fin juin$/);
    // Le chemin : du départ à la ligne d'arrivée, 60 % à mi-temps.
    assert.deepEqual([c.path[0], c.path.at(-1)], [[16, 128], [345, 32]]);
    assert.ok(Math.abs(c.path[10][1] - (128 - 0.6 * 96)) < 1);
    const good = chart(d, { ...g, due: "2028-12-31" }, day);
    assert.ok(good.ahead && !good.ahead.label && good.ahead.to[1] === good.finish && good.ahead.to[0] < 340);
    // Sans date : quatre mois, ni chemin ni arrivée.
    const none = chart(d, { ...g, due: null }, day);
    assert.deepEqual([none.months.length, none.path, none.ahead], [4, [], null]);
    // Plus de séance depuis 28 jours : pas d'arrivée annoncée. Date passée : la courbe continue jusqu'à aujourd'hui.
    assert.equal(chart(d, g, "2027-06-10").ahead, null);
    const late = chart(d, g, "2027-08-30");
    assert.deepEqual([late.ahead, late.done.at(-1)![0]], [null, 345]);
    assert.ok(late.path.at(-1)![0] < 300);
    // Créé aujourd'hui : un seul point, et déjà tout le chemin.
    const fresh = chart(d, { ...g, createdOn: day }, day);
    assert.deepEqual([fresh.done, fresh.path.length > 2], [[[16, 128]], true]);
  });

  t("lot 62d2 : en retard, deux rythmes voisins ne se lisent pas pareil", () => {
    const g = goal({ title: "Poids", area: "Santé", target: 75, start: 82, typeId: null, createdOn: "2027-01-01", due: "2028-01-01", amounts: pay([["2027-04-01", 80.8]]) });
    const v = L.goalView(empty(), g, "2027-04-02");
    assert.deepEqual([v.trouble, facts(v, "2027-04-02")], ["rythme", ["Il te faut : −0,6 kg par mois", "Tu fais : −0,4 kg par mois"]]);
  });

  t("lot 62d2 : l'épargne et les livres montent en marches, une par mois, jusqu'au but", () => {
    const rises = (c: L.GoalChart) => c.path.filter((p, i) => i && p[0] === c.path[i - 1][0] && p[1] < c.path[i - 1][1]).length;
    const c = chart(empty(), money([]), "2026-12-29");
    assert.deepEqual([rises(c), c.path.at(-1), c.months.map((m) => m.text)], [12, [345, 32], ["déc. 2026", "avr.", "août", "déc. 2027"]]);
    assert.deepEqual(chart(empty(), money([], { createdOn: "2026-08-26" }), "2026-12-29").months.map((m) => m.text), ["août 2026", "janv.", "juil.", "déc. 2027"]);
    assert.deepEqual(chart(empty(), money([], { due: "2029-12-31" }), "2026-12-29").months.map((m) => m.text), ["déc. 2026", "2028", "déc. 2029"]);
    // Trois livres dans l'année : trois marches, la dernière au bout.
    const three = chart(empty(), money([], { title: "Lire", target: 3, unit: "livres", area: "Perso" }), "2026-12-29");
    assert.deepEqual([rises(three), three.path.at(-1)], [3, [345, 32]]);
    // Une prime notée le jour même est déjà là : le chemin part d'elle.
    const start = chart(empty(), money([["2026-12-29", 5000]]), "2027-02-10");
    assert.equal(start.path[0][1], start.done[0][1]);
    // Reliés à une habitude, les livres suivent ses paliers : rien le premier mois.
    const d = empty();
    d.habits = [{ id: "lire", name: "Lire", perWeek: 7, archived: false, createdOn: "2027-01-01", ramp: { from: 5, to: 20, unit: "pages" } } as unknown as L.Habit];
    const { months: books } = L.plannedMonths(d, money([], { title: "Lire", target: 20, unit: "livres", area: "Perso", createdOn: "2027-01-01", habitId: "lire", habitFrom: "2027-01-01" }), "2027-01-01");
    assert.deepEqual([books.length, books[0].value, books.at(-1)!.value], [12, 0, 20]);
  });

  t("lot 62d2 : de 3 semaines à 3 ans, rien ne se colle ni ne se touche", () => {
    const line = (c: L.GoalChart): L.Spot[] => [[0, c.finish], [400, c.finish]];
    let drawn = 0;
    for (const width of [312, 345, 361, 552])
      for (const span of [21, 45, 90, 181, 365, 730, 1095])
        for (const part of [0, 0.1, 0.3, 0.5, 0.7, 0.9, 0.97, 1, 1.1])
          for (const [from, to] of [[20, 50], [82, 75], [0, 10_000], [0, 20]])
            for (const pace of [-0.1, 0, 0.3, 0.6, 0.85, 1, 1.6]) {
              const created = "2026-12-31";
              const past = Math.round(span * part);
              const day = L.addDays(created, past);
              const sum = from === 0;
              const at = (i: number) => Math.round((from + (to - from) * pace * (i / span)) * 10) / 10;
              const amounts: [string, number][] = [];
              for (let i = 3, before = from; i <= past; i += 4) {
                const v = at(i);
                if (sum ? v !== before : v > 0) amounts.push([L.addDays(created, i), sum ? Math.round((v - before) * 10) / 10 : v]);
                before = v;
              }
              const g = goal({ title: "Essai", area: sum ? "Finances" : "Santé", start: sum ? null : from, target: to, unit: to === 10_000 ? "€" : "kg", typeId: null, createdOn: created, due: L.addDays(created, span), amounts: pay(amounts) });
              const c = chart(empty(), g, day, width);
              const what = JSON.stringify({ width, span, part, from, to, pace });
              drawn++;
              assert.ok(c.done.length <= 6 && c.months.length <= 4, what);
              c.done.forEach((p, i) => assert.ok(!i || p[0] - c.done[i - 1][0] >= 16 - 1e-6, `points collés ${what}`));
              for (const p of [...c.done, ...c.path, ...(c.ahead ? [c.ahead.to] : [])]) assert.ok(p.every(Number.isFinite) && p[0] >= 0 && p[0] <= width && p[1] >= 31 && p[1] <= 129, `hors cadre ${what} ${p}`);
              const curve = c.ahead ? [...c.done, c.ahead.to] : c.done;
              assert.ok(!L.touches(c.aim, curve), `but sur la courbe ${what}`);
              const l = c.ahead?.label;
              if (c.ahead) assert.equal(!l, L.inTime(L.goalView(empty(), g, day)) || L.forecastValue(L.goalView(empty(), g, day)) === c.aim.text, `chiffre de l'arrivée ${what}`);
              if (l) assert.ok(!L.touches(l, curve) && !L.touches(l, line(c)) && Math.abs(l.y - c.aim.y) >= 12, `arrivée ${l.text} ${l.x} ${l.y} ${what}`);
              // Les mois ne se touchent pas non plus.
              const box = c.months.map((m) => { const n = m.text.length * 8; const a = m.align === "right" ? m.x - n : m.align === "center" ? m.x - n / 2 : m.x; return [a, a + n]; });
              box.forEach((b, i) => assert.ok(!i || b[0] >= box[i - 1][1], `mois collés ${what} ${JSON.stringify(c.months)}`));
            }
    assert.ok(drawn > 5000);
  });

  // ——— Lot 62e1 : « Ton plan » ———
  const nb = (x: string) => x.replace(/\u00a0/g, " ");
  const marks = (list: L.GoalMark[]) => list.map((m) => nb(`${m.when} ${m.value}`)).join(", ");
  const slot = (p: Partial<L.Slot>): L.Slot => ({ id: "s", date: "2027-01-07", start: "18:00", end: "19:00", title: "Pull A", habitId: null, ruleId: null, done: false, kind: "seance", ...p });
  const put = (d: Data, ...list: L.Slot[]) => list.forEach((s) => ((s.skipped ? d.skipped : d.slots)[s.date] ??= []).push(s));
  const plan = (d: Data, g: L.Goal, day: string) => L.goalAsk(d, L.goalView(d, g, day), day);

  t("lot 62e1 : « Voir mon plan » seulement quand Aube a quelque chose à proposer", () => {
    const asks = (p: Partial<L.GoalDraft>, d = sport()) => L.goalPlan(d, { ...L.NEW_GOAL, ...p }, null, today).asks;
    assert.deepEqual([asks({ title: "Dips", aim: "50 kg", due: "juin 2027" }), asks({ title: "Dips", aim: "50 kg" })], [true, false]);
    assert.deepEqual([asks({ title: "Épargne", aim: "10 000 €", due: "fin 2027" }), asks({ title: "Épargne", aim: "10 000 €" })], [true, false]);
    assert.deepEqual([asks({ title: "Poids", aim: "75 kg", start: "82 kg" }), asks({ title: "Poids", aim: "75 kg" }), asks({ title: "Tour de taille", aim: "80 cm", start: "90 cm" })], [true, false, false]);
    assert.deepEqual([asks({ title: "VAE" }), asks({ title: "Lire", aim: "20 livres", due: "fin 2027" }), asks({ title: "Lire", aim: "20 livres" }), asks({ title: "" })], [true, true, false, false]);
    // But déjà atteint : rien à prévoir. Modifier n'est pas créer.
    const d = sport();
    sets(d, "2026-11-20", "dips", [5, 60]);
    assert.equal(asks({ title: "Dips", aim: "50 kg", due: "juin 2027" }, d), false);
    assert.equal(L.goalPlan(sport(), L.goalDraft(goal({ due: "2027-06-30" })), goal(), today).asks, false);
  });

  t("lot 62e1 : épargne, une tâche par mois et le bon montant", () => {
    const g = money([]);
    const ask = plan(empty(), g, "2026-12-29")!;
    assert.deepEqual([nb(ask.fact), ask.question, ask.choices.map((c) => c.label)], ["834 € par mois, de janvier à décembre.", "Tu les mets de côté quel jour ?", ["Le 1er du mois", "Le 5", "Le 28"]]);
    assert.deepEqual([marks(ask.choices[1].marks), nb(ask.choices[1].says)], ["janv. 834, avr. 3 336, août 6 672, déc. 10 000 €", "« Mettre 834 € de côté » arrive dans tes tâches le 5 de chaque mois."]);
    const tasks = (g: L.Goal, day: string, on: number, d = empty()) => L.monthTasks(d, see(g, day), day, on).map((x) => nb(`${x.date} ${x.title.split(" de côté")[0]}`));
    const list = tasks(g, "2026-12-29", 5);
    assert.deepEqual([list.length, list[0], list.at(-1)], [12, "2027-01-05 Mettre 834 €", "2027-12-05 Mettre 826 €"]);
    // Jour déjà passé ce mois-ci : aujourd'hui. Date au milieu du dernier mois : pas après elle. Mois déjà payé : rien.
    const mid = money([], { createdOn: "2027-01-10", due: "2027-03-15" });
    assert.deepEqual([tasks(mid, "2027-01-10", 5).map((x) => x.slice(0, 10)), tasks(mid, "2027-01-10", 28).map((x) => x.slice(0, 10))], [["2027-01-10", "2027-02-05", "2027-03-05"], ["2027-01-28", "2027-02-28", "2027-03-15"]]);
    assert.equal(tasks(money([["2027-01-04", 834]]), "2027-01-10", 28)[0], "2027-02-28 Mettre 834 €");
    // Un seul mois, et à cheval sur deux ans.
    assert.equal(nb(plan(empty(), money([], { createdOn: "2027-12-02" }), "2027-12-02")!.fact), "10 000 € en décembre.");
    assert.equal(nb(plan(empty(), money([], { due: "2028-04-30" }), "2026-12-29")!.fact), "625 € par mois, de janvier 2027 à avril 2028.");
    // La somme des tâches tombe toujours juste.
    for (const [target, due] of [[10_000, "2027-12-31"], [999.99, "2027-05-31"], [7, "2027-06-30"]] as [number, string][]) {
      const sum = [...L.monthShares(see(money([], { target, due }), "2026-12-29"), "2026-12-29").values()].reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(sum - target) < 0.01, `${target} : ${sum}`);
    }
  });

  t("lot 62e1 : les tâches d'épargne suivent le montant du mois", () => {
    const day = "2027-02-02";
    const d = empty();
    const start = L.monthTasks(d, see(money([]), "2026-12-29"), "2026-12-29", 5);
    put(d, ...start.map((x) => slot({ ...x, kind: "tache", untimed: true, start: "", end: "", done: x.date < "2027-02" })));
    const changes = (list: [string, number][], p: Partial<L.Goal> = {}, on = day) => { d.goals = [money(list, p)]; return L.planChanges(d, on).map((x) => nb(`${x.id.split(":")[3]} ${x.skipped ? "-" : x.title}`)); };
    assert.deepEqual(changes([["2027-01-05", 834]]), []);
    // Fin du 62d1 : janvier s'arrête à 500, 864 dès février.
    const late = changes([["2027-01-05", 500]]);
    assert.deepEqual([late.length, late[0], late.at(-1)], [11, "2027-02 Mettre 864 € de côté", "2027-12 Mettre 860 € de côté"]);
    // Atteint en avance : mises de côté, pas effacées ; un chiffre corrigé les fait revenir.
    const all = changes([["2027-01-05", 10_000]]);
    assert.deepEqual([all.length, all.every((x) => x.endsWith(" -"))], [11, true]);
    // Une prime ne fait pas baisser le montant : ce sont les derniers mois qui n'en ont plus besoin.
    assert.deepEqual(changes([["2027-01-05", 2500]]), ["2027-10 Mettre 828 € de côté", "2027-11 -", "2027-12 -"]);
    // Titre réécrit à la main : il reste. Date repoussée : le même jour, au bout.
    d.slots["2027-02-05"][0].title = "Virement";
    assert.ok(!changes([["2027-01-05", 500]]).some((x) => x.startsWith("2027-02")));
    const more = L.addedMonths(d, money([["2027-01-05", 834]], { due: "2028-02-29" }), day);
    assert.deepEqual(more.map((x) => x.date), ["2028-01-05", "2028-02-05"]);
    assert.deepEqual(L.addedMonths(empty(), money([], { due: "2028-02-29" }), day), []);
  });

  t("lot 62e1 : trop lent, on ajoute une séance, un programme, ou on repousse la date", () => {
    const day = "2027-04-15";
    const { d, g } = dips();
    for (const x of ["2027-03-25", "2027-04-01", "2027-04-08"]) sets(d, x, "dips", [6, 27.5]);
    const pull = { ...d.programs[0], id: "q", name: "Pull A", exercises: d.programs[0].exercises.filter((e) => e.measureTypeId === "tractions") };
    d.programs.push(pull);
    put(d, slot({ id: "a", date: "2027-04-16", title: "Push A", programId: "p" }), slot({ id: "b", date: "2027-04-17", programId: "q" }), slot({ id: "c", date: "2027-04-24", programId: "q" }), slot({ id: "e", date: "2027-04-15", title: "Bas", programId: "q", done: true }), slot({ id: "f", date: "2027-04-22", title: "Bas", programId: "q" }));
    const ask = plan(d, g, day)!;
    assert.deepEqual([nb(ask.fact), ask.question], ["Tu fais des dips 1 fois par semaine. Tu gagnes 3 kg par mois. Il en faut 8.", "Tu changes quoi ?"]);
    assert.deepEqual(ask.choices.map((c) => c.label), ["Une 2e séance de dips par semaine", "Un nouveau programme avec Claude", "Garder mes séances, viser novembre 2027"]);
    assert.deepEqual(ask.choices[0].answer, { do: "seance", sessions: [{ id: "b", label: "Samedi, Pull A" }, { id: "f", label: "Jeudi 22 avril, Bas" }] });
    assert.deepEqual(ask.choices[2].answer, { do: "date", due: "2027-11-30" });
    // La date proposée est tenable au rythme du moment.
    assert.equal(L.goalView(d, { ...g, due: "2027-11-30" }, day).forecast, 50);
    // Déjà deux fois par semaine : une 3e. Trois fois : plus de séance à ajouter.
    for (const x of ["2027-03-22", "2027-03-29", "2027-04-05", "2027-04-12"]) sets(d, x, "dips", [6, 27.5]);
    assert.equal(plan(d, g, day)!.choices[0].label, "Une 3e séance de dips par semaine");
    for (const x of ["2027-03-20", "2027-03-27", "2027-04-03", "2027-04-10"]) sets(d, x, "dips", [6, 27.5]);
    assert.equal(plan(d, g, day)!.choices[0].label, "Un nouveau programme avec Claude");
    // Aucune séance à venir : la question reste, sans ce choix.
    const { d: none, g: same } = dips();
    assert.deepEqual([plan(none, same, day)!.choices.map((c) => c.answer.do), nb(plan(none, same, day)!.fact)], [["programme", "date"], "Tu fais des dips moins d’une fois par semaine. Tu gagnes 3 kg par mois. Il en faut 8."]);
    assert.ok(L.needsPlan(none, L.goalView(none, same, day), day));
    // Assez rapide, atteint, plus fait, et jamais fait.
    const calm = plan(none, { ...same, due: "2028-12-31" }, day)!;
    assert.deepEqual([calm.fact.endsWith("C’est assez."), calm.question, calm.choices.map((c) => c.label), L.needsPlan(none, L.goalView(none, { ...same, due: "2028-12-31" }, day), day)], [true, "Tu gardes ce rythme ?", ["Garder mes séances", "Un nouveau programme avec Claude"], false]);
    assert.equal(plan(none, { ...same, target: 30 }, day), null);
    assert.equal(nb(plan(none, same, "2027-05-20")!.fact), "Pas de dips depuis 5 semaines. Il te faut 15 kg par mois.");
    const fresh = plan(sport(), goal({ due: "2027-06-30" }), today)!;
    assert.deepEqual([nb(fresh.fact), fresh.question, fresh.choices.map((c) => c.answer.do)], ["Pas encore de dips. Il te faut 7 kg par mois.", "Tu commences comment ?", ["garder", "programme"]]);
  });

  t("lot 62e1 : les repères du chemin, à charger pour de vrai", () => {
    const d = sport();
    sets(d, "2027-01-01", "dips", [6, 20]);
    const at = (p: Partial<L.Goal>, day = "2027-01-01") => marks(L.sessionMarks(L.goalView(d, goal({ createdOn: "2027-01-01", due: "2027-06-30", ...p }), day), day, p.due ?? "2027-06-30"));
    assert.equal(at({}), "janv. 27,5, févr. 32,5, avr. 42,5, juin 50 kg");
    // Petit écart : jamais deux fois le même chiffre, ni le but avant la date. Plus d'un an : l'année est dite. Fin proche : rien.
    assert.equal(at({ target: 25 }), "févr. 22,5, juin 25 kg");
    assert.equal(at({ due: "2028-06-30" }).split(", ").at(-1), "juin 2028 50 kg");
    assert.equal(at({ due: "2027-01-10" }), "");
    for (const target of [21, 22.5, 30, 100, 300]) for (const due of ["2027-01-20", "2027-02-10", "2027-03-31", "2029-12-31"]) {
      const list = L.sessionMarks(L.goalView(d, goal({ createdOn: "2027-01-01", due, target }), "2027-01-01"), "2027-01-01", due);
      assert.ok(list.length >= 1 && list.length <= 4 && new Set(list.map((m) => m.value)).size === list.length && new Set(list.map((m) => m.when)).size === list.length, `${target} ${due} : ${marks(list)}`);
    }
  });

  t("lot 62e1 : la pesée, la première étape et son créneau libre", () => {
    const d = empty();
    const weight = goal({ title: "Poids", area: "Santé", target: 75, start: 82, typeId: null });
    assert.deepEqual([plan(d, weight, today)!.choices.map((c) => c.label), plan(d, weight, today)!.choices[0].says], [["Lundi", "Mercredi", "Samedi"], "« Me peser » arrive chaque lundi dans ton planning."]);
    const rule = (until: string | null) => [{ id: L.weighRuleId("g", "1"), until }] as unknown as L.RecurringRule[];
    const need = () => L.needsPlan(d, L.goalView(d, weight, today), today);
    assert.equal(need(), true);
    d.rules = rule(null);
    assert.equal(need(), false);
    d.rules = rule("2026-11-24");
    assert.equal(need(), true);
    d.rules = [];
    // Mercredi 25 : demain soir, puis samedi matin ; un créneau pris passe à l'heure suivante, puis au jour d'après.
    const vae = goal({ title: "VAE", area: "Travail", target: null, typeId: null, unit: "" });
    assert.deepEqual(plan(d, vae, today)!.choices.map((c) => c.label), ["Demain, 18:30 à 19:30", "Samedi, 10:00 à 11:00"]);
    put(d, slot({ id: "1", date: "2026-11-26" }), slot({ id: "2", date: "2026-11-26", start: "20:30", end: "21:00" }), slot({ id: "3", date: "2026-11-28", start: "09:00", end: "10:30" }));
    assert.deepEqual(plan(d, vae, today)!.choices.map((c) => c.label), ["Vendredi, 18:30 à 19:30", "Samedi, 14:00 à 15:00"]);
    // Une étape déjà faite : on cale la prochaine ; une étape calée, plus rien à demander.
    const going = { ...vae, steps: [{ id: "x", title: "Dossier", doneOn: "2026-11-20" }, { id: "y", title: "Livret", doneOn: null }] };
    assert.deepEqual([plan(d, going, today)!.question, plan(d, going, today)!.step, L.needsPlan(d, L.goalView(d, going, today), today)], ["Par quoi tu continues ?", "Livret", true]);
    put(d, slot({ id: L.stepSlotId("g", "y", "2026-11-28"), date: "2026-11-28", kind: "tache" }));
    assert.equal(L.needsPlan(d, L.goalView(d, going, today), today), false);
  });

  t("lot 62e1 : le message à Claude porte le but, la date et la charge du moment", () => {
    const { d, g } = dips();
    const aim = nb(L.claudeAim(d, L.goalView(d, g, "2027-04-15")));
    assert.equal(aim, "Mon but : 50 kg (Dips) pour juin 2027. Aujourd’hui, mon meilleur : 30 kg.");
    const text = L.askClaude(d, "2027-04-15", null, aim);
    assert.ok(text.includes(aim) && !text.includes("questions : objectif"));
    assert.ok(L.askClaude(d, "2027-04-15", null).includes("questions : objectif, nombre de semaines"));
  });

  // ——— Lot 62e2 : l'habitude qui mène à l'objectif ———
  const books = (p: Partial<L.Goal> = {}) => goal({ id: "b", title: "Lire", area: "Perso", target: 20, unit: "livres", typeId: null, due: "2027-12-31", createdOn: "2027-01-01", ...p });
  const reader = (p: Partial<L.Habit> = {}): L.Habit => ({ id: "lire", name: "Lire", perWeek: 7, archived: false, createdOn: "2027-01-01", after: "", ramp: { from: 5, to: 20, unit: "pages" }, pathFrom: null, anchored: false, pauses: [], ...p });
  const reading = (d: Data, pages: number, p: Partial<L.Goal> = {}, day = "2027-01-01", now = "10:00", hour = "21:00") => L.readingPlan(d, L.goalView(d, books(p), day), pages, hour, day, now);
  const stairs = (p: L.ReadingPlan) => p.steps.map((s) => `${s.pages} ${s.from} ${s.minutes} min`);
  /** Coche `id` chaque jour de `from` à `to`, sauf un jour sur `skip`. */
  const tick = (d: Data, from: string, to: string, skip = 0, id = "lire") => { for (let k = from, i = 1; k <= to; k = L.addDays(k, 1), i++) if (!skip || i % skip) (d.checks[k] ??= []).push(id); };

  t("lot 62e2 : la plus petite allure qui suffit, à 5, 10, 20 et 100 livres", () => {
    const plan20 = reading(empty(), 5);
    assert.deepEqual(stairs(plan20), ["5 2027-01-01 10 min", "10 2027-01-26 20 min", "20 2027-02-19 40 min"]);
    assert.deepEqual([nb(plan20.says), plan20.title, plan20.habit.fields.name, plan20.habit.fields.ramp, plan20.tooMuch], ["En lisant 9 jours sur 10, tu finis 20 livres de 300 pages.", "Lire 5 pages", "Lire", { from: 5, to: 20, unit: "pages" }, ""]);
    // Le départ suffit : pas d'escalier, la quantité reste dans le nom.
    const plan5 = reading(empty(), 5, { target: 5 });
    assert.deepEqual([stairs(plan5), plan5.habit.fields.name, plan5.habit.fields.ramp], [["5 2027-01-01 10 min"], "Lire 5 pages", null]);
    assert.deepEqual(stairs(reading(empty(), 20)), ["20 2027-01-01 40 min"]);
    assert.equal(reading(empty(), 5, { target: 100 }).tooMuch, "Il faudrait plus de 100 pages par jour. Baisse le but ou repousse la date.");
    // Deux mois : 5 livres et 4 livres dépassent, 1 livre passe.
    assert.deepEqual([5, 4].map((target) => reading(empty(), 5, { target, due: "2027-02-28" }).tooMuch.split(" pages")[0]), ["Il faudrait plus de 100", "Il faudrait 80"]);
    assert.equal(reading(empty(), 5, { target: 1, due: "2027-02-28" }).tooMuch, "");
    // Refait à part, jour par jour : le but est atteint, et 5 pages de moins ne suffiraient pas.
    const read = (from: number, to: number, days: number) => {
      let pages = 0;
      for (let i = 0; i < days; i++) { const held = Math.floor(i * 0.9 + 1e-9); pages += 0.9 * (to === from || held < 22 ? from : held < 44 ? L.rampSteps({ from, to })[1] : to); }
      return pages / 300 + 1e-9;
    };
    for (const target of [1, 5, 10, 20, 30]) for (const from of [5, 10, 20]) for (const [due, days] of [["2027-02-28", 59], ["2027-12-31", 365]] as [string, number][]) {
      const p = reading(empty(), from, { target, due });
      if (p.tooMuch) { assert.ok(read(from, 60, days) < target, `${target} depuis ${from}`); continue; }
      const to = p.habit.fields.ramp?.to ?? from;
      assert.ok(read(from, to, days) >= target && (to === from || read(from, to - 5, days) < target), `${target} livres depuis ${from} : ${to}`);
    }
    // Des livres déjà lus comptent.
    assert.equal(nb(reading(empty(), 5, { amounts: pay([["2027-01-01", 15]]) }).says), "En lisant 9 jours sur 10, tu finis 5 livres de 300 pages.");
  });

  t("lot 62e2 : « Livres » reconnu, et rien d'autre", () => {
    assert.deepEqual([books(), books({ unit: "", title: "Lire plus" }), books({ unit: "romans" }), books({ title: "Écrire", unit: "livres" }), books({ title: "Courses", unit: "€" }), books({ title: "Livrer", unit: "colis" })].map(L.isBooks), [true, true, true, false, false, false]);
  });

  t("lot 62e2 : l'habitude déjà là est reprise, son historique reste, le chemin repart à 0", () => {
    const d = empty();
    d.habits = [reader({ name: "Lire 20 pages", ramp: null, createdOn: "2026-11-01" })];
    for (const k of ["2026-12-05", "2026-12-12", "2026-12-20", "2026-12-28"]) tick(d, k, k);
    assert.equal(nb(L.readingFact(d, "2027-01-01")), "Tu as déjà « Lire 20 pages », faite 1 jour sur 7.");
    const p = reading(d, 5);
    assert.deepEqual([p.habit.base?.id, p.habit.fields.name, p.habit.fields.pathFrom, p.needsStop, nb(p.says).endsWith("Tu repars à 0, ton historique reste.")], ["lire", "Lire", "2027-01-01", false, true]);
    // Déjà cochée aujourd'hui : ce jour-là était à l'ancienne allure.
    tick(d, "2027-01-01", "2027-01-01");
    assert.equal(reading(d, 5).habit.fields.pathFrom, "2027-01-02");
    assert.deepEqual([L.readingFact(empty(), today), L.readingHabit({ habits: [reader({ name: "Lecture" })] })?.id, L.readingHabit({ habits: [reader({ name: "Relire mes cours" })] })], ["", "lire", undefined]);
    // Arrêtée : reprise, pas doublée.
    d.habits[0].archived = true;
    assert.equal(L.readingFact(d, "2027-01-01"), "Tu reprends « Lire 20 pages », avec son historique.");
    // La 6e : il faut en arrêter une ; « Lire » parmi les cinq, non.
    const five = empty();
    five.habits = ["a", "b", "c", "d", "e"].map((id) => reader({ id, name: `Habitude ${id}`, ramp: null }));
    assert.equal(reading(five, 5).needsStop, true);
    five.habits[0].name = "Lire 10 pages";
    assert.equal(reading(five, 5).needsStop, false);
  });

  t("lot 62e2 : créée après 21:00, elle commence demain", () => {
    assert.deepEqual([reading(empty(), 5, {}, "2027-01-01", "20:59").first, reading(empty(), 5, {}, "2027-01-01", "21:00").first, reading(empty(), 5, {}, "2027-01-01", "21:01").first], ["2027-01-01", "2027-01-01", "2027-01-02"]);
    assert.equal(reading(empty(), 5, {}, "2027-01-01", "22:30").steps[0].from, "2027-01-02");
  });

  t("lot 62e2 : le titre et la durée suivent le palier, au 22e et au 23e jour fait", () => {
    const d = empty();
    d.habits = [reader()];
    const rule = { id: "habitude:lire:1", title: "Lire", start: "21:00", end: "21:10", habitId: "lire", kind: "tache", type: "daily", days: [], from: "2027-01-01" } as unknown as L.RecurringRule;
    d.rules = [rule];
    const block = (day: string) => L.plannedOccurrences(d, day, () => "x").map((s) => `${s.title} ${s.start}-${s.end}`)[0];
    tick(d, "2027-01-01", "2027-01-21");
    assert.equal(block("2027-01-22"), "Lire 5 pages 21:00-21:10"); // le 22e jour se fait encore à 5
    tick(d, "2027-01-22", "2027-01-22");
    assert.equal(block("2027-01-23"), "Lire 10 pages 21:00-21:20");
    // Blocs déjà créés : seuls ceux à venir, pas faits, venus d'une répétition et jamais réécrits changent.
    const s = (id: string, date: string, p: Partial<Slot> = {}) => slot({ id, date, title: "Lire 5 pages", start: "21:00", end: "21:10", habitId: "lire", ruleId: "habitude:lire:1", kind: "tache", ...p });
    put(d, s("hier", "2027-01-22"), s("demain", "2027-01-23"), s("fait", "2027-01-23", { done: true }), s("seul", "2027-01-23", { ruleId: null }), s("nom", "2027-01-24", { title: "Lire au lit" }), s("long", "2027-01-25", { end: "22:15" }), s("minuit", "2027-01-26", { start: "23:50", end: "23:59" }));
    assert.deepEqual(L.stageChanges(d, "2027-01-23").map((x) => `${x.id} ${x.title} ${x.end}`), ["demain Lire 10 pages 21:20", "long Lire 10 pages 22:15", "minuit Lire 10 pages 23:59"]);
    // Sans paliers, rien ne bouge.
    d.habits = [reader({ ramp: null })];
    assert.deepEqual([L.stageChanges(d, "2027-01-23"), block("2027-01-27")], [[], "Lire 21:00-21:10"]);
  });

  t("lot 62e2 : zéro rouge pendant toute la montée si elle est tenue", () => {
    // 9 jours sur 10, un livre noté chaque fois que 300 pages sont lues : jamais de rouge, but atteint à la date.
    for (const [target, from] of [[20, 5], [10, 5], [5, 5], [20, 20], [30, 10]]) {
      const p = reading(empty(), from, { target });
      const d = empty();
      d.habits = [reader({ name: p.habit.fields.name, ramp: p.habit.fields.ramp })];
      const g = books({ target, habitId: "lire", habitFrom: "2027-01-01", amounts: [] });
      let pages = 0, held = 0, noted = 0;
      for (let k = "2027-01-01", i = 1; k <= "2027-12-31"; k = L.addDays(k, 1), i++) {
        if (i % 10) {
          pages += p.habit.fields.ramp ? L.rampSteps(p.habit.fields.ramp)[L.stageAt(held)] : from;
          held++;
          (d.checks[k] ??= []).push("lire");
        }
        if (pages >= 300 * (noted + 1)) g.amounts.push({ id: `${++noted}`, date: k, amount: 1 });
        const v = L.goalView(d, g, k);
        assert.ok(!v.trouble && !L.goalFacts(v, k).some((f) => f.bad), `${target} livres, ${k} : ${v.trouble} ${JSON.stringify(L.goalFacts(v, k))}`);
      }
      assert.ok(noted >= target, `${noted} livres finis sur ${target}`);
    }
  });

  t("lot 62e2 : le mois se lit sur l'escalier, et le premier livre a sa date", () => {
    const d = empty();
    d.habits = [reader()];
    const g = (list: [string, number][] = []) => books({ habitId: "lire", habitFrom: "2027-01-01", amounts: pay(list) });
    const at = (list: [string, number][], day: string) => L.goalView(d, g(list), day);
    const jan = at([], "2027-01-10");
    assert.deepEqual([jan.monthly!.need, facts(jan, "2027-01-10").filter((x) => x.startsWith("Premier"))], [0, ["Premier livre fini : vers le 15 février"]]);
    // Sans habitude reliée, les parts égales du 62d1 demanderaient déjà 2 livres en janvier.
    assert.equal(L.goalView(d, books(), "2027-01-10").monthly!.need, 2);
    // La somme des mois de l'escalier fait le but.
    const needs = Array.from({ length: 12 }, (_, i) => at([], `2027-${String(i + 1).padStart(2, "0")}-01`).monthly!.base);
    assert.deepEqual([needs[0], needs.reduce((a, b) => a + b, 0)], [0, 20]);
    // Rouge : sous 80 % et au moins 2 livres de retard.
    const plannedBy = (m: number) => needs.slice(0, m).reduce((a, b) => a + b, 0);
    const p = plannedBy(5);
    assert.equal(at([["2027-05-20", p]], "2027-06-01").trouble, null);
    assert.equal(at([["2027-05-20", p - 1]], "2027-06-01").trouble, null);
    const slow = at([["2027-05-20", p - 3]], "2027-06-01");
    assert.equal(slow.trouble, "rythme");
    assert.equal(slow.forecast, Math.floor((20 * (p - 3)) / p));
    // Un livre de retard sur peu de livres : moins de 80 %, mais pas de rouge.
    const q = plannedBy(3);
    assert.ok((q - 1) / q < 0.8);
    assert.equal(at([["2027-03-20", q - 1]], "2027-04-01").trouble, null);
  });

  t("« Changer l'heure » d'une habitude ouvre sa prochaine activité pas faite, créée ou non", () => {
    const d = empty();
    const day = "2027-01-04";
    const r: RecurringRule = { id: "r", title: "Lire", start: "21:00", end: "21:10", habitId: "lire", kind: "tache", type: "daily", days: [], from: day };
    d.habits = [reader()];
    d.rules = [r];
    const next = () => { const s = L.nextOccurrence(d, r, day); return s && [s.id, s.date]; };
    assert.deepEqual(next(), ["r", day]);
    const s = { ...L.nextOccurrence(d, r, day)!, id: "s" };
    d.slots[day] = [s];
    assert.deepEqual(next(), ["s", day]);
    d.slots[day] = [{ ...s, done: true }];
    assert.deepEqual(next(), ["r", "2027-01-05"]);
    d.slots[day] = [];
    d.skipped[day] = [{ ...s, skipped: true }];
    assert.deepEqual(next(), ["r", "2027-01-05"]);
    d.rules = [];
    assert.equal(next(), undefined);
  });

  t("lot 62e2 : reliés dans les deux sens, « Voir mon plan » tant que rien n'y mène", () => {
    const d = empty();
    const day = "2027-01-31";
    const alone = L.goalView(d, books(), day);
    assert.deepEqual([L.planKind(alone, day), L.needsPlan(d, alone, day), L.goalHabitLine(d, books(), day)], ["livres", true, null]);
    d.habits = [reader({ createdOn: "2026-12-01" })];
    d.rules = [{ id: "r", title: "Lire", start: "21:00", end: "21:10", habitId: "lire", type: "daily", days: [], from: "2027-01-01" } as unknown as L.RecurringRule];
    const g = books({ habitId: "lire", habitFrom: "2027-01-01", amounts: pay([["2027-01-20", 2]]) });
    const line = (of = g, on = day) => L.goalHabitLine(d, of, on)!;
    assert.equal(line({ ...g, habitFrom: day }).held, "dès aujourd’hui");
    tick(d, "2027-01-01", "2027-01-30", 10);
    assert.deepEqual([nb(line().label), line().held, line().bad, line().week.length, line().week.at(-1)!.mark], ["Lire 10 pages, à 21:00", "27 jours sur 30", false, 7, "vide"]);
    // 70 % pile : pas rouge ; juste dessous, si. Moins d'une semaine : jamais.
    d.checks = {};
    tick(d, "2027-01-02", "2027-01-08");
    assert.deepEqual([line(g, "2027-01-11").held, line(g, "2027-01-11").bad, line(g, "2027-01-12").bad], ["7 jours sur 10", false, true]);
    assert.equal(line({ ...g, habitFrom: "2027-01-20" }, "2027-01-24").bad, false);
    const v = L.goalView(d, g, day);
    assert.deepEqual([L.needsPlan(d, v, day), nb(L.goalLead(v).label), L.goalLead(v).value], [false, "Mène à 20 livres", "2 finis"]);
    // Habitude arrêtée : l'objectif reste, et redemande un plan.
    d.habits[0].archived = true;
    assert.deepEqual([L.goalHabitLine(d, g, day), L.needsPlan(d, L.goalView(d, g, day), day)], [null, true]);
  });

  t("lot 62e2 : un autre chiffre, c'est l'utilisateur qui dit quelle habitude y mène", () => {
    const d = empty();
    const g = goal({ title: "Candidatures", area: "Travail", target: 60, unit: "candidatures", typeId: null, due: "2027-12-31", createdOn: "2027-01-01" });
    const ask = plan(d, g, "2027-01-01")!;
    assert.deepEqual([ask.kind, nb(ask.fact), ask.question, ask.choices.map((c) => [c.label, c.answer])], ["habitude", "Il te faut 5 candidatures par mois.", "Quelle habitude t’y mène ?", [["Une nouvelle habitude", { do: "habitude", id: null }]]]);
    d.habits = [reader()];
    assert.deepEqual(plan(d, g, "2027-01-01")!.choices.map((c) => c.label), ["Lire 5 pages", "Une nouvelle habitude"]);
  });
}
console.log(`${passed} groupes au total (avec lots 62a à 62e2)`);

// ——— Lot 63a : Semaine, sept lignes ———
{
  const mon = "2026-12-28"; // semaine à cheval sur deux mois et deux ans
  const thu = "2026-12-31"; // aujourd'hui
  const k = (i: number) => L.addDays(mon, i);
  const s = (title: string, i: number, extra: Partial<Slot> = {}): Slot => ({ id: title + i, date: k(i), start: "09:00", end: "10:00", title, habitId: null, ruleId: null, done: false, ...extra });
  const put = (d: Data, ...slots: Slot[]) => slots.forEach((x) => (d.slots[x.date] ??= []).push(x));
  const say = (x: L.WeekItem) => `${x.slot.title} ${x.state}${x.to ? ` ${x.to}` : ""}`;
  const lines = (d: Data, monday = mon, today = thu) => L.weekView(d, monday, today).days.map((x) => x.line.map(say));

  t("lot 63a : une ligne ne montre que ce qui sort de la routine, compté quand même", () => {
    const d = empty();
    const rule = (id: string, days: number[], extra = {}) => ({ id, title: id, start: "08:00", end: "08:30", habitId: null, type: "custom" as const, days, from: mon, ...extra });
    d.rules = [rule("Quatre", [1, 2, 3, 4]), rule("Cinq", [1, 2, 3, 4, 5]), { ...rule("Tous", []), type: "daily", from: k(4) }];
    for (let i = 0; i < 5; i++) put(d, s("Travail", i, { done: true }));
    for (let i = 0; i < 4; i++) put(d, s("Client", i, { done: true }));
    for (let i = 0; i < 7; i++) put(d, s("Mobilité", i, { kind: "seance", planId: "p" }));
    put(d, s("Lire", 0, { habitId: "h" }), s("Étirements", 0, { routineStep: "x" }));
    const shown = lines(d).map((l) => l.map((x) => x.split(" ")[0]));
    // Cinq jours : routine. Quatre : affiché. « Tous les jours » commencé vendredi reste de la routine ; une séance de programme s'affiche toujours.
    assert.deepEqual(shown, [["Quatre", "Client", "Mobilité"], ["Quatre", "Client", "Mobilité"], ["Quatre", "Client", "Mobilité"], ["Quatre", "Client", "Mobilité"], ["Mobilité"], ["Mobilité"], ["Mobilité"]]);
    const view = L.weekView(d, mon, thu);
    assert.deepEqual([view.days[0].routine, view.days[4].routine], [{ done: 1, total: 3 }, { done: 1, total: 3 }]);
    assert.equal(view.pct, L.weekPlan(d, mon, thu).pct); // tout compte encore dans « Planning tenu »
    assert.deepEqual(lines(empty()), [[], [], [], [], [], [], []]);
  });

  t("lot 63a : fait, raté, à venir ; par heure, sans heure à la fin", () => {
    const d = empty();
    put(d, s("Banque", 0, { untimed: true, start: "", end: "" }), s("Push", 0, { kind: "seance", start: "18:00" }), s("Garage", 0, { done: true, start: "12:30" }), s("Labo", 3, { start: "07:00" }), s("Pull", 3, { kind: "seance" }), s("Vélo", 4, { done: true }));
    d.sessionFails[thu] = ["Pull3"];
    assert.deepEqual(lines(d), [["Garage fait", "Push rate", "Banque rate"], [], [], ["Labo avenir", "Pull rate"], ["Vélo fait"], [], []]);
  });

  t("lot 63a : un raté recalé reste raté le jour prévu, le pourcentage ne bouge pas", () => {
    const d = empty();
    put(d, s("Push", 0, { kind: "seance", done: true }), s("Pull", 1, { kind: "seance" }));
    assert.equal(L.weekView(d, mon, thu).pct, 50);
    const moved = empty();
    put(moved, s("Push", 0, { kind: "seance", done: true }), s("Pull", 5, { kind: "seance", carried: 1, carriedFrom: k(1) }));
    assert.equal(L.weekView(moved, mon, thu).pct, 50);
    assert.deepEqual(lines(moved).map((l) => l.join()), ["Push fait", `Pull recale ${k(5)}`, "", "", "", "Pull avenir", ""]);
    // Remise à son jour : une seule fois, dans la ligne comme dans le compte.
    const back = empty();
    put(back, s("Pull", 1, { kind: "seance", carried: 1, carriedFrom: k(1) }));
    assert.deepEqual([lines(back)[1], L.weekPlan(back, mon, thu).days[1].total], [["Pull rate"], 1]);
    // Tâche reportée par Aube depuis lundi : ratée, à sa première ligne seulement ; dans le panneau, chaque jour manqué.
    const task = empty();
    put(task, s("Banque", 3, { untimed: true, start: "", end: "", carried: 3 }));
    assert.deepEqual(lines(task).slice(0, 4), [["Banque rate"], [], [], ["Banque avenir"]]);
    assert.deepEqual(L.weekView(task, mon, thu).days.map((x) => x.items.length), [1, 1, 1, 1, 0, 0, 0]);
    // Reportée depuis la semaine d'avant : lundi. Puis faite : lundi dit quand.
    put(task, s("Colis", 2, { untimed: true, start: "", end: "", carried: 4, done: true }));
    assert.deepEqual(lines(task)[0].sort(), ["Banque rate", `Colis recale ${k(2)}`]);
    // Tâche à heure fixe : son original reste, sa copie est placée samedi. Pas deux fois dans les lignes.
    const copy = empty();
    put(copy, s("Vidange", 0, { copied: true }), s("Vidange", 5, { copyOf: "Vidange0", carried: 2, carriedFrom: k(1) }));
    assert.deepEqual(lines(copy).map((l) => l.join()), [`Vidange recale ${k(5)}`, "", "", "", "", "Vidange avenir", ""]);
    // En attente aujourd'hui : encore ratée, donc à recaler.
    const waiting = empty();
    put(waiting, s("Vidange", 0, { copied: true }), s("Vidange", 3, { copyOf: "Vidange0", untimed: true, start: "", end: "", carried: 2, carriedFrom: k(1) }));
    assert.deepEqual(lines(waiting)[0], ["Vidange rate"]);
  });

  t("lot 63a : ce qui ne change pas de jour, et comment le reste en change", () => {
    const d = empty();
    const pull = s("Pull", 1, { kind: "seance" });
    assert.deepEqual([L.weekStuck(d, pull, thu), L.weekMove(d, pull, thu, "12:00")], [null, "trace"]);
    assert.equal(L.weekMove(d, s("Dentiste", 1, { kind: "rdv" }), thu, "12:00"), "trace");
    assert.equal(L.weekMove(d, s("Vidange", 1), thu, "12:00"), "copie");
    assert.equal(L.weekMove(d, s("Vidange", 5), thu, "12:00"), "simple");
    assert.deepEqual(["08:00", "12:00"].map((now) => L.weekMove(d, s("Pull", 3, { kind: "seance" }), thu, now)), ["simple", "trace"]);
    assert.equal(L.weekStuck({ ...d, workouts: [{ slotId: pull.id } as never] }, pull, thu), "notee");
    assert.equal(L.weekStuck({ ...d, measures: { [k(1)]: [{ slotId: pull.id } as never] } }, pull, thu), "notee");
    assert.equal(L.weekStuck(d, s("Banque", 3, { untimed: true, postponed: 3 }), thu), "reportee");
  });

  t("lot 63a : deux rangées au plus, le raté se cache en dernier", () => {
    const fit = (states: L.WeekItemState[], width = 100, room = 250) => L.fitLine(states.map(() => width), states, room, () => 30);
    assert.deepEqual(fit([]), { rows: [], hidden: 0 });
    assert.deepEqual(fit(["avenir"]), { rows: [[0]], hidden: 0 });
    assert.deepEqual(fit(["avenir", "avenir", "avenir", "avenir"]), { rows: [[0, 1], [2, 3]], hidden: 0 });
    assert.deepEqual(fit(["fait", "avenir", "rate", "avenir", "fait"]), { rows: [[0, 1], [2, 3]], hidden: 1 });
    assert.deepEqual(fit(["fait", "avenir", "avenir", "avenir", "avenir", "rate"]), { rows: [[1, 2], [3, 5]], hidden: 2 });
    for (let n = 1; n <= 8; n++) {
      const all = Array.from({ length: n }, (_, i): L.WeekItemState => (i === n - 1 ? "rate" : i % 2 ? "avenir" : "fait"));
      const { rows, hidden } = fit(all);
      assert.ok(rows.length <= 2 && rows.flat().length + hidden === n && rows.flat().includes(n - 1), `${n} activités`);
    }
    // Un nom plus large que l'écran reste seul, coupé par « … ».
    assert.deepEqual(fit(["rate", "fait"], 900), { rows: [[0], [1]], hidden: 0 });
    // Vu en faisant le lot : « +1 » sans place après la première rangée écrasait les noms. La dernière activité descend avec lui.
    assert.deepEqual(L.fitLine([80, 60, 100, 270], ["avenir", "avenir", "avenir", "fait"], 280, () => 45), { rows: [[0, 1, 2], [3]], hidden: 0 });
    assert.deepEqual(L.fitLine([80, 60, 100, 300, 200], ["avenir", "avenir", "avenir", "avenir", "fait"], 280, () => 45), { rows: [[0, 1, 2], [3]], hidden: 1 });
    assert.deepEqual(L.fitLine([50, 235, 100, 90], ["avenir", "fait", "avenir", "avenir"], 280, () => 45), { rows: [[0, 2], [3]], hidden: 1 });
    assert.ok(L.textWidth("Mercredi", 16) > L.textWidth("Mardi", 16));
  });
}
t("lot 66 : un bloc de base déjà publié ne change plus", () => {
  const schema = readFileSync("src/db/schema.ts", "utf8");
  const block = (n: number, what: string) => `  if (version < ${n}) {\n    await inTransaction(db, async () => {\n      ${what}\n    });\n  }\n`;
  const published = block(31, "objectifs") + block(32, "départ");
  assert.deepEqual(changedBlocks(schema, schema), []);
  assert.deepEqual(changedBlocks(published, published + block(33, "tâches")), []);
  // Le 63b, tel qu'il allait partir : sa version 32 à la place de celle déjà publiée.
  assert.deepEqual(changedBlocks(published, block(31, "objectifs") + block(32, "tâches")), [32]);
  assert.deepEqual(changedBlocks(published, block(31, "objectifs")), [32]);
  // Le vrai fichier est bien découpé : un mot changé dans son dernier bloc se voit.
  assert.deepEqual(changedBlocks(schema, schema.replace("CREATE TABLE IF NOT EXISTS week_tasks", "CREATE TABLE week_tasks")), [33]);
});

console.log(`${passed} groupes au total (avec lot 63a)`);

t("lot 57e2 : le mot « modèle » n'apparaît dans aucun texte de l'appli (textes seuls, pas les commentaires)", () => {
  const found: string[] = [];
  for (const f of readdirSync("src", { recursive: true, encoding: "utf8" }).filter((x) => /\.tsx?$/.test(x) && !x.endsWith(".d.ts"))) {
    const src = ts.createSourceFile(f, readFileSync(`src/${f}`, "utf8"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (n: ts.Node) => {
      const text = ts.isStringLiteralLike(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddleOrTemplateTail(n) ? n.text : "";
      if (/mod[èÈ]le/i.test(text.normalize("NFC"))) found.push(`${f} : ${text.trim().slice(0, 80)}`);
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  assert.deepEqual(found, []);
});
