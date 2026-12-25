import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { NoteSymbol } from '@/components/notepad/note-icon';
import { SessionSheet } from '@/components/session/session-sheet';
import { EveningCard } from '@/components/today/journal-card';
import { MomentsView } from '@/components/today/moments';
import { MorningEntryCard } from '@/components/today/morning-entry-card';
import { NotesSheet } from '@/components/today/notes-card';
import { RoutineView } from '@/components/today/routine';
import { PracticeSheet } from '@/components/today/practice-sheet';
import { HabitsSection, NotesFold, TasksSection } from '@/components/today/day-lists';
import { AddHabitSheet, ManageHabitsSheet } from '@/components/today/sheets';
import { Screen, TextButton, type ScreenScroll } from '@/components/ui';
import { EnergyLabels, MoodColors, MoodLabels, Spacing } from '@/constants/theme';
import {
  addHabit,
  addNote,
  addSlot,
  archiveHabit,
  carryOverTasks,
  deleteNote,
  deleteSleep,
  ensureOccurrences,
  openRoutineSession,
  saveJournal,
  saveMorning,
  saveRoutineDay,
  saveSleep,
  setHabitChecked,
  setRoutineStepDone,
  setSlotDone,
  updateHabit,
  updateNote,
} from '@/db/actions';
import { addQuickNote } from '@/db/quick-note';
import { ExactAlarmSheet, WakeScreenSheet } from '@/components/today/alarm-sheet';
import { loadSettings } from '@/db/settings';
import { useAppData } from '@/hooks/use-app-data';
import { useBlockEditor } from '@/hooks/use-block-editor';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  addDays,
  backupReminder,
  checkInSummary,
  dayArc,
  dayMoments,
  dayRoutine,
  formatDuration,
  findWidgetBlock,
  fromKey,
  isChallengeEnded,
  isMorningEntryDone,
  isRoutineCurrent,
  mondayOf,
  morningChecklist,
  opensSession,
  nowHM,
  parseMorningSettings,
  parseTiles,
  planBalance,
  practicePreset,
  presetScreen,
  routineSnapshot,
  stepOpens,
  remainingLabel,
  sameDayLastYear,
  sleepMinutes,
  sortSlots,
  todoItems,
  type Activity,
  type Habit,
  type MorningItem,
  type Slot,
  notepadOfDay,
} from '@/logic';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function TodayScreen() {
  const c = useTheme();
  const { db, data, today, reload } = useAppData();
  const [picked, setPicked] = useState<string | null>(null);
  /** Éditeur de bloc ouvert (nouveau bloc ou bloc existant), partagé avec l'onglet Séances */
  const { setEditor, remove, sheet: blockSheet } = useBlockEditor();
  /** Fiche du bloc Séance ouverte (identifiant du bloc) : relue dans les données pour rester à jour. */
  const [sessionId, setSessionId] = useState<string | null>(null);
  /** Lot 18 : bloc avec pratique dont le détail est ouvert (« Lancer », « Modifier le bloc ») */
  const [practiceId, setPracticeId] = useState<string | null>(null);
  const [addingHabit, setAddingHabit] = useState(false);
  const [managing, setManaging] = useState(false);
  /** Activité dépliée dans son temps : « checkin » ou « journal » */
  const [openKey, setOpenKey] = useState<string | null>(null);
  /** Check-in déplié en modification (lien « Modifier ») */
  const [checkInEditing, setCheckInEditing] = useState(false);
  /** Saisie du check-in ou du journal à l'écran : son « Enregistrer » est alors le seul bouton jaune (lot 37) */
  const [typing, setTyping] = useState(false);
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
    void loadSettings(db).then(applySettings);
  }, [db, data, applySettings]);
  // Retour depuis Réglages (routine du matin changée) : relit les réglages.
  useFocusEffect(
    useCallback(() => {
      void loadSettings(db).then(applySettings);
    }, [db, applySettings]),
  );

  // Jour demandé depuis un autre onglet (Journal) : ?day=YYYY-MM-DD, t = horodatage pour rouvrir le même jour.
  // Widgets Android : « + Note » (?note=1) ouvre la saisie d'une note du jour, clavier sorti ; « + Tâche » (?task=1)
  // ouvre le jour même, curseur dans « Ajouter une tâche » ; toucher un bloc (?day=…&block=…) ouvre ce bloc
  // (w=1 : lien venu d'un widget). Lot 19d, widget Journée étroit : « + » (?add=1) ouvre la fiche « Nouveau bloc »
  // sur le jour même ; une habitude (?habits=1) ouvre le jour même sur la section Habitudes. Effacés une fois lus,
  // pour qu'un même toucher rouvre.
  const params = useLocalSearchParams<{ day?: string; t?: string; note?: string; task?: string; add?: string; habits?: string; block?: string; w?: string }>();
  const [widgetBlock, setWidgetBlock] = useState<{ day: string; key: string } | null>(null);
  /** Demande de curseur dans « Ajouter une tâche » (widget « + Tâche ») : remise à false une fois servie. */
  const [taskFocus, setTaskFocus] = useState(false);
  const taskFocused = useCallback(() => setTaskFocus(false), []);
  /** Demande de défilement jusqu'aux habitudes (widget Journée) : remise à false une fois servie. */
  const [habitsFocus, setHabitsFocus] = useState(false);
  const scrollRef = useRef<ScreenScroll>(null);
  const habitsY = useRef<number | null>(null);
  /** Défile jusqu'à la section Habitudes, une fois sa place connue (onLayout), puis efface la demande. */
  const showHabits = useCallback(() => {
    if (habitsY.current == null) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, habitsY.current - 12), animated: true });
    setHabitsFocus(false);
  }, []);
  useEffect(() => {
    if (!habitsFocus) return;
    // Laisse l'écran revenir au jour même et placer la section avant de défiler.
    const t = setTimeout(showHabits, 300);
    return () => clearTimeout(t);
  }, [habitsFocus, showHabits]);
  useOnChange(`${params.day ?? ''}|${params.t ?? ''}|${params.note ?? ''}|${params.task ?? ''}|${params.add ?? ''}|${params.habits ?? ''}|${params.block ?? ''}|${params.w ?? ''}`, () => {
    const asked = params.day && /^\d{4}-\d{2}-\d{2}$/.test(params.day) ? params.day : null;
    const quick = params.note || params.task || params.add || params.habits;
    if (quick) {
      setPicked(null);
      setEditor(params.add && !params.note && !params.task ? { mode: 'new', day: today } : null);
      setSessionId(null);
      setNotesOpen(params.note ? 'new' : null);
      if (params.task && !params.note) setTaskFocus(true);
      if (params.habits && !params.note && !params.task && !params.add) setHabitsFocus(true);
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

  const day = picked ?? today;
  const isToday = day === today;
  useOnChange(day, () => {
    setOpenKey(null);
    setCheckInEditing(false);
  });

  // Tâches sans heure non cochées des jours passés : reportées à aujourd'hui (une fois par jour).
  const carriedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!data || carriedFor.current === today) return;
    carriedFor.current = today;
    void (async () => {
      if (await carryOverTasks(db, today)) await reload();
    })();
  }, [data, today, db, reload]);

  // Crée les occurrences des blocs répétés du jour affiché, puis recharge.
  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    void (async () => {
      const n = await ensureOccurrences(db, data, day);
      if (n && !cancelled) await reload();
    })();
    return () => {
      cancelled = true;
    };
  }, [data, day, db, reload]);

  // Lot 44a : la routine d'aujourd'hui est gardée avec le jour (Analyse, jours passés), et suit les réglages ce jour-là.
  useEffect(() => {
    if (!data || !settingsRead) return;
    const steps = routineSnapshot(morningChecklist(data, today, parseMorningSettings(settings)));
    if (JSON.stringify(steps) !== JSON.stringify(data.routineDays[today] ?? [])) void saveRoutineDay(db, today, steps).then(reload);
  }, [data, settings, settingsRead, today, db, reload]);

  // Bloc demandé par le widget : ouvert dès qu'il existe (une répétition est créée au chargement du jour).
  const widgetSlot = data && widgetBlock && widgetBlock.day === day ? findWidgetBlock(data.slots[day] ?? [], widgetBlock.key) : undefined;
  useOnChange(widgetSlot?.id ?? '', () => {
    if (!widgetSlot) return;
    setWidgetBlock(null);
    setNotesOpen(null);
    if (opensSession(widgetSlot)) setSessionId(widgetSlot.id);
    else if (widgetSlot.practice) setPracticeId(widgetSlot.id);
    else setEditor({ mode: 'edit', slot: widgetSlot });
  });

  if (!data) return <Screen title="Aujourd'hui" subtitle="Chargement…" />;

  const run = async (fn: () => Promise<unknown>) => {
    await fn();
    await reload();
  };

  const now = nowHM();
  const slots = sortSlots(data.slots[day] ?? []);
  const todo = todoItems(data, day);
  /** Blocs sans heure : liste des tâches (refaite au lot 16b) */
  const untimed = todo.flatMap((i) => (i.kind === 'slot' ? [i.slot] : []));
  /** Donner une heure à un bloc (ou la changer) : l'éditeur s'ouvre avec une heure. */
  const planSlot = (s: Slot) => setEditor({ mode: 'edit', slot: s, timed: true });
  const sessionSlot = sessionId ? (slots.find((s) => s.id === sessionId) ?? null) : null;
  /** Toucher un bloc : un bloc Séance lié à un modèle ouvre sa fiche (exercices, Commencer) ; les autres, l'éditeur. */
  const openSlot = (s: Slot) => (opensSession(s) ? setSessionId(s.id) : s.practice ? setPracticeId(s.id) : setEditor({ mode: 'edit', slot: s }));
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
  const eveningWritten = !!evening && (evening.mood != null || !!evening.text.trim());
  const notes = data.notes[day] ?? [];
  const lyKey = sameDayLastYear(day);
  const lastYear = data.journal[lyKey];

  const morning = parseMorningSettings(settings);
  /** Routine du matin (lot 44a) ; vide : pas de routine, le check-in est une activité du Matin. */
  const routine = settingsRead ? dayRoutine(data, day, today, morning) : [];
  const checkInInRoutine = routine.some((i) => i.kind === 'checkin');
  const routineCurrent = isRoutineCurrent(data, { day, today, now, items: routine, journalDone: eveningWritten });
  /** Nuit et énergie notées, quels que soient les réglages du matin (lot 43). */
  const checkInDone = isMorningEntryDone(data, day);
  const wake = dayArc(data, day, now, morning).wake;
  const moments = dayMoments(data, { day, today, now, wake, checkInDone, checkInInRoutine, journalDone: eveningWritten })
    // Le check-in est dans la routine : un Matin sans autre activité n'a rien à montrer.
    .filter((m) => !(checkInInRoutine && m.key === 'matin' && !m.items.length));

  // Challenge terminé depuis moins de 14 jours, dont le bilan n'a pas encore été ouvert.
  const endedChallenges = isToday
    ? data.goals.filter((g) => isChallengeEnded(g, today) && g.endDate! >= addDays(today, -14) && !settings[`challenge_${g.id}`])
    : [];
  const showReview = isToday && fromKey(today).getDay() === 0 && !data.reviews[mondayOf(today)]?.change;

  /** Habitudes sans heure à cocher (celles de la routine du matin sont des étapes de la routine) */
  const habitsLeft = todo.flatMap((i) => (i.kind === 'habit' && !routine.some((r) => r.habitId === i.habit.id) ? [i] : []));
  const planHabit = (h: Habit) => setEditor({ mode: 'new', day, prefill: { title: h.name, habitId: h.id, repeat: 'daily' } });

  // ——— Contenu du check-in et du journal, déplié dans son temps (gardé tel quel jusqu'au lot 16b) ———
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
        // Check-in fini : il se referme, le bouton jaune passe à l'activité suivante (lot 43).
        if (d.energy != null) setOpenKey(null);
        void run(async () => {
          // La qualité d'une nuit notée avant le lot 8 est gardée.
          await saveSleep(db, { date: day, bed: d.bed, wake: d.wake, awakenings: d.awakenings, quality: sleep?.quality ?? null });
          await saveMorning(db, day, { energy: d.energy });
        });
      }}
      onDelete={() => run(() => deleteSleep(db, day))}
      onClose={startEditing ? after : undefined}
      onTyping={setTyping}
    />
  );

  const moodLabel = morningEntry?.mood != null ? MoodLabels[morningEntry.mood] : null;
  // Énergie du matin ; avant déc. 2026, l'humeur du matin en tient lieu.
  const energyText = morningEntry?.energy != null ? `Énergie ${morningEntry.energy + 1}/5` : moodLabel;
  const sleepText = sleep ? formatDuration(sleepMinutes(sleep.bed, sleep.wake)) : null;

  const checkInBody = () => {
    if (checkInEditing) return morningEntryCard(true, () => setCheckInEditing(false));
    if (!checkInDone) return morningEntryCard(false);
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

  // ——— Actions des activités : toucher un rond, le bouton jaune, le détail ———
  /** Ouvre une étape de la routine avec son écran ; elle n'est cochée qu'à la fin de l'activité (lot 44a). */
  const openStep = (item: MorningItem) => {
    if (item.kind === 'checkin') return toggleOpen('checkin');
    if (item.kind === 'practice') {
      const p = practicePreset(tiles, item.practice);
      if (p) router.navigate({ pathname: presetScreen(p.preset), params: { tile: p.tile, p: p.preset.id, etape: item.key } });
      return;
    }
    if (item.kind === 'session') return void openRoutineSession(db, day, { key: item.key, label: item.label, programId: item.programId! }).then(async (id) => {
      await reload();
      openSession(id);
    });
    router.navigate({ pathname: item.preset ? '/intervalles' : '/meditation', params: { habit: item.habitId! } });
  };
  const toggleOpen = (key: string) => {
    setOpenKey(openKey === key ? null : key);
    setCheckInEditing(false);
  };
  const onTap = (a: Activity) => {
    if (a.kind === 'checkin' || a.kind === 'journal') return toggleOpen(a.key);
    return openSlot(a.slot);
  };
  const onGo = (a: Activity) => {
    if (a.kind === 'checkin' || a.kind === 'journal') return setOpenKey(a.key);
    if (opensSession(a.slot)) return openSession(a.slot.id);
    if (a.slot.practice && !a.slot.done) return launchPractice(a.slot);
    return void run(() => setSlotDone(db, a.slot, true));
  };
  const goLabel = (a: Activity) => {
    if (a.kind === 'checkin') return 'Commencer';
    if (a.kind === 'journal') return 'Écrire';
    if (opensSession(a.slot)) return 'Commencer';
    if (a.slot.practice && !a.slot.done) return 'Lancer';
    return a.slot.start <= now ? 'Terminé' : 'Fait';
  };
  const detail = (a: Activity) => {
    if (a.kind === 'checkin') return checkInDone ? checkInSummary(sleepText, energyText) : 'Nuit et énergie · 30 s';
    if (a.kind === 'journal') return eveningWritten ? (evening!.mood != null ? `Fait · ${MoodLabels[evening!.mood].toLowerCase()}` : 'Fait') : 'Comment s’est passée ta journée ?';
    // Lot 37 : heures et temps restant seulement, pour tenir sans être coupé ; le reste est dans la fiche du bloc.
    return [`${a.slot.start} – ${a.slot.end}`, remainingLabel(a.slot.start, a.slot.end, isToday ? now : '')].filter(Boolean).join(' · ');
  };
  const renderOpen = (a: Activity) =>
    a.kind === 'checkin' ? (
      <View style={styles.openBody}>{checkInBody()}</View>
    ) : a.kind === 'journal' ? (
      <View style={styles.openBody}>
        <EveningCard key={day} day={day} entry={evening} balance={planBalance(data, day)} onSave={(e) => run(() => saveJournal(db, day, e))} onTyping={setTyping} />
      </View>
    ) : null;

  const dayType = data.daysOff[day] === 'vacances' ? 'Vacances' : data.daysOff[day] ? 'Jour off' : [0, 6].includes(fromKey(day).getDay()) ? 'Week-end' : 'Travail';
  const weekday = capitalize(fromKey(day).toLocaleDateString('fr-FR', { weekday: 'long' }));
  const dayTitle = fromKey(day).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', ...(day.slice(0, 4) !== today.slice(0, 4) ? { year: 'numeric' } : {}) });

  // En-tête (maquette du lot 16) : « Mardi · Travail », ‹ date ›, « + » nouveau bloc, réglages.
  const header = (
    <View style={styles.header}>
      <View style={styles.flex}>
        <Text style={[styles.kicker, { color: c.textSecondary }]} numberOfLines={1}>
          {`${weekday} · ${dayType}`.toUpperCase()}
        </Text>
        <View style={styles.dateRow}>
          <Pressable onPress={() => setPicked(addDays(day, -1))} hitSlop={6} accessibilityRole="button" accessibilityLabel="Jour précédent" style={styles.chevronHit}>
            <Text style={[styles.chevron, { color: c.textSecondary }]}>‹</Text>
          </Pressable>
          <Text style={[styles.date, { color: c.text }]} numberOfLines={1}>
            {dayTitle}
          </Text>
          <Pressable onPress={() => setPicked(addDays(day, 1))} hitSlop={6} accessibilityRole="button" accessibilityLabel="Jour suivant" style={styles.chevronHit}>
            <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
          </Pressable>
        </View>
      </View>
      <Pressable
        onPress={() => setEditor({ mode: 'new', day })}
        accessibilityRole="button"
        accessibilityLabel="Ajouter un bloc"
        style={({ pressed }) => [styles.cap, { backgroundColor: c.backgroundElement }, pressed && { opacity: 0.6 }]}>
        <Text style={[styles.capText, { color: c.text }]}>+</Text>
      </Pressable>
      <Pressable onPress={() => router.navigate('/reglages')} accessibilityRole="button" accessibilityLabel="Réglages" hitSlop={4} style={({ pressed }) => [styles.gear, pressed && { opacity: 0.6 }]}>
        <NoteSymbol name="settings" size={20} color={c.textSecondary} />
      </Pressable>
    </View>
  );

  return (
    <View style={styles.flex}>
      <ExactAlarmSheet db={db} morningEnabled={morning.enabled} />
      <WakeScreenSheet db={db} morningEnabled={morning.enabled} />
      <Screen header={header} scrollRef={scrollRef}>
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
            <Text style={[styles.alertText, { color: c.text }]}>Dimanche : revue de la semaine</Text>
            <TextButton label="Faire" onPress={() => router.navigate('/semaine')} accessibilityLabel="Faire la revue de la semaine" />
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

        {/* Lot 16a : trois temps (Matin, Journée, Soir) à la place de l'arc, de Volt et de la frise. */}
        {routine.length ? (
          <RoutineView
            key={`routine-${day}`}
            items={routine}
            current={routineCurrent}
            canOpen={(i) => i.kind === 'checkin' || (isToday && stepOpens(i))}
            onOpen={openStep}
            onMark={(i, on) => void run(() => setRoutineStepDone(db, day, i, on))}
            checkInOpen={openKey === 'checkin'}
            checkInBody={checkInBody}
            quiet={typing}
          />
        ) : null}
        <MomentsView
          key={`temps-${day}`}
          moments={moments}
          day={day}
          today={today}
          now={now}
          onTap={onTap}
          onGo={onGo}
          goLabel={goLabel}
          detail={detail}
          openKey={openKey}
          busy={typing}
          routineCurrent={routineCurrent}
          quietAll={typing && checkInInRoutine && openKey === 'checkin'}
          renderOpen={renderOpen}
          onToggleSlot={(s) => run(() => setSlotDone(db, s, !s.done))}
          onPlanSlot={planSlot}
          onRemoveSlot={remove}
          onAdd={() => setEditor({ mode: 'new', day })}
        />

        {/* Lot 16b : habitudes sans heure, tâches toujours visibles, notes repliées en bas (« Il y a un an » dedans). */}
        <View
          onLayout={(e) => {
            habitsY.current = e.nativeEvent.layout.y;
            if (habitsFocus) showHabits();
          }}>
          <HabitsSection habits={habitsLeft} onToggle={(h, on) => run(() => setHabitChecked(db, day, h.id, on))} onPlan={planHabit} onManage={() => setManaging(true)} onAdd={() => setAddingHabit(true)} />
        </View>

        <TasksSection
          slots={untimed}
          onToggle={(s) => run(() => setSlotDone(db, s, !s.done))}
          onOpen={openSlot}
          onPlan={planSlot}
          onRemove={remove}
          onAdd={(title) => run(() => addSlot(db, { date: day, start: '', end: '', title, habitId: null, untimed: true }, data))}
          focus={taskFocus && isToday}
          onFocused={taskFocused}
        />

        <NotesFold
          key={`notes-${day}`}
          notes={notes}
          notepad={notepadOfDay(data.notepad, day)}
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
      {blockSheet}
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
          router.push({ pathname: '/modele', params: { slot: sessionSlot.id } });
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
      />
      <ManageHabitsSheet
        visible={managing}
        data={data}
        onClose={() => setManaging(false)}
        onUpdate={(id, name, perWeek) => run(() => updateHabit(db, id, name, perWeek))}
        onArchive={(id) => run(() => archiveHabit(db, id))}
        onAdd={() => {
          // Une fenêtre à la fois : « Gérer » se ferme, puis « Nouvelle habitude » s'ouvre.
          setManaging(false);
          setTimeout(() => setAddingHabit(true), 350);
        }}
      />
      <AddHabitSheet
        visible={addingHabit}
        onClose={() => setAddingHabit(false)}
        onSubmit={(name, perWeek) =>
          run(async () => {
            await addHabit(db, name, perWeek);
            setAddingHabit(false);
          })
        }
      />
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
  // En-tête du lot 16 : intitulé 11 px, date 22 px entre ‹ ›, « + » rond et réglages.
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, paddingTop: Spacing.one },
  kicker: { fontSize: 11, letterSpacing: 0.9, marginLeft: 22 },
  dateRow: { flexDirection: 'row', alignItems: 'center', marginLeft: -8, marginTop: 2 },
  chevronHit: { width: 30, height: 36, alignItems: 'center', justifyContent: 'center' },
  chevron: { fontSize: 22, lineHeight: 24 },
  date: { flexShrink: 1, fontSize: 22, fontWeight: '500', letterSpacing: -0.2 },
  cap: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  capText: { fontSize: 20, lineHeight: 22 },
  gear: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -10 },
  openBody: { gap: Spacing.two },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 32 },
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
