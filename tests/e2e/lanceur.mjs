// Lance les parties du contrôle visuel une par une, chacune dans son navigateur : si l'une plante ou se bloque,
// c'est une alerte à son nom, avec capture et adresse, et les suivantes tournent quand même.
import { join } from 'node:path';

/** Attend tous les travaux, même si l'un plante (Promise.all abandonnerait les autres), puis signale les pannes. */
export async function together(jobs) {
  const ended = await Promise.allSettled(jobs);
  const errors = ended.filter((x) => x.status === 'rejected').map((x) => x.reason);
  if (errors.length === 1) throw errors[0];
  if (errors.length) throw new Error(errors.map((e) => e?.stack ?? String(e)).join('\n\n'));
  return ended.map((x) => x.value);
}

/** Capture et adresse de chaque page restée ouverte : une partie ferme les siennes quand tout va bien. */
async function capturePages(browser, out, name) {
  const seen = [];
  for (const page of browser.contexts().flatMap((c) => c.pages())) {
    const file = `panne-${name}-${seen.length + 1}.png`;
    const shot = await page.screenshot({ path: join(out, file), timeout: 10_000 }).then(() => file, () => 'capture impossible');
    seen.push(`${page.url()} (${shot})`);
  }
  return seen;
}

/**
 * `parts` : [{ name, run(browser, report) }]. `onEnd` reçoit les résultats après chaque partie, pour qu'une machine
 * arrêtée en route garde ce qu'elle a déjà vu. Rend { parts: [{ name, seconds, alerts }], issues }.
 */
export async function runParts(parts, { launch, out, limit = 15 * 60_000, onEnd = () => {} }) {
  const issues = [];
  const done = [];
  let note = () => {};
  // Une erreur que personne n'attend arrêterait tout le contrôle : elle devient une alerte de la partie en cours.
  const stray = (e) => note('script', 'arrêt de la partie', `erreur non attendue : ${e?.stack ?? e}`);
  const events = ['unhandledRejection', 'uncaughtException'];
  // Lancé depuis une partie (auto-test de l'isolement) : ses pannes voulues ne remontent pas au vrai contrôle.
  const outer = events.map((e) => process.listeners(e));
  for (const e of events) process.removeAllListeners(e).on(e, stray);
  for (const { name, run } of parts) {
    const start = Date.now();
    const found = [];
    let open = true; // une partie terminée ne peut plus rien ajouter au rapport de la suivante
    note = (where, kind, detail) => open && found.push({ where: `${name} · ${where}`, kind, detail });
    const report = note;
    let browser;
    let timer;
    let work;
    try {
      browser = await launch();
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`toujours pas finie après ${Math.round(limit / 1000)} s`)), limit); });
      work = Promise.resolve(run(browser, report));
      await Promise.race([work, late]);
    } catch (e) {
      report('script', 'arrêt de la partie', `« ${name} » s'est arrêtée : ${e?.stack ?? e}`);
    }
    clearTimeout(timer);
    if (browser && found.some((i) => i.kind.startsWith('arrêt'))) {
      const pages = await capturePages(browser, out, name).catch((e) => [`capture impossible : ${e.message}`]);
      report('script', 'écran au moment de l’arrêt', pages.length ? pages.join('\n    ') : 'aucune page ouverte');
    }
    open = false;
    await browser?.close().catch(() => {});
    await Promise.race([work?.catch(() => {}), new Promise((ok) => setTimeout(ok, 5000).unref())]);
    issues.push(...found);
    done.push({ name, seconds: Math.round((Date.now() - start) / 1000), alerts: found.length });
    onEnd({ parts: done, issues });
  }
  events.forEach((e, i) => {
    process.off(e, stray);
    for (const f of outer[i]) process.on(e, f);
  });
  return { parts: done, issues };
}
