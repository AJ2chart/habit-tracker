// Contrôle visuel : ne jamais quitter une page pendant que la base écrit (lot 64b).
// Une page rechargée dans l'instant qui suit un toucher perdait parfois l'enregistrement, et l'alerte tombait au
// hasard. Chaque demande faite à la base porte un numéro, que sa réponse reprend : on attend qu'il n'en reste aucune.

/**
 * BASE_LENTE=100 : chaque demande à la base part 100 ms plus tard, pour faire sortir les tests fragiles. Sauf sur la
 * page qui pose les données de test (?seed=…) : des milliers d'écritures, l'appli ne s'ouvrirait jamais.
 */
const SLOW = Number(process.env.BASE_LENTE ?? 0);
/** PROCESSEUR_LENT=6 : affichage six fois plus lent, pour faire sortir ce qui est lu avant que l'écran suivant s'affiche. */
const CPU = Number(process.env.PROCESSEUR_LENT ?? 1);

/* Exécuté dans la page, avant l'appli. */
function followWorker(slow) {
  const later = window.setTimeout.bind(window); // avant l'horloge fixe du contrôle
  if (/[?&]seed=/.test(window.location.search)) slow = 0;
  const state = { pending: 0, sent: 0 };
  window.__base = state;
  const Native = window.Worker;
  window.Worker = class extends Native {
    constructor(...args) {
      super(...args);
      const waiting = new Set();
      this.addEventListener('message', (e) => {
        if (waiting.delete(e.data?.id)) state.pending--;
      });
      const post = this.postMessage.bind(this);
      this.postMessage = (message, ...rest) => {
        if (typeof message?.id !== 'number' || message.isSync) return post(message, ...rest);
        waiting.add(message.id);
        state.pending++;
        state.sent++;
        // `window.__lenteur` : la même lenteur, choisie par une partie du contrôle (ONLY=lenteur).
        const wait = slow || window.__lenteur;
        if (wait) later(() => post(message, ...rest), wait);
        else post(message, ...rest);
      };
    }
  };
}

/** Attend que la base n'ait plus rien en cours, deux fois de suite sans nouvelle demande entre les deux. */
export async function databaseIdle(page) {
  const end = Date.now() + 30_000;
  let before = null;
  while (Date.now() < end) {
    const now = await page.evaluate(() => window.__base && { ...window.__base });
    if (!now) return; // page vide, ou sans l'appli
    if (!now.pending && before === now.sent) return;
    before = now.pending ? null : now.sent;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  throw new Error(`la base écrit toujours après 30 s (${page.url()})`);
}

/** Toutes les pages de ce navigateur attendent la base avant de changer d'adresse ou de se recharger. */
export function followDatabase(browser) {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...args) => {
    const context = await newContext(...args);
    await context.addInitScript(followWorker, SLOW);
    context.on('page', (page) => {
      if (CPU > 1) void context.newCDPSession(page).then((cdp) => cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })).catch(() => {});
      for (const move of ['goto', 'reload']) {
        const leave = page[move].bind(page);
        page[move] = async (...to) => {
          await databaseIdle(page);
          return leave(...to);
        };
      }
    });
    return context;
  };
  return browser;
}
