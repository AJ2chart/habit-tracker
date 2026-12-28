import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { LineIcon } from '@/components/line-icon';
import { openExercises, openPlanned } from '@/components/session/open-exercises';
import { SessionSheet } from '@/components/session/session-sheet';
import { JournalScreen } from '@/components/today/journal-screen';
import { LastNote } from '@/components/today/last-note';
import { DayActivities } from '@/components/today/day-activities';
import { MorningEntryCard } from '@/components/today/morning-entry-card';
import { NotesSheet } from '@/components/today/notes-card';
import { PracticeSheet } from '@/components/today/practice-sheet';
import { Head, LateSection, NotesFold, TasksSection } from '@/components/today/day-lists';
import { PrepareScreen } from '@/components/today/prepare-screen';
import { Sky, SkyTitle } from '@/components/today/sky';
import { SkyScreen } from '@/components/today/sky-screen';
import { HabitSheet, type HabitTarget } from '@/components/habits/habit-sheet';
import { Button, Screen, TextButton } from '@/components/ui';
import { EnergyLabels, MoodColors, MoodLabels, Radius, Spacing } from '@/constants/theme';
import {
  addFailCause,
  addNote,
  addSlot,
  carryOverTasks,
  deleteNote,
  deleteSleep,
  ensureOccurrences,
  attachDoneBlocks,
  openRoutineSession,
  saveJournal,
  saveMorning,
  saveRoutineDay,
  saveSleep,
  setFailCause,
  setHabitState,
  setRoutineStepDone,
  setSessionState,
  setSlotDone,
  settleCause,
  updateNote,
  updateSlotBlock,
} from '@/db/actions';
import { addQuickNote } from '@/db/quick-note';
import { ExactAlarmSheet, WakeScreenSheet } from '@/components/today/alarm-sheet';
import { loadSettings, saveSettings } from '@/db/settings';
import { useAppData } from '@/hooks/use-app-data';
import { useBlockEditor } from '@/hooks/use-block-editor';
import { useMinute } from '@/hooks/use-minute';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  addDays,
  backupReminder,
  canCatchUp,
  dayArc,
  dayHero,
  dayItems,
  dayMoments,
  dayRoutine,
  formatDuration,
  findWidgetBlock,
  fromKey,
  isChallengeEnded,
  isEveningWritten,
  isMorningEntryDone,
  lastEvening,
  isRoutine,
  isRoutineCurrent,
  mondayOf,
  morningChecklist,
  isSessionRunning,
  opensSession,
  plannedOpening,
  nowHM,
  parseMorningSettings,
  parseTiles,
  practicePreset,
  PREPARE_DONE_KEY,
  PREPARE_KEPT_KEY,
  keepTask,
  keptTasks,
  splitLate,
  preparedOf,
  presetScreen,
  doneBeforeRoutine,
  eveningCauses,
  eveningHabits,
  eveningSessions,
  routineSnapshot,
  slotChecks,
  stepOpens,
  tapChecks,
  sameDayLastYear,
  skyState,
  sleepMinutes,
  sortSlots,
  topTags,
  withLate,
  type Activity,
  type Habit,
  type MorningItem,
  type Slot,
  notepadOfDay,
} from '@/logic';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** En dessous de cette largeur, la date de l'en-tête s'abrège. */
const NARROW = 380;
/** Gris clair des commandes posées sur le ciel (plus clair que `textSecondary` : le ciel de jour est lumineux). */
const SOFT = '#D5D1C7';

export default function TodayScreen() {
  const c = useTheme();
  const { width } = useWindowDimensions();
  const { db, data, today, reload } = useAppData();
  const now = useMinute(data);
  const [picked, setPicked] = useState<string | null>(null);
  /** Éditeur de bloc ouvert (nouveau bloc ou bloc existant), partagé avec l'onglet Séances */
  const { setEditor, slotPanel, latePanel, sheet: blockSheet, undoBar } = useBlockEditor();
  /** Fiche du bloc Séance ouverte (identifiant du bloc) : relue dans les données pour rester à jour. */
  const [sessionId, setSessionId] = useState<string | null>(null);
  /** Lot 18 : bloc avec pratique dont le détail est ouvert (« Lancer », « Modifier le bloc ») */
  const [practiceId, setPracticeId] = useState<string | null>(null);
  const [habitForm, setHabitForm] = useState<HabitTarget | null>(null);
  /** Ouvert en plein écran : 'checkin', 'journal', 'hier' (journal de la veille, oublié, après le check-in ; lot 45b1) ou 'prepare' (lot 54a) */
  const [openKey, setOpenKey] = useState<string | null>(null);
  /** Check-in ouvert en modification (lien « Modifier ») */
  const [checkInEditing, setCheckInEditing] = useState(false);
  /** Menu d'appui long ouvert : bloc, tâche ou étape de la routine (lot 52) */
  const [menu, setMenu] = useState<Panel | null>(null);
  /** Feuille des notes : ouverte par « + Note » (clavier sur la nouvelle note) ou par la ligne du bas */
  const [notesOpen, setNotesOpen] = useState<'new' | 'list' | null>(null);
  /** Note ouverte en modification depuis l'aperçu */
  const [notesEdit, setNotesEdit] = useState<string | null>(null);
  const [settings, setSettings] = useState<Record<string, string>>({});
  /** Rappel de sauvegarde (lot 36a) : calculé une fois les réglages lus, pour ne pas s'afficher à tort au lancement. */
  const [backupLine, setBackupLine] = useState<string | null>(null);
  const [settingsRead, setSettingsRead] = useState(false);
  const applySettings = useCallback((s: Record<string, string>) => {
    setSettings(s);
    setSettingsRead(true);
    setBackupLine(backupReminder(s.last_backup));
  }, []);
  useEffect(() => {
    // Réglages illisibles : l'écran s'affiche quand même, sans eux.
    void loadSettings(db).then(applySettings, () => setSettingsRead(true));
  }, [db, data, applySettings]);
  // Retour depuis Réglages (routine du matin changée) : relit les réglages.
  useFocusEffect(
    useCallback(() => {
      void loadSettings(db).then(applySettings);
      // Séance ou pratique lancée depuis « Prépare ta journée » : sa fenêtre se ferme, sinon elle cacherait l'écran ouvert.
      return () => setOpenKey((k) => (k === 'prepare' ? null : k));
    }, [db, applySettings]),
  );

  // Jour demandé depuis un autre onglet (Journal) : ?day=YYYY-MM-DD, t = horodatage pour rouvrir le même jour.
  // Widgets Android : « + Note » (?note=1) ouvre la saisie d'une note du jour, clavier sorti ; « + Tâche » (?task=1)
  // ouvre le jour même et le champ « Ajouter une tâche », curseur dedans ; toucher un bloc (?day=…&block=…) ouvre ce bloc
  // (w=1 : lien venu d'un widget). Lot 19d, widget Journée étroit : « + » (?add=1) ouvre la fiche « Nouveau bloc »
  // sur le jour même ; une habitude (?habits=1) ouvre le journal du soir du jour même (lot 45a3). Effacés une fois lus,
  // pour qu'un même toucher rouvre.
  const params = useLocalSearchParams<{ day?: string; t?: string; note?: string; task?: string; add?: string; habits?: string; block?: string; w?: string }>();
  const [widgetBlock, setWidgetBlock] = useState<{ day: string; key: string } | null>(null);
  /** Demande de curseur dans « Ajouter une tâche » (widget « + Tâche ») : remise à false une fois servie. */
  const [taskFocus, setTaskFocus] = useState(false);
  const taskFocused = useCallback(() => setTaskFocus(false), []);
  /** Journal demandé par le widget : ouvert une fois revenu au jour même (changer de jour referme ce qui est ouvert). */
  const [journalAsked, setJournalAsked] = useState(false);
  useOnChange(`${params.day ?? ''}|${params.t ?? ''}|${params.note ?? ''}|${params.task ?? ''}|${params.add ?? ''}|${params.habits ?? ''}|${params.block ?? ''}|${params.w ?? ''}`, () => {
    const asked = params.day && /^\d{4}-\d{2}-\d{2}$/.test(params.day) ? params.day : null;
    const quick = params.note || params.task || params.add || params.habits;
    if (quick) {
      setPicked(null);
      setEditor(params.add && !params.note && !params.task ? { mode: 'new', day: today } : null);
      setSessionId(null);
      setNotesOpen(params.note ? 'new' : null);
      if (params.task && !params.note) setTaskFocus(true);
      if (params.habits && !params.note && !params.task && !params.add) setJournalAsked(true);
    } else if (asked) setPicked(asked);
    // Une nouvelle demande remplace la précédente (un bloc introuvable, supprimé depuis, n'ouvre rien).
    if (params.block && asked && !quick) setWidgetBlock({ day: asked, key: params.block });
  });
  // Effacés sur cet écran-ci (router.setParams viserait le groupe d'onglets, pas Aujourd'hui).
  const navigation = useNavigation();
  const fromWidget = !!(params.note || params.task || params.add || params.habits || params.block || params.w);
  useEffect(() => {
    if (fromWidget) navigation.setParams({ note: undefined, task: undefined, add: undefined, habits: undefined, block: undefined, w: undefined } as never);
  }, [fromWidget, navigation]);

  /** États demandés par un appui, pas encore relus dans les données (`toggleSlot`) */
  const asked = useRef(new Map<string, boolean>());

  const day = picked ?? today;
  const isToday = day === today;
  /** Jour du journal ouvert : celui affiché, ou la veille à rattraper */
  const eveningDay = openKey === 'hier' ? addDays(today, -1) : day;
  useOnChange(day, () => {
    setOpenKey(null);
    setCheckInEditing(false);
    setMenu(null);
  });
  if (journalAsked && isToday) {
    setJournalAsked(false);
    setOpenKey('journal');
  }

  // Tâches sans heure non cochées des jours passés : reportées à aujourd'hui (une fois par jour).
  const carriedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!data || carriedFor.current === today) return;
    carriedFor.current = today;
    void (async () => {
      if (await carryOverTasks(db, today)) await reload();
    })();
  }, [data, today, db, reload]);

  // Crée les occurrences des blocs répétés du jour affiché (et de la veille à rattraper : ses séances), puis recharge.
  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    void (async () => {
      const n = await ensureOccurrences(db, data, eveningDay);
      if (n && !cancelled) await reload();
    })();
    return () => {
      cancelled = true;
    };
  }, [data, eveningDay, db, reload]);

  // Lot 44a : la routine d'aujourd'hui est gardée avec le jour (Analyse, jours passés), et suit les réglages ce jour-là.
  useEffect(() => {
    if (!data || !settingsRead) return;
    const items = morningChecklist(data, today, parseMorningSettings(settings));
    const before = doneBeforeRoutine(data, today, items);
    if (before.length) return void attachDoneBlocks(db, today, before).then(reload);
    const steps = routineSnapshot(items);
    if (JSON.stringify(steps) !== JSON.stringify(data.routineDays[today] ?? [])) void saveRoutineDay(db, today, steps).then(reload);
  }, [data, settings, settingsRead, today, db, reload]);

  /** Séance du programme demandée par le widget : elle s'ouvre dans son écran, une fois l'affichage fini. */
  const [widgetSession, setWidgetSession] = useState<{ slot: Slot } | null>(null);
  const openWidgetSession = useEffectEvent((s: Slot) => {
    if (data) openPlanned(data, s, today);
  });
  useEffect(() => {
    if (widgetSession) openWidgetSession(widgetSession.slot);
  }, [widgetSession]);

  // Bloc demandé par le widget : ouvert dès qu'il existe (une répétition est créée au chargement du jour).
  const widgetSlot = data && widgetBlock && widgetBlock.day === day ? findWidgetBlock(data.slots[day] ?? [], widgetBlock.key) : undefined;
  useOnChange(widgetSlot?.id ?? '', () => {
    if (!widgetSlot) return;
    setWidgetBlock(null);
    setNotesOpen(null);
    if (plannedOpening(data!, widgetSlot, today)) setWidgetSession({ slot: widgetSlot });
    else if (opensSession(widgetSlot)) setSessionId(widgetSlot.id);
    else if (widgetSlot.practice) setPracticeId(widgetSlot.id);
    else setEditor({ mode: 'edit', slot: widgetSlot });
  });

  // Lot 64e : affiché d'un seul coup, réglages lus. Sinon le rappel de sauvegarde arrivait après et poussait la liste sous le doigt.
  if (!data || !settingsRead) return <Screen title="Aujourd'hui" subtitle="Chargement…" />;

  const run = async (fn: () => Promise<unknown>) => {
    await fn();
    await reload();
  };

  /** Coche ou décoche un bloc. Deux appuis rapides s'annulent, même si le premier n'est pas encore relu (lot 51). */
  const toggleSlot = (s: Slot) => {
    const on = !(asked.current.get(s.id) ?? s.done);
    asked.current.set(s.id, on);
    void run(async () => {
      await setSlotDone(db, s, on);
      // Ratée, cochée puis décochée un jour passé : sa copie revient dans les tâches (lot 53).
      if (!on && s.date < today) await carryOverTasks(db, today);
    }).finally(() => {
      if (asked.current.get(s.id) === on) asked.current.delete(s.id);
    });
  };

  const slots = sortSlots(data.slots[day] ?? []);
  /** Blocs sans heure : liste des tâches (lot 16b), les retards en haut (lot 53) */
  const untimed = withLate(slots.filter((s) => s.untimed && !s.skipped && !s.routineStep), day, today);
  /** Donner une heure à un bloc (ou la changer) : l'éditeur s'ouvre avec une heure. */
  const planSlot = (s: Slot) => setEditor({ mode: 'edit', slot: s, timed: true });
  const sessionSlot = sessionId ? (slots.find((s) => s.id === sessionId) ?? null) : null;
  /** Toucher un bloc : une séance du programme à faire ouvre son écran ; une autre séance, sa fiche ; le reste, l'éditeur. */
  const openSlot = (s: Slot) => {
    if (openPlanned(data, s, today)) return;
    if (opensSession(s)) setSessionId(s.id);
    else if (s.practice) setPracticeId(s.id);
    else setEditor({ mode: 'edit', slot: s });
  };
  // Lot 18 : un bloc avec pratique lance le minuteur ou les intervalles de son préréglage ; coché à la fin.
  const tiles = parseTiles(settings);
  const practiceSlot = practiceId ? (slots.find((s) => s.id === practiceId) ?? null) : null;
  const launchPractice = (s: Slot) => {
    const p = practicePreset(tiles, s.practice);
    if (!p) return;
    router.navigate({ pathname: presetScreen(p.preset), params: { tile: p.tile, p: p.preset.id, bloc: s.id } });
  };
  const openSession = (id: string) => router.navigate({ pathname: '/seance', params: { slot: id } });

  const sleep = data.sleep[day];
  const morningEntry = data.morning[day];
  const evening = data.journal[day];
  const eveningWritten = isEveningWritten(data, day);
  const last = lastEvening(data, today);
  const notes = data.notes[day] ?? [];
  const lyKey = sameDayLastYear(day);
  const lastYear = data.journal[lyKey];

  const morning = parseMorningSettings(settings);
  /** Routine du matin (lot 44a) ; vide : pas de routine, le check-in est une activité du Matin. */
  const routine = settingsRead ? dayRoutine(data, day, today, morning) : [];
  const checkInInRoutine = routine.some((i) => i.kind === 'checkin');
  /** Journal ouvert (la note s'enregistre au fil de la frappe) : il n'est « fait » qu'une fois refermé. */
  const journalDone = eveningWritten && !(isToday && openKey === 'journal');
  const routineCurrent = isRoutineCurrent(data, { day, today, now, items: routine, journalDone });
  /** Nuit et énergie notées, quels que soient les réglages du matin (lot 43). */
  const checkInDone = isMorningEntryDone(data, day);
  const wake = dayArc(data, day, now, morning).wake;
  const moments = dayMoments(data, { day, today, now, wake, checkInDone, checkInInRoutine, journalDone });
  const activities = dayItems(moments);
  /** Jour à venir : étapes prévues de la routine (les réglages du moment) */
  const plannedRoutine = settingsRead && day > today ? morningChecklist(data, day, morning) : [];
  const plannedSteps = isRoutine(plannedRoutine) ? plannedRoutine.length : 0;
  /** Habitudes du journal du soir : sans heure ce jour-là, hors routine du matin (lot 45a1) */
  const evenHabits = eveningHabits(data, day, routine.flatMap((r) => r.habitId ?? []));
  const journalOpen = openKey === 'journal' || openKey === 'hier';
  const journalLines = () => {
    const habits = openKey === 'hier' ? eveningHabits(data, eveningDay, dayRoutine(data, eveningDay, today, morning).flatMap((r) => r.habitId ?? [])) : evenHabits;
    return [...habits, ...eveningSessions(data, eveningDay)];
  };
  const hero = dayHero(data, moments, {
    day,
    today,
    now,
    routine,
    routineCurrent,
    moodLabel: evening?.mood != null ? MoodLabels[evening.mood] : null,
    habits: { done: evenHabits.filter((h) => h.state === 'fait').length, total: evenHabits.length },
    planned: activities.length + (plannedSteps ? 1 : 0),
    late: untimed[0]?.late ? { title: untimed[0].slot.title, days: untimed[0].late } : null,
    prepare: settingsRead && settings[PREPARE_DONE_KEY] !== today,
  });
  const prepared = preparedOf(data, day);
  const sky = skyState(data, { day, today, now, routine, checkInDone });

  // Challenge terminé depuis moins de 14 jours, dont le bilan n'a pas encore été ouvert.
  const endedChallenges = isToday
    ? data.goals.filter((g) => isChallengeEnded(g, today) && g.endDate! >= addDays(today, -14) && !settings[`challenge_${g.id}`])
    : [];
  const showReview = isToday && fromKey(today).getDay() === 0 && !data.reviews[mondayOf(today)]?.change;

  const planHabit = (h: Habit) => setEditor({ mode: 'new', day, prefill: { title: h.name, habitId: h.id, repeat: 'daily' } });

  // ——— Contenu du check-in, en plein écran ———
  const previousSleep = Object.keys(data.sleep).filter((k) => k < day).sort().map((k) => data.sleep[k]).pop();
  const morningEntryCard = (startEditing: boolean, after?: () => void) => (
    <MorningEntryCard
      key={`${day}-${startEditing}`}
      day={day}
      sleep={sleep}
      entry={morningEntry}
      previous={previousSleep}
      startEditing={startEditing}
      onSave={(d) => {
        after?.();
        // Enregistré : l'écran se referme, le soleil monte (sans énergie, le check-in reste à finir).
        // Lot 45b1 : check-in fait pour la première fois et journal de la veille vide, « Hier soir » s'ouvre à la place.
        setOpenKey(isToday && !checkInDone && d.energy != null && last.missing ? 'hier' : null);
        void run(async () => {
          // La qualité d'une nuit notée avant le lot 8 est gardée.
          await saveSleep(db, { date: day, bed: d.bed, wake: d.wake, awakenings: d.awakenings, quality: sleep?.quality ?? null });
          await saveMorning(db, day, { energy: d.energy });
        });
      }}
      onDelete={() => run(() => deleteSleep(db, day))}
      onClose={startEditing ? after : undefined}
    />
  );

  const moodLabel = morningEntry?.mood != null ? MoodLabels[morningEntry.mood] : null;
  const sleepText = sleep ? formatDuration(sleepMinutes(sleep.bed, sleep.wake)) : null;

  const checkInBody = () => {
    if (checkInEditing) return morningEntryCard(true, () => setCheckInEditing(false));
    // Nuit notée sans l'énergie : la saisie s'ouvre directement, « Annuler » referme.
    if (!checkInDone) return morningEntryCard(!!sleep, sleep ? () => setOpenKey(null) : undefined);
    return (
      <View style={styles.facts}>
        <Fact label="Nuit" value={sleep ? `${sleep.bed} → ${sleep.wake} · ${sleepText}` : 'À noter'} />
        <Fact label="Énergie" value={morningEntry?.energy != null ? `${morningEntry.energy + 1}/5 · ${EnergyLabels[morningEntry.energy].toLowerCase()}` : 'À noter'} />
        {moodLabel ? <Fact label="Humeur" value={moodLabel} /> : null}
        <View style={styles.stepRow}>
          <TextButton label="Modifier" onPress={() => setCheckInEditing(true)} accessibilityLabel="Modifier le check-in" />
        </View>
      </View>
    );
  };

  // ——— Actions des activités : toucher une ligne, le bouton jaune ———
  /** Ouvre une étape de la routine avec son écran ; elle n'est cochée qu'à la fin de l'activité (lot 44a). */
  const openStep = (item: MorningItem) => {
    if (item.kind === 'checkin') return toggleOpen('checkin');
    if (item.kind === 'practice') {
      const p = practicePreset(tiles, item.practice);
      if (p) router.navigate({ pathname: presetScreen(p.preset), params: { tile: p.tile, p: p.preset.id, etape: item.key } });
      return;
    }
    if (item.kind === 'session') return void openRoutineSession(db, day, { key: item.key, label: item.label, programId: item.programId!, habitId: item.habitId }).then(async (id) => {
      await reload();
      openSession(id);
    });
    router.navigate({ pathname: item.preset ? '/intervalles' : '/meditation', params: { habit: item.habitId! } });
  };
  /** Séance ratée d'un jour passé : elle passe à aujourd'hui et s'ouvre. */
  const doNow = async (id: string) => {
    await run(() => updateSlotBlock(db, id, { date: today }));
    openSession(id);
  };
  const slotMenu = (s: Slot) => setMenu(slotPanel(s, () => toggleSlot(s), () => void doNow(s.id)));
  const stepMenu = (i: MorningItem) =>
    setMenu({ title: i.label, actions: [{ icon: i.done ? 'refaire' : 'coche', label: i.done ? 'Pas fait' : 'Fait', onPress: () => void run(() => setRoutineStepDone(db, day, i, !i.done)) }] });
  const toggleOpen = (key: string) => {
    setOpenKey(openKey === key ? null : key);
    setCheckInEditing(false);
  };
  const onTap = (a: Activity) => {
    if (a.kind === 'checkin' || a.kind === 'journal') return toggleOpen(a.key);
    if (tapChecks(a, day, today)) {
      setMenu(null);
      return toggleSlot(a.slot);
    }
    return openSlot(a.slot);
  };
  const onGo = (a: Activity) => {
    if (a.kind === 'checkin' || a.kind === 'journal') return toggleOpen(a.key);
    if (opensSession(a.slot)) return openSession(a.slot.id);
    if (a.slot.practice && !a.slot.done) return launchPractice(a.slot);
    return void run(() => setSlotDone(db, a.slot, true));
  };
  const goLabel = (a: Activity) => {
    if (a.kind === 'checkin') return 'Commencer';
    if (a.kind === 'journal') return 'Écrire';
    if (opensSession(a.slot)) return isSessionRunning(data, a) ? 'Reprendre' : 'Commencer';
    if (a.slot.practice && !a.slot.done) return 'Lancer';
    return a.slot.start <= now ? 'Terminé' : 'Fait';
  };
  /** Le seul bouton jaune, en bas du ciel. */
  const step = hero.kind === 'step' ? hero.step : null;
  const plainStep = !!step && !stepOpens(step);
  const go: { label: string; title: string; onPress: () => void } | null =
    step
      ? {
          label: plainStep ? 'Fait' : routine.some((i) => i.done) ? 'Continuer' : 'Commencer',
          title: step.label,
          onPress: () => (plainStep ? void run(() => setRoutineStepDone(db, day, step, true)) : openStep(step)),
        }
      : hero.kind === 'activity'
        ? { label: goLabel(hero.activity), title: hero.activity.title, onPress: () => onGo(hero.activity) }
        : hero.kind === 'prepare'
          ? { label: prepared.text ? 'Continuer' : 'Commencer', title: hero.title, onPress: () => setOpenKey('prepare') }
        : hero.kind === 'future'
          ? { label: 'Ajouter une activité', title: hero.title, onPress: () => setEditor({ mode: 'new', day }) }
          : null;
  const heroSlot = hero.kind === 'activity' && hero.activity.kind === 'slot' ? hero.activity : null;

  const off = data.daysOff[day] ? (data.daysOff[day] === 'vacances' ? 'Vacances' : 'Jour off') : null;
  const otherYear = day.slice(0, 4) !== today.slice(0, 4);
  // En toutes lettres si la place le permet ; en abrégé sur un petit écran ou une autre année.
  const short = otherYear || width < NARROW;
  const dayTitle = `${capitalize(fromKey(day).toLocaleDateString('fr-FR', { weekday: short ? 'short' : 'long', day: 'numeric', month: short ? 'short' : 'long', ...(otherYear ? { year: 'numeric' } : {}) }))}`;

  // En-tête posé sur le ciel (lot 44b) : ‹ date ›, « + » nouveau bloc, réglages.
  const bar = (
    <View style={styles.header}>
      <Pressable onPress={() => setPicked(addDays(day, -1))} accessibilityRole="button" accessibilityLabel="Jour précédent" style={({ pressed }) => [styles.chevronHit, pressed && { opacity: 0.6 }]}>
        <LineIcon name="gauche" color={SOFT} />
      </Pressable>
      <View style={styles.dateBox}>
        <Text style={[styles.date, { color: c.text }]} numberOfLines={1}>
          {dayTitle}
        </Text>
        {/* Sous la date : à côté, « Sam. 12 déc. · Vacances » était coupé sur un petit écran. */}
        {off ? <Text style={[styles.off, { color: SOFT }]}>{off}</Text> : null}
      </View>
      <Pressable onPress={() => setPicked(addDays(day, 1))} accessibilityRole="button" accessibilityLabel="Jour suivant" style={({ pressed }) => [styles.chevronHit, pressed && { opacity: 0.6 }]}>
        <LineIcon name="droite" color={SOFT} />
      </Pressable>
      <View style={styles.flex} />
      <Pressable onPress={() => setEditor({ mode: 'new', day })} accessibilityRole="button" accessibilityLabel="Ajouter un bloc" style={({ pressed }) => [styles.barHit, pressed && { opacity: 0.6 }]}>
        <LineIcon name="plus" size={23} color={SOFT} />
      </Pressable>
      <Pressable onPress={() => router.navigate('/reglages')} accessibilityRole="button" accessibilityLabel="Réglages" style={({ pressed }) => [styles.barHit, pressed && { opacity: 0.6 }]}>
        <LineIcon name="reglages" size={22} color={SOFT} />
      </Pressable>
    </View>
  );
  const skyView = (
    <Sky state={sky} bar={bar} button={go ? <Button label={go.label} accessibilityLabel={`${go.label} : ${go.title}`} onPress={go.onPress} style={styles.go} /> : null}>
      {heroSlot ? (
        // Le titre ouvre le bloc du moment (sa ligne, elle, le coche : lot 51) ; appui long : le même menu.
        <Pressable
          onPress={() => openSlot(heroSlot.slot)}
          onLongPress={() => slotMenu(heroSlot.slot)}
          accessibilityRole="button"
          accessibilityLabel={`Activité du moment : ${heroSlot.title}. Ouvrir`}
          accessibilityHint="Appui long : déplacer, modifier, supprimer"
          style={({ pressed }) => pressed && { opacity: 0.7 }}>
          <SkyTitle sub={hero.sub} title={hero.title} />
        </Pressable>
      ) : (
        <SkyTitle sub={hero.sub} title={hero.title} />
      )}
    </Sky>
  );

  const addTask = (title: string) => run(() => addSlot(db, { date: day, start: '', end: '', title, habitId: null, untimed: true }, data, today));
  const tasks = { tasks: untimed, checks: (s: Slot) => slotChecks(s, day, today), onToggle: toggleSlot, onOpen: openSlot, onAdd: addTask, onMenu: slotMenu };

  /** « En retard » de « Prépare ta journée » (lot 54b) ; une tâche affichée là n'est pas répétée dans « Tâches ». */
  const split = splitLate(untimed, keptTasks(settings[PREPARE_KEPT_KEY], today));
  const lateMenu = (s: Slot) =>
    setMenu(
      latePanel(s, async () => {
        const before = settings[PREPARE_KEPT_KEY] ?? '';
        await saveSettings(db, { [PREPARE_KEPT_KEY]: keepTask(before, today, s.id) });
        return () => saveSettings(db, { [PREPARE_KEPT_KEY]: before });
      }),
    );

  /** Fiches et menus ouverts depuis une activité ou une tâche : dans la fenêtre de « Prépare ta journée » si elle est ouverte. */
  const sheets = (
    <>
      {journalOpen ? null : blockSheet}
      <ActionPanel panel={menu} onClose={() => setMenu(null)} />
      <PracticeSheet
        slot={practiceSlot}
        practice={practiceSlot ? practicePreset(tiles, practiceSlot.practice) : null}
        onClose={() => setPracticeId(null)}
        onLaunch={() => {
          if (!practiceSlot) return;
          setPracticeId(null);
          launchPractice(practiceSlot);
        }}
        onEditBlock={() => {
          if (!practiceSlot) return;
          const s = practiceSlot;
          setPracticeId(null);
          // Laisse la fiche se fermer avant d'ouvrir l'éditeur (deux fenêtres à la suite).
          setTimeout(() => setEditor({ mode: 'edit', slot: s }), 350);
        }}
      />
      <SessionSheet
        slot={sessionSlot}
        data={data}
        onClose={() => setSessionId(null)}
        onStart={() => {
          if (!sessionSlot) return;
          setSessionId(null);
          openSession(sessionSlot.id);
        }}
        onEditExercises={() => {
          if (!sessionSlot) return;
          setSessionId(null);
          openExercises(data, sessionSlot);
        }}
        onEditBlock={() => {
          if (!sessionSlot) return;
          const s = sessionSlot;
          setSessionId(null);
          // Laisse la fiche se fermer avant d'ouvrir l'éditeur (deux fenêtres à la suite).
          setTimeout(() => setEditor({ mode: 'edit', slot: s }), 350);
        }}
        onPlan={() => {
          if (!sessionSlot) return;
          const s = sessionSlot;
          setSessionId(null);
          setTimeout(() => planSlot(s), 350);
        }}
        onDoNow={
          sessionSlot && canCatchUp(data, sessionSlot, today)
            ? () => {
                const { id } = sessionSlot;
                setSessionId(null);
                void doNow(id);
              }
            : undefined
        }
      />
    </>
  );

  return (
    <View style={styles.flex}>
      <ExactAlarmSheet db={db} morningEnabled={morning.enabled} />
      <WakeScreenSheet db={db} morningEnabled={morning.enabled} />
      <Screen hero={skyView}>
        {!isToday ? (
          <View style={{ alignItems: 'flex-start' }}>
            <TextButton label="Revenir à aujourd'hui" onPress={() => setPicked(null)} />
          </View>
        ) : null}

        {endedChallenges.map((g) => (
          <View key={g.id} style={[styles.alert, { borderColor: c.line, borderLeftColor: c.accent }]}>
            <Text style={[styles.alertText, { color: c.text }]} numberOfLines={2}>{`Challenge « ${g.title} » terminé`}</Text>
            <TextButton
              label="Bilan"
              onPress={() => router.navigate({ pathname: '/objectifs', params: { review: g.id, t: String(Date.now()) } })}
              accessibilityLabel={`Voir le bilan du challenge ${g.title}`}
            />
          </View>
        ))}
        {showReview ? (
          <View style={[styles.alert, { borderColor: c.line, borderLeftColor: c.accent }]}>
            <Text style={[styles.alertText, { color: c.text }]}>Bilan de la semaine à écrire</Text>
            <TextButton label="Faire" onPress={() => router.navigate({ pathname: '/semaine', params: { bilan: '1', t: String(Date.now()) } })} accessibilityLabel="Faire le bilan de la semaine" />
          </View>
        ) : null}

        {isToday && backupLine ? (
          <Pressable
            onPress={() => router.navigate('/reglages/sauvegarde')}
            accessibilityRole="button"
            accessibilityLabel={`${backupLine} : ouvrir Sauvegarde`}
            style={({ pressed }) => [styles.backup, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.backupText, { color: c.textSecondary }]}>{`${backupLine} ›`}</Text>
          </Pressable>
        ) : null}

        <DayActivities
          data={data}
          key={`jour-${day}`}
          routine={routine}
          routineCurrent={routineCurrent}
          plannedSteps={plannedSteps}
          items={activities}
          heroKey={hero.kind === 'activity' ? hero.activity.key : null}
          day={day}
          today={today}
          now={now}
          canOpenStep={(i) => i.kind === 'checkin' || (isToday && stepOpens(i))}
          onStep={openStep}
          onStepMenu={stepMenu}
          onOpen={onTap}
          onSlotMenu={slotMenu}
          onAdd={() => setEditor({ mode: 'new', day })}
        />

        {/* Tâches toujours visibles, sur toute la largeur (lot 45a3 : les habitudes sont dans le journal) ; notes repliées en bas (« Il y a un an » dedans). */}
        <TasksSection {...tasks} focus={taskFocus && isToday} onFocused={taskFocused} />

        <NotesFold
          key={`notes-${day}`}
          notes={notes}
          notepad={notepadOfDay(data.notepad, day)}
          morning={prepared.text ? { text: prepared.text, time: prepared.at, onOpen: () => setOpenKey('prepare') } : undefined}
          onNew={() => setNotesOpen('new')}
          onOpen={(id) => {
            setNotesEdit(id);
            setNotesOpen('list');
          }}
          lastYear={
            lastYear && (lastYear.text || lastYear.mood !== null) ? (
              <Pressable style={styles.lastYear} onPress={() => setPicked(lyKey)} accessibilityRole="button" accessibilityLabel="Il y a un an : ouvrir cette journée">
                <Text style={[styles.lyKicker, { color: c.textSecondary }]}>
                  {`IL Y A UN AN · ${fromKey(lyKey).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase()}`}
                </Text>
                <View style={styles.lyRow}>
                  <View style={[styles.dot, { backgroundColor: lastYear.mood !== null ? MoodColors[lastYear.mood] : c.line }]} />
                  <Text style={{ color: lastYear.text ? c.text : c.textSecondary, flex: 1, fontSize: 15, lineHeight: 21 }}>{lastYear.text || 'Pas de note'}</Text>
                </View>
              </Pressable>
            ) : undefined
          }
        />
      </Screen>

      <SkyScreen
        visible={openKey === 'checkin'}
        title="Check-in"
        quitLabel="Quitter le check-in"
        sub={isToday ? 'Nuit et énergie · 30 s' : dayTitle}
        onClose={() => {
          setOpenKey(null);
          setCheckInEditing(false);
        }}>
        {openKey === 'checkin' && isToday && last.note ? <LastNote text={last.note} /> : null}
        {openKey === 'checkin' ? checkInBody() : null}
      </SkyScreen>
      {openKey === 'prepare' ? (
        <PrepareScreen
          key={day}
          title={dayTitle}
          saved={prepared}
          suggestTags={() => topTags(data, today, 12)}
          titles={slots.map((s) => s.title)}
          late={<LateSection tasks={split.late} onToggle={toggleSlot} onMenu={lateMenu} />}
          tasks={<TasksSection {...tasks} tasks={split.rest} />}
          planning={
            <View style={styles.planning}>
              <Head title="Planning" addLabel="Nouveau bloc" onAdd={() => setEditor({ mode: 'new', day })} />
              <DayActivities
                data={data}
                routine={[]}
                routineCurrent={false}
                plannedSteps={0}
                items={activities.filter((a) => a.kind !== 'checkin')}
                heroKey={null}
                day={day}
                today={today}
                now={now}
                canOpenStep={() => false}
                onStep={openStep}
                onStepMenu={stepMenu}
                opens
                onOpen={(a) => (a.kind === 'slot' ? openSlot(a.slot) : toggleOpen(a.key))}
                onSlotMenu={slotMenu}
                onAdd={() => setEditor({ mode: 'new', day })}
              />
            </View>
          }
          sheets={sheets}
          undoBar={undoBar}
          onSave={(answers) => void run(() => saveMorning(db, day, { answers }))}
          onAddTask={addTask}
          onGo={
            isToday
              ? () => {
                  setOpenKey(null);
                  void run(() => saveSettings(db, { [PREPARE_DONE_KEY]: today }));
                }
              : undefined
          }
          onClose={() => setOpenKey(null)}
        />
      ) : null}
      {journalOpen ? (
        <JournalScreen
          key={eveningDay}
          day={eveningDay}
          sub={openKey === 'hier' ? 'Pas rempli. Fais-le maintenant.' : isToday ? 'Fais le point sur ta journée.' : dayTitle}
          late={eveningDay === addDays(today, -1)}
          caught={openKey === 'hier'}
          entry={data.journal[eveningDay]}
          lines={journalLines()}
          causes={eveningCauses(data, eveningDay)}
          onState={(l, state) => {
            const slot = l.kind === 'seance' ? data.slots[eveningDay]?.find((s) => s.id === l.id) : null;
            void run(() => (slot ? setSessionState(db, slot, state) : setHabitState(db, eveningDay, l.id, state)));
          }}
          onCause={(id, cause, on) => void run(() => setFailCause(db, eveningDay, id, cause, on))}
          onAddCause={async (id, text) => {
            const cause = await addFailCause(db, eveningDay, id, text);
            await reload();
            return cause;
          }}
          onSettle={(cause) => void run(() => settleCause(db, cause, today))}
          hasHabits={data.habits.some((h) => !h.archived)}
          onAdd={() => setHabitForm({ mode: 'new' })}
          onPlan={(id) => {
            const habit = data.habits.find((h) => h.id === id);
            if (habit) planHabit(habit);
          }}
          onEdit={(id) => {
            const habit = data.habits.find((h) => h.id === id);
            if (habit) setHabitForm({ mode: 'edit', habit });
          }}
          onManage={() => {
            setOpenKey(null);
            router.push('/analyse-habitudes');
          }}
          sheets={
            <>
              {blockSheet}
              <HabitSheet target={habitForm} onClose={() => setHabitForm(null)} />
            </>
          }
          onSave={(e) => void run(() => saveJournal(db, eveningDay, e))}
          onClose={() => setOpenKey(null)}
        />
      ) : null}
      <NotesSheet
        visible={!!notesOpen}
        focusNew={notesOpen === 'new'}
        editId={notesOpen === 'list' ? notesEdit : null}
        onClose={() => setNotesOpen(null)}
        notes={notes}
        onAdd={(text) => run(() => (isToday ? addQuickNote(db, text) : addNote(db, day, nowHM(), text)))}
        onUpdate={(id, text) => run(() => updateNote(db, id, text))}
        onDelete={(id) => run(() => deleteNote(db, id))}
        onNotepad={(draft) => {
          setNotesOpen(null);
          // La feuille se ferme d'abord, puis la note du bloc-notes s'ouvre (deux fenêtres à la suite).
          setTimeout(() => router.push({ pathname: '/note', params: draft ? { text: draft } : {} }), 300);
        }}
      />
      {openKey === 'prepare' ? null : (
        <>
          {sheets}
          {undoBar}
        </>
      )}
    </View>
  );
}

/** Une ligne du check-in déplié : « Nuit  23:00 → 07:00 · 8 h ». */
function Fact({ label, value }: { label: string; value: string }) {
  const c = useTheme();
  return (
    <View style={styles.fact}>
      <Text style={[styles.factLabel, { color: c.textSecondary }]}>{label}</Text>
      <Text style={[styles.factValue, { color: c.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', marginHorizontal: -16, paddingTop: 6 },
  chevronHit: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  dateBox: { flexShrink: 1 },
  off: { fontSize: 12, lineHeight: 15 },
  date: { fontSize: 16, lineHeight: 21, fontWeight: '500' },
  barHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  go: { minHeight: 52, borderRadius: Radius.big },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 32 },
  planning: { paddingTop: 8 },
  facts: { gap: 8 },
  fact: { flexDirection: 'row', gap: Spacing.two },
  factLabel: { width: 64, fontSize: 13, paddingTop: 1 },
  factValue: { flex: 1, fontSize: 15, lineHeight: 20 },
  alert: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two, borderWidth: 1, borderLeftWidth: 3, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  alertText: { flex: 1, fontSize: 14, fontWeight: '500' },
  backup: { minHeight: 44, justifyContent: 'center' },
  backupText: { fontSize: 13 },
  lastYear: { gap: 6, paddingTop: 8, minHeight: 44 },
  lyKicker: { fontSize: 11, letterSpacing: 0.66 },
  lyRow: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start' },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 6 },
});
