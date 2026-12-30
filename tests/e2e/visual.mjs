// Contrôle visuel de la version web (Contrôle béton).
// Lance : BASE=http://localhost:8081 node tests/e2e/visual.mjs (ONLY=fin,retex : ces parties ; MACHINE=2/4 : la 2e part sur 4)
// Sortie : rapport complet (jamais tronqué) + captures dans e2e-out/. Code de sortie 1 s'il reste une alerte.
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { followDatabase } from './base.mjs';
import { namesOf, recordCoverage } from './couverture.mjs';
import { runParts } from './lanceur.mjs';
import { OUT, setSink } from './outils.mjs';
import { issueLines, PARTS, selectParts, splitParts } from './parties.mjs';
import { annulerPass } from './parties/annuler.mjs';
import { bilanPass } from './parties/bilan.mjs';
import { blocNotesPass } from './parties/blocnotes.mjs';
import { monPlanPass } from './parties/monplan.mjs';
import { objectifsPass } from './parties/objectifs.mjs';
import { changerPass } from './parties/changer.mjs';
import { chargesPass } from './parties/charges.mjs';
import { checkInOubliePass } from './parties/checkin.mjs';
import { cielPass } from './parties/ciel.mjs';
import { clavierPass } from './parties/clavier.mjs';
import { sheetsPass, visualPass } from './parties/donnees.mjs';
import { enCoursPass } from './parties/encours.mjs';
import { pleineSeancePass } from './parties/pleineseance.mjs';
import { enRetardPass } from './parties/enretard.mjs';
import { etoilesPass } from './parties/etoiles.mjs';
import { exercicesPass } from './parties/exercices.mjs';
import { fichePass } from './parties/fiche.mjs';
import { finPass } from './parties/fin.mjs';
import { gardesPass } from './parties/gardes.mjs';
import { habitudesPass } from './parties/habitudes.mjs';
import { humeurPass } from './parties/humeur.mjs';
import { iconesPass } from './parties/icones.mjs';
import { aujourdhuiPass } from './parties/instants.mjs';
import { timedPass } from './parties/interactions.mjs';
import { journalPass } from './parties/journal.mjs';
import { lendemainPass } from './parties/lendemain.mjs';
import { librePass } from './parties/libre.mjs';
import { listePass } from './parties/liste.mjs';
import { lot5Pass } from './parties/lot5.mjs';
import { matinPass } from './parties/matin.mjs';
import { menuPass } from './parties/menu.mjs';
import { mesExercicesPass } from './parties/mesexercices.mjs';
import { mesSeancesPass } from './parties/messeances.mjs';
import { lenteurPass } from './parties/lenteur.mjs';
import { modelesPass } from './parties/modeles.mjs';
import { modifierPass } from './parties/modifier.mjs';
import { notesDuJourChecks } from './parties/notesdujour.mjs';
import { importerPass } from './parties/importer.mjs';
import { nouveauPass } from './parties/nouveau.mjs';
import { partagePass } from './parties/partage.mjs';
import { pratiquePass } from './parties/pratique.mjs';
import { preparerPass } from './parties/preparer.mjs';
import { programmePass } from './parties/programme.mjs';
import { rampePass } from './parties/rampe.mjs';
import { rattraperPass } from './parties/rattraper.mjs';
import { reglagePass } from './parties/reglage.mjs';
import { reglagesPass } from './parties/reglages.mjs';
import { reliefPass } from './parties/relief.mjs';
import { retexPass } from './parties/retex.mjs';
import { retourPass } from './parties/retour.mjs';
import { routinePass } from './parties/routine.mjs';
import { seanceFaitePass } from './parties/seancefaite.mjs';
import { seancesPass } from './parties/seances.mjs';
import { secoursPass } from './parties/secours.mjs';
import { selfTest } from './parties/selftest.mjs';
import { semainePass } from './parties/semaine.mjs';
import { semainesPass } from './parties/semaines.mjs';
import { sessionPass } from './parties/session.mjs';
import { sommeilPass } from './parties/sommeil.mjs';
import { sportPass } from './parties/sport.mjs';
import { suiviPass } from './parties/suivi.mjs';
import { tachesPass } from './parties/taches.mjs';
import { tourPass } from './parties/tour.mjs';
import { voltPass } from './parties/volt.mjs';
import { widgetPass } from './parties/widget.mjs';

// Navigateur en UTF-8 quelle que soit la machine : sans cela, Chrome remplace un nom de fichier accentué
// (« Prépa 10 km.xlsx ») par « download » et le contrôle de l'export donnerait une fausse alerte (vu au lot P2a).
let seen = new Map(); // fonctions exécutées par la partie en cours (COUVERTURE=1)
const launch = async () => {
  const browser = followDatabase(await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } }));
  seen = new Map();
  return process.env.COUVERTURE ? recordCoverage(browser, seen) : browser;
};

// Une fonction par partie (dossier tests/e2e/parties) ; l'ordre et les groupes sont dans tests/e2e/parties.mjs.
const RUN = {
  selftest: selfTest,
  tour: tourPass,
  'empty-feuilles': (browser) => sheetsPass(browser, 'empty'),
  'empty-petit': (browser) => visualPass(browser, 'empty', 'petit'),
  'empty-maquette': (browser) => visualPass(browser, 'empty', 'maquette'),
  'empty-telephone': (browser) => visualPass(browser, 'empty', 'telephone'),
  'empty-tablette': (browser) => visualPass(browser, 'empty', 'tablette'),
  'extreme-feuilles': (browser) => sheetsPass(browser, 'extreme'),
  'extreme-petit': (browser) => visualPass(browser, 'extreme', 'petit'),
  'extreme-maquette': (browser) => visualPass(browser, 'extreme', 'maquette'),
  'extreme-telephone': (browser) => visualPass(browser, 'extreme', 'telephone'),
  'extreme-tablette': (browser) => visualPass(browser, 'extreme', 'tablette'),
  lot5: lot5Pass,
  humeur: humeurPass,
  sport: sportPass,
  suivi: suiviPass,
  rampe: rampePass,
  sommeil: sommeilPass,
  semaine: semainePass,
  objectifs: objectifsPass,
  monplan: monPlanPass,
  etoiles: etoilesPass,
  partage: partagePass,
  liste: listePass,
  widget: widgetPass,
  'instants-maquette': (browser) => aujourdhuiPass(browser, 'maquette'),
  'instants-petit': (browser) => aujourdhuiPass(browser, 'petit'),
  ciel: cielPass,
  checkin: checkInOubliePass,
  habitudes: habitudesPass,
  clavier: clavierPass,
  journal: journalPass,
  lendemain: lendemainPass,
  menu: menuPass,
  taches: tachesPass,
  volt: voltPass,
  matin: matinPass,
  preparer: preparerPass,
  enretard: enRetardPass,
  routine: routinePass,
  modifier: modifierPass,
  session: sessionPass,
  seances: seancesPass,
  programme: programmePass,
  reglage: reglagePass,
  nouveau: nouveauPass,
  importer: importerPass,
  rattraper: rattraperPass,
  bilan: bilanPass,
  relief: reliefPass,
  encours: enCoursPass,
  pleineseance: pleineSeancePass,
  seancefaite: seanceFaitePass,
  changer: changerPass,
  charges: chargesPass,
  retex: retexPass,
  fin: finPass,
  annuler: annulerPass,
  gardes: gardesPass,
  reglages: reglagesPass,
  icones: iconesPass,
  secours: secoursPass,
  fiche: fichePass,
  retour: retourPass,
  pratique: pratiquePass,
  exercices: exercicesPass,
  mesexercices: mesExercicesPass,
  messeances: mesSeancesPass,
  modeles: modelesPass,
  semaines: semainesPass,
  libre: librePass,
  blocnotes: blocNotesPass,
  notesdujour: notesDuJourChecks,
  lenteur: lenteurPass,
  timed: (browser) => timedPass(browser, false),
  slow: (browser) => timedPass(browser, true),
};
const names = PARTS.map(([name]) => name);
if (names.join() !== Object.keys(RUN).join()) throw new Error('Les parties de visual.mjs et de parties.mjs ne sont pas les mêmes');

const [machine, machines] = (process.env.MACHINE ?? '1/1').split('/').map(Number);
const seconds = JSON.parse(readFileSync(new URL('./durees.json', import.meta.url), 'utf8'));
const mine = splitParts(selectParts(process.env.ONLY), machines, seconds)[machine - 1];
const coverage = {};
const { parts, issues } = await runParts(
  mine.map((name) => ({
    name,
    run: (browser, rep) => {
      setSink(rep);
      return RUN[name](browser);
    },
  })),
  {
    launch,
    out: OUT,
    onEnd: (r) => {
      const last = r.parts.at(-1);
      if (process.env.COUVERTURE) {
        coverage[last.name] = namesOf(seen);
        writeFileSync(`${OUT}/couverture.json`, JSON.stringify(coverage));
      }
      console.log(`${last.name} : ${last.seconds} s, ${last.alerts} alerte(s)`);
      writeFileSync(`${OUT}/resultat.json`, JSON.stringify({ machine: String(machine), ...r }, null, 2));
    },
  },
);

const lines = issueLines(issues);
writeFileSync(`${OUT}/rapport.md`, `# Contrôle visuel\n\n${parts.length} partie(s), ${issues.length} alerte(s)\n\n${lines.join('\n')}\n`);
console.log(`${issues.length} alerte(s)`);
for (const l of lines) console.log(l); // rapport complet, jamais tronqué
process.exit(issues.length ? 1 : 0);
