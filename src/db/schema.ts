import type { SQLiteDatabase } from 'expo-sqlite';

import { toKey } from '@/logic';

import { foldDeloadModels } from './deload';
import { joinPlan } from './plan-join';
import { inTransaction } from './serial';

/**
 * Version du schéma. Pour une évolution : incrémenter, puis ajouter un bloc
 * `if (version < N)` dans migrate(). Ne jamais modifier un bloc déjà publié.
 */
export const DB_VERSION = 35;

/** Lot 62b bis : anciens noms des composantes d'objectifs, à la migration v32 et en restaurant une sauvegarde d'avant. */
export const RENAMED_AREAS = `
  UPDATE star_goals SET area = 'Travail' WHERE area = 'TSSR';
  UPDATE star_goals SET area = 'Finances' WHERE area = 'Argent';
  UPDATE star_goals SET area = 'Perso' WHERE area = 'Autre';`;

export async function migrate(db: SQLiteDatabase): Promise<void> {
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version ?? 0;
  if (version >= DB_VERSION) return;

  if (version < 1) {
    await db.execAsync(`
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS habits (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        per_week INTEGER NOT NULL DEFAULT 7,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS habit_checks (
        habit_id TEXT NOT NULL,
        date TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (habit_id, date)
      );
      CREATE INDEX IF NOT EXISTS idx_checks_date ON habit_checks(date);

      CREATE TABLE IF NOT EXISTS recurring_rules (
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

      CREATE TABLE IF NOT EXISTS slots (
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
      CREATE INDEX IF NOT EXISTS idx_slots_date ON slots(date);

      CREATE TABLE IF NOT EXISTS journal_entries (
        date TEXT PRIMARY KEY NOT NULL,
        mood INTEGER CHECK (mood BETWEEN 0 AND 4),
        energy INTEGER CHECK (energy BETWEEN 0 AND 4),
        text TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS goals (
        id TEXT PRIMARY KEY NOT NULL,
        level TEXT NOT NULL CHECK (level IN ('annuel', 'mensuel', 'hebdo')),
        parent_id TEXT,
        title TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('habit', 'manual')),
        habit_id TEXT,
        current REAL NOT NULL DEFAULT 0,
        target REAL NOT NULL,
        unit TEXT NOT NULL DEFAULT '',
        step REAL NOT NULL DEFAULT 1,
        period_start TEXT NOT NULL,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS weekly_reviews (
        week_start TEXT PRIMARY KEY NOT NULL,
        good TEXT NOT NULL DEFAULT '',
        hard TEXT NOT NULL DEFAULT '',
        change TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
    `);
  }

  if (version < 2) {
    // Durée des challenges : dernier jour inclus, NULL = sans limite.
    await db.execAsync('ALTER TABLE goals ADD COLUMN end_date TEXT');
  }

  if (version < 3) {
    // Sommeil : une nuit par jour de réveil.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS sleep_entries (
        date TEXT PRIMARY KEY NOT NULL,
        bed_time TEXT NOT NULL,
        wake_time TEXT NOT NULL,
        quality INTEGER CHECK (quality BETWEEN 0 AND 4),
        awakenings INTEGER CHECK (awakenings >= 0),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  }

  if (version < 4) {
    // Matin : humeur au réveil (l'entrée du journal devient celle du soir), et planning du jour validé.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS morning_entries (
        date TEXT PRIMARY KEY NOT NULL,
        mood INTEGER CHECK (mood BETWEEN 0 AND 4),
        energy INTEGER CHECK (energy BETWEEN 0 AND 4),
        note TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS day_plans (
        date TEXT PRIMARY KEY NOT NULL,
        validated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  }

  if (version < 5) {
    // Notes rapides prises dans la journée.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS day_notes (
        id TEXT PRIMARY KEY NOT NULL,
        date TEXT NOT NULL,
        time TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS day_notes_date ON day_notes (date);
    `);
  }

  if (version < 6) {
    // Questions guidées du matin : la note devient « Ma priorité du jour » ; réponses aux autres
    // questions (JSON { idQuestion: texte }) et bilan du soir sur la priorité (0 non, 1 en partie, 2 tenue).
    await db.execAsync(`
      ALTER TABLE morning_entries ADD COLUMN answers TEXT NOT NULL DEFAULT '{}';
      ALTER TABLE morning_entries ADD COLUMN priority_kept INTEGER CHECK (priority_kept BETWEEN 0 AND 2);
    `);
  }

  if (version < 7) {
    // Aube, appli unique de la journée : blocs typés, avec ou sans heure, rappel avant le bloc ;
    // règles liées au travail mises en pause les jours off ; mesures chiffrées dans une table commune.
    // « Sans heure » : une colonne untimed (heures laissées vides) plutôt qu'une reconstruction des
    // tables, pour ne jamais recopier les données existantes. Tout le bloc passe ou rien ne change.
    await inTransaction(db, async () => {
      await db.execAsync(`
        ALTER TABLE slots ADD COLUMN kind TEXT NOT NULL DEFAULT 'tache' CHECK (kind IN ('routine', 'seance', 'rdv', 'tssr', 'tache'));
        ALTER TABLE slots ADD COLUMN untimed INTEGER NOT NULL DEFAULT 0 CHECK (untimed IN (0, 1));
        ALTER TABLE slots ADD COLUMN reminder_min INTEGER CHECK (reminder_min IS NULL OR reminder_min >= 0);

        ALTER TABLE recurring_rules ADD COLUMN kind TEXT NOT NULL DEFAULT 'tache' CHECK (kind IN ('routine', 'seance', 'rdv', 'tssr', 'tache'));
        ALTER TABLE recurring_rules ADD COLUMN untimed INTEGER NOT NULL DEFAULT 0 CHECK (untimed IN (0, 1));
        ALTER TABLE recurring_rules ADD COLUMN reminder_min INTEGER CHECK (reminder_min IS NULL OR reminder_min >= 0);
        ALTER TABLE recurring_rules ADD COLUMN work INTEGER NOT NULL DEFAULT 0 CHECK (work IN (0, 1));

        CREATE TABLE IF NOT EXISTS days_off (
          date TEXT PRIMARY KEY NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('off', 'vacances')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS measure_types (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          unit TEXT NOT NULL DEFAULT '',
          kind TEXT NOT NULL CHECK (kind IN ('nombre', 'duree', 'echelle')),
          archived INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS measures (
          id TEXT PRIMARY KEY NOT NULL,
          date TEXT NOT NULL,
          type_id TEXT NOT NULL,
          value REAL NOT NULL,
          time TEXT NOT NULL,
          slot_id TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_measures_date ON measures (date);
        CREATE INDEX IF NOT EXISTS idx_measures_type ON measures (type_id);

        PRAGMA user_version = 7;
      `);
    });
  }

  if (version < 8) {
    // Écran Aujourd'hui : un bloc répété retiré « juste aujourd'hui » reste en base, marqué skipped
    // (sinon la répétition le recréerait aussitôt) ; mesures à noter dans un bloc (ids JSON des types).
    await inTransaction(db, async () => {
      await db.execAsync(`
        ALTER TABLE slots ADD COLUMN skipped INTEGER NOT NULL DEFAULT 0 CHECK (skipped IN (0, 1));
        ALTER TABLE slots ADD COLUMN measure_ids TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE recurring_rules ADD COLUMN measure_ids TEXT NOT NULL DEFAULT '[]';
        PRAGMA user_version = 8;
      `);
    });
  }

  if (version < 9) {
    // Séances : un programme (nom) et ses exercices ordonnés (répétitions ou durée, séries, objectif
    // par série, repos propre). Chaque exercice note ses séries dans un type de mesure (measure_type_id).
    // Un bloc ou une règle de type Séance peut être lié à un programme (program_id).
    await inTransaction(db, async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS programs (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS program_exercises (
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
        CREATE INDEX IF NOT EXISTS idx_exercises_program ON program_exercises (program_id, position);

        ALTER TABLE slots ADD COLUMN program_id TEXT;
        ALTER TABLE recurring_rules ADD COLUMN program_id TEXT;
        PRAGMA user_version = 9;
      `);
    });
  }

  if (version < 10) {
    // Priorité du jour épinglée sur un bloc du planning (identifiant du créneau) ; l'ancienne priorité
    // écrite reste dans `note` et reste lisible.
    await inTransaction(db, async () => {
      await db.execAsync(`
        ALTER TABLE morning_entries ADD COLUMN priority_slot TEXT;
        PRAGMA user_version = 10;
      `);
    });
  }

  if (version < 11) {
    // Lot 3, planning du jour : catégories colorées (Travail, Sport, Perso, TSSR, éditables) pour les blocs
    // et les blocs répétés ; description commune d'un bloc répété (note) ; tâches sans heure reportées au
    // lendemain (carried = nombre de jours de report). carry_from : seules les tâches datées d'après cette
    // mise à jour sont reportées (sinon toutes les vieilles tâches oubliées arriveraient d'un coup).
    // Les blocs existants de type TSSR et Séance reçoivent la catégorie TSSR et Sport.
    await inTransaction(db, async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS categories (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          color TEXT NOT NULL,
          position INTEGER NOT NULL DEFAULT 0,
          archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT OR IGNORE INTO categories (id, name, color, position) VALUES
          ('cat-travail', 'Travail', '#4F8EF7', 0),
          ('cat-sport', 'Sport', '#3DDC84', 1),
          ('cat-perso', 'Perso', '#B57BFF', 2),
          ('cat-tssr', 'TSSR', '#FF8A3D', 3);

        ALTER TABLE slots ADD COLUMN category_id TEXT;
        ALTER TABLE slots ADD COLUMN carried INTEGER NOT NULL DEFAULT 0 CHECK (carried >= 0);
        ALTER TABLE recurring_rules ADD COLUMN category_id TEXT;
        ALTER TABLE recurring_rules ADD COLUMN note TEXT NOT NULL DEFAULT '';

        UPDATE slots SET category_id = 'cat-tssr' WHERE kind = 'tssr';
        UPDATE slots SET category_id = 'cat-sport' WHERE kind = 'seance';
        UPDATE recurring_rules SET category_id = 'cat-tssr' WHERE kind = 'tssr';
        UPDATE recurring_rules SET category_id = 'cat-sport' WHERE kind = 'seance';

        INSERT OR IGNORE INTO settings (key, value) VALUES ('carry_from', date('now', 'localtime'));
        PRAGMA user_version = 11;
      `);
    });
  }

  if (version < 12) {
    // Lot 4, sport : exercices en charge et répétitions, durée, distance (mètres) ou intervalles (séquence JSON),
    // avec charge prévue et note. SQLite ne sait pas élargir une contrainte CHECK : la table des exercices est
    // reconstruite, chaque ligne recopiée telle quelle (mêmes identifiants, mêmes types de mesure).
    // Copie « juste aujourd'hui » d'un modèle (source_id) ; programmes importés (program_plans, plan_id) ;
    // charge et temps d'une série dans les mesures ; séance réalisée (workouts, une par bloc).
    await inTransaction(db, async () => {
      await db.execAsync(`
        CREATE TABLE program_exercises_v12 (
          id TEXT PRIMARY KEY NOT NULL,
          program_id TEXT NOT NULL,
          position INTEGER NOT NULL,
          name TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('reps', 'duree', 'distance', 'intervalles')),
          sets INTEGER NOT NULL CHECK (sets >= 1),
          target INTEGER NOT NULL CHECK (target >= 1),
          rest_sec INTEGER NOT NULL DEFAULT 0 CHECK (rest_sec >= 0),
          measure_type_id TEXT,
          load REAL CHECK (load IS NULL OR load >= 0),
          note TEXT NOT NULL DEFAULT '',
          intervals TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO program_exercises_v12 (id, program_id, position, name, kind, sets, target, rest_sec, measure_type_id, created_at)
          SELECT id, program_id, position, name, kind, sets, target, rest_sec, measure_type_id, created_at FROM program_exercises ORDER BY rowid;
        DROP TABLE program_exercises;
        ALTER TABLE program_exercises_v12 RENAME TO program_exercises;
        CREATE INDEX IF NOT EXISTS idx_exercises_program ON program_exercises (program_id, position);

        ALTER TABLE programs ADD COLUMN source_id TEXT;
        ALTER TABLE programs ADD COLUMN plan_id TEXT;
        ALTER TABLE measures ADD COLUMN load REAL;
        ALTER TABLE measures ADD COLUMN seconds INTEGER;
        ALTER TABLE slots ADD COLUMN plan_id TEXT;

        CREATE TABLE IF NOT EXISTS program_plans (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          weeks INTEGER NOT NULL CHECK (weeks >= 1),
          start_date TEXT NOT NULL,
          removed INTEGER NOT NULL DEFAULT 0 CHECK (removed IN (0, 1)),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS workouts (
          id TEXT PRIMARY KEY NOT NULL,
          slot_id TEXT NOT NULL UNIQUE,
          date TEXT NOT NULL,
          program_id TEXT,
          plan_id TEXT,
          started_ms INTEGER NOT NULL,
          duration_sec INTEGER CHECK (duration_sec IS NULL OR duration_sec >= 0),
          rpe INTEGER CHECK (rpe IS NULL OR rpe BETWEEN 1 AND 10),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_workouts_date ON workouts (date);

        PRAGMA user_version = 12;
      `);
    });
  }

  if (version < 13) {
    // Chantier Séances, S2 : note « pour la prochaine fois » laissée en fin de séance. NULL = jamais saisie
    // (la note de la séance précédente du même modèle est alors reprise) ; '' = effacée volontairement.
    await inTransaction(db, async () => {
      await db.execAsync(`
        ALTER TABLE workouts ADD COLUMN note TEXT;
        PRAGMA user_version = 13;
      `);
    });
  }

  if (version < 14) {
    // Lot 15 : trois types de bloc seulement (Tâche, RDV, Séance). Les blocs TSSR et Routine deviennent des
    // tâches et gardent leur catégorie ; un bloc TSSR sans catégorie reçoit la catégorie TSSR.
    await inTransaction(db, async () => {
      await db.execAsync(`${KINDS_TO_TASKS}
        PRAGMA user_version = 14;
      `);
    });
  }

  if (version < 15) {
    // Lot 15c : un exercice fusionné dans un autre garde son nom, archivé, avec l'exercice qui l'a repris :
    // un import qui le nomme encore note ses séries dans l'exercice gardé.
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(measure_types)');
      if (!cols.some((c) => c.name === 'merged_into')) await db.execAsync('ALTER TABLE measure_types ADD COLUMN merged_into TEXT;');
      await db.execAsync('PRAGMA user_version = 15;');
    });
  }

  if (version < 16) {
    // Lot 18 : une tâche peut lancer une pratique d'une tuile Séances (« meditation:med-10 », tuile:préréglage).
    await inTransaction(db, async () => {
      for (const t of ['slots', 'recurring_rules']) {
        const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${t})`);
        if (!cols.some((c) => c.name === 'practice')) await db.execAsync(`ALTER TABLE ${t} ADD COLUMN practice TEXT;`);
      }
      await db.execAsync('PRAGMA user_version = 16;');
    });
  }

  if (version < 17) {
    // Repos entre deux séries gardé dans la séance (heure de fin et durée prévue, en ms) : il survit à un
    // changement d'écran, au passage en arrière-plan et à la fermeture de l'appli. NULL = pas de repos en cours.
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(workouts)');
      if (!cols.some((c) => c.name === 'rest_end_ms')) await db.execAsync('ALTER TABLE workouts ADD COLUMN rest_end_ms INTEGER;');
      if (!cols.some((c) => c.name === 'rest_total_ms')) await db.execAsync('ALTER TABLE workouts ADD COLUMN rest_total_ms INTEGER;');
      await db.execAsync('PRAGMA user_version = 17;');
    });
  }

  if (version < 18) {
    // Lot 23 : bloc-notes, notes libres à part des notes du jour (texte et cases à cocher, une par ligne).
    // Horodatages à l'heure du téléphone ("YYYY-MM-DD HH:MM:SS"), écrits par l'appli.
    await inTransaction(db, async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS notepad_notes (
          id TEXT PRIMARY KEY NOT NULL,
          icon TEXT,
          title TEXT NOT NULL DEFAULT '',
          body TEXT NOT NULL DEFAULT '',
          pinned INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS notepad_notes_updated ON notepad_notes (updated_at);
        PRAGMA user_version = 18;
      `);
    });
  }

  if (version < 19) {
    // Lot P3a : semaines deload d'un programme (numéros en JSON), recopiées sur ses séances non commencées ; les
    // modèles « deload » en double d'un modèle normal sont archivés, leurs séances à venir passent sur le normal.
    await inTransaction(db, async () => {
      for (const [table, col, def] of [
        ['program_plans', 'deload_weeks', "TEXT NOT NULL DEFAULT '[]'"],
        ['slots', 'deload', 'INTEGER NOT NULL DEFAULT 0'],
      ]) {
        const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
        if (!cols.some((c) => c.name === col)) await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
      }
      await foldDeloadModels(db, toKey(new Date()));
      await db.execAsync('PRAGMA user_version = 19;');
    });
  }

  if (version < 20) {
    // Lot P3b : type d'un exercice (Push, Pull, Jambes, Gainage, Cardio). NULL = pas choisi, deviné d'après le nom.
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(measure_types)');
      if (!cols.some((c) => c.name === 'exercise_type')) await db.execAsync('ALTER TABLE measure_types ADD COLUMN exercise_type TEXT;');
      await db.execAsync('PRAGMA user_version = 20;');
    });
  }

  if (version < 21) {
    // Lot 31b : ce qu'une fusion d'exercices a déplacé (JSON, sur l'exercice disparu), pour pouvoir l'annuler.
    // NULL = pas fusionné, ou fusionné avant ce lot (pas d'annulation).
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(measure_types)');
      if (!cols.some((c) => c.name === 'merge_log')) await db.execAsync('ALTER TABLE measure_types ADD COLUMN merge_log TEXT;');
      await db.execAsync('PRAGMA user_version = 21;');
    });
  }

  if (version < 22) {
    // Lot 33 : prévu de la séance (JSON : exercices, séries, objectif, charge), gardé avec elle, pour qu'il ne change
    // pas quand son modèle est modifié ensuite. NULL = séance d'avant ce lot, prévu inconnu.
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(workouts)');
      if (!cols.some((c) => c.name === 'planned')) await db.execAsync('ALTER TABLE workouts ADD COLUMN planned TEXT;');
      await db.execAsync('PRAGMA user_version = 22;');
    });
  }

  if (version < 23) {
    // Lot 44a : routine du matin. Pratiques faites (les habitudes, le check-in et les séances ont déjà leur trace),
    // routine telle qu'elle était chaque jour (JSON : étapes et noms), et étape dont un bloc Séance est l'exécution.
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(slots)');
      if (!cols.some((c) => c.name === 'routine_step')) await db.execAsync('ALTER TABLE slots ADD COLUMN routine_step TEXT;');
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS routine_checks (
          date TEXT NOT NULL,
          step_id TEXT NOT NULL,
          PRIMARY KEY (date, step_id)
        );
        CREATE TABLE IF NOT EXISTS routine_days (
          date TEXT PRIMARY KEY NOT NULL,
          steps TEXT NOT NULL
        );
        PRAGMA user_version = 23;
      `);
    });
  }

  if (version < 24) {
    // Lot 45a1 : échecs d'habitude notés le soir, à part des coches (un jour sans l'un ni l'autre : pas noté), et
    // heure d'une habitude faite avec l'appli ("HH:MM", heure du téléphone). NULL = cochée à la main, ou avant ce lot.
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(habit_checks)');
      if (!cols.some((c) => c.name === 'at')) await db.execAsync('ALTER TABLE habit_checks ADD COLUMN at TEXT;');
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS habit_fails (
          habit_id TEXT NOT NULL,
          date TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (habit_id, date)
        );
        PRAGMA user_version = 24;
      `);
    });
  }

  if (version < 25) {
    // Lot 45a2 : séances notées en échec le soir, et causes des échecs, à part des #étiquettes des notes. `target_id` :
    // l'habitude ou le bloc Séance. Une cause réglée garde son historique ; `settled_on` NULL = proposée le soir.
    await inTransaction(db, async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS session_fails (
          slot_id TEXT NOT NULL,
          date TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          PRIMARY KEY (slot_id, date)
        );
        CREATE TABLE IF NOT EXISTS causes (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          position INTEGER NOT NULL DEFAULT 0,
          settled_on TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS fail_causes (
          date TEXT NOT NULL,
          target_id TEXT NOT NULL,
          cause_id TEXT NOT NULL,
          PRIMARY KEY (date, target_id, cause_id)
        );
        ${DEFAULT_CAUSES}
        PRAGMA user_version = 25;
      `);
    });
  }

  if (version < 26) {
    // Lot 57b : charge réglée à la main en préparant, qui passe avant celle de la dernière fois. 'seance' : pour cette
    // séance seulement ; « AAAA-MM-JJ HH:MM » : réglée à ce moment pour toutes, jusqu'à la prochaine fois où elle est faite.
    // NULL = pas réglée à la main.
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(program_exercises)');
      if (!cols.some((c) => c.name === 'load_set')) await db.execAsync('ALTER TABLE program_exercises ADD COLUMN load_set TEXT;');
      await db.execAsync('PRAGMA user_version = 26;');
    });
  }

  if (version < 27) {
    // Lot 58c : retex d'un exercice, une phrase pour la prochaine fois. '' = aucun.
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(measure_types)');
      if (!cols.some((c) => c.name === 'retex')) await db.execAsync("ALTER TABLE measure_types ADD COLUMN retex TEXT NOT NULL DEFAULT '';");
      await db.execAsync('PRAGMA user_version = 27;');
    });
  }

  if (version < 28) {
    // Lot 56b : « après quoi » (sans « après »), paliers (NULL = aucun), début du chemin s'il est reparti à zéro, ancrée
    // au moment d'une modification, et jours d'arrêt en JSON ([{from, to}], `to` null : encore arrêtée).
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(habits)');
      const add = async (name: string, type: string) => {
        if (!cols.some((c) => c.name === name)) await db.execAsync(`ALTER TABLE habits ADD COLUMN ${name} ${type};`);
      };
      await add('after_what', "TEXT NOT NULL DEFAULT ''");
      await add('ramp_from', 'INTEGER');
      await add('ramp_to', 'INTEGER');
      await add('unit', "TEXT NOT NULL DEFAULT ''");
      await add('path_from', 'TEXT');
      await add('anchored', 'INTEGER NOT NULL DEFAULT 0');
      await add('pauses', "TEXT NOT NULL DEFAULT ''");
      await db.execAsync(`${STOPPED_SINCE} PRAGMA user_version = 28;`);
    });
  }

  if (version < 29) {
    // Lot 57f : nombre exact de séries réglé à la main pour une séance allégée. NULL = pas réglé : les réglages d'avant
    // restent allégés, comme ils l'étaient.
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(program_exercises)');
      if (!cols.some((c) => c.name === 'sets_by_hand')) await db.execAsync('ALTER TABLE program_exercises ADD COLUMN sets_by_hand INTEGER;');
      await db.execAsync('PRAGMA user_version = 29;');
    });
  }

  if (version < 30) {
    // Lot 53, tâches en retard : prévue exprès pour un jour (0 pour celles d'avant, comptées comme notées à la volée), jour
    // prévu au départ, nombre de reports, premier jour manqué ; copie d'une tâche à heure fixe ratée, et ratée déjà copiée.
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(slots)');
      const add = async (name: string, type: string) => {
        if (!cols.some((c) => c.name === name)) await db.execAsync(`ALTER TABLE slots ADD COLUMN ${name} ${type};`);
      };
      await add('placed', 'INTEGER NOT NULL DEFAULT 0');
      await add('origin', 'TEXT');
      await add('postponed', 'INTEGER NOT NULL DEFAULT 0');
      await add('carried_from', 'TEXT');
      await add('copy_of', 'TEXT');
      await add('copied', 'INTEGER NOT NULL DEFAULT 0');
      await db.execAsync('PRAGMA user_version = 30;');
    });
  }

  if (version < 31) {
    // Lot 62a : objectifs en ligne d'arrivée, leurs étapes et leurs chiffres notés à la main. L'ancienne table `goals`
    // (année / mois / semaine, habitudes, challenges) n'est plus lue mais reste, et reste sauvegardée.
    await inTransaction(db, async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS star_goals (
          id TEXT PRIMARY KEY NOT NULL,
          title TEXT NOT NULL,
          area TEXT NOT NULL,
          target REAL,
          unit TEXT NOT NULL DEFAULT '',
          due TEXT,
          type_id TEXT,
          created_on TEXT NOT NULL,
          archived INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS goal_steps (
          id TEXT PRIMARY KEY NOT NULL,
          goal_id TEXT NOT NULL,
          title TEXT NOT NULL,
          done_on TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS goal_amounts (
          id TEXT PRIMARY KEY NOT NULL,
          goal_id TEXT NOT NULL,
          date TEXT NOT NULL,
          amount REAL NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        PRAGMA user_version = 31;
      `);
    });
  }

  if (version < 32) {
    // Lot 62b bis : point de départ d'un objectif (un poids qui doit baisser), et nouveaux noms des composantes.
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(star_goals)');
      if (!cols.some((c) => c.name === 'start')) await db.execAsync('ALTER TABLE star_goals ADD COLUMN start REAL;');
      await db.execAsync(`${RENAMED_AREAS} PRAGMA user_version = 32;`);
    });
  }

  if (version < 33) {
    // Lot 63b : tâches d'une semaine sans jour (« À caler cette semaine »). Calée, une tâche devient un bloc et quitte cette table.
    await inTransaction(db, async () => {
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS week_tasks (
          id TEXT PRIMARY KEY NOT NULL,
          week TEXT NOT NULL,
          title TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        PRAGMA user_version = 33;
      `);
    });
  }

  if (version < 34) {
    // Lot 65a : les séances ajoutées à la main avec une séance du programme en cours lui reviennent.
    await inTransaction(db, async () => {
      await joinPlan(db);
      await db.execAsync('PRAGMA user_version = 34;');
    });
  }

  if (version < 35) {
    // Lot 62e2 : habitude qui mène à l'objectif, et premier jour de son plan. NULL = aucune.
    await inTransaction(db, async () => {
      const cols = await db.getAllAsync<{ name: string }>('PRAGMA table_info(star_goals)');
      for (const name of ['habit_id', 'habit_from']) if (!cols.some((c) => c.name === name)) await db.execAsync(`ALTER TABLE star_goals ADD COLUMN ${name} TEXT;`);
      await db.execAsync('PRAGMA user_version = 35;');
    });
  }

  await db.execAsync(`PRAGMA user_version = ${DB_VERSION}`);
}

/**
 * Habitudes arrêtées avant le lot 56b : l'arrêt date de leur dernière modification. Sert à la migration v28 et après la
 * restauration d'une sauvegarde plus ancienne.
 */
export const STOPPED_SINCE = `
  UPDATE habits SET pauses = '[{"from":"' || date(updated_at, 'localtime') || '","to":null}]' WHERE archived = 1 AND pauses = '' AND date(updated_at) IS NOT NULL;
`;

/**
 * Lot 15 : blocs et répétitions de type TSSR ou Routine passés en Tâche (catégorie TSSR pour un bloc TSSR qui
 * n'en a pas). Sert à la migration v14 et après la restauration d'une sauvegarde plus ancienne.
 */
export const KINDS_TO_TASKS = `
  UPDATE slots SET category_id = 'cat-tssr' WHERE kind = 'tssr' AND category_id IS NULL;
  UPDATE recurring_rules SET category_id = 'cat-tssr' WHERE kind = 'tssr' AND category_id IS NULL;
  UPDATE slots SET kind = 'tache' WHERE kind IN ('tssr', 'routine');
  UPDATE recurring_rules SET kind = 'tache' WHERE kind IN ('tssr', 'routine');
`;

/** Causes d'échec de départ (lot 45a2). Sert à la migration v25 et après la restauration d'une sauvegarde plus ancienne. */
export const DEFAULT_CAUSES = `
  INSERT OR IGNORE INTO causes (id, name, position) VALUES
    ('cause-telephone', 'téléphone', 0),
    ('cause-fatigue', 'fatigue', 1),
    ('cause-flemme', 'flemme', 2),
    ('cause-organisation', 'mal organisé', 3);
`;
