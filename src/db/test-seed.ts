import type { SQLiteDatabase } from 'expo-sqlite';

import { addDays, CHECKIN_STEP, defaultPlanStart, defaultTiles, fromKey, habitStep, mondayOf, monthEnd, morningChecklist, parseProgram, practiceStep, PREPARE_DONE_KEY, range, routineSnapshot, serializeRoutine, sessionStep, toKey, type BlockKind, type DayKey, type Mood, type RoutineStep } from '@/logic';

import {
  addGoalAmount,
  addGoalStep,
  addFailCause,
  addHabit,
  archiveHabit,
  addMeasures,
  addMeasureType,
  addNote,
  addNotepadNote,
  updateNotepadNote,
  addRule,
  addSlot,
  ensureOccurrences,
  importPlan,
  saveJournal,
  saveSlotNote,
  saveMorning,
  saveProgram,
  saveReview,
  saveRoutineDay,
  saveSleep,
  setDaysOff,
  setHabitChecked,
  setFailCause,
  setHabitState,
  setSessionState,
  setWorkoutNote,
  setWorkoutRpe,
  settleCause,
  setPlanValidated,
  setRetex,
  setRoutineStepDone,
  stopRule,
  saveGoal,
  setGoalStepDone,
  setSlotDone,
  startWorkout,
  finishWorkout,
  skipSlot,
  type MeasureInput,
  savePlanSession,
  saveProgramForSlot,
  updateSlotBlock,
} from './actions';
import { BACKUP_TABLES } from './backup';
import { addWeekTask } from './week';
import { DEFAULT_CAUSES } from './schema';
import { KeyLostError } from './rescue';
import { loadData } from './repo';
import { saveSettings } from './settings';

let failed = false;
/** Contrôle visuel : `?panne=cle` ou `fichier` : la base ne s'ouvre jamais ; `?panne=passagere` s'ouvre au deuxième essai. */
export function failForTests(kind: string) {
  if (kind === 'passagere' && failed) return;
  failed = true;
  if (kind === 'cle') throw new KeyLostError();
  throw new Error(kind === 'fichier' ? 'file is not a database' : 'panne simulée');
}

/**
 * Données de test pour le contrôle visuel (Contrôle béton), version web uniquement :
 * ouvrir l'appli avec `?seed=extreme` (textes très longs, beaucoup d'éléments)
 * ou `?seed=empty` (base vide), ou `?seed=annees` (3 ans de données ordinaires, pour mesurer la fluidité).
 * `?seed=humeur` : jours difficiles choisis, pour les points communs de l'écran Humeur (lot 31).
 * `?seed=etoiles` : 32 soirs dont deux oubliés et une note sans humeur, pour le ciel du Journal (lot 50).
 * `?seed=sport` : un exercice par sorte de progression, pour l'écran Sport (lot 32).
 * `?seed=habitudes` : habitudes en hausse, stable, en baisse et toute récente, pour l'écran Habitudes (lot 34).
 * `?seed=sans-routine` : les données extrêmes, sans routine du matin (le check-in est alors une activité du Matin).
 * `?seed=routine` : routine du matin en quatre étapes, blocs en double, 12 matins passés (lot 44a) ; `?seed=routine-tenue` : tous tenus.
 * `?seed=sommeil` : nuits courtes et normales, réveils et séances choisis, pour l'écran Sommeil et « Séances, nuits et énergie » (lot 35).
 * `?seed=semaine` : la semaine de la maquette, à ouvrir un vendredi (lot 47).
 * `?seed=objectifs` : le ciel de la maquette, sept objectifs de Sport, Travail et Finances (lot 62a) ; `?seed=objectifs-3` : trois de Sport ;
 * `?seed=objectifs-atteints` : tous atteints ; `?seed=objectifs-dates` : une date passée et un objectif jamais avancé ;
 * `?seed=objectifs-sante` : un poids qui baisse, un poids atteint, un tour de bras qui monte ; `?seed=objectifs-cinq` : les cinq composantes (lot 62b bis) ;
 * `?seed=objectifs-rythme` : chaque phrase du rythme et du mois, à temps, trop lent, absent, tout neuf, en retard, en avance (lot 62d1) ;
 * `?seed=objectifs-plan` : un objectif par question de « Ton plan », et trois séances à venir sans dips (lot 62e1).
 * `?seed=objectifs-habitude` : cinq habitudes, dont une qui mène à 12 livres, tenue, et une à 20, en retard ; un chiffre sans habitude (lot 62e2).
 * `?seed=objectifs-courbe` : les courbes de la maquette 62d, quatre « Dips » et trois « Épargne », plus trois semaines, trois ans et un but atteint avant la date (lot 62d2).
 * `?seed=programme` : programme de 4 semaines en 3e semaine, échecs avec et sans cause (lot 48a) ; `?seed=programme-long` : 12 semaines.
 * `?seed=programme-sept` : le même, avec sept exercices dans Push A, le premier au nom long (lot 61).
 * `?seed=programme-regle` : le même, avec deux séances un samedi, une Pull A réglée à part et une variante « Pull A · S4 » (lot 57a).
 * `?seed=programme-fini` : le même, fini samedi dernier, avec progrès, baisse et exercice fait une fois ; `?seed=programme-dernier` : en dernière semaine (à ouvrir un samedi, la dernière séance est à faire) (lot 48c).
 * `?seed=seances-libres` : 13 séances en 30 jours, sans programme (lot 48b) ; `?seed=seances-prevue` : avec une séance prévue aujourd'hui.
 * `?seed=preparer` : celles de `matin`, seules où « Prépare ta journée » n'est pas déjà fait aujourd'hui (lot 54a) ; ailleurs, le ciel propose l'activité suivante.
 * `?seed=en-retard` : `retards`, plus une quatrième tâche en retard, « Ranger le garage » reportée 3 fois et l'assurance 2 fois ; « Prépare ta journée » est proposé (lot 54b).
 * `?seed=retards` : trois tâches en retard, trois qui ne le sont pas, et « Payer la cantine » ratée hier à 18:00, que l'appli copie en s'ouvrant (lot 53).
 * Sans paramètre, rien ne se passe.
 * N'est jamais appelé dans l'appli installée sur le téléphone.
 */
export async function seedForTests(db: SQLiteDatabase, kind: string) {
  await fillForTests(db, kind === 'preparer' ? 'matin' : kind === 'en-retard' ? 'retards' : kind);
  if (kind === 'en-retard') await seedPostponed(db);
  if (kind !== 'preparer' && kind !== 'en-retard') await saveSettings(db, { [PREPARE_DONE_KEY]: toKey(new Date()) });
}

async function fillForTests(db: SQLiteDatabase, kind: string) {
  for (const t of BACKUP_TABLES) {
    const exists = await db.getFirstAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", t);
    if (exists) await db.runAsync(`DELETE FROM ${t}`);
  }
  // Catégories de départ, comme après la migration v11 (une base neuve les a).
  await db.runAsync(`INSERT INTO categories (id, name, color, position) VALUES
    ('cat-travail', 'Travail', '#4F8EF7', 0), ('cat-sport', 'Sport', '#3DDC84', 1), ('cat-perso', 'Perso', '#B57BFF', 2), ('cat-tssr', 'TSSR', '#FF8A3D', 3)`);
  await db.execAsync(DEFAULT_CAUSES);
  if (kind === 'annees') return seedYears(db);
  if (kind === 'humeur') return seedHumeur(db);
  if (kind === 'etoiles') return seedEtoiles(db);
  if (kind === 'sport') return seedSport(db);
  if (kind === 'habitudes') return seedHabitudes(db);
  if (kind === 'cinq') return seedCinq(db);
  if (kind === 'rampe') return seedRampe(db);
  if (kind === 'sommeil') return seedSommeil(db);
  if (kind === 'semaine') return seedSemaine(db);
  if (kind === 'semaine-chargee') return seedSemaineChargee(db);
  if (kind === 'semaine-ratee') return seedSemaineRatee(db);
  if (kind.startsWith('objectifs')) return seedObjectifs(db, kind.slice('objectifs-'.length));
  if (kind === 'matin') return seedMatin(db);
  if (kind === 'retards') return seedRetards(db);
  if (kind === 'seances-libres' || kind === 'seances-prevue') return seedFreeSessions(db, kind === 'seances-prevue');
  if (kind === 'programme-regle') return seedReglages(db);
  if (kind === 'programme-fait') return seedProgramme(db, 4, 2, false, true);
  if (kind === 'programme-machines-fait') return seedProgramme(db, 4, 2, false, true, false, true);
  if (kind === 'programme-machines') return seedProgramme(db, 4, 2, false, false, false, true);
  if (kind === 'programme-sept') return seedProgramme(db, 4, 2, false, false, true);
  if (kind === 'programme' || kind === 'programme-long') return seedProgramme(db, kind === 'programme-long' ? 12 : 4);
  if (kind === 'programme-fini' || kind === 'programme-dernier') return seedProgramme(db, 4, kind === 'programme-fini' ? 4 : 3, true);
  if (kind === 'routine' || kind === 'routine-tenue') return seedRoutine(db, kind === 'routine-tenue');
  if (kind !== 'extreme' && kind !== 'sans-routine') return;

  const today = toKey(new Date());
  const long = 'Une journée vraiment très longue avec beaucoup de choses à raconter, ';
  const word = 'Anticonstitutionnellementpasdutoutraisonnable';

  const names = [word, 'Lecture 20 pages', 'Training', 'Coding', 'Méditation du matin avec respiration carrée et étirements longs'];
  for (let i = 0; i < 18; i++) await addHabit(db, names[i] ?? `Habitude numéro ${i + 1} au nom assez long`, 7);
  let data = await loadData(db);
  const habits = data.habits;

  // Un an d'historique : journal, matin, nuits, habitudes cochées un jour sur deux (séries cassées comprises).
  for (let i = 1; i <= 365; i++) {
    const k = addDays(today, -i);
    const mood = (i % 5) as Mood;
    await saveJournal(db, k, { mood, energy: ((i + 2) % 5) as Mood, text: `${long.repeat(i % 7 === 0 ? 30 : 2)} #travail #${i % 3 ? 'stress' : 'calme'} ${i % 11 === 0 ? word : ''}` });
    await saveMorning(db, k, {
      mood: ((i + 1) % 5) as Mood,
      energy: 2,
      note: i % 2 ? `Finir le dossier #fatigue ${i % 7 === 0 ? long.repeat(8) : ''}` : '',
      answers: { obstacle: i % 3 ? `Les réunions ${i % 7 === 0 ? long.repeat(10) + word : ''}` : '', gratitude: i % 4 ? 'Le café du matin' : word, ancienne: 'Réponse à une question supprimée' },
      // Tenue, en partie, non tour à tour (un jour sur deux), pour faire apparaître tous les textes de l'analyse.
      priorityKept: i % 2 ? ([2, 1, 0][((i - 1) / 2) % 3] as 0 | 1 | 2) : null,
    });
    // Jour difficile sans nuit notée (i = 15) : « Nuit non notée, aucune séance sautée » dans l'Analyse.
    if (i !== 15) await saveSleep(db, { date: k, bed: '23:15', wake: i % 4 ? '07:00' : '05:10', quality: (i % 5) as Mood, awakenings: i % 4 });
    if (i > 2) for (const h of habits.slice(0, 6)) if ((i + h.name.length) % 2) await setHabitChecked(db, k, h.id, true);
    if (i < 15) for (let n = 0; n < 6; n++) await addNote(db, k, `${String(8 + n).padStart(2, '0')}:00`, `Note ${n} ${long} #tag${n}`);
  }

  // Aujourd'hui : beaucoup de créneaux, titres longs, notes longues.
  data = await loadData(db);
  for (let i = 0; i < 14; i++) {
    const h = String(6 + i).padStart(2, '0');
    // Un type et un rappel sur certains créneaux : détail « Séance · rappel 1 h avant » dans le planning.
    const block = i % 5 === 2 ? { kind: 'seance' as const, reminderMin: 60 } : i % 5 === 4 ? { kind: 'rdv' as const, reminderMin: 10 } : {};
    // Catégories tour à tour (dont une au nom très long, archivée ensuite : sa couleur reste affichée).
    const categoryId = [null, 'cat-travail', 'cat-sport', 'cat-perso', 'cat-tssr', 'cat-long'][i % 6];
    await addSlot(db, { date: today, start: `${h}:00`, end: `${h}:45`, title: i === 3 ? word : `Créneau ${i + 1} ${i % 2 ? 'avec un titre vraiment très long pour voir' : ''}`, habitId: i === 1 ? habits[1].id : null, categoryId, ...block }, data);
  }
  await addRule(db, { title: `Règle ${word}`, start: '21:00', end: '22:00', habitId: null, type: 'weekdays', days: [], from: addDays(today, -30) });

  await db.runAsync("INSERT INTO categories (id, name, color, position, archived) VALUES ('cat-long', ?, '#FF5C8A', 4, 1)", `Catégorie ${word}`);

  // Blocs « dans la journée » (sans heure), de chaque type, avec ou sans rappel.
  const kinds: BlockKind[] = ['tache', 'seance', 'rdv', 'tache', 'tache'];
  for (let i = 0; i < kinds.length; i++) {
    const id = await addSlot(db, { date: today, start: '', end: '', habitId: null, untimed: true, kind: kinds[i], reminderMin: i % 2 ? 30 : null, title: i === 0 ? word : `Sans heure ${kinds[i]} ${i % 2 ? long : ''}` }, data);
    // Description cherchée par le contrôle visuel (libellé « Journée » dans la recherche).
    if (kinds[i] === 'rdv') await saveSlotNote(db, id, 'Clé à refaire chez le serrurier');
    // Tâches en retard (lot 53) : 12 jours sur un titre d'un seul mot très long, 4 jours sur une autre.
    if (i === 0 || i === 4) await db.runAsync('UPDATE slots SET carried = ? WHERE id = ?', i ? 4 : 12, id);
  }
  // Règles liées au travail (dont une sans heure) ; jours off passés, vacances à venir.
  await addRule(db, { title: 'Travail au bureau', start: '09:00', end: '17:00', habitId: null, type: 'weekdays', days: [], from: addDays(today, -60), work: true, kind: 'tache', reminderMin: 15 });
  await addRule(db, { title: `Révision TSSR ${long}`, start: '', end: '', untimed: true, habitId: null, type: 'daily', days: [], from: addDays(today, -60), work: true, kind: 'tache', categoryId: 'cat-tssr', reminderMin: 60 });
  await setDaysOff(db, [addDays(today, -3), addDays(today, -10)], 'off');
  await setDaysOff(db, range(addDays(today, 5), addDays(today, 18)), 'vacances');
  for (let n = 0; n < 12; n++) await addNote(db, today, `${String(8 + n).padStart(2, '0')}:1${n % 10}`, n === 0 ? word : `${long.repeat(3)} #tag${n}`);
  // Lot 23 : bloc-notes. Épinglées et récentes, liste de courses (cochées en fin, barrées), note sans titre, titre et
  // mot très longs, étiquette avec tiret et accent, note d'aujourd'hui (heure) et d'une autre année (date avec année).
  const at = (days: number, h: number) => new Date(fromKey(addDays(today, -days)).getTime() + h * 3600_000);
  // Créée avant-hier, modifiée aujourd'hui (« modifiée à 09:30 », et dans « Notes du jour »).
  const courses = await addNotepadNote(db, { title: 'Courses', icon: 'panier', pinned: true, body: '[ ] Lait\n[ ] Pain complet\n[ ] Œufs\n[ ] Café moulu\n[ ] Pommes\n[x] Riz\n[x] Huile d’olive' }, at(2, 9));
  await updateNotepadNote(db, courses, { title: 'Courses' }, at(0, 9.5));
  await addNotepadNote(db, { title: `Idées ${word}`, icon: 'idee', pinned: true, body: `${long.repeat(4)}\n#mal-de-tête #Été` }, at(3, 20));
  await addNotepadNote(db, { title: '', body: 'Appeler le garagiste pour le contrôle technique' }, at(1, 18));
  // Modifiée un autre jour que sa création : « modifiée le … ».
  const draft = await addNotepadNote(db, { title: 'Brouillon de lettre', body: `Madame, Monsieur,\n\n${long.repeat(12)}\n\nCordialement` }, at(6, 11));
  await updateNotepadNote(db, draft, { title: 'Brouillon de lettre' }, at(1, 22));
  await addNotepadNote(db, { title: 'Valise vacances', icon: 'voyage', body: 'Penser à tout\n[ ] Passeport\n[x] Chargeur\n[ ] Crème solaire' }, at(12, 8));
  await addNotepadNote(db, { title: 'Mémo', body: word }, at(40, 14));
  await addNotepadNote(db, { title: 'Liste finie', body: '[x] Tout\n[x] Est\n[x] Fait' }, at(400, 10));
  // Sans titre et toute cochée (« Tout est coché (2) ») ; vide (« Note vide », restée après un arrêt de l'appli).
  await addNotepadNote(db, { title: '', body: '[x] Ampoules\n[x] Piles' }, at(50, 9));
  await addNotepadNote(db, { title: '', body: '' }, at(60, 9));
  await setHabitChecked(db, today, habits[2].id, true);
  // Lot 45a1, journal du soir (les 8 premières habitudes sont dans la routine) : une habitude faite avec l'appli
  // (« faite à 07:10 ») et deux échecs.
  await setHabitChecked(db, today, habits[8].id, true);
  await db.runAsync("UPDATE habit_checks SET at = '07:10' WHERE habit_id = ? AND date = ?", habits[8].id, today);
  for (const h of habits.slice(9, 11)) await setHabitState(db, today, h.id, 'echec');
  await setHabitState(db, addDays(today, -1), habits[9].id, 'echec'); // lot 45b1 : la note d'hier, très longue, est rappelée au check-in
  // Lot 45a2 : pour le premier échec, une cause de 24 lettres sans espace et une cause réglée depuis.
  await addFailCause(db, today, habits[9].id, word);
  await setFailCause(db, today, habits[9].id, 'cause-flemme', true);
  await settleCause(db, 'cause-flemme', today);
  await setPlanValidated(db, addDays(today, -1), true);
  await saveMorning(db, today, {
    mood: 3,
    energy: 3,
    note: `${word} ${long.repeat(6)}#travail`,
    // Humeur du matin et priorité écrite : anciennes saisies (avant déc. 2026), affichées en lecture.
    // « gratitude » (question retirée) et « ancienne » (question supprimée) : réponses d'avant, en lecture.
    answers: { wake: `Groggy, ${long}#fatigue #Mal-de-tête`, obstacle: long.repeat(12), 'obstacle.parade': word, gratitude: word, q4: long.repeat(3), q5: 'Court', ancienne: 'Réponse à une question supprimée' },
  });

  // Objectifs aux titres et aux nombres les plus longs, dans les quatre composantes, sept dans Sport.
  const goal = (title: string, area: string, more: Partial<GoalSeed> = {}) => saveGoal(db, { ...GOAL_SEED, title, area, ...more }, addDays(today, -100));
  for (const title of [`Record ${word}`, 'Objectif au titre très très long, qui ne tient pas sur une ligne', 'Dix kilomètres sous la pluie', 'Tenir', 'Nager', 'Grimper', 'Courir']) await goal(title.slice(0, 60), 'Sport', { target: 99_999_999, unit: 'mètres nagés' });
  const money = await goal(`Épargne ${word}`, 'Finances', { target: 1_000_000, unit: '€', due: addDays(today, 400) });
  await addGoalAmount(db, money, addDays(today, -90), 1);
  await addGoalAmount(db, money, addDays(today, -1), 999_998.99);
  const steps = await goal(`Étapes ${word}`, 'Travail', { due: addDays(today, 30) });
  for (const title of [word, long, 'Court']) await addGoalStep(db, steps, title);
  await goal('Pas encore découpé', 'Perso');
  await goal(`Poids ${word}`, 'Santé', { target: 75, start: 182.55, unit: 'kg' });
  await saveReview(db, mondayOf(addDays(today, -7)), { good: long.repeat(4), hard: word, change: long });

  // Mesures : un type de chaque genre (dont un archivé et un au nom très long), 60 jours d'historique.
  const types = [
    await addMeasureType(db, { name: 'Pompes', unit: 'répétitions', kind: 'nombre' }),
    await addMeasureType(db, { name: 'Course', unit: 'km', kind: 'nombre' }),
    await addMeasureType(db, { name: 'Méditation', unit: '', kind: 'duree' }),
    await addMeasureType(db, { name: 'Fatigue', unit: '/10', kind: 'echelle' }),
    await addMeasureType(db, { name: `Mesure ${word}`, unit: `unité ${word}`, kind: 'nombre' }),
  ];
  const archived = await addMeasureType(db, { name: 'Ancienne mesure', unit: 'kg', kind: 'nombre' });
  await db.runAsync('UPDATE measure_types SET archived = 1 WHERE id = ?', archived);
  const list: MeasureInput[] = [];
  for (let i = 0; i < 60; i++) {
    const k = addDays(today, -i);
    list.push({ date: k, typeId: types[i % 4], value: [25, 7.5, 900, 6][i % 4] + (i % 3), time: '07:30' });
    if (i % 5 === 0) list.push({ date: k, typeId: types[4], value: 1234567.89, time: '19:00' }, { date: k, typeId: archived, value: 72.4, time: '08:00' });
  }
  const slotToday = (await loadData(db)).slots[today]?.find((s) => s.kind === 'seance');
  for (let n = 0; n < 8; n++) list.push({ date: today, typeId: types[n % 4], value: n * 3, time: `${String(10 + n).padStart(2, '0')}:00`, slotId: slotToday?.id ?? null });
  await addMeasures(db, list);

  // Programmes de séance : un normal, un extrême (nom très long, 20 séries, repos nul) ; deux blocs Séance liés,
  // ouverts par le contrôle visuel (écran Séance : série, repos, durée, fin).
  const upper = await saveProgram(db, {
    name: 'Haut du corps',
    exercises: [
      { name: 'Pompes', kind: 'reps', sets: 4, target: 15, restSec: 90 },
      { name: 'Gainage', kind: 'duree', sets: 3, target: 45, restSec: 45 },
      { name: 'Tractions', kind: 'reps', sets: 3, target: 8, restSec: 120 },
    ],
  });
  const extreme = await saveProgram(db, {
    name: `Programme ${word}`,
    exercises: [
      { name: `Exercice ${word}`, kind: 'reps', sets: 20, target: 9999, restSec: 0 },
      { name: 'Planche', kind: 'duree', sets: 1, target: 5400, restSec: 0 },
    ],
  });
  // Lot 58c : un retex de 90 caractères, sans un espace où couper son grand mot.
  await setRetex(db, (await loadData(db)).measureTypes.find((t) => t.name.startsWith('Exercice '))!.id, `Coudes serrés, pause en bas, ${word}${word}${word}`);
  // Lot 4 : un modèle dans les autres modes (charge et note, distance, intervalles courts pour le contrôle).
  const mixed = await saveProgram(db, {
    name: 'Course et force',
    exercises: [
      { name: 'Squat', kind: 'reps', sets: 2, target: 8, restSec: 60, load: 60, note: 'Dos droit' },
      { name: 'Footing', kind: 'distance', sets: 1, target: 5000, restSec: 0 },
      {
        name: 'Fractionné',
        kind: 'intervalles',
        sets: 1,
        target: 1,
        restSec: 0,
        intervals: { warmupSec: 60, groups: [{ repeat: 2, steps: [{ name: 'Effort', sec: 20 }, { name: 'Récup', sec: 10 }] }], cooldownSec: 30, sound: 'bip' },
      },
    ],
  });
  // Lot 15c : doublons d'exercices comme les imports d'avant en ont laissé (écran Exercices, « Doublons possibles ») :
  // noms proches (Face pull / Face pull poulie), même nom écrit autrement (Pull ups / Pull-ups, créé à l'ancienne,
  // sans la reprise par clé), traduction à fusionner à la main (Tirage vertical / Vertical Pull).
  const reps = (name: string) => ({ name, kind: 'reps' as const, sets: 3, target: 10, restSec: 60 });
  await saveProgram(db, { name: 'Pull importé', exercises: ['Pull ups', 'Face pull', 'Tirage vertical'].map(reps) });
  const pullBis = await saveProgram(db, { name: 'Pull importé bis', exercises: ['Pull ups', 'Face pull poulie', 'Vertical Pull'].map(reps) });
  await db.runAsync("INSERT INTO measure_types (id, name, unit, kind) VALUES ('mt-pull-ups', 'Pull-ups', 'répétitions', 'nombre')");
  await db.runAsync("UPDATE program_exercises SET measure_type_id = 'mt-pull-ups', name = 'Pull-ups' WHERE program_id = ? AND position = 0", pullBis);
  // Lot 31b : fusion d'avant ce lot, sans trace : pas de « Annuler la fusion », mais le nom tapé dans un modèle prévient.
  await db.runAsync("INSERT INTO measure_types (id, name, unit, kind, archived, merged_into) SELECT 'mt-lat', 'Lat pull-down', 'répétitions', 'nombre', 1, id FROM measure_types WHERE name = 'Tirage vertical'");
  // Lot 5 : séances passées (une tous les 3 jours sur 60 jours), squat de plus en plus lourd : ligne Sport de la
  // Semaine, carte Sport de l'Analyse (progression, semaines, énergie du lendemain), pastille « Avec sport » du Journal.
  data = await loadData(db);
  const squat = data.programs.find((p) => p.id === mixed)?.exercises.find((e) => e.name === 'Squat')?.measureTypeId;
  const sets: MeasureInput[] = [];
  for (let i = 2; i <= 60; i += 3) {
    const k = addDays(today, -i);
    const sid = await addSlot(db, { date: k, start: '18:00', end: '18:45', habitId: null, kind: 'seance', title: 'Séance course et force', programId: mixed }, data);
    const t0 = fromKey(k).getTime() + 18 * 3600_000;
    await startWorkout(db, { id: sid, date: k, programId: mixed }, t0);
    await finishWorkout(db, sid, t0 + (40 + (i % 4) * 5) * 60_000);
    if (squat) sets.push({ date: k, typeId: squat, value: 8, time: '18:10', slotId: sid, load: 70 - Math.floor(i / 6) * 2.5 });
  }
  await addMeasures(db, sets);
  // Séances prévues non faites : jour difficile (i = 11) et sa veille (« séance sautée ce jour / la veille »).
  for (const i of [11, 12]) await addSlot(db, { date: addDays(today, -i), start: '07:00', end: '07:30', habitId: null, kind: 'seance', title: 'Séance sautée' }, data);
  data = await loadData(db);
  await addSlot(db, { date: today, start: '', end: '', untimed: true, habitId: null, kind: 'seance', title: 'Séance haut du corps', programId: upper }, data);
  await addSlot(db, { date: today, start: '', end: '', untimed: true, habitId: null, kind: 'seance', title: 'Séance extrême', programId: extreme }, data);
  await addSlot(db, { date: today, start: '', end: '', untimed: true, habitId: null, kind: 'seance', title: 'Séance course et force', programId: mixed }, data);
  // Programme importé, à partir de lundi prochain (rien aujourd'hui) : listé dans Réglages, avec « Retirer ce programme ».
  const plan = parseProgram(
    JSON.stringify({
      version: 1,
      nom: `Programme importé ${word}`,
      semaines: 2,
      modeles: [
        { id: 'a', nom: 'Séance A importée', exercices: [{ nom: 'Fentes', mode: 'reps', series: 3, reps: 10, repos: 60 }] },
        // Double deload du modèle A (P3a) : archivé dès l'import, jamais listé dans Modèles.
        { id: 'ad', nom: 'Séance A importée – Déload', exercices: [{ nom: 'Fentes', mode: 'reps', series: 2, reps: 8, repos: 60 }] },
        // Modèle deload sans version normale : gardé ; bouton Normal / Deload du choix d'un modèle (lot 15b).
        { id: 'sl', nom: 'Semaine légère – Déload', exercices: [{ nom: 'Fentes', mode: 'reps', series: 2, reps: 8, repos: 60 }] },
      ],
      seances: [
        { semaine: 1, jour: 'lundi', modele: 'a', heure: '18:30' },
        // P2b : séance déjà cochée (gardée au réimport d'un tableau : « 1 séance du tableau ignorée »).
        { semaine: 1, jour: 'mardi', modele: 'a' },
        { semaine: 2, jour: 'jeudi', modele: 'a' },
      ],
    }),
  );
  if (plan.ok) {
    const start = defaultPlanStart(addDays(today, 1));
    const planId = await importPlan(db, plan.program, start);
    await db.runAsync('UPDATE slots SET done = 1 WHERE plan_id = ? AND date = ?', planId, addDays(start, 1));
  }

  // Bloc répété avec des mesures à noter (résumé « à noter : km · répétitions » dans sa feuille),
  // et bloc répété retiré « juste aujourd'hui » : il ne doit jamais apparaître aujourd'hui.
  await addRule(db, { title: 'Séance du soir', start: '22:15', end: '23:00', habitId: null, type: 'daily', days: [], from: addDays(today, -7), kind: 'seance', reminderMin: 30, measureIds: [types[1], types[0]], programId: upper, categoryId: 'cat-sport', note: 'Gourde et serviette' });
  const skipped = await addRule(db, { title: 'Bloc retiré juste aujourd’hui', start: '12:30', end: '13:00', habitId: null, type: 'daily', days: [], from: addDays(today, -7) });
  data = await loadData(db);
  await ensureOccurrences(db, data, today);
  const occ = (await loadData(db)).slots[today]?.find((s) => s.ruleId === skipped);
  if (occ) await skipSlot(db, occ);
  // Onglet Séances (S1) : lundi de la semaine entièrement fait (pastille pleine, carte « FAITE » avec le détail
  // des séries), les autres jours passés manqués (cercle rouge, « Manquée », « Faire maintenant »).
  const monday = mondayOf(today);
  if (monday < today) {
    await ensureOccurrences(db, await loadData(db), monday);
    for (const s of (await loadData(db)).slots[monday] ?? []) if (s.kind === 'seance' && !s.done) await setSlotDone(db, s, true);
  }
  // Tuiles « Lancer » (S3) : une habitude au nom d'une tuile, proposée dans son panneau (« Lier à l'habitude »).
  await addHabit(db, 'Méditation', 7);

  // Widgets (lot 6) : identifiants fixes visés par le contrôle visuel pour ouvrir un bloc comme le fait un widget
  // (?w=1&day=…&block=…) : un bloc enregistré aujourd'hui, et une répétition qui commence demain (pas encore créée).
  await db.runAsync("UPDATE slots SET id = 'bloc-widget' WHERE date = ? AND start_time = '06:00' AND rule_id IS NULL", today);
  const widgetRule = await addRule(db, { title: 'Bloc ouvert par le widget', start: '07:15', end: '07:45', habitId: null, type: 'daily', days: [], from: addDays(today, 1), categoryId: 'cat-perso' });
  await db.runAsync("UPDATE recurring_rules SET id = 'regle-widget' WHERE id = ?", widgetRule);
  // Lot 18 : blocs avec pratique, à partir de demain (Aujourd'hui reste tel que les autres contrôles l'attendent) :
  // « Méditation guidée » 07:00 tous les jours (Méditation 10 min) ; « Souffle du soir » dont le préréglage a été
  // supprimé (il prend le préréglage par défaut de la tuile Fractionné).
  await addRule(db, { title: 'Méditation guidée', start: '07:00', end: '07:10', habitId: null, type: 'daily', days: [], from: addDays(today, 1), kind: 'tache', practice: 'meditation:med-10' });
  await addSlot(db, { date: addDays(today, 1), start: '21:00', end: '21:10', habitId: null, title: 'Souffle du soir', practice: 'fractionne:preregle-supprime' }, await loadData(db));

  await saveSettings(db, {
    // Dernière sauvegarde : sa date s'affiche sur la ligne « Sauvegarde » de Réglages (base vide : « Jamais »).
    last_backup: `${addDays(today, -2)}T18:00:00`,
    morning_enabled: '1',
    morning_time: '08:00',
    morning_sticky: '1',
    // L'étape « Méditation du matin… » a un minuteur de 10 min : Volt ouvre l'écran Méditation.
    // L'étape « Habitude numéro 6… » a le préréglage Stretching : « Go » ouvre l'écran Intervalles.
    morning_steps: JSON.stringify({ steps: ['sleep', 'plan', 'journal'], habits: kind === 'sans-routine' ? [] : habits.slice(0, 8).map((h) => h.id), durations: { [habits[4].id]: 10 }, sequences: { [habits[5].id]: 'stretching' } }),
    reminder_enabled: '1',
    // Anciens libellés de départ : mis à jour à la lecture (« dérailler », « motive »).
    morning_questions: JSON.stringify([
      { id: 'obstacle', label: 'Ce qui pourrait me freiner' },
      { id: 'gratitude', label: 'Une chose pour laquelle je suis reconnaissant' },
      { id: 'q4', label: `Question ajoutée au libellé très long pour voir comment il passe à la ligne ${word}` },
      { id: 'q5', label: word },
      { id: 'q6', label: 'Comment je veux me sentir ce soir' },
    ]),
  });
}

/**
 * `?seed=humeur` (lot 31) : 4 jours difficiles sur 30 jours (3 nuits courtes sur 3 notées, #mal-de-tête 3 fois dont
 * une la veille, séance sautée 2 fois), puis 12 autres sans rien en commun sur 90 jours.
 */
async function seedHumeur(db: SQLiteDatabase) {
  const today = toKey(new Date());
  const day = (i: number) => addDays(today, -i);
  const evening = (i: number, mood: Mood, text: string) => saveJournal(db, day(i), { mood, energy: 2, text });
  await evening(2, 0, 'Réunion interminable, puis dispute au téléphone. #Mal-de-tête');
  await evening(3, 3, 'Bonne journée.');
  await evening(6, 1, 'Rien avancé de la journée.\n\nJe me suis couché trop tard hier, et la séance de ce matin a encore sauté : à refaire autrement la semaine prochaine.');
  await evening(7, 2, '#mal-de-tête');
  await evening(10, 1, '#mal-de-tête #été');
  await evening(14, 0, '');
  for (const [i, wake] of [[2, '05:00'], [6, '05:30'], [14, '05:59'], [3, '07:30']] as const) await saveSleep(db, { date: day(i), bed: '00:00', wake, quality: 2, awakenings: 0 });
  const data = await loadData(db);
  for (const i of [2, 7]) await addSlot(db, { date: day(i), start: '07:00', end: '07:30', habitId: null, kind: 'seance', title: 'Séance sautée' }, data);
  for (let i = 40; i < 88; i += 4) {
    await evening(i, 1, 'Journée sans relief.');
    await saveSleep(db, { date: day(i), bed: '23:00', wake: '07:00', quality: 2, awakenings: 0 });
  }
}

/** Nombre pseudo-aléatoire répétable (mêmes données à chaque mesure). */
/**
 * `?seed=etoiles` (lot 50) : soirs de 32 jours, les humeurs de la maquette. Pas écrits : il y a 5 et 11 jours ; une note
 * sans humeur il y a 3 jours, une humeur sans note il y a 4 jours ; habitudes notées hier (2 sur 3) et avant-hier (0 sur 3).
 */
async function seedEtoiles(db: SQLiteDatabase) {
  const today = toKey(new Date());
  const day = (i: number) => addDays(today, -i);
  const moods: Mood[] = [3, 0, 2, 4, 3, 1, 2, 3];
  for (let i = 1; i <= 32; i++) {
    if (i === 5 || i === 11) continue;
    const text = i === 1 ? 'Lire 20 pages : échec, téléphone. Demain, téléphone hors de la chambre. #téléphone' : i === 4 ? '' : i === 6 ? 'Une longue journée à raconter en détail. '.repeat(12) : 'Rien fait après le travail, mal organisé.';
    await saveJournal(db, day(i), { mood: i === 3 ? null : moods[(i - 1) % moods.length], energy: null, text });
  }
  for (const name of ['Méditation', 'Lire 20 pages', 'NFP']) await addHabit(db, name, 7);
  const { habits } = await loadData(db);
  const id = (name: string) => habits.find((h) => h.name === name)!.id;
  await setHabitState(db, day(1), id('Méditation'), 'fait');
  await setHabitState(db, day(1), id('NFP'), 'fait');
  await setHabitState(db, day(1), id('Lire 20 pages'), 'echec');
  await setHabitState(db, day(2), id('NFP'), 'echec');
}

/**
 * `?seed=sport` (lot 32) : 3 séances finies de 7 exercices (reps en hausse à charge égale, charge en hausse et reps
 * en baisse, stable, séries inégales, durée, distance, baisse), puis une séance d'aujourd'hui à moitié faite.
 * Lot 33 : la plus ancienne n'a pas de prévu (séance d'avant ce lot) ; le modèle est modifié après toutes les séances.
 */
async function seedSport(db: SQLiteDatabase) {
  const today = toKey(new Date());
  const ex = (name: string, kind: 'reps' | 'duree' | 'distance', sets: number, target: number, load?: number) => ({ name, kind, sets, target, restSec: 60, load });
  const model = {
    name: 'Séance complète',
    exercises: [
      ex('Tirage vertical', 'reps', 4, 10, 39),
      ex('Développé incliné avec haltères, prise neutre et tempo très lent', 'reps', 4, 8, 44),
      ex('Pompes', 'reps', 3, 15),
      ex('Tractions', 'reps', 4, 8),
      ex('Gainage', 'duree', 3, 60),
      ex('Course', 'distance', 1, 6000),
      ex('Dips', 'reps', 3, 8),
    ],
  };
  const programId = await saveProgram(db, model);
  const data = await loadData(db);
  const types = data.programs.find((p) => p.id === programId)!.exercises.map((e) => e.measureTypeId!);
  const same = (n: number, value: number, load?: number) => Array.from({ length: n }, () => ({ value, load }));
  const days: [number, { value: number; load?: number }[][]][] = [
    [20, [same(4, 8, 39), same(4, 10, 37.5), same(3, 15), [8, 7, 6, 5].map((value) => ({ value })), same(3, 45), same(1, 5000), same(3, 10)]],
    [10, [same(4, 9, 39), same(4, 9, 40), same(3, 15), same(4, 7), same(3, 50), same(1, 5500)]],
    [3, [same(4, 10, 39), same(4, 8, 44), same(3, 15), [10, 9, 8, 8].map((value) => ({ value })), same(3, 60), same(1, 6000), same(3, 8)]],
    [0, [same(1, 10, 39)]],
  ];
  for (const [i, done] of days) {
    const k = addDays(today, -i);
    const id = await addSlot(db, { date: k, start: '07:00', end: '08:00', habitId: null, kind: 'seance', title: 'Séance complète', programId }, data);
    const t0 = fromKey(k).getTime() + 7 * 3600_000;
    await startWorkout(db, { id, date: k, programId }, t0);
    await addMeasures(db, done.flatMap((sets, n) => sets.map((s) => ({ date: k, typeId: types[n], time: '07:10', slotId: id, ...s }))));
    if (i) await finishWorkout(db, id, t0 + 50 * 60_000);
    if (i === 20) await db.runAsync('UPDATE workouts SET planned = NULL WHERE slot_id = ?', id);
  }
  await saveProgram(db, { ...model, id: programId, exercises: model.exercises.map((e, n) => (n ? e : { ...e, sets: 5, target: 12 })) });
}

/**
 * `?seed=habitudes` (lot 34) : jours cochés à partir du lundi, semaine par semaine (la semaine en cours en dernier,
 * à peine commencée). Méditation en hausse (14 semaines, humeur meilleure ces jours-là), lecture stable malgré une
 * semaine en cours vide, étirements en baisse, une habitude de 5 jours sans tendance, une archivée. Lot 45b2 : échecs de
 * Méditation (3 sur les 30 derniers jours, 4 sur les 30 d'avant) et leurs causes, une réglée, une disparue à régler.
 */
async function seedHabitudes(db: SQLiteDatabase) {
  const today = toKey(new Date());
  const monday = mondayOf(today);
  const list: { name: string; perWeek: number; weeks: number[]; created?: DayKey; archived?: boolean }[] = [
    { name: 'Méditation', perWeek: 5, weeks: [3, 3, 3, 3, 3, 3, 3, 3, 3, 2, 2, 5, 6, 1] },
    { name: 'Lecture d’au moins vingt pages le soir, sans écran et sans musique', perWeek: 7, weeks: [4, 4, 4, 4, 0] },
    { name: 'Étirements', perWeek: 3, weeks: [4, 4, 2, 1, 0] },
    { name: 'Boire de l’eau', perWeek: 7, weeks: [1], created: addDays(today, -4) },
    { name: 'Ancienne habitude', perWeek: 7, weeks: [7, 7, 7, 0, 0], archived: true },
  ];
  for (const h of list) await addHabit(db, h.name, h.perWeek);
  const ids = new Map((await loadData(db)).habits.map((h) => [h.name, h.id]));
  for (const h of list) {
    const id = ids.get(h.name)!;
    const first = addDays(monday, -7 * (h.weeks.length - 1));
    await db.runAsync('UPDATE habits SET created_at = ?, archived = ? WHERE id = ?', `${h.created ?? first} 12:00:00`, h.archived ? 1 : 0, id);
    for (const [w, n] of h.weeks.entries())
      for (let d = 0; d < n; d++) {
        const k = addDays(first, 7 * w + d);
        if (k <= today) await setHabitChecked(db, k, id, true);
      }
  }
  // Les 2 dernières semaines complètes : humeur 4/5 les jours de méditation (5 puis 6 jours), 3/5 les autres.
  for (let i = 0; i < 14; i++) await saveJournal(db, addDays(monday, i - 14), { mood: i < 5 || (i >= 7 && i < 13) ? 3 : 2, energy: 2, text: '' });
  // Lot 45b2 : [jours avant lundi, causes]. Les autres soirs du mois ont une note sans humeur : remplis, sans moyenne en plus.
  const meditation = ids.get('Méditation')!;
  const fails: [number, string[]][] = [
    [58, ['cause-telephone']], [51, ['cause-telephone', 'cause-organisation']], [44, ['cause-telephone', 'cause-flemme']], [37, ['cause-telephone']],
    [30, ['cause-telephone', 'cause-organisation', 'cause-fatigue']], [9, ['cause-telephone']], [8, ['cause-telephone', 'cause-fatigue']], [1, ['cause-fatigue']],
  ];
  for (const [i, causes] of fails) {
    await setHabitState(db, addDays(monday, -i), meditation, 'echec');
    for (const id of causes) await setFailCause(db, addDays(monday, -i), meditation, id, true);
  }
  await settleCause(db, 'cause-flemme', addDays(today, -20));
  for (let k = addDays(today, -29); k < addDays(monday, -14); k = addDays(k, 1)) await saveJournal(db, k, { mood: null, energy: null, text: 'Rien à signaler' });
}

/**
 * `?seed=cinq` (lot 56a) : la routine du matin et cinq habitudes. Lire : échecs et causes, trois jours récents à
 * compléter ; NFP visée 4 fois par semaine ; Boire a 65 jours faits (un de moins que le sommet) ; Écrire est toute récente.
 */
async function seedCinq(db: SQLiteDatabase) {
  const today = toKey(new Date());
  const day = (i: number) => addDays(today, -i);
  // Nom, objectif, jours depuis le début, jours faits, échecs et leurs causes (en jours avant aujourd'hui).
  const list: [string, number, number, (i: number) => boolean, Record<number, string[]>][] = [
    ['Lire 20 pages', 7, 40, (i) => i > 5 && i % 3 === 0, { 4: ['cause-telephone'], 7: ['cause-telephone', 'cause-fatigue'], 10: ['cause-telephone'], 13: [], 16: ['cause-fatigue'] }],
    ['Morning push ups', 7, 30, (i) => i % 4 !== 1, { 5: ['cause-fatigue'] }],
    ['NFP', 4, 24, (i) => i % 2 === 0, {}],
    ['Boire 2 L d’eau', 7, 70, (i) => i > 0 && i <= 65, {}],
    ['Écrire', 7, 2, (i) => i === 1, {}],
  ];
  for (const [name, perWeek] of list) await addHabit(db, name, perWeek);
  const ids = new Map((await loadData(db)).habits.map((h) => [h.name, h.id]));
  for (const [name, , since, done, fails] of list) {
    const id = ids.get(name)!;
    await db.runAsync('UPDATE habits SET created_at = ? WHERE id = ?', `${day(since)} 12:00:00`, id);
    for (let i = since; i >= 0; i--) if (done(i) && !fails[i]) await setHabitState(db, day(i), id, 'fait');
    for (const [i, causes] of Object.entries(fails)) {
      await setHabitState(db, day(Number(i)), id, 'echec');
      for (const cause of causes) await setFailCause(db, day(Number(i)), id, cause, true);
    }
  }
  const steps = [CHECKIN_STEP, practiceStep(defaultTiles(), 'stretching:stretching-8')].filter((s): s is RoutineStep => !!s);
  await saveSettings(db, { morning_steps: serializeRoutine(steps) });
  // Douze matins finis, les étirements sautés trois fois.
  const items = morningChecklist(await loadData(db), today, { routine: steps });
  for (let i = 1; i <= 12; i++) {
    await saveSleep(db, { date: day(i), bed: '23:00', wake: '06:30', quality: null, awakenings: 0 });
    await saveMorning(db, day(i), { energy: 2 });
    await saveRoutineDay(db, day(i), routineSnapshot(items));
    if (![2, 6, 9].includes(i)) for (const s of items) if (s.kind !== 'checkin') await setRoutineStepDone(db, day(i), s, true);
  }
}

/**
 * `?seed=rampe` (lot 56b) : Lire à 21 jours faits sur ses paliers (le prochain mène à 10 pages) ; Lever-tôt absente depuis
 * 3 jours ; Marcher a 66 jours faits mais ne tient plus assez pour être ancrée ; Méditation ancrée, Écrire ancrée puis
 * retombée ; Courir arrêtée depuis 5 jours.
 */
async function seedRampe(db: SQLiteDatabase) {
  const today = toKey(new Date());
  const day = (i: number) => addDays(today, -i);
  const list: [string, number, (i: number) => boolean][] = [
    ['Lire', 40, (i) => i >= 1 && i <= 21],
    ['Lever-tôt été comme hiver', 10, (i) => i >= 4],
    ['Marcher', 100, (i) => i >= 31 && i <= 95 || i === 1],
    ['Méditation', 80, (i) => i >= 1 && i <= 75],
    ['Écrire', 110, (i) => i >= 25],
    ['Courir', 30, (i) => i >= 10 && i % 2 === 0],
  ];
  const ids: string[] = [];
  for (const [name, since, done] of list) {
    const id = await addHabit(db, name, 7);
    ids.push(id);
    await db.runAsync('UPDATE habits SET created_at = ? WHERE id = ?', `${day(since)} 12:00:00`, id);
    for (let i = since; i >= 0; i--) if (done(i)) await setHabitChecked(db, day(i), id, true);
  }
  await db.runAsync("UPDATE habits SET after_what = 'le dîner', ramp_from = 5, ramp_to = 20, unit = 'pages' WHERE id = ?", ids[0]);
  await archiveHabit(db, ids[5], day(5));
}

/**
 * `?seed=sommeil` (lot 35) : 27 nuits de 8 h ou de 5 h (une oubliée, une sans réveils notés), des soirs moins bons après
 * une nuit courte ou agitée, des séances faites ou sautées (celle d'aujourd'hui reste à faire) ; plus tôt, une semaine
 * de nuits courtes puis une semaine normale, pour les barres par semaine.
 */
async function seedSommeil(db: SQLiteDatabase) {
  const today = toKey(new Date());
  const day = (i: number) => addDays(today, -i);
  const night = (i: number, short: boolean, awakenings: number | null) =>
    saveSleep(db, { date: day(i), bed: short ? '00:30' : '23:00', wake: short ? '05:30' : '07:00', quality: null, awakenings });
  for (let i = 0; i <= 27; i++) {
    const short = i % 5 === 3;
    const agitated = [1, 2, 4, 5].includes(i);
    if (i !== 20) await night(i, short, i === 10 ? null : agitated ? 2 : short ? 1 : 0);
    if (i) await saveJournal(db, day(i), { mood: i === 20 ? 4 : short ? 1 : agitated ? 2 : 3, energy: 2, text: '' });
  }
  for (let i = 38; i <= 51; i++) await night(i, i <= 44, 0);
  for (const i of [3, 5, 8, 13]) await saveMorning(db, day(i), { energy: 1 });
  for (const i of [1, 2, 6, 7]) await saveMorning(db, day(i), { energy: 3 });
  const data = await loadData(db);
  for (const [i, done] of [[0, false], [4, true], [6, true], [9, true], [11, true], [13, false], [14, true], [16, false], [18, false], [23, true]] as const) {
    const id = await addSlot(db, { date: day(i), start: '18:00', end: '19:00', habitId: null, kind: 'seance', title: 'Séance' }, data);
    if (done) await setSlotDone(db, { id, date: day(i), habitId: null }, true);
  }
}

/**
 * `?seed=semaine` (lot 47), un vendredi : lundi, une tâche reportée au lendemain ; mardi tenu ; mercredi sans rien de
 * prévu, jeudi sous 50 % (séance en échec, nuit courte, soir difficile), vendredi en cours, samedi prévu.
 * Semaine dernière : une tâche faite sur deux le lundi, et son bilan.
 */
async function seedSemaine(db: SQLiteDatabase) {
  const today = toKey(new Date());
  const monday = mondayOf(today);
  const day = (i: number) => addDays(monday, i);
  for (const name of ['Lire 20 pages', 'Méditation', 'NFP']) await addHabit(db, name, 7);
  const data = await loadData(db);
  const add = async (i: number, title: string, done: boolean, kind: BlockKind = 'tache', start = '09:00', end = '10:00') => {
    const id = await addSlot(db, { date: day(i), start, end, habitId: null, title, kind }, data);
    if (done) await setSlotDone(db, { id, date: day(i), habitId: null }, true);
    return id;
  };
  await add(-7, 'Courses', true);
  await add(-7, 'Ménage', false);
  await add(0, 'Travail', true);
  await add(0, 'Pull A', true, 'seance', '18:00', '19:00');
  await add(1, 'Travail', true);
  await add(1, 'Courses', true, 'tache', '12:00', '12:30');
  const push = await add(3, 'Push B', false, 'seance', '18:00', '19:00');
  await add(3, 'TSSR', false, 'tache', '20:00', '21:00');
  // Prévue lundi, reportée à mardi, où elle est faite : non tenue lundi.
  const task = await addSlot(db, { date: day(1), start: '', end: '', untimed: true, habitId: null, title: 'Stocks research' }, data);
  await db.runAsync('UPDATE slots SET carried = 1, done = 1 WHERE id = ?', task);
  await add(4, 'Travail', true);
  await add(4, 'Push A', false, 'seance', '18:00', '19:00');
  await add(5, 'Course', false, 'seance');
  await setSessionState(db, { id: push, date: day(3), habitId: null }, 'echec');
  const ids = data.habits.map((h) => h.id);
  for (const [i, done] of [3, 2, 3, 1].entries()) for (const id of ids.slice(0, done)) await setHabitChecked(db, day(i), id, true);
  await setHabitState(db, day(3), ids[1], 'echec');
  await setHabitState(db, day(3), ids[2], 'echec');
  for (const [i, bed, wake] of [[0, '23:10', '06:00'], [1, '23:00', '06:10'], [2, '23:00', '06:20'], [3, '00:50', '06:00'], [4, '23:00', '05:40']] as const) await saveSleep(db, { date: day(i), bed, wake, quality: null, awakenings: null });
  for (const [i, mood] of ([3, 3, 4, 0] as Mood[]).entries()) await saveJournal(db, day(i), { mood, energy: 2, text: '' });
  await saveReview(db, day(-7), { good: '', hard: '', change: 'Téléphone hors de la chambre' });
}

/**
 * `?seed=semaine-chargee` (lot 63a), un jeudi : la semaine chargée de la maquette, 26 activités, et chaque cas du panneau :
 * tâches à caler, séance ratée puis recalée, tâche reportée depuis lundi, reportée trois fois, séance commencée, répétitions.
 */
async function seedSemaineChargee(db: SQLiteDatabase) {
  const monday = mondayOf(toKey(new Date()));
  const day = (i: number) => addDays(monday, i);
  const data = await loadData(db);
  const add = async (i: number, start: string, title: string, kind: BlockKind, done = false) => {
    const end = start && `${String(Number(start.slice(0, 2)) + 1).padStart(2, '0')}${start.slice(2)}`;
    const id = await addSlot(db, { date: day(i), start, end, untimed: !start, habitId: null, title, kind }, data);
    if (done) await setSlotDone(db, { id, date: day(i), habitId: null }, true);
    return id;
  };
  const week: [number, string, string, BlockKind, boolean?][] = [
    [0, '09:30', 'Client Blois', 'rdv', true], [0, '18:00', 'Push A', 'seance', true], [0, '20:30', 'Labo TSSR', 'tache', true], [0, '', 'Banque', 'tache'],
    [1, '12:30', 'Garage', 'rdv', true], [1, '18:00', 'Pull A', 'seance'], [1, '20:00', 'VAE, dossier', 'tache', true], [1, '', 'Colis', 'tache', true],
    [2, '19:00', 'VAE, dossier', 'tache', true], [2, '20:30', 'Labo TSSR', 'tache', true],
    [3, '08:30', 'Dentiste', 'rdv', true], [3, '12:30', 'Courses', 'tache', true], [3, '19:00', 'Dîner', 'rdv'], [3, '', 'Pharmacie', 'tache', true],
    [4, '10:00', 'Jambes', 'seance'], [4, '14:00', 'Famille', 'rdv'], [4, '20:30', 'Labo TSSR', 'tache'],
    [5, '09:00', 'Course', 'seance'], [5, '10:30', 'VAE, dossier', 'tache'], [5, '', 'Ménage', 'tache'], [5, '', 'Vidange', 'tache'],
    [6, '', 'Préparer repas', 'tache'],
  ];
  for (const [i, start, title, kind, done] of week) await add(i, start, title, kind, done);
  await db.runAsync('UPDATE slots SET carried = 3, postponed = 3 WHERE id = ?', await add(3, '', 'Appeler Paul', 'tache'));
  await db.runAsync('UPDATE slots SET placed = 1, postponed = 3 WHERE id = ?', await add(3, '', 'Renouveler l’assurance habitation', 'tache'));
  await db.runAsync('UPDATE slots SET carried = 1, carried_from = ? WHERE id = ?', day(2), await add(6, '10:00', 'Pull B', 'seance'));
  // Commencée puis laissée : ses séries sont notées, elle ne se déplace pas.
  const push = await add(3, '17:00', 'Push B', 'seance');
  await startWorkout(db, { id: push, date: day(3), programId: null }, fromKey(day(3)).getTime() + 16 * 3600_000);
  // Lot 63b : quatre tâches à caler, dont une de la semaine dernière et un nom long.
  for (const [week, title] of [[-7, 'Cadeau Paul'], [0, 'Trier photos'], [0, 'Résilier box'], [0, 'Comparer les assurances de la voiture et de la moto']] as const) await addWeekTask(db, day(week), title);
  const rule = { habitId: null, type: 'daily' as const, days: [], from: day(-7) };
  await addRule(db, { ...rule, title: 'Méditation', start: '07:00', end: '07:15' });
  await addRule(db, { ...rule, type: 'custom', days: [5], title: 'Point d’équipe', start: '09:00', end: '09:30' });
}

/**
 * `?seed=semaine-ratee` (lot 63b), un jeudi : une tâche à une heure, ratée lundi, à caler ; et une tâche sans heure, reportée
 * depuis lundi, à qui on a donné une heure aujourd'hui : déjà calée.
 */
async function seedSemaineRatee(db: SQLiteDatabase) {
  const monday = mondayOf(toKey(new Date()));
  await addSlot(db, { date: monday, start: '14:00', end: '15:00', habitId: null, title: 'Relire contrat', kind: 'tache' }, await loadData(db));
  const late = await addSlot(db, { date: addDays(monday, 3), start: '10:00', end: '11:00', habitId: null, title: 'Relancer Léa', kind: 'tache' }, await loadData(db));
  await db.runAsync('UPDATE slots SET carried = 3, carried_from = ? WHERE id = ?', monday, late);
}

type GoalSeed = Parameters<typeof saveGoal>[1];
const GOAL_SEED: GoalSeed = { title: '', area: 'Sport', target: null, start: null, unit: '', due: null, typeId: null };

/**
 * `?seed=objectifs` (lot 62a) : les objectifs de la maquette. Une séance par mois et par exercice, « Push A » prévue aujourd'hui
 * et « Pull A » dans deux jours. `variant` : un nombre d'objectifs de Sport, `atteints`, `dates`, `sante`, `cinq`, `rythme`, `plan`, `habitude` ou `courbe`.
 */
async function seedObjectifs(db: SQLiteDatabase, variant: string) {
  const today = toKey(new Date());
  const start = addDays(today, -91);
  const ex = (name: string, kind: 'reps' | 'distance', target: number, load?: number) => ({ name, kind, sets: 3, target, restSec: 90, load });
  const push = await saveProgram(db, { name: 'Push A', exercises: [ex('Dips', 'reps', 6, 40), ex('Pompes', 'reps', 20), ex('Squat', 'reps', 5, 85)] });
  const pull = await saveProgram(db, { name: 'Pull A', exercises: [ex('Tractions', 'reps', 6, 35), ex('Soulevé de terre', 'reps', 5, 120), ex('Course', 'distance', 12000)] });
  const data = await loadData(db);
  const typeOf = (name: string) => data.programs.flatMap((p) => p.exercises).find((e) => e.name === name)!.measureTypeId!;
  // Il y a trois mois, deux mois, 36 jours (Dips n'avance plus depuis cinq semaines), hier : [répétitions ou mètres, charge]
  const done: [string, string, [number, number?][]][] = [
    ['Push A', 'Dips', [[8, 30], [6, 37.5], [6, 40], [6, 40]]],
    ['Push A', 'Pompes', [[35], [40], [43], [48]]],
    ['Push A', 'Squat', [[5, 70], [5, 75], [5, 80], [5, 85]]],
    ['Pull A', 'Tractions', [[4, 25], [4, 27.5], [4, 32.5], [4, 35]]],
    ['Pull A', 'Tractions', [[10], [11], [13], [14]]],
    ['Pull A', 'Soulevé de terre', [[5, 100], [5, 105], [5, 115], [5, 120]]],
    ['Pull A', 'Course', [[6000], [8000], [10000], [12000]]],
  ];
  for (const [n, ago] of [91, 61, 36, 1].entries())
    for (const [title, programId] of [['Push A', push], ['Pull A', pull]]) {
      const date = addDays(today, -ago);
      const slotId = await addSlot(db, { date, start: title === 'Push A' ? '07:00' : '18:00', end: '19:00', habitId: null, kind: 'seance', title, programId }, data);
      const t0 = fromKey(date).getTime() + 7 * 3600_000;
      await startWorkout(db, { id: slotId, date, programId }, t0);
      await addMeasures(db, done.filter((x) => x[0] === title).map(([, name, sets]) => ({ date, typeId: typeOf(name), value: sets[n][0], load: sets[n][1], time: '07:10', slotId })));
      await finishWorkout(db, slotId, t0 + 40 * 60_000);
    }
  await addSlot(db, { date: today, start: '18:00', end: '19:00', habitId: null, kind: 'seance', title: 'Push A', programId: push }, data);
  await addSlot(db, { date: addDays(today, 2), start: '18:00', end: '19:00', habitId: null, kind: 'seance', title: 'Pull A', programId: pull }, data);

  const goal = (g: Partial<GoalSeed>, createdOn = start) => saveGoal(db, { ...GOAL_SEED, ...g }, createdOn);
  const year = Number(today.slice(0, 4)) + 1;
  const sport: Partial<GoalSeed>[] = [
    { title: 'Marathon', target: 42, unit: 'km', due: `${year}-03-31`, typeId: typeOf('Course') },
    { title: 'Tractions lestées', target: 50, unit: 'kg', typeId: typeOf('Tractions') },
    { title: 'Dips lestés', target: 50, unit: 'kg', typeId: typeOf('Dips') },
    { title: 'Squat', target: 100, unit: 'kg', typeId: typeOf('Squat') },
    { title: 'Soulevé de terre', target: 150, unit: 'kg', typeId: typeOf('Soulevé de terre') },
    { title: 'Tractions d’affilée', target: 20, typeId: typeOf('Tractions') },
    { title: 'Pompes d’affilée', target: 65, typeId: typeOf('Pompes') },
  ];
  if (variant === 'atteints') {
    await goal({ ...sport[3], target: 80 });
    return void (await goal({ ...sport[6], target: 40 }));
  }
  if (variant === 'sante') {
    for (const [title, target, from, unit, noted] of [
      ['Peser 75 kg', 75, 82, 'kg', [[70, 81], [40, 79.5], [12, 78], [2, 78.6]]],
      ['Tour de taille', 85, 92, 'cm', [[60, 89], [20, 86], [3, 84.5]]],
      ['Tour de bras', 40, 36, 'cm', [[60, 37], [36, 37.5]]],
    ] as const) {
      const id = await goal({ title, area: 'Santé', target, start: from, unit });
      for (const [ago, amount] of noted) await addGoalAmount(db, id, addDays(today, -ago), amount);
    }
    return;
  }
  if (variant === 'plan') {
    const june = `${year}-06-30`;
    const legs = await saveProgram(db, { name: 'Jambes', exercises: [ex('Fentes', 'reps', 12, 20)] });
    const chest = await saveProgram(db, { name: 'Haut A', exercises: [ex('Développé couché', 'reps', 5, 60)] });
    const types = await loadData(db);
    for (const [title, programId, days] of [['Jambes', legs, 3], ['Haut A', chest, 5]] as const) await addSlot(db, { date: addDays(today, days), start: '18:00', end: '19:00', habitId: null, kind: 'seance', title, programId }, types);
    // Dips une fois par semaine, un peu plus lourd : la charge monte, pas assez vite.
    await addMeasures(db, [22, 15, 8].map((ago) => ({ date: addDays(today, -ago), typeId: typeOf('Dips'), value: 6, load: 42.5, time: '07:10', slotId: null })));
    await goal({ ...sport[2], target: 80, due: june });
    await goal(sport[0]);
    await goal({ title: 'Développé couché', target: 60, unit: 'kg', due: june, typeId: types.programs.flatMap((p) => p.exercises).find((e) => e.name === 'Développé couché')!.measureTypeId! }, today);
    await goal({ title: 'Perdre du poids', area: 'Santé', target: 75, start: 82, unit: 'kg', due: june }, today);
    const vae = await goal({ title: 'VAE', area: 'Travail', due: june }, today);
    for (const title of ['Remplir le dossier', 'Livret envoyé']) await addGoalStep(db, vae, title);
    return void (await goal({ title: 'Apprendre le piano', area: 'Perso' }, today));
  }
  if (variant === 'habitude') {
    const list: [string, (i: number) => boolean][] = [['Bouquiner', (i) => i % 10 !== 5], ['Cours 20 pages', (i) => i % 2 === 0], ['Marcher', (i) => i % 2 === 0], ['Méditation', (i) => i < 4], ['Boire 2 L d’eau', () => true]];
    const ids: string[] = [];
    for (const [name, done] of list) {
      const id = await addHabit(db, name, 7);
      ids.push(id);
      await db.runAsync('UPDATE habits SET created_at = ? WHERE id = ?', `${start} 12:00:00`, id);
      for (let i = 60; i >= 1; i--) if (done(i)) await setHabitChecked(db, addDays(today, -i), id, true);
    }
    const from = addDays(today, -60);
    await db.runAsync("UPDATE habits SET ramp_from = 5, ramp_to = 20, unit = 'pages', path_from = ? WHERE id = ?", from, ids[0]);
    await addRule(db, { title: 'Bouquiner', start: '21:00', end: '21:10', habitId: ids[0], kind: 'tache', type: 'daily', days: [], from }, `habitude:${ids[0]}:essai`);
    const books = async (title: string, target: number, habit: string, noted: [number, number][]) => {
      const id = await goal({ title, area: 'Perso', target, unit: 'livres', due: `${year}-12-31` }, from);
      await db.runAsync('UPDATE star_goals SET habit_id = ?, habit_from = ? WHERE id = ?', habit, from, id);
      for (const [ago, amount] of noted) await addGoalAmount(db, id, addDays(today, -ago), amount);
    };
    await books('Lire plus', 12, ids[0], [[14, 1]]);
    await books('Lire mes cours', 20, ids[1], []);
    return void (await goal({ title: 'Candidatures', area: 'Travail', target: 60, unit: 'candidatures', due: `${year}-12-31` }, today));
  }
  if (variant === 'courbe') {
    // 105 jours passés sur 181, comme la maquette au 15 avril ; « absent » : plus rien depuis 40 jours.
    const due = addDays(today, 76);
    const dips: [string, [number, number][]][] = [
      ['Dips en retard', [[105, 20], [74, 22.5], [40, 27.5], [2, 30]]],
      ['Dips presque à l’heure', [[105, 20], [74, 25], [40, 30], [2, 35]]],
      ['Dips tout neufs', [[0, 20]]],
      ['Fentes', [[105, 20], [74, 22.5], [60, 27.5], [40, 30]]],
      ['Dips en trois semaines', [[14, 20], [10, 22.5], [6, 25], [1, 27.5]]],
    ];
    await saveProgram(db, { name: 'Haut A', exercises: dips.map(([name]) => ex(name, 'reps', 6, 20)) });
    const types = (await loadData(db)).programs.flatMap((p) => p.exercises);
    for (const [title, list] of dips) {
      const typeId = types.find((e) => e.name === title)!.measureTypeId!;
      await addMeasures(db, list.map(([ago, load]) => ({ date: addDays(today, -ago), typeId, value: 6, load, time: '07:10', slotId: null })));
      const short = title === 'Dips en trois semaines';
      await goal({ title, target: short ? 32.5 : 50, unit: 'kg', due: short ? addDays(today, 7) : due, typeId }, addDays(today, -list[0][0]));
    }
    for (const [title, target, noted, ago = 80] of [['Épargne avec prime', 10_000, [[31, 1500]], 45], ['Épargne, mois raté', 10_000, [[61, 1500], [31, 200]]], ['Épargne en retard', 10_000, [[61, 300], [31, 300]]], ['Épargne atteinte', 1500, [[61, 900], [31, 600]]]] as const) {
      const id = await goal({ title, area: 'Finances', target, unit: '€', due: monthEnd(addDays(today, 350 - ago)) }, addDays(today, -ago));
      for (const [day, amount] of noted) await addGoalAmount(db, id, addDays(today, -day), amount);
    }
    const id = await goal({ title: 'Poids en trois ans', area: 'Santé', target: 75, start: 95, unit: 'kg', due: addDays(today, 595) }, addDays(today, -500));
    for (let ago = 490; ago > 0; ago -= 7) await addGoalAmount(db, id, addDays(today, -ago), Math.round((95 - (500 - ago) * 0.012 + (ago % 3) * 0.3) * 10) / 10);
    return;
  }
  if (variant === 'rythme') {
    const june = `${year}-06-30`;
    await goal({ ...sport[1], target: 60, due: `${year}-03-31` }); // trop lent
    await goal({ ...sport[3], due: june }); // à temps
    await goal({ ...sport[2], due: june }); // des séances, sans progrès
    await goal({ ...sport[4], target: 125, due: addDays(today, 9) }); // les derniers jours
    await saveProgram(db, { name: 'Haut A', exercises: [ex('Développé couché', 'reps', 5, 60)] });
    const bench = (await loadData(db)).programs.flatMap((p) => p.exercises).find((e) => e.name === 'Développé couché')!.measureTypeId!;
    await addMeasures(db, [[80, 55], [40, 60]].map(([ago, load]) => ({ date: addDays(today, -ago), typeId: bench, value: 5, load, time: '07:10', slotId: null })));
    await goal({ title: 'Développé couché', target: 80, unit: 'kg', due: june, typeId: bench }); // plus fait
    await goal({ title: 'Poids', area: 'Santé', target: 75, start: 82, unit: 'kg', due: june }, addDays(today, -5)); // tout neuf
    const save = async (title: string, noted: [number, number][], createdOn?: string) => {
      const id = await goal({ title, area: 'Finances', target: 10_000, unit: '€', due: `${year}-12-31` }, createdOn);
      for (const [ago, amount] of noted) await addGoalAmount(db, id, addDays(today, -ago), amount);
    };
    await save('Épargne en retard', [[61, 400], [31, 500], [4, 300]]);
    await save('Épargne avec prime', [[61, 1500], [31, 200], [4, 300]]);
    await save('Épargne arrêtée', [[61, 1500]]);
    await save('Épargne neuve', [], today); // après le 15 : dès le mois suivant
    return void (await goal({ title: 'Lire trois gros livres', area: 'Perso', target: 3, unit: 'livres', due: `${year}-12-31` }));
  }
  if (variant === 'dates') {
    await goal({ title: 'Lire douze livres', area: 'Perso', target: 12, unit: 'livres', due: addDays(today, -10) });
    return void (await setGoalStepDone(db, await goalStep(db, await goal({ title: 'Titre TSSR', area: 'Travail' }), 'Dossier'), addDays(today, -40)));
  }
  for (const g of sport.slice(0, Number(variant) || 7)) await goal(g);
  if (variant && variant !== 'cinq') return;
  if (variant) {
    await goal({ title: 'Perdre du poids', area: 'Santé', target: 75, start: 82, unit: 'kg' });
    await goal({ title: 'Apprendre le piano', area: 'Perso' });
  }
  const labo = await goal({ title: 'Labo sans faute', area: 'Travail', due: `${year}-03-31` });
  await setGoalStepDone(db, await goalStep(db, labo, 'Tout le labo une fois'), addDays(today, -6));
  for (const title of ['Refait sans les notes', 'Refait sans une faute']) await addGoalStep(db, labo, title);
  const vae = await saveGoal(db, { ...GOAL_SEED, title: 'VAE', area: 'Travail', due: `${year}-06-30` }, addDays(today, -14));
  for (const title of ['Dossier accepté', 'Livret envoyé', 'Jury passé']) await addGoalStep(db, vae, title);
  const money = await goal({ title: 'Épargner 10 000 €', area: 'Finances', target: 10_000, unit: '€', due: `${year}-12-31` });
  for (const [ago, amount] of [[61, 400], [31, 500], [4, 600]]) await addGoalAmount(db, money, addDays(today, -ago), amount);
}

/** Ajoute une étape et rend son identifiant. */
async function goalStep(db: SQLiteDatabase, goalId: string, title: string) {
  await addGoalStep(db, goalId, title);
  return (await loadData(db)).goals.find((g) => g.id === goalId)!.steps.at(-1)!.id;
}

/**
 * `?seed=routine` (lot 44a) : check-in, respiration, séance Push ups et verre d'eau ; 12 matins passés : les 5 nuits
 * courtes, la respiration est sautée (hier compris). Push ups et Respiration existent aussi en blocs répétés du matin
 * (en double) ; Méditation du soir n'en est pas un. `tenue` : aucune nuit courte, tout est fait.
 */
async function seedRoutine(db: SQLiteDatabase, tenue: boolean) {
  const today = toKey(new Date());
  await addHabit(db, 'Boire un verre d’eau', 7);
  const program = await saveProgram(db, { name: 'Push ups', exercises: [{ name: 'Pompes', kind: 'reps', sets: 2, target: 10, restSec: 60 }] });
  let data = await loadData(db);
  const routine = [CHECKIN_STEP, practiceStep(defaultTiles(), 'meditation:breath-carre'), sessionStep(program), habitStep(data.habits[0].id)].filter((s): s is RoutineStep => !!s);
  await saveSettings(db, { morning_steps: serializeRoutine(routine) });
  const items = morningChecklist(data, today, { routine });
  for (let i = 1; i <= 12; i++) {
    const day = addDays(today, -i);
    const short = !tenue && i <= 5;
    await saveSleep(db, { date: day, bed: short ? '01:00' : '23:00', wake: short ? '06:00' : '07:00', quality: null, awakenings: 0 });
    await saveMorning(db, day, { energy: 2 });
    await saveRoutineDay(db, day, routineSnapshot(items));
    for (const s of items) if (s.kind !== 'checkin' && !(short && s.kind === 'practice')) await setRoutineStepDone(db, day, s, true);
  }
  if (tenue) return;
  const from = addDays(today, -20);
  await addRule(db, { title: 'Pompes du matin', start: '07:30', end: '07:45', habitId: null, type: 'daily', days: [], from, kind: 'seance', programId: program });
  await addRule(db, { title: 'Respiration', start: '07:00', end: '07:10', habitId: null, type: 'daily', days: [], from });
  await addRule(db, { title: 'Méditation du soir', start: '21:30', end: '21:40', habitId: null, type: 'daily', days: [], from, kind: 'tache', practice: 'meditation:med-10' });
  await addRule(db, { title: 'Travail au bureau', start: '09:00', end: '17:00', habitId: null, type: 'weekdays', days: [], from, work: true, kind: 'tache' });
  data = await loadData(db);
  await ensureOccurrences(db, data, today);
}

/** `?seed=seances-libres` (lot 48b) : la maquette de l'onglet Séances sans programme, 13 séances en 30 jours, la dernière hier. */
async function seedFreeSessions(db: SQLiteDatabase, planned: boolean) {
  const today = toKey(new Date());
  const reps = (name: string, sets: number, target: number, load?: number) => ({ name, kind: 'reps' as const, sets, target, restSec: 90, load });
  const models = [
    { name: 'Pull A', exercises: [reps('Tractions', 4, 8), reps('Rowing barre', 4, 10, 40)] },
    { name: 'Push A', exercises: [reps('Développé couché', 4, 8, 50), reps('Dips', 3, 10)] },
    { name: 'Jambes', exercises: [reps('Squat', 4, 8, 60), reps('Fentes', 3, 12)] },
    { name: 'Push B', exercises: [reps('Développé militaire', 4, 8, 30), reps('Pompes', 3, 20)] },
    { name: 'Pull B', exercises: [reps('Tirage vertical', 4, 10, 45), reps('Curl', 3, 12, 12)] },
  ];
  const ids: string[] = [];
  for (const m of models) ids.push(await saveProgram(db, m));
  const programs = (await loadData(db)).programs;
  for (const [i, ago] of [29, 28, 26, 24, 23, 21, 19, 10, 8, 6, 5, 3, 1].entries()) {
    const date = addDays(today, -ago);
    // La dernière est « Pull B ».
    const model = (i + 2) % models.length;
    const id = await addSlot(db, { date, start: '18:00', end: '18:45', habitId: null, kind: 'seance', title: models[model].name, programId: ids[model] }, await loadData(db));
    const t0 = fromKey(date).getTime() + 18 * 3600_000;
    await startWorkout(db, { id, date, programId: ids[model] }, t0);
    const exercises = programs.find((p) => p.id === ids[model])!.exercises;
    await addMeasures(db, exercises.flatMap((e) => Array.from({ length: e.sets }, () => ({ date, typeId: e.measureTypeId!, value: e.target, time: '18:20', slotId: id, load: e.load ?? undefined }))));
    await finishWorkout(db, id, t0 + 40 * 60_000);
    await setSlotDone(db, { id, date, habitId: null }, true);
  }
  if (!planned) return;
  await addSlot(db, { date: today, start: '18:00', end: '18:45', habitId: null, kind: 'seance', title: 'Push A', programId: ids[1] }, await loadData(db));
  const failed = await addSlot(db, { date: today, start: '06:30', end: '07:00', habitId: null, kind: 'seance', title: 'Course' }, await loadData(db));
  await setSessionState(db, { id: failed, date: today, habitId: null }, 'echec');
}

/**
 * `?seed=programme` (lot 48a) : la maquette de l'onglet Séances. Six séances par semaine depuis deux semaines, du lundi
 * au samedi ; quatre échecs (deux causes et une note du soir, une cause seule, rien de noté, une séance commencée), la
 * dernière semaine en deload, et ce soir une séance hors programme. `before` : semaines déjà passées ; `progress` (lot 48c) :
 * les séries changent d'une semaine à l'autre.
 */
async function seedProgramme(db: SQLiteDatabase, weeks: number, before = 2, progress = false, todayDone = false, full = false, machines = false) {
  const today = toKey(new Date());
  const monday = mondayOf(today);
  const start = addDays(monday, -7 * before);
  const reps = (nom: string, series: number, n: number, charge?: number) => ({ nom, mode: 'reps', series, reps: n, repos: 90, ...(charge ? { charge } : {}) });
  // `machines` (lot 65b3) : une Pull A à la poulie et au banc à lombaires, chaque exercice avec sa pose.
  // `full` : sept exercices, le premier au nom long (lot 61).
  const seven = [reps('Développé couché aux haltères sur banc incliné', 4, 8, 22.5), ...['Dips', 'Pompes', 'Écarté à la poulie', 'Élévations latérales', 'Extension triceps', 'Face pull'].map((n) => reps(n, 3, 12))];
  const days = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const order = ['pusha', 'jambes', 'pulla', 'pushb', 'pullb', 'course'];
  const plan = parseProgram(
    JSON.stringify({
      version: 1,
      nom: 'Force',
      semaines: weeks,
      modeles: [
        { id: 'pusha', nom: 'Push A', exercices: full ? seven : [reps('Développé couché', 4, 8, 50), reps('Dips', 3, 10), reps('Pompes', 3, 20)] },
        { id: 'jambes', nom: 'Jambes', exercices: [reps('Squat', 4, 8, 60), reps('Fentes', 3, 12), reps('Mollets', 4, 15)] },
        { id: 'pulla', nom: 'Pull A', exercices: machines ? [reps('Tractions', 4, 8), reps('Tirage vertical', 4, 10, 39), reps('Tirage horizontal', 4, 10, 39), reps('Curl', 3, 12, 12), reps('Back extension', 4, 10)] : [reps('Tractions', 4, 8), reps('Rowing barre', 4, 10, 40), reps('Curl', 3, 12, 12), reps('Face pull', 3, 15, 15), { nom: 'Gainage', mode: 'duree', series: 3, duree: 45, repos: 60 }] },
        { id: 'pushb', nom: 'Push B', exercices: [reps('Développé militaire', 4, 8, 30), reps('Pompes', 3, 20)] },
        { id: 'pullb', nom: 'Pull B', exercices: [reps('Tirage vertical', 4, 10, 45), reps('Curl', 3, 12, 12)] },
        { id: 'course', nom: 'Sortie longue et renforcement', exercices: [{ nom: 'Footing', mode: 'distance', series: 1, distance: 6 }, reps('Mollets', 2, 15)] },
      ],
      seances: Array.from({ length: weeks }, (_, w) => days.map((jour, i) => ({ semaine: w + 1, jour, modele: order[i], heure: i === 5 ? '10:00' : '07:00' }))).flat(),
    }),
  );
  if (!plan.ok) throw new Error(plan.errors.join(' '));
  const planId = await importPlan(db, plan.program, start);
  await db.runAsync('UPDATE program_plans SET deload_weeks = ? WHERE id = ?', JSON.stringify([weeks]), planId);
  await db.runAsync('UPDATE slots SET deload = 1 WHERE plan_id = ? AND date >= ?', planId, addDays(start, (weeks - 1) * 7));
  const data = await loadData(db);
  const past = Object.values(data.slots)
    .flat()
    .filter((s) => s.planId === planId && (s.date < today || (todayDone && s.date === today)))
    .sort((a, b) => a.date.localeCompare(b.date));
  const failed = [3, 8, 10, 13];
  /** Répétitions en plus et charge en plus par semaine */
  const steps: Record<string, [number, number]> = { Tractions: [2, 0], 'Développé couché': [0, 2.5], Dips: [1, 0], Mollets: [1, 0], Fentes: [-1, 0], 'Face pull': [1, -2.5] };
  for (const [i, s] of past.entries()) {
    const week = Math.floor(i / 6);
    const all = data.programs.find((p) => p.id === s.programId)!.exercises;
    // Gainage : sauté après la première semaine, donc fait une seule fois.
    const exercises = progress ? all.filter((e) => e.name !== 'Gainage' || !week) : all;
    const t0 = fromKey(s.date).getTime() + 7 * 3600_000;
    const up = (e: { name: string }) => (progress ? (steps[e.name] ?? [0, 0]) : [0, 0]).map((n) => n * week);
    const sets = (e: (typeof exercises)[number], n: number): MeasureInput[] => Array.from({ length: n }, () => ({ date: s.date, typeId: e.measureTypeId!, value: Math.max(1, e.target - (e.kind === 'reps' ? 1 : 0) + up(e)[0]), time: '07:10', slotId: s.id, load: e.load ? e.load + up(e)[1] : undefined }));
    if (failed.includes(i)) {
      if (i !== 10) continue;
      // Commencée, une série, puis laissée.
      await startWorkout(db, { id: s.id, date: s.date, programId: s.programId! }, t0);
      await addMeasures(db, sets(exercises[0], 1));
      continue;
    }
    await startWorkout(db, { id: s.id, date: s.date, programId: s.programId! }, t0);
    // La plus chargée : deux charges au curl, des séries inégales, un ressenti et une longue note (lot 65b3).
    const loaded = machines && s.date === today;
    const uneven = (e: (typeof exercises)[number]) => sets(e, 4).map((m, k) => (e.name === 'Curl' ? { ...m, value: k < 2 ? 10 : 8, load: k < 2 ? 27 : 32 } : e.name === 'Back extension' ? { ...m, value: k ? 12 : 10 } : m));
    await addMeasures(db, exercises.flatMap((e) => (loaded ? uneven(e) : sets(e, e.sets))));
    await finishWorkout(db, s.id, t0 + (loaded ? 53 : 35) * 60_000);
    if (loaded) await setWorkoutRpe(db, s.id, 8);
    await setSlotDone(db, s, true);
  }
  const fail = async (i: number, causes: string[], note: string) => {
    const s = past[i];
    if (!s) return;
    await setSessionState(db, s, 'echec');
    for (const x of causes) await addFailCause(db, s.date, s.id, x);
    if (note) await saveJournal(db, s.date, { mood: 1, energy: 1, text: note });
  };
  await fail(3, ['fatigue', 'téléphone'], 'Couché avant 23 h, téléphone hors de la chambre.');
  await fail(8, ['flemme'], '');
  const pull = past.filter((s) => s.title === 'Pull A' && !failed.includes(past.indexOf(s))).at(-1);
  if (pull) await setWorkoutNote(db, pull.id, machines && todayDone ? 'Dos bien engagé du début à la fin de la séance, descendre plus lentement au tirage horizontal et garder les coudes près du corps.' : 'Prise plus large aux tractions.');
  if (before >= weeks) return;
  // D'un modèle à part : une séance du programme ajoutée à la main lui reviendrait (lot 65a).
  const apart = await saveProgram(db, { name: 'Séance libre du soir', exercises: [{ name: 'Pompes', kind: 'reps', sets: 3, target: 20, restSec: 90 }] });
  await addSlot(db, { date: today, start: '18:20', end: '18:50', habitId: null, kind: 'seance', title: 'Séance libre du soir', programId: apart }, await loadData(db));
}

/** `?seed=programme-regle` (lot 57a) : trois Pull A à venir (aujourd'hui, samedi, la semaine suivante), une réglée à part, une variante. */
async function seedReglages(db: SQLiteDatabase) {
  await seedProgramme(db, 4);
  const today = toKey(new Date());
  const monday = mondayOf(today);
  const data = await loadData(db);
  const pull = data.programs.find((p) => p.name === 'Pull A')!;
  const planId = pull.planId!;
  const exercises = pull.exercises.map((e) => ({ name: e.name, kind: e.kind, sets: e.sets, target: e.target, restSec: e.restSec, load: e.load }));
  const variant = await saveProgram(db, { name: 'Pull A · S4', exercises });
  await db.runAsync('UPDATE programs SET plan_id = ? WHERE id = ?', planId, variant);
  const add = (day: number, model: { id: string; name: string }) => savePlanSession(db, planId, today, { date: addDays(monday, day), start: '18:00', end: '18:45', untimed: false, model });
  await add(5, pull);
  await add(11, { id: variant, name: 'Pull A · S4' });
  await add(13, pull);
  const apart = (await loadData(db)).slots[addDays(monday, 13)].find((s) => s.planId === planId)!;
  await saveProgramForSlot(db, apart.id, { name: 'Pull A', exercises: exercises.slice(0, 3) });
}

/**
 * `?seed=matin` (lot 44d) : la matinée de la maquette, routine réglée juste après avoir fait la respiration en bloc
 * répété (arrêté depuis), et l'habitude « Morning push ups » du même nom que la séance de la routine.
 */
async function seedMatin(db: SQLiteDatabase) {
  const today = toKey(new Date());
  const from = addDays(today, -5);
  for (const name of ['Lire 20 pages', 'Morning push ups', 'NFP']) await addHabit(db, name, 7);
  const exercises = [{ name: 'Pompes', kind: 'reps' as const, sets: 2, target: 10, restSec: 60 }];
  const push = await saveProgram(db, { name: 'Morning push ups', exercises });
  const pull = await saveProgram(db, { name: 'Pull A', exercises });
  const breath = await addRule(db, { title: 'Respiration 🌬️', start: '06:05', end: '06:10', habitId: null, type: 'daily', days: [], from, kind: 'tache' });
  await addRule(db, { title: 'Pull A', start: '07:00', end: '08:00', habitId: null, type: 'daily', days: [], from, kind: 'seance', programId: pull });
  await addRule(db, { title: 'Travail', start: '08:30', end: '17:00', habitId: null, type: 'daily', days: [], from, work: true, kind: 'tache' });
  await addRule(db, { title: 'Tests du scanner', start: '17:30', end: '18:00', habitId: null, type: 'daily', days: [], from, kind: 'tache' });
  await addRule(db, { title: 'TSSR', start: '18:30', end: '20:00', habitId: null, type: 'daily', days: [], from, kind: 'tache' });
  await ensureOccurrences(db, await loadData(db), today);
  const slot = (await loadData(db)).slots[today].find((s) => s.ruleId === breath);
  if (slot) await setSlotDone(db, slot, true);
  await stopRule(db, breath, today);
  const steps = [CHECKIN_STEP, practiceStep(defaultTiles(), 'meditation:breath-carre'), practiceStep(defaultTiles(), 'stretching:stretching-8'), sessionStep(push)];
  await saveSettings(db, { morning_steps: serializeRoutine(steps.filter((s): s is RoutineStep => !!s)) });
}

/** `?seed=retards` (lot 53) : les tâches des trois niveaux de retard, une reportée à demain, et une activité ratée hier. */
async function seedRetards(db: SQLiteDatabase) {
  const today = toKey(new Date());
  const day = (n: number) => addDays(today, n);
  await saveSettings(db, { carry_from: day(-20), missed_from: day(-5) });
  // Check-in fait : rien d'autre de raté aujourd'hui, le ciel peut annoncer le retard.
  await saveSleep(db, { date: today, bed: '23:00', wake: '07:00', quality: 3, awakenings: 0 });
  await saveMorning(db, today, { energy: 3 });
  const data = await loadData(db);
  const untimed = { start: '', end: '', untimed: true, habitId: null };
  const carried = async (title: string, n: number) => {
    const id = await addSlot(db, { date: today, title, ...untimed }, data, today);
    await db.runAsync('UPDATE slots SET carried = ? WHERE id = ?', n, id);
    return id;
  };
  await carried('Acheter des piles', 0);
  await carried('Appeler l’assurance habitation pour le dégât des eaux', 4);
  await carried('Ranger le garage', 9);
  await carried('Répondre à Paul', 2); // notée à la volée : pas encore en retard
  await carried('Prendre rendez-vous chez le garagiste', 0);
  await updateSlotBlock(db, await carried('Trier les photos', 6), { date: day(1) }, today);
  await addSlot(db, { date: day(-1), start: '18:00', end: '18:15', title: 'Payer la cantine', habitId: null, note: 'Avant midi' }, data, day(-1));
  await addSlot(db, { date: day(-1), start: '14:00', end: '15:00', title: 'Dentiste', habitId: null, kind: 'rdv' }, data, day(-1));
  await addRule(db, { title: 'Travail', start: '08:30', end: '17:00', habitId: null, type: 'daily', days: [], from: day(-3), work: true, kind: 'tache' });
  await addSlot(db, { date: today, start: '18:30', end: '19:30', title: 'TSSR', habitId: null }, data, today);
}

async function seedPostponed(db: SQLiteDatabase) {
  const today = toKey(new Date());
  const postponed = (title: string, n: number) => db.runAsync('UPDATE slots SET postponed = ? WHERE title LIKE ?', n, `${title}%`);
  await postponed('Ranger le garage', 3);
  await postponed('Appeler l’assurance', 2);
  const id = await addSlot(db, { date: today, title: 'Vider la cave', start: '', end: '', untimed: true, habitId: null }, await loadData(db), today);
  await db.runAsync('UPDATE slots SET carried = 5 WHERE id = ?', id);
}

function seeded(start: number) {
  let n = start;
  return () => {
    n = (n * 1103515245 + 12345) % 2147483648;
    return n / 2147483648;
  };
}

/**
 * `?seed=annees` : 3 ans d'utilisation ordinaire, pour mesurer la fluidité (chantier « fluidité »).
 * Journal, matin, nuits, habitudes, notes, mesures et séances presque tous les jours, avec des trous réalistes.
 * Textes de longueur normale (pas les textes extrêmes du contrôle visuel). Toujours les mêmes données.
 */
async function seedYears(db: SQLiteDatabase) {
  const today = toKey(new Date());
  const rand = seeded(42);
  const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
  const phrases = [
    'Bonne journée au travail, le dossier avance.',
    'Fatigué après la réunion de l’après-midi.',
    'Balade au parc avec un ami, ça fait du bien.',
    'Journée calme, lecture le soir.',
    'Un peu de stress avant l’examen #stress',
    'Séance de sport réussie, je me sens bien #sport',
    'Mal dormi, la journée a été longue #fatigue',
    'Repas en famille, beaucoup ri.',
    'Avancé sur le projet perso #projet',
    'Pluie toute la journée, resté à la maison.',
  ];

  const habitNames = ['Lecture 20 pages', 'Méditation', 'Marche 30 min', 'Pas d’écran après 22 h', 'Boire 2 L d’eau', 'Étirements'];
  for (const name of habitNames) await addHabit(db, name, 5);
  let data = await loadData(db);
  const habits = data.habits;

  const types = {
    poids: await addMeasureType(db, { name: 'Poids', unit: 'kg', kind: 'nombre' }),
    pas: await addMeasureType(db, { name: 'Pas', unit: 'pas', kind: 'nombre' }),
    meditation: await addMeasureType(db, { name: 'Méditation', unit: '', kind: 'duree' }),
    fatigue: await addMeasureType(db, { name: 'Fatigue', unit: '/10', kind: 'echelle' }),
  };
  const program = await saveProgram(db, {
    name: 'Force',
    exercises: [
      { name: 'Squat', kind: 'reps', sets: 3, target: 8, restSec: 90, load: 60 },
      { name: 'Pompes', kind: 'reps', sets: 3, target: 15, restSec: 60 },
    ],
  });
  data = await loadData(db);
  const squat = data.programs.find((p) => p.id === program)?.exercises.find((e) => e.name === 'Squat')?.measureTypeId;

  const days = 3 * 365;
  const measures: MeasureInput[] = [];
  for (let i = days; i >= 1; i--) {
    const k = addDays(today, -i);
    const mood = Math.min(4, Math.floor(rand() * 5)) as Mood;
    if (rand() < 0.85) {
      const text = Array.from({ length: 1 + Math.floor(rand() * 4) }, () => pick(phrases)).join(' ');
      await saveJournal(db, k, { mood, energy: Math.floor(rand() * 5) as Mood, text });
    }
    if (rand() < 0.8)
      await saveMorning(db, k, {
        mood: Math.floor(rand() * 5) as Mood,
        energy: Math.floor(rand() * 5) as Mood,
        note: rand() < 0.4 ? pick(['Finir le rapport', 'Appeler le médecin', 'Courses', 'Réviser le chapitre 3']) : '',
        answers: { obstacle: rand() < 0.5 ? pick(['Les réunions', 'La fatigue', 'Les écrans']) : '' },
        priorityKept: rand() < 0.6 ? (Math.floor(rand() * 3) as 0 | 1 | 2) : null,
      });
    if (rand() < 0.9)
      await saveSleep(db, { date: k, bed: pick(['22:45', '23:00', '23:30', '00:15']), wake: pick(['06:30', '07:00', '07:30']), quality: Math.floor(rand() * 5) as Mood, awakenings: Math.floor(rand() * 3) });
    for (const h of habits) if (rand() < 0.55) await setHabitChecked(db, k, h.id, true);
    if (rand() < 0.35) await addNote(db, k, `${String(9 + Math.floor(rand() * 10)).padStart(2, '0')}:00`, pick(phrases));
    if (rand() < 0.5) await setPlanValidated(db, k, true);
    if (fromKey(k).getDay() === 0) await saveReview(db, mondayOf(k), { good: pick(phrases), hard: pick(phrases), change: 'Se coucher plus tôt.' });

    if (rand() < 0.7) measures.push({ date: k, typeId: types.poids, value: Math.round((78 - i / 200 + rand()) * 10) / 10, time: '07:15' });
    if (rand() < 0.9) measures.push({ date: k, typeId: types.pas, value: 3000 + Math.floor(rand() * 9000), time: '21:00' });
    if (rand() < 0.5) measures.push({ date: k, typeId: types.meditation, value: 300 + Math.floor(rand() * 900), time: '07:30' });
    if (rand() < 0.4) measures.push({ date: k, typeId: types.fatigue, value: 1 + Math.floor(rand() * 9), time: '20:00' });

    // Séance trois fois par semaine (lundi, mercredi, vendredi), parfois sautée.
    if ([1, 3, 5].includes(fromKey(k).getDay()) && rand() < 0.8) {
      const sid = await addSlot(db, { date: k, start: '18:00', end: '18:45', habitId: null, kind: 'seance', title: 'Séance force', programId: program, categoryId: 'cat-sport' }, data);
      const t0 = fromKey(k).getTime() + 18 * 3600_000;
      await startWorkout(db, { id: sid, date: k, programId: program }, t0);
      await finishWorkout(db, sid, t0 + (35 + Math.floor(rand() * 20)) * 60_000);
      if (squat) for (let n = 0; n < 3; n++) measures.push({ date: k, typeId: squat, value: 8, time: `18:${10 + n * 5}`, slotId: sid, load: 50 + Math.floor((days - i) / 30) * 2.5 });
    }
    // Mesures enregistrées par paquets (une transaction par mois), comme la saisie au fil des jours.
    if (measures.length > 120 || i === 1) await addMeasures(db, measures.splice(0));
  }

  // Aujourd'hui : quelques blocs et une règle quotidienne, comme une journée ordinaire.
  data = await loadData(db);
  await addSlot(db, { date: today, start: '09:00', end: '12:00', habitId: null, title: 'Travail', categoryId: 'cat-travail' }, data);
  await addSlot(db, { date: today, start: '18:00', end: '18:45', habitId: null, kind: 'seance', title: 'Séance force', programId: program, categoryId: 'cat-sport' }, data);
  await addRule(db, { title: 'Lecture', start: '21:30', end: '22:00', habitId: habits[0].id, type: 'daily', days: [], from: addDays(today, -days) });
  await saveSettings(db, { reminder_enabled: '1', morning_enabled: '1', morning_time: '07:30' });
}
