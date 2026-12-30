// Types partagés par l'appli mobile et, plus tard, la version web.
// Dates de jour au format "YYYY-MM-DD" (heure locale), heures au format "HH:MM".

import type { RoutineDayStep } from "./routine";

export type DayKey = string;
export type RuleType = "daily" | "weekdays" | "custom";

/** Type de bloc de la journée ; "tache" par défaut. */
/** Lot 15 : trois types (les anciens TSSR et Routine sont devenus des tâches, base v14). */
export type BlockKind = "tache" | "rdv" | "seance";
export const BLOCK_KINDS: readonly BlockKind[] = ["tache", "rdv", "seance"];

/**
 * Champs communs aux blocs et aux règles (base v7). Facultatifs pour les blocs créés
 * avant la v7 et dans les calculs ; la base les renvoie toujours remplis.
 */
export interface BlockFields {
  /** Absent = "tache" */
  kind?: BlockKind;
  /** Bloc « dans la journée », sans heure : start et end valent alors "" */
  untimed?: boolean;
  /** Rappel N minutes avant le bloc ; null ou absent = pas de rappel */
  reminderMin?: number | null;
  /** Mesures à noter dans ce bloc (identifiants de types de mesure) ; absent = aucune */
  measureIds?: string[];
  /** Programme de séance lié (blocs de type Séance) ; null ou absent = aucun */
  programId?: string | null;
  /** Catégorie colorée (base v11) ; null ou absent = sans catégorie */
  categoryId?: string | null;
  /** Pratique d'une tuile Séances lancée depuis le bloc (Tâche, base v16) : « tuile:préréglage » ; null = aucune */
  practice?: string | null;
}

/** Catégorie d'un bloc (Travail, Sport…), avec sa couleur ("#RRGGBB"). */
export interface Category {
  id: string;
  name: string;
  color: string;
  position: number;
  archived?: boolean;
}

/** 0 = Difficile … 4 = Super */
export type Mood = 0 | 1 | 2 | 3 | 4;
/** 0 = Vide … 4 = Pleine */
export type Energy = 0 | 1 | 2 | 3 | 4;

export interface Habit {
  id: string;
  name: string;
  perWeek: number;
  archived?: boolean;
  /** Jour de création, à l'heure du téléphone */
  createdOn?: DayKey;
  /** « Après quoi ? » (base v28), sans « après » : « le dîner » */
  after?: string;
  /** Paliers (base v28) ; null : le nom dit tout */
  ramp?: Ramp | null;
  /** Début du chemin de 66 jours s'il est reparti à zéro (base v28) ; null : le début de l'habitude */
  pathFrom?: DayKey | null;
  /** Déjà ancrée quand elle a été modifiée (base v28) : elle le reste, même visée plus souvent */
  anchored?: boolean;
  /** Jours où elle était arrêtée (base v28) ; `to` null : encore arrêtée */
  pauses?: { from: DayKey; to: DayKey | null }[];
}

/** Démarrer petit : du départ à l'allure de croisière, dans la même unité. */
export interface Ramp {
  from: number;
  to: number;
  unit: string;
}

export interface RecurringRule extends BlockFields {
  id: string;
  title: string;
  start: string;
  end: string;
  habitId: string | null;
  type: RuleType;
  /** Jours de la semaine pour "custom" : 0 = dimanche … 6 = samedi */
  days: number[];
  from: DayKey;
  /** Dernier jour inclus ; absent = sans fin */
  until?: DayKey | null;
  /** Lié au travail : pas de bloc les jours off et de vacances */
  work?: boolean;
  /** Description commune à toutes les occurrences (base v11) ; une occurrence peut avoir la sienne */
  note?: string;
}

export interface Slot extends BlockFields {
  id: string;
  date: DayKey;
  start: string;
  end: string;
  title: string;
  habitId: string | null;
  ruleId: string | null;
  done: boolean;
  note?: string;
  /** Bloc répété retiré « juste aujourd'hui » : gardé en base pour que la répétition ne le recrée pas */
  skipped?: boolean;
  /** Tâche sans heure reportée : nombre de jours de report (absent ou 0 = jamais reportée) */
  carried?: number;
  /** Lot 53 : premier de ces jours de report (absent = juste avant la date du bloc) */
  carriedFrom?: DayKey | null;
  /** Tâche prévue exprès pour un jour : créée pour un jour à venir, ou déplacée ; en retard dès le lendemain */
  placed?: boolean;
  /** Jour prévu au départ, gardé quand la tâche est déplacée (`originOf`) */
  origin?: DayKey | null;
  /** Nombre de reports à un autre jour */
  postponed?: number;
  /** Copie d'une tâche à heure fixe ratée : la première de la lignée */
  copyOf?: string | null;
  /** Ratée et déjà copiée : l'appli n'en refait pas d'autre, même si la copie a été supprimée */
  copied?: boolean;
  /** Séance en semaine deload : une série de moins par exercice (P3a) */
  deload?: boolean;
  /** Programme importé qui a créé ce bloc Séance ; null ou absent = aucun */
  planId?: string | null;
  /** Séance faite depuis la routine du matin (lot 44a) : identifiant de l'étape ; le bloc n'est dans aucune liste du jour */
  routineStep?: string | null;
}

export interface JournalEntry {
  date: DayKey;
  mood: Mood | null;
  energy: Energy | null;
  text: string;
}

/** Objectif (lot 62a, base v31) : une ligne d'arrivée. Sans `target`, il avance par étapes ; avec `typeId`, ses séances le mesurent. */
export interface Goal {
  id: string;
  title: string;
  /** Composante : Sport, Santé, Travail, Finances, Perso (`GOAL_AREAS`) */
  area: string;
  /** Chiffre visé, dans `unit` ; null = par étapes */
  target: number | null;
  /** Point de départ (base v32) : chaque chiffre noté dit alors où on en est (82, puis 79 kg), en montant ou en descendant ; null = les chiffres s'ajoutent */
  start: number | null;
  /** « kg », « km », « € »… ; '' = des répétitions, ou un simple nombre */
  unit: string;
  /** Dernier jour visé ; null = sans date */
  due: DayKey | null;
  /** Exercice qui le mesure (type de mesure, peut-être fusionné depuis) ; null = aucun */
  typeId: string | null;
  /** Habitude qui y mène (base v35), et le jour où son plan commence ; null ou absent = aucune */
  habitId?: string | null;
  habitFrom?: DayKey | null;
  createdOn: DayKey;
  steps: GoalStep[];
  /** Chiffres notés à la main, dans l'ordre des dates */
  amounts: GoalAmount[];
}

export interface GoalStep {
  id: string;
  title: string;
  doneOn: DayKey | null;
}

export interface GoalAmount {
  id: string;
  date: DayKey;
  amount: number;
}

export interface WeeklyReview {
  weekStart: DayKey;
  good: string;
  hard: string;
  change: string;
}

/** 0 = Très mauvaise … 4 = Excellente */
export type SleepQuality = 0 | 1 | 2 | 3 | 4;

/** Nuit rattachée au jour du réveil : la nuit du dimanche au lundi compte pour le lundi. */
export interface SleepEntry {
  date: DayKey;
  bed: string;
  wake: string;
  quality: SleepQuality | null;
  awakenings: number | null;
}

/** Matin, noté au réveil : énergie (avant déc. 2026 : humeur), priorité, questions ; l'entrée du journal (JournalEntry) est celle du soir. */
export interface MorningEntry {
  date: DayKey;
  mood: Mood | null;
  energy: Energy | null;
  /** Priorité écrite (avant déc. 2026 ; anciennement « intention ») : lue seulement si aucun bloc n'est épinglé */
  note: string;
  /** Réponses aux autres questions du matin : identifiant de la question → texte */
  answers: Record<string, string>;
  /** Priorité tenue, noté le soir */
  priorityKept: PriorityKept | null;
  /** Priorité du jour épinglée : identifiant du bloc (créneau) du planning */
  prioritySlot?: string | null;
}

/** Bilan du soir sur la priorité du matin : 0 = non, 1 = en partie, 2 = tenue. */
export type PriorityKept = 0 | 1 | 2;

/** Note rapide prise dans la journée (ressenti à chaud), avec son heure. */
export interface DayNote {
  id: string;
  date: DayKey;
  /** "HH:MM" */
  time: string;
  text: string;
}

/** Note du bloc-notes (lot 23) : libre, à part des notes du jour. */
export interface NotepadNote {
  id: string;
  /** Icône choisie (clé de la liste des icônes), null = aucune */
  icon: string | null;
  title: string;
  /** Texte libre et cases à cocher, une par ligne (« [ ] … », « [x] … ») */
  body: string;
  pinned: boolean;
  /** "YYYY-MM-DD HH:MM:SS", heure du téléphone */
  createdAt: string;
  updatedAt: string;
}

/** Jour sans travail : les règles liées au travail n'y créent pas de bloc. */
export type DayOffKind = "off" | "vacances";

/** Genre de mesure : nombre (répétitions, km…), durée (en secondes) ou échelle (note). */
export type MeasureKind = "nombre" | "duree" | "echelle";

/** Type d'un exercice (lot P3b) : un seul, choisi ou deviné d'après son nom. */
export const EXERCISE_TYPES = ["Push", "Pull", "Jambes", "Gainage", "Cardio"] as const;
export type ExerciseType = (typeof EXERCISE_TYPES)[number];

export interface MeasureType {
  id: string;
  name: string;
  unit: string;
  kind: MeasureKind;
  archived?: boolean;
  /** Lot 15c : exercice fusionné dans un autre (archivé, son nom reste reconnu à l'import) */
  mergedInto?: string | null;
  /** Lot 31b : la fusion a gardé la trace de ce qu'elle a déplacé, elle peut être annulée */
  canUndoMerge?: boolean;
  /** Lot P3b : type choisi pour un exercice ; null ou absent = deviné d'après son nom (`exerciseTypeOf`) */
  exerciseType?: ExerciseType | null;
  /** Lot 58c : une phrase pour la prochaine fois, la même dans toutes ses séances ; '' ou absent = aucune */
  retex?: string;
}

/** Saisie chiffrée datée (table commune à tous les modules). */
export interface Measure {
  id: string;
  date: DayKey;
  typeId: string;
  /** Durée : en secondes */
  value: number;
  /** "HH:MM" */
  time: string;
  /** Bloc d'origine, s'il y en a un */
  slotId: string | null;
  /** Sport (base v12) : charge en kg de la série ; null ou absent = sans charge */
  load?: number | null;
  /** Sport (base v12) : temps (secondes) d'une série en distance, pour l'allure ; null ou absent = non noté */
  seconds?: number | null;
}

/**
 * Mode d'un exercice : charge et répétitions, durée (secondes), distance (mètres) ou intervalles
 * (séquence minutée, une seule « série »).
 */
export type ExerciseKind = "reps" | "duree" | "distance" | "intervalles";
export const EXERCISE_KINDS: readonly ExerciseKind[] = ["reps", "duree", "distance", "intervalles"];

/** Intervalle nommé (Effort, Récup, une posture…) et sa durée en secondes. */
export interface IntervalStep {
  name: string;
  sec: number;
}

/** Groupe répété : `repeat` × [étapes]. */
export interface IntervalGroup {
  repeat: number;
  steps: IntervalStep[];
}

/** Séquence d'intervalles : échauffement et retour au calme facultatifs (0 = aucun). */
export interface IntervalPlan {
  warmupSec: number;
  groups: IntervalGroup[];
  cooldownSec: number;
  /** Son des changements : bip (sport) ou gong (méditation) */
  sound: "bip" | "gong";
}

export interface Exercise {
  id: string;
  name: string;
  kind: ExerciseKind;
  /** Nombre de séries (au moins 1 ; toujours 1 en intervalles) */
  sets: number;
  /**
   * Nombre exact réglé à la main pour cette séance seulement, en semaine allégée (lot 57f) : il passe avant `sets`, qui
   * reste le nombre d'une semaine normale. Absent = pas réglé.
   */
  setsByHand?: number;
  /** Objectif par série : répétitions, secondes (durée et intervalles) ou mètres (distance) */
  target: number;
  /** Repos après chaque série, en secondes */
  restSec: number;
  /** Type de mesure où les séries sont notées */
  measureTypeId: string | null;
  /** Charge prévue (kg) en mode répétitions ; null ou absent = sans charge */
  load?: number | null;
  /**
   * Charge réglée à la main en préparant (lot 57b, `loadByHand`) : 'seance' = pour cette séance seulement ; sinon le
   * moment (« AAAA-MM-JJ HH:MM ») où elle l'a été pour toutes. Absent = pas réglée à la main.
   */
  loadSet?: string;
  /** Note libre (consigne, réglage de machine…) */
  note?: string;
  /** Séquence du mode intervalles */
  intervals?: IntervalPlan | null;
}

/** Modèle de séance : un nom et une liste ordonnée d'exercices. */
export interface Program {
  id: string;
  name: string;
  exercises: Exercise[];
  archived?: boolean;
  /**
   * Copie « juste aujourd'hui » d'un modèle : identifiant du modèle d'origine (copie cachée des listes).
   * Séance libre (lot P3b) : son propre identifiant — cachée des listes elle aussi, et modèle d'elle-même (`isFreeSession`).
   */
  sourceId?: string | null;
  /** Programme importé qui a créé ce modèle */
  planId?: string | null;
}

/** Séance réalisée (une par bloc) : commencée à la première série, finie à la dernière. */
export interface Workout {
  id: string;
  slotId: string;
  date: DayKey;
  programId: string | null;
  planId: string | null;
  /** Durée totale en secondes ; null tant que la séance n'est pas finie */
  durationSec: number | null;
  /** Ressenti de l'effort, de 1 à 10 ; null = non noté */
  rpe: number | null;
  /** Note de séance ; null = jamais saisie, '' = effacée */
  note?: string | null;
  /** Repos en cours entre deux séries (heure de fin et durée prévue, en ms) ; null = aucun */
  rest?: { endAt: number; totalMs: number } | null;
  /** Prévu au moment de la séance (lot 33), que son modèle change ou non ensuite ; null = séance d'avant, inconnu */
  planned?: PlannedExercise[] | null;
}

/** Exercice prévu d'une séance, gardé avec elle ; `typeId` a pu être fusionné depuis (`mergedInto`). */
export type PlannedExercise = Pick<Exercise, "kind" | "sets" | "target"> & { typeId: string; load: number | null };

/** Programme importé : plan de plusieurs semaines qui a créé des blocs Séance. */
export interface Plan {
  id: string;
  name: string;
  weeks: number;
  /** Lundi de la semaine 1 */
  start: DayKey;
  /** Semaines deload (1 = première semaine) : une série de moins par exercice (P3a) */
  deloadWeeks?: number[];
  /** Retiré : ses blocs à venir ont été supprimés */
  removed?: boolean;
}

/** Instantané des données nécessaire aux calculs. */
/** Cause d'un échec (lot 45a2). */
export interface Cause {
  id: string;
  name: string;
  /** Rang à usage égal : les siennes (négatif, la plus récente d'abord), puis celles de départ */
  position: number;
  /** Jour où elle a été dite réglée ; null = proposée le soir */
  settledOn: DayKey | null;
}

/** Tâche « à caler » : une semaine, pas encore de jour (lot 63b). */
export interface WeekTask {
  id: string;
  /** Lundi de sa semaine */
  week: DayKey;
  title: string;
}

export interface Data {
  habits: Habit[];
  /** date → ids des habitudes cochées ce jour-là */
  checks: Record<DayKey, string[]>;
  /** date → habitude cochée → heure "HH:MM", seulement si elle a été faite avec l'appli (base v24) */
  checkTimes: Record<DayKey, Record<string, string>>;
  /** date → ids des habitudes notées en échec ce jour-là, jamais aussi dans `checks` (base v24) */
  fails: Record<DayKey, string[]>;
  /** date → blocs Séance notés en échec le soir (base v25) ; à lire avec `eveningSessions`, qui écarte une séance faite depuis */
  sessionFails: Record<DayKey, string[]>;
  /** date → habitude ou bloc en échec → causes choisies (base v25) */
  failCauses: Record<DayKey, Record<string, string[]>>;
  /** Causes d'échec, réglées comprises (base v25) */
  causes: Cause[];
  rules: RecurringRule[];
  /** date → créneaux enregistrés ce jour-là */
  slots: Record<DayKey, Slot[]>;
  journal: Record<DayKey, JournalEntry>;
  goals: Goal[];
  reviews: Record<DayKey, WeeklyReview>;
  /** Tâches d'une semaine sans jour, dans l'ordre de l'ajout (base v33) */
  weekTasks: WeekTask[];
  /** date du réveil → nuit */
  sleep: Record<DayKey, SleepEntry>;
  /** date → matin (énergie, priorité, réponses) */
  morning: Record<DayKey, MorningEntry>;
  /** date → heure de validation du planning du jour ("YYYY-MM-DD HH:MM:SS") */
  plans: Record<DayKey, string>;
  /** date → notes rapides, dans l'ordre de l'heure */
  notes: Record<DayKey, DayNote[]>;
  /** date → jour off ou de vacances */
  daysOff: Record<DayKey, DayOffKind>;
  /** Types de mesure, archivés compris (l'historique doit rester lisible) */
  measureTypes: MeasureType[];
  /** date → mesures, dans l'ordre de l'heure */
  measures: Record<DayKey, Measure[]>;
  /** date → blocs répétés retirés « juste aujourd'hui » (absents de `slots`) */
  skipped: Record<DayKey, Slot[]>;
  /** Programmes de séance, archivés compris (un bloc peut encore en dépendre) */
  programs: Program[];
  /** Catégories des blocs, archivées comprises, dans l'ordre */
  categories: Category[];
  /** Séances réalisées ou en cours (base v12) */
  workouts: Workout[];
  /** Programmes importés, retirés compris (base v12) */
  imports: Plan[];
  /** Bloc-notes, dans l'ordre de création (base v18) */
  notepad: NotepadNote[];
  /** date → étapes « pratique » de la routine du matin faites ce jour-là (base v23) */
  routineChecks: Record<DayKey, string[]>;
  /** date → étapes de la routine telle qu'elle était ce jour-là (base v23) ; absent = pas de routine ce jour-là */
  routineDays: Record<DayKey, RoutineDayStep[]>;
}
