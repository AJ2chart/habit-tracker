// Mesure de fluidité (chantier « fluidité ») : ce que coûte la reprogrammation des rappels à chaque rechargement.
// Elle ne se voit pas sur la version web (pas de notifications) : on compte ici, avec 3 ans de données (?seed=annees),
// les rappels que le téléphone annule puis reprogramme à chaque fois, et le temps des calculs.
// Lance : npx tsx tests/mesure-rappels.ts
import { DatabaseSync } from "node:sqlite";

import { loadData } from "../src/db/repo";
import { migrate } from "../src/db/schema";
import { loadSettings } from "../src/db/settings";
import { seedForTests } from "../src/db/test-seed";
import { morningRepeats, parseMorningSettings, parseReminderSettings, plannedBlockReminders, plannedMorning, plannedReminders, wakeScreenTarget } from "../src/logic";

function fakeDb() {
  const d = new DatabaseSync(":memory:");
  return {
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

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)];

async function main() {
  const db = fakeDb() as never;
  await migrate(db);
  await seedForTests(db, "annees");
  const s = await loadSettings(db);
  const reminder = parseReminderSettings(s);
  const morning = parseMorningSettings(s);

  const loads: number[] = [];
  const plans: number[] = [];
  let scheduled = 0;
  for (let i = 0; i < 7; i++) {
    let t = performance.now();
    const data = await loadData(db);
    loads.push(performance.now() - t);
    t = performance.now();
    const now = new Date();
    const blocks = plannedBlockReminders(data, now);
    const mornings = plannedMorning(data, morning, now).flatMap(({ at }) => morningRepeats(at, morning.sticky, now));
    const evenings = plannedReminders(data, reminder, now);
    wakeScreenTarget(data, morning, now);
    plans.push(performance.now() - t);
    scheduled = blocks.length + mornings.length + evenings.length;
  }
  console.log("Rappels, 3 ans de données (Node, processeur non ralenti) :");
  console.log(`- loadData : ${median(loads).toFixed(0)} ms`);
  console.log(`- calcul des rappels : ${median(plans).toFixed(1)} ms`);
  console.log(`- à chaque rechargement, ${scheduled} rappels annulés puis reprogrammés (${2 * scheduled + 2} appels au système Android)`);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
