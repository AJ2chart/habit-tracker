import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BlockSheet } from '@/components/today/block-sheet';
import { DayArcView } from '@/components/today/day-arc';
import { Fold } from '@/components/today/fold';
import { HabitsCard } from '@/components/today/habits-card';
import { EveningMoodCard, MorningMoodCard } from '@/components/today/journal-card';
import { NotesCard } from '@/components/today/notes-card';
import { AddHabitSheet, ManageHabitsSheet, SlotDetailSheet } from '@/components/today/sheets';
import { SleepCard } from '@/components/today/sleep-card';
import { DayList, Timeline, type RemoveMode } from '@/components/today/timeline';
import { VoltCard } from '@/components/today/volt-card';
import { IconButton, Muted, Screen, TextButton, type ScreenScroll } from '@/components/ui';
import { Display, MoodColors, MoodLabels, Spacing } from '@/constants/theme';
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
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { requestReminderPermission } from '@/notifications/reminders';
import {
  addDays,
  currentOrNext,
  dayArc,
  formatDuration,
  fromKey,
  greeting,
  isChallengeEnded,
  mondayOf,
  morningChecklist,
  opensSession,
  nowHM,
  parseMorningSettings,
  sameDayLastYear,
  sleepMinutes,
  sortSlots,
  suggestTags,
  todayFolds,
  voltState,
  type NewBlock,
  type RecurringRule,
  type Slot,
  type TodayFold,
  type VoltNext,
} from '@/logic';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const shortDate = (k: string) => fromKey(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short' });
const longDate = (k: string) => fromKey(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

export default function TodayScreen() {
  const c = useTheme();
  const { db, data, today, reload } = useAppData();
  const scrollRef = useRef<ScreenScroll>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addingHabit, setAddingHabit] = useState(false);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const [editingRule, setEditingRule] = useState<RecurringRule | null>(null);
  /** Sections de « Ma journée » ouvertes ou fermées à la main (sinon : ouverture d'office) */
  const [folds, setFolds] = useState<Partial<Record<TodayFold | 'lastYear', boolean>>>({});
  const foldsY = useRef<Record<string, number>>({});
  const sectionY = useRef(0);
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
  useOnChange(day, () => setFolds({}));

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

  const morning = parseMorningSettings(settings);
  const routine = isToday && morning.enabled ? morningChecklist(data, day, morning) : [];
  const volt = voltState(routine, slots, now);
  const arc = dayArc(data, day, now, morning);
  const current = isToday ? currentOrNext(slots, now) : null;

  // Challenge terminé depuis moins de 14 jours, dont le bilan n'a pas encore été ouvert.
  const endedChallenges = isToday
    ? data.goals.filter((g) => isChallengeEnded(g, today) && g.endDate! >= addDays(today, -14) && !settings[`challenge_${g.id}`])
    : [];
  const showReview = isToday && fromKey(today).getDay() === 0 && !data.reviews[mondayOf(today)]?.change;
  const canValidate = (morning.steps.includes('plan') && day >= today) || !!data.plans[day];

  const layout = todayFolds(day, today, new Date().getHours(), !!data.journal[day]);
  const isOpen = (k: TodayFold | 'lastYear') => folds[k] ?? layout.open === k;
  const toggle = (k: TodayFold | 'lastYear') => setFolds({ ...folds, [k]: !isOpen(k) });
  const openAndShow = (k: TodayFold) => {
    setFolds({ ...folds, [k]: true });
    // Laisse la section s'ouvrir, puis défile jusqu'à elle.
    setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, sectionY.current + (foldsY.current[k] ?? 0) - Spacing.three), animated: true }), 80);
  };

  const onGo = (next: VoltNext) => {
    if (next.kind === 'add') return setAdding(true);
    if (next.kind === 'slot') {
      if (opensSession(next.slot)) return router.navigate({ pathname: '/seance', params: { slot: next.slot.id } });
      return void run(() => setSlotDone(db, next.slot, true));
    }
    const item = next.item;
    if (item.habitId && item.durationMin) return router.navigate({ pathname: '/meditation', params: { habit: item.habitId } });
    if (item.habitId) return void run(() => setHabitChecked(db, day, item.habitId!, true));
    if (item.key === 'plan') return void run(() => setPlanValidated(db, day, true));
    openAndShow(item.key === 'sleep' ? 'sleep' : 'morning');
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

  // ——— Résumés des sections repliées ———
  const sleep = data.sleep[day];
  const activeHabits = data.habits.filter((h) => !h.archived);
  const checked = activeHabits.filter((h) => (data.checks[day] ?? []).includes(h.id)).length;
  const notes = data.notes[day] ?? [];
  const evening = data.journal[day];
  const lyKey = sameDayLastYear(day);
  const lastYear = data.journal[lyKey];
  const tags = suggestTags(data);
  const moodText = (m: number | null | undefined, empty: string) => (m != null ? MoodLabels[m] : empty);

  const foldViews: Record<TodayFold, { title: string; summary: string; body: ReactNode }> = {
    sleep: {
      title: 'Nuit',
      summary: sleep ? `${sleep.bed} → ${sleep.wake} · ${formatDuration(sleepMinutes(sleep.bed, sleep.wake))}` : 'À noter',
      body: (
        <SleepCard
          day={day}
          isToday={isToday}
          entry={sleep}
          previous={Object.keys(data.sleep).filter((k) => k < day).sort().map((k) => data.sleep[k]).pop()}
          onSave={(n) => run(() => saveSleep(db, { date: day, ...n }))}
          onDelete={() => run(() => deleteSleep(db, day))}
        />
      ),
    },
    morning: {
      title: 'Ce matin',
      summary: moodText(data.morning[day]?.mood, 'À remplir'),
      body: <MorningMoodCard key={day} day={day} entry={data.morning[day]} questions={morning.questions} tags={tags} onSave={(e) => run(() => saveMorning(db, day, e))} />,
    },
    habits: {
      title: 'Habitudes',
      summary: activeHabits.length ? `${checked}/${activeHabits.length} cochée${checked > 1 ? 's' : ''}` : 'Aucune',
      body: (
        <HabitsCard
          key={day}
          data={data}
          day={day}
          today={today}
          onToggle={(id, on) => run(() => setHabitChecked(db, day, id, on))}
          onAdd={() => setAddingHabit(true)}
          onManage={() => setManaging(true)}
        />
      ),
    },
    notes: {
      title: 'Notes',
      summary: notes.length ? `${notes.length} note${notes.length > 1 ? 's' : ''}` : 'Aucune',
      body: (
        <NotesCard
          notes={notes}
          onAdd={(text) => run(() => addNote(db, day, nowHM(), text))}
          onUpdate={(id, text) => run(() => updateNote(db, id, text))}
          onDelete={(id) => run(() => deleteNote(db, id))}
        />
      ),
    },
    evening: {
      title: isToday ? 'Ce soir' : 'Le soir',
      summary: evening ? moodText(evening.mood, evening.text ? 'Écrit' : 'À écrire') : 'À écrire',
      body: (
        <EveningMoodCard
          key={day}
          day={day}
          entry={evening}
          tags={tags}
          onSave={(e) => run(() => saveJournal(db, day, e))}
          morning={data.morning[day]}
          onPriorityKept={(v) => run(() => saveMorning(db, day, { priorityKept: v }))}
        />
      ),
    },
  };

  const dayType = data.daysOff[day] === 'vacances' ? 'Vacances' : data.daysOff[day] ? 'Jour off' : [0, 6].includes(fromKey(day).getDay()) ? 'Week-end' : 'Travail';
  const meta = [
    isToday ? capitalize(shortDate(day)) : day < today ? 'Journée passée' : 'À venir',
    dayType,
    sleep ? `nuit ${formatDuration(sleepMinutes(sleep.bed, sleep.wake))}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const header = (
    <View style={styles.header}>
      <View style={styles.headerTop}>
        <View style={styles.metaRow}>
          <Pressable onPress={() => setPicked(addDays(day, -1))} accessibilityRole="button" accessibilityLabel="Jour précédent" style={styles.chevronHit}>
            <Text style={[styles.chevron, { color: c.textSecondary }]}>‹</Text>
          </Pressable>
          <Text style={[styles.meta, { color: c.textSecondary }]} numberOfLines={1}>
            {meta}
          </Text>
          <Pressable onPress={() => setPicked(addDays(day, 1))} accessibilityRole="button" accessibilityLabel="Jour suivant" style={styles.chevronHit}>
            <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
          </Pressable>
        </View>
        <IconButton label="Réglages" glyph={'⚙︎'} onPress={() => router.navigate('/reglages')} />
      </View>
      <Text style={[styles.hello, { color: c.text }]} numberOfLines={2}>
        {isToday ? greeting(settings.first_name) : capitalize(longDate(day))}
        <Text style={{ color: c.accent }}>.</Text>
      </Text>
    </View>
  );

  return (
    <>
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

        {isToday ? <DayArcView arc={arc} now={now} /> : null}
        {isToday ? <VoltCard volt={volt} onGo={onGo} /> : null}

        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <Text style={[styles.kicker, { color: c.textSecondary }]}>PLANNING DU JOUR</Text>
            <TextButton label="+ Ajouter" onPress={() => setAdding(true)} accessibilityLabel="Ajouter un bloc" />
          </View>
          {timed.length ? (
            <Timeline slots={timed} currentId={current?.slot.id ?? null} data={data} onToggle={(s) => run(() => setSlotDone(db, s, !s.done))} onOpen={(s) => setDetailId(s.id)} onRemove={remove} />
          ) : (
            <Muted>{untimed.length ? 'Rien à heure fixe.' : 'Rien de prévu. Ajoute un bloc, avec ou sans heure.'}</Muted>
          )}
          {canValidate ? (
            data.plans[day] ? (
              <View style={styles.validated}>
                <Muted>Planning validé ✓</Muted>
                <TextButton label="Annuler" onPress={() => run(() => setPlanValidated(db, day, false))} accessibilityLabel="Annuler la validation du planning" />
              </View>
            ) : (
              <View style={{ alignItems: 'flex-start' }}>
                <TextButton label="Valider le planning" onPress={() => run(() => setPlanValidated(db, day, true))} />
              </View>
            )
          ) : null}
        </View>

        {untimed.length ? (
          <View style={styles.section}>
            <Text style={[styles.kicker, { color: c.textSecondary }]}>DANS LA JOURNÉE</Text>
            <DayList slots={untimed} data={data} onToggle={(s) => run(() => setSlotDone(db, s, !s.done))} onOpen={(s) => setDetailId(s.id)} onRemove={remove} />
          </View>
        ) : null}

        <View style={styles.section} onLayout={(e) => (sectionY.current = e.nativeEvent.layout.y)}>
          <Text style={[styles.kicker, { color: c.textSecondary }]}>MA JOURNÉE</Text>
          <View>
            {layout.folds.map((k) => (
              <Fold
                key={k}
                title={foldViews[k].title}
                summary={foldViews[k].summary}
                open={isOpen(k)}
                onToggle={() => toggle(k)}
                onLayout={(e) => (foldsY.current[k] = e.nativeEvent.layout.y)}>
                {foldViews[k].body}
              </Fold>
            ))}
            {lastYear && (lastYear.text || lastYear.mood !== null) ? (
              <Fold
                title="Il y a un an"
                summary={fromKey(lyKey).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}
                open={isOpen('lastYear')}
                onToggle={() => toggle('lastYear')}>
                <Pressable style={styles.lastYear} onPress={() => setPicked(lyKey)} accessibilityRole="button" accessibilityLabel="Ouvrir cette journée">
                  <View style={[styles.dot, { backgroundColor: lastYear.mood !== null ? MoodColors[lastYear.mood] : c.line }]} />
                  <Text style={{ color: lastYear.text ? c.text : c.textSecondary, flex: 1, fontSize: 15, lineHeight: 21 }}>{lastYear.text || 'Pas de note'}</Text>
                </Pressable>
              </Fold>
            ) : null}
          </View>
        </View>
      </Screen>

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
    </>
  );
}

const styles = StyleSheet.create({
  header: { paddingTop: Spacing.two, gap: Spacing.one },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  metaRow: { flex: 1, flexDirection: 'row', alignItems: 'center', marginLeft: -14 },
  chevronHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  chevron: { fontSize: 22, lineHeight: 24 },
  meta: { flexShrink: 1, fontSize: 13 },
  hello: { fontFamily: Display.bold, fontSize: 34, letterSpacing: -0.8 },
  section: { gap: Spacing.two },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kicker: { fontSize: 11, fontWeight: '600', letterSpacing: 1.4 },
  validated: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  alert: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.two, borderWidth: 1, borderLeftWidth: 3, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 },
  alertText: { flex: 1, fontSize: 14, fontWeight: '500' },
  lastYear: { flexDirection: 'row', gap: Spacing.two, alignItems: 'flex-start', minHeight: 44 },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 6 },
});
