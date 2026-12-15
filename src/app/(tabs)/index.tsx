import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SessionSheet } from '@/components/session/session-sheet';
import { Fold } from '@/components/today/fold';
import { EveningCard } from '@/components/today/journal-card';
import { MomentsView } from '@/components/today/moments';
import { MorningEntryCard } from '@/components/today/morning-entry-card';
import { NotesPreview, NotesSheet } from '@/components/today/notes-card';
import { AddHabitSheet, ManageHabitsSheet } from '@/components/today/sheets';
import { UntimedSection } from '@/components/today/timeline';
import { HabitsLine } from '@/components/today/habits-line';
import { Button, Card, Muted, Screen, TextButton } from '@/components/ui';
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
  saveJournal,
  saveMorning,
  saveSleep,
  setHabitChecked,
  setPlanValidated,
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
  blockDetail,
  checkInSummary,
  dayArc,
  dayMoments,
  formatDuration,
  findWidgetBlock,
  fromKey,
  isChallengeEnded,
  mondayOf,
  morningChecklist,
  opensSession,
  nowHM,
  parseMorningSettings,
  planBalance,
  presetById,
  remainingLabel,
  sameDayLastYear,
  sleepMinutes,
  slotNote,
  sortSlots,
  todoItems,
  todoSummary,
  type Activity,
  type Habit,
  type MorningItem,
  type Slot,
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
  const [addingHabit, setAddingHabit] = useState(false);
  const [managing, setManaging] = useState(false);
  /** Activité dépliée dans son temps : « checkin » ou « journal » */
  const [openKey, setOpenKey] = useState<string | null>(null);
  /** Check-in déplié en modification (lien « Modifier ») */
  const [checkInEditing, setCheckInEditing] = useState(false);
  /** Tâche sans heure dont le menu d'appui long est ouvert */
  const [taskMenu, setTaskMenu] = useState<string | null>(null);
  const [lastYearOpen, setLastYearOpen] = useState(false);
  /** Feuille des notes : ouverte par « + Note » (clavier sur la nouvelle note) ou par la ligne du bas */
  const [notesOpen, setNotesOpen] = useState<'new' | 'list' | null>(null);
  /** Note ouverte en modification depuis l'aperçu */
  const [notesEdit, setNotesEdit] = useState<string | null>(null);
  const [settings, setSettings] = useState<Record<string, string>>({});
  useEffect(() => {
    void loadSettings(db).then(setSettings);
  }, [db, data]);
  // Retour depuis Réglages (prénom, routine du matin changés) : relit les réglages.
  useFocusEffect(
    useCallback(() => {
      void loadSettings(db).then(setSettings);
    }, [db]),
  );

  // Jour demandé depuis un autre onglet (Journal) : ?day=YYYY-MM-DD, t = horodatage pour rouvrir le même jour.
  // Widgets Android : « + Note » (?note=1) ouvre la saisie d'une note du jour, clavier sorti ; toucher un bloc
  // (?day=…&block=…) ouvre ce bloc (w=1 : lien venu d'un widget). Effacés une fois lus, pour qu'un même toucher rouvre.
  const params = useLocalSearchParams<{ day?: string; t?: string; note?: string; block?: string; w?: string }>();
  const [widgetBlock, setWidgetBlock] = useState<{ day: string; key: string } | null>(null);
  useOnChange(`${params.day ?? ''}|${params.t ?? ''}|${params.note ?? ''}|${params.block ?? ''}|${params.w ?? ''}`, () => {
    const asked = params.day && /^\d{4}-\d{2}-\d{2}$/.test(params.day) ? params.day : null;
    if (params.note) {
      setPicked(null);
      setEditor(null);
      setSessionId(null);
      setNotesOpen('new');
    } else if (asked) setPicked(asked);
    // Une nouvelle demande remplace la précédente (un bloc introuvable, supprimé depuis, n'ouvre rien).
    if (params.block && asked && !params.note) setWidgetBlock({ day: asked, key: params.block });
  });
  // Effacés sur cet écran-ci (router.setParams viserait le groupe d'onglets, pas Aujourd'hui).
  const navigation = useNavigation();
  const fromWidget = !!(params.note || params.block || params.w);
  useEffect(() => {
    if (fromWidget) navigation.setParams({ note: undefined, block: undefined, w: undefined } as never);
  }, [fromWidget, navigation]);

  const day = picked ?? today;
  const isToday = day === today;
  useOnChange(day, () => {
    setOpenKey(null);
    setCheckInEditing(false);
    setTaskMenu(null);
    setLastYearOpen(false);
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

  // Bloc demandé par le widget : ouvert dès qu'il existe (une répétition est créée au chargement du jour).
  const widgetSlot = data && widgetBlock && widgetBlock.day === day ? findWidgetBlock(data.slots[day] ?? [], widgetBlock.key) : undefined;
  useOnChange(widgetSlot?.id ?? '', () => {
    if (!widgetSlot) return;
    setWidgetBlock(null);
    setNotesOpen(null);
    if (opensSession(widgetSlot)) setSessionId(widgetSlot.id);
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
  const todoHead = todoSummary(data, day, todo);
  const sessionSlot = sessionId ? (slots.find((s) => s.id === sessionId) ?? null) : null;
  /** Toucher un bloc : un bloc Séance lié à un modèle ouvre sa fiche (exercices, Commencer) ; les autres, l'éditeur. */
  const openSlot = (s: Slot) => (opensSession(s) ? setSessionId(s.id) : setEditor({ mode: 'edit', slot: s }));
  const openSession = (id: string) => router.navigate({ pathname: '/seance', params: { slot: id } });

  const sleep = data.sleep[day];
  const morningEntry = data.morning[day];
  const evening = data.journal[day];
  const eveningWritten = !!evening && (evening.mood != null || !!evening.text.trim());
  const notes = data.notes[day] ?? [];
  const lyKey = sameDayLastYear(day);
  const lastYear = data.journal[lyKey];
  const morningDone = morningEntry?.energy != null || morningEntry?.mood != null;

  const morning = parseMorningSettings(settings);
  const steps = morning.enabled ? morningChecklist(data, day, morning) : [];
  /** Étapes du check-in lui-même (nuit et énergie, validation du planning) ; les habitudes du matin sont des ronds. */
  const checkInSteps = steps.filter((i) => i.key === 'sleep' || i.key === 'plan');
  const routine = steps.filter((i) => !!i.habitId);
  const checkInDone = checkInSteps.length ? checkInSteps.every((i) => i.done) : !!sleep && morningDone;
  const wake = dayArc(data, day, now, morning).wake;
  const moments = dayMoments(data, { day, today, now, wake, checkInDone, routine, journalDone: eveningWritten });

  // Challenge terminé depuis moins de 14 jours, dont le bilan n'a pas encore été ouvert.
  const endedChallenges = isToday
    ? data.goals.filter((g) => isChallengeEnded(g, today) && g.endDate! >= addDays(today, -14) && !settings[`challenge_${g.id}`])
    : [];
  const showReview = isToday && fromKey(today).getDay() === 0 && !data.reviews[mondayOf(today)]?.change;
  const validated = !!data.plans[day];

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
  // Énergie du matin ; avant déc. 2026, l'humeur du matin en tient lieu.
  const energyText = morningEntry?.energy != null ? `Énergie ${morningEntry.energy + 1}/5` : moodLabel;
  const sleepText = sleep ? formatDuration(sleepMinutes(sleep.bed, sleep.wake)) : null;
  const stepLeft = checkInSteps.find((i) => !i.done);

  const checkInBody = () => {
    if (checkInEditing) return morningEntryCard(true, () => setCheckInEditing(false));
    if (!checkInDone && (stepLeft?.key === 'sleep' || !checkInSteps.length)) return morningEntryCard(false);
    if (!checkInDone && stepLeft?.key === 'plan')
      return (
        <Card>
          <Text style={[styles.stepTitle, { color: c.text }]}>Ton planning du jour</Text>
          <Muted>Jette un œil à la journée, ajuste si besoin, puis valide.</Muted>
          <Button label="Valider le planning" onPress={() => run(() => setPlanValidated(db, day, true))} />
        </Card>
      );
    return (
      <View style={styles.facts}>
        <Fact label="Nuit" value={sleep ? `${sleep.bed} → ${sleep.wake} · ${sleepText}` : 'À noter'} />
        <Fact label="Énergie" value={morningEntry?.energy != null ? `${morningEntry.energy + 1}/5 · ${EnergyLabels[morningEntry.energy].toLowerCase()}` : 'À noter'} />
        {moodLabel ? <Fact label="Humeur" value={moodLabel} /> : null}
        <View style={styles.stepRow}>
          <TextButton label="Modifier" onPress={() => setCheckInEditing(true)} accessibilityLabel="Modifier le check-in" />
          {validated ? (
            <>
              <Muted style={styles.flex}>Planning validé ✓</Muted>
              <TextButton label="Annuler" onPress={() => run(() => setPlanValidated(db, day, false))} accessibilityLabel="Annuler la validation du planning" />
            </>
          ) : null}
        </View>
      </View>
    );
  };

  // ——— Actions des activités : toucher un rond, le bouton jaune, le détail ———
  const launchRoutine = (item: MorningItem) => {
    const habitId = item.habitId!;
    if (item.preset) return router.navigate({ pathname: '/intervalles', params: { habit: habitId } });
    if (item.durationMin) return router.navigate({ pathname: '/meditation', params: { habit: habitId } });
    return void run(() => setHabitChecked(db, day, habitId, true));
  };
  const toggleOpen = (key: string) => {
    setOpenKey(openKey === key ? null : key);
    setCheckInEditing(false);
  };
  const onTap = (a: Activity) => {
    if (a.kind === 'checkin' || a.kind === 'journal') return toggleOpen(a.key);
    if (a.kind === 'routine') return a.done ? void run(() => setHabitChecked(db, day, a.item.habitId!, false)) : launchRoutine(a.item);
    return openSlot(a.slot);
  };
  const onGo = (a: Activity) => {
    if (a.kind === 'checkin' || a.kind === 'journal') return setOpenKey(a.key);
    if (a.kind === 'routine') return launchRoutine(a.item);
    if (opensSession(a.slot)) return openSession(a.slot.id);
    return void run(() => setSlotDone(db, a.slot, true));
  };
  const goLabel = (a: Activity) => {
    if (a.kind === 'checkin') return 'Commencer';
    if (a.kind === 'journal') return 'Écrire';
    if (a.kind === 'routine') return a.item.preset || a.item.durationMin ? 'Lancer' : 'Fait';
    if (opensSession(a.slot)) return 'Commencer';
    return a.slot.start <= now ? 'Terminé' : 'Fait';
  };
  const detail = (a: Activity) => {
    if (a.kind === 'checkin') return checkInDone ? checkInSummary(sleepText, energyText) : 'Nuit et énergie · 30 s';
    if (a.kind === 'journal') return eveningWritten ? (evening!.mood != null ? `Fait · ${MoodLabels[evening!.mood].toLowerCase()}` : 'Fait') : 'Comment s’est passée ta journée ?';
    if (a.kind === 'routine')
      return a.item.preset ? (presetById(a.item.preset)?.name ?? 'Intervalles') : a.item.durationMin ? `${a.item.durationMin} min` : 'Habitude du matin';
    return [`${a.slot.start} – ${a.slot.end}`, remainingLabel(a.slot.start, a.slot.end, isToday ? now : ''), blockDetail({ ...a.slot, note: slotNote(data, a.slot) })]
      .filter(Boolean)
      .join(' · ');
  };
  const renderOpen = (a: Activity) =>
    a.kind === 'checkin' ? (
      <View style={styles.openBody}>{checkInBody()}</View>
    ) : a.kind === 'journal' ? (
      <View style={styles.openBody}>
        <EveningCard key={day} day={day} entry={evening} balance={planBalance(data, day)} onSave={(e) => run(() => saveJournal(db, day, e))} />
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
        <Text style={[styles.gearText, { color: c.textSecondary }]}>{'⚙︎'}</Text>
      </Pressable>
    </View>
  );

  return (
    <View style={styles.flex}>
      <ExactAlarmSheet db={db} morningEnabled={morning.enabled} />
      <WakeScreenSheet db={db} morningEnabled={morning.enabled} />
      <Screen header={header}>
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

        {/* Lot 16a : trois temps (Matin, Journée, Soir) à la place de l'arc, de Volt et de la frise. */}
        <MomentsView
          key={day}
          moments={moments}
          day={day}
          today={today}
          now={now}
          onTap={onTap}
          onGo={onGo}
          goLabel={goLabel}
          detail={detail}
          openKey={openKey}
          renderOpen={renderOpen}
          onToggleSlot={(s) => run(() => setSlotDone(db, s, !s.done))}
          onPlanSlot={planSlot}
          onRemoveSlot={remove}
          onAdd={() => setEditor({ mode: 'new', day })}
        />

        {/* Gardés tels quels jusqu'au lot 16b : habitudes, tâches sans heure, notes, « Il y a un an ». */}
        <HabitsLine items={todo} onToggleHabit={(h, on) => run(() => setHabitChecked(db, day, h.id, on))} onPlanHabit={planHabit} summary={todoHead} onManageHabits={() => setManaging(true)} />

        <View style={styles.tasks}>
          <Text style={[styles.tasksKicker, { color: c.textSecondary }]}>TÂCHES</Text>
          <UntimedSection
            slots={untimed}
            onPlan={planSlot}
            onAdd={(title) => run(() => addSlot(db, { date: day, start: '', end: '', title, habitId: null, untimed: true }, data))}
            menu={taskMenu}
            setMenu={setTaskMenu}
            data={data}
            onToggle={(s) => run(() => setSlotDone(db, s, !s.done))}
            onOpen={openSlot}
            onRemove={remove}
          />
        </View>

        <NotesPreview
          notes={notes}
          onNew={() => setNotesOpen('new')}
          onOpen={(id) => {
            setNotesEdit(id ?? null);
            setNotesOpen('list');
          }}
        />

        {lastYear && (lastYear.text || lastYear.mood !== null) ? (
          <Fold
            title="Il y a un an"
            summary={fromKey(lyKey).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}
            open={lastYearOpen}
            onToggle={() => setLastYearOpen(!lastYearOpen)}>
            <Pressable style={styles.lastYear} onPress={() => setPicked(lyKey)} accessibilityRole="button" accessibilityLabel="Ouvrir cette journée">
              <View style={[styles.dot, { backgroundColor: lastYear.mood !== null ? MoodColors[lastYear.mood] : c.line }]} />
              <Text style={{ color: lastYear.text ? c.text : c.textSecondary, flex: 1, fontSize: 15, lineHeight: 21 }}>{lastYear.text || 'Pas de note'}</Text>
            </Pressable>
          </Fold>
        ) : null}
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
      />
      {blockSheet}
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
  gearText: { fontSize: 18 },
  openBody: { gap: Spacing.two },
  tasks: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)', paddingTop: 10 },
  tasksKicker: { fontSize: 11, letterSpacing: 0.66, marginBottom: 4 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 32 },
  stepTitle: { fontWeight: '500', fontSize: 17 },
  facts: { gap: 8 },
  fact: { flexDirection: 'row', gap: Spacing.two },
  factLabel: { width: 64, fontSize: 13, paddingTop: 1 },
  factValue: { flex: 1, fontSize: 15, lineHeight: 20 },
  alert: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two, borderWidth: 1, borderLeftWidth: 3, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  alertText: { flex: 1, fontSize: 14, fontWeight: '500' },
  lastYear: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start', minHeight: 44 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 6 },
});
