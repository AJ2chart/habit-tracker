import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { applyGoalPlan, extendGoalPlan, syncGoalPlans } from "../src/db/goal-plan";
import { applyReadingPlan, linkHabit, syncStages } from "../src/db/goal-habit";
import { goalView, readingPlan, type GoalAnswer } from "../src/logic";

import {
  addHabit,
  addGoalAmount,
  addGoalStep,
  deleteGoalParts,
  saveGoal,
  setGoalRemoved,
  setGoalStepDone,
  archiveHabit,
  saveHabit,
  archiveProgram,
  saveOwnSession,
  addMeasure,
  addMeasures,
  addMeasureType,
  addNote,
  addRule,
  addSlot,
  archiveMeasureType,
  deleteMeasure,
  deleteNote,
  deleteSlot,
  ensureOccurrences,
  saveJournal,
  saveSleep,
  deleteSleep,
  saveMorning,
  saveProgram,
  saveSlotNote,
  saveTimedStep,
  setDaysOff,
  setHabitChecked,
  setFailCause,
  setHabitState,
  setSessionState,
  settleCause,
  addFailCause,
  setPlanValidated,
  setSlotDone,
  skipSlot,
  stopRepeating,
  stopRule,
  updateMeasure,
  updateMeasureType,
  updateNote,
  updateRule,
  updateSlotBlock,
  addCategory,
  archiveCategory,
  carryOverTasks,
  duplicateSlot,
  moveSlot,
  endRuleAfter,
  makeSlotRepeat,
  updateCategory,
  finishWorkout,
  importPlan,
  addNewPlanSession,
  removePlan,
  savePlanSessionEdit,
  savePlanSession,
  setPlanDeload,
  replacePlanSessions,
  saveProgramForSlot,
  saveProgramForComing,
  createFreeSession,
  keepFreeSession,
  setRetex,
  setExerciseType,
  saveWorkoutEdit,
  deleteSessionRecords,
  setWorkoutNote,
  setWorkoutRest,
  setWorkoutRpe,
  startWorkout,
  undoLastSet,
  correctSet,
  lastNotedSet,
  extendWorkout,
  addNotepadNote,
  updateNotepadNote,
  setNotepadPinned,
  deleteNotepadNote,
  saveRoutineDay,
  openRoutineSession,
  renameExercise,
  saveRoutineProgram,
  attachDoneBlocks,
  setRoutineStepDone,
  putBack,
} from "../src/db/actions";
import { climbOf, removedToday, toPlace, waitingToday, weekView, planWorkbook, readPlanFile, sheetRecap, checkProgramDraft, sessionDrafts, stepField, type ExerciseDraft, habitDraft, habitPlan, NEW_HABIT, type HabitDraft, buildNewPlan, EMPTY_WEEK, newTimes, placeSession, typicalWeek, NEW_EXERCISE, canResume, doneTitle, eveningSessions, partialLabel, sessionDone, sessionHistory as history58, CHECKIN_STEP, habitStep, serializeRoutine, PREPARE_DONE_KEY, preparedOf, prepareTags, prepareText, weekPlan, lateDays, doneBeforeRoutine, morningChecklist, parseRoutine, isRoutineHeld, routineSkips, isFreeSession, lastNotedExercise, sessionModels, buildXlsx, parsePlanSheet, planReimport, PLAN_SHEET_COLUMNS, INTERVAL_PRESETS, practicesBetween, dayFlow, parseProgram, timeAt, loadByHand, nextLoad, LOAD_TOUCHED, sessionsBetween, sessionHistory, todoItems, weeklyVolume, exerciseDetail, lastSets, doneExercises, setsDoneForSlot, addDays, mondayOf, sessionProgram, toKey } from "../src/logic";
import { addQuickNote } from "../src/db/quick-note";
import { dumpDatabase, restoreDatabase } from "../src/db/backup";
import { loadSettings, saveSettings } from "../src/db/settings";
import { loadData } from "../src/db/repo";
import { undoable } from "../src/db/undo";
import { addWeekTask, doneInWeek, moveInWeek, placeWeekTask, postponeWeekTask, removeInWeek, removeWeekTask } from "../src/db/week";
import { mergeExercises, undoMerge } from "../src/db/merge";
import { databaseKey, KeyLostError, openFailure, swapBase } from "../src/db/rescue";
import { DB_VERSION, migrate } from "../src/db/schema";

let passed = 0;
const t = async (name: string, fn: () => Promise<void> | void) => {
  await fn();
  passed++;
  console.log("ok -", name);
};

/** Base SQLite en mémoire, présentée comme celle d'expo-sqlite (sous-ensemble utilisé). */
function fakeDb() {
  const d = new DatabaseSync(":memory:");
  return {
    raw: d,
    async getFirstAsync<T>(sql: string, ...p: unknown[]) {
      return (d.prepare(sql).get(...(p as never[])) ?? null) as T | null;
    },
    async getAllAsync<T>(sql: string, ...p: unknown[]) {
      return d.prepare(sql).all(...(p as never[])) as T[];
    },
    async runAsync(sql: string, ...p: unknown[]) {
      const r = d.prepare(sql).run(...(p as never[]));
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    async execAsync(sql: string) {
      d.exec(sql);
    },
    async withTransactionAsync(fn: () => Promise<void>) {
      d.exec("BEGIN");
      try {
        await fn();
        d.exec("COMMIT");
      } catch (e) {
        d.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

const tables = (db: ReturnType<typeof fakeDb>) =>
  (db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
const version = (db: ReturnType<typeof fakeDb>) => (db.raw.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
const columns = (db: ReturnType<typeof fakeDb>, t: string) => (db.raw.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);

/**
 * Remet une base à jour dans sa forme v6 (tables des blocs et des règles telles que publiées
 * jusqu'en v6, sans les tables v7), pour tester les migrations depuis une vraie base ancienne.
 */
function toV6(db: ReturnType<typeof fakeDb>) {
  toV9(db);
  db.raw.exec(`DROP TABLE programs; DROP TABLE program_exercises; DROP TABLE days_off; DROP TABLE measure_types; DROP TABLE measures;
    DROP TABLE recurring_rules;
    CREATE TABLE recurring_rules (
      id TEXT PRIMARY KEY NOT NULL,
      title TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      habit_id TEXT,
      type TEXT NOT NULL CHECK (type IN ('daily', 'weekdays', 'custom')),
      days TEXT NOT NULL DEFAULT '[]',
      from_date TEXT NOT NULL,
      until_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    DROP TABLE slots;
    CREATE TABLE slots (
      id TEXT PRIMARY KEY NOT NULL,
      date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      title TEXT NOT NULL,
      habit_id TEXT,
      rule_id TEXT,
      done INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX idx_slots_date ON slots(date);
    PRAGMA user_version = 6;`);
}

/**
 * Remet une base à jour dans sa forme v7 : tables des blocs et des règles sans les colonnes v8
 * (bloc retiré, mesures à noter), données gardées.
 */
function toV7(db: ReturnType<typeof fakeDb>) {
  toV8(db);
  db.raw.exec(`
    ALTER TABLE slots DROP COLUMN skipped;
    ALTER TABLE slots DROP COLUMN measure_ids;
    ALTER TABLE recurring_rules DROP COLUMN measure_ids;
    PRAGMA user_version = 7;`);
}

/** Remet une base à jour dans sa forme v9 : sans la priorité épinglée (priority_slot), données gardées. */
/**
 * Remet une base à jour dans sa forme v11 : exercices en répétitions ou durée seulement (table telle que
 * publiée en v9), sans copies, programmes importés, séances réalisées ni charge des mesures.
 */
function toV11(db: ReturnType<typeof fakeDb>) {
  db.raw.exec(`
    DROP TABLE program_plans; DROP TABLE workouts;
    ALTER TABLE programs DROP COLUMN source_id; ALTER TABLE programs DROP COLUMN plan_id;
    ALTER TABLE measures DROP COLUMN load; ALTER TABLE measures DROP COLUMN seconds;
    ALTER TABLE slots DROP COLUMN plan_id;
    DELETE FROM program_exercises WHERE kind NOT IN ('reps', 'duree');
    CREATE TABLE pe9 (
      id TEXT PRIMARY KEY NOT NULL,
      program_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('reps', 'duree')),
      sets INTEGER NOT NULL CHECK (sets >= 1),
      target INTEGER NOT NULL CHECK (target >= 1),
      rest_sec INTEGER NOT NULL DEFAULT 0 CHECK (rest_sec >= 0),
      measure_type_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO pe9 SELECT id, program_id, position, name, kind, sets, target, rest_sec, measure_type_id, created_at FROM program_exercises;
    DROP TABLE program_exercises;
    ALTER TABLE pe9 RENAME TO program_exercises;
    CREATE INDEX idx_exercises_program ON program_exercises (program_id, position);
    PRAGMA user_version = 11;`);
}

/** Remet une base à jour dans sa forme v10 : sans catégories, report ni description de répétition, données gardées. */
function toV10(db: ReturnType<typeof fakeDb>) {
  toV11(db);
  db.raw.exec(`
    DROP TABLE categories;
    ALTER TABLE slots DROP COLUMN category_id; ALTER TABLE slots DROP COLUMN carried;
    ALTER TABLE recurring_rules DROP COLUMN category_id; ALTER TABLE recurring_rules DROP COLUMN note;
    DELETE FROM settings WHERE key = 'carry_from';
    PRAGMA user_version = 10;`);
}

function toV9(db: ReturnType<typeof fakeDb>) {
  toV10(db);
  db.raw.exec(`ALTER TABLE morning_entries DROP COLUMN priority_slot; PRAGMA user_version = 9;`);
}

/** Remet une base à jour dans sa forme v8 : sans programmes de séance ni lien program_id, données gardées. */
function toV8(db: ReturnType<typeof fakeDb>) {
  toV9(db);
  db.raw.exec(`
    DROP TABLE programs;
    DROP TABLE program_exercises;
    ALTER TABLE slots DROP COLUMN program_id;
    ALTER TABLE recurring_rules DROP COLUMN program_id;
    PRAGMA user_version = 8;`);
}

/** Base v6 réelle, avec des données de chaque sorte. */
async function v6Db() {
  const db = fakeDb();
  await migrate(db as never);
  toV6(db);
  db.raw.exec(`INSERT INTO habits (id, name) VALUES ('h1', 'Lecture');
    INSERT INTO habit_checks (habit_id, date) VALUES ('h1', '2026-11-30');
    INSERT INTO recurring_rules (id, title, start_time, end_time, habit_id, type, days, from_date) VALUES ('r1', 'Bureau', '09:00', '17:00', NULL, 'weekdays', '[]', '2026-11-01');
    INSERT INTO recurring_rules (id, title, start_time, end_time, habit_id, type, days, from_date, until_date) VALUES ('r2', 'Lire', '21:00', '21:30', 'h1', 'custom', '[1,3]', '2026-11-01', '2026-11-29');
    INSERT INTO slots (id, date, start_time, end_time, title, habit_id, rule_id, done, note) VALUES ('s1', '2026-11-30', '09:00', '17:00', 'Bureau', NULL, 'r1', 1, 'Dossier fini');
    INSERT INTO slots (id, date, start_time, end_time, title, habit_id, rule_id, done, note) VALUES ('s2', '2026-11-30', '12:00', '13:00', 'Déjeuner', NULL, NULL, 0, '');
    INSERT INTO journal_entries (date, mood, energy, text) VALUES ('2026-11-30', 3, 2, 'Soir #calme');
    INSERT INTO morning_entries (date, mood, energy, note, answers, priority_kept) VALUES ('2026-11-30', 2, 2, 'Priorité', '{"obstacle":"Fatigue"}', 2);
    INSERT INTO day_notes (id, date, time, text) VALUES ('n1', '2026-11-30', '10:00', 'Note');
    INSERT INTO settings (key, value) VALUES ('morning_enabled', '1');`);
  return db;
}

async function main() {
  await t("migration depuis une base vide, puis relancée sans effet", async () => {
    const db = fakeDb();
    await migrate(db as never);
    for (const n of ["morning_entries", "day_plans", "day_notes", "journal_entries", "sleep_entries"]) assert.ok(tables(db).includes(n), n);
    assert.equal(version(db), DB_VERSION);
    await migrate(db as never); // déjà à jour
    assert.equal(version(db), DB_VERSION);
  });

  await t("migration v12 → v13 : note de fin de séance ajoutée, séances gardées", async () => {
    const db = fakeDb();
    await migrate(db as never);
    db.raw.exec(`ALTER TABLE workouts DROP COLUMN note;
      INSERT INTO workouts (id, slot_id, date, program_id, plan_id, started_ms, duration_sec, rpe) VALUES ('w', 's', '2026-12-08', 'p', NULL, 0, 1814, 7);
      PRAGMA user_version = 12;`);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    assert.deepEqual({ ...(db.raw.prepare("SELECT duration_sec, rpe, note FROM workouts").get() as object) }, { duration_sec: 1814, rpe: 7, note: null });
  });

  await t("migration v16 → v17 : repos en cours gardé dans la séance, séances gardées", async () => {
    const db = fakeDb();
    await migrate(db as never);
    db.raw.exec(`ALTER TABLE workouts DROP COLUMN rest_end_ms; ALTER TABLE workouts DROP COLUMN rest_total_ms;
      INSERT INTO workouts (id, slot_id, date, program_id, plan_id, started_ms, duration_sec, rpe, note) VALUES ('w', 's', '2026-12-08', 'p', NULL, 0, NULL, NULL, 'x');
      PRAGMA user_version = 16;`);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    assert.deepEqual({ ...(db.raw.prepare("SELECT note, rest_end_ms, rest_total_ms FROM workouts").get() as object) }, { note: "x", rest_end_ms: null, rest_total_ms: null });
    await migrate(db as never); // relancée : sans effet
    assert.equal(version(db), DB_VERSION);
  });

  await t("migration d'une base v3 existante (données gardées)", async () => {
    const db = fakeDb();
    await migrate(db as never);
    toV6(db);
    db.raw.exec("DROP TABLE morning_entries; DROP TABLE day_plans; DROP TABLE day_notes; PRAGMA user_version = 3;");
    db.raw.exec("INSERT INTO journal_entries (date, mood, energy, text) VALUES ('2026-11-20', 3, 2, 'avant')");
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    const data = await loadData(db as never);
    assert.equal(data.journal["2026-11-20"].text, "avant");
    assert.deepEqual(data.morning, {});
    assert.deepEqual(data.notes, {});
  });

  await t("matin, soir, planning validé et notes : enregistrés et relus", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const day = "2026-11-25";
    await saveMorning(db as never, day, { mood: 3, energy: 1, note: "Intention #calme" });
    await saveMorning(db as never, day, { mood: 4, energy: 1, note: "Intention #calme" }); // mise à jour
    await saveJournal(db as never, day, { mood: 1, energy: 0, text: "Soirée #fatigue" });
    await setPlanValidated(db as never, day, true);
    await addNote(db as never, day, "14:30", "Réunion tendue #stress");
    await addNote(db as never, day, "09:05", "Café");
    let data = await loadData(db as never);
    assert.equal(data.morning[day].mood, 4);
    assert.equal(data.journal[day].text, "Soirée #fatigue");
    assert.ok(data.plans[day]);
    assert.deepEqual(data.notes[day].map((n) => n.time), ["09:05", "14:30"]); // dans l'ordre de l'heure
    await updateNote(db as never, data.notes[day][1].id, "Réunion OK");
    await deleteNote(db as never, data.notes[day][0].id);
    await setPlanValidated(db as never, day, false);
    data = await loadData(db as never);
    assert.deepEqual(data.notes[day].map((n) => n.text), ["Réunion OK"]);
    assert.equal(data.plans[day], undefined);
  });

  await t("textes extrêmes et beaucoup de notes", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const long = "é😀".repeat(20000);
    await saveMorning(db as never, "2026-11-25", { mood: null, energy: null, note: long });
    for (let i = 0; i < 500; i++) await addNote(db as never, "2026-11-25", "12:00", `n${i} ${long.slice(0, 50)}`);
    const data = await loadData(db as never);
    assert.equal(data.morning["2026-11-25"].note, long);
    assert.equal(data.notes["2026-11-25"].length, 500);
    assert.equal(new Set(data.notes["2026-11-25"].map((n) => n.id)).size, 500); // identifiants uniques
  });

  /** Base v5 réelle : schéma complet, puis table du matin remise comme en v4/v5. */
  const v5Db = () => {
    const db = fakeDb();
    return (async () => {
      await migrate(db as never);
      toV6(db);
      db.raw.exec(`DROP TABLE morning_entries;
        CREATE TABLE morning_entries (
          date TEXT PRIMARY KEY NOT NULL,
          mood INTEGER CHECK (mood BETWEEN 0 AND 4),
          energy INTEGER CHECK (energy BETWEEN 0 AND 4),
          note TEXT NOT NULL DEFAULT '',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        PRAGMA user_version = 5;`);
      return db;
    })();
  };

  await t("migration v5 → v6 sans perte : l'ancienne intention devient la priorité", async () => {
    const db = await v5Db();
    db.raw.exec(`INSERT INTO morning_entries (date, mood, energy, note) VALUES ('2026-11-20', 2, 1, 'Intention #calme');
      INSERT INTO morning_entries (date, mood, energy, note) VALUES ('2026-11-21', NULL, NULL, '');
      INSERT INTO journal_entries (date, mood, energy, text) VALUES ('2026-11-20', 3, 2, 'soir');`);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    const data = await loadData(db as never);
    assert.deepEqual(data.morning["2026-11-20"], { date: "2026-11-20", mood: 2, energy: 1, note: "Intention #calme", answers: {}, priorityKept: null, prioritySlot: null });
    assert.deepEqual(data.morning["2026-11-21"].answers, {});
    assert.equal(data.journal["2026-11-20"].text, "soir");
    await migrate(db as never); // relancée : rien ne bouge
    assert.equal((await loadData(db as never)).morning["2026-11-20"].note, "Intention #calme");
  });

  await t("réponses du matin et priorité tenue : enregistrées et relues sans s'écraser", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const day = "2026-11-26";
    await saveMorning(db as never, day, { mood: 3, energy: 2 });
    await saveMorning(db as never, day, { note: "Finir le dossier #travail" });
    await saveMorning(db as never, day, { answers: { obstacle: "Les réunions" } });
    await saveMorning(db as never, day, { answers: { gratitude: "Le café" } });
    let m = (await loadData(db as never)).morning[day];
    assert.deepEqual(m, { date: day, mood: 3, energy: 2, note: "Finir le dossier #travail", answers: { obstacle: "Les réunions", gratitude: "Le café" }, priorityKept: null, prioritySlot: null });
    // Humeur changée : la priorité et les réponses restent.
    await saveMorning(db as never, day, { mood: 1, energy: null });
    await saveMorning(db as never, day, { priorityKept: 1 });
    // Réponse vidée : effacée ; les autres restent.
    await saveMorning(db as never, day, { answers: { obstacle: "" } });
    m = (await loadData(db as never)).morning[day];
    assert.deepEqual(m, { date: day, mood: 1, energy: null, note: "Finir le dossier #travail", answers: { gratitude: "Le café" }, priorityKept: 1, prioritySlot: null });
    await saveMorning(db as never, day, { priorityKept: null });
    assert.equal((await loadData(db as never)).morning[day].priorityKept, null);
    // Bilan du soir sur un jour sans entrée du matin : ligne créée sans rien perdre.
    await saveMorning(db as never, "2026-11-27", { priorityKept: 2 });
    assert.deepEqual((await loadData(db as never)).morning["2026-11-27"], { date: "2026-11-27", mood: null, energy: null, note: "", answers: {}, priorityKept: 2, prioritySlot: null });
    // Valeur hors limites refusée par la base.
    await assert.rejects(saveMorning(db as never, day, { priorityKept: 3 as never }));
    assert.equal((await loadData(db as never)).morning[day].note, "Finir le dossier #travail");
    // Après un refus, les enregistrements suivants passent encore.
    await saveMorning(db as never, day, { priorityKept: 2 });
    assert.equal((await loadData(db as never)).morning[day].priorityKept, 2);
  });

  await t("deux champs du matin enregistrés en même temps : aucun ne se perd", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const day = "2026-11-28";
    await Promise.all([
      saveMorning(db as never, day, { answers: { a: "un" } }),
      saveMorning(db as never, day, { answers: { b: "deux" } }),
      saveMorning(db as never, day, { note: "priorité" }),
      saveMorning(db as never, day, { mood: 4, energy: 4 }),
      saveMorning(db as never, day, { answers: { c: "trois" } }),
    ]);
    const m = (await loadData(db as never)).morning[day];
    assert.deepEqual(m.answers, { a: "un", b: "deux", c: "trois" });
    assert.equal(m.note, "priorité");
    assert.equal(m.mood, 4);
  });

  await t("réponses abîmées dans la base ou textes extrêmes", async () => {
    const db = fakeDb();
    await migrate(db as never);
    db.raw.exec(`INSERT INTO morning_entries (date, note, answers) VALUES ('2026-11-01', 'x', 'pas du json');
      INSERT INTO morning_entries (date, note, answers) VALUES ('2026-11-02', 'y', '[1,2]');`);
    let data = await loadData(db as never);
    assert.deepEqual(data.morning["2026-11-01"].answers, {});
    assert.deepEqual(data.morning["2026-11-02"].answers, {});
    // Une réponse ajoutée remplace le contenu abîmé sans planter.
    await saveMorning(db as never, "2026-11-01", { answers: { obstacle: "ok" } });
    const long = "é😀\n\"'{}".repeat(20000);
    await saveMorning(db as never, "2026-11-03", { answers: { obstacle: long, "id avec espace": "x" } });
    data = await loadData(db as never);
    assert.deepEqual(data.morning["2026-11-01"].answers, { obstacle: "ok" });
    assert.equal(data.morning["2026-11-03"].answers.obstacle, long);
    assert.equal(data.morning["2026-11-03"].answers["id avec espace"], "x");
  });

  await t("sauvegarde v5 restaurée dans une base v6", async () => {
    const src = await v5Db();
    src.raw.exec(`INSERT INTO morning_entries (date, mood, energy, note) VALUES ('2026-11-20', 2, 1, 'Ancienne intention');
      INSERT INTO journal_entries (date, mood, energy, text) VALUES ('2026-11-20', 3, 2, 'soir');
      INSERT INTO settings (key, value) VALUES ('morning_enabled', '1');`);
    const dump = await dumpDatabase(src as never);
    assert.equal(dump.schemaVersion, 5);
    assert.equal("answers" in dump.tables.morning_entries[0], false);

    const dst = fakeDb();
    await migrate(dst as never);
    await saveMorning(dst as never, "2026-11-25", { note: "À remplacer", answers: { a: "b" }, priorityKept: 2 });
    await restoreDatabase(dst as never, JSON.parse(JSON.stringify(dump)));
    const data = await loadData(dst as never);
    assert.deepEqual(Object.keys(data.morning), ["2026-11-20"]);
    assert.deepEqual(data.morning["2026-11-20"], { date: "2026-11-20", mood: 2, energy: 1, note: "Ancienne intention", answers: {}, priorityKept: null, prioritySlot: null });
    assert.equal(data.journal["2026-11-20"].text, "soir");

    // Et une sauvegarde v6 garde réponses et bilans.
    await saveMorning(dst as never, "2026-11-20", { answers: { obstacle: "Fatigue" }, priorityKept: 0 });
    const dump6 = await dumpDatabase(dst as never);
    assert.equal(dump6.schemaVersion, DB_VERSION);
    const again = fakeDb();
    await migrate(again as never);
    await restoreDatabase(again as never, JSON.parse(JSON.stringify(dump6)));
    const m = (await loadData(again as never)).morning["2026-11-20"];
    assert.deepEqual([m.answers, m.priorityKept], [{ obstacle: "Fatigue" }, 0]);
  });

  await t("réglages enregistrés en même temps (renommer puis ajouter une question vite) : aucun ne se perd", async () => {
    const db = fakeDb();
    await migrate(db as never);
    await Promise.all([
      saveSettings(db as never, { morning_questions: '[{"id":"a","label":"Renommée"}]', morning_time: "07:00" }),
      saveSettings(db as never, { morning_questions: '[{"id":"a","label":"Renommée"},{"id":"b","label":"Ajoutée"}]' }),
      saveSettings(db as never, { reminder_enabled: "1" }),
    ]);
    const s = await loadSettings(db as never);
    assert.equal(s.morning_questions, '[{"id":"a","label":"Renommée"},{"id":"b","label":"Ajoutée"}]'); // le dernier gagne
    assert.equal(s.morning_time, "07:00");
    assert.equal(s.reminder_enabled, "1");
    // Après une erreur, les suivants passent encore.
    await assert.rejects(saveSettings(db as never, { x: null as never }));
    await saveSettings(db as never, { y: "ok" });
    assert.equal((await loadSettings(db as never)).y, "ok");
  });

  await t("lot 56a : arrêter une habitude pour une sixième, son historique reste", async () => {
    const db = fakeDb();
    await migrate(db as never);
    for (const name of ["A", "B", "C", "D", "E"]) await addHabit(db as never, name, 7);
    const c = (await loadData(db as never)).habits.find((h) => h.name === "C")!;
    await setHabitChecked(db as never, "2026-11-25", c.id, true);
    const before = await loadData(db as never);
    const today = "2026-11-26";
    const plan = habitPlan(before, { ...NEW_HABIT, name: "F", perWeek: 4 }, null, NEW_HABIT, today);
    assert.equal(plan.needsStop, true);
    const id = await saveHabit(db as never, plan, today, c.id);
    const data = await loadData(db as never);
    assert.deepEqual(data.habits.filter((h) => !h.archived).map((h) => h.name).sort(), ["A", "B", "D", "E", "F"]);
    assert.deepEqual([data.habits.find((h) => h.id === id)?.perWeek, data.habits.find((h) => h.id === c.id)?.archived, data.checks["2026-11-25"]], [4, true, [c.id]]);
  });

  await t("deux habitudes cochées coup sur coup et réglage changé en même temps : tout est gardé", async () => {
    const db = fakeDb();
    await migrate(db as never);
    await addHabit(db as never, "Lire", 7);
    await addHabit(db as never, "Courir", 7);
    const [a, b] = (await loadData(db as never)).habits;
    await Promise.all([
      setHabitChecked(db as never, "2026-11-25", a.id, true),
      setHabitChecked(db as never, "2026-11-25", b.id, true),
      saveSettings(db as never, { morning_time: "06:30" }),
      saveMorning(db as never, "2026-11-25", { note: "Tout garder" }),
    ]);
    const data = await loadData(db as never);
    assert.deepEqual([...data.checks["2026-11-25"]].sort(), [a.id, b.id].sort());
    assert.equal((await loadSettings(db as never)).morning_time, "06:30");
    assert.equal(data.morning["2026-11-25"].note, "Tout garder");
  });

  await t("migration v6 → v7 sans perte : blocs, règles et tout le reste gardés, nouveaux champs par défaut", async () => {
    const db = await v6Db();
    const before = JSON.parse(JSON.stringify((await dumpDatabase(db as never)).tables)) as Record<string, Record<string, unknown>[]>;
    assert.equal(version(db), 6);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    for (const n of ["days_off", "measure_types", "measures"]) assert.ok(tables(db).includes(n), n);
    const idx = (db.raw.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'measures'").all() as { name: string }[]).map((r) => r.name);
    assert.ok(idx.includes("idx_measures_date") && idx.includes("idx_measures_type"));
    for (const c of ["kind", "untimed", "reminder_min"]) assert.ok(columns(db, "slots").includes(c), c);
    for (const c of ["kind", "untimed", "reminder_min", "work"]) assert.ok(columns(db, "recurring_rules").includes(c), c);

    const data = await loadData(db as never);
    // Blocs et règles : mêmes données, avec les valeurs par défaut des nouveaux champs.
    assert.deepEqual(data.slots["2026-11-30"], [
      { id: "s1", date: "2026-11-30", start: "09:00", end: "17:00", title: "Bureau", habitId: null, ruleId: "r1", done: true, note: "Dossier fini", kind: "tache", untimed: false, reminderMin: null, measureIds: [], programId: null, categoryId: null, practice: null, carried: 0 },
      { id: "s2", date: "2026-11-30", start: "12:00", end: "13:00", title: "Déjeuner", habitId: null, ruleId: null, done: false, note: "", kind: "tache", untimed: false, reminderMin: null, measureIds: [], programId: null, categoryId: null, practice: null, carried: 0 },
    ]);
    assert.deepEqual(data.rules.find((r) => r.id === "r2"), {
      id: "r2", title: "Lire", start: "21:00", end: "21:30", habitId: "h1", type: "custom", days: [1, 3], from: "2026-11-01", until: "2026-11-29", kind: "tache", untimed: false, reminderMin: null, work: false, measureIds: [], programId: null, categoryId: null, practice: null, note: "",
    });
    // Tout le reste est identique, ligne par ligne, à avant la migration ; blocs, règles et matins gardent toutes leurs colonnes.
    const after = JSON.parse(JSON.stringify((await dumpDatabase(db as never)).tables)) as Record<string, Record<string, unknown>[]>;
    for (const [k, rows] of Object.entries(before)) {
      if (k === "slots" || k === "recurring_rules" || k === "morning_entries") assert.deepEqual(after[k].map((r) => Object.fromEntries(Object.keys(rows[0]).map((c) => [c, r[c]]))), rows, k);
      else if (k === "settings") assert.deepEqual(after[k].filter((r) => r.key !== "carry_from"), rows, k); // seul ajout : date de départ du report (v11)
      else assert.deepEqual(after[k], rows, k);
    }
    assert.ok(before.habits.length && before.slots.length && before.morning_entries.length && before.day_notes.length);
    assert.deepEqual([data.daysOff, data.measureTypes, data.measures], [{}, [], {}]);
    assert.equal((await loadSettings(db as never)).morning_enabled, "1");

    await migrate(db as never); // relancée : rien ne bouge
    assert.equal(version(db), DB_VERSION);
    assert.deepEqual(await loadData(db as never), data);
  });

  await t("migration v7 interrompue par une erreur : la base reste en v6, intacte, et l'erreur remonte", async () => {
    const db = await v6Db();
    // Table « measures » parasite sans colonne type_id : la création de l'index échoue en fin de bloc.
    db.raw.exec("CREATE TABLE measures (id TEXT PRIMARY KEY NOT NULL)");
    await assert.rejects(migrate(db as never));
    assert.equal(version(db), 6);
    assert.equal(columns(db, "slots").includes("kind"), false);
    assert.equal(columns(db, "recurring_rules").includes("work"), false);
    assert.equal(tables(db).includes("days_off"), false);
    assert.equal((db.raw.prepare("SELECT COUNT(*) AS n FROM slots").get() as { n: number }).n, 2);
    // Une fois le problème levé, la migration passe.
    db.raw.exec("DROP TABLE measures");
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    assert.equal((await loadData(db as never)).slots["2026-11-30"].length, 2);
  });

  await t("lot 18 : pratique d'un bloc (base v16) gardée par les blocs, les répétitions, la copie et la sauvegarde", async () => {
    const db = fakeDb();
    await migrate(db as never);
    assert.ok(columns(db, "slots").includes("practice") && columns(db, "recurring_rules").includes("practice"));
    // Une base v15 passe en v16 sans rien perdre ; la migration relancée ne casse rien.
    db.raw.exec("ALTER TABLE slots DROP COLUMN practice; ALTER TABLE recurring_rules DROP COLUMN practice; PRAGMA user_version = 15;");
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    assert.ok(columns(db, "slots").includes("practice"));
    const day = "2026-12-01";
    let data = await loadData(db as never);
    const r = await addRule(db as never, { title: "Méditation", start: "07:00", end: "07:10", habitId: null, type: "daily", days: [], from: day, kind: "tache", practice: "meditation:med-10" });
    const a = await addSlot(db as never, { date: day, start: "18:00", end: "18:30", title: "Étirements", habitId: null, practice: "stretching:stretching-8" }, data);
    const b = await addSlot(db as never, { date: day, start: "19:00", end: "19:30", title: "Lecture", habitId: null }, data);
    data = await loadData(db as never);
    await ensureOccurrences(db as never, data, day);
    data = await loadData(db as never);
    const by = (title: string) => data.slots[day].find((s) => s.title === title)!;
    assert.deepEqual([by("Méditation").ruleId, by("Méditation").practice], [r, "meditation:med-10"]);
    assert.equal(by("Étirements").practice, "stretching:stretching-8");
    assert.equal(by("Lecture").practice, null);
    // Modifier : seul ce qui est fourni change ; null retire la pratique.
    await updateSlotBlock(db as never, b, { practice: "fractionne:hiit-30-30" });
    await updateSlotBlock(db as never, a, { title: "Souplesse" });
    await updateSlotBlock(db as never, by("Méditation").id, { practice: null });
    data = await loadData(db as never);
    assert.deepEqual([by("Lecture").practice, by("Souplesse").practice, by("Méditation").practice], ["fractionne:hiit-30-30", "stretching:stretching-8", null]);
    await duplicateSlot(db as never, by("Souplesse"), data);
    data = await loadData(db as never);
    assert.deepEqual(data.slots[day].filter((s) => s.title === "Souplesse").map((s) => s.practice), ["stretching:stretching-8", "stretching:stretching-8"]);
    // Répétition modifiée « toutes » : la pratique suit ; omise, elle reste.
    await updateRule(db as never, r, { title: "Méditation", start: "07:00", end: "07:10", habitId: null, type: "daily", days: [], practice: "meditation:breath-478" }, "2026-12-02");
    await updateRule(db as never, r, { title: "Méditation", start: "07:00", end: "07:15", habitId: null, type: "daily", days: [] }, "2026-12-02");
    data = await loadData(db as never);
    assert.equal(data.rules.find((x) => x.id === r)!.practice, "meditation:breath-478");
    await ensureOccurrences(db as never, data, "2026-12-03");
    assert.equal((await loadData(db as never)).slots["2026-12-03"][0].practice, "meditation:breath-478");
    // Sauvegarde : aller-retour ; une sauvegarde v15 (sans la colonne) se restaure sans pratique.
    const dump = await dumpDatabase(db as never);
    const copy = fakeDb();
    await migrate(copy as never);
    await restoreDatabase(copy as never, dump);
    assert.equal((await loadData(copy as never)).rules.find((x) => x.id === r)!.practice, "meditation:breath-478");
    const old = { ...dump, schemaVersion: 15, tables: { ...dump.tables, slots: dump.tables.slots.map(({ practice: _, ...x }) => x) } };
    await restoreDatabase(copy as never, old);
    assert.ok(Object.values((await loadData(copy as never)).slots).flat().every((s) => s.practice === null));
  });

  await t("lot 18b : bloc « Méditation » 07:00 tous les jours, lancé depuis Aujourd'hui : bloc coché, pratique dans l'Analyse, habitude de la tuile cochée", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const day = "2026-12-16";
    await addHabit(db as never, "Méditation", 7);
    let data = await loadData(db as never);
    const tileHabit = data.habits[0].id;
    await addRule(db as never, { title: "Méditation", start: "07:00", end: "07:10", habitId: null, type: "daily", days: [], from: day, kind: "tache", practice: "meditation:med-10" });
    for (const d of [day, "2026-12-17"]) {
      data = await loadData(db as never);
      await ensureOccurrences(db as never, data, d);
    }
    data = await loadData(db as never);
    const block = data.slots[day][0];
    assert.deepEqual([block.practice, block.done, block.habitId], ["meditation:med-10", false, null]);
    // Quitter sans terminer : l'écran n'enregistre rien (aucun appel) ; une durée invalide n'enregistre rien non plus.
    await assert.rejects(saveTimedStep(db as never, { date: day, time: "07:10", habitId: tileHabit, name: "Méditation", seconds: NaN, slotId: block.id }));
    data = await loadData(db as never);
    assert.deepEqual([data.slots[day][0].done, data.checks[day] ?? [], practicesBetween(data, day, day)], [false, [], []]);
    // « Terminer » : comme une pratique lancée depuis la tuile (habitude de la tuile), et le bloc coché.
    await saveTimedStep(db as never, { date: day, time: "07:10", habitId: tileHabit, name: "Méditation", seconds: 600, slotId: block.id });
    data = await loadData(db as never);
    assert.equal(data.slots[day][0].done, true);
    assert.deepEqual(data.checks[day], [tileHabit]);
    assert.deepEqual(practicesBetween(data, day, day).map((p) => [p.name, p.times, p.minutes]), [["Méditation", 1, 10]]);
    // Le lendemain, l'occurrence suivante n'est pas cochée ; sans habitude liée à la tuile, le bloc est coché quand même.
    assert.equal(data.slots["2026-12-17"][0].done, false);
    await saveTimedStep(db as never, { date: "2026-12-17", time: "07:10", habitId: null, name: "Méditation", seconds: 590, slotId: data.slots["2026-12-17"][0].id });
    data = await loadData(db as never);
    assert.deepEqual([data.slots["2026-12-17"][0].done, data.checks["2026-12-17"] ?? []], [true, []]);
    assert.equal(practicesBetween(data, day, "2026-12-17")[0].times, 2);
  });

  await t("blocs : type, sans heure, rappel ; règle liée au travail ; valeurs refusées", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const day = "2026-12-01"; // mardi
    let data = await loadData(db as never);
    const a = await addSlot(db as never, { date: day, start: "10:00", end: "11:00", title: "Dentiste", habitId: null, kind: "rdv", reminderMin: 60 }, data);
    // Sans heure : les heures fournies sont ignorées.
    const b = await addSlot(db as never, { date: day, start: "08:00", end: "09:00", title: "Courses", habitId: null, untimed: true }, data);
    const r = await addRule(db as never, { title: "Bureau", start: "09:00", end: "17:00", habitId: null, type: "weekdays", days: [], from: "2026-11-01", work: true, kind: "tache", reminderMin: 15 });
    await addRule(db as never, { title: "Révision", start: "", end: "", untimed: true, habitId: null, type: "daily", days: [], from: "2026-11-01", kind: "rdv" });
    data = await loadData(db as never);
    assert.equal(await ensureOccurrences(db as never, data, day), 2);
    // Bug vu au lot 13 (« Lecture » en double) : un second appel avec les mêmes données pas encore relues
    // ne doit pas recréer les répétitions déjà en base.
    assert.equal(await ensureOccurrences(db as never, data, day), 0);
    assert.equal((await loadData(db as never)).slots[day].filter((x) => x.ruleId).length, 2);
    data = await loadData(db as never);
    const by = (id: string) => data.slots[day].find((s) => s.id === id || s.title === id)!;
    assert.deepEqual([by(a).kind, by(a).untimed, by(a).reminderMin], ["rdv", false, 60]);
    assert.deepEqual([by(b).start, by(b).end, by(b).untimed, by(b).kind, by(b).reminderMin], ["", "", true, "tache", null]);
    // Lot 10 : la ligne « + » de « Sans horaire » ajoute une tâche sans catégorie.
    assert.equal(by(b).categoryId ?? null, null);
    assert.deepEqual([by("Bureau").ruleId, by("Bureau").kind, by("Bureau").reminderMin], [r, "tache", 15]);
    assert.deepEqual([by("Révision").untimed, by("Révision").kind, by("Révision").start], [true, "rdv", ""]);
    assert.deepEqual(data.slots[day].map((s) => s.title).slice(0, 2).sort(), ["Courses", "Révision"]); // sans heure en tête
    assert.equal(data.rules.find((x) => x.id === r)!.work, true);

    // Modifier la règle depuis l'écran actuel (sans les nouveaux champs) : type, rappel et « travail » restent.
    await updateRule(db as never, r, { title: "Bureau B", start: "08:30", end: "16:30", habitId: null, type: "weekdays", days: [] }, "2026-12-02");
    let rule = (await loadData(db as never)).rules.find((x) => x.id === r)!;
    assert.deepEqual([rule.title, rule.start, rule.kind, rule.reminderMin, rule.work, rule.untimed], ["Bureau B", "08:30", "tache", 15, true, false]);
    // Et les changer quand ils sont fournis, rappel retiré compris.
    await updateRule(db as never, r, { title: "Bureau B", start: "", end: "", untimed: true, habitId: null, type: "weekdays", days: [], kind: "seance", reminderMin: null, work: false }, "2026-12-02");
    rule = (await loadData(db as never)).rules.find((x) => x.id === r)!;
    assert.deepEqual([rule.start, rule.untimed, rule.kind, rule.reminderMin, rule.work], ["", true, "seance", null, false]);

    // Modifier un bloc : seuls les champs fournis changent.
    await updateSlotBlock(db as never, a, { reminderMin: null });
    await updateSlotBlock(db as never, b, { untimed: false, start: "18:00", end: "18:30", kind: "seance" });
    data = await loadData(db as never);
    assert.deepEqual([by(a).reminderMin, by(a).kind, by(a).start], [null, "rdv", "10:00"]);
    assert.deepEqual([by(b).untimed, by(b).start, by(b).end, by(b).kind], [false, "18:00", "18:30", "seance"]);
    await updateSlotBlock(db as never, a, { untimed: true });
    data = await loadData(db as never);
    assert.deepEqual([by(a).untimed, by(a).start, by(a).end, by(a).kind], [true, "", "", "rdv"]);
    await assert.rejects(updateSlotBlock(db as never, a, { untimed: false })); // heures manquantes

    // Valeurs refusées : rien n'est écrit.
    const n = Object.values((await loadData(db as never)).slots).flat().length;
    await assert.rejects(addSlot(db as never, { date: day, start: "10:00", end: "11:00", title: "x", habitId: null, kind: "sieste" as never }, data));
    await assert.rejects(addSlot(db as never, { date: day, start: "10:00", end: "11:00", title: "x", habitId: null, reminderMin: -5 }, data));
    await assert.rejects(addSlot(db as never, { date: day, start: "10:00", end: "11:00", title: "x", habitId: null, reminderMin: 2.5 }, data));
    assert.equal(Object.values((await loadData(db as never)).slots).flat().length, n);
  });

  await t("jours off et vacances : pas de bloc lié au travail, blocs déjà créés retirés sans rien perdre", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const day = "2026-12-01"; // mardi
    const work = await addRule(db as never, { title: "Bureau", start: "09:00", end: "17:00", habitId: null, type: "weekdays", days: [], from: "2026-11-01", work: true });
    const work2 = await addRule(db as never, { title: "Réunion", start: "11:00", end: "12:00", habitId: null, type: "daily", days: [], from: "2026-11-01", work: true });
    const work3 = await addRule(db as never, { title: "Mails", start: "14:00", end: "14:30", habitId: null, type: "daily", days: [], from: "2026-11-01", work: true });
    await addRule(db as never, { title: "Sport", start: "18:00", end: "19:00", habitId: null, type: "daily", days: [], from: "2026-11-01" });

    // Jour marqué off avant la création des blocs : seul le sport est créé.
    await setDaysOff(db as never, ["2026-12-02"], "off");
    let data = await loadData(db as never);
    assert.deepEqual(data.daysOff, { "2026-12-02": "off" });
    await ensureOccurrences(db as never, data, "2026-12-02");
    assert.deepEqual((await loadData(db as never)).slots["2026-12-02"].map((s) => s.title), ["Sport"]);

    // Blocs créés, puis le jour passe en vacances : on retire ceux du travail pas faits, sans description ni mesure.
    await ensureOccurrences(db as never, await loadData(db as never), day);
    data = await loadData(db as never);
    const of = (rid: string) => data.slots[day].find((s) => s.ruleId === rid)!;
    await setSlotDone(db as never, of(work2), true); // fait : gardé
    await saveSlotNote(db as never, of(work3).id, "Prévenir l'équipe"); // décrit : gardé
    const type = await addMeasureType(db as never, { name: "Pas", unit: "", kind: "nombre" });
    const bureau = of(work).id;
    await setDaysOff(db as never, [day, "2026-12-03"], "vacances");
    data = await loadData(db as never);
    assert.deepEqual(data.slots[day].map((s) => s.title), ["Réunion", "Mails", "Sport"]);
    assert.deepEqual(data.daysOff, { "2026-12-02": "off", [day]: "vacances", "2026-12-03": "vacances" });
    // Rien n'est recréé tant que le jour est en vacances.
    assert.equal(await ensureOccurrences(db as never, data, day), 0);

    // Le jour redevient normal : le bloc du travail revient.
    await setDaysOff(db as never, [day], null);
    data = await loadData(db as never);
    assert.equal(data.daysOff[day], undefined);
    assert.equal(await ensureOccurrences(db as never, data, day), 1);
    data = await loadData(db as never);
    assert.deepEqual(data.slots[day].map((s) => s.title), ["Bureau", "Réunion", "Mails", "Sport"]);
    assert.notEqual(of(work).id, bureau);

    // Un bloc du travail avec une mesure attachée n'est pas retiré.
    await addMeasure(db as never, { date: day, typeId: type, value: 3000, time: "12:00", slotId: of(work).id });
    await setDaysOff(db as never, [day], "off");
    assert.deepEqual((await loadData(db as never)).slots[day].map((s) => s.title), ["Bureau", "Réunion", "Mails", "Sport"]);
    // Off ↔ vacances : la valeur change, pas de doublon.
    await setDaysOff(db as never, [day], "vacances");
    assert.equal((await loadData(db as never)).daysOff[day], "vacances");
    await assert.rejects(setDaysOff(db as never, ["2026-12-09"], "malade" as never));
    assert.equal((await loadData(db as never)).daysOff["2026-12-09"], undefined);
    await setDaysOff(db as never, [], "off"); // liste vide : rien
  });

  await t("mesures : types, saisie, modification, ordre, toutes ou aucune, bloc supprimé", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const day = "2026-12-01";
    const pompes = await addMeasureType(db as never, { name: "Pompes", unit: "rép.", kind: "nombre" });
    const medit = await addMeasureType(db as never, { name: "Méditation", unit: "", kind: "duree" });
    const fatigue = await addMeasureType(db as never, { name: "Fatigue", unit: "/10", kind: "echelle" });
    await assert.rejects(addMeasureType(db as never, { name: "x", unit: "", kind: "poids" as never }));
    const slot = await addSlot(db as never, { date: day, start: "18:00", end: "19:00", title: "Séance", habitId: null, kind: "seance" }, await loadData(db as never));

    const ids = await addMeasures(db as never, [
      { date: day, typeId: pompes, value: 25, time: "18:20", slotId: slot },
      { date: day, typeId: pompes, value: 20, time: "18:10", slotId: slot },
      { date: day, typeId: medit, value: 600, time: "07:00" },
    ]);
    assert.equal(ids.length, 3);
    await addMeasure(db as never, { date: "2026-11-30", typeId: fatigue, value: 7, time: "22:00" });
    let data = await loadData(db as never);
    assert.deepEqual(data.measures[day].map((m) => [m.time, m.value, m.slotId]), [["07:00", 600, null], ["18:10", 20, slot], ["18:20", 25, slot]]);
    assert.deepEqual(data.measureTypes.map((m) => [m.name, m.kind, m.archived]), [["Pompes", "nombre", false], ["Méditation", "duree", false], ["Fatigue", "echelle", false]]);
    assert.equal(data.measures["2026-11-30"][0].value, 7);

    // Une valeur invalide dans le lot : aucune mesure du lot n'est écrite.
    for (const bad of [NaN, Infinity, "12" as never])
      await assert.rejects(addMeasures(db as never, [{ date: day, typeId: pompes, value: 1, time: "19:00" }, { date: day, typeId: pompes, value: bad, time: "19:01" }]));
    // Échec au milieu de l'écriture (heure manquante) : transaction annulée.
    await assert.rejects(addMeasures(db as never, [{ date: day, typeId: pompes, value: 1, time: "19:00" }, { date: day, typeId: pompes, value: 2, time: null as never }]));
    assert.equal((await loadData(db as never)).measures[day].length, 3);
    assert.deepEqual(await addMeasures(db as never, []), []);

    await updateMeasure(db as never, ids[0], { value: 30.5, time: "18:25" });
    await assert.rejects(updateMeasure(db as never, ids[0], { value: NaN, time: "18:25" }));
    await deleteMeasure(db as never, ids[2]);
    await updateMeasureType(db as never, pompes, { name: "Pompes larges", unit: "répétitions" });
    await archiveMeasureType(db as never, fatigue);
    data = await loadData(db as never);
    assert.deepEqual(data.measures[day].map((m) => [m.time, m.value]), [["18:10", 20], ["18:25", 30.5]]);
    assert.deepEqual(data.measureTypes.map((m) => [m.name, m.unit, m.archived]), [["Pompes larges", "répétitions", false], ["Méditation", "", false], ["Fatigue", "/10", true]]);
    assert.equal(data.measures["2026-11-30"].length, 1); // historique d'un type archivé gardé

    // Bloc supprimé : ses mesures restent, détachées.
    await deleteSlot(db as never, slot);
    data = await loadData(db as never);
    assert.equal(data.slots[day], undefined);
    assert.deepEqual(data.measures[day].map((m) => m.slotId), [null, null]);
  });

  await t("lot 34 : jour de création d'une habitude, à l'heure du téléphone", async () => {
    const db = fakeDb();
    await migrate(db as never);
    await addHabit(db as never, "Lire", 7);
    const local = new Date(2026, 10, 5, 0, 30); // 5 nov. à 0 h 30, encore le 4 en temps universel à Paris
    db.raw.exec(`UPDATE habits SET created_at = '${local.toISOString().slice(0, 19).replace("T", " ")}'`);
    assert.equal((await loadData(db as never)).habits[0].createdOn, "2026-11-05");
  });

  await t("écritures simultanées (jour off, mesures, habitude, bloc supprimé) : aucune ne se perd", async () => {
    const db = fakeDb();
    await migrate(db as never);
    await addHabit(db as never, "Lire", 7);
    const h = (await loadData(db as never)).habits[0];
    const type = await addMeasureType(db as never, { name: "Km", unit: "km", kind: "nombre" });
    const doomed = await addSlot(db as never, { date: "2026-12-01", start: "", end: "", title: "À supprimer", habitId: null, untimed: true }, await loadData(db as never));
    await Promise.all([
      setDaysOff(db as never, ["2026-12-05", "2026-12-06"], "vacances"),
      addMeasures(db as never, [{ date: "2026-12-01", typeId: type, value: 5, time: "07:00" }, { date: "2026-12-01", typeId: type, value: 6, time: "07:30", slotId: doomed }]),
      setHabitChecked(db as never, "2026-12-01", h.id, true),
      deleteSlot(db as never, doomed),
      addMeasure(db as never, { date: "2026-12-02", typeId: type, value: 7, time: "07:00" }),
      saveSettings(db as never, { morning_time: "06:45" }),
    ]);
    const data = await loadData(db as never);
    assert.deepEqual(Object.keys(data.daysOff).sort(), ["2026-12-05", "2026-12-06"]);
    assert.deepEqual(data.measures["2026-12-01"].map((m) => [m.value, m.slotId]), [[5, null], [6, null]]);
    assert.equal(data.measures["2026-12-02"].length, 1);
    assert.deepEqual(data.checks["2026-12-01"], [h.id]);
    assert.equal(data.slots["2026-12-01"], undefined);
    assert.equal((await loadSettings(db as never)).morning_time, "06:45");
  });

  await t("sauvegarde v6 restaurée dans une base v7, et sauvegarde v7 complète", async () => {
    const src = await v6Db();
    const dump6 = await dumpDatabase(src as never);
    assert.equal(dump6.schemaVersion, 6);
    assert.equal("days_off" in dump6.tables, false);
    assert.equal("kind" in dump6.tables.slots[0], false);

    const dst = fakeDb();
    await migrate(dst as never);
    const type = await addMeasureType(dst as never, { name: "À remplacer", unit: "", kind: "nombre" });
    await addMeasure(dst as never, { date: "2026-12-01", typeId: type, value: 1, time: "08:00" });
    await setDaysOff(dst as never, ["2026-12-01"], "off");
    await restoreDatabase(dst as never, JSON.parse(JSON.stringify(dump6)));
    let data = await loadData(dst as never);
    assert.deepEqual(data.slots["2026-11-30"].map((s) => [s.id, s.kind, s.untimed, s.reminderMin]), [["s1", "tache", false, null], ["s2", "tache", false, null]]);
    assert.deepEqual(data.rules.map((r) => [r.id, r.work, r.kind]).sort(), [["r1", false, "tache"], ["r2", false, "tache"]]);
    assert.deepEqual([data.daysOff, data.measureTypes, data.measures], [{}, [], {}]); // remplacées par la sauvegarde (vide)
    assert.equal(data.morning["2026-11-30"].answers.obstacle, "Fatigue");
    assert.equal(data.journal["2026-11-30"].text, "Soir #calme");

    // Sauvegarde v7 : nouveaux champs et nouvelles tables, aller-retour à l'identique.
    const m = await addMeasureType(dst as never, { name: "Pompes", unit: "rép.", kind: "nombre" });
    const sl = await addSlot(dst as never, { date: "2026-12-01", start: "", end: "", title: "Séance", habitId: null, untimed: true, kind: "seance", reminderMin: 10 }, data);
    await addMeasures(dst as never, [{ date: "2026-12-01", typeId: m, value: 12.5, time: "18:00", slotId: sl }]);
    await addRule(dst as never, { title: "Bureau", start: "09:00", end: "17:00", habitId: null, type: "weekdays", days: [], from: "2026-11-01", work: true, reminderMin: 30 });
    await setDaysOff(dst as never, ["2026-12-24", "2026-12-25"], "vacances");
    const dump7 = await dumpDatabase(dst as never);
    assert.equal(dump7.schemaVersion, DB_VERSION);
    const again = fakeDb();
    await migrate(again as never);
    await restoreDatabase(again as never, JSON.parse(JSON.stringify(dump7)));
    data = await loadData(dst as never);
    assert.deepEqual(await loadData(again as never), data);
    assert.deepEqual(data.daysOff, { "2026-12-24": "vacances", "2026-12-25": "vacances" });
    assert.equal(data.measures["2026-12-01"][0].slotId, sl);
    // Une sauvegarde v7 est refusée par une base restée en v6 (version plus récente).
    await assert.rejects(restoreDatabase(src as never, JSON.parse(JSON.stringify(dump7))), /plus récente/);
  });

  await t("migration v7 → v8 sans perte : blocs retirés et mesures à noter par défaut", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const data0 = await loadData(db as never);
    const sl = await addSlot(db as never, { date: "2026-12-01", start: "", end: "", title: "Sac de sport", habitId: null, untimed: true, kind: "seance", reminderMin: 10 }, data0);
    const r = await addRule(db as never, { title: "Bureau", start: "09:00", end: "17:00", habitId: null, type: "weekdays", days: [], from: "2026-11-01", work: true, reminderMin: 15 });
    await setDaysOff(db as never, ["2026-12-24"], "vacances");
    toV7(db);
    assert.equal(version(db), 7);
    assert.equal(columns(db, "slots").includes("skipped"), false);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    const data = await loadData(db as never);
    assert.deepEqual(data.slots["2026-12-01"].map((s) => [s.id, s.untimed, s.kind, s.reminderMin, s.measureIds, s.skipped]), [[sl, true, "seance", 10, [], undefined]]);
    assert.deepEqual(data.rules.map((x) => [x.id, x.work, x.reminderMin, x.measureIds]), [[r, true, 15, []]]);
    assert.deepEqual([data.daysOff, data.skipped], [{ "2026-12-24": "vacances" }, {}]);
    await migrate(db as never); // relancée : rien ne bouge
    assert.deepEqual(await loadData(db as never), data);
  });

  await t("bloc retiré « juste aujourd'hui » et « ne plus répéter »", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const day = "2026-12-03"; // jeudi
    const r = await addRule(db as never, { title: "Sport", start: "18:00", end: "19:00", habitId: null, type: "daily", days: [], from: "2026-12-01" });
    const one = await addSlot(db as never, { date: day, start: "10:00", end: "11:00", title: "Unique", habitId: null }, await loadData(db as never));
    await ensureOccurrences(db as never, await loadData(db as never), day);
    let data = await loadData(db as never);
    const sport = data.slots[day].find((s) => s.ruleId === r)!;
    // Juste aujourd'hui : le bloc répété est mis de côté et n'est pas recréé ; le bloc unique est supprimé.
    await skipSlot(db as never, sport);
    await skipSlot(db as never, { id: one, ruleId: null });
    data = await loadData(db as never);
    assert.equal(data.slots[day], undefined);
    assert.deepEqual(data.skipped[day].map((s) => [s.id, s.skipped]), [[sport.id, true]]);
    assert.equal(await ensureOccurrences(db as never, data, day), 0);
    // Le lendemain, la répétition reprend.
    assert.equal(await ensureOccurrences(db as never, data, "2026-12-04"), 1);

    // Ne plus répéter depuis le 4 : ce bloc est retiré, la règle s'arrête la veille, les jours suivants sont vides.
    data = await loadData(db as never);
    const tomorrow = data.slots["2026-12-04"][0];
    await saveSlotNote(db as never, tomorrow.id, "Genou douloureux"); // une description ne l'empêche pas d'être retiré
    await ensureOccurrences(db as never, data, "2026-12-05");
    await stopRepeating(db as never, tomorrow);
    data = await loadData(db as never);
    assert.equal(data.rules[0].until, day);
    assert.equal(data.slots["2026-12-04"], undefined);
    assert.equal(data.skipped["2026-12-04"][0].note, "Genou douloureux"); // gardé en base, pas effacé
    assert.equal(data.slots["2026-12-05"], undefined); // occurrence à venir non faite retirée
    assert.equal(await ensureOccurrences(db as never, data, "2026-12-06"), 0);
    // Un bloc unique : « ne plus répéter » le supprime simplement.
    const u = await addSlot(db as never, { date: day, start: "", end: "", title: "Courses", habitId: null, untimed: true }, data);
    await stopRepeating(db as never, { id: u, ruleId: null, date: day });
    assert.equal((await loadData(db as never)).slots[day], undefined);
    // Les blocs retirés ne sont ni comptés ni cherchés.
    const s = await dumpDatabase(db as never);
    assert.ok(s.tables.slots.some((x) => x.skipped === 1));
  });

  await t("mesures à noter dans un bloc : enregistrées, recopiées par la répétition, modifiées, lues malgré un contenu abîmé", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const km = await addMeasureType(db as never, { name: "Km", unit: "km", kind: "nombre" });
    const duree = await addMeasureType(db as never, { name: "Durée", unit: "", kind: "duree" });
    const r = await addRule(db as never, { title: "Course", start: "07:00", end: "08:00", habitId: null, type: "daily", days: [], from: "2026-12-01", kind: "seance", measureIds: [km, duree, km] });
    const a = await addSlot(db as never, { date: "2026-12-03", start: "18:00", end: "19:00", title: "Tractions", habitId: null, measureIds: [duree] }, await loadData(db as never));
    await ensureOccurrences(db as never, await loadData(db as never), "2026-12-03");
    let data = await loadData(db as never);
    assert.deepEqual(data.rules[0].measureIds, [km, duree]); // sans doublon
    assert.deepEqual(data.slots["2026-12-03"].map((s) => [s.title, s.measureIds]), [["Course", [km, duree]], ["Tractions", [duree]]]);
    // Modifier depuis un écran qui ne connaît pas les mesures : elles restent ; fournies : elles changent.
    await updateRule(db as never, r, { title: "Course", start: "07:00", end: "08:00", habitId: null, type: "daily", days: [] }, "2026-12-04");
    assert.deepEqual((await loadData(db as never)).rules[0].measureIds, [km, duree]);
    await updateRule(db as never, r, { title: "Course", start: "07:00", end: "08:00", habitId: null, type: "daily", days: [], measureIds: [] }, "2026-12-04");
    await updateSlotBlock(db as never, a, { measureIds: [km] });
    await updateSlotBlock(db as never, a, { reminderMin: 10 }); // les mesures ne bougent pas
    data = await loadData(db as never);
    assert.deepEqual(data.rules[0].measureIds, []);
    assert.deepEqual(data.slots["2026-12-03"].find((s) => s.id === a)!.measureIds, [km]);
    // Contenu abîmé dans la base : liste vide, sans planter.
    db.raw.exec(`UPDATE slots SET measure_ids = 'pas du json' WHERE id = '${a}'; UPDATE recurring_rules SET measure_ids = '[1, "x", null]'`);
    data = await loadData(db as never);
    assert.deepEqual(data.slots["2026-12-03"].find((s) => s.id === a)!.measureIds, []);
    assert.deepEqual(data.rules[0].measureIds, ["x"]);
  });

  await t("sauvegarde v7 restaurée dans une base à jour", async () => {
    const src = fakeDb();
    await migrate(src as never);
    await addSlot(src as never, { date: "2026-12-01", start: "", end: "", title: "Sac", habitId: null, untimed: true, kind: "seance" }, await loadData(src as never));
    toV7(src);
    const dump = await dumpDatabase(src as never);
    assert.equal(dump.schemaVersion, 7);
    assert.equal("skipped" in dump.tables.slots[0], false);
    const dst = fakeDb();
    await migrate(dst as never);
    await restoreDatabase(dst as never, JSON.parse(JSON.stringify(dump)));
    const data = await loadData(dst as never);
    assert.deepEqual(data.slots["2026-12-01"].map((s) => [s.title, s.untimed, s.kind, s.measureIds, s.skipped]), [["Sac", true, "seance", [], undefined]]);
  });

  await t("migration v8 → v9 sans perte : programmes vides, blocs et règles sans programme", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const data0 = await loadData(db as never);
    await addSlot(db as never, { date: "2026-12-04", start: "18:00", end: "19:00", title: "Sport", habitId: null, kind: "seance", measureIds: ["x"] }, data0);
    await addRule(db as never, { title: "Course", start: "07:00", end: "07:30", habitId: null, type: "daily", days: [], from: "2026-12-01", kind: "seance" });
    toV8(db);
    assert.equal(columns(db, "slots").includes("program_id"), false);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    assert.ok(tables(db).includes("programs") && tables(db).includes("program_exercises"));
    const data = await loadData(db as never);
    assert.deepEqual(data.programs, []);
    assert.deepEqual(data.slots["2026-12-04"].map((s) => [s.title, s.kind, s.measureIds, s.programId]), [["Sport", "seance", ["x"], null]]);
    assert.equal(data.rules[0].programId, null);
  });

  await t("programmes : création, ordre des exercices, types de mesure repris, modification, valeurs refusées", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const pompesType = await addMeasureType(db as never, { name: "Pompes", unit: "répétitions", kind: "nombre" });
    const id = await saveProgram(db as never, {
      name: "  Haut du corps ",
      exercises: [
        { name: "pompes", kind: "reps", sets: 4, target: 15, restSec: 90 },
        { name: "Gainage", kind: "duree", sets: 3, target: 45, restSec: 45 },
        { name: "Tractions", kind: "reps", sets: 3, target: 8, restSec: 120 },
      ],
    });
    let data = await loadData(db as never);
    assert.equal(data.programs.length, 1);
    const p = data.programs[0];
    assert.equal(p.name, "Haut du corps");
    assert.deepEqual(p.exercises.map((e) => [e.name, e.kind, e.sets, e.target, e.restSec]), [
      ["pompes", "reps", 4, 15, 90],
      ["Gainage", "duree", 3, 45, 45],
      ["Tractions", "reps", 3, 8, 120],
    ]);
    // « pompes » reprend le type « Pompes » existant ; les autres sont créés, du bon genre.
    assert.equal(p.exercises[0].measureTypeId, pompesType);
    const gainage = data.measureTypes.find((m) => m.id === p.exercises[1].measureTypeId)!;
    assert.deepEqual([gainage.name, gainage.kind], ["Gainage", "duree"]);
    assert.equal(data.measureTypes.find((m) => m.id === p.exercises[2].measureTypeId)!.unit, "répétitions");

    // Modification : ordre changé, un exercice retiré ; aucun type de mesure en double.
    const typesBefore = data.measureTypes.length;
    await saveProgram(db as never, {
      id,
      name: "Haut",
      exercises: [
        { name: "Tractions", kind: "reps", sets: 4, target: 6, restSec: 150 },
        { name: "Pompes", kind: "reps", sets: 4, target: 15, restSec: 90 },
      ],
    });
    data = await loadData(db as never);
    assert.equal(data.programs[0].name, "Haut");
    assert.deepEqual(data.programs[0].exercises.map((e) => `${e.name} ${e.sets}×${e.target}`), ["Tractions 4×6", "Pompes 4×15"]);
    assert.equal(data.measureTypes.length, typesBefore);

    // Valeurs refusées : rien ne change.
    for (const bad of [
      { name: "  ", exercises: [] },
      { name: "X", exercises: [{ name: "", kind: "reps" as const, sets: 1, target: 1, restSec: 0 }] },
      { name: "X", exercises: [{ name: "A", kind: "reps" as const, sets: 0, target: 1, restSec: 0 }] },
      { name: "X", exercises: [{ name: "A", kind: "reps" as const, sets: 2, target: 1.5, restSec: 0 }] },
      { name: "X", exercises: [{ name: "A", kind: "duree" as const, sets: 2, target: 30, restSec: -1 }] },
      { name: "X", exercises: [{ name: "A", kind: "poids" as never, sets: 2, target: 30, restSec: 0 }] },
    ])
      await assert.rejects(saveProgram(db as never, { id, ...bad }));
    data = await loadData(db as never);
    assert.equal(data.programs[0].name, "Haut");
    assert.equal(data.programs[0].exercises.length, 2);

    await archiveProgram(db as never, id);
    data = await loadData(db as never);
    assert.equal(data.programs[0].archived, true);
  });

  await t("bloc et règle liés à un programme : enregistrés, recopiés par la répétition, modifiés, retirés", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const prog = await saveProgram(db as never, { name: "Jambes", exercises: [{ name: "Squats", kind: "reps", sets: 3, target: 20, restSec: 60 }] });
    let data = await loadData(db as never);
    const a = await addSlot(db as never, { date: "2026-12-04", start: "18:00", end: "19:00", title: "Séance", habitId: null, kind: "seance", programId: prog }, data);
    const rule = await addRule(db as never, { title: "Séance du soir", start: "19:00", end: "20:00", habitId: null, type: "daily", days: [], from: "2026-12-01", kind: "seance", programId: prog });
    data = await loadData(db as never);
    await ensureOccurrences(db as never, data, "2026-12-05");
    data = await loadData(db as never);
    assert.equal(data.slots["2026-12-04"][0].programId, prog);
    assert.equal(data.slots["2026-12-05"].find((s) => s.ruleId === rule)!.programId, prog);
    // Modifier autre chose ne change pas le programme ; le retirer explicitement, si.
    await updateSlotBlock(db as never, a, { reminderMin: 10 });
    data = await loadData(db as never);
    assert.equal(data.slots["2026-12-04"][0].programId, prog);
    await updateSlotBlock(db as never, a, { programId: null });
    await updateRule(db as never, rule, { title: "Séance du soir", start: "19:00", end: "20:00", habitId: null, type: "daily", days: [], kind: "seance" }, "2026-12-06");
    data = await loadData(db as never);
    assert.equal(data.slots["2026-12-04"][0].programId, null);
    assert.equal(data.rules[0].programId, prog);
    await updateRule(db as never, rule, { title: "Séance du soir", start: "19:00", end: "20:00", habitId: null, type: "daily", days: [], kind: "seance", programId: null }, "2026-12-06");
    data = await loadData(db as never);
    assert.equal(data.rules[0].programId, null);
  });

  await t("séance : chaque série notée comme mesure du bloc, bloc coché à la fin ; méditation notée et étape cochée", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const prog = await saveProgram(db as never, {
      name: "Haut du corps",
      exercises: [
        { name: "Pompes", kind: "reps", sets: 2, target: 15, restSec: 90 },
        { name: "Gainage", kind: "duree", sets: 1, target: 45, restSec: 45 },
      ],
    });
    let data = await loadData(db as never);
    const [pompes, gainage] = data.programs[0].exercises;
    const slot = await addSlot(db as never, { date: "2026-12-04", start: "18:00", end: "19:00", title: "Séance", habitId: null, kind: "seance", programId: prog }, data);
    await addMeasure(db as never, { date: "2026-12-04", typeId: pompes.measureTypeId!, value: 15, time: "18:02", slotId: slot });
    await addMeasure(db as never, { date: "2026-12-04", typeId: pompes.measureTypeId!, value: 12, time: "18:05", slotId: slot });
    await addMeasure(db as never, { date: "2026-12-04", typeId: gainage.measureTypeId!, value: 50, time: "18:08", slotId: slot });
    await setSlotDone(db as never, { id: slot, date: "2026-12-04", habitId: null }, true);
    data = await loadData(db as never);
    assert.deepEqual(data.measures["2026-12-04"].map((m) => [m.value, m.slotId === slot]), [[15, true], [12, true], [50, true]]);
    assert.equal(data.slots["2026-12-04"][0].done, true);

    // Méditation : type de durée créé au nom de l'étape (une seule fois), habitude et bloc liés cochés.
    await addHabit(db as never, "Méditation", 7);
    data = await loadData(db as never);
    const h = data.habits[0].id;
    const linked = await addSlot(db as never, { date: "2026-12-04", start: "", end: "", untimed: true, title: "Méditer", habitId: h }, data);
    await saveTimedStep(db as never, { date: "2026-12-04", time: "07:10", habitId: h, name: "Méditation", seconds: 600 });
    await saveTimedStep(db as never, { date: "2026-12-05", time: "07:10", habitId: h, name: "méditation", seconds: 312.4 });
    data = await loadData(db as never);
    const types = data.measureTypes.filter((m) => m.kind === "duree" && m.name.toLowerCase() === "méditation");
    assert.equal(types.length, 1);
    assert.deepEqual(data.measures["2026-12-04"].filter((m) => m.typeId === types[0].id).map((m) => m.value), [600]);
    assert.deepEqual(data.measures["2026-12-05"].map((m) => m.value), [312]);
    assert.ok(data.checks["2026-12-04"].includes(h));
    assert.equal(data.slots["2026-12-04"].find((s) => s.id === linked)!.done, true);
    // Durée nulle : l'étape est cochée sans mesure ; valeur invalide refusée sans rien cocher.
    await saveTimedStep(db as never, { date: "2026-12-06", time: "07:10", habitId: h, name: "Méditation", seconds: 0 });
    await assert.rejects(saveTimedStep(db as never, { date: "2026-12-07", time: "07:10", habitId: h, name: "Méditation", seconds: NaN }));
    data = await loadData(db as never);
    assert.equal(data.measures["2026-12-06"], undefined);
    assert.ok(data.checks["2026-12-06"].includes(h));
    assert.equal(data.checks["2026-12-07"], undefined);
    // S3 : tuile « Lancer » sans habitude liée : la pratique est enregistrée (type au nom de la tuile), rien n'est coché.
    await saveTimedStep(db as never, { date: "2026-12-08", time: "18:00", habitId: null, name: "Stretching", seconds: 360 });
    data = await loadData(db as never);
    const st = data.measureTypes.find((m) => m.kind === "duree" && m.name === "Stretching")!;
    assert.deepEqual(data.measures["2026-12-08"].map((m) => [m.typeId, m.value, m.slotId ?? null]), [[st.id, 360, null]]);
    assert.equal(data.checks["2026-12-08"], undefined);
  });

  await t("sauvegarde v8 restaurée dans une base v9, et programmes sauvegardés puis restaurés", async () => {
    const src = fakeDb();
    await migrate(src as never);
    await addSlot(src as never, { date: "2026-12-01", start: "", end: "", title: "Sac", habitId: null, untimed: true, kind: "seance" }, await loadData(src as never));
    toV8(src);
    const dump8 = await dumpDatabase(src as never);
    assert.equal(dump8.schemaVersion, 8);
    assert.equal(dump8.tables.programs, undefined);
    const dst = fakeDb();
    await migrate(dst as never);
    await restoreDatabase(dst as never, JSON.parse(JSON.stringify(dump8)));
    let data = await loadData(dst as never);
    assert.deepEqual(data.slots["2026-12-01"].map((s) => [s.title, s.programId]), [["Sac", null]]);

    const prog = await saveProgram(dst as never, { name: "Haut", exercises: [{ name: "Pompes", kind: "reps", sets: 4, target: 15, restSec: 90 }] });
    await updateSlotBlock(dst as never, data.slots["2026-12-01"][0].id, { programId: prog });
    const dump9 = await dumpDatabase(dst as never);
    assert.equal(dump9.schemaVersion, DB_VERSION);
    const again = fakeDb();
    await migrate(again as never);
    await restoreDatabase(again as never, JSON.parse(JSON.stringify(dump9)));
    data = await loadData(again as never);
    assert.deepEqual(data.programs.map((p) => [p.name, p.exercises.map((e) => e.name)]), [["Haut", ["Pompes"]]]);
    assert.equal(data.slots["2026-12-01"][0].programId, prog);
  });

  await t("v10 : priorité épinglée (bloc du planning), anciennes entrées intactes", async () => {
    const db = fakeDb();
    await migrate(db as never);
    // Base v9 : sans la colonne priority_slot, avec une priorité écrite et une réponse « reconnaissant ».
    toV9(db);
    db.raw.exec(`INSERT INTO morning_entries (date, mood, energy, note, answers, priority_kept) VALUES ('2026-12-01', 3, 2, 'Finir le rapport', '{"gratitude":"Le soleil"}', 2);`);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    assert.ok(columns(db, "morning_entries").includes("priority_slot"));
    let data = await loadData(db as never);
    assert.deepEqual(data.morning["2026-12-01"], { date: "2026-12-01", mood: 3, energy: 2, note: "Finir le rapport", answers: { gratitude: "Le soleil" }, priorityKept: 2, prioritySlot: null });

    // Épingler, changer, retirer ; les autres champs ne bougent pas.
    const day = "2026-12-06";
    const id = await addSlot(db as never, { date: day, start: "", end: "", title: "Dossier", habitId: null, untimed: true, kind: "tache" }, data);
    await saveMorning(db as never, day, { prioritySlot: id });
    await saveMorning(db as never, day, { energy: 3 });
    data = await loadData(db as never);
    assert.deepEqual(data.morning[day], { date: day, mood: null, energy: 3, note: "", answers: {}, priorityKept: null, prioritySlot: id });
    await saveMorning(db as never, day, { prioritySlot: null });
    data = await loadData(db as never);
    assert.equal(data.morning[day].prioritySlot, null);
    assert.equal(data.morning[day].energy, 3);

    // Sauvegarde et restauration gardent la priorité épinglée.
    await saveMorning(db as never, day, { prioritySlot: id });
    const dump = await dumpDatabase(db as never);
    const dst = fakeDb();
    await migrate(dst as never);
    await restoreDatabase(dst as never, JSON.parse(JSON.stringify(dump)));
    assert.equal((await loadData(dst as never)).morning[day].prioritySlot, id);
    await migrate(db as never); // relancée : rien ne bouge
    assert.equal(version(db), DB_VERSION);
  });

  await t("lot 15c : doublons d'exercices — import qui reprend l'exercice existant, fusion sans perte, nom fusionné reconnu", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const ex = (name: string) => ({ name, kind: "reps" as const, sets: 3, target: 10, restSec: 60 });
    const pull = await saveProgram(db as never, { name: "Pull", exercises: [ex("Pull ups"), ex("Tirage vertical"), ex("Face pull")] });
    let data = await loadData(db as never);
    const typeOf = (name: string) => data.measureTypes.find((t) => t.name === name && !t.archived)!.id;
    // Import avec tirets, majuscules et accents : « PULL-UPS » reprend « Pull ups » (rien de créé en double).
    const plan = parseProgram(JSON.stringify({ version: 1, nom: "Dos", semaines: 1, modeles: [{ id: "a", nom: "Dos A", exercices: [{ nom: "PULL-UPS", mode: "reps", series: 3, reps: 8 }, { nom: "Vertical Pull", mode: "reps", series: 3, reps: 10 }, { nom: "Fâce pull", mode: "reps", series: 3, reps: 12 }] }], seances: [{ semaine: 1, jour: "lundi", modele: "a" }] }));
    assert.ok(plan.ok);
    if (!plan.ok) return;
    await importPlan(db as never, plan.program, "2026-12-14");
    data = await loadData(db as never);
    const dosA = data.programs.find((p) => p.name === "Dos A")!;
    assert.equal(dosA.exercises[0].measureTypeId, typeOf("Pull ups"));
    assert.equal(dosA.exercises[2].measureTypeId, typeOf("Face pull"));
    const vertical = dosA.exercises[1].measureTypeId!;
    assert.notEqual(vertical, typeOf("Tirage vertical")); // noms différents : rien à deviner, fusion à la main
    // Des séries notées sous les deux noms, et un bloc qui garde « Vertical Pull » à noter.
    await addMeasures(db as never, [
      { date: "2026-12-14", typeId: vertical, value: 10, time: "18:00", load: 40 },
      { date: "2026-12-14", typeId: vertical, value: 9, time: "18:03", load: 40 },
      { date: "2026-12-10", typeId: typeOf("Tirage vertical"), value: 12, time: "18:00", load: 35 },
    ]);
    await addSlot(db as never, { date: "2026-12-15", start: "18:00", end: "19:00", title: "Dos", habitId: null, measureIds: [vertical, typeOf("Tirage vertical")] }, data);
    const into = typeOf("Tirage vertical");
    // Genres différents (répétitions / durée) : refusé, rien ne bouge.
    const plank = await saveProgram(db as never, { name: "Gainage", exercises: [{ name: "Planche", kind: "duree", sets: 3, target: 30, restSec: 30 }] });
    data = await loadData(db as never);
    await assert.rejects(mergeExercises(db as never, typeOf("Planche"), into));
    assert.ok(plank);
    await mergeExercises(db as never, vertical, into);
    data = await loadData(db as never);
    // Toutes les séries sous « Tirage vertical », dans l'ordre ; « Vertical Pull » archivé, fusionné.
    assert.deepEqual(Object.values(data.measures).flat().filter((m) => m.typeId === into).map((m) => m.value).sort(), [10, 12, 9]);
    assert.equal(Object.values(data.measures).flat().filter((m) => m.typeId === vertical).length, 0);
    const old = data.measureTypes.find((t) => t.id === vertical)!;
    assert.deepEqual([old.archived, old.mergedInto], [true, into]);
    // Le modèle importé pointe sur l'exercice gardé, sous son nom ; le bloc n'a plus qu'une fois « Tirage vertical ».
    const ex2 = data.programs.find((p) => p.name === "Dos A")!.exercises[1];
    assert.deepEqual([ex2.measureTypeId, ex2.name], [into, "Tirage vertical"]);
    assert.deepEqual(data.slots["2026-12-15"][0].measureIds, [into]);
    // Fusionner dans un exercice déjà fusionné, ou deux fois : refusé.
    await assert.rejects(mergeExercises(db as never, vertical, into));
    await assert.rejects(mergeExercises(db as never, typeOf("Pull ups"), vertical));
    // Un nouvel import qui dit encore « Vertical pull » note ses séries dans « Tirage vertical ».
    await importPlan(db as never, plan.program, "2026-12-21");
    data = await loadData(db as never);
    const last = data.programs.filter((p) => p.name === "Dos A").pop()!;
    assert.deepEqual([last.exercises[1].measureTypeId, last.exercises[1].name], [into, "Tirage vertical"]);
    assert.equal(data.measureTypes.filter((t) => !t.archived && t.kind === "nombre").length, 3); // Pull ups, Tirage vertical, Face pull
    assert.ok(pull);
    // Une fusion de plus loin suit la chaîne : « Tirage vertical » fusionné dans un autre, « Vertical Pull » mène à lui.
    const lat = await saveProgram(db as never, { name: "Lat", exercises: [ex("Lat pulldown")] });
    assert.ok(lat);
    data = await loadData(db as never);
    await mergeExercises(db as never, into, typeOf("Lat pulldown"));
    data = await loadData(db as never);
    assert.equal(data.measureTypes.find((t) => t.id === vertical)!.mergedInto, typeOf("Lat pulldown"));
    // Sauvegarde puis restauration : la fusion est gardée.
    const dump = await dumpDatabase(db as never);
    const dst = fakeDb();
    await migrate(dst as never);
    await restoreDatabase(dst as never, JSON.parse(JSON.stringify(dump)));
    assert.equal((await loadData(dst as never)).measureTypes.find((t) => t.id === vertical)!.mergedInto, typeOf("Lat pulldown"));
  });

  await t("lot 31b : fusion annulée — état d'avant rendu à l'identique, suites de la fusion gardées, sauvegarde", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const ex = (name: string, o = {}) => ({ name, kind: "reps" as const, sets: 3, target: 10, restSec: 60, ...o });
    const load = () => loadData(db as never);
    // Tout le contenu de la base, sans les dates de modification.
    const state = async (d = db) =>
      Object.fromEntries(Object.entries((await dumpDatabase(d as never)).tables).map(([k, rows]) => [k, rows.map((r) => ({ ...r, updated_at: null })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))]));
    const pullA = await saveProgram(db as never, { name: "Pull A", exercises: [ex("Tirage vertical"), ex("Rowing")] });
    const pullB = await saveProgram(db as never, { name: "Pull B", exercises: [ex("Tirage vertical prise serrée"), ex("Tirage vertical", { sets: 4 }), ex("Lat pull-down")] });
    let data = await load();
    const id = (name: string) => data.measureTypes.find((x) => x.name === name)!.id;
    const [large, serree, lat, rowing] = ["Tirage vertical", "Tirage vertical prise serrée", "Lat pull-down", "Rowing"].map(id);
    // Nom d'un modèle importé écrit autrement que l'exercice : rendu tel quel.
    db.raw.exec(`UPDATE program_exercises SET name = 'TIRAGE VERTICAL – prise serrée' WHERE measure_type_id = '${serree}'`);
    await setExerciseType(db as never, serree, "Pull");
    const block = { start: "18:00", end: "19:00", habitId: null, kind: "seance" as const, title: "Pull B", programId: pullB };
    const before = await addSlot(db as never, { date: "2026-12-10", ...block, measureIds: [serree, rowing, large] }, data);
    const after = await addSlot(db as never, { date: "2026-12-17", ...block, measureIds: [rowing, serree] }, data);
    const later = await addSlot(db as never, { date: "2026-12-24", ...block }, data);
    db.raw.exec(`INSERT INTO recurring_rules (id, title, start_time, end_time, type, days, from_date, measure_ids) VALUES ('r', 'Dos', '09:00', '10:00', 'weekdays', '[]', '2026-12-01', '["${large}","${serree}"]')`);
    const set = (date: string, typeId: string, value: number, slotId?: string) => ({ date, typeId, value, time: "18:05", load: 40, slotId });
    // Séance d'avant la fusion où seul l'exercice gardé a été noté : elle n'est pas « faite depuis ».
    const only = await addSlot(db as never, { date: "2026-12-11", ...block }, data);
    await addMeasures(db as never, [set("2026-12-10", serree, 10, before), set("2026-12-10", serree, 9, before), set("2026-12-10", large, 12, before), set("2026-12-11", large, 11, only), set("2026-12-01", serree, 8)]);

    // Fusionner puis annuler, dans la base puis à travers une sauvegarde restaurée.
    const initial = await state();
    await mergeExercises(db as never, serree, large);
    const dump = JSON.parse(JSON.stringify(await dumpDatabase(db as never)));
    data = await load();
    assert.equal(data.measureTypes.find((x) => x.id === serree)!.canUndoMerge, true);
    assert.equal(data.measureTypes.find((x) => x.id === large)!.exerciseType, "Pull");
    assert.notDeepEqual(await state(), initial);
    await undoMerge(db as never, serree);
    assert.deepEqual(await state(), initial);
    await assert.rejects(undoMerge(db as never, serree)); // déjà annulée
    const dst = fakeDb();
    await migrate(dst as never);
    await restoreDatabase(dst as never, dump);
    await undoMerge(dst as never, serree);
    assert.deepEqual(await state(dst), initial);

    // Fusions en chaîne (serrée → large → lat), annulées dans un ordre puis dans l'autre.
    for (const order of [[large, serree], [serree, large]]) {
      await mergeExercises(db as never, serree, large);
      await mergeExercises(db as never, large, lat);
      for (const x of order) await undoMerge(db as never, x);
      const end = await state();
      // Seule différence admise dans le second ordre : le type « Pull » repris par l'exercice gardé entre les deux.
      if (order[0] === serree) for (const r of end.measure_types) if (r.id === large) r.exercise_type = null;
      const sorted = (s: typeof end) => Object.fromEntries(Object.entries(s).map(([k, rows]) => [k, k === "slots" || k === "recurring_rules" ? rows.map((r) => ({ ...r, measure_ids: (JSON.parse(String(r.measure_ids)) as string[]).sort().join() })).sort((a, b) => String((a as { id?: string }).id).localeCompare(String((b as { id?: string }).id))) : rows]));
      assert.deepEqual(sorted(end), sorted(initial));
      await restoreDatabase(db as never, JSON.parse(JSON.stringify(dump)));
      await undoMerge(db as never, serree);
    }

    // Depuis la fusion : une séance faite, le modèle modifié (ordre, réglages, exercice ajouté).
    await mergeExercises(db as never, serree, large);
    await addMeasures(db as never, [set("2026-12-17", large, 7, after), set("2026-12-17", large, 6, after)]);
    await saveProgram(db as never, { id: pullB, name: "Pull B", exercises: [ex("Tirage vertical", { sets: 4 }), ex("Curl"), ex("Tirage vertical", { target: 12 }), ex("Lat pull-down")] });
    data = await load();
    const done = doneExercises(data, data.slots["2026-12-17"][0]);
    await undoMerge(db as never, serree);
    data = await load();
    const values = (typeId: string) => Object.values(data.measures).flat().filter((m) => m.typeId === typeId).map((m) => m.value).sort((a, b) => a - b);
    assert.deepEqual([values(serree), values(large)], [[8, 9, 10], [6, 7, 11, 12]]);
    const b = data.programs.find((p) => p.id === pullB)!;
    assert.deepEqual(b.exercises.map((e) => [e.measureTypeId === serree, e.sets, e.target]), [[false, 4, 10], [false, 3, 10], [true, 3, 12], [false, 3, 10]]);
    assert.deepEqual(data.programs.find((p) => p.id === pullA)!.exercises.map((e) => e.measureTypeId), [large, rowing]);
    // La séance faite depuis s'affiche toujours pareil dans l'historique ; les autres suivent le modèle.
    assert.deepEqual(doneExercises(data, data.slots["2026-12-17"][0]), done);
    assert.ok(done.some((x) => x.summary.includes("7")));
    assert.equal(sessionModels(data).length, 2);
    for (const [d, s] of [["2026-12-10", before], ["2026-12-11", only], ["2026-12-24", later]]) assert.equal(data.slots[d].find((x) => x.id === s)!.programId, pullB);

    // Annuler, refusionner, puis annuler l'autre : chaque série revient au bon exercice.
    await mergeExercises(db as never, serree, large);
    await mergeExercises(db as never, large, lat);
    await undoMerge(db as never, serree);
    await mergeExercises(db as never, serree, lat);
    await undoMerge(db as never, large);
    data = await load();
    assert.deepEqual([values(lat), values(large)], [[8, 9, 10], [6, 7, 11, 12]]);
    await undoMerge(db as never, serree);
    data = await load();
    assert.deepEqual([values(serree), values(lat)], [[8, 9, 10], []]);

    // Fusion d'avant ce lot (base v20, sans trace) : gardée, pas d'annulation proposée ; refusée si on la demande.
    await mergeExercises(db as never, serree, large);
    db.raw.exec("ALTER TABLE measure_types DROP COLUMN merge_log; PRAGMA user_version = 20;");
    const dump20 = await dumpDatabase(db as never);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    await restoreDatabase(db as never, dump20);
    data = await load();
    const old = data.measureTypes.find((x) => x.id === serree)!;
    assert.deepEqual([old.mergedInto, old.canUndoMerge], [large, false]);
    await assert.rejects(undoMerge(db as never, serree));
  });

  await t("lot 15 : migration v14, blocs TSSR et Routine passés en Tâche sans rien perdre", async () => {
    const db = fakeDb();
    await migrate(db as never);
    db.raw.exec(`
      INSERT INTO categories (id, name, color, position) VALUES ('cat-x', 'Études', '#123456', 9);
      INSERT INTO slots (id, date, start_time, end_time, title, kind, note, category_id, reminder_min) VALUES ('t', '2026-12-01', '08:00', '12:00', 'Cours', 'tssr', 'Salle 4', NULL, 15);
      INSERT INTO slots (id, date, start_time, end_time, title, kind, category_id) VALUES ('u', '2026-12-01', '13:00', '14:00', 'Labo', 'tssr', 'cat-x');
      INSERT INTO slots (id, date, start_time, end_time, title, kind, category_id, measure_ids) VALUES ('m', '2026-12-01', '07:00', '07:30', 'Réveil', 'routine', 'cat-perso', '["km"]');
      INSERT INTO slots (id, date, start_time, end_time, title, kind) VALUES ('r', '2026-12-01', '18:00', '19:00', 'Dentiste', 'rdv');
      INSERT INTO recurring_rules (id, title, start_time, end_time, type, days, from_date, kind, work) VALUES ('w', 'Révision', '', '', 'daily', '[]', '2026-12-01', 'tssr', 1);
      INSERT INTO recurring_rules (id, title, start_time, end_time, type, days, from_date, kind) VALUES ('s', 'Muscu', '18:00', '19:00', 'daily', '[]', '2026-12-01', 'seance');
      PRAGMA user_version = 13;
    `);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    const data = await loadData(db as never);
    const slot = (id: string) => data.slots["2026-12-01"].find((s) => s.id === id)!;
    // TSSR sans catégorie : catégorie TSSR ; TSSR ou Routine avec une catégorie : la garde.
    assert.deepEqual([slot("t").kind, slot("t").categoryId, slot("t").note, slot("t").reminderMin, slot("t").start], ["tache", "cat-tssr", "Salle 4", 15, "08:00"]);
    assert.deepEqual([slot("u").kind, slot("u").categoryId], ["tache", "cat-x"]);
    assert.deepEqual([slot("m").kind, slot("m").categoryId, slot("m").measureIds], ["tache", "cat-perso", ["km"]]); // mesures gardées
    assert.equal(slot("r").kind, "rdv");
    const rule = (id: string) => data.rules.find((x) => x.id === id)!;
    assert.deepEqual([rule("w").kind, rule("w").categoryId, rule("w").work], ["tache", "cat-tssr", true]);
    assert.equal(rule("s").kind, "seance");
    // Une sauvegarde d'avant le lot 15 restaurée : ses types sont rangés de la même façon.
    const dump = await dumpDatabase(db as never);
    (dump.tables.slots as Record<string, unknown>[]).find((x) => x.id === "r")!.kind = "routine";
    const dst = fakeDb();
    await migrate(dst as never);
    await restoreDatabase(dst as never, JSON.parse(JSON.stringify(dump)));
    assert.equal((dst.raw.prepare("SELECT kind FROM slots WHERE id = 'r'").get() as { kind: string }).kind, "tache");
    await migrate(db as never); // relancée : rien ne bouge
    assert.equal(version(db), DB_VERSION);
  });

  await t("lot 3 : migration v11 sans perte, catégories de départ, TSSR et Séance classés", async () => {
    const db = fakeDb();
    await migrate(db as never);
    // Repart d'une base v10 avec un bloc TSSR, une séance répétée et une tâche.
    toV10(db);
    db.raw.exec(`
      INSERT INTO slots (id, date, start_time, end_time, title, kind, note) VALUES ('t', '2026-12-01', '08:00', '12:00', 'Cours', 'tssr', 'Salle 4');
      INSERT INTO slots (id, date, start_time, end_time, title, kind, untimed) VALUES ('x', '2026-12-01', '', '', 'Courses', 'tache', 1);
      INSERT INTO recurring_rules (id, title, start_time, end_time, type, days, from_date, kind) VALUES ('r', 'Muscu', '18:00', '19:00', 'daily', '[]', '2026-12-01', 'seance');
    `);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    const data = await loadData(db as never);
    assert.deepEqual(data.categories.map((c) => c.name), ["Travail", "Sport", "Perso", "TSSR"]);
    const t1 = data.slots["2026-12-01"].find((s) => s.id === "t")!;
    assert.equal(t1.categoryId, "cat-tssr");
    assert.equal(t1.note, "Salle 4"); // rien de perdu
    assert.equal(t1.carried, 0);
    assert.equal(data.slots["2026-12-01"].find((s) => s.id === "x")!.categoryId, null);
    assert.equal(data.rules[0].categoryId, "cat-sport");
    assert.equal(data.rules[0].note, "");
    assert.ok((await loadSettings(db as never)).carry_from); // date de départ du report posée
    await migrate(db as never); // relancée : rien ne bouge
    assert.equal((await loadData(db as never)).categories.length, 4);
  });

  await t("lot 3 : report des tâches non cochées au lendemain (reportée ×N)", async () => {
    const db = fakeDb();
    await migrate(db as never);
    await saveSettings(db as never, { carry_from: "2026-12-03" });
    let data = await loadData(db as never);
    const task = (date: string, title: string, extra: Record<string, unknown> = {}) =>
      addSlot(db as never, { date, start: "", end: "", title, habitId: null, untimed: true, kind: "tache", ...extra }, data);
    const old = await task("2026-11-20", "Vieille tâche"); // avant la mise à jour : jamais reportée
    const a = await task("2026-12-04", "Appeler le garage");
    const b = await task("2026-12-05", "Facture");
    const done = await task("2026-12-05", "Faite");
    await setSlotDone(db as never, { id: done, date: "2026-12-05", habitId: null }, true);
    const rdv = await task("2026-12-05", "Anniversaire", { kind: "rdv" }); // pas une tâche : reste à sa date
    const timed = await addSlot(db as never, { date: "2026-12-05", start: "10:00", end: "11:00", title: "Réunion", habitId: null }, data);
    const ruleId = await addRule(db as never, { title: "Répétée", start: "", end: "", untimed: true, habitId: null, type: "daily", days: [], from: "2026-12-05" });
    await ensureOccurrences(db as never, await loadData(db as never), "2026-12-05");
    await saveMorning(db as never, "2026-12-06", { energy: 2 });
    await addMeasure(db as never, { date: "2026-12-05", typeId: await addMeasureType(db as never, { name: "km", unit: "km", kind: "nombre" }), value: 3, time: "09:00", slotId: b });

    assert.equal(await carryOverTasks(db as never, "2026-12-06"), 2);
    data = await loadData(db as never);
    const today = data.slots["2026-12-06"] ?? [];
    assert.deepEqual(today.map((s) => s.title).sort(), ["Appeler le garage", "Facture"]);
    assert.equal(today.find((s) => s.id === a)!.carried, 2); // deux jours de report
    assert.equal(today.find((s) => s.id === b)!.carried, 1);
    assert.ok(data.slots["2026-11-20"].some((s) => s.id === old));
    const left = data.slots["2026-12-05"].map((s) => s.id);
    for (const id of [done, rdv, timed]) assert.ok(left.includes(id));
    assert.ok(data.slots["2026-12-05"].some((s) => s.ruleId === ruleId));
    assert.equal(data.measures["2026-12-05"][0].slotId, b); // la mesure suit la tâche (même identifiant)
    // Relancé le même jour : rien de plus ; le lendemain, le compteur monte.
    assert.equal(await carryOverTasks(db as never, "2026-12-06"), 0);
    assert.equal(await carryOverTasks(db as never, "2026-12-07"), 2);
    assert.equal((await loadData(db as never)).slots["2026-12-07"].find((s) => s.id === a)!.carried, 3);
    // Lot 47 : après un vrai report, les jours manqués se retrouvent (tâche prévue le 4, encore à faire le 7).
    const week = weekPlan(await loadData(db as never), "2026-11-30", "2026-12-07").days;
    assert.deepEqual(week.slice(3).map((x) => `${x.done}/${x.total}`), ["0/0", "0/1", "1/6", "0/3"]);
    // Base sans date de départ (version web neuve) : posée, rien n'est reporté.
    const fresh = fakeDb();
    await migrate(fresh as never);
    fresh.raw.exec("DELETE FROM settings WHERE key = 'carry_from'");
    assert.equal(await carryOverTasks(fresh as never, "2026-12-06"), 0);
    assert.equal((await loadSettings(fresh as never)).carry_from, "2026-12-06");
  });

  await t("lot 53 : une tâche à heure fixe ratée revient en une seule copie, le jour raté garde la sienne", async () => {
    const db = fakeDb();
    await migrate(db as never);
    // Une base neuve se croit installée le jour où le test tourne : sans cette date, il cassait dès le 30 déc. 2026.
    db.raw.exec("UPDATE settings SET value = '2026-12-26' WHERE key = 'carry_from'");
    const load = () => loadData(db as never);
    let data = await load();
    const add = (date: string, title: string, extra: Record<string, unknown> = {}, today = date) => addSlot(db as never, { date, start: "10:00", end: "11:00", title, habitId: null, ...extra }, data, today);
    await add("2026-12-26", "Avant la mise à jour");
    assert.equal(await carryOverTasks(db as never, "2026-12-27"), 0); // premier passage : le passé ne remonte pas
    const tv = await add("2026-12-27", "Vidange", { note: "Huile 5W30", categoryId: "cat-perso", reminderMin: 15 });
    await add("2026-12-27", "Dentiste", { kind: "rdv" });
    await add("2026-12-27", "Séance", { kind: "seance" });
    const ok = await add("2026-12-27", "Faite");
    await setSlotDone(db as never, { id: ok, date: "2026-12-27", habitId: null }, true);
    await addRule(db as never, { title: "Répétée", start: "08:00", end: "09:00", habitId: null, type: "daily", days: [], from: "2026-12-27" });
    await ensureOccurrences(db as never, await load(), "2026-12-27");
    // Appli rouverte 2 jours plus tard, plusieurs fois.
    assert.equal(await carryOverTasks(db as never, "2026-12-29"), 1);
    assert.equal(await carryOverTasks(db as never, "2026-12-29"), 0);
    data = await load();
    const [copy, ...rest] = data.slots["2026-12-29"];
    assert.equal(rest.length, 0);
    assert.deepEqual([copy.title, copy.untimed, copy.start, copy.note, copy.categoryId, copy.reminderMin, copy.done, lateDays(copy, "2026-12-29")], ["Vidange", true, "", "Huile 5W30", "cat-perso", null, false, 2]);
    assert.deepEqual([data.slots["2026-12-27"].find((s) => s.id === tv)!.start, data.slots["2026-12-27"].find((s) => s.id === tv)!.done], ["10:00", false]);
    // « Planning tenu » : ratée une fois le 27, une fois le 28 (la copie attend), jamais deux fois le même jour.
    const week = weekPlan(data, "2026-12-28", "2026-12-29").days;
    assert.equal(week[0].total, 2); // la copie en attente et « Répétée »
    assert.equal(weekPlan(data, "2026-12-21", "2026-12-29").days[6].total, 5);
    // Les jours suivants, la même copie avance.
    await carryOverTasks(db as never, "2026-12-30");
    data = await load();
    assert.deepEqual(data.slots["2026-12-30"].map((s) => [s.id, lateDays(s, "2026-12-30")]), [[copy.id, 3]]);
    // Reportée, puis à nouveau ratée : le retard compte depuis le 27.
    await updateSlotBlock(db as never, copy.id, { date: "2027-01-02" }, "2026-12-30");
    await carryOverTasks(db as never, "2027-01-01");
    data = await load();
    assert.equal(lateDays(data.slots["2027-01-02"][0], "2027-01-01"), 0);
    assert.deepEqual([lateDays(data.slots["2027-01-02"][0], "2027-01-02"), data.slots["2027-01-02"][0].postponed], [6, 1]);
    // Déplacée depuis le jour raté : c'est la même copie qui bouge ; à une heure et ratée encore, une seule tâche en attente.
    const origin = data.slots["2026-12-27"].find((s) => s.id === tv)!;
    const back = await undoable(db as never, origin, () => moveSlot(db as never, origin, { date: "2027-01-01", start: "19:00", end: "20:00", untimed: false }, true, data, "2027-01-01"));
    data = await load();
    assert.deepEqual([data.slots["2027-01-01"].map((s) => s.id), data.slots["2027-01-02"]], [[copy.id], undefined]);
    await back();
    assert.deepEqual((await load()).slots["2027-01-02"].map((s) => s.id), [copy.id]);
    await moveSlot(db as never, origin, { date: "2027-01-01", start: "19:00", end: "20:00", untimed: false }, true, await load(), "2027-01-01");
    assert.equal(await carryOverTasks(db as never, "2027-01-02"), 1);
    data = await load();
    const second = data.slots["2027-01-02"];
    assert.deepEqual([second.length, lateDays(second[0], "2027-01-02")], [1, 6]);
    // Sauvegarde et restauration : retard, reports et lien gardés.
    const other = fakeDb();
    await migrate(other as never);
    await restoreDatabase(other as never, await dumpDatabase(db as never));
    assert.deepEqual((await loadData(other as never)).slots, data.slots);
    assert.equal(await carryOverTasks(other as never, "2027-01-02"), 0);
    // Cochée après coup le jour raté : la copie disparaît ; décochée, elle revient ; supprimée à la main, elle ne revient plus.
    await setSlotDone(db as never, origin, true);
    assert.equal((await load()).slots["2027-01-02"], undefined);
    await setSlotDone(db as never, origin, false);
    assert.equal(await carryOverTasks(db as never, "2027-01-02"), 1);
    const again = (await load()).slots["2027-01-02"][0];
    await skipSlot(db as never, again);
    await carryOverTasks(db as never, "2027-01-03");
    assert.equal((await load()).slots["2027-01-03"], undefined);
  });

  await t("lot 53 : copie faite à la main d'une tâche ratée, l'appli n'en ajoute pas ; prévue exprès ou à la volée", async () => {
    const db = fakeDb();
    await migrate(db as never);
    await saveSettings(db as never, { missed_from: "2026-12-20", carry_from: "2026-12-20" });
    const data = await loadData(db as never);
    const id = await addSlot(db as never, { date: "2026-12-28", start: "10:00", end: "11:00", title: "Courrier", habitId: null }, data, "2026-12-28");
    let now = await loadData(db as never);
    const courrier = now.slots["2026-12-28"].find((s) => s.id === id)!;
    const undo = await undoable(db as never, courrier, () => moveSlot(db as never, courrier, { date: "2026-12-29", start: "10:00", end: "11:00", untimed: false }, true, now, "2026-12-28"));
    now = await loadData(db as never);
    assert.deepEqual([now.slots["2026-12-28"][0].copied, now.slots["2026-12-29"][0].copyOf, now.slots["2026-12-29"][0].postponed], [true, id, 1]);
    assert.equal(await carryOverTasks(db as never, "2026-12-29"), 0);
    await undo(); // annulée : elle redevient une tâche ratée comme une autre
    assert.equal(await carryOverTasks(db as never, "2026-12-29"), 1);
    // Créée pour un autre jour : prévue exprès. Notée le jour même : à la volée.
    const untimed = { start: "", end: "", habitId: null, untimed: true };
    await addSlot(db as never, { date: "2026-12-30", title: "Exprès", ...untimed }, data, "2026-12-29");
    await addSlot(db as never, { date: "2026-12-30", title: "Volée", ...untimed }, data, "2026-12-30");
    await carryOverTasks(db as never, "2026-12-31");
    const lates = async (day: string) => Object.fromEntries((await loadData(db as never)).slots[day].map((s) => [s.title, lateDays(s, day)]));
    assert.deepEqual(await lates("2026-12-31"), { Courrier: 3, Exprès: 1, Volée: 0 });
    await carryOverTasks(db as never, "2027-01-02");
    assert.deepEqual(await lates("2027-01-02"), { Courrier: 5, Exprès: 3, Volée: 3 });
  });

  await t("lot 53 : base d'avant (v29), les tâches existantes comptent comme notées à la volée", async () => {
    const db = fakeDb();
    await migrate(db as never);
    db.raw.exec(`${["placed", "origin", "postponed", "carried_from", "copy_of", "copied"].map((c) => `ALTER TABLE slots DROP COLUMN ${c};`).join(" ")}
      INSERT INTO slots (id, date, start_time, end_time, title, kind, untimed, carried) VALUES ('a', '2026-12-28', '', '', 'Deux jours', 'tache', 1, 2), ('b', '2026-12-28', '', '', 'Neuf jours', 'tache', 1, 9);
      PRAGMA user_version = 29;`);
    await migrate(db as never);
    await migrate(db as never); // relancée : rien ne bouge
    assert.equal(version(db), DB_VERSION);
    const slots = (await loadData(db as never)).slots["2026-12-28"];
    assert.deepEqual(slots.map((s) => [s.title, lateDays(s, "2026-12-28")]), [["Deux jours", 0], ["Neuf jours", 9]]);
    await saveSettings(db as never, { carry_from: "2026-12-01" });
    await carryOverTasks(db as never, "2026-12-29");
    const nine = (await loadData(db as never)).slots["2026-12-29"].find((s) => s.id === "b")!;
    assert.deepEqual([nine.carriedFrom, nine.carried], ["2026-12-19", 10]);
  });

  await t("lot 3 : éditeur de bloc (tout modifier, déplacer une occurrence, dupliquer, répéter, arrêter)", async () => {
    const db = fakeDb();
    await migrate(db as never);
    let data = await loadData(db as never);
    const id = await addSlot(db as never, { date: "2026-12-06", start: "09:00", end: "10:00", title: "Dossier", habitId: null, categoryId: "cat-travail", note: "Pièces" }, data);
    await updateSlotBlock(db as never, id, { title: "  Dossier TSSR ", date: "2026-12-07", categoryId: "cat-tssr", note: "Pièces + photo", reminderMin: 0 });
    data = await loadData(db as never);
    const s = data.slots["2026-12-07"][0];
    assert.deepEqual([s.title, s.categoryId, s.note, s.reminderMin, s.start], ["Dossier TSSR", "cat-tssr", "Pièces + photo", 0, "09:00"]);
    await assert.rejects(updateSlotBlock(db as never, id, { title: "  " })); // titre vide refusé

    // Dupliquer : copie ponctuelle, pas cochée.
    await setSlotDone(db as never, s, true);
    const copy = await duplicateSlot(db as never, { ...s, done: true }, data);
    data = await loadData(db as never);
    const c2 = data.slots["2026-12-07"].find((x) => x.id === copy)!;
    assert.deepEqual([c2.title, c2.done, c2.categoryId, c2.note, c2.ruleId], ["Dossier TSSR", false, "cat-tssr", "Pièces + photo", null]);

    // Bloc ponctuel → répété : il devient l'occurrence du jour, sans doublon.
    const ruleId = await makeSlotRepeat(db as never, copy, { title: "Dossier TSSR", start: "09:00", end: "10:00", habitId: null, type: "daily", days: [], from: "2026-12-07", note: "Commune" });
    data = await loadData(db as never);
    assert.equal(await ensureOccurrences(db as never, data, "2026-12-07"), 0);
    assert.equal(data.slots["2026-12-07"].filter((x) => x.ruleId === ruleId).length, 1);
    assert.equal(data.rules.find((r) => r.id === ruleId)!.note, "Commune");

    // Déplacer une occurrence : elle quitte la répétition, la date d'origine n'est pas recréée.
    await ensureOccurrences(db as never, data, "2026-12-08");
    data = await loadData(db as never);
    const occ = data.slots["2026-12-08"].find((x) => x.ruleId === ruleId)!;
    await updateSlotBlock(db as never, occ.id, { date: "2026-12-09" });
    data = await loadData(db as never);
    assert.equal(await ensureOccurrences(db as never, data, "2026-12-08"), 0);
    assert.equal((data.slots["2026-12-08"] ?? []).length, 0);
    assert.equal(data.slots["2026-12-09"].find((x) => x.id === occ.id)!.ruleId, null);

    // Catégorie et description de « toutes » : modifiées sur la répétition.
    await updateRule(db as never, ruleId, { title: "Dossier", start: "09:00", end: "10:00", habitId: null, type: "daily", days: [], categoryId: "cat-perso", note: "Nouvelle" }, "2026-12-10");
    data = await loadData(db as never);
    assert.deepEqual([data.rules[0].categoryId, data.rules[0].note], ["cat-perso", "Nouvelle"]);

    // Arrêter après ce jour : ce jour reste, le lendemain n'est plus créé.
    await ensureOccurrences(db as never, data, "2026-12-10");
    await endRuleAfter(db as never, ruleId, "2026-12-10");
    data = await loadData(db as never);
    assert.equal(data.slots["2026-12-10"].filter((x) => x.ruleId === ruleId).length, 1);
    assert.equal(await ensureOccurrences(db as never, data, "2026-12-11"), 0);
  });

  await t("lot 37 : arrêter une répétition fait ce que dit la phrase (aujourd'hui compris ; fait ou décrit : reste)", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const ruleId = await addRule(db as never, { title: "Lecture", start: "21:00", end: "21:30", habitId: null, type: "daily", days: [], from: "2026-12-01" });
    let data = await loadData(db as never);
    const days = ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"];
    for (const d of days) await ensureOccurrences(db as never, data, d);
    data = await loadData(db as never);
    const of = (d: string) => (data.slots[d] ?? []).filter((x) => x.ruleId === ruleId);
    await setSlotDone(db as never, of("2026-12-11")[0], true);
    await updateSlotBlock(db as never, of("2026-12-12")[0].id, { note: "Chapitre 3" });
    await stopRule(db as never, ruleId, "2026-12-10");
    data = await loadData(db as never);
    assert.deepEqual(days.map((d) => of(d).length), [1, 0, 1, 1, 0]);
    assert.equal(await ensureOccurrences(db as never, data, "2026-12-10"), 0); // jamais recréée
  });

  await t("lot 3 : catégories éditables et note rapide réutilisable (widget)", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const id = await addCategory(db as never, "  Maison ", "#FF5C8A");
    await updateCategory(db as never, "cat-perso", "Perso & famille", "#2EC4C9");
    await assert.rejects(updateCategory(db as never, "cat-perso", " ", "#2EC4C9"));
    await archiveCategory(db as never, "cat-travail");
    let data = await loadData(db as never);
    assert.deepEqual(data.categories.map((c) => [c.name, c.archived]), [["Travail", true], ["Sport", false], ["Perso & famille", false], ["TSSR", false], ["Maison", false]]);
    assert.equal(data.categories.find((c) => c.id === id)!.position, 4);

    // Note rapide : jour et heure du moment, texte nettoyé, texte vide ignoré.
    const nid = await addQuickNote(db as never, "  Ressenti à chaud #mal-de-tête  ", new Date(2026, 11, 6, 7, 5));
    assert.ok(nid);
    assert.equal(await addQuickNote(db as never, "   ", new Date(2026, 11, 6, 7, 6)), null);
    data = await loadData(db as never);
    // Sauvegarde : catégories gardées ; une sauvegarde d'avant la v11 (sans catégories) laisse celles de départ.
    const dump = await dumpDatabase(db as never);
    const dst = fakeDb();
    await migrate(dst as never);
    await restoreDatabase(dst as never, JSON.parse(JSON.stringify(dump)));
    assert.equal((await loadData(dst as never)).categories.find((c) => c.id === "cat-perso")!.name, "Perso & famille");
    const old = JSON.parse(JSON.stringify(dump));
    delete old.tables.categories;
    old.schemaVersion = 10;
    const dst2 = fakeDb();
    await migrate(dst2 as never);
    await restoreDatabase(dst2 as never, old);
    assert.equal((await loadData(dst2 as never)).categories.length, 4);

    assert.deepEqual(data.notes["2026-12-06"].map((n) => ({ ...n })), [{ id: nid, date: "2026-12-06", time: "07:05", text: "Ressenti à chaud #mal-de-tête" }]);
  });

  await t("lot 4 : migration v11 → v12 sans perte (exercices recopiés, mesures, blocs liés)", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const pid = await saveProgram(db as never, {
      name: "Haut",
      exercises: [
        { name: "Pompes", kind: "reps", sets: 4, target: 15, restSec: 90 },
        { name: "Gainage", kind: "duree", sets: 3, target: 45, restSec: 30 },
      ],
    });
    const data0 = await loadData(db as never);
    await addSlot(db as never, { date: "2026-12-04", start: "18:00", end: "19:00", title: "Haut", habitId: null, kind: "seance", programId: pid }, data0);
    toV11(db);
    const sid = (db.raw.prepare("SELECT id FROM slots").get() as { id: string }).id;
    const before = db.raw.prepare("SELECT * FROM program_exercises ORDER BY position").all();
    const typeId = (before[0] as { measure_type_id: string }).measure_type_id;
    db.raw.exec(`INSERT INTO measures (id, date, type_id, value, time, slot_id) VALUES ('m1', '2026-12-04', '${typeId}', 14, '18:05', '${sid}')`);
    assert.equal(version(db), 11);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    const after = db.raw.prepare("SELECT id, program_id, position, name, kind, sets, target, rest_sec, measure_type_id, created_at FROM program_exercises ORDER BY position").all();
    assert.deepEqual(after, before);
    const data = await loadData(db as never);
    assert.deepEqual(data.programs[0].exercises.map((e) => [e.name, e.kind, e.load, e.note, e.intervals]), [
      ["Pompes", "reps", null, "", null],
      ["Gainage", "duree", null, "", null],
    ]);
    assert.deepEqual(data.measures["2026-12-04"].map((m) => [m.value, m.load, m.seconds, m.slotId]), [[14, null, null, sid]]);
    assert.equal(data.slots["2026-12-04"][0].programId, pid);
    assert.deepEqual([data.workouts, data.imports], [[], []]);
    // Le CHECK élargi accepte les nouveaux modes.
    await saveProgram(db as never, { id: pid, name: "Haut", exercises: [{ name: "Footing", kind: "distance", sets: 1, target: 5000, restSec: 0 }] });
  });

  await t("lot 4 : modes distance et intervalles, charge et note ; types de mesure séparés par genre", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const plan = INTERVAL_PRESETS[0].plan;
    await saveProgram(db as never, {
      name: "Mix",
      exercises: [
        { name: "Développé", kind: "reps", sets: 3, target: 10, restSec: 90, load: 12.5, note: " Banc incliné " },
        { name: "Course", kind: "distance", sets: 1, target: 5000, restSec: 0 },
        { name: "Course", kind: "reps", sets: 1, target: 20, restSec: 0 },
        { name: "Fractionné", kind: "intervalles", sets: 5, target: 1, restSec: 60, intervals: plan },
      ],
    });
    const data = await loadData(db as never);
    const [dev, run, runReps, hiit] = data.programs[0].exercises;
    assert.deepEqual([dev.load, dev.note], [12.5, "Banc incliné"]);
    assert.deepEqual([hiit.sets, hiit.target, hiit.restSec, hiit.intervals], [1, 600, 0, plan]);
    const unit = (id: string | null) => data.measureTypes.find((m) => m.id === id)!;
    assert.deepEqual([unit(run.measureTypeId).kind, unit(run.measureTypeId).unit], ["nombre", "m"]);
    assert.notEqual(run.measureTypeId, runReps.measureTypeId);
    assert.equal(unit(hiit.measureTypeId).kind, "duree");
    await assert.rejects(saveProgram(db as never, { name: "X", exercises: [{ name: "I", kind: "intervalles", sets: 1, target: 1, restSec: 0, intervals: null }] }));
    await assert.rejects(saveProgram(db as never, { name: "X", exercises: [{ name: "I", kind: "nage" as never, sets: 1, target: 1, restSec: 0 }] }));
    // Séquence abîmée en base : lue comme absente, sans planter.
    db.raw.exec("UPDATE program_exercises SET intervals = '{abîmé' WHERE kind = 'intervalles'");
    assert.equal((await loadData(db as never)).programs[0].exercises[3].intervals, null);
  });

  await t("lot 4 : « Juste aujourd'hui » crée une copie liée au bloc, le modèle et les autres blocs ne changent pas", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const pid = await saveProgram(db as never, { name: "Haut", exercises: [{ name: "Pompes", kind: "reps", sets: 4, target: 15, restSec: 90 }] });
    let data = await loadData(db as never);
    const a = await addSlot(db as never, { date: "2026-12-07", start: "18:00", end: "19:00", title: "Haut", habitId: null, kind: "seance", programId: pid }, data);
    const b = await addSlot(db as never, { date: "2026-12-09", start: "18:00", end: "19:00", title: "Haut", habitId: null, kind: "seance", programId: pid }, data);
    const copy = await saveProgramForSlot(db as never, a, { name: "Haut (court)", exercises: [{ name: "Pompes", kind: "reps", sets: 2, target: 10, restSec: 60 }] });
    data = await loadData(db as never);
    const slot = (id: string) => Object.values(data.slots).flat().find((s) => s.id === id)!;
    assert.equal(slot(a).programId, copy);
    assert.equal(slot(b).programId, pid);
    const model = data.programs.find((p) => p.id === pid)!;
    const cp = data.programs.find((p) => p.id === copy)!;
    assert.deepEqual([model.exercises[0].sets, cp.exercises[0].sets, cp.sourceId], [4, 2, pid]);
    assert.equal(cp.exercises[0].measureTypeId, model.exercises[0].measureTypeId); // historique groupé
    // Deuxième modification du même jour : la copie est réécrite, pas recopiée.
    assert.equal(await saveProgramForSlot(db as never, a, { name: "Haut", exercises: [{ name: "Pompes", kind: "reps", sets: 3, target: 10, restSec: 60 }] }), copy);
    data = await loadData(db as never);
    assert.equal(data.programs.length, 2);
    await assert.rejects(saveProgramForSlot(db as never, "inconnu", { name: "X", exercises: [{ name: "A", kind: "reps", sets: 1, target: 1, restSec: 0 }] }));
  });

  await t("lot 57a : « Toutes les Pull A à venir » laisse les séances passées, faites, commencées, réglées à part et les variantes", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const today = "2026-12-09";
    const ex = (name: string, sets: number, load: number | null = null) => ({ name, kind: "reps" as const, sets, target: 8, restSec: 90, load });
    const list = [ex("Tractions", 4), ex("Tirage serré", 3, 40)];
    const model = await saveProgram(db as never, { name: "Pull A", exercises: list });
    const variant = await saveProgram(db as never, { name: "Pull A · S3", exercises: list });
    const load = () => loadData(db as never);
    const add = async (date: string, programId = model) => addSlot(db as never, { date, start: "18:00", end: "19:00", title: "Pull A", habitId: null, kind: "seance", programId }, await load());
    const [done, missed, started, edited, next, apart, other] = [await add("2026-12-02"), await add("2026-12-07"), await add(today), await add("2026-12-11"), await add("2026-12-14"), await add("2026-12-16"), await add("2026-12-18", variant)];
    const [pull, serre] = (await load()).programs.find((p) => p.id === model)!.exercises;
    await startWorkout(db as never, { id: done, date: "2026-12-02", programId: model }, 0);
    await addMeasures(db as never, [{ date: "2026-12-02", typeId: pull.measureTypeId!, value: 7, time: "18:10", slotId: done }]);
    await finishWorkout(db as never, done, 60_000);
    await startWorkout(db as never, { id: started, date: today, programId: model }, 0);
    await saveProgramForSlot(db as never, apart, { name: "Pull A", exercises: [ex("Tractions", 2)] });
    // Une fusion d'avant doit rester annulable, copies des séances passées comprises.
    const large = await addMeasureType(db as never, { name: "Tirage large", unit: "reps", kind: "nombre" }).then(async () => (await load()).measureTypes.find((x) => x.name === "Tirage large")!.id);
    await mergeExercises(db as never, serre.measureTypeId!, large);

    const shape = async () => {
      const data = await load();
      const at = (id: string) => data.programs.find((p) => p.id === Object.values(data.slots).flat().find((s) => s.id === id)!.programId)!;
      return { data, at, read: (id: string) => at(id).exercises.map((e) => `${e.name} ${e.sets}`).join(", ") };
    };
    const old = "Tractions 4, Tirage large 3";
    assert.equal((await shape()).read(done), old);
    await saveProgramForComing(db as never, edited, today, [ex("Curl", 3, 12), ex("Tractions", 5)]);
    let s = await shape();
    assert.deepEqual([done, missed, started, edited, next, apart, other].map(s.read), [old, old, old, "Curl 3, Tractions 5", "Curl 3, Tractions 5", "Tractions 2", old]);
    assert.deepEqual([s.at(edited).id, s.at(next).id, s.at(done).sourceId, s.at(done).name], [model, model, model, "Pull A"]);
    assert.equal(s.data.workouts.find((w) => w.slotId === done)!.programId, s.at(done).id); // l'Historique lit la même copie
    await undoMerge(db as never, serre.measureTypeId!);
    s = await shape();
    assert.deepEqual([done, missed].map(s.read), ["Tractions 4, Tirage serré 3", "Tractions 4, Tirage serré 3"]);

    // Depuis la séance réglée à part : elle revient avec les autres ; une séance déjà mise de côté n'est pas recopiée.
    const before = s.at(done).id;
    await saveProgramForComing(db as never, apart, today, [ex("Rowing", 4, 50)]);
    s = await shape();
    assert.deepEqual([done, started, edited, next, apart, other].map(s.read), ["Tractions 4, Tirage serré 3", "Tractions 4, Tirage serré 3", "Rowing 4", "Rowing 4", "Rowing 4", "Tractions 4, Tirage serré 3"]);
    assert.deepEqual([s.at(done).id, s.at(apart).id], [before, model]);
    // Refusé : rien n'est écrit.
    await assert.rejects(saveProgramForComing(db as never, "inconnu", today, [ex("X", 1)]));
    await assert.rejects(saveProgramForComing(db as never, edited, today, []));
    assert.equal((await shape()).read(edited), "Rowing 4");
  });

  await t("lot 20 : les kg de chaque série sont gardés (fin de séance, « juste aujourd'hui ») et repris à la Push A suivante", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const pid = await saveProgram(db as never, { name: "Push A", exercises: [{ name: "Développé couché", kind: "reps", sets: 3, target: 8, restSec: 90 }] });
    let data = await loadData(db as never);
    const slot = (date: string) => addSlot(db as never, { date, start: "18:00", end: "19:00", title: "Push A", habitId: null, kind: "seance", programId: pid }, data);
    const first = await slot("2026-12-07");
    const [dc] = data.programs[0].exercises;
    const t0 = Date.UTC(2026, 11, 7, 17, 0, 0);
    // Comme l'écran Séance : début, une mesure par série validée, puis fin et bloc coché.
    await startWorkout(db as never, { id: first, date: "2026-12-07", programId: pid }, t0);
    for (const [i, load] of [60, 62.5, 62.5].entries())
      await addMeasure(db as never, { date: "2026-12-07", typeId: dc.measureTypeId!, value: 8 - i, time: `18:0${i}`, slotId: first, load });
    // « Modifier » en pleine séance (copie « juste aujourd'hui ») : les séries notées gardent leurs kg.
    await saveProgramForSlot(db as never, first, { name: "Push A", exercises: [{ name: "Développé couché", kind: "reps", sets: 4, target: 8, restSec: 90 }] });
    await finishWorkout(db as never, first, t0 + 50 * 60_000);
    data = await loadData(db as never);
    await setSlotDone(db as never, data.slots["2026-12-07"].find((x) => x.id === first)!, true);
    data = await loadData(db as never);
    const done = data.slots["2026-12-07"].find((x) => x.id === first)!;
    assert.deepEqual(doneExercises(data, done), [{ name: "Développé couché", summary: "1 × 8 à 60 kg, puis 7, 6 à 62,5 kg" }]);
    // Push A suivante (modèle d'origine) : les séries de la dernière fois, kg compris.
    const next = await slot("2026-12-10");
    data = await loadData(db as never);
    const s2 = data.slots["2026-12-10"].find((x) => x.id === next)!;
    assert.deepEqual(lastSets(data, s2, dc.measureTypeId).map((m) => [m.value, m.load]), [[8, 60], [7, 62.5], [6, 62.5]]);
  });

  await t("lot 26 : « Annuler la série » retire la dernière série ; plus rien de noté, la séance redevient prévue", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const pid = await saveProgram(db as never, {
      name: "Push B",
      exercises: [
        { name: "Développé-couché", kind: "reps", sets: 2, target: 8, restSec: 90, load: 60 },
        { name: "Pompes", kind: "reps", sets: 2, target: 15, restSec: 60 },
      ],
    });
    let data = await loadData(db as never);
    const sid = await addSlot(db as never, { date: "2026-12-07", start: "18:00", end: "19:00", title: "Push B", habitId: null, kind: "seance", programId: pid }, data);
    const [dc, pompes] = data.programs[0].exercises;
    const t0 = Date.UTC(2026, 11, 7, 17, 0, 0);
    // Rien de noté : rien à annuler, rien ne change.
    assert.equal(await undoLastSet(db as never, sid, dc.measureTypeId!), null);
    // Comme l'écran Séance : début, deux séries notées dans la même seconde, repos en cours.
    await startWorkout(db as never, { id: sid, date: "2026-12-07", programId: pid }, t0);
    await addMeasure(db as never, { date: "2026-12-07", typeId: dc.measureTypeId!, value: 8, time: "18:00", slotId: sid, load: 60 });
    await addMeasure(db as never, { date: "2026-12-07", typeId: dc.measureTypeId!, value: 7, time: "18:00", slotId: sid, load: 62.5 });
    await setWorkoutRest(db as never, sid, { endAt: t0 + 90_000, totalMs: 90_000 });
    // La dernière série (7 × 62,5 kg) est retirée et rendue ; le repos est arrêté ; la séance reste commencée.
    assert.deepEqual(await undoLastSet(db as never, sid, dc.measureTypeId!), { value: 7, load: 62.5, seconds: null });
    data = await loadData(db as never);
    let program = data.programs.find((p) => p.id === pid)!;
    assert.equal(setsDoneForSlot(program, Object.values(data.measures).flat(), sid), 1);
    assert.deepEqual(data.workouts.map((w) => [w.slotId, w.rest]), [[sid, null]]);
    // Une série d'un autre exercice n'est pas touchée par l'annulation de celui-ci.
    assert.equal(await undoLastSet(db as never, sid, pompes.measureTypeId!), null);
    // Dernière série annulée : plus de ligne de séance (ni durée, ni Analyse, ni Historique), bloc non coché.
    assert.deepEqual(await undoLastSet(db as never, sid, dc.measureTypeId!), { value: 8, load: 60, seconds: null });
    data = await loadData(db as never);
    program = data.programs.find((p) => p.id === pid)!;
    assert.equal(setsDoneForSlot(program, Object.values(data.measures).flat(), sid), 0);
    assert.deepEqual(data.workouts, []);
    assert.equal(data.slots["2026-12-07"].find((x) => x.id === sid)!.done, false);
    // Recommencée ensuite : nouveau début, compté normalement.
    await startWorkout(db as never, { id: sid, date: "2026-12-07", programId: pid }, t0 + 600_000);
    await finishWorkout(db as never, sid, t0 + 1_200_000);
    data = await loadData(db as never);
    assert.deepEqual(data.workouts.map((w) => w.durationSec), [600]);
  });

  await t("lot 4 : séance réalisée (début, fin, durée, ressenti), séries avec charge et temps, lectures sport", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const pid = await saveProgram(db as never, {
      name: "Mix",
      exercises: [
        { name: "Squat", kind: "reps", sets: 2, target: 10, restSec: 90, load: 40 },
        { name: "Course", kind: "distance", sets: 1, target: 2000, restSec: 0 },
      ],
    });
    let data = await loadData(db as never);
    const sid = await addSlot(db as never, { date: "2026-12-07", start: "18:00", end: "19:00", title: "Mix", habitId: null, kind: "seance", programId: pid }, data);
    const [squat, run] = data.programs[0].exercises;
    const t0 = Date.UTC(2026, 11, 7, 17, 0, 0);
    await startWorkout(db as never, { id: sid, date: "2026-12-07", programId: pid }, t0);
    await startWorkout(db as never, { id: sid, date: "2026-12-07", programId: pid }, t0 + 60_000); // sans effet
    await addMeasures(db as never, [
      { date: "2026-12-07", typeId: squat.measureTypeId!, value: 10, time: "18:01", slotId: sid, load: 40 },
      { date: "2026-12-07", typeId: squat.measureTypeId!, value: 8, time: "18:04", slotId: sid, load: 42.5 },
      { date: "2026-12-07", typeId: run.measureTypeId!, value: 2000, time: "18:20", slotId: sid, seconds: 600 },
    ]);
    await finishWorkout(db as never, sid, t0 + 25 * 60_000 + 400);
    await setWorkoutRpe(db as never, sid, 7);
    await assert.rejects(setWorkoutRpe(db as never, sid, 11));
    data = await loadData(db as never);
    assert.deepEqual(data.workouts.map((w) => [w.slotId, w.programId, w.durationSec, w.rpe]), [[sid, pid, 1500, 7]]);
    const [s] = sessionsBetween(data, "2026-12-01", "2026-12-31");
    assert.equal(s.programName, "Mix");
    const sq = s.exercises.find((e) => e.name === "Squat")!;
    assert.deepEqual([sq.sets, sq.reps, sq.maxLoad, sq.volumeKg], [2, 18, 42.5, 740]);
    const rn = s.exercises.find((e) => e.name === "Course")!;
    assert.deepEqual([rn.meters, rn.seconds, rn.pace], [2000, 600, 300]);
    assert.deepEqual(exerciseDetail(data, squat.measureTypeId!, "2026-12-01", "2026-12-31")!.sessions.map((p) => [p.date, p.value, p.planned]), [["2026-12-07", 740, "2 × 10 à 40 kg"]]);
    const weeks = weeklyVolume(data, "2026-11-30", "2026-12-13");
    assert.deepEqual(weeks.map((w) => [w.week, w.sessions, w.durationSec, w.volumeKg, w.meters]), [
      ["2026-11-30", 0, 0, 0, 0],
      ["2026-12-07", 1, 1500, 740, 2000],
    ]);
    // Séance commencée mais pas finie : pas comptée.
    const sid2 = await addSlot(db as never, { date: "2026-12-08", start: "18:00", end: "19:00", title: "Mix", habitId: null, kind: "seance", programId: pid }, data);
    await startWorkout(db as never, { id: sid2, date: "2026-12-08", programId: pid }, t0);
    assert.equal(sessionsBetween(await loadData(db as never), "2026-12-01", "2026-12-31").length, 1);
    // S2 (v13) : note de fin de séance, NULL tant que jamais saisie, '' si effacée, nettoyée et coupée à 500 caractères.
    const noteOf = async () => (await loadData(db as never)).workouts.find((w) => w.slotId === sid)!.note;
    assert.equal(await noteOf(), null);
    await setWorkoutNote(db as never, sid, "  Forme au rowing · ajouter des dips  ");
    assert.equal(await noteOf(), "Forme au rowing · ajouter des dips");
    await setWorkoutNote(db as never, sid, "x".repeat(600));
    assert.equal((await noteOf())!.length, 500);
    await setWorkoutNote(db as never, sid, "");
    assert.equal(await noteOf(), "");
    // Repos en cours gardé dans la séance (bug : chrono perdu en quittant l'écran) : relu tel quel, effacé par null.
    const restOf = async () => (await loadData(db as never)).workouts.find((w) => w.slotId === sid)!.rest;
    assert.equal(await restOf(), null);
    await setWorkoutRest(db as never, sid, { endAt: t0 + 90_000.4, totalMs: 90_000 });
    assert.deepEqual(await restOf(), { endAt: t0 + 90_000, totalMs: 90_000 });
    await setWorkoutRest(db as never, sid, null);
    assert.equal(await restOf(), null);
    // S2b : « Modifier » une séance faite. Une série corrigée, une retirée, une ajoutée ; les mesures d'un autre
    // type (hors modèle) gardées ; durée, ressenti, note ; tout ou rien.
    data = await loadData(db as never);
    const own = (data.measures["2026-12-07"] ?? []).filter((m) => m.slotId === sid);
    const [sq1, sq2] = own.filter((m) => m.typeId === squat.measureTypeId);
    await addMeasures(db as never, [{ date: "2026-12-07", typeId: "hors-modele", value: 3, time: "18:30", slotId: sid }]);
    await saveWorkoutEdit(db as never, { id: sid, date: "2026-12-07", start: "18:00", programId: pid }, [squat.measureTypeId!, run.measureTypeId!], {
      sets: [
        { id: sq1.id, typeId: squat.measureTypeId!, value: 9, load: 45, seconds: null },
        { id: null, typeId: squat.measureTypeId!, value: 7, load: null, seconds: null },
      ],
      durationSec: 3000,
      rpe: 8,
      note: "Plus lourd",
    });
    data = await loadData(db as never);
    const after = (data.measures["2026-12-07"] ?? []).filter((m) => m.slotId === sid);
    assert.deepEqual(
      after.map((m) => [m.typeId === squat.measureTypeId ? "squat" : m.typeId === run.measureTypeId ? "course" : m.typeId, m.value, m.load ?? null]).sort(),
      [["hors-modele", 3, null], ["squat", 7, null], ["squat", 9, 45]],
    );
    assert.ok(!after.some((m) => m.id === sq2.id)); // retirée
    // Série ajoutée : à l'heure de la dernière notée, donc toujours lue après les autres (lot 65b2).
    assert.equal(after.find((m) => m.value === 7)!.time, "18:30");
    assert.deepEqual(after.filter((m) => m.typeId === squat.measureTypeId).map((m) => m.value), [9, 7]);
    assert.deepEqual(data.workouts.filter((w) => w.slotId === sid).map((w) => [w.durationSec, w.rpe, w.note]), [[3000, 8, "Plus lourd"]]);
    // Une erreur au milieu : rien n'est changé.
    await assert.rejects(
      saveWorkoutEdit(db as never, { id: sid, date: "2026-12-07", start: "18:00", programId: pid }, [squat.measureTypeId!], {
        sets: [{ id: sq1.id, typeId: squat.measureTypeId!, value: Number.NaN, load: null, seconds: null }],
        durationSec: 10,
        rpe: null,
        note: "",
      }),
    );
    assert.equal((await loadData(db as never)).measures["2026-12-07"].filter((m) => m.slotId === sid).length, 3);
    // Séance cochée sans chrono : la correction lui donne sa ligne de séance (durée comptée), le bloc reste fait.
    const sid3 = await addSlot(db as never, { date: "2026-12-09", start: "", end: "", untimed: true, title: "Mix", habitId: null, kind: "seance", programId: pid }, data);
    await saveWorkoutEdit(db as never, { id: sid3, date: "2026-12-09", start: "", programId: pid }, [squat.measureTypeId!], {
      sets: [{ id: null, typeId: squat.measureTypeId!, value: 10, load: 40, seconds: null }],
      durationSec: 1800,
      rpe: null,
      note: "",
    });
    data = await loadData(db as never);
    assert.deepEqual(data.workouts.filter((w) => w.slotId === sid3).map((w) => [w.programId, w.durationSec]), [[pid, 1800]]);
    assert.equal(data.slots["2026-12-09"].find((x) => x.id === sid3)!.done, true);
    assert.equal(data.measures["2026-12-09"].find((m) => m.slotId === sid3)!.time, "12:00");
    // S5 : supprimer aussi ce qui est noté — séries, durée, ressenti effacés, bloc décoché, rien d'autre touché.
    const before = sessionsBetween(data, "2026-12-01", "2026-12-31").length;
    const others = Object.values(data.measures).flat().filter((m) => m.slotId !== sid3).length;
    await deleteSessionRecords(db as never, sid3);
    data = await loadData(db as never);
    assert.equal(sessionsBetween(data, "2026-12-01", "2026-12-31").length, before - 1);
    assert.equal(Object.values(data.measures).flat().filter((m) => m.slotId === sid3).length, 0);
    assert.equal(Object.values(data.measures).flat().length, others);
    assert.equal(data.workouts.some((w) => w.slotId === sid3), false);
    assert.equal(data.slots["2026-12-09"].find((x) => x.id === sid3)!.done, false);
    // Puis retirer le bloc : plus aucune trace (ni Analyse, ni Historique).
    await deleteSlot(db as never, sid3);
    data = await loadData(db as never);
    assert.equal(sessionHistory(data).some((x) => x.id === sid3), false);
    // Garder les séries (bloc supprimé sans effacer) : la séance reste comptée et apparaît dans l'Historique, avec ses
    // séries (lot 65b2 : elles étaient détachées, donc perdues pour elle et pour l'Analyse).
    const counted = weeklyVolume(data, "2026-12-07", "2026-12-07");
    const readable = doneExercises(data, data.slots["2026-12-07"].find((x) => x.id === sid)!);
    await deleteSlot(db as never, sid);
    data = await loadData(db as never);
    const gone = sessionHistory(data).find((x) => x.id === sid);
    assert.equal(gone?.removed, true);
    assert.deepEqual(doneExercises(data, gone!), readable);
    assert.ok(readable.some((x) => x.summary !== "—"));
    assert.deepEqual(weeklyVolume(data, "2026-12-07", "2026-12-07"), counted);
  });

  await t("lot 58a : corriger la dernière série pendant le repos, dont la dernière d'un exercice, puis la supprimer", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const reps = (name: string, load: number | null) => ({ name, kind: "reps" as const, sets: 2, target: 8, restSec: 90, load });
    const pid = await saveProgram(db as never, { name: "Push A", exercises: [reps("Développé couché", 50), reps("Pompes", null), { name: "Footing", kind: "distance", sets: 1, target: 5000, restSec: 0 }] });
    let data = await loadData(db as never);
    const day = "2026-12-27";
    const sid = await addSlot(db as never, { date: day, start: "18:00", end: "19:00", title: "Push A", habitId: null, kind: "seance", programId: pid }, data);
    const [dc, , run] = data.programs[0].exercises.map((e) => e.measureTypeId!);
    const t0 = Date.UTC(2026, 11, 27, 17, 0, 0);
    await startWorkout(db as never, { id: sid, date: day, programId: pid }, t0);
    // Séance à cheval sur minuit : la dernière notée est à 00:01, pas celle de l'heure la plus tardive.
    await addMeasure(db as never, { date: day, typeId: dc, value: 8, time: "23:58", slotId: sid, load: 50 });
    await addMeasure(db as never, { date: day, typeId: dc, value: 8, time: "00:01", slotId: sid, load: 52.5 });
    const rest = { endAt: t0 + 90_000, totalMs: 90_000 };
    await setWorkoutRest(db as never, sid, rest);
    // Deux séries sur deux : la prochaine est une pompe, la correction reste sur le développé couché.
    const read = async () => {
      data = await loadData(db as never);
      const program = data.programs.find((p) => p.id === pid)!;
      const measures = Object.values(data.measures).flat();
      const last = lastNotedExercise(program, measures, sid);
      return { done: setsDoneForSlot(program, measures, sid), type: last === null ? null : program.exercises[last].measureTypeId };
    };
    assert.deepEqual(await read(), { done: 2, type: dc });
    const last = (await lastNotedSet(db as never, sid, dc))!;
    assert.deepEqual([last.value, last.load], [8, 52.5]);
    await correctSet(db as never, last.id, { value: 6, load: 55, seconds: null });
    assert.deepEqual(await read(), { done: 2, type: dc }); // même rang
    assert.deepEqual(data.workouts[0].rest, rest); // le repos continue
    assert.deepEqual(data.measures[day].map((m) => [m.time, m.value, m.load]).sort(), [["00:01", 6, 55], ["23:58", 8, 50]]);
    await correctSet(db as never, last.id, { value: 6, load: 0, seconds: null });
    assert.equal((await lastNotedSet(db as never, sid, dc))!.load, null); // 0 kg : sans charge, comme à la validation
    // Supprimée : la correction suivante porte sur celle d'avant, et le repos est arrêté.
    assert.deepEqual(await undoLastSet(db as never, sid, dc), { value: 6, load: null, seconds: null });
    assert.deepEqual(await read(), { done: 1, type: dc });
    assert.equal(data.workouts[0].rest, null);
    assert.equal((await lastNotedSet(db as never, sid, dc))!.value, 8);
    // Distance : le temps se corrige aussi.
    await addMeasure(db as never, { date: day, typeId: run, value: 5000, time: "00:20", slotId: sid, seconds: null });
    await correctSet(db as never, (await lastNotedSet(db as never, sid, run))!.id, { value: 5250, load: null, seconds: 1638 });
    const after = (await lastNotedSet(db as never, sid, run))!;
    assert.deepEqual([after.value, after.load, after.seconds], [5250, null, 1638]);
    assert.equal(await lastNotedSet(db as never, "autre", dc), null);
  });

  await t("lot 58b : finir avant la fin, « 1 sur 3 » partout, reprendre sans perdre la durée, puis tout finir", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const reps = (name: string) => ({ name, kind: "reps" as const, sets: 2, target: 8, restSec: 90 });
    const pid = await saveProgram(db as never, { name: "Push A", exercises: [reps("Développé couché"), reps("Dips"), reps("Pompes")] });
    const day = "2026-12-27";
    const add = async (title = "Push A") => addSlot(db as never, { date: day, start: "18:00", end: "19:00", title, habitId: null, kind: "seance", programId: pid }, await loadData(db as never));
    const sid = await add();
    const other = await add();
    const empty = await add();
    let data = await loadData(db as never);
    const types = data.programs[0].exercises.map((e) => e.measureTypeId!);
    const t0 = Date.UTC(2026, 11, 27, 17, 0, 0);
    const note = (slotId: string, typeId: string) => addMeasure(db as never, { date: day, typeId, value: 8, time: "18:10", slotId });
    const read = async (id: string) => {
      data = await loadData(db as never);
      const slot = data.slots[day].find((x) => x.id === id)!;
      return { slot, label: partialLabel(data, slot), title: doneTitle(data, slot), done: sessionDone(data, slot), resume: canResume(data, slot, day), min: (data.workouts.find((w) => w.slotId === id)?.durationSec ?? 0) / 60 };
    };
    // 1 série de développé, puis les dips en entier.
    await startWorkout(db as never, { id: sid, date: day, programId: pid }, t0);
    for (const type of [types[0], types[1], types[1]]) await note(sid, type);
    assert.deepEqual([(await read(sid)).label, (await read(sid)).done], ["", false]); // en cours : ni faite, ni « 1 sur 3 »
    await finishWorkout(db as never, sid, t0 + 20 * 60_000);
    await setSlotDone(db as never, (await read(sid)).slot, true);
    let r = await read(sid);
    assert.deepEqual([r.label, r.title, r.done, r.resume, r.min], ["1 sur 3", "Push A, 1 sur 3", true, true, 20]);
    assert.equal(canResume(data, r.slot, "2026-12-28"), false); // le lendemain : « Modifier »
    assert.equal(history58(data).length, 1);
    assert.equal(eveningSessions(data, day).find((x) => x.id === sid)!.state, "fait"); // pas un échec
    // Reprise 2 h plus tard, 5 min pour une série : la séance reste faite, la durée ne prend pas la pause.
    await startWorkout(db as never, { id: sid, date: day, programId: pid }, t0 + 145 * 60_000);
    await note(sid, types[0]);
    await extendWorkout(db as never, sid, t0 + 140 * 60_000, t0 + 145 * 60_000);
    r = await read(sid);
    assert.deepEqual([r.label, r.done, r.min], ["2 sur 3", true, 25]);
    for (const type of [types[2], types[2]]) await note(sid, type);
    await finishWorkout(db as never, sid, t0 + 150 * 60_000);
    r = await read(sid);
    assert.deepEqual([r.label, r.title, r.resume, r.min], ["", "Push A", false, 25]);
    // Le modèle change après coup : une séance déjà faite garde son compte.
    await saveProgram(db as never, { id: pid, name: "Push A", exercises: [reps("Développé couché"), reps("Dips"), reps("Pompes"), reps("Oiseau")] });
    assert.equal((await read(sid)).label, "");
    // Une seule série : « 0 sur 4 » ; cochée à la main sans rien noter, ou sans durée : inchangée, aucun compte inventé.
    await startWorkout(db as never, { id: other, date: day, programId: pid }, t0);
    await note(other, types[0]);
    await extendWorkout(db as never, other, t0, t0 + 60_000); // pas finie : aucune durée inventée
    assert.equal(data.workouts.find((w) => w.slotId === other)?.durationSec ?? null, null);
    await finishWorkout(db as never, other, t0 + 60_000);
    assert.equal((await read(other)).label, "0 sur 4");
    await setSlotDone(db as never, (await read(empty)).slot, true);
    r = await read(empty);
    assert.deepEqual([r.label, r.done], ["", true]);
    // Séance d'avant le lot 33, sans prévu gardé : montrée comme avant.
    await db.runAsync("UPDATE workouts SET planned = NULL WHERE slot_id = ?", other);
    assert.equal((await read(other)).title, "Push A");
  });

  await t("lot 41 : annuler plusieurs séries de suite sur deux exercices, puis toute la séance ; l'autre séance du jour intacte", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const pid = await saveProgram(db as never, {
      name: "Pull A",
      exercises: [
        { name: "Tractions", kind: "reps", sets: 2, target: 8, restSec: 90, load: 5 },
        { name: "Gainage", kind: "duree", sets: 2, target: 45, restSec: 60 },
      ],
    });
    let data = await loadData(db as never);
    const day = "2026-12-25";
    const add = (start: string, end: string) => addSlot(db as never, { date: day, start, end, title: "Pull A", habitId: null, kind: "seance", programId: pid }, data);
    const sid = await add("07:00", "08:00");
    const other = await add("18:00", "19:00");
    const [tr, ga] = data.programs[0].exercises;
    const model = JSON.stringify(data.programs);
    const t0 = Date.UTC(2026, 11, 25, 6, 0, 0);
    const start = async (slotId: string, sets: [string, number, number | null][]) => {
      await startWorkout(db as never, { id: slotId, date: day, programId: pid }, t0);
      for (const [typeId, value, load] of sets) await addMeasure(db as never, { date: day, typeId, value, time: "07:10", slotId, load });
    };
    await start(other, [[tr.measureTypeId!, 6, 10]]);
    await start(sid, [[tr.measureTypeId!, 8, 5], [tr.measureTypeId!, 7, 7.5], [ga.measureTypeId!, 40, null]]);
    // Comme l'écran : la dernière série à chaque fois, en revenant à l'exercice précédent, jusqu'à la première.
    const undone: unknown[] = [];
    for (let done = 3; done > 0; done--) {
      data = await loadData(db as never);
      const program = data.programs.find((p) => p.id === pid)!;
      const measures = Object.values(data.measures).flat();
      assert.equal(setsDoneForSlot(program, measures, sid), done);
      const back = await undoLastSet(db as never, sid, program.exercises[lastNotedExercise(program, measures, sid)!].measureTypeId!);
      undone.push([back!.value, back!.load]);
    }
    assert.deepEqual(undone, [[40, null], [7, 7.5], [8, 5]]);
    data = await loadData(db as never);
    assert.deepEqual(data.workouts.map((w) => w.slotId), [other]);

    // Toute la séance, repos en cours, durée, ressenti et note compris.
    await start(sid, [[tr.measureTypeId!, 8, 5], [ga.measureTypeId!, 45, null]]);
    await setWorkoutRest(db as never, sid, { endAt: t0 + 90_000, totalMs: 90_000 });
    await finishWorkout(db as never, sid, t0 + 600_000);
    await setWorkoutRpe(db as never, sid, 7);
    await setWorkoutNote(db as never, sid, "À refaire");
    data = await loadData(db as never);
    const kept = (d: typeof data) => ({ slot: d.slots[day].find((x) => x.id === other), measures: d.measures[day].filter((m) => m.slotId === other), workout: d.workouts.find((w) => w.slotId === other) });
    const before = JSON.stringify(kept(data));
    assert.equal(sessionsBetween(data, day, day).length, 1);
    await deleteSessionRecords(db as never, sid);
    data = await loadData(db as never);
    assert.equal(JSON.stringify(kept(data)), before);
    const slot = data.slots[day].find((x) => x.id === sid)!;
    assert.deepEqual([slot.done, slot.start, slot.end, slot.programId], [false, "07:00", "08:00", pid]);
    assert.equal(data.workouts.some((w) => w.slotId === sid), false);
    assert.equal(data.measures[day].some((m) => m.slotId === sid), false);
    assert.equal(sessionsBetween(data, day, day).length, 0);
    assert.equal(sessionHistory(data).length, 0);
    assert.equal(JSON.stringify(data.programs), model);
  });

  await t("lot 4 : import d'un programme (modèles, blocs Séance Sport datés), retrait sans toucher aux séances faites", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const r = parseProgram(`{
      "version": 1, "nom": "Remise en forme", "semaines": 2,
      "modeles": [
        { "id": "haut", "nom": "Haut du corps", "exercices": [ { "nom": "Pompes", "mode": "reps", "series": 3, "reps": 12, "repos": "1:00" } ] },
        { "id": "cardio", "nom": "Cardio", "exercices": [ { "nom": "Fractionné", "mode": "intervalles", "intervalles": { "groupes": [ { "repetitions": 8, "etapes": [ { "nom": "Effort", "duree": 30 }, { "nom": "Récup", "duree": 30 } ] } ] } } ] }
      ],
      "seances": [
        { "semaine": 1, "jour": "lundi", "modele": "haut", "heure": "18:30" },
        { "semaine": 1, "jour": "jeudi", "modele": "cardio" },
        { "semaine": 2, "jour": "lundi", "modele": "haut", "heure": "7:00", "duree": 45 }
      ]
    }`);
    assert.ok(r.ok, JSON.stringify(r));
    if (!r.ok) return;
    const planId = await importPlan(db as never, r.program, "2026-12-09"); // un mercredi : ramené au lundi 7
    let data = await loadData(db as never);
    assert.deepEqual(data.imports.map((p) => [p.name, p.weeks, p.start, p.removed]), [["Remise en forme", 2, "2026-12-07", false]]);
    assert.deepEqual(data.programs.map((p) => [p.name, p.planId]), [["Haut du corps", planId], ["Cardio", planId]]);
    const all = Object.values(data.slots).flat();
    assert.deepEqual(all.map((s) => [s.date, s.start, s.end, s.untimed, s.title, s.kind, s.categoryId, s.reminderMin]), [
      ["2026-12-07", "18:30", "19:30", false, "Haut du corps", "seance", "cat-sport", 15],
      ["2026-12-10", "", "", true, "Cardio", "seance", "cat-sport", null],
      ["2026-12-14", "07:00", "07:45", false, "Haut du corps", "seance", "cat-sport", 15],
    ]);
    // Séance du 7 faite, celle du 10 commencée : le retrait (le 10) ne supprime que le 14.
    const [d7, d10] = all;
    await setSlotDone(db as never, d7, true);
    await startWorkout(db as never, { id: d10.id, date: d10.date, programId: d10.programId }, Date.now());
    assert.equal(await removePlan(db as never, planId, "2026-12-07"), 1);
    data = await loadData(db as never);
    assert.deepEqual(Object.values(data.slots).flat().map((s) => s.date), ["2026-12-07", "2026-12-10"]);
    assert.equal(data.imports[0].removed, true);
    assert.ok(data.programs.every((p) => p.archived));
    // Sauvegarde et restauration : programmes importés et séances réalisées compris.
    const dump = await dumpDatabase(db as never);
    const dst = fakeDb();
    await migrate(dst as never);
    await restoreDatabase(dst as never, JSON.parse(JSON.stringify(dump)));
    const back = await loadData(dst as never);
    assert.deepEqual([back.imports.length, back.workouts.length, back.programs[1].exercises[0].intervals?.groups[0].repeat], [1, 1, 8]);
  });

  // Lot 57b : jour et heure d'une séance du programme ; les séances faites ou commencées ne bougent pas.
  await t("lot 57b : heure d'une ou de plusieurs séances, jour d'une seule, rappel et semaine allégée", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const r = parseProgram(`{
      "version": 1, "nom": "Prépa 10 km", "semaines": 2,
      "modeles": [ { "id": "c", "nom": "Cardio", "exercices": [ { "nom": "Course", "mode": "duree", "series": 1, "duree": "30:00" } ] } ],
      "seances": [
        { "semaine": 1, "jour": "mercredi", "modele": "c", "duree": 45 },
        { "semaine": 2, "jour": "lundi", "modele": "c" },
        { "semaine": 2, "jour": "mercredi", "modele": "c", "heure": "06:00", "duree": 45 },
        { "semaine": 2, "jour": "samedi", "modele": "c" }
      ]
    }`);
    assert.ok(r.ok, JSON.stringify(r));
    if (!r.ok) return;
    const planId = await importPlan(db as never, r.program, "2026-12-07");
    const load = () => loadData(db as never);
    let data = await load();
    const today = "2026-12-08";
    const at = (date: string) => data.slots[date][0];
    const [wed, mon, early, sat] = ["2026-12-09", "2026-12-14", "2026-12-16", "2026-12-19"].map(at);
    await startWorkout(db as never, { id: wed.id, date: wed.date, programId: wed.programId }, Date.now());
    await setSlotDone(db as never, sat, true); // cochée entre l'ouverture de l'écran et « Enregistrer »
    await savePlanSessionEdit(db as never, mon.id, today, { times: [mon, sat, early, wed].map((s) => timeAt(s, "18:00")) });
    const all = async () => Object.values((data = await load()).slots).flat().map((s) => [s.date, s.start, s.end, s.untimed, s.reminderMin]);
    assert.deepEqual(await all(), [
      ["2026-12-09", "", "", true, null],
      ["2026-12-14", "18:00", "19:00", false, 15],
      ["2026-12-16", "18:00", "18:45", false, 15],
      ["2026-12-19", "", "", true, null],
    ]);
    const model = data.programs.length;
    // Sans heure : le rappel part avec elle. Déplacée : elle seule, sans copie de sa liste.
    await savePlanSessionEdit(db as never, mon.id, today, { times: [timeAt(at("2026-12-14"), "")], date: "2026-12-15" });
    assert.deepEqual((await all()).slice(1, 3), [["2026-12-15", "", "", true, null], ["2026-12-16", "18:00", "18:45", false, 15]]);
    assert.equal(data.programs.length, model);
    await setPlanDeload(db as never, planId, 2, true);
    await savePlanSessionEdit(db as never, early.id, today, { date: "2026-12-18" });
    data = await load();
    assert.equal(at("2026-12-18").deload, true);
    // Refusé : rien n'est écrit, exercices compris.
    const exercises = { name: "Cardio", list: [{ name: "Vélo", kind: "duree" as const, sets: 1, target: 600, restSec: 0 }], all: true };
    await assert.rejects(savePlanSessionEdit(db as never, wed.id, today, { date: "2026-12-10", exercises }));
    await assert.rejects(savePlanSessionEdit(db as never, wed.id, today, { times: [timeAt(wed, "10:00")], exercises }));
    await assert.rejects(savePlanSessionEdit(db as never, early.id, today, { date: "2026-12-07" }));
    data = await load();
    assert.equal(at("2026-12-09").date, "2026-12-09");
    assert.ok(!data.programs.some((p) => p.exercises.some((e) => e.name === "Vélo")));
  });

  await t("lot 57b : migration v25 → v26, les modèles et leurs charges restent, une sauvegarde d'avant se restaure", async () => {
    const db = fakeDb();
    await migrate(db as never);
    await saveProgram(db as never, { name: "Pull A", exercises: [{ name: "Rowing", kind: "reps", sets: 4, target: 8, restSec: 90, load: 60, note: "Coudes serrés" }] });
    db.raw.exec("ALTER TABLE program_exercises DROP COLUMN load_set; PRAGMA user_version = 25;");
    const old = JSON.parse(JSON.stringify(await dumpDatabase(db as never)));
    await migrate(db as never);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    const read = async () => (await loadData(db as never)).programs.flatMap((p) => p.exercises.map((e) => [e.name, e.load, e.note, e.loadSet]));
    assert.deepEqual(await read(), [["Rowing", 60, "Coudes serrés", undefined]]);
    await restoreDatabase(db as never, old);
    assert.deepEqual(await read(), [["Rowing", 60, "Coudes serrés", undefined]]);
  });

  await t("lot 57f : séries réglées en semaine allégée — exactes, à cette séance seulement, le normal ne change jamais", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const today = "2026-12-09"; // mercredi, semaine 1 ; la semaine 2 est allégée
    const file = parseProgram(JSON.stringify({
      version: 1, nom: "Force", semaines: 3,
      modeles: [{ id: "a", nom: "Push A", exercices: [{ nom: "Ring dips", mode: "reps", series: 4, reps: 8 }, { nom: "Pompes", mode: "reps", series: 3, reps: 10 }, { nom: "Planche", mode: "duree", series: 1, duree: 45 }] }],
      seances: [[1, "vendredi"], [2, "lundi"], [2, "jeudi"], [3, "lundi"]].map(([semaine, jour]) => ({ semaine, jour, modele: "a" })),
    }));
    if (!file.ok) throw new Error(file.errors.join());
    const planId = await importPlan(db as never, file.program, "2026-12-07");
    await setPlanDeload(db as never, planId, 2, true);
    const [normal1, light, light2, normal3] = ["2026-12-11", "2026-12-14", "2026-12-17", "2026-12-21"];
    const load = () => loadData(db as never);
    const at = async (date: string) => {
      const data = await load();
      const s = data.slots[date][0];
      return { data, s, own: data.programs.find((p) => p.id === s.programId)! };
    };
    const read = async (...dates: string[]) => Promise.all(dates.map(async (d) => { const { data, s } = await at(d); return sessionProgram(data, s)!.exercises.map((e) => e.sets).join(" "); }));
    /** « Enregistrer » de l'écran de la séance : brouillon affiché, changé par `edit`. */
    const save = async (date: string, edit: (d: ExerciseDraft[]) => ExerciseDraft[], all = false) => {
      const { s, own } = await at(date);
      const r = checkProgramDraft({ name: own.name, exercises: edit(sessionDrafts(own, !!s.deload)) });
      if (!r.ok) throw new Error(r.error);
      await savePlanSessionEdit(db as never, s.id, today, { exercises: { name: own.name, list: r.value.exercises, all } });
    };
    const first = (f: (d: ExerciseDraft) => ExerciseDraft) => (l: ExerciseDraft[]) => l.map((d, i) => (i ? d : f(d)));
    const model = (await at(normal1)).own.id;
    assert.deepEqual(await read(normal1, light, light2, normal3), ["4 3 1", "3 2 1", "3 2 1", "4 3 1"]);

    // 3 → 4 : exact pour cet exercice et cette séance ; le reste de la semaine reste allégé, le modèle ne change pas.
    await save(light, first((d) => stepField(d, "sets", 1)));
    assert.deepEqual(await read(normal1, light, light2, normal3), ["4 3 1", "4 2 1", "3 2 1", "4 3 1"]);
    // Interrupteur coupé puis remis ; sauvegarde restaurée.
    await setPlanDeload(db as never, planId, 2, false);
    assert.deepEqual(await read(light, light2), ["4 3 1", "4 3 1"]);
    await setPlanDeload(db as never, planId, 2, true);
    await restoreDatabase(db as never, JSON.parse(JSON.stringify(await dumpDatabase(db as never))));
    assert.deepEqual(await read(light, light2), ["4 2 1", "3 2 1"]);
    // Retour au nombre allégé : le réglage est annulé, la séance suit de nouveau son modèle.
    await save(light, first((d) => stepField(d, "sets", -1)));
    assert.deepEqual([await read(light), (await at(light)).own.id], [["3 2 1"], model]);

    // Kilos seuls, pour toutes : aucune série ne bouge nulle part.
    await save(light, first((d) => stepField(d, "load", 1)), true);
    assert.deepEqual([await read(normal1, light, light2, normal3), (await at(normal3)).own.exercises[0].load, (await at(light)).own.id], [["4 3 1", "3 2 1", "3 2 1", "4 3 1"], 2.5, model]);
    // Séries, kilos, ordre et retrait, pour toutes : les séries restent à celle-ci, le reste passe à toutes.
    await save(light, (l) => [stepField(l[2], "sets", 1), stepField(stepField(l[0], "sets", 1), "load", 1)], true);
    assert.deepEqual(await read(normal1, light, light2, normal3), ["1 4", "2 4", "1 3", "1 4"]);
    assert.deepEqual([(await at(light)).own.exercises[1].load, (await at(normal3)).own.exercises[1].load, (await at(light)).own.sourceId], [5, 5, model]);

    // Séries gonflées avant ce lot (5 réglées pour en faire 4) : montrées 4, et « Toutes » ne les donne pas aux autres.
    const old = await at(light2);
    await saveProgramForSlot(db as never, old.s.id, { name: "Push A", exercises: old.own.exercises.map((e, i) => ({ ...e, loadSet: undefined, sets: i ? 5 : 1 })) });
    assert.deepEqual(await read(light2), ["1 4"]);
    await save(light2, (l) => l.map((d) => (d.kind === "reps" ? stepField(d, "load", 1) : d)), true);
    assert.deepEqual(await read(normal1, light2, normal3), ["1 4", "1 4", "1 4"]);
    assert.equal((await at(light2)).own.exercises[1].setsByHand, 4);

    // Commencée : le prévu gardé est celui affiché, et l'interrupteur ne la change plus.
    const s = (await at(light)).s;
    await startWorkout(db as never, { id: s.id, date: s.date, programId: s.programId }, Date.now());
    const planned = async () => (await load()).workouts.find((w) => w.slotId === s.id)!.planned!.map((e) => e.sets);
    assert.deepEqual(await planned(), [2, 4]);
    await setPlanDeload(db as never, planId, 2, false);
    assert.deepEqual(await read(light), ["2 4"]);
    // Changée pendant l'entraînement : le prévu suit à la fin.
    await save(light, first((d) => stepField(d, "sets", -1)));
    await finishWorkout(db as never, s.id, Date.now() + 60_000);
    assert.deepEqual([await read(light), await planned()], [["1 4"], [1, 4]]);
    // Un modèle ne garde jamais de nombre réglé à la main.
    assert.ok((await load()).programs.every((p) => p.sourceId || p.exercises.every((e) => !e.setsByHand)));
  });

  await t("lot 57f : migration v28 → v29, les réglages d'avant restent allégés, une sauvegarde d'avant se restaure", async () => {
    const db = fakeDb();
    await migrate(db as never);
    await saveProgram(db as never, { name: "Push A", exercises: [{ name: "Dips", kind: "reps", sets: 4, target: 8, restSec: 90 }] });
    db.raw.exec("ALTER TABLE program_exercises DROP COLUMN sets_by_hand; PRAGMA user_version = 28;");
    const old = JSON.parse(JSON.stringify(await dumpDatabase(db as never)));
    await migrate(db as never);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    const read = async () => (await loadData(db as never)).programs.flatMap((p) => p.exercises.map((e) => [e.name, e.sets, e.setsByHand]));
    assert.deepEqual(await read(), [["Dips", 4, undefined]]);
    await restoreDatabase(db as never, old);
    assert.deepEqual(await read(), [["Dips", 4, undefined]]);
  });

  await t("lot 57b : une charge réglée en préparant passe avant la dernière fois, une seule fois", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const ex = (load: number, x = {}) => ({ name: "Rowing", kind: "reps" as const, sets: 2, target: 8, restSec: 90, load, ...x });
    const model = await saveProgram(db as never, { name: "Pull A", exercises: [ex(60)] });
    const load = () => loadData(db as never);
    // Jours autour d'aujourd'hui : « Toutes » garde le moment du réglage, lu à l'horloge.
    const today = toKey(new Date());
    const add = async (n: number) => addSlot(db as never, { date: addDays(today, n), start: "18:00", end: "19:00", title: "Pull A", habitId: null, kind: "seance", programId: model }, await load());
    const [past, one, two, three] = [await add(-3), await add(1), await add(3), await add(5)];
    const typeId = (await load()).programs[0].exercises[0].measureTypeId!;
    const doIt = async (id: string, kg: number) => {
      const s = Object.values((await load()).slots).flat().find((x) => x.id === id)!;
      await startWorkout(db as never, { id, date: s.date, programId: s.programId! }, 0);
      await addMeasures(db as never, [1, 2].map((n) => ({ date: s.date, typeId, value: 8, time: `18:1${n}`, slotId: id, load: kg })));
      await finishWorkout(db as never, id, 60_000);
    };
    /** Charge de départ de la première série, comme à l'écran Séance. */
    const first = async (id: string) => {
      const data = await load();
      const s = Object.values(data.slots).flat().find((x) => x.id === id)!;
      const e = data.programs.find((p) => p.id === s.programId)!.exercises[0];
      return nextLoad(data, s, e).load;
    };
    await doIt(past, 57.5);
    // Pas touchée : la dernière fois, même si le prévu change par ailleurs.
    await saveProgramForComing(db as never, one, today, [ex(65)]);
    assert.deepEqual([await first(one), await first(two)], [57.5, 57.5]);
    // Touchée, pour toutes : la prochaine la prend ; celle d'après repart de ce qui a été fait (prévu 62,5, fait 60).
    await saveProgramForComing(db as never, one, today, [ex(62.5, { loadSet: LOAD_TOUCHED })]);
    assert.equal(await first(one), 62.5);
    await doIt(one, 60);
    assert.equal(await first(two), 60);
    // « Juste celle-ci », deux séances à l'avance : elle tient malgré la séance faite entre-temps.
    await saveProgramForSlot(db as never, three, { name: "Pull A", exercises: [ex(70, { loadSet: LOAD_TOUCHED })] });
    await doIt(two, 61);
    assert.equal(await first(three), 70);
    // Réglée de nouveau sans toucher à la charge, elle garde sa marque ; sauvegardée et restaurée aussi.
    const kept = (await load()).programs.find((p) => p.sourceId === model && p.exercises[0].load === 70)!;
    await saveProgramForSlot(db as never, three, { name: "Pull A", exercises: [ex(70, { sets: 3, loadSet: kept.exercises[0].loadSet })] });
    assert.equal(await first(three), 70);
    await restoreDatabase(db as never, JSON.parse(JSON.stringify(await dumpDatabase(db as never))));
    assert.equal(await first(three), 70);
    // Dupliquée une fois faite : la copie repart de ce qui a été fait.
    await doIt(three, 68);
    const data = await load();
    const again = await addSlot(db as never, { date: addDays(today, 8), start: "18:00", end: "19:00", title: "Pull A", habitId: null, kind: "seance", programId: Object.values(data.slots).flat().find((s) => s.id === three)!.programId }, data);
    assert.equal(await first(again), 68);
  });

  // P2b : réimport d'un tableau. Les séances à venir non commencées sont remplacées ; la séance commencée, la séance
  // faite, leurs modèles et l'historique des exercices restent ; un exercice garde son type de mesure (historique continu).
  await t("P2b : réimport d'un tableau (remplacement, modèles, historique)", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const r = parseProgram(`{
      "version": 1, "nom": "Prépa", "semaines": 2,
      "modeles": [ { "id": "c", "nom": "Force", "exercices": [ { "nom": "Squat", "mode": "reps", "series": 4, "reps": 8, "charge": 40, "repos": 90 } ] } ],
      "seances": [
        { "semaine": 1, "jour": "lundi", "modele": "c", "heure": "18:00" },
        { "semaine": 1, "jour": "mercredi", "modele": "c", "heure": "18:00" },
        { "semaine": 2, "jour": "lundi", "modele": "c", "heure": "18:00" },
        { "semaine": 2, "jour": "mercredi", "modele": "c", "heure": "18:00" }
      ]
    }`);
    assert.ok(r.ok, JSON.stringify(r));
    if (!r.ok) return;
    const planId = await importPlan(db as never, r.program, "2026-12-07");
    let data = await loadData(db as never);
    const today = "2026-12-09";
    const wed = data.slots["2026-12-09"][0];
    await startWorkout(db as never, { id: wed.id, date: wed.date, programId: wed.programId }, Date.now());
    data = await loadData(db as never);
    const plan = data.imports.find((p) => p.id === planId)!;
    const squatType = data.programs.find((p) => p.name === "Force")!.exercises[0].measureTypeId;
    const sheet = parsePlanSheet(buildXlsx([{ name: "Programme", rows: [
      [...PLAN_SHEET_COLUMNS],
      [1, "Mercredi", "18:00", "Force", "Squat", null, 4, 8, 40, 90, null], // commencée : ignorée
      [2, "Lundi", "18:00", "Force", "squat", null, 5, 5, 60, 120, null],
      [2, "Mercredi", "18:00", "Force", "Squat", null, 5, 5, 60, 120, null],
      [3, "Vendredi", "07:00", "Mobilité", "Gainage", null, 3, "45 s", null, 30, null],
    ] }]));
    assert.ok(sheet.ok, JSON.stringify(sheet));
    if (!sheet.ok) return;
    const re = planReimport(data, plan, sheet.sessions, today);
    assert.ok(re.ok, JSON.stringify(re));
    if (!re.ok) return;
    assert.equal(re.value.replaced, 2);
    assert.equal(await replacePlanSessions(db as never, planId, today, re.value), 3);
    data = await loadData(db as never);
    const all = Object.values(data.slots).flat().sort((a, b) => a.date.localeCompare(b.date));
    assert.deepEqual(all.map((s) => [s.date, s.start, s.end, s.title, s.reminderMin, s.planId === planId]), [
      ["2026-12-07", "18:00", "19:00", "Force", 15, true], // passée : gardée
      ["2026-12-09", "18:00", "19:00", "Force", 15, true], // commencée : gardée
      ["2026-12-14", "18:00", "19:00", "Force", 15, true],
      ["2026-12-16", "18:00", "19:00", "Force", 15, true],
      ["2026-12-25", "07:00", "08:00", "Mobilité", 15, true],
    ]);
    assert.equal(data.slots["2026-12-09"][0].id, wed.id);
    const force = data.programs.find((p) => p.name === "Force")!;
    assert.deepEqual(force.exercises.map((e) => [e.name, e.sets, e.target, e.load, e.restSec, e.measureTypeId]), [["squat", 5, 5, 60, 120, squatType]]);
    assert.equal(data.slots["2026-12-14"][0].programId, force.id); // même modèle, réécrit
    const mob = data.programs.find((p) => p.name === "Mobilité")!;
    assert.equal(mob.planId, planId);
    assert.equal(data.slots["2026-12-25"][0].programId, mob.id);
    assert.equal(data.imports.find((p) => p.id === planId)!.weeks, 3);
  });

  await t("lot 57d2 : le tableau du programme en cours devient le suivant, sans toucher à celui en cours", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const r = parseProgram(`{ "version": 1, "nom": "Force", "semaines": 2, "modeles": [ { "id": "a", "nom": "Pull A", "exercices": [ { "nom": "Tractions", "mode": "reps", "series": 4, "reps": 8 } ] }, { "id": "d", "nom": "Pull A deload", "exercices": [ { "nom": "Tractions", "mode": "reps", "series": 4, "reps": 8 } ] } ],
      "seances": [ { "semaine": 1, "jour": "lundi", "modele": "a", "heure": "18:00" }, { "semaine": 2, "jour": "lundi", "modele": "d", "heure": "18:00" } ] }`);
    assert.ok(r.ok, JSON.stringify(r));
    if (!r.ok) return;
    const planId = await importPlan(db as never, r.program, "2026-12-07");
    const before = await loadData(db as never);
    const plan = before.imports[0];
    assert.deepEqual(plan.deloadWeeks, [2]);
    const book = planWorkbook(before, plan);
    book[0].rows[1][5] = "Gainage";
    const file = readPlanFile(buildXlsx(book), "Force.xlsx", before, "2026-12-08");
    const recap = file.ok ? sheetRecap(before, file.value, false, "2026-12-08") : file;
    assert.ok(recap.ok, JSON.stringify(recap));
    if (!recap.ok) return;
    const next = await importPlan(db as never, recap.value.program, "2026-12-21");
    const after = await loadData(db as never);
    const of = (d: typeof after, id: string) => Object.values(d.slots).flat().filter((s) => s.planId === id).sort((a, b) => a.date.localeCompare(b.date));
    assert.deepEqual(of(after, planId), of(before, planId));
    assert.deepEqual(after.programs.filter((p) => p.planId === planId), before.programs.filter((p) => p.planId === planId));
    assert.deepEqual(of(after, next).map((s) => [s.date, s.start, !!s.deload]), [["2026-12-21", "18:00", false], ["2026-12-28", "18:00", true]]);
    assert.deepEqual(after.imports.find((p) => p.id === next)?.deloadWeeks, [2]);
    // Même exercice : l'historique continue, avec le type changé dans le tableau.
    const typeId = (id: string) => after.programs.find((p) => p.planId === id)!.exercises[0].measureTypeId;
    assert.equal(typeId(next), typeId(planId));
    assert.equal(after.measureTypes.find((m) => m.id === typeId(next))?.exerciseType, "Gainage");
  });

  // Lot 7 : une séance importée sans heure apparaissait deux fois (dans « À faire », puis dans la frise
  // une fois recréée à la main avec une heure). « Planifier » lui donne une heure : le même bloc descend
  // dans la frise, toujours relié à son modèle et à son programme.
  await t("lot 7 : séance importée sans heure planifiée à une heure, affichée une seule fois", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const r = parseProgram(`{
      "version": 1, "nom": "Prépa", "semaines": 1,
      "modeles": [ { "id": "c", "nom": "Cardio", "exercices": [ { "nom": "Course", "mode": "duree", "series": 1, "duree": "30:00" } ] } ],
      "seances": [ { "semaine": 1, "jour": "jeudi", "modele": "c" } ]
    }`);
    assert.ok(r.ok, JSON.stringify(r));
    if (!r.ok) return;
    const planId = await importPlan(db as never, r.program, "2026-12-07");
    const day = "2026-12-10";
    let data = await loadData(db as never);
    const [s] = data.slots[day];
    // Avant : dans « Sans horaire », pas dans la frise.
    assert.deepEqual(todoItems(data, day).flatMap((i) => (i.kind === "slot" ? [i.slot.id] : [])), [s.id]);
    assert.equal(dayFlow(data.slots[day], "07:00", day, day).filter((i) => i.kind === "slot").length, 0);
    // « Planifier » : l'éditeur enregistre le même bloc avec une heure (comme saveBlock de l'écran Aujourd'hui).
    await updateSlotBlock(db as never, s.id, { title: s.title, start: "18:00", end: "18:45", habitId: null, kind: "seance", untimed: false, reminderMin: 15, measureIds: [], programId: s.programId, categoryId: s.categoryId, date: day, note: "" });
    data = await loadData(db as never);
    assert.equal(data.slots[day].length, 1);
    const [after] = data.slots[day];
    assert.deepEqual([after.id, after.start, after.untimed, after.programId], [s.id, "18:00", false, s.programId]);
    assert.equal(data.programs.find((p) => p.id === after.programId)?.planId, planId);
    assert.equal(todoItems(data, day).filter((i) => i.kind === "slot").length, 0);
    assert.deepEqual(dayFlow(data.slots[day], "07:00", day, day).flatMap((i) => (i.kind === "slot" ? [i.slot.id] : [])), [s.id]);
  });

  // Données de test de la version web (?seed=extreme) : une erreur SQL y bloquait tout le contrôle visuel
  // (vu au lot 6 : mauvais nom de colonne puis de table). Elles doivent se charger sans erreur.
  await t("données de test extrêmes chargées sans erreur, avec les blocs visés par le widget", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const { seedForTests } = await import("../src/db/test-seed");
    await seedForTests(db as never, "extreme");
    const data = await loadData(db as never);
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    assert.equal(data.slots[today]?.find((s) => s.id === "bloc-widget")?.start, "06:00");
    assert.equal(data.rules.find((r) => r.id === "regle-widget")?.title, "Bloc ouvert par le widget");
  });

  // Chantier « fluidité » : 3 ans de données ordinaires (?seed=annees) pour mesurer les temps de chargement.
  // Elles doivent se charger sans erreur et couvrir vraiment 3 ans, toujours les mêmes d'une mesure à l'autre.
  await t("données de test sur 3 ans chargées sans erreur, répétables", async () => {
    const { seedForTests } = await import("../src/db/test-seed");
    const counts = async () => {
      const db = fakeDb();
      await migrate(db as never);
      await seedForTests(db as never, "annees");
      const d = await loadData(db as never);
      const days = Object.keys(d.journal).sort();
      return {
        journal: days.length,
        span: Math.round((Date.parse(days[days.length - 1]) - Date.parse(days[0])) / 86_400_000),
        sleep: Object.keys(d.sleep).length,
        morning: Object.keys(d.morning).length,
        measures: Object.values(d.measures).flat().length,
        workouts: d.workouts.length,
      };
    };
    const a = await counts();
    assert.ok(a.span > 3 * 365 - 10, `journal sur ${a.span} jours`);
    assert.ok(a.journal > 800 && a.sleep > 900 && a.morning > 800, JSON.stringify(a));
    assert.ok(a.measures > 3000 && a.workouts > 300, JSON.stringify(a));
    assert.deepEqual(await counts(), a);
  });

  // Chantier « fluidité » : données partagées par tous les écrans, chargées une fois, relues après une écriture.
  await t("données partagées : relues après une écriture, une fois par transaction, et au changement de jour", async () => {
    const { createDataStore } = await import("../src/db/live-data");
    const raw = fakeDb();
    await migrate(raw as never);
    let clock = new Date(2026, 11, 8, 23, 59);
    let loads = 0;
    const changes: string[][] = [];
    const store = createDataStore(raw as never, {
      load: async (db) => {
        loads++;
        return loadData(db);
      },
      afterLoad: (_d, changed) => changes.push([...changed].sort()),
      now: () => clock,
    });
    const tick = () => new Promise((r) => setTimeout(r, 5));
    let seen = 0;
    store.subscribe(() => seen++);
    await store.refresh();
    assert.deepEqual([loads, seen, store.get().today, changes[0]], [1, 1, "2026-12-08", ["*"]]);

    // Une écriture (journal avec tirets, accents, majuscules) : relue sans rien demander, visible pour tous.
    await saveJournal(store.db, "2026-12-08", { mood: 3, energy: 2, text: "Séance #Mal-de-tête ÉTÉ" });
    await tick();
    assert.equal(store.get().data?.journal["2026-12-08"]?.text, "Séance #Mal-de-tête ÉTÉ");
    assert.deepEqual([loads, changes[1]], [2, ["journal_entries"]]);

    // Une transaction de plusieurs écritures : une seule relecture, après elle.
    await addHabit(store.db, "Lire", 7);
    await tick();
    const habit = store.get().data!.habits[0].id;
    loads = 0;
    await setHabitChecked(store.db, "2026-12-08", habit, true);
    await tick();
    assert.equal(loads, 1);
    assert.deepEqual(store.get().data?.checks["2026-12-08"], [habit]);

    // Écriture suivie d'un « reload » demandé par l'écran : une seule relecture.
    loads = 0;
    await saveSleep(store.db, { date: "2026-12-08", bed: "23:00", wake: "07:00", quality: 3, awakenings: 0 });
    await store.refresh();
    await tick();
    assert.equal(loads, 1);

    // Une requête qui ne change rien (suppression d'une nuit absente) : pas de relecture.
    loads = 0;
    await deleteSleep(store.db, "2020-01-01");
    await tick();
    assert.equal(loads, 0);

    // Même jour : rien ; passage de minuit : nouveau jour et relecture.
    await store.checkDay();
    assert.equal(loads, 0);
    clock = new Date(2026, 11, 9, 0, 0, 1);
    await store.checkDay();
    assert.deepEqual([loads, store.get().today], [1, "2026-12-09"]);
  });

  // Fluidité, lot F3 : après une écriture, seules les parties touchées sont relues. Les données doivent rester
  // exactement celles d'une relecture complète, quel que soit le type d'écriture ; et une écriture qui ne concerne
  // pas les rappels (mesure, séance) ne les reprogramme pas.
  await t("relecture partielle identique à une relecture complète, rappels seulement si besoin", async () => {
    const { createDataStore } = await import("../src/db/live-data");
    const { affectsReminders } = await import("../src/logic");
    const raw = fakeDb();
    await migrate(raw as never);
    const { seedForTests } = await import("../src/db/test-seed");
    await seedForTests(raw as never, "extreme");
    const changes: string[][] = [];
    const store = createDataStore(raw as never, { afterLoad: (_d, changed) => changes.push([...changed].sort()) });
    await store.refresh();
    const db = store.db;
    const tick = () => new Promise((r) => setTimeout(r, 5));
    const same = async (what: string) => {
      await tick();
      assert.deepEqual(store.get().data, await loadData(raw as never), what);
    };
    const d0 = store.get().data!;
    const today = Object.keys(d0.slots).sort().pop()!;
    const habit = d0.habits[1].id;
    const type = d0.measureTypes[0].id;

    await setHabitChecked(db, today, habit, !d0.checks[today]?.includes(habit));
    await same("habitude cochée");
    await saveJournal(db, today, { mood: 1, energy: 4, text: "Écrit #Mal-de-tête après coup" });
    await same("journal");
    await addNote(db, today, "21:00", "Note du soir");
    await same("note");
    await setDaysOff(db, ["2031-01-02"], "off");
    await same("jour off");
    await addCategory(db, "Lecture-Été", "#123456");
    await same("catégorie");
    await addRule(db, { title: "Règle ajoutée", start: "06:00", end: "06:30", habitId: null, type: "daily", days: [], from: today });
    await same("règle");
    await saveProgram(db, { name: "Programme ajouté", exercises: [{ name: "Gainage", kind: "duree", sets: 2, target: 30, restSec: 30 }] });
    await same("programme");
    await saveSettings(db, { first_name: "Zoé" });
    await same("réglage");
    assert.notEqual(store.get().data, d0);

    changes.length = 0;
    await addMeasure(db, { date: today, typeId: type, value: 42, time: "12:00" });
    await same("mesure");
    assert.deepEqual(changes, [["measures"]]);
    assert.equal(affectsReminders(changes[0]), false);
    await setSlotDone(db, store.get().data!.slots[today][0], true);
    await same("bloc fait");
    assert.equal(affectsReminders(changes[1]), true);
  });

  await t("lot 23 : bloc-notes (migration v17 → v18, écriture, épingle, sauvegarde, à part des notes du jour)", async () => {
    // Base v17 telle que publiée : la table du bloc-notes n'existe pas encore, les notes du jour restent.
    const db = fakeDb();
    await migrate(db as never);
    db.raw.exec(`DROP TABLE notepad_notes; PRAGMA user_version = 17;
      INSERT INTO day_notes (id, date, time, text) VALUES ('n1', '2026-12-20', '10:00', 'Note du jour');`);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    assert.deepEqual(columns(db, "notepad_notes"), ["id", "icon", "title", "body", "pinned", "created_at", "updated_at"]);
    let d = await loadData(db as never);
    assert.deepEqual(d.notepad, []);
    assert.equal(d.notes["2026-12-20"].length, 1);

    const id = await addNotepadNote(db as never, { title: "Courses", body: "[ ] Lait\n[x] Pain", icon: "panier" }, new Date(2026, 11, 20, 9, 5, 7));
    const other = await addNotepadNote(db as never, { body: "Idée #mal-de-tête" }, new Date(2026, 11, 20, 10, 0));
    d = await loadData(db as never);
    assert.deepEqual(d.notepad[0], { id, icon: "panier", title: "Courses", body: "[ ] Lait\n[x] Pain", pinned: false, createdAt: "2026-12-20 09:05:07", updatedAt: "2026-12-20 09:05:07" });
    assert.equal(d.notepad[1].icon, null);
    assert.equal(d.notepad[1].title, "");
    // Une note du bloc-notes n'est pas une note du jour.
    assert.equal(d.notes["2026-12-20"].length, 1);

    // Modifier : date de modification à jour, création gardée ; épingler ne compte pas comme une modification.
    await updateNotepadNote(db as never, id, { body: "[x] Lait\n[x] Pain" }, new Date(2026, 11, 21, 8, 0));
    await setNotepadPinned(db as never, id, true);
    await updateNotepadNote(db as never, other, {}, new Date(2026, 11, 22, 8, 0)); // rien à changer : rien n'est écrit
    d = await loadData(db as never);
    const n = d.notepad.find((x) => x.id === id)!;
    assert.equal(n.body, "[x] Lait\n[x] Pain");
    assert.equal(n.pinned, true);
    assert.equal(n.createdAt, "2026-12-20 09:05:07");
    assert.equal(n.updatedAt, "2026-12-21 08:00:00");
    assert.equal(d.notepad.find((x) => x.id === other)!.updatedAt, "2026-12-20 10:00:00");
    await updateNotepadNote(db as never, other, { icon: "ampoule", title: "Idées" }, new Date(2026, 11, 22, 8, 0));
    d = await loadData(db as never);
    assert.deepEqual([d.notepad[1].icon, d.notepad[1].title, d.notepad[1].body], ["ampoule", "Idées", "Idée #mal-de-tête"]);

    // Sauvegarde : le bloc-notes part et revient avec le reste.
    const dump = await dumpDatabase(db as never);
    assert.equal(dump.tables.notepad_notes.length, 2);
    await deleteNotepadNote(db as never, id);
    assert.equal((await loadData(db as never)).notepad.length, 1);
    await restoreDatabase(db as never, dump);
    d = await loadData(db as never);
    assert.equal(d.notepad.length, 2);
    assert.equal(d.notepad.find((x) => x.id === id)!.pinned, true);
    // Sauvegarde d'avant le bloc-notes (v17) : restaurée sans erreur.
    const old = { ...dump, schemaVersion: 17, tables: { ...dump.tables } };
    delete (old.tables as Record<string, unknown>).notepad_notes;
    await restoreDatabase(db as never, old);
    assert.equal((await loadData(db as never)).notes["2026-12-20"].length, 1);
  });

  await t("P3a : migration v18 → v19 (modèles deload rangés), semaine deload, séance ajoutée ou modifiée", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const r = parseProgram(`{
      "version": 1, "nom": "PPL", "semaines": 3,
      "modeles": [ { "id": "a", "nom": "Push A", "exercices": [ { "nom": "Dips", "mode": "reps", "series": 4, "reps": 8, "charge": 10, "repos": 90 } ] },
                   { "id": "f", "nom": "Footing", "exercices": [ { "nom": "Course", "mode": "distance", "distance": 5 } ] } ],
      "seances": [
        { "semaine": 1, "jour": "lundi", "modele": "a", "heure": "18:00" }, { "semaine": 1, "jour": "mardi", "modele": "a" },
        { "semaine": 2, "jour": "lundi", "modele": "a", "heure": "18:00" }, { "semaine": 2, "jour": "mardi", "modele": "f" },
        { "semaine": 3, "jour": "lundi", "modele": "a", "heure": "18:00" }
      ] }`);
    assert.ok(r.ok, JSON.stringify(r));
    if (!r.ok) return;
    // Programme en cours : la semaine 1 est la semaine d'aujourd'hui (la migration lit la date du téléphone).
    const now = toKey(new Date());
    const monday = mondayOf(now);
    const planId = await importPlan(db as never, r.program, addDays(monday, -7));
    // Base v18 telle que publiée : les séances du programme sont liées à un modèle « deload » à part.
    const dId = await saveProgram(db as never, { name: "Push A – Déload", exercises: [{ name: "Dips", kind: "reps", sets: 2, target: 6, restSec: 60 }] });
    const solo = await saveProgram(db as never, { name: "Jambes deload", exercises: [{ name: "Squat", kind: "reps", sets: 2, target: 6, restSec: 60 }] });
    db.raw.prepare("UPDATE programs SET plan_id = ? WHERE id = ?").run(planId, dId);
    db.raw.prepare("UPDATE slots SET program_id = ?, title = 'Push A – Déload' WHERE plan_id = ? AND title = 'Push A'").run(dId, planId);
    db.raw.prepare("UPDATE slots SET title = 'Push du soir' WHERE date = ?").run(addDays(monday, 7));
    // Semaine 1 (passée) : faite et notée. Son historique ne doit pas bouger.
    const past = (await loadData(db as never)).slots[addDays(monday, -7)][0];
    await startWorkout(db as never, { id: past.id, date: past.date, programId: dId }, Date.now());
    await setSlotDone(db as never, past, true);
    db.raw.exec("ALTER TABLE slots DROP COLUMN deload; ALTER TABLE program_plans DROP COLUMN deload_weeks; PRAGMA user_version = 18;");
    const dump18 = await dumpDatabase(db as never);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);

    const verify = async () => {
      const d = await loadData(db as never);
      const normal = d.programs.find((p) => p.name === "Push A" && !p.archived)!;
      assert.deepEqual(d.programs.filter((p) => p.archived).map((p) => p.id), [dId]);
      assert.ok(d.programs.some((p) => p.id === solo && !p.archived)); // sans version normale : gardé
      const at = (n: number) => d.slots[addDays(monday, n)][0];
      assert.deepEqual([at(-7).programId, at(-7).title, at(-7).done, !!at(-7).deload], [dId, "Push A – Déload", true, false]);
      assert.equal(d.workouts[0].programId, dId);
      assert.deepEqual([at(7).programId, at(7).title, !!at(7).deload], [normal.id, "Push du soir", true]); // titre à la main gardé
      const weeks = d.imports[0].deloadWeeks!;
      assert.ok(weeks.includes(3) && !weeks.includes(1), JSON.stringify(weeks));
      return { d, normal };
    };
    await verify();
    // Une sauvegarde d'avant le lot, restaurée, est rangée de la même façon.
    await restoreDatabase(db as never, dump18);
    const { normal } = await verify();

    // Semaine deload d'un geste, puis retirée ; une séance commencée garde ce qu'elle était.
    const s3 = async () => (await loadData(db as never)).slots[addDays(monday, 7)][0];
    await setPlanDeload(db as never, planId, 3, false);
    assert.equal((await s3()).deload, undefined);
    await setPlanDeload(db as never, planId, 3, true);
    let d = await loadData(db as never);
    assert.equal(sessionProgram(d, await s3())!.exercises[0].sets, 3);
    assert.equal(d.programs.find((p) => p.id === normal.id)!.exercises[0].sets, 4);

    // Ajouter dans la semaine deload : allégée ; la déplacer dans une semaine normale (ou par la fiche du bloc) : normale.
    await setPlanDeload(db as never, planId, 2, false);
    const day = addDays(monday, 9);
    await savePlanSession(db as never, planId, now, { date: day, start: "18:00", end: "19:00", untimed: false, model: { id: normal.id, name: normal.name } });
    d = await loadData(db as never);
    let s = d.slots[day][0];
    assert.deepEqual([s.title, s.kind, s.reminderMin, s.categoryId, s.planId, s.deload], ["Push A", "seance", 15, "cat-sport", planId, true]);
    const sunday = addDays(monday, 6);
    await savePlanSession(db as never, planId, now, { id: s.id, date: sunday, start: "", end: "", untimed: true });
    s = Object.values((await loadData(db as never)).slots).flat().find((x) => x.id === s.id)!;
    assert.deepEqual([s.date, s.untimed, s.reminderMin, s.programId, s.deload], [sunday, true, null, normal.id, undefined]);
    await updateSlotBlock(db as never, s.id, { date: day });
    s = (await loadData(db as never)).slots[day][0];
    assert.equal(s.deload, true);
    await startWorkout(db as never, { id: s.id, date: s.date, programId: s.programId }, Date.now());
    await setPlanDeload(db as never, planId, 3, false);
    d = await loadData(db as never);
    assert.equal(d.slots[day][0].deload, true);
    assert.equal((await s3()).deload, undefined);
    await assert.rejects(savePlanSession(db as never, planId, now, { id: s.id, date: day, start: "", end: "", untimed: true }));
    await assert.rejects(savePlanSession(db as never, planId, now, { date: addDays(now, -1), start: "", end: "", untimed: true, model: { id: normal.id, name: normal.name } }));

    // Import d'un programme qui contient une version deload : semaine en deload, pas de modèle en double.
    const i = parseProgram(`{ "version": 1, "nom": "B", "semaines": 2,
      "modeles": [ { "id": "a", "nom": "Pull", "exercices": [ { "nom": "Row", "mode": "reps", "series": 3, "reps": 8 } ] },
                   { "id": "ad", "nom": "Pull deload", "exercices": [ { "nom": "Row", "mode": "reps", "series": 2, "reps": 8 } ] } ],
      "seances": [ { "semaine": 1, "jour": "lundi", "modele": "a" }, { "semaine": 2, "jour": "lundi", "modele": "ad" } ] }`);
    assert.ok(i.ok);
    if (!i.ok) return;
    const b = await importPlan(db as never, i.program, addDays(monday, 28));
    d = await loadData(db as never);
    assert.deepEqual(d.imports.find((p) => p.id === b)!.deloadWeeks, [2]);
    const pull = d.slots[addDays(monday, 35)][0];
    assert.deepEqual([pull.title, sessionProgram(d, pull)!.exercises[0].sets], ["Pull", 2]);
    // « Pull » allégé en semaine 2 compte comme la même séance que la semaine 1 (une série de moins : 3 → 2).
    assert.equal(pull.programId, d.slots[addDays(monday, 28)][0].programId);
  });

  await t("lot 57c : programme composé de zéro, relu, recréé ; séance ajoutée un jour", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const draft = (name: string, x = {}) => ({ ...NEW_EXERCISE, name, ...x });
    const pull = { name: "Pull A", drafts: [draft("Tractions lestées", { load: "10", loadSet: LOAD_TOUCHED, type: "Pull" as const })] };
    let w = placeSession(EMPTY_WEEK, 0, pull, "18:00");
    w = placeSession(w, 3, pull, "");
    w = placeSession(w, 5, { name: "Cardio A", drafts: [draft("Footing", { kind: "duree", sets: "1", target: "30:00", type: "Cardio" as const })] }, "10:00");
    const r = buildNewPlan(w, 2, "Programme du 4 janvier");
    assert.ok(r.ok);
    if (!r.ok) return;
    const planId = await importPlan(db as never, r.program, "2027-01-04");
    let d = await loadData(db as never);
    assert.deepEqual(d.imports.map((p) => [p.id, p.name, p.weeks, p.start]), [[planId, "Programme du 4 janvier", 2, "2027-01-04"]]);
    assert.deepEqual(Object.keys(d.slots).sort(), ["2027-01-04", "2027-01-07", "2027-01-09", "2027-01-11", "2027-01-14", "2027-01-16"]);
    const [monday, thursday] = [d.slots["2027-01-04"][0], d.slots["2027-01-07"][0]];
    assert.deepEqual([monday.title, monday.start, monday.end, monday.reminderMin, monday.programId === thursday.programId], ["Pull A", "18:00", "19:00", 15, true]);
    assert.deepEqual([thursday.untimed, thursday.start, thursday.reminderMin], [true, "", null]);
    assert.equal(d.measureTypes.find((x) => x.name === "Tractions lestées")!.exerciseType, "Pull");
    // La charge réglée en composant est celle proposée à la salle.
    const e = sessionProgram(d, monday)!.exercises[0];
    assert.ok(loadByHand(d, monday, e, []) && e.load === 10);
    // Reprise telle quelle comme dernier programme.
    const again = typicalWeek(d, d.imports[0], "2027-01-05");
    assert.deepEqual(again.entries, w.entries);

    // « + » du mercredi de la semaine 2, allégée : ce jour-là seulement.
    await setPlanDeload(db as never, planId, 2, true);
    const exercises = [{ name: "Rowing barre", kind: "reps" as const, sets: 3, target: 10, restSec: 90 }];
    await addNewPlanSession(db as never, planId, "2027-01-05", { date: "2027-01-13", ...newTimes("18:00"), name: "Pull B", exercises });
    d = await loadData(db as never);
    const added = Object.values(d.slots).flat().filter((s) => s.title === "Pull B");
    assert.deepEqual(added.map((s) => [s.date, s.start, s.end, s.planId, s.deload, s.categoryId, s.reminderMin]), [["2027-01-13", "18:00", "19:00", planId, true, "cat-sport", 15]]);
    assert.equal(sessionProgram(d, added[0])!.exercises[0].sets, 2);
    // Refusé : rien n'est écrit.
    const before = d.programs.length;
    await assert.rejects(addNewPlanSession(db as never, planId, "2027-01-05", { date: "2027-01-04", ...newTimes(""), name: "X", exercises }));
    await assert.rejects(addNewPlanSession(db as never, planId, "2027-01-05", { date: "2027-01-06", ...newTimes(""), name: "X", exercises: [] }));
    assert.equal((await loadData(db as never)).programs.length, before);
  });

  await t("P3b : migration v19 → v20 (type d'exercice), séance libre, « Garder comme modèle », colonne Type", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const reps = (name: string, o = {}) => ({ name, kind: "reps" as const, sets: 4, target: 8, restSec: 90, ...o });
    const push = await saveProgram(db as never, { name: "Push A", exercises: [reps("Dips", { load: 10 })] });
    db.raw.exec("ALTER TABLE measure_types DROP COLUMN exercise_type; PRAGMA user_version = 19;");
    const dump19 = await dumpDatabase(db as never);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    const load = () => loadData(db as never);
    const typeOf = async (name: string) => (await load()).measureTypes.find((x) => x.name === name && !x.archived)?.exerciseType ?? null;
    assert.equal(await typeOf("Dips"), null); // pas choisi : deviné à la lecture

    // Type choisi dans Exercices, dans la fiche d'un modèle, gardé quand un modèle est réécrit sans le préciser.
    const dips = (await load()).measureTypes.find((x) => x.name === "Dips")!;
    await setExerciseType(db as never, dips.id, "Pull");
    await assert.rejects(setExerciseType(db as never, dips.id, "Bras" as never));
    await saveProgram(db as never, { id: push, name: "Push A", exercises: [reps("Dips"), reps("Mal-de-tête", { type: "Cardio" })] });
    assert.deepEqual([await typeOf("Dips"), await typeOf("Mal-de-tête")], ["Pull", "Cardio"]);
    // Fusion : l'exercice gardé sans type choisi prend celui de l'autre.
    await saveProgram(db as never, { name: "Autre", exercises: [reps("Dips lestés")] });
    const kept = (await load()).measureTypes.find((x) => x.name === "Dips lestés")!;
    await mergeExercises(db as never, dips.id, kept.id);
    assert.equal(await typeOf("Dips lestés"), "Pull");
    // Sauvegardes : le type revient ; celle d'avant le lot reste lisible.
    const dump20 = await dumpDatabase(db as never);
    await restoreDatabase(db as never, dump19);
    assert.equal(await typeOf("Dips"), null);
    await restoreDatabase(db as never, dump20);
    assert.equal(await typeOf("Dips lestés"), "Pull");

    // Séance libre : faite et notée comme une autre, sans modèle de plus.
    const day = "2026-12-10";
    const free = await createFreeSession(db as never, [reps("Squat", { load: 60 })]);
    await assert.rejects(createFreeSession(db as never, []));
    const block = { start: "", end: "", untimed: true, habitId: null, kind: "seance" as const, title: "Séance libre", programId: free };
    const id = await addSlot(db as never, { date: day, ...block }, await load());
    let d = await load();
    assert.ok(isFreeSession(d.programs.find((p) => p.id === free)));
    const models = sessionModels(d).map((p) => p.name);
    assert.ok(!models.includes("Séance libre"));
    await startWorkout(db as never, { id, date: day, programId: free }, 1_000);
    await addMeasure(db as never, { date: day, typeId: d.programs.find((p) => p.id === free)!.exercises[0].measureTypeId!, value: 8, time: "18:00", slotId: id, load: 65 });
    await finishWorkout(db as never, id, 60_000);
    await setSlotDone(db as never, (await load()).slots[day][0], true);
    assert.deepEqual(sessionHistory(await load()).map((x) => x.title), ["Séance libre"]);

    // Bloc dupliqué puis modifié : la séance déjà faite garde ses exercices ; modifiée seule, elle est réécrite sur place.
    const copy = await duplicateSlot(db as never, (await load()).slots[day][0], await load());
    const mine = await saveProgramForSlot(db as never, copy, { name: "Séance libre", exercises: [reps("Fentes")] });
    d = await load();
    assert.notEqual(mine, free);
    assert.ok(isFreeSession(d.programs.find((p) => p.id === mine)));
    assert.deepEqual(d.programs.find((p) => p.id === free)!.exercises.map((e) => e.name), ["Squat"]);
    assert.equal(await saveProgramForSlot(db as never, copy, { name: "Séance libre", exercises: [reps("Fentes", { sets: 2 })] }), mine);

    // « Garder comme modèle » : un modèle de plus, le bloc prend son nom, l'historique suit ; une seule fois.
    await assert.rejects(keepFreeSession(db as never, free, "  "));
    await assert.rejects(keepFreeSession(db as never, push, "Volé")); // pas une séance libre
    await keepFreeSession(db as never, free, " Jambes-été ");
    d = await load();
    assert.deepEqual(sessionModels(d).map((p) => p.name).sort(), [...models, "Jambes-été"].sort());
    assert.deepEqual(d.slots[day].map((s) => s.title).sort(), ["Jambes-été", "Séance libre"]);
    assert.equal(d.workouts[0].programId, free);
    await assert.rejects(keepFreeSession(db as never, free, "Encore"));

    // Tableau : la colonne Type change l'exercice, même si son modèle ne change pas.
    const r = parseProgram(`{ "version": 1, "nom": "P", "semaines": 1, "modeles": [ { "id": "a", "nom": "Bas", "exercices": [ { "nom": "Squat", "mode": "reps", "series": 3, "reps": 8 } ] } ], "seances": [ { "semaine": 1, "jour": "lundi", "modele": "a" } ] }`);
    assert.ok(r.ok);
    if (!r.ok) return;
    const planId = await importPlan(db as never, r.program, "2026-12-14");
    d = await load();
    const plan = d.imports.find((p) => p.id === planId)!;
    const sheet = parsePlanSheet(buildXlsx([{ name: "Programme", rows: [[...PLAN_SHEET_COLUMNS], [1, "Lundi", null, "Bas", "Squat", "Gainage", 3, 8, null, 0, null]] }]));
    assert.ok(sheet.ok);
    if (!sheet.ok) return;
    const re = planReimport(d, plan, sheet.sessions, day);
    assert.ok(re.ok);
    if (!re.ok) return;
    assert.deepEqual(re.value.models.map((x) => x.changed), [false]);
    await replacePlanSessions(db as never, planId, day, re.value);
    assert.equal(await typeOf("Squat"), "Gainage");
  });

  await t("lot 33 : migration v21 → v22, le prévu d'une séance faite ne change pas avec son modèle", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const reps = (name: string, sets: number, target: number, load?: number) => ({ name, kind: "reps" as const, sets, target, restSec: 60, load });
    const pid = await saveProgram(db as never, { name: "Pull", exercises: [reps("Tirage", 4, 8, 39), reps("Rowing", 3, 10)] });
    const load = () => loadData(db as never);
    const [tirage] = (await load()).programs[0].exercises.map((e) => e.measureTypeId!);
    const session = async (date: string, programId = pid) =>
      addSlot(db as never, { date, start: "18:00", end: "19:00", title: "Pull", habitId: null, kind: "seance", programId }, await load());
    const set = (date: string, slotId: string) => addMeasure(db as never, { date, typeId: tirage, value: 8, time: "18:10", slotId, load: 39 });
    const planned = async (slotId: string) => (await load()).workouts.find((w) => w.slotId === slotId)!.planned?.map((e) => [e.sets, e.target, e.load]) ?? null;

    // Séance d'avant le lot : migrée sans prévu, même corrigée ensuite.
    const old = await session("2026-12-01");
    await startWorkout(db as never, { id: old, date: "2026-12-01", programId: pid }, 1_000);
    await set("2026-12-01", old);
    await finishWorkout(db as never, old, 60_000);
    db.raw.exec("ALTER TABLE workouts DROP COLUMN planned; PRAGMA user_version = 21;");
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    assert.equal(await planned(old), null);
    const edit = { sets: [], durationSec: 600, rpe: null, note: "" };
    await saveWorkoutEdit(db as never, { id: old, date: "2026-12-01", start: "18:00", programId: pid }, [], edit);
    assert.equal(await planned(old), null);

    // Deload : une série de moins ; prévu gardé dès le début, puis modèle modifié et exercice retiré.
    const sid = await session("2026-12-08");
    db.raw.exec(`UPDATE slots SET deload = 1 WHERE id = '${sid}'`);
    await startWorkout(db as never, { id: sid, date: "2026-12-08", programId: pid }, 1_000);
    assert.deepEqual(await planned(sid), [[3, 8, 39], [2, 10, null]]);
    await set("2026-12-08", sid);
    // Séance modifiée « juste aujourd'hui » en cours de route : la fin garde ce qui a vraiment été prévu.
    await saveProgramForSlot(db as never, sid, { name: "Pull", exercises: [reps("Tirage", 5, 6, 45)] });
    await finishWorkout(db as never, sid, 60_000);
    assert.deepEqual(await planned(sid), [[4, 6, 45]]);
    const sid2 = await session("2026-12-09");
    await startWorkout(db as never, { id: sid2, date: "2026-12-09", programId: pid }, 1_000);
    await set("2026-12-09", sid2);
    await finishWorkout(db as never, sid2, 60_000);
    await saveProgram(db as never, { id: pid, name: "Pull", exercises: [reps("Tirage serré", 5, 12, 60)] });
    assert.deepEqual(await planned(sid2), [[4, 8, 39], [3, 10, null]]);

    // Séance cochée puis complétée à la main : prévu gardé seulement si le modèle n'a pas changé depuis ce jour.
    const late = await session("2026-12-10");
    const soon = await session("2999-12-10");
    for (const [id, date] of [[late, "2026-12-10"], [soon, "2999-12-10"]]) await saveWorkoutEdit(db as never, { id, date, start: "18:00", programId: pid }, [], edit);
    db.raw.exec("UPDATE programs SET updated_at = '2026-12-20 12:00:00'");
    const late2 = await session("2026-12-11");
    await saveWorkoutEdit(db as never, { id: late2, date: "2026-12-11", start: "18:00", programId: pid }, [], edit);
    assert.deepEqual([await planned(late2), await planned(soon)], [null, [[5, 12, 60]]]);

    // Fusion puis annulation : le prévu suit l'exercice, dans les deux sens ; sauvegarde et restauration comprises.
    const plan = async (typeId: string) => exerciseDetail(await load(), typeId, "2026-12-01", "2026-12-31")?.sessions.map((s) => s.planned) ?? null;
    const before = [null, "4 × 6 à 45 kg", "4 × 8 à 39 kg"];
    const serre = (await load()).measureTypes.find((x) => x.name === "Tirage serré")!.id;
    assert.deepEqual(await plan(tirage), before);
    await mergeExercises(db as never, tirage, serre);
    assert.deepEqual([await plan(tirage), await plan(serre)], [null, before]);
    const dump = await dumpDatabase(db as never);
    await undoMerge(db as never, tirage);
    assert.deepEqual([await plan(tirage), await plan(serre)], [before, null]);
    await restoreDatabase(db as never, dump);
    assert.deepEqual(await plan(serre), before);
    // Contenu abîmé : prévu inconnu, rien ne plante.
    db.raw.exec("UPDATE workouts SET planned = '{oups'");
    assert.deepEqual(await plan(serre), [null, null, null]);
  });

  await t("lot 36a : la durée d'une séance finie ne change plus, une séance saisie à la main n'en reçoit pas", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const day = "2026-12-07";
    const pid = await saveProgram(db as never, { name: "Push", exercises: [{ name: "Pompes", kind: "reps", sets: 1, target: 10, restSec: 0 }] });
    const typeId = (await loadData(db as never)).programs[0].exercises[0].measureTypeId!;
    const session = async () => addSlot(db as never, { date: day, start: "18:00", end: "19:00", title: "Push", habitId: null, kind: "seance", programId: pid }, await loadData(db as never));
    const slotOf = async (id: string) => (await loadData(db as never)).slots[day].find((x) => x.id === id)!;
    const duration = async (id: string) => (await loadData(db as never)).workouts.find((w) => w.slotId === id)!.durationSec;
    const set = (id: string) => addMeasure(db as never, { date: day, typeId, value: 10, time: "18:10", slotId: id });
    const t0 = Date.UTC(2026, 11, 7, 17, 0, 0);

    // Finie en 50 min, « Pas fait », puis « Reprendre la séance » 3 h après (l'écran Séance rappelle finishWorkout).
    const a = await session();
    await startWorkout(db as never, { id: a, date: day, programId: pid }, t0);
    await set(a);
    await finishWorkout(db as never, a, t0 + 50 * 60_000);
    await setSlotDone(db as never, await slotOf(a), true);
    await setSlotDone(db as never, await slotOf(a), false);
    await finishWorkout(db as never, a, t0 + 230 * 60_000);
    assert.equal(await duration(a), 3000);

    // Saisie à la main sans durée, puis rouverte : pas de durée inventée (avant : plus de 400 000 heures) ; durée saisie gardée.
    const b = await session();
    const edit = { sets: [{ typeId, value: 10, load: null, seconds: null }], durationSec: null, rpe: null, note: "" };
    await saveWorkoutEdit(db as never, { id: b, date: day, start: "18:00", programId: pid }, [typeId], edit as never);
    await finishWorkout(db as never, b, t0);
    assert.equal(await duration(b), null);
    await saveWorkoutEdit(db as never, { id: b, date: day, start: "18:00", programId: pid }, [], { ...edit, sets: [], durationSec: 2700 } as never);
    await finishWorkout(db as never, b, t0);
    assert.equal(await duration(b), 2700);

    // Toutes les séries notées mais appli fermée avant la fin : la durée s'arrête à la dernière série, pas à la réouverture.
    const e = await session();
    await startWorkout(db as never, { id: e, date: day, programId: pid }, t0);
    await set(e);
    db.raw.exec(`UPDATE measures SET created_at = '2026-12-07 17:40:00' WHERE slot_id = '${e}'`);
    await finishWorkout(db as never, e, t0 + 240 * 60_000);
    assert.equal(await duration(e), 2400);
  });

  await t("lot 36a : clé perdue, jamais remplacée en silence", async () => {
    let saved: string | null = null;
    const store = { get: async () => saved, set: async (k: string) => void (saved = k) };
    await assert.rejects(databaseKey(store, 4096, () => "neuve"), KeyLostError);
    assert.equal(saved, null);
    assert.equal(await databaseKey(store, 0, () => "neuve"), "neuve"); // base neuve
    assert.equal(await databaseKey(store, 4096, () => "autre"), "neuve");
    assert.equal(openFailure(new KeyLostError()), "cle");
    assert.equal(openFailure(new Error("Error code 26: file is not a database")), "fichier");
    assert.equal(openFailure(new Error("database disk image is malformed")), "fichier");
    assert.equal(openFailure(new Error("disk full")), "autre");
  });

  await t("lot 36a : base abîmée mise de côté, jamais effacée ; tout est défait si un renommage échoue", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aube-"));
    const at = (n: string) => join(dir, n);
    const files = { exists: (n: string) => existsSync(at(n)), move: async (a: string, b: string) => renameSync(at(a), at(b)) };
    const now = new Date(2026, 11, 24, 10, 15, 0);
    try {
      const broken = "pas une base ".repeat(500);
      writeFileSync(at("aube.db"), broken);
      writeFileSync(at("aube.db-wal"), "dernières écritures");
      let error: unknown;
      try {
        new DatabaseSync(at("aube.db")).prepare("PRAGMA user_version").get();
      } catch (e) {
        error = e;
      }
      assert.equal(openFailure(error), "fichier"); // message réel de SQLite
      const fresh = new DatabaseSync(at("neuve.db"));
      fresh.exec("CREATE TABLE habits (name TEXT); INSERT INTO habits VALUES ('Lecture')");
      fresh.close();

      // Le dernier renommage échoue : tout revient à sa place.
      const before = readdirSync(dir).sort();
      const failing = { ...files, move: async (a: string, b: string) => (a === "neuve.db" ? Promise.reject(new Error("refusé")) : files.move(a, b)) };
      await assert.rejects(swapBase(failing, "aube.db", "neuve.db", now), /refusé/);
      assert.deepEqual(readdirSync(dir).sort(), before);
      assert.equal(readFileSync(at("aube.db"), "utf8"), broken);

      const aside = await swapBase(files, "aube.db", "neuve.db", now);
      assert.equal(aside, "aube-de-cote-20261224-101500.db");
      assert.equal(readFileSync(at(aside), "utf8"), broken);
      assert.equal(readFileSync(at(`${aside}-wal`), "utf8"), "dernières écritures");
      assert.ok(!existsSync(at("aube.db-wal")));
      const open = new DatabaseSync(at("aube.db"));
      assert.equal((open.prepare("SELECT name FROM habits").get() as { name: string }).name, "Lecture");
      open.close();

      // Deuxième secours à la même seconde : la première base mise de côté n'est pas écrasée.
      writeFileSync(at("neuve.db"), "autre");
      assert.equal(await swapBase(files, "aube.db", "neuve.db", now), "aube-de-cote-20261224-101500-2.db");
      assert.equal(readFileSync(at(aside), "utf8"), broken);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  await t("lot 57e2 : une séance hors programme créée, renommée, changée ; le passé garde la sienne ; ne plus proposer, annulé", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const today = "2026-12-23";
    const load = () => loadData(db as never);
    const set = (target: number) => ({ name: "Pompes", kind: "reps" as const, sets: 3, target, restSec: 60 });
    const id = await saveOwnSession(db as never, { name: "Push", exercises: [set(10)] }, today);
    const add = async (date: string, title = "Push") => addSlot(db as never, { date, start: "07:00", end: "07:20", title, habitId: null, kind: "seance", programId: id }, await load());
    const done = await add("2026-12-22");
    await startWorkout(db as never, { id: done, date: "2026-12-22", programId: id }, new Date(2026, 11, 22, 7).getTime());
    const [next, byHand] = [await add("2026-12-24"), await add("2026-12-25", "Avec Léa")];
    assert.equal(await saveOwnSession(db as never, { id, name: " Pompes du matin ", exercises: [set(15)] }, today), id);
    const read = async (slotId: string) => {
      const d = await load();
      const s = Object.values(d.slots).flat().find((x) => x.id === slotId)!;
      return [s.title, sessionProgram(d, s)!.exercises[0].target];
    };
    assert.deepEqual([(await read(done))[1], await read(next), await read(byHand)], [10, ["Pompes du matin", 15], ["Avec Léa", 15]]);
    await assert.rejects(saveOwnSession(db as never, { id, name: " ", exercises: [set(1)] }, today));
    await assert.rejects(saveOwnSession(db as never, { id: "inconnue", name: "X", exercises: [set(1)] }, today));
    const offered = async () => sessionModels(await load()).map((p) => p.name);
    await archiveProgram(db as never, id);
    assert.deepEqual(await offered(), []);
    await archiveProgram(db as never, id, false);
    assert.deepEqual(await offered(), ["Pompes du matin"]);
  });

  await t("lot 57e1 : « Modifier » une séance de la routine, avant, pendant et après, passé inchangé, blocs compris", async () => {
    const day = "2026-12-23";
    const set = (reps: number, o = {}) => ({ name: "Pompes", kind: "reps" as const, sets: 5, target: reps, restSec: 60, ...o });
    const open = async () => {
      const db = fakeDb();
      await migrate(db as never);
      const program = await saveProgram(db as never, { name: "Morning push ups", exercises: [set(10)] });
      const step = { key: `session-${program}`, label: "Push ups", programId: program };
      const load = () => loadData(db as never);
      /** Répétitions prévues d'un bloc, telles que son écran les lira */
      const reps = async (slotId: string) => {
        const d = await load();
        const s = Object.values(d.slots).flat().find((x) => x.id === slotId)!;
        return d.programs.find((p) => p.id === s.programId)!.exercises.map((e) => e.target);
      };
      const type = async () => (await load()).programs.find((p) => p.id === program)!.exercises[0].measureTypeId!;
      const save = (list = [set(12)]) => saveRoutineProgram(db as never, program, step.key, day, list);
      const note = async (id: string, date: string) => {
        await addMeasure(db as never, { typeId: await type(), date, time: "07:10", value: 10, slotId: id });
        await startWorkout(db as never, { id, date, programId: program }, new Date(2026, 11, 23, 7).getTime());
      };
      return { db, program, step, load, reps, save, note };
    };

    // Avant : la séance de ce matin, déjà ouverte puis quittée, et les blocs de la même séance suivent ; hier non.
    {
      const { db, program, step, load, reps, save, note } = await open();
      const yesterday = await openRoutineSession(db as never, "2026-12-22", step);
      await note(yesterday, "2026-12-22");
      const missed = await openRoutineSession(db as never, "2026-12-21", step); // jamais faite : son prévu reste aussi
      const now = await openRoutineSession(db as never, day, step);
      const block = await addSlot(db as never, { date: "2026-12-24", start: "18:00", end: "18:20", title: "Morning push ups", habitId: null, kind: "seance", programId: program }, await load());
      const planned = db.raw.prepare("SELECT planned FROM workouts WHERE slot_id = ?").get(yesterday);
      await save();
      assert.deepEqual([await reps(yesterday), await reps(missed), await reps(now), await reps(block)], [[10], [10], [12], [12]]);
      assert.deepEqual(db.raw.prepare("SELECT planned FROM workouts WHERE slot_id = ?").get(yesterday), planned);
      assert.equal(await openRoutineSession(db as never, day, step), now);
      assert.deepEqual(await reps(await openRoutineSession(db as never, "2026-12-24", step)), [12]);
      // Réglée à part ce matin (« Juste celle-ci »), pas commencée : elle prend la nouvelle liste.
      await saveProgramForSlot(db as never, now, { name: "Morning push ups", exercises: [set(3)] });
      assert.deepEqual(await reps(now), [3]);
      await save([set(15), set(8, { name: "Dips" })]);
      assert.deepEqual([await reps(now), await reps(yesterday)], [[15, 8], [10]]);
      assert.deepEqual((await load()).programs.filter((p) => !p.sourceId).map((p) => p.name), ["Morning push ups"]);
    }
    // Commencée, puis faite : elle garde ses séries et son prévu, la suivante prend la nouvelle liste.
    for (const done of [false, true]) {
      const { db, step, load, reps, save, note } = await open();
      const now = await openRoutineSession(db as never, day, step);
      await note(now, day);
      if (done) await setSlotDone(db as never, (await load()).slots[day][0], true);
      await save();
      assert.deepEqual([await reps(now), (await load()).measures[day].map((m) => m.slotId)], [[10], [now]]);
      assert.equal(await openRoutineSession(db as never, day, step), now);
      assert.deepEqual(await reps(await openRoutineSession(db as never, "2026-12-24", step)), [12]);
    }
    // Cochée à la main, sans série : son prévu reste celui de ce matin.
    {
      const { db, step, load, reps, save } = await open();
      await setRoutineStepDone(db as never, day, { key: step.key, kind: "session", label: "Push ups", programId: step.programId }, true);
      const now = (await load()).slots[day][0].id;
      await save();
      assert.deepEqual(await reps(now), [10]);
      await assert.rejects(save([]));
      await assert.rejects(saveRoutineProgram(db as never, "inconnu", step.key, day, [set(1)]));
    }
  });

  await t("lot 57e1 : renommer un exercice, dans toutes ses séances, sans toucher à ses séries ni à son type", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const ex = (name: string) => ({ name, kind: "reps" as const, sets: 3, target: 10, restSec: 60 });
    await saveProgram(db as never, { name: "Pull A", exercises: [ex("Tractions"), ex("Rowing")] });
    await saveProgram(db as never, { name: "Pull B", exercises: [ex("Tractions")] });
    const load = () => loadData(db as never);
    const id = (await load()).measureTypes.find((x) => x.name === "Tractions")!.id;
    await addMeasure(db as never, { typeId: id, date: "2026-12-20", time: "07:10", value: 10 });
    await renameExercise(db as never, id, "  Lestées  du dimanche ");
    const data = await load();
    const type = data.measureTypes.find((x) => x.id === id)!;
    assert.deepEqual([type.name, type.exerciseType], ["Lestées du dimanche", "Pull"]);
    assert.deepEqual(data.programs.map((p) => p.exercises.map((e) => e.name)), [["Lestées du dimanche", "Rowing"], ["Lestées du dimanche"]]);
    assert.equal(data.measures["2026-12-20"][0].typeId, id);
    await assert.rejects(renameExercise(db as never, id, "ROWING"), /déjà pris/);
    await renameExercise(db as never, id, "   ");
    assert.equal((await load()).measureTypes.find((x) => x.id === id)!.name, "Lestées du dimanche");
  });

  await t("lot 44a : routine du matin (migration v22 → v23, étapes, séance quittée en route, jour gardé, sauvegardes)", async () => {
    const db = fakeDb();
    await migrate(db as never);
    await addHabit(db as never, "Boire un verre", 7);
    const program = await saveProgram(db as never, { name: "Push ups", exercises: [{ name: "Pompes", kind: "reps", sets: 2, target: 10, restSec: 60 }] });
    // Base et sauvegarde d'avant le lot : ni tables, ni colonne.
    db.raw.exec("DROP TABLE routine_checks; DROP TABLE routine_days; ALTER TABLE slots DROP COLUMN routine_step; PRAGMA user_version = 22;");
    const dump22 = await dumpDatabase(db as never);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    assert.ok(columns(db, "slots").includes("routine_step"));
    const load = () => loadData(db as never);
    let data = await load();
    assert.deepEqual([data.habits.length, data.routineChecks, data.routineDays], [1, {}, {}]);
    const habitId = data.habits[0].id;
    const day = "2026-12-23";

    // Jour gardé : réécrit sans doublon, effacé quand il n'y a plus de routine.
    const steps = [
      { id: "practice-mal-de-tête", kind: "practice" as const, label: "Étirements" },
      { id: `session-${program}`, kind: "session" as const, label: "Push ups" },
      { id: `habit-${habitId}`, kind: "habit" as const, label: "Boire un verre", habitId },
    ];
    await saveRoutineDay(db as never, day, steps.slice(0, 1));
    await saveRoutineDay(db as never, day, steps);
    assert.deepEqual((await load()).routineDays, { [day]: steps });

    // Pratique finie : l'étape est cochée (une seule fois), sans habitude ni bloc.
    for (let i = 0; i < 2; i++) await saveTimedStep(db as never, { date: day, time: "07:00", habitId: null, name: "Étirements", seconds: 60, routineStep: steps[0].id });
    assert.deepEqual((await load()).routineChecks, { [day]: [steps[0].id] });

    // Séance ouverte puis quittée : l'étape reste à faire ; la rouvrir reprend le même bloc.
    const step = { key: steps[1].id, label: "Push ups", programId: program };
    const slotId = await openRoutineSession(db as never, day, step);
    assert.equal(await openRoutineSession(db as never, day, step), slotId);
    data = await load();
    assert.deepEqual(data.slots[day].map((s) => [s.id, s.done, s.routineStep, s.kind, s.untimed]), [[slotId, false, step.key, "seance", true]]);
    assert.equal(isRoutineHeld(data, day), false);

    // Séance finie : étape faite, séance dans l'historique, avec ses séries.
    const slot = data.slots[day][0];
    const t0 = new Date(2026, 11, 23, 7, 5).getTime();
    const ex = data.programs.find((p) => p.id === program)!.exercises[0];
    await addMeasure(db as never, { typeId: ex.measureTypeId!, date: day, time: "07:10", value: 10, slotId });
    await startWorkout(db as never, { id: slotId, date: day, programId: program }, t0);
    await finishWorkout(db as never, slotId, t0 + 600_000);
    await setSlotDone(db as never, slot, true);
    await setRoutineStepDone(db as never, day, { key: steps[2].id, kind: "habit", label: "Boire un verre", habitId }, true);
    data = await load();
    assert.equal(data.slots[day][0].done, true);
    assert.deepEqual(sessionHistory(data).map((h) => h.id), [slotId]);
    assert.equal(isRoutineHeld(data, day), true);
    assert.deepEqual(routineSkips(data, "2026-12-01", "2026-12-31", "2026-12-24"), { known: 1, held: 1, top: null });

    // « Pas fait » puis « Fait » pour chaque genre ; séance pas encore ouverte : son bloc est créé, coché.
    const marks = [
      { key: steps[0].id, kind: "practice" as const, label: "Étirements" },
      { key: step.key, kind: "session" as const, label: "Push ups" },
      { key: steps[2].id, kind: "habit" as const, label: "Boire un verre", habitId },
    ];
    for (const m of marks) await setRoutineStepDone(db as never, day, m, false);
    data = await load();
    assert.deepEqual([data.routineChecks[day] ?? [], data.checks[day] ?? [], data.slots[day][0].done], [[], [], false]);
    for (const m of marks) await setRoutineStepDone(db as never, day, m, true);
    assert.equal(isRoutineHeld(await load(), day), true);
    await setRoutineStepDone(db as never, "2026-12-22", marks[1], true);
    data = await load();
    assert.deepEqual(data.slots["2026-12-22"].map((s) => [s.done, s.programId, s.routineStep]), [[true, program, step.key]]);

    // Bloc répété en double arrêté : plus rien à venir, ce qui est fait reste.
    const rule = await addRule(db as never, { title: "Étirements", start: "07:00", end: "07:10", habitId: null, type: "daily", days: [], from: day });
    await ensureOccurrences(db as never, await load(), day);
    data = await load();
    await setSlotDone(db as never, data.slots[day].find((s) => s.ruleId === rule)!, true);
    await ensureOccurrences(db as never, await load(), "2026-12-24");
    await stopRule(db as never, rule, "2026-12-24");
    data = await load();
    assert.equal(data.slots[day].find((s) => s.ruleId === rule)?.done, true);
    assert.equal((data.slots["2026-12-24"] ?? []).length, 0);

    // Sauvegardes : tout revient ; celle d'avant le lot reste lisible, sans routine passée.
    const dump23 = await dumpDatabase(db as never);
    await restoreDatabase(db as never, dump22);
    data = await load();
    assert.deepEqual([data.habits.length, data.routineChecks, data.routineDays], [1, {}, {}]);
    await restoreDatabase(db as never, dump23);
    data = await load();
    assert.deepEqual(data.routineDays, { [day]: steps });
    assert.equal(isRoutineHeld(data, day), true);
    // Jour abîmé dans la base : ignoré, sans planter.
    db.raw.exec("UPDATE routine_days SET steps = '{abîmé'");
    assert.deepEqual((await load()).routineDays, {});
  });

  await t("lot 44d : bloc fait avant de régler la routine rattaché à son étape ; séance de la routine et habitude du même nom liées", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const day = "2026-12-26";
    const load = () => loadData(db as never);
    await addHabit(db as never, "Morning push ups", 7);
    const program = await saveProgram(db as never, { name: "Morning push ups", exercises: [{ name: "Pompes", kind: "reps", sets: 1, target: 10, restSec: 60 }] });
    const rule = await addRule(db as never, { title: "Respiration 🌬️", start: "06:05", end: "06:10", habitId: null, type: "daily", days: [], from: "2026-12-20" });
    await ensureOccurrences(db as never, await load(), day);
    await setSlotDone(db as never, (await load()).slots[day].find((s) => s.ruleId === rule)!, true);
    await stopRule(db as never, rule, day);
    const routine = parseRoutine({ morning_steps: JSON.stringify({ routine: [{ kind: "checkin" }, { kind: "practice", practice: "meditation:breath-carre" }, { kind: "session", programId: program }] }) });
    const steps = async () => morningChecklist(await load(), day, { routine });
    const done = async () => (await steps()).map((i) => i.done);
    assert.deepEqual(await done(), [false, false, false]);
    await attachDoneBlocks(db as never, day, doneBeforeRoutine(await load(), day, await steps()));
    assert.deepEqual(await done(), [false, true, false]);
    assert.deepEqual(doneBeforeRoutine(await load(), day, await steps()), []);
    // Décochée à la main : le bloc rattaché ne la recoche pas.
    await setRoutineStepDone(db as never, day, (await steps())[1], false);
    assert.deepEqual([await done(), doneBeforeRoutine(await load(), day, await steps()).length], [[false, false, false], 0]);

    // Séance finie depuis son écran : l'habitude est cochée ; « Pas fait » décoche les deux.
    const s = (await steps())[2];
    const id = await openRoutineSession(db as never, day, { key: s.key, label: s.label, programId: program, habitId: s.habitId });
    const slot = async () => (await load()).slots[day].find((x) => x.id === id)!;
    await setSlotDone(db as never, await slot(), true);
    assert.deepEqual([(await load()).checks[day], (await done())[2]], [[s.habitId], true]);
    await setRoutineStepDone(db as never, day, s, false);
    assert.deepEqual([(await load()).checks[day] ?? [], (await slot()).done, (await done())[2]], [[], false, false]);
    await setRoutineStepDone(db as never, day, s, true);
    assert.deepEqual([(await load()).checks[day], (await slot()).done], [[s.habitId], true]);
  });

  await t("lot 45a1 : habitudes à trois états (migration v23 → v24, heure de l'appli, sauvegarde neuve et ancienne)", async () => {
    const db = fakeDb();
    await migrate(db as never);
    await addHabit(db as never, "NFP", 7);
    const load = () => loadData(db as never);
    const id = (await load()).habits[0].id;
    // Base d'avant le lot, avec un jour coché : il reste coché, les autres jours sont pas notés.
    db.raw.exec(`DROP TABLE habit_fails; ALTER TABLE habit_checks DROP COLUMN at; INSERT INTO habit_checks (habit_id, date) VALUES ('${id}', '2026-12-20'); PRAGMA user_version = 23;`);
    const dump23 = await dumpDatabase(db as never);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    const day = "2026-12-26";
    let data = await load();
    assert.deepEqual([data.checks, data.checkTimes, data.fails], [{ "2026-12-20": [id] }, {}, {}]);

    // ✓ → ✕ → vide, jamais deux états à la fois ; un bloc lié suit.
    const slot = await addSlot(db as never, { date: day, start: "18:00", end: "19:00", title: "NFP", habitId: id }, data);
    const state = async () => {
      data = await load();
      return [data.checks[day] ?? [], data.fails[day] ?? [], data.slots[day].find((s) => s.id === slot)!.done];
    };
    await setHabitState(db as never, day, id, "fait");
    assert.deepEqual(await state(), [[id], [], true]);
    await setHabitState(db as never, day, id, "echec");
    await setHabitState(db as never, day, id, "echec");
    assert.deepEqual(await state(), [[], [id], false]);
    await setHabitState(db as never, day, id, null);
    assert.deepEqual(await state(), [[], [], false]);

    // Faite avec l'appli après un échec noté : l'échec disparaît, l'heure est gardée, même recochée ensuite.
    await setHabitState(db as never, day, id, "echec");
    await saveTimedStep(db as never, { date: day, time: "07:10", habitId: id, name: "NFP", seconds: 0 });
    assert.deepEqual(await state(), [[id], [], true]);
    await setHabitChecked(db as never, day, id, true);
    assert.deepEqual((await load()).checkTimes, { [day]: { [id]: "07:10" } });

    // Sauvegarde : coche, heure et échec reviennent ; une sauvegarde d'avant le lot se restaure sans échec.
    await setHabitState(db as never, "2026-12-25", id, "echec");
    const dump = JSON.parse(JSON.stringify(await dumpDatabase(db as never)));
    const copy = fakeDb();
    await migrate(copy as never);
    await restoreDatabase(copy as never, dump);
    const back = await loadData(copy as never);
    assert.deepEqual([back.checks, back.checkTimes, back.fails], [{ "2026-12-20": [id], [day]: [id] }, { [day]: { [id]: "07:10" } }, { "2026-12-25": [id] }]);
    await restoreDatabase(copy as never, dump23);
    const old = await loadData(copy as never);
    assert.deepEqual([old.checks, old.checkTimes, old.fails], [{ "2026-12-20": [id] }, {}, {}]);
  });

  await t("lot 45a2 : causes d'un échec (migration v24 → v25, ajoutée, choisie, réglée, réécrite, séance, sauvegardes)", async () => {
    const db = fakeDb();
    await migrate(db as never);
    await addHabit(db as never, "NFP", 7);
    const load = () => loadData(db as never);
    const id = (await load()).habits[0].id;
    db.raw.exec("DROP TABLE session_fails; DROP TABLE causes; DROP TABLE fail_causes; PRAGMA user_version = 24;");
    const day = "2026-12-26";
    await db.raw.exec(`INSERT INTO habit_fails (habit_id, date) VALUES ('${id}', '${day}')`);
    const dump24 = await dumpDatabase(db as never);
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    const names = async () => (await load()).causes.filter((c) => !c.settledOn).map((c) => c.name);
    const start = ["téléphone", "fatigue", "flemme", "mal organisé"];
    assert.deepEqual(await names(), start);
    assert.deepEqual((await load()).fails, { [day]: [id] });

    // Choisie, écrite (accents, tiret), écrite deux fois autrement : une seule.
    await setFailCause(db as never, day, id, "cause-telephone", true);
    const mine = await addFailCause(db as never, day, id, " Mal-de-Tête ");
    assert.equal(await addFailCause(db as never, day, id, "mal de tete"), mine);
    assert.equal(await addFailCause(db as never, day, id, "   "), null);
    assert.deepEqual(await names(), ["mal-de-tête", ...start]);
    assert.deepEqual((await load()).failCauses, { [day]: { [id]: ["cause-telephone", mine!].sort() } });

    // Réglée : plus proposée, l'historique reste ; réécrite, elle revient. Une cause de départ aussi.
    await settleCause(db as never, mine!, day);
    await settleCause(db as never, "cause-fatigue", day);
    assert.deepEqual(await names(), ["téléphone", "flemme", "mal organisé"]);
    assert.equal((await load()).failCauses[day][id].length, 2);

    // Séance en échec avec sa cause, liée à une habitude ; faite ensuite, plus rien.
    const slot = await addSlot(db as never, { date: day, start: "18:00", end: "19:00", title: "Push A", habitId: id, kind: "seance" }, await load());
    const ref = { id: slot, date: day, habitId: id };
    await setSessionState(db as never, ref, "echec");
    await setFailCause(db as never, day, slot, "cause-flemme", true);

    // Sauvegarde : tout revient, causes réglées comprises ; une sauvegarde d'avant le lot rend les causes de départ.
    const before = await load();
    assert.deepEqual([before.sessionFails, before.failCauses[day][slot]], [{ [day]: [slot] }, ["cause-flemme"]]);
    const dump = JSON.parse(JSON.stringify(await dumpDatabase(db as never)));
    const copy = fakeDb();
    await migrate(copy as never);
    await restoreDatabase(copy as never, dump);
    const back = await loadData(copy as never);
    assert.deepEqual([back.causes, back.failCauses, back.sessionFails], [before.causes, before.failCauses, before.sessionFails]);
    assert.equal(back.causes.find((c) => c.id === mine)?.settledOn, day);
    await restoreDatabase(copy as never, dump24);
    const old = await loadData(copy as never);
    assert.deepEqual([old.causes.map((c) => c.name), old.failCauses, old.fails], [start, {}, { [day]: [id] }]);

    assert.equal(await addFailCause(db as never, day, slot, "FATIGUE"), "cause-fatigue");
    assert.ok((await names()).includes("fatigue"));
    await setSessionState(db as never, ref, "fait");
    const done = await load();
    assert.deepEqual([done.sessionFails, done.failCauses, done.fails, done.checks[day], done.slots[day][0].done], [{}, {}, {}, [id], true]);
  });

  await t("lot 52 : déplacer, copier une activité passée, supprimer, et tout annuler", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const day = "2026-11-25";
    const next = "2026-11-26";
    const load = () => loadData(db as never);
    const dump = () => ["slots", "recurring_rules", "measures", "workouts"].map((x) => db.raw.prepare(`SELECT * FROM ${x} ORDER BY id`).all().map((r) => ({ ...r })));
    const find = async (id: string) => Object.values((await load()).slots).flat().find((s) => s.id === id)!;
    const to = { date: next, start: "10:00", end: "11:00", untimed: false };
    /** Fait l'action, vérifie, annule : la base redevient exactement celle d'avant. */
    const undone = async (id: string, act: () => Promise<string | null | void>, check: () => Promise<void>) => {
      const before = dump();
      const back = await undoable(db as never, await find(id), act);
      await check();
      await back();
      assert.deepEqual(dump(), before);
    };

    const program = await saveProgram(db as never, { name: "Pull A", exercises: [{ name: "Tractions", sets: 4, target: 5, kind: "reps", restSec: 90 }] } as never);
    const one = await addSlot(db as never, { date: day, start: "10:00", end: "11:00", title: "Dentiste", habitId: null, note: "Étage 2", reminderMin: 30 }, await load());
    const rule = await addRule(db as never, { title: "Lecture", start: "10:00", end: "11:00", habitId: null, type: "daily", days: [], from: day, note: "20 pages" });
    for (const d of [day, next, "2026-11-27"]) await ensureOccurrences(db as never, await load(), d);
    const lecture = (await load()).slots[day].find((s) => s.ruleId === rule)!.id;

    // Avant son heure : le bloc change de jour, sans copie.
    await undone(one, async () => moveSlot(db as never, await find(one), to, false, await load()), async () => {
      const s = await find(one);
      assert.deepEqual([s.date, s.start, s.note, s.reminderMin], [next, "10:00", "Étage 2", 30]);
      assert.equal((await load()).slots[day].filter((x) => x.title === "Dentiste").length, 0);
    });
    // Après : l'original ne bouge pas, une copie part, pas faite.
    await undone(one, async () => moveSlot(db as never, await find(one), to, true, await load()), async () => {
      const d = await load();
      assert.equal(d.slots[day].find((x) => x.title === "Dentiste")!.id, one);
      const copy = d.slots[next].find((x) => x.title === "Dentiste")!;
      assert.deepEqual([copy.done, copy.note, copy.reminderMin, copy.start], [false, "Étage 2", 30, "10:00"]);
    });
    // Occurrence d'un bloc répété : elle part seule avec sa description ; la répétition ne la recrée pas et garde ses autres jours.
    await undone(lecture, async () => moveSlot(db as never, await find(lecture), to, false, await load()), async () => {
      const s = await find(lecture);
      assert.deepEqual([s.date, s.ruleId, s.note], [next, null, "20 pages"]);
      assert.equal(await ensureOccurrences(db as never, await load(), day), 0);
      assert.equal((await load()).slots[next].filter((x) => x.title === "Lecture").length, 2);
      assert.equal((await load()).rules.find((r) => r.id === rule)!.until ?? null, null);
    });
    // « Ce soir » : elle reste l'occurrence du jour.
    await undone(lecture, async () => moveSlot(db as never, await find(lecture), { ...to, date: day, start: "19:00", end: "20:00" }, false, await load()), async () => {
      const s = await find(lecture);
      assert.deepEqual([s.date, s.start, s.ruleId], [day, "19:00", rule]);
    });
    // Supprimer : juste ce jour-là, puis « Ne plus répéter » (jours suivants compris).
    await undone(lecture, async () => skipSlot(db as never, await find(lecture)), async () => assert.equal(!!(await find(lecture))?.skipped || !(await find(lecture)), true));
    await undone(lecture, async () => stopRepeating(db as never, await find(lecture)), async () => assert.equal(((await load()).slots["2026-11-27"] ?? []).filter((x) => x.ruleId === rule).length, 0));

    // Séance deload notée : la copie garde la série de moins ; supprimée avec ou sans ses séries, l'annulation rend tout.
    const gym = await addSlot(db as never, { date: day, start: "12:00", end: "13:00", title: "Pull A", habitId: null, kind: "seance", programId: program }, await load());
    db.raw.exec(`UPDATE slots SET deload = 1 WHERE id = '${gym}'`);
    const copy = await moveSlot(db as never, await find(gym), to, true, await load());
    assert.deepEqual([(await find(copy!)).deload, (await find(copy!)).programId], [true, program]);
    await startWorkout(db as never, { id: gym, date: day, programId: program }, 1_000);
    const type = await addMeasureType(db as never, { name: "Tractions", unit: "rép.", kind: "nombre" } as never);
    await addMeasure(db as never, { date: day, typeId: type as never, value: 5, time: "12:10", slotId: gym } as never);
    assert.equal(dump()[2].length, 1);
    await undone(gym, async () => skipSlot(db as never, await find(gym)), async () => assert.equal(await find(gym), undefined));
    await undone(gym, async () => {
      await deleteSessionRecords(db as never, gym);
      await skipSlot(db as never, await find(gym));
    }, async () => assert.deepEqual([dump()[2].length, dump()[3].length], [0, 0]));

    // Déplacée (lot 48d) : ses séries la suivent ; pas finie, son début est oublié pour ne pas compter les jours entre deux.
    await undone(gym, async () => updateSlotBlock(db as never, gym, { date: next }), async () => {
      const d = await load();
      assert.deepEqual([d.measures[next]?.filter((m) => m.slotId === gym).length, d.measures[day]?.filter((m) => m.slotId === gym).length ?? 0], [1, 0]);
      const w = (await db.getFirstAsync("SELECT date, started_ms, duration_sec FROM workouts WHERE slot_id = ?", gym)) as Record<string, unknown>;
      assert.deepEqual({ ...w }, { date: next, started_ms: 0, duration_sec: null });
    });

    // Ce qui est coché entre l'action et « Annuler » reste coché.
    const back = await undoable(db as never, await find(one), async () => moveSlot(db as never, await find(one), to, false, await load()));
    await setSlotDone(db as never, await find(one), true);
    await back();
    assert.deepEqual([(await find(one)).date, (await find(one)).done], [day, true]);
  });

  await t("lot 54a : texte de 800 mots et étiquettes, à côté des autres réponses, sauvegardés puis restaurés", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const day = "2026-11-25";
    const text = `${Array.from({ length: 800 }, (_, i) => `mot${i}`).join(" ")}\nAppeler le garage`;
    await saveMorning(db as never, day, { energy: 3, answers: { wake: "Groggy" } });
    await Promise.all([
      saveMorning(db as never, day, { answers: prepareText(text, "", "07:40") }),
      saveMorning(db as never, day, { answers: prepareTags(["mal-de-tête", "rêve"]) }),
    ]);
    await saveSettings(db as never, { [PREPARE_DONE_KEY]: day });
    const dump = JSON.parse(JSON.stringify(await dumpDatabase(db as never)));
    const copy = fakeDb();
    await migrate(copy as never);
    await restoreDatabase(copy as never, dump);
    for (const x of [db, copy]) {
      const data = await loadData(x as never);
      assert.deepEqual(preparedOf(data, day), { text, tags: ["mal-de-tête", "rêve"], at: "07:40" });
      assert.deepEqual([data.morning[day].energy, data.morning[day].answers.wake], [3, "Groggy"]);
      assert.equal((await loadSettings(x as never))[PREPARE_DONE_KEY], day);
    }
    await saveMorning(db as never, day, { answers: { ...prepareText("", "07:40", "08:00"), ...prepareTags([]) } });
    assert.deepEqual((await loadData(db as never)).morning[day].answers, { wake: "Groggy" });
  });

  await t("lot 54a : habitude créée depuis la routine, ajoutée d'un coup", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const id = await addHabit(db as never, "Boire de l’eau", 7);
    await saveSettings(db as never, { morning_steps: serializeRoutine([CHECKIN_STEP, habitStep(id)]) });
    const steps = morningChecklist(await loadData(db as never), "2026-11-25", { routine: parseRoutine(await loadSettings(db as never)) });
    assert.deepEqual(steps.map((x) => x.label), ["Check-in", "Boire de l’eau"]);
  });

  await t("lot 58c : retex d'un exercice — partout, remplacé, vidé, fusion et annulation, sauvegardes", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const ex = (name: string) => ({ name, kind: "reps" as const, sets: 3, target: 10, restSec: 60 });
    await saveProgram(db as never, { name: "Push A", exercises: [ex("Développé couché"), ex("Dips")] });
    await saveProgram(db as never, { name: "Push B", exercises: [ex("Développé couché"), ex("Bench press")] });
    await saveProgram(db as never, { name: "Push C", exercises: [ex("Chest press")] });
    const load = (d = db) => loadData(d as never);
    const data = await load();
    const id = (name: string) => data.measureTypes.find((x) => x.name === name)!.id;
    const [couche, bench, chest] = ["Développé couché", "Bench press", "Chest press"].map(id);
    const retex = async (typeId: string, d = db) => (await load(d)).measureTypes.find((x) => x.id === typeId)!.retex;
    assert.equal(await retex(couche), "");

    // Rattaché à l'exercice : le même dans Push A et Push B. Une seule phrase, 90 caractères, remplacée puis vidée.
    await setRetex(db as never, couche, "  Reste à 50 kg\ntant que la 4e ne passe pas  ");
    const ids = (await load()).programs.filter((p) => p.name !== "Push C").map((p) => p.exercises[0].measureTypeId);
    assert.deepEqual(ids, [couche, couche]);
    assert.equal(await retex(couche), "Reste à 50 kg tant que la 4e ne passe pas");
    await setRetex(db as never, couche, "é".repeat(120));
    assert.equal(await retex(couche), "é".repeat(90));
    await setRetex(db as never, couche, "   ");
    assert.equal(await retex(couche), "");
    await assert.rejects(setRetex(db as never, "inconnu", "x"));

    // Fusion : le retex du nom gardé, sinon l'autre ; l'annulation rend chacun le sien.
    const both = async (a: string, b: string) => {
      await setRetex(db as never, couche, a);
      await setRetex(db as never, bench, b);
      await mergeExercises(db as never, bench, couche);
    };
    await both("Le mien", "L'autre");
    assert.equal(await retex(couche), "Le mien");
    await undoMerge(db as never, bench);
    assert.deepEqual([await retex(couche), await retex(bench)], ["Le mien", "L'autre"]);
    await both("", "L'autre");
    assert.equal(await retex(couche), "L'autre");
    await undoMerge(db as never, bench);
    assert.deepEqual([await retex(couche), await retex(bench)], ["", "L'autre"]);
    // Réécrit depuis la fusion : il reste sur l'exercice gardé.
    await both("", "L'autre");
    await setRetex(db as never, couche, "Nouveau");
    await undoMerge(db as never, bench);
    assert.deepEqual([await retex(couche), await retex(bench)], ["Nouveau", "L'autre"]);
    // Fusions en chaîne, annulées dans un ordre puis dans l'autre : rien ne traîne.
    for (const order of [[couche, bench], [bench, couche]]) {
      await both("", "L'autre");
      await mergeExercises(db as never, couche, chest);
      assert.equal(await retex(chest), "L'autre");
      for (const x of order) await undoMerge(db as never, x);
      assert.deepEqual([await retex(couche), await retex(bench), await retex(chest)], ["", "L'autre", ""]);
    }

    // Sauvegarde et restauration ; puis une sauvegarde d'avant ce lot (v26), et une base v26 mise à jour.
    const dump = JSON.parse(JSON.stringify(await dumpDatabase(db as never)));
    const copy = fakeDb();
    await migrate(copy as never);
    await restoreDatabase(copy as never, dump);
    assert.equal(await retex(bench, copy), "L'autre");
    for (const r of dump.tables.measure_types) delete r.retex;
    await restoreDatabase(copy as never, { ...dump, schemaVersion: 26 });
    assert.equal(await retex(bench, copy), "");
    db.raw.exec("ALTER TABLE measure_types DROP COLUMN retex; PRAGMA user_version = 26;");
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    assert.equal(await retex(bench), "");
    assert.equal((await load()).measureTypes.length, data.measureTypes.length);
  });

  await t("lot 56b : fiche d'une habitude — paliers, arrêt de plusieurs jours, reprise à la 6e, sauvegardes", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const load = (d = db) => loadData(d as never);
    const save = async (draft: Partial<HabitDraft>, today: string, id?: string, stopId?: string) => {
      const data = await load();
      const h = data.habits.find((x) => x.id === id) ?? null;
      const start = h ? habitDraft(h) : NEW_HABIT;
      const plan = habitPlan(data, { ...start, ...draft }, h, start, today);
      assert.equal(plan.canSave, true);
      return { needsStop: plan.needsStop, id: await saveHabit(db as never, plan, today, stopId) };
    };
    const get = async (id: string, d = db) => (await load(d)).habits.find((h) => h.id === id)!;

    const { id } = await save({ name: "Lire", after: "après le dîner", perWeek: 6, small: true, from: "5", to: "20", unit: "pages" }, "2026-11-10");
    const { createdOn, ...lire } = await get(id);
    assert.ok(createdOn);
    assert.deepEqual(lire, { id, name: "Lire", perWeek: 6, archived: false, after: "le dîner", ramp: { from: 5, to: 20, unit: "pages" }, pathFrom: null, anchored: false, pauses: [] });
    await setHabitChecked(db as never, "2026-11-11", id, true);

    // Arrêtée du 15 au 24, reprise le 25 par son nom : la même, avec son historique, et une seule.
    await archiveHabit(db as never, id, "2026-11-15");
    assert.deepEqual((await get(id)).pauses, [{ from: "2026-11-15", to: null }]);
    for (const name of ["A", "B", "C", "D", "E"]) await addHabit(db as never, name, 7);
    const a = (await load()).habits.find((h) => h.name === "A")!;
    const back = await save({ name: "LIRÉ" }, "2026-11-25", undefined, a.id);
    assert.deepEqual(back, { needsStop: true, id });
    const again = await get(id);
    assert.deepEqual([again.name, again.archived, again.ramp, again.pauses, (await get(a.id)).archived], ["LIRÉ", false, null, [{ from: "2026-11-15", to: "2026-11-24" }], true]);
    assert.deepEqual((await load()).checks["2026-11-11"], [id]);
    // Arrêtée et reprise le même jour : pas d'arrêt de plus.
    await archiveHabit(db as never, id, "2026-11-26");
    await save({ name: "Lire", small: true, from: "5", to: "20", unit: "pages" }, "2026-11-26", undefined, undefined);
    assert.deepEqual([(await get(id)).pauses?.length, (await get(id)).pathFrom], [1, "2026-11-26"]);

    // Sauvegarde et restauration ; puis une sauvegarde d'avant ce lot, et une base v27 mise à jour : l'arrêt est daté.
    const dump = JSON.parse(JSON.stringify(await dumpDatabase(db as never)));
    const copy = fakeDb();
    await migrate(copy as never);
    await restoreDatabase(copy as never, dump);
    assert.deepEqual((await load(copy)).habits, (await load()).habits);
    const added = ["after_what", "ramp_from", "ramp_to", "unit", "path_from", "anchored", "pauses"];
    for (const r of dump.tables.habits) {
      for (const k of added) delete r[k];
      r.updated_at = "2026-11-20 12:00:00";
    }
    await restoreDatabase(copy as never, { ...dump, schemaVersion: 27 });
    const check = async (d: typeof db) => {
      assert.deepEqual([(await get(a.id, d)).pauses, (await get(id, d)).pauses, (await get(id, d)).ramp], [[{ from: "2026-11-20", to: null }], [], null]);
      assert.equal((await load(d)).habits.length, 6);
    };
    await check(copy);
    for (const k of added) db.raw.exec(`ALTER TABLE habits DROP COLUMN ${k};`);
    db.raw.exec("UPDATE habits SET updated_at = '2026-11-20 12:00:00'; PRAGMA user_version = 27;");
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    await check(db);
  });

  await t("lot 62a : objectifs, étapes, chiffres notés, retrait, sauvegardes d'avant et d'après", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const goals = async (d = db) => (await loadData(d as never)).goals;
    // Un ancien objectif reste dans la base, sans apparaître.
    db.raw.exec("INSERT INTO goals (id, level, title, kind, target, period_start) VALUES ('old', 'annuel', 'Ancien', 'manual', 10, '2026-01-01')");
    const type = await addMeasureType(db as never, { name: "Dips", unit: "", kind: "nombre" });
    const base = { title: "Dips lestés", area: "Sport", target: 50, start: null, unit: "kg", due: null, typeId: type };
    const dips = await saveGoal(db as never, base, "2026-12-28");
    const vae = await saveGoal(db as never, { title: "VAE", area: "Travail", target: null, start: null, unit: "", due: "2027-06-30", typeId: null }, "2026-12-28");
    const money = await saveGoal(db as never, { title: "Épargner", area: "Finances", target: 10000, start: null, unit: "€", due: null, typeId: null }, "2026-12-28");
    await addGoalStep(db as never, vae, "Dossier");
    await addGoalStep(db as never, vae, "Jury");
    const [dossier, jury] = (await goals())[1].steps;
    await setGoalStepDone(db as never, dossier.id, "2026-12-28");
    const typo = await addGoalAmount(db as never, money, "2026-12-28", 2000);
    await addGoalAmount(db as never, money, "2026-12-27", 200);
    await deleteGoalParts(db as never, [typo, jury.id]);
    assert.equal(await saveGoal(db as never, { ...base, target: 55 }, "2027-01-05", dips), dips);
    const saved = await goals();
    assert.deepEqual(saved.map((g) => [g.title, g.target, g.due, g.typeId, g.createdOn, g.steps.map((s) => [s.title, s.doneOn]), g.amounts.map((a) => a.amount)]), [
      ["Dips lestés", 55, null, type, "2026-12-28", [], []],
      ["VAE", null, "2027-06-30", null, "2026-12-28", [["Dossier", "2026-12-28"]], []],
      ["Épargner", 10000, null, null, "2026-12-28", [], [200]],
    ]);
    await setGoalRemoved(db as never, vae, true);
    assert.deepEqual((await goals()).map((g) => g.title), ["Dips lestés", "Épargner"]);
    await setGoalRemoved(db as never, vae, false);
    assert.deepEqual(await goals(), saved);
    // Sauvegarde du lot, puis sauvegarde d'avant (v30) : les anciens objectifs y sont, les nouveaux n'y étaient pas.
    const dump = JSON.parse(JSON.stringify(await dumpDatabase(db as never)));
    const copy = fakeDb();
    await migrate(copy as never);
    await restoreDatabase(copy as never, dump);
    assert.deepEqual(await goals(copy), saved);
    for (const x of ["star_goals", "goal_steps", "goal_amounts"]) delete dump.tables[x];
    await restoreDatabase(copy as never, { ...dump, schemaVersion: 30 });
    assert.deepEqual([(await goals(copy)).length, (copy.raw.prepare("SELECT title FROM goals").get() as { title: string }).title], [0, "Ancien"]);
    // Base du téléphone, d'avant le lot : les tables arrivent, le reste ne bouge pas.
    db.raw.exec("DROP TABLE star_goals; DROP TABLE goal_steps; DROP TABLE goal_amounts; PRAGMA user_version = 30;");
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    assert.deepEqual([(await goals()).length, (db.raw.prepare("SELECT COUNT(*) AS n FROM goals").get() as { n: number }).n], [0, 1]);
  });

  await t("lot 62b bis : composantes renommées et point de départ, sur le téléphone et depuis une ancienne sauvegarde", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const goals = async (d = db) => (await loadData(d as never)).goals;
    const base = { target: null, start: null, unit: "", due: null, typeId: null };
    for (const area of ["TSSR", "Argent", "Autre", "Sport"]) await saveGoal(db as never, { ...base, title: area, area }, "2026-12-28");
    db.raw.exec("ALTER TABLE star_goals DROP COLUMN start; PRAGMA user_version = 31;");
    const old = JSON.parse(JSON.stringify(await dumpDatabase(db as never)));
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    const expected = [["TSSR", "Travail", null], ["Argent", "Finances", null], ["Autre", "Perso", null], ["Sport", "Sport", null]];
    const seen = async (d = db) => (await goals(d)).map((g) => [g.title, g.area, g.start]);
    assert.deepEqual(await seen(), expected);
    const copy = fakeDb();
    await migrate(copy as never);
    await restoreDatabase(copy as never, old);
    assert.deepEqual(await seen(copy), expected);
    // Le départ est gardé, modifié et sauvegardé.
    const weight = { ...base, title: "Poids", area: "Santé", target: 75, unit: "kg" };
    const id = await saveGoal(db as never, { ...weight, start: 82 }, "2026-12-29");
    await saveGoal(db as never, { ...weight, start: 81.5 }, "2026-12-30", id);
    await restoreDatabase(copy as never, JSON.parse(JSON.stringify(await dumpDatabase(db as never))));
    assert.deepEqual((await seen(copy)).at(-1), ["Poids", "Santé", 81.5]);
  });

  await t("lot 63a : recaler depuis Semaine garde le raté, « C’était fait », « Supprimer », et « Annuler »", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const load = () => loadData(db as never);
    const [mon, today] = ["2026-12-28", "2026-12-31"];
    const k = (i: number) => addDays(mon, i);
    const add = async (i: number, title: string, extra: Record<string, unknown> = {}) => addSlot(db as never, { date: k(i), start: "18:00", end: "19:00", title, habitId: null, ...extra }, await load(), k(i));
    await add(0, "Push", { kind: "seance" });
    db.raw.exec("UPDATE slots SET done = 1");
    const pull = await add(1, "Pull", { kind: "seance" });
    await add(1, "Dentiste", { kind: "rdv" });
    await add(2, "Vidange");
    await addRule(db as never, { title: "Équipe", start: "09:00", end: "10:00", habitId: null, type: "custom", days: [2], from: mon });
    await setSessionState(db as never, { id: pull, date: k(1), habitId: null }, "echec");
    await setFailCause(db as never, k(1), pull, "cause-flemme", true);
    const view = async () => weekView(await load(), mon, today);
    const line = async (i: number) => (await view()).days[i].line.map((x) => `${x.slot.title} ${x.state}${x.to ? ` ${x.to}` : ""}`);
    const item = async (i: number, title: string) => (await view()).days[i].line.find((x) => x.slot.title === title)!;
    const rows = () => JSON.stringify([db.raw.prepare("SELECT * FROM slots ORDER BY id").all(), db.raw.prepare("SELECT * FROM session_fails").all(), db.raw.prepare("SELECT * FROM fail_causes").all()].map((l) => l.map((x) => ({ ...(x as object), updated_at: 0 }))));
    const { pct } = await view();
    assert.equal(pct, 20); // 1 sur 5 : Pull, Dentiste, Équipe et Vidange ratés

    // Chaque sorte d'activité, samedi : le jour prévu dit où elle est partie, le pourcentage ne bouge pas, « Annuler » remet tout.
    for (const [i, title] of [[1, "Pull"], [1, "Dentiste"], [1, "Équipe"], [2, "Vidange"]] as const) {
      await ensureOccurrences(db as never, await load(), k(1));
      const before = rows();
      const back = await moveInWeek(db as never, await load(), (await item(i, title)).slot, k(5), today, "12:00");
      assert.ok((await line(i)).includes(`${title} recale ${k(5)}`), title);
      assert.deepEqual(await line(5), [`${title} avenir`]);
      assert.equal((await view()).pct, pct, title);
      assert.equal((await load()).slots[k(5)][0].start, title === "Équipe" ? "09:00" : "18:00"); // un raté garde son heure
      await back();
      assert.equal(rows(), before, title);
    }
    // Recalée, puis encore d'un jour : le premier raté reste, sans en ajouter un autre.
    await moveInWeek(db as never, await load(), (await item(1, "Pull")).slot, k(4), today, "12:00");
    await moveInWeek(db as never, await load(), (await item(4, "Pull")).slot, k(6), today, "12:00");
    assert.ok((await line(1)).includes(`Pull recale ${k(6)}`));
    assert.deepEqual([(await line(4)), (await view()).pct, (await load()).slots[k(6)].length], [[], pct, 1]);
    // Pas encore ratée : déplacée, rien d'autre.
    const labo = await add(5, "Labo");
    await moveInWeek(db as never, await load(), (await item(5, "Labo")).slot, k(4), today, "12:00");
    assert.deepEqual([(await load()).slots[k(4)].map((s) => [s.id, s.carried])], [[[labo, 0]]]);

    // « C'était fait » : l'échec noté et sa cause s'effacent, « Annuler » les remet.
    const jambes = await add(2, "Jambes", { kind: "seance" });
    await setSessionState(db as never, { id: jambes, date: k(2), habitId: null }, "echec");
    await setFailCause(db as never, k(2), jambes, "cause-fatigue", true);
    const noted = rows();
    const redo = await doneInWeek(db as never, await load(), await item(2, "Jambes"));
    assert.ok((await line(2)).includes("Jambes fait"));
    assert.equal((await load()).failCauses[k(2)], undefined);
    await redo();
    assert.equal(rows(), noted);
    // Tâche reportée de lundi à jeudi, faite en vrai mardi : elle y revient, seul lundi reste manqué.
    const banque = await add(3, "Banque", { untimed: true, start: "", end: "" });
    db.raw.prepare("UPDATE slots SET carried = 3 WHERE id = ?").run(banque);
    const late = (await view()).days[1].items.find((x) => x.slot.title === "Banque")!;
    const waiting = rows();
    const undoDone = await doneInWeek(db as never, await load(), late);
    assert.deepEqual([(await line(0)).at(-1), (await line(1)).at(-1), await line(3)], [`Banque recale ${k(1)}`, "Banque fait", []]);
    await undoDone();
    assert.equal(rows(), waiting);

    // Supprimer une tâche ratée : la copie qui l'attend part avec elle ; une répétition ne perd que ce jour-là.
    db.raw.exec(`INSERT OR REPLACE INTO settings (key, value) VALUES ('missed_from', '${mon}'), ('carry_from', '${mon}')`);
    await carryOverTasks(db as never, today);
    assert.ok((await line(3)).includes("Vidange avenir"));
    const both = rows();
    const undoRemove = await removeInWeek(db as never, await load(), (await item(2, "Vidange")).slot);
    assert.equal(Object.values((await load()).slots).flat().filter((s) => s.title === "Vidange").length, 0);
    await undoRemove();
    assert.equal(rows(), both);
    await removeInWeek(db as never, await load(), (await item(1, "Équipe")).slot);
    assert.ok(!(await line(1)).some((x) => x.startsWith("Équipe")));
    assert.equal((await load()).rules[0].until ?? null, null);
  });

  await t("lot 63b : une tâche sans jour se cale, se fait, se reporte, se retire, et « Annuler » la remet à sa place", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const load = () => loadData(db as never);
    const [mon, next, today] = ["2026-12-28", "2027-01-04", "2026-12-31"];
    for (const title of ["Vidange", "Photos", "Box"]) await addWeekTask(db as never, mon, title);
    const list = async (from = db) => (await loadData(from as never)).weekTasks.map((x) => `${x.title} ${x.week}`);
    const slots = async () => Object.values((await load()).slots).flat();
    const task = async (title: string) => (await load()).weekTasks.find((x) => x.title === title)!;
    const start = await list();
    assert.deepEqual(start, [`Vidange ${mon}`, `Photos ${mon}`, `Box ${mon}`]);
    assert.equal((await slots()).length, 0);
    assert.equal(weekView(await load(), mon, today).pct, null); // sans jour, elle ne compte nulle part

    // Calée samedi : elle n'existe plus qu'à ce jour, sans heure, prévue exprès (pas un report).
    const back = await placeWeekTask(db as never, await load(), await task("Photos"), "2027-01-02", today);
    assert.deepEqual(await list(), [`Vidange ${mon}`, `Box ${mon}`]);
    assert.deepEqual((await slots()).map((s) => [s.title, s.date, s.untimed, s.done, s.placed, s.kind]), [["Photos", "2027-01-02", true, false, true, "tache"]]);
    await back();
    assert.deepEqual([await list(), (await slots()).length], [start, 0]);
    // Faite : cochée aujourd'hui.
    const redo = await placeWeekTask(db as never, await load(), await task("Vidange"), today, today, true);
    assert.deepEqual((await slots()).map((s) => [s.title, s.date, s.done]), [["Vidange", today, true]]);
    await redo();
    // Semaine prochaine, sans jour ; puis supprimée.
    const later = await postponeWeekTask(db as never, await task("Box"), next);
    assert.deepEqual(await list(), [`Vidange ${mon}`, `Photos ${mon}`, `Box ${next}`]);
    await later();
    const undo = await removeWeekTask(db as never, await task("Vidange"));
    assert.deepEqual(await list(), [`Photos ${mon}`, `Box ${mon}`]);
    await undo();
    assert.deepEqual([await list(), (await slots()).length], [start, 0]);

    // Sauvegarde du lot, puis sauvegarde d'avant (v32), qui n'a pas la table : la liste est vide, le reste est là.
    await addSlot(db as never, { date: today, start: "18:00", end: "19:00", title: "Labo", habitId: null }, await load(), today);
    const dump = JSON.parse(JSON.stringify(await dumpDatabase(db as never)));
    const copy = fakeDb();
    await migrate(copy as never);
    await restoreDatabase(copy as never, dump);
    assert.deepEqual(await list(copy), start);
    delete dump.tables.week_tasks;
    await restoreDatabase(copy as never, { ...dump, schemaVersion: 32 });
    assert.deepEqual([await list(copy), Object.keys((await loadData(copy as never)).slots)], [[], [today]]);
    // Base du téléphone, d'avant le lot (v32 : le 62b bis est passé avant ; v31 : les deux d'un coup) : la table arrive, le reste ne bouge pas.
    for (const from of [32, 31]) {
      db.raw.exec(`DROP TABLE week_tasks; PRAGMA user_version = ${from};`);
      await migrate(db as never);
      assert.equal(version(db), DB_VERSION);
      assert.deepEqual([await list(), (await slots()).map((s) => s.title)], [[], ["Labo"]]);
    }
  });

  await t("lot 63b : la liste « À caler », un raté calé ou fait en sort", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const load = () => loadData(db as never);
    const [mon, today] = ["2026-12-28", "2026-12-31"];
    const k = (i: number) => addDays(mon, i);
    const add = async (i: number, title: string, extra: Record<string, unknown> = {}) => addSlot(db as never, { date: k(i), start: "18:00", end: "19:00", title, habitId: null, ...extra }, await load(), k(i));
    const pull = await add(1, "Pull", { kind: "seance" });
    const push = await add(2, "Push", { kind: "seance" });
    await startWorkout(db as never, { id: push, date: k(2), programId: null }, new Date(`${k(2)}T18:00`).getTime()); // commencée : elle ne bouge plus
    const banque = await add(3, "Banque", { untimed: true, start: "", end: "" });
    db.raw.prepare("UPDATE slots SET carried = 3 WHERE id = ?").run(banque);
    await add(4, "Labo");
    await addWeekTask(db as never, k(-7), "Oubliée");
    await addWeekTask(db as never, mon, "Vidange");
    await addWeekTask(db as never, k(7), "Janvier");
    const items = async (week = mon) => {
      const data = await load();
      return toPlace(data, weekView(data, week, today).days, week, today);
    };
    const titles = async (week?: string) => (await items(week)).map((x) => x.title);
    // Ratés d'abord ; la tâche de la semaine passée ne se perd pas ; une tâche ratée plusieurs jours n'y est qu'une fois.
    assert.deepEqual(await titles(), ["Banque", "Pull", "Oubliée", "Vidange"]);
    assert.deepEqual([await titles(k(7)), await titles(k(14))], [["Janvier"], []]);
    // Raté recalé samedi : il garde son heure et quitte la liste.
    const session = (await items()).find((x) => x.title === "Pull")!;
    assert.equal(waitingToday(await load(), session.missed!, today), null);
    await moveInWeek(db as never, await load(), session.missed!.slot, k(5), today, "12:00");
    assert.deepEqual([await titles(), (await load()).slots[k(5)].map((s) => [s.id, s.start])], [["Banque", "Oubliée", "Vidange"], [[pull, "18:00"]]]);
    // Fait dans Aujourd'hui, ou d'ici : coché aujourd'hui, et disparu de la liste.
    const late = (await items())[0].missed!;
    const waiting = waitingToday(await load(), late, today)!;
    assert.equal(waiting.id, banque);
    const undo = await doneInWeek(db as never, await load(), { ...late, slot: waiting, day: today });
    assert.deepEqual([await titles(), (await load()).slots[today].map((s) => [s.title, s.done])], [["Oubliée", "Vidange"], [["Banque", true]]]);
    await undo();
    assert.deepEqual(await titles(), ["Banque", "Oubliée", "Vidange"]);
  });

  await t("lot 63b : une tâche ratée recalée aujourd'hui, à une heure, quitte « À caler » (vu sur le téléphone)", async () => {
    const [mon, tue, wed] = ["2026-12-28", "2026-12-29", "2026-12-30"];
    const start = async () => {
      const db = fakeDb();
      await migrate(db as never);
      const load = () => loadData(db as never);
      await addSlot(db as never, { date: mon, start: "14:00", end: "15:00", title: "Stocks", habitId: null }, await load(), mon);
      const open = (day: string) => carryOverTasks(db as never, day);
      const list = async (day: string) => {
        const data = await load();
        return toPlace(data, weekView(data, mon, day).days, mon, day);
      };
      const line = async (day: string, i: number) => weekView(await load(), mon, day).days[i].line.map((x) => [x.state, x.to]);
      return { db, load, open, list, line };
    };
    const move = async (x: Awaited<ReturnType<typeof start>>, day: string) => moveInWeek(x.db as never, await x.load(), (await x.list(day))[0].missed!.slot, day, day, "08:30");

    // Calée aujourd'hui depuis la liste : elle en sort, et lundi dit où elle est.
    const a = await start();
    assert.equal((await a.list(tue)).length, 1);
    const undo = await move(a, tue);
    assert.deepEqual([(await a.list(tue)).length, await a.line(tue, 0), await a.line(tue, 1)], [0, [["recale", tue]], [["avenir", null]]]);
    await undo();
    assert.equal((await a.list(tue)).length, 1);

    // Reportée par Aube, sans heure : elle attend encore. Une heure donnée dans Aujourd'hui : elle est calée.
    const b = await start();
    await b.open(mon);
    await b.open(tue);
    const copy = (await b.load()).slots[tue][0];
    assert.deepEqual([copy.untimed, (await b.list(tue)).length, await b.line(tue, 0)], [true, 1, [["rate", null]]]);
    await updateSlotBlock(b.db as never, copy.id, { start: "14:00", end: "15:00", untimed: false }, tue);
    assert.deepEqual([(await b.list(tue)).length, await b.line(tue, 0)], [0, [["recale", tue]]]);

    // Encore ratée mardi : une seule fois dans la liste ; supprimée d'ici, elle ne revient pas par l'autre jour.
    await b.open(wed);
    const again = await b.list(wed);
    assert.deepEqual(again.map((x) => x.title), ["Stocks"]);
    await removeInWeek(b.db as never, await b.load(), again[0].missed!.slot);
    await b.open(wed);
    assert.deepEqual([(await b.list(wed)).length, ((await b.load()).slots[wed] ?? []).length], [0, 0]);
  });

  await t("lot 63b : une tâche sans heure reportée, puis transformée en activité d'aujourd'hui, quitte « À caler » (vu sur le téléphone)", async () => {
    const [mon, tue, wed, thu] = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"];
    const db = fakeDb();
    await migrate(db as never);
    const load = () => loadData(db as never);
    const see = async (day: string) => {
      const data = await load();
      const { days, pct } = weekView(data, mon, day);
      return { list: toPlace(data, days, mon, day).map((x) => x.title), mon: days[0].line.map((x) => [x.state, x.to]), pct };
    };
    // La migration pose « reporter à partir de » au vrai jour où le test tourne.
    db.raw.exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('carry_from', '2026-12-01'), ('missed_from', '2026-12-01')");
    const id = await addSlot(db as never, { date: mon, start: "", end: "", untimed: true, title: "Stocks", habitId: null }, await load(), mon);
    await carryOverTasks(db as never, tue);
    assert.deepEqual(await see(tue), { list: ["Stocks"], mon: [["rate", null]], pct: 0 });
    assert.equal((await load()).slots[tue][0].id, id); // la tâche elle-même a changé de jour, sans copie
    // Une heure donnée dans sa fiche : calée ; lundi reste raté dans le pourcentage.
    await updateSlotBlock(db as never, id, { kind: "tache", untimed: false, start: "14:00", end: "15:00" }, tue);
    assert.deepEqual(await see(tue), { list: [], mon: [["recale", tue]], pct: 0 });
    // Ratée aussi mardi : à caler, une seule fois ; calée jeudi, les deux jours disent où elle est.
    await carryOverTasks(db as never, wed);
    assert.deepEqual([(await see(wed)).list, (await see(wed)).mon], [["Stocks"], [["rate", null]]]);
    const copy = (await load()).slots[wed][0];
    await updateSlotBlock(db as never, copy.id, { date: thu, untimed: true }, wed);
    assert.deepEqual([(await see(wed)).list, (await see(wed)).mon], [[], [["recale", thu]]]);
  });

  // ——— Lot 65a ———
  /** Programme de 2 semaines à partir du lundi 14 déc. 2026 : Pull A le lundi, Push A le jeudi. */
  const twoWeeks = async () => {
    const db = fakeDb();
    await migrate(db as never);
    const r = parseProgram(
      JSON.stringify({
        version: 1, nom: "Force", semaines: 2,
        modeles: ["Pull A", "Push A"].map((nom, i) => ({ id: `m${i}`, nom, exercices: [{ nom: i ? "Dips" : "Tractions", mode: "reps", series: 4, reps: 8, repos: 90 }] })),
        seances: [1, 2].flatMap((semaine) => [{ semaine, jour: "lundi", modele: "m0", heure: "07:00" }, { semaine, jour: "jeudi", modele: "m1", heure: "07:00" }]),
      }),
    );
    if (!r.ok) throw new Error(r.errors.join(" "));
    const plan = await importPlan(db as never, r.program, "2026-12-14");
    const load = () => loadData(db as never);
    const pull = (await load()).programs.find((p) => p.name === "Pull A")!.id;
    const block = { start: "18:00", end: "19:00", title: "Pull A", habitId: null, kind: "seance" as const, programId: pull };
    const add = async (date: string, x = {}) => addSlot(db as never, { ...block, date, ...x }, await load());
    const find = async (id: string) => Object.values((await load()).slots).flat().find((s) => s.id === id);
    const planOf = (id: string) => (db.raw.prepare("SELECT plan_id FROM slots WHERE id = ?").get(id) as { plan_id: string | null }).plan_id;
    return { db, plan, load, pull, add, find, planOf };
  };

  await t("lot 65a : une séance ajoutée à la main rejoint le programme en cours, pas avant, pas après, pas s'il est retiré", async () => {
    const { db, plan, load, pull, add, find, planOf } = await twoWeeks();
    const [before, first, last, after] = [await add("2026-12-13"), await add("2026-12-15"), await add("2026-12-27"), await add("2026-12-28")];
    assert.deepEqual([before, first, last, after].map(planOf), [null, plan, plan, null]);
    const climb = climbOf(await load(), "2026-12-15")!;
    assert.deepEqual([climb.sessions.length, climb.sessions.filter((s) => s.type === climb.sessions[0].type).length], [6, 4]); // sa place, au bon type
    // Hors programme : autre bloc, séance sans modèle, séance libre d'un modèle à lui.
    const own = await saveProgram(db as never, { name: "Mobilité", exercises: [{ name: "Planche", kind: "duree", sets: 2, target: 45, restSec: 60 }] });
    assert.deepEqual([planOf(await add("2026-12-15", { kind: "rdv" })), planOf(await add("2026-12-15", { programId: null })), planOf(await add("2026-12-15", { programId: own }))], [null, null, null]);
    // Déplacée dans les dates du programme, ou un modèle du programme choisi ensuite.
    await updateSlotBlock(db as never, after, { date: "2026-12-26" }, "2026-12-15");
    assert.equal(planOf(after), plan);
    const other = await add("2026-12-16", { programId: null });
    await updateSlotBlock(db as never, other, { programId: pull }, "2026-12-15");
    assert.equal(planOf(other), plan);
    // Une copie posée pour refaire une séance passée reste à part.
    const copy = await moveSlot(db as never, (await find(first))!, { date: "2026-12-18", start: "18:00", end: "19:00", untimed: false }, true, await load(), "2026-12-17");
    if (copy) assert.equal(planOf(copy), null);
    db.raw.prepare("UPDATE program_plans SET removed = 1").run();
    assert.equal(planOf(await add("2026-12-15")), null);
  });

  await t("lot 65a : migration v34 et vieille sauvegarde, la Pull A du 29 déc. reprend son point sans toucher à ses séries", async () => {
    const { db, plan, load, pull, planOf } = await twoWeeks();
    // Son cas : séance recréée à la main et faite ; à côté, une répétition, une étape de routine et une séance retirée.
    const row = (id: string, x: Record<string, string | number | null> = {}) => {
      const v = { id, date: "2026-12-22", start_time: "07:00", end_time: "08:00", title: "Pull A", kind: "seance", program_id: pull, done: 1, ...x };
      db.raw.prepare(`INSERT INTO slots (${Object.keys(v).join(", ")}) VALUES (${Object.keys(v).map(() => "?").join(", ")})`).run(...Object.values(v));
    };
    row("main");
    db.raw.exec("PRAGMA foreign_keys = OFF");
    row("regle", { rule_id: "r" });
    row("routine", { routine_step: "x" });
    row("retiree", { skipped: 1 });
    const typeId = (await load()).programs.find((p) => p.id === pull)!.exercises[0].measureTypeId!;
    await startWorkout(db as never, { id: "main", date: "2026-12-22", programId: pull }, 0);
    await addMeasures(db as never, [27, 27, 32, 32].map((load, i) => ({ date: "2026-12-22", typeId, value: i < 2 ? 10 : 8, time: `07:1${i}`, slotId: "main", load })));
    await finishWorkout(db as never, "main", 60_000);
    const sets = () => JSON.stringify(db.raw.prepare("SELECT * FROM measures ORDER BY id").all());
    const kept = sets();
    const dump = { ...(await dumpDatabase(db as never)), schemaVersion: 33 };
    const check = async () => {
      assert.deepEqual(["main", "regle", "routine", "retiree"].map(planOf), [plan, null, null, null]);
      assert.equal((db.raw.prepare("SELECT plan_id FROM workouts WHERE slot_id = 'main'").get() as { plan_id: string }).plan_id, plan);
      assert.equal(sets(), kept);
      const data = await load();
      const done = climbOf(data, "2026-12-23")!.sessions.find((s) => s.slot.id === "main")!;
      assert.equal(done.state, "faite");
      assert.equal(doneExercises(data, done.slot)[0].summary, "2 × 10 à 27 kg, puis 2 × 8 à 32 kg");
    };
    db.raw.exec("PRAGMA user_version = 33");
    await migrate(db as never);
    assert.equal(version(db), DB_VERSION);
    await check();
    await restoreDatabase(db as never, dump);
    await check();
  });

  await t("lot 65a : séance du programme supprimée le jour même, remise à sa place avec ses séries", async () => {
    const { db, load, find } = await twoWeeks();
    const today = "2026-12-21";
    const s = (await load()).slots[today][0];
    await skipSlot(db as never, s, today);
    assert.equal(await find(s.id), undefined);
    assert.deepEqual(removedToday(await load(), today).map((x) => x.id), [s.id]);
    assert.equal(climbOf(await load(), today)!.sessions.length, 3); // une de moins
    await putBack(db as never, s.id);
    assert.deepEqual([(await find(s.id))?.start, climbOf(await load(), today)!.sessions.length, removedToday(await load(), today).length], ["07:00", 4, 0]);
    // Un autre jour, ou hors programme : supprimée pour de bon.
    const later = (await load()).slots["2026-12-24"][0];
    await skipSlot(db as never, later, today);
    assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM slots WHERE id = ?").get(later.id)!.n, 0);
  });

  await t("lot 65a : la charge suit l'exercice (déplacé, remplacé, ajouté avant), séance quittée puis reprise", async () => {
    const { db, load, pull } = await twoWeeks();
    const ex = (name: string) => ({ name, kind: "reps" as const, sets: 4, target: 8, restSec: 90 });
    await saveProgram(db as never, { id: pull, name: "Pull A", exercises: [ex("Tractions"), ex("Curl")] } as never);
    const type = (data: Awaited<ReturnType<typeof load>>, name: string) => data.measureTypes.find((m) => m.name === name)!.id;
    const [past] = (await load()).slots["2026-12-14"];
    const note = async (id: string, date: string, name: string, kg: number | null, n: number) => {
      const typeId = type(await load(), name);
      await addMeasures(db as never, Array.from({ length: n }, (_, i) => ({ date, typeId, value: 8, time: `07:${name === "Curl" ? 3 : 1}${i}`, slotId: id, load: kg ?? undefined })));
    };
    await startWorkout(db as never, { id: past.id, date: past.date, programId: past.programId! }, 0);
    await note(past.id, past.date, "Tractions", null, 4);
    await note(past.id, past.date, "Curl", 27, 4);
    await finishWorkout(db as never, past.id, 60_000);
    const [now] = (await load()).slots["2026-12-21"];
    /** « Tractions 0, Curl 27 » : ce que la séance propose pour chaque exercice, relu de la base. */
    const seen = async () => {
      const data = await load();
      const s = data.slots["2026-12-21"].find((x) => x.id === now.id)!;
      return sessionProgram(data, s)!.exercises.map((e) => `${e.name} ${nextLoad(data, s, e).load}`).join(", ");
    };
    const change = (names: string[]) => saveProgramForSlot(db as never, now.id, { name: "Pull A", exercises: names.map(ex) });
    assert.equal(await seen(), "Tractions 0, Curl 27");
    await change(["Curl", "Tractions"]);
    assert.equal(await seen(), "Curl 27, Tractions 0");
    await change(["Rowing", "Curl", "Tractions"]);
    assert.equal(await seen(), "Rowing 0, Curl 27, Tractions 0");
    // Deux séries de curl à 32, puis l'exercice change de place : 32 reste au curl, et à lui seul.
    await startWorkout(db as never, { id: now.id, date: now.date, programId: now.programId! }, 0);
    await note(now.id, now.date, "Curl", 32, 2);
    await change(["Tractions", "Curl"]);
    assert.equal(await seen(), "Tractions 0, Curl 32");
    await change(["Tractions", "Oiseau"]);
    assert.equal(await seen(), "Tractions 0, Oiseau 0");
  });

  await t("lot 62e1 : le plan d'un objectif dans le planning, l'objectif retiré, repris, et le montant qui change", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const load = () => loadData(db as never);
    const today = "2026-12-29";
    const make = async (p: object) => saveGoal(db as never, { title: "But", area: "Finances", target: null, start: null, unit: "", due: null, typeId: null, ...p }, today);
    const goalOf = async (id: string) => (await load()).goals.find((g) => g.id === id)!;
    const coming = async (from = today) => Object.entries((await load()).slots).filter(([d]) => d >= from).flatMap(([, l]) => l).filter((s) => !s.done).map((s) => `${s.date} ${s.title}`.replace(/\u00a0/g, " ")).sort();
    // Fin du lot : « Épargne, 10 000 €, fin 2027 », le 5.
    const money = await make({ title: "Épargne", target: 10_000, unit: "€", due: "2027-12-31" });
    const apply = async (id: string, answer: GoalAnswer, step = "") => applyGoalPlan(db as never, await load(), await goalOf(id), answer, step, today);
    await apply(money, { do: "mois", day: 5 });
    assert.deepEqual([(await coming()).length, (await coming())[0]], [12, "2027-01-05 Mettre 834 € de côté"]);
    await apply(money, { do: "mois", day: 28 });
    assert.equal((await coming()).length, 12, "un second plan ne double rien");
    // Cochée, la tâche ne note aucun montant ; janvier à 500 : 864 dès février.
    const jan = (await load()).slots["2027-01-05"][0];
    await setSlotDone(db as never, jan, true);
    assert.equal((await goalOf(money)).amounts.length, 0);
    await addGoalAmount(db as never, money, "2027-01-05", 500);
    await syncGoalPlans(db as never, await load(), "2027-02-02", new Set(["slots"]));
    assert.equal((await coming())[0], "2027-02-05 Mettre 834 € de côté", "rien qui concerne le montant : rien ne bouge");
    await syncGoalPlans(db as never, await load(), "2027-02-02", new Set(["jour"]));
    assert.equal((await coming())[0], "2027-02-05 Mettre 864 € de côté");
    // Retiré : les tâches à venir partent, la faite reste ; « Annuler » les ramène.
    await setGoalRemoved(db as never, money, true, "2027-02-02");
    assert.deepEqual([(await coming()).length, (await load()).slots["2027-01-05"].length], [0, 1]);
    await setGoalRemoved(db as never, money, false, "2027-02-02");
    assert.equal((await coming()).length, 11);
    // Date repoussée de deux mois.
    const later = { ...(await goalOf(money)), due: "2028-02-29" };
    await saveGoal(db as never, later, today, money);
    await extendGoalPlan(db as never, await load(), later, "2027-02-02");
    assert.deepEqual((await coming()).slice(-2).map((x) => x.slice(0, 10)), ["2028-01-05", "2028-02-05"]);
    await setGoalRemoved(db as never, money, true, today);

    // Pesée : chaque lundi, jusqu'à ce que l'objectif soit retiré.
    const weight = await make({ title: "Poids", area: "Santé", target: 75, start: 82, unit: "kg", due: "2027-06-30" });
    await apply(weight, { do: "pesee", weekday: 1 });
    const rule = async () => (await load()).rules.map((r) => [r.title, r.days, r.until]);
    assert.deepEqual(await rule(), [["Me peser", [1], "2027-06-30"]]);
    await ensureOccurrences(db as never, await load(), "2027-01-04");
    assert.deepEqual(await coming(), ["2027-01-04 Me peser"]);
    await setGoalRemoved(db as never, weight, true, today);
    assert.deepEqual([await coming(), (await rule())[0][2]], [[], "2026-12-28"]);
    await setGoalRemoved(db as never, weight, false, today);
    assert.equal((await rule())[0][2], "2027-06-30");
    await setGoalRemoved(db as never, weight, true, today);

    // Première étape : cochée d'un côté, cochée de l'autre ; la même étape n'est pas écrite deux fois.
    const vae = await make({ title: "VAE", area: "Travail" });
    await addGoalStep(db as never, vae, "Dossier");
    await apply(vae, { do: "etape", date: "2026-12-30", start: "18:30", end: "19:30" }, "  dossier ");
    const step = async () => (await goalOf(vae)).steps.map((s) => [s.title, s.doneOn]);
    assert.deepEqual([await step(), await coming()], [[["Dossier", null]], ["2026-12-30 dossier"]]);
    const block = (await load()).slots["2026-12-30"][0];
    await setSlotDone(db as never, block, true);
    assert.deepEqual(await step(), [["Dossier", "2026-12-30"]]);
    await setSlotDone(db as never, block, false);
    assert.deepEqual(await step(), [["Dossier", null]]);
    // Ratée puis recopiée sans heure (lot 53) : la copie coche aussi l'étape.
    await carryOverTasks(db as never, "2026-12-29");
    await carryOverTasks(db as never, "2026-12-31");
    const copy = (await load()).slots["2026-12-31"][0];
    assert.equal(copy.copyOf, block.id);
    await setSlotDone(db as never, copy, true);
    assert.deepEqual(await step(), [["Dossier", "2026-12-31"]]);
    // Faite sur la page avant l'heure : sa tâche à venir s'en va, et revient si on décoche.
    await apply(vae, { do: "etape", date: "2027-01-02", start: "10:00", end: "11:00" }, "Livret");
    const livret = (await goalOf(vae)).steps[1].id;
    await setGoalStepDone(db as never, livret, "2027-01-01");
    assert.deepEqual(await coming("2026-12-31"), []);
    for (const removed of [true, false]) await setGoalRemoved(db as never, vae, removed, "2027-01-01");
    assert.deepEqual(await coming("2026-12-31"), [], "remis, l'objectif ne ramène pas la tâche d'une étape faite");
    await setGoalStepDone(db as never, livret, null);
    assert.deepEqual(await coming("2026-12-31"), ["2027-01-02 Livret"]);
    await deleteGoalParts(db as never, [livret]);
    assert.deepEqual(await coming("2026-12-31"), []);
    // « Viser novembre » change la date, rien d'autre.
    const dips = await make({ title: "Dips", area: "Sport", target: 50, unit: "kg", due: "2027-06-30" });
    await apply(dips, { do: "date", due: "2027-11-30" });
    assert.deepEqual([(await goalOf(dips)).due, (await goalOf(dips)).target, await coming("2026-12-31")], ["2027-11-30", 50, []]);
  });

  await t("lot 62e2 : le plan de lecture — habitude, activité et lien d'un coup, paliers, déjà planifiée, 6e habitude, arrêts", async () => {
    const db = fakeDb();
    await migrate(db as never);
    const load = () => loadData(db as never);
    const day = "2027-01-01";
    const make = (p: object = {}) => saveGoal(db as never, { title: "Lire", area: "Perso", target: 20, start: null, unit: "livres", due: "2027-12-31", typeId: null, ...p }, day);
    const goalOf = async (id: string) => (await load()).goals.find((g) => g.id === id)!;
    const go = async (id: string, pages = 5, now = "10:00", on = day, stop: string | null = null) => {
      const data = await load();
      const goal = await goalOf(id);
      await applyReadingPlan(db as never, data, goal, readingPlan(data, goalView(data, goal, on), pages, "21:00", on, now), "21:00", on, stop);
    };
    const blocks = async (d: string) => {
      await ensureOccurrences(db as never, await load(), d);
      return ((await load()).slots[d] ?? []).map((s) => `${s.title} ${s.start}-${s.end}`);
    };
    // Fin du lot : « Lire 5 pages » à 21:00 le jour même, relié, et la cocher coche l'habitude.
    const books = await make();
    await go(books);
    const habit = (await load()).habits[0];
    assert.deepEqual([habit.name, habit.ramp, (await goalOf(books)).habitId, (await goalOf(books)).habitFrom], ["Lire", { from: 5, to: 20, unit: "pages" }, habit.id, day]);
    assert.deepEqual(await blocks(day), ["Lire 5 pages 21:00-21:10"]);
    await setSlotDone(db as never, (await load()).slots[day][0], true);
    assert.deepEqual((await load()).checks[day], [habit.id]);
    // Refaire le plan ne double rien.
    await go(books);
    assert.deepEqual([(await load()).habits.length, (await load()).rules.length], [1, 1]);
    // 22 jours faits : le bloc déjà créé du 23e jour passe à 10 pages ; une table sans rapport ne le relit pas.
    await blocks("2027-01-24");
    for (let i = 1; i < 22; i++) await setHabitChecked(db as never, `2027-01-${String(i + 1).padStart(2, "0")}`, habit.id, true);
    await syncStages(db as never, await load(), "2027-01-23", new Set(["measures"]));
    assert.equal((await load()).slots["2027-01-24"][0].title, "Lire 5 pages");
    await syncStages(db as never, await load(), "2027-01-23", new Set(["habit_checks"]));
    assert.deepEqual([await blocks("2027-01-24"), await blocks("2027-01-25"), (await load()).slots[day][0].title], [["Lire 10 pages 21:00-21:20"], ["Lire 10 pages 21:00-21:20"], "Lire 5 pages"]);
    // Objectif retiré : l'habitude et son activité restent. Habitude arrêtée : son activité s'arrête, l'objectif reste.
    await setGoalRemoved(db as never, books, true, "2027-01-23");
    assert.deepEqual([(await load()).goals.length, (await load()).habits[0].archived, await blocks("2027-01-26")], [0, false, ["Lire 10 pages 21:00-21:20"]]);
    await setGoalRemoved(db as never, books, false, "2027-01-23");
    assert.equal((await goalOf(books)).habitId, habit.id, "remis, l'objectif retrouve son habitude");
    await archiveHabit(db as never, habit.id, "2027-01-25");
    assert.deepEqual([(await load()).goals.length, await blocks("2027-01-26"), await blocks("2027-01-30"), (await load()).slots["2027-01-24"].length], [1, [], [], 1]);
    // Modifier l'objectif garde le lien.
    const { id: _id, ...draft } = await goalOf(books);
    await saveGoal(db as never, { ...draft, target: 25 }, "2027-01-25", books);
    assert.deepEqual([(await goalOf(books)).target, (await goalOf(books)).habitId, (await goalOf(books)).habitFrom], [25, habit.id, day]);
  });

  await t("lot 62e2 : après 21:00, déjà planifiée, planifiée à deux heures, et la 6e habitude", async () => {
    const day = "2027-01-01";
    const setup = async () => {
      const db = fakeDb();
      await migrate(db as never);
      const id = await saveGoal(db as never, { title: "Lire", area: "Perso", target: 20, start: null, unit: "livres", due: "2027-12-31", typeId: null }, day);
      const load = () => loadData(db as never);
      const go = async (hour = "21:00", now = "10:00", stop: string | null = null) => {
        const data = await load();
        const plan = readingPlan(data, goalView(data, data.goals[0], day), 5, hour, day, now);
        await applyReadingPlan(db as never, data, data.goals[0], plan, hour, day, stop);
        return plan;
      };
      const blocks = async (d: string) => {
        await ensureOccurrences(db as never, await load(), d);
        return ((await load()).slots[d] ?? []).map((s) => `${s.title} ${s.start}-${s.end}`);
      };
      return { db, id, load, go, blocks };
    };
    const night = await setup();
    await night.go("21:00", "21:30");
    assert.deepEqual([await night.blocks(day), await night.blocks("2027-01-02"), (await night.load()).goals[0].habitFrom], [[], ["Lire 5 pages 21:00-21:10"], "2027-01-02"]);

    // Déjà planifiée : la même activité, à l'heure choisie, sans doublon ; l'historique reste.
    const known = await setup();
    const old = await addHabit(known.db as never, "Lire 20 pages", 7);
    await known.db.runAsync("UPDATE habits SET created_at = '2026-12-01 12:00:00' WHERE id = ?", old);
    await setHabitChecked(known.db as never, "2026-12-20", old, true);
    await addRule(known.db as never, { title: "Lire 20 pages", start: "20:00", end: "20:45", habitId: old, type: "daily", days: [], from: "2026-12-01" });
    await known.blocks(day);
    await known.go("20:00");
    assert.deepEqual([await known.blocks(day), (await known.load()).rules.length, (await known.load()).habits.length, (await known.load()).checks["2026-12-20"]], [["Lire 5 pages 20:00-20:10"], 1, 1, [old]]);
    // L'habitude arrêtée, une activité planifiée à la main reste.
    await archiveHabit(known.db as never, old, day);
    assert.equal((await known.load()).rules[0].until ?? null, null);

    // Deux activités, semaine et week-end : heures et jours gardés.
    const two = await setup();
    const h = await addHabit(two.db as never, "Lire", 7);
    for (const [start, end, days] of [["07:00", "07:10", [1, 2, 3, 4, 5]], ["22:00", "22:10", [0, 6]]] as [string, string, number[]][]) await addRule(two.db as never, { title: "Lire", start, end, habitId: h, type: "custom", days, from: "2026-12-01" });
    await two.go();
    assert.deepEqual([await two.blocks("2027-01-04"), await two.blocks("2027-01-03")], [["Lire 5 pages 07:00-07:10"], ["Lire 5 pages 22:00-22:10"]]);

    // Cinq habitudes : une s'arrête pour lui faire une place, dans la même écriture.
    const full = await setup();
    const ids: string[] = [];
    for (const n of ["A", "B", "C", "D", "E"]) ids.push(await addHabit(full.db as never, `Habitude ${n}`, 7));
    assert.equal((await full.go("21:00", "10:00", ids[1])).needsStop, true);
    assert.deepEqual((await full.load()).habits.filter((x) => !x.archived).map((x) => x.name), ["Habitude A", "Habitude C", "Habitude D", "Habitude E", "Lire"]);
  });

  await t("lot 62e2 : un autre chiffre relié à une habitude, migration v35 et sauvegardes", async () => {
    const day = "2027-01-01";
    const db = fakeDb();
    await migrate(db as never);
    const load = (d = db) => loadData(d as never);
    const id = await saveGoal(db as never, { title: "Candidatures", area: "Travail", target: 60, start: null, unit: "candidatures", due: "2027-12-31", typeId: null }, day);
    const daily = await addHabit(db as never, "Chercher une offre", 7);
    const four = await addHabit(db as never, "Courir", 4);
    await linkHabit(db as never, await load(), (await load()).goals[0], daily, "18:00", "10:00", day);
    await linkHabit(db as never, await load(), (await load()).goals[0], daily, "18:00", "10:00", day);
    const rules = async () => (await load()).rules.map((r) => `${r.title} ${r.start}-${r.end}`);
    assert.deepEqual([(await load()).goals[0].habitId, await rules()], [daily, ["Chercher une offre 18:00-18:30"]]);
    // Pas tous les jours : reliée, sans activité inventée.
    await linkHabit(db as never, await load(), (await load()).goals[0], four, "18:00", "10:00", day);
    assert.deepEqual([(await load()).goals[0].habitId, (await rules()).length], [four, 1]);

    // Sauvegarde neuve : le lien revient. Sauvegarde d'avant la v35 : pas de lien, et rien d'autre de perdu.
    const dump = await dumpDatabase(db as never);
    const back = fakeDb();
    await migrate(back as never);
    await restoreDatabase(back as never, dump);
    assert.deepEqual((await load(back)).goals, (await load()).goals);
    const before = JSON.parse(JSON.stringify(dump));
    before.schemaVersion = 34;
    for (const row of before.tables.star_goals) { delete row.habit_id; delete row.habit_from; }
    const aged = fakeDb();
    await migrate(aged as never);
    await restoreDatabase(aged as never, before);
    const [g] = (await load(aged)).goals;
    assert.deepEqual([g.id, g.target, g.habitId ?? null, g.habitFrom ?? null], [id, 60, null, null]);

    // Un téléphone en v34 : les colonnes arrivent, les objectifs restent.
    db.raw.exec("ALTER TABLE star_goals DROP COLUMN habit_id; ALTER TABLE star_goals DROP COLUMN habit_from; PRAGMA user_version = 34;");
    await migrate(db as never);
    assert.deepEqual([(await load()).goals[0].title, (await load()).goals[0].habitId], ["Candidatures", null]);
  });

  console.log(`${passed} groupes de tests base de données réussis`);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
