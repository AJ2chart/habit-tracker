import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

import { BackupError, decryptBackup, encryptBackup, fromBase64, readEnvelope, toBase64 } from "../src/backup/crypto";
import { isPickerCancelled, saveBackup } from "../src/backup/save";
import { dumpDatabase, restoreBackup, restoreDatabase } from "../src/db/backup";

let passed = 0;
const t = async (name: string, fn: () => Promise<void> | void) => {
  await fn();
  passed++;
  console.log("ok -", name);
};
const rnd = (n: number) => new Uint8Array(randomBytes(n));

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

async function main() {
  await t("base64", () => {
    for (const n of [0, 1, 2, 3, 4, 31, 32, 33, 1000]) {
      const b = rnd(n);
      assert.equal(toBase64(b), Buffer.from(b).toString("base64"));
      assert.deepEqual(fromBase64(toBase64(b)), b);
    }
  });

  await t("chiffrement : aller-retour, accents compris", async () => {
    const plain = JSON.stringify({ note: "Journée très réussie ✓ #sommeil", n: 42 });
    const file = await encryptBackup(plain, "mot de passe é", rnd, 1000);
    assert.ok(!file.includes("réussie"));
    assert.equal(readEnvelope(file).kdf.iterations, 1000);
    assert.equal(await decryptBackup(file, "mot de passe é"), plain);
  });

  await t("mauvais mot de passe et fichier modifié refusés", async () => {
    const file = await encryptBackup("secret", "bon-mot-de-passe", rnd, 1000);
    await assert.rejects(decryptBackup(file, "mauvais-mot-de-passe"), BackupError);
    const env = JSON.parse(file);
    const data = fromBase64(env.data);
    data[0] ^= 1;
    env.data = toBase64(data);
    await assert.rejects(decryptBackup(JSON.stringify(env), "bon-mot-de-passe"), BackupError);
    assert.throws(() => readEnvelope("pas du json"), BackupError);
  });

  await t("export puis restauration de la base", async () => {
    const src = fakeDb();
    const schema = `
      CREATE TABLE habits (id TEXT PRIMARY KEY, name TEXT, per_week INTEGER, archived INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
      CREATE TABLE habit_checks (habit_id TEXT, date TEXT, created_at TEXT, PRIMARY KEY (habit_id, date));
      CREATE TABLE recurring_rules (id TEXT PRIMARY KEY, title TEXT);
      CREATE TABLE slots (id TEXT PRIMARY KEY, date TEXT, note TEXT);
      CREATE TABLE journal_entries (date TEXT PRIMARY KEY, mood INTEGER, energy INTEGER, text TEXT);
      CREATE TABLE goals (id TEXT PRIMARY KEY, title TEXT, end_date TEXT);
      CREATE TABLE weekly_reviews (week_start TEXT PRIMARY KEY, good TEXT);
      CREATE TABLE sleep_entries (date TEXT PRIMARY KEY, bed_time TEXT, wake_time TEXT, quality INTEGER, awakenings INTEGER);
      CREATE TABLE morning_entries (date TEXT PRIMARY KEY, mood INTEGER, energy INTEGER, note TEXT);
      CREATE TABLE day_plans (date TEXT PRIMARY KEY, validated_at TEXT);
      CREATE TABLE day_notes (id TEXT PRIMARY KEY, date TEXT, time TEXT, text TEXT, created_at TEXT);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
      PRAGMA user_version = 2;`;
    src.raw.exec(schema);
    src.raw.exec(`INSERT INTO habits (id, name, per_week) VALUES ('h1', 'Méditation', 5);
      INSERT INTO habit_checks (habit_id, date) VALUES ('h1', '2026-11-23');
      INSERT INTO journal_entries VALUES ('2026-11-23', 3, 2, 'Bonne journée #travail');
      INSERT INTO goals VALUES ('g1', 'Lire', NULL);
      INSERT INTO sleep_entries VALUES ('2026-11-23', '23:15', '07:05', 3, 1);
      INSERT INTO morning_entries VALUES ('2026-11-23', 2, 1, 'Fatigué');
      INSERT INTO day_plans VALUES ('2026-11-23', '2026-11-23 07:40:00');
      INSERT INTO day_notes VALUES ('n1', '2026-11-23', '14:30', 'Réunion tendue #stress', '2026-11-23 13:30:00');`);
    const dump = await dumpDatabase(src as never);
    const file = await encryptBackup(JSON.stringify(dump), "motdepasse", rnd, 1000);

    const dst = fakeDb();
    dst.raw.exec(schema);
    dst.raw.exec(`INSERT INTO habits (id, name, per_week) VALUES ('old', 'Ancienne', 7);`);
    await restoreDatabase(dst as never, JSON.parse(await decryptBackup(file, "motdepasse")));
    assert.deepEqual(dst.raw.prepare("SELECT id, name FROM habits").all().map((r) => ({ ...r })), [{ id: "h1", name: "Méditation" }]);
    assert.equal((dst.raw.prepare("SELECT text FROM journal_entries").get() as { text: string }).text, "Bonne journée #travail");
    assert.equal((dst.raw.prepare("SELECT wake_time FROM sleep_entries").get() as { wake_time: string }).wake_time, "07:05");

    assert.equal((dst.raw.prepare("SELECT note FROM morning_entries").get() as { note: string }).note, "Fatigué");
    assert.equal(dst.raw.prepare("SELECT COUNT(*) AS n FROM day_plans").get()!.n, 1);
    assert.equal((dst.raw.prepare("SELECT text FROM day_notes").get() as { text: string }).text, "Réunion tendue #stress");

    // Ancienne base sans les tables du matin : export possible, restauration qui les ignore.
    const old = fakeDb();
    old.raw.exec(schema.replace(/CREATE TABLE (morning_entries|day_plans|day_notes)[^;]*;/g, ""));
    const oldDump = await dumpDatabase(old as never);
    assert.equal(oldDump.tables.morning_entries, undefined);
    await restoreDatabase(old as never, dump);

    // Sauvegarde plus récente que l'appli : refusée, données intactes.
    await assert.rejects(restoreDatabase(dst as never, { ...dump, schemaVersion: 99 }));
    assert.equal(dst.raw.prepare("SELECT COUNT(*) AS n FROM habits").get()!.n, 1);
  });

  await t("lot 36a : annuler le choix du dossier annule tout ; partage seulement si le dossier est inutilisable", async () => {
    const calls: string[] = [];
    const share = async (name: string, text: string) => void calls.push(`partage ${name} ${text}`);
    const run = (pickDirectory: () => Promise<{ write(n: string, x: string): Promise<void> }>) => saveBackup({ pickDirectory, share }, "s.json", "chiffré");
    // Erreur renvoyée par Android quand on referme le choix du dossier (expo-file-system).
    const cancelled = Object.assign(new Error("The file picker was cancelled by the user"), { code: "ERR_PICKER_CANCELLED" });
    assert.ok(isPickerCancelled(cancelled));
    assert.ok(!isPickerCancelled(new Error("Permission refusée")));
    assert.equal(await run(async () => Promise.reject(cancelled)), "cancelled");
    assert.deepEqual(calls, []);
    assert.equal(await run(async () => ({ write: async (n, x) => void calls.push(`dossier ${n} ${x}`) })), "saved");
    assert.deepEqual(calls.splice(0), ["dossier s.json chiffré"]);
    // Choix impossible, ou dossier où l'on ne peut pas écrire : partage.
    assert.equal(await run(async () => Promise.reject(new Error("aucune appli de fichiers"))), "shared");
    assert.equal(await run(async () => ({ write: async () => Promise.reject(new Error("lecture seule")) })), "shared");
    assert.deepEqual(calls, ["partage s.json chiffré", "partage s.json chiffré"]);
    // Le partage échoue : l'erreur remonte, rien n'est noté.
    await assert.rejects(saveBackup({ pickDirectory: async () => Promise.reject(new Error("x")), share: async () => Promise.reject(new Error("impossible")) }, "s", "t"), /impossible/);
  });

  await t("lot 36a : une sauvegarde restaurée devient la dernière connue", async () => {
    const db = fakeDb();
    db.raw.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)");
    await restoreBackup(db as never, { app: "habit-tracker", schemaVersion: 0, exportedAt: "2026-12-01T10:00:00.000Z", tables: { settings: [{ key: "last_backup", value: "2026-11-01T10:00:00.000Z" }] } });
    assert.equal((db.raw.prepare("SELECT value FROM settings WHERE key = 'last_backup'").get() as { value: string }).value, "2026-12-01T10:00:00.000Z");
  });

  console.log(`\n${passed} tests de sauvegarde réussis`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
