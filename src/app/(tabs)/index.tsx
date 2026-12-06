import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BlockSheet } from '@/components/today/block-sheet';
import { CheckInCard } from '@/components/today/check-in-card';
import { DayArcView } from '@/components/today/day-arc';
import { Fold } from '@/components/today/fold';
import { HabitsCard } from '@/components/today/habits-card';
import { EveningMoodCard, MorningMoodCard } from '@/components/today/journal-card';
import { NotesPreview, NotesSheet } from '@/components/today/notes-card';
import { AddHabitSheet, ManageHabitsSheet, SlotDetailSheet } from '@/components/today/sheets';
import { SleepCard } from '@/components/today/sleep-card';
import { DayList, Timeline, type FixedRow, type RemoveMode } from '@/components/today/timeline';
import { VoltCard } from '@/components/today/volt-card';
import { Button, Card, IconButton, Muted, Screen, TextButton, type ScreenScroll } from '@/components/ui';
import { Display, EnergyLabels, MoodColors, MoodLabels, Spacing } from '@/constants/theme';
import {
  addHabit,
  addMeasureType,
  addNote,
  addRule,
  addSlot,
  archiveHabit,
  deleteNote,
  deleteSleep,
  ensureOccurrences,
  saveJournal,
  saveMorning,
  saveSleep,
  saveSlotNote,
  setHabitChecked,
  setPlanValidated,
  setSlotDone,
  skipSlot,
  stopRepeating,
  updateHabit,
  updateNote,
  updateRule,
} from '@/db/actions';
import { loadSettings } from '@/db/settings';
import { useAppData } from '@/hooks/use-app-data';
import { useKeyboardHeight } from '@/hooks/use-keyboard';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { requestReminderPermission } from '@/notifications/reminders';
import {
  addDays,
  checkInSummary,
  currentOrNext,
  dayArc,
  dayFlow,
  formatDuration,
  fromKey,
  greeting,
  isChallengeEnded,
  isChecked,
  isEveningDue,
  mondayOf,
  morningChecklist,
  opensSession,
  nowHM,
  parseMorningSettings,
  sameDayLastYear,
  sleepMinutes,
  sortSlots,
  suggestTags,
  topTags,
  priorityId,
  priorityText,
  voltState,
  type MorningItem,
  type NewBlock,
  type RecurringRule,
  type Slot,
  type VoltNext,
} from '@/logic';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const shortDate = (k: string) => fromKey(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' });
const longDate = (k: string) => fromKey(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

/** Lignes dépliables d'Aujourd'hui : check-in et journal dans la frise, « Il y a un an » en bas. */
type OpenRow = 'checkin' | 'journal' | 'lastYear';

export default function TodayScreen() {
  const c = useTheme();
  const { db, data, today, reload } = useAppData();
  const scrollRef = useRef<ScreenScroll>(null);
  const keyboard = useKeyboardHeight();
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addingHabit, setAddingHabit] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const [editingRule, setEditingRule] = useState<RecurringRule | null>(null);
  const [open, setOpen] = useState<Partial<Record<OpenRow, boolean>>>({});
  /** Check-in déplié en modification (lien « Modifier ») */
  const [checkInEditing, setCheckInEditing] = useState(false);
  /** Étape du check-in gardée à l'écran (humeur en cours de saisie, pastille touchée) */
  const [pin, setPin] = useState<string | null>(null);
  /** « Annuler la validation » proposé après un toucher sur l'icône ✓ du planning */
  const [planMenu, setPlanMenu] = useState(false);
  /** Feuille des notes : ouverte par « + Note » (clavier sur la nouvelle note) ou par la ligne du bas */
  const [notesOpen, setNotesOpen] = useState<'new' | 'list' | null>(null);
  /** Note ouverte en modification depuis l'aperçu */
  const [notesEdit, setNotesEdit] = useState<string | null>(null);
  const sectionY = useRef(0);
  const flowY = useRef(0);
  const journalY = useRef(0);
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
  const params = useLocalSearchParams<{ day?: string; t?: string }>();
  useOnChange(`${params.day ?? ''}|${params.t ?? ''}`, () => {
    if (params.day && /^\d{4}-\d{2}-\d{2}$/.test(params.day)) setPicked(params.day);
  });

  const day = picked ?? today;
  const isToday = day === today;
  useOnChange(day, () => {
    setOpen({});
    setCheckInEditing(false);
    setPin(null);
    setPlanMenu(false);
  });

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

  if (!data) return <Screen title="Aujourd'hui" subtitle="Chargement…" />;

  const run = async (fn: () => Promise<unknown>) => {
    await fn();
    await reload();
  };

  const now = nowHM();
  const slots = sortSlots(data.slots[day] ?? []);
  const timed = slots.filter((s) => !s.untimed);
  const untimed = slots.filter((s) => s.untimed);
  const detail: Slot | null = detailId ? slots.find((s) => s.id === detailId) ?? null : null;

  const sleep = data.sleep[day];
  const morningEntry = data.morning[day];
  const evening = data.journal[day];
  const eveningWritten = !!evening && (evening.mood != null || !!evening.text.trim());
  const activeHabits = data.habits.filter((h) => !h.archived);
  const checked = activeHabits.filter((h) => isChecked(data, day, h.id)).length;
  const notes = data.notes[day] ?? [];
  const lyKey = sameDayLastYear(day);
  const lastYear = data.journal[lyKey];
  const tags = topTags(data, today);
  const allTags = suggestTags(data);
  const pinnedId = priorityId(data, day);
  const priority = priorityText(data, day);
  const morningDone = morningEntry?.energy != null || morningEntry?.mood != null;

  const morning = parseMorningSettings(settings);
  const steps = morning.enabled ? morningChecklist(data, day, morning) : [];
  const routine = isToday ? steps : [];
  const volt = voltState(routine, slots, now, { habitsDone: checked, habitsTotal: activeHabits.length, eveningDue: isEveningDue(day, today, now, eveningWritten) });
  const arc = dayArc(data, day, now, morning);
  const current = isToday ? currentOrNext(slots, now) : null;
  const flow = dayFlow(timed, arc.wake, day, today);

  // Check-in du matin pas fait : il prend la place de Volt (l'étape en cours de saisie reste affichée jusqu'à « Terminé »).
  const pinned = pin ? routine.find((i) => i.key === pin) : undefined;
  const activeStep = pinned ?? routine.find((i) => !i.done);
  const showCheckIn = isToday && !!activeStep && (volt.phase === 'routine' || !!pinned);
  const checkInDone = steps.length ? steps.every((i) => i.done) : !!sleep && morningDone;

  // Challenge terminé depuis moins de 14 jours, dont le bilan n'a pas encore été ouvert.
  const endedChallenges = isToday
    ? data.goals.filter((g) => isChallengeEnded(g, today) && g.endDate! >= addDays(today, -14) && !settings[`challenge_${g.id}`])
    : [];
  const showReview = isToday && fromKey(today).getDay() === 0 && !data.reviews[mondayOf(today)]?.change;
  const validated = !!data.plans[day];
  const canValidate = (morning.steps.includes('plan') && day >= today) || validated;

  const toggle = (k: OpenRow) => setOpen({ ...open, [k]: !open[k] });
  const openJournal = () => {
    setOpen({ ...open, journal: true });
    // Laisse la ligne se déplier, puis défile jusqu'à elle.
    setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, sectionY.current + flowY.current + journalY.current - Spacing.three), animated: true }), 80);
  };

  const onGo = (next: VoltNext) => {
    if (next.kind === 'add') return setAdding(true);
    if (next.kind === 'journal') return openJournal();
    if (next.kind === 'step') return setPin(next.item.key);
    if (opensSession(next.slot)) return router.navigate({ pathname: '/seance', params: { slot: next.slot.id } });
    return void run(() => setSlotDone(db, next.slot, true));
  };

  const remove = (s: Slot, mode: RemoveMode) =>
    run(async () => {
      if (mode === 'stop') await stopRepeating(db, s);
      else await skipSlot(db, s);
      setDetailId(null);
    });

  const submitBlock = (b: NewBlock) =>
    run(async () => {
      // Un rappel demandé : l'autorisation d'envoyer des notifications est demandée si besoin (une seule fois).
      if (b.reminderMin != null && !b.untimed) await requestReminderPermission();
      const fields = { title: b.title, start: b.start, end: b.end, habitId: b.habitId, kind: b.kind, untimed: b.untimed, reminderMin: b.reminderMin, measureIds: b.measureIds, programId: b.programId };
      const days = b.repeat === 'custom' ? b.days : [];
      if (editingRule) {
        if (b.repeat !== 'once') await updateRule(db, editingRule.id, { ...fields, type: b.repeat, days, work: b.work }, today);
        setEditingRule(null);
        return;
      }
      if (b.repeat === 'once') await addSlot(db, { date: day, ...fields }, data);
      else await addRule(db, { ...fields, type: b.repeat, days, from: day, work: b.work });
      setAdding(false);
    });

  // ——— Cartes de saisie (check-in en haut, check-in et journal dépliés dans la frise) ———
  const previousSleep = Object.keys(data.sleep).filter((k) => k < day).sort().map((k) => data.sleep[k]).pop();
  const sleepCard = (startEditing: boolean, after?: () => void) => (
    <SleepCard
      day={day}
      isToday={isToday}
      entry={sleep}
      previous={previousSleep}
      startEditing={startEditing}
      onSave={(n) => {
        after?.();
        void run(() => saveSleep(db, { date: day, ...n }));
      }}
      onDelete={() => run(() => deleteSleep(db, day))}
    />
  );
  const morningCard = (startEditing: boolean, pinWhileTyping: boolean) => (
    <MorningMoodCard
      key={`${day}-${startEditing}`}
      day={day}
      entry={morningEntry}
      questions={morning.questions}
      tags={tags}
      allTags={allTags}
      slots={slots.filter((s) => !s.skipped)}
      pinnedId={pinnedId}
      onNewTask={(title) => {
        if (pinWhileTyping) setPin('journal');
        void run(async () => {
          const id = await addSlot(db, { date: day, title, start: '', end: '', habitId: null, kind: 'tache', untimed: true }, data);
          await saveMorning(db, day, { prioritySlot: id });
        });
      }}
      startEditing={startEditing}
      onSave={(e) => {
        // Humeur choisie depuis le check-in : l'étape reste affichée pour répondre aux questions, jusqu'à « Terminé ».
        if (pinWhileTyping) setPin('journal');
        void run(() => saveMorning(db, day, e));
      }}
      onDone={pinWhileTyping ? () => setPin(null) : undefined}
    />
  );

  const stepBody = (item: MorningItem) => {
    if (item.key === 'sleep') return sleepCard(false, () => setPin(null));
    if (item.key === 'journal') return morningCard(false, true);
    if (item.key === 'plan')
      return item.done ? (
        <Card>
          <View style={styles.stepRow}>
            <Muted style={styles.flex}>Planning validé ✓</Muted>
            <TextButton label="Annuler" onPress={() => run(() => setPlanValidated(db, day, false))} accessibilityLabel="Annuler la validation du planning" />
          </View>
        </Card>
      ) : (
        <Card>
          <Text style={[styles.stepTitle, { color: c.text }]}>Ton planning du jour</Text>
          <Muted>Jette un œil à la frise ci-dessous, ajuste si besoin, puis valide.</Muted>
          <Button
            label="Valider le planning"
            onPress={() => {
              setPin(null);
              void run(() => setPlanValidated(db, day, true));
            }}
          />
        </Card>
      );
    const habitId = item.habitId!;
    return (
      <Card>
        <Text style={[styles.stepTitle, { color: c.text }]} numberOfLines={2}>
          {item.label}
        </Text>
        {item.done ? (
          <View style={styles.stepRow}>
            <Muted style={styles.flex}>Fait ✓</Muted>
            <TextButton label="Décocher" onPress={() => run(() => setHabitChecked(db, day, habitId, false))} accessibilityLabel={`Décocher ${item.label}`} />
          </View>
        ) : item.durationMin ? (
          <Button label={`Go · ${item.durationMin} min`} onPress={() => router.navigate({ pathname: '/meditation', params: { habit: habitId } })} />
        ) : (
          <Button
            label="Fait"
            onPress={() => {
              setPin(null);
              void run(() => setHabitChecked(db, day, habitId, true));
            }}
          />
        )}
      </Card>
    );
  };

  const moodLabel = morningEntry?.mood != null ? MoodLabels[morningEntry.mood] : null;
  // Énergie du matin ; avant déc. 2026, l'humeur du matin en tient lieu.
  const energyText = morningEntry?.energy != null ? `Énergie ${morningEntry.energy + 1}/5` : moodLabel;
  const sleepText = sleep ? formatDuration(sleepMinutes(sleep.bed, sleep.wake)) : null;
  const checkInRow: FixedRow = {
    title: 'Check-in',
    detail: checkInSummary(sleepText, energyText),
    done: checkInDone,
    open: !!open.checkin,
    onToggle: () => {
      toggle('checkin');
      setCheckInEditing(false);
    },
    body: checkInEditing ? (
      <>
        {sleepCard(true)}
        {morningCard(true, false)}
        <View style={{ alignItems: 'flex-start' }}>
          <TextButton label="Fermer" onPress={() => setCheckInEditing(false)} accessibilityLabel="Fermer la modification du check-in" />
        </View>
      </>
    ) : (
      <View style={[styles.facts, { borderColor: c.line }]}>
        <Fact label="Nuit" value={sleep ? `${sleep.bed} → ${sleep.wake} · ${sleepText}` : 'À noter'} />
        <Fact label="Énergie" value={morningEntry?.energy != null ? `${morningEntry.energy + 1}/5 · ${EnergyLabels[morningEntry.energy].toLowerCase()}` : 'À noter'} />
        {moodLabel ? <Fact label="Humeur" value={moodLabel} /> : null}
        <Fact label="Priorité" value={priority ? `${pinnedId ? '★ ' : ''}${priority}` : 'Pas choisie'} />
        <View style={{ alignItems: 'flex-start' }}>
          <TextButton label="Modifier" onPress={() => setCheckInEditing(true)} accessibilityLabel="Modifier le check-in" />
        </View>
      </View>
    ),
  };
  const eveningDue = isEveningDue(day, today, now, eveningWritten);
  const journalRow: FixedRow = {
    title: 'Journal du soir',
    detail: eveningWritten ? (evening!.mood != null ? `Fait · ${MoodLabels[evening!.mood].toLowerCase()}` : 'Fait') : 'À écrire',
    done: eveningWritten,
    current: eveningDue,
    open: !!open.journal,
    onToggle: () => toggle('journal'),
    body: (
      <EveningMoodCard
        key={day}
        day={day}
        entry={evening}
        tags={tags}
        allTags={allTags}
        onSave={(e) => run(() => saveJournal(db, day, e))}
        priority={priority}
        kept={morningEntry?.priorityKept ?? null}
        onPriorityKept={(v) => run(() => saveMorning(db, day, { priorityKept: v }))}
      />
    ),
  };

  const dayType = data.daysOff[day] === 'vacances' ? 'Vacances' : data.daysOff[day] ? 'Jour off' : [0, 6].includes(fromKey(day).getDay()) ? 'Week-end' : 'Travail';
  const meta = [isToday ? capitalize(shortDate(day)) : day < today ? 'Journée passée' : 'À venir', dayType].join(' · ');

  // En-tête compact (≈ 150 px) : bonjour et réglages, date, puis l'arc aplati de la journée.
  const header = (
    <View style={styles.header}>
      <View style={styles.headerTop}>
        <Text style={[styles.hello, { color: c.text }]} numberOfLines={2}>
          {isToday ? greeting(settings.first_name) : capitalize(longDate(day))}
          <Text style={{ color: c.accent }}>.</Text>
        </Text>
        <IconButton label="Réglages" glyph={'⚙︎'} onPress={() => router.navigate('/reglages')} />
      </View>
      <View style={styles.metaRow}>
        <Pressable onPress={() => setPicked(addDays(day, -1))} hitSlop={8} accessibilityRole="button" accessibilityLabel="Jour précédent" style={styles.chevronHit}>
          <Text style={[styles.chevron, { color: c.textSecondary }]}>‹</Text>
        </Pressable>
        <Text style={[styles.meta, { color: c.textSecondary }]} numberOfLines={1}>
          {meta}
        </Text>
        <Pressable onPress={() => setPicked(addDays(day, 1))} hitSlop={8} accessibilityRole="button" accessibilityLabel="Jour suivant" style={styles.chevronHit}>
          <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
        </Pressable>
      </View>
      {isToday ? <DayArcView arc={arc} now={now} /> : null}
    </View>
  );

  return (
    <View style={styles.flex}>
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

        {showCheckIn ? (
          <CheckInCard items={routine} percent={volt.phase === 'routine' ? volt.percent : 100} active={activeStep} onPick={setPin}>
            {stepBody(activeStep!)}
          </CheckInCard>
        ) : isToday ? (
          <VoltCard volt={volt} now={now} onGo={onGo} />
        ) : null}

        <View style={styles.section} onLayout={(e) => (sectionY.current = e.nativeEvent.layout.y)}>
          <View style={styles.sectionHead}>
            <View style={styles.titleRow}>
              <Text style={[styles.kicker, { color: c.textSecondary }]}>PLANNING DU JOUR</Text>
              {canValidate ? (
                <Pressable
                  onPress={() => (validated ? setPlanMenu(!planMenu) : run(() => setPlanValidated(db, day, true)))}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={validated ? 'Planning validé' : 'Planning à valider'}
                  style={({ pressed }) => [styles.validIcon, { borderColor: validated ? c.accent : c.faint, backgroundColor: validated ? c.accent : 'transparent' }, pressed && { opacity: 0.6 }]}>
                  <Text style={[styles.validMark, { color: validated ? c.onAccent : c.textSecondary }]}>✓</Text>
                </Pressable>
              ) : null}
            </View>
            <TextButton label="+ Ajouter" onPress={() => setAdding(true)} accessibilityLabel="Ajouter un bloc" />
          </View>
          {planMenu && validated ? (
            <View style={styles.stepRow}>
              <Muted style={styles.flex}>Planning validé.</Muted>
              <TextButton
                label="Annuler la validation"
                onPress={() => {
                  setPlanMenu(false);
                  void run(() => setPlanValidated(db, day, false));
                }}
                accessibilityLabel="Annuler la validation du planning"
              />
            </View>
          ) : null}
          {flow.length ? (
            <View onLayout={(e) => (flowY.current = e.nativeEvent.layout.y)}>
              <Timeline
                items={flow}
                currentId={current?.slot.id ?? null}
                data={data}
                checkIn={checkInRow}
                evening={journalRow}
                onJournalLayout={(y) => (journalY.current = y)}
                onToggle={(s) => run(() => setSlotDone(db, s, !s.done))}
                onOpen={(s) => setDetailId(s.id)}
                onRemove={remove}
                priorityId={pinnedId}
              />
            </View>
          ) : null}
          {!timed.length ? <Muted>{untimed.length ? 'Rien à heure fixe.' : 'Rien de prévu. Ajoute un bloc, avec ou sans heure.'}</Muted> : null}
        </View>

        {untimed.length ? (
          <View style={styles.section}>
            <Text style={[styles.kicker, { color: c.textSecondary }]}>DANS LA JOURNÉE</Text>
            <DayList slots={untimed} data={data} onToggle={(s) => run(() => setSlotDone(db, s, !s.done))} onOpen={(s) => setDetailId(s.id)} onRemove={remove} priorityId={pinnedId} />
          </View>
        ) : null}

        <HabitsCard
          key={day}
          data={data}
          day={day}
          today={today}
          onToggle={(id, on) => run(() => setHabitChecked(db, day, id, on))}
          onAdd={() => setAddingHabit(true)}
          onManage={() => setManaging(true)}
        />

        {lastYear && (lastYear.text || lastYear.mood !== null) ? (
          <Fold
            title="Il y a un an"
            summary={fromKey(lyKey).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}
            open={!!open.lastYear}
            onToggle={() => toggle('lastYear')}>
            <Pressable style={styles.lastYear} onPress={() => setPicked(lyKey)} accessibilityRole="button" accessibilityLabel="Ouvrir cette journée">
              <View style={[styles.dot, { backgroundColor: lastYear.mood !== null ? MoodColors[lastYear.mood] : c.line }]} />
              <Text style={{ color: lastYear.text ? c.text : c.textSecondary, flex: 1, fontSize: 15, lineHeight: 21 }}>{lastYear.text || 'Pas de note'}</Text>
            </Pressable>
          </Fold>
        ) : null}

        {notes.length ? (
          <NotesPreview
            notes={notes}
            onOpen={(id) => {
              setNotesEdit(id ?? null);
              setNotesOpen('list');
            }}
          />
        ) : null}
        {/* Place du bouton flottant : le bas du contenu peut toujours défiler au-dessus de lui. */}
        <View style={styles.fabSpace} />
      </Screen>

      {/* Bouton flottant « + Note », au-dessus de la barre d'onglets ; caché clavier ouvert (il ne doit rien recouvrir). */}
      {!keyboard ? (
        <Pressable
          onPress={() => setNotesOpen('new')}
          accessibilityRole="button"
          accessibilityLabel="Nouvelle note rapide"
          style={({ pressed }) => [styles.fab, { backgroundColor: c.accent, boxShadow: `0 4px 14px rgba(0,0,0,0.5)` }, pressed && { opacity: 0.8 }]}>
          <Text style={[styles.fabText, { color: c.onAccent }]}>+ Note</Text>
        </Pressable>
      ) : null}

      <NotesSheet
        visible={!!notesOpen}
        focusNew={notesOpen === 'new'}
        editId={notesOpen === 'list' ? notesEdit : null}
        onClose={() => setNotesOpen(null)}
        notes={notes}
        onAdd={(text) => run(() => addNote(db, day, nowHM(), text))}
        onUpdate={(id, text) => run(() => updateNote(db, id, text))}
        onDelete={(id) => run(() => deleteNote(db, id))}
      />
      <BlockSheet
        visible={adding || !!editingRule}
        day={day}
        data={data}
        rule={editingRule}
        onClose={() => {
          setAdding(false);
          setEditingRule(null);
        }}
        onSubmit={submitBlock}
        onAddMeasureType={async (name, unit) => {
          const id = await addMeasureType(db, { name, unit, kind: 'nombre' });
          await reload();
          return id;
        }}
      />
      <SlotDetailSheet
        slot={detail}
        data={data}
        onClose={() => setDetailId(null)}
        onSaveNote={(note) => detail && run(() => saveSlotNote(db, detail.id, note))}
        onRemove={(mode) => detail && remove(detail, mode)}
        pinned={!!detail && detail.id === pinnedId}
        onPin={detail && !detail.skipped ? (on) => run(() => saveMorning(db, day, { prioritySlot: on ? detail.id : null })) : undefined}
        onStartSession={() => {
          if (!detail) return;
          setDetailId(null);
          router.navigate({ pathname: '/seance', params: { slot: detail.id } });
        }}
        onEditRule={(rule) => {
          setDetailId(null);
          // Laisse la première feuille se fermer avant d'ouvrir la suivante (iOS n'en affiche qu'une à la fois).
          setTimeout(() => setEditingRule(rule), 350);
        }}
      />
      <ManageHabitsSheet
        visible={managing}
        data={data}
        onClose={() => setManaging(false)}
        onUpdate={(id, name, perWeek) => run(() => updateHabit(db, id, name, perWeek))}
        onArchive={(id) => run(() => archiveHabit(db, id))}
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
  header: { paddingTop: Spacing.one, gap: 2 },
  headerTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two, minHeight: 44 },
  hello: { flex: 1, fontFamily: Display.bold, fontSize: 32, lineHeight: 40, letterSpacing: -0.8, paddingTop: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', height: 28, marginLeft: -12 },
  chevronHit: { width: 36, height: 28, alignItems: 'center', justifyContent: 'center' },
  chevron: { fontSize: 22, lineHeight: 24 },
  meta: { flexShrink: 1, fontSize: 13 },
  section: { gap: Spacing.two },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  kicker: { fontSize: 11, fontWeight: '600', letterSpacing: 1.4 },
  validIcon: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  validMark: { fontSize: 12, lineHeight: 14, fontWeight: '800' },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 32 },
  stepTitle: { fontFamily: Display.semibold, fontSize: 17 },
  facts: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 8 },
  fact: { flexDirection: 'row', gap: Spacing.two },
  factLabel: { width: 64, fontSize: 13, paddingTop: 1 },
  factValue: { flex: 1, fontSize: 15, lineHeight: 20 },
  alert: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two, borderWidth: 1, borderLeftWidth: 3, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  alertText: { flex: 1, fontSize: 14, fontWeight: '500' },
  lastYear: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start', minHeight: 44 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 6 },
  fabSpace: { height: 48 },
  // L'écran s'arrête déjà au-dessus de la barre d'onglets (Android, iPhone, web) : pas de marge en plus.
  fab: { position: 'absolute', right: Spacing.three, bottom: Spacing.three, minHeight: 48, paddingHorizontal: 20, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  fabText: { fontSize: 15, fontWeight: '700' },
});
