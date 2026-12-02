import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { addHabit, addNote, deleteNote, saveJournal, saveMorning, setHabitChecked, setPlanValidated, updateNote } from "../src/db/actions";
import { dumpDatabase, restoreDatabase } from "../src/db/backup";
import { loadSettings, saveSettings } from "../src/db/settings";
import { loadData } from "../src/db/repo";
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
      d.prepare(sql).run(...(p as never[]));
      return { lastInsertRowId: 0, changes: 0 };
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

async function main() {
  await t("migration depuis une base vide, puis relancée sans effet", async () => {
    const db = fakeDb();
    await migrate(db as never);
    for (const n of ["morning_entries", "day_plans", "day_notes", "journal_entries", "sleep_entries"]) assert.ok(tables(db).includes(n), n);
    assert.equal(version(db), DB_VERSION);
    await migrate(db as never); // déjà à jour
    assert.equal(version(db), DB_VERSION);
  });

  await t("migration d'une base v3 existante (données gardées)", async () => {
    const db = fakeDb();
    await migrate(db as never);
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
    assert.deepEqual(data.morning["2026-11-20"], { date: "2026-11-20", mood: 2, energy: 1, note: "Intention #calme", answers: {}, priorityKept: null });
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
    assert.deepEqual(m, { date: day, mood: 3, energy: 2, note: "Finir le dossier #travail", answers: { obstacle: "Les réunions", gratitude: "Le café" }, priorityKept: null });
    // Humeur changée : la priorité et les réponses restent.
    await saveMorning(db as never, day, { mood: 1, energy: null });
    await saveMorning(db as never, day, { priorityKept: 1 });
    // Réponse vidée : effacée ; les autres restent.
    await saveMorning(db as never, day, { answers: { obstacle: "" } });
    m = (await loadData(db as never)).morning[day];
    assert.deepEqual(m, { date: day, mood: 1, energy: null, note: "Finir le dossier #travail", answers: { gratitude: "Le café" }, priorityKept: 1 });
    await saveMorning(db as never, day, { priorityKept: null });
    assert.equal((await loadData(db as never)).morning[day].priorityKept, null);
    // Bilan du soir sur un jour sans entrée du matin : ligne créée sans rien perdre.
    await saveMorning(db as never, "2026-11-27", { priorityKept: 2 });
    assert.deepEqual((await loadData(db as never)).morning["2026-11-27"], { date: "2026-11-27", mood: null, energy: null, note: "", answers: {}, priorityKept: 2 });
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
    assert.deepEqual(data.morning["2026-11-20"], { date: "2026-11-20", mood: 2, energy: 1, note: "Ancienne intention", answers: {}, priorityKept: null });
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

  console.log(`${passed} groupes de tests base de données réussis`);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
