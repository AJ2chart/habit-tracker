import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { SkyTitle } from '@/components/today/sky';
import { Screen, Sheet } from '@/components/ui';
import { DayPanel } from '@/components/week/day-panel';
import { useWeekList, WeekList } from '@/components/week/week-list';
import { WeekReview } from '@/components/week/week-review';
import { ROW_MAX, ROW_MIN, WeekRow } from '@/components/week/week-row';
import { WEEK_SKY, WEEK_SKY_MIN, WeekSky } from '@/components/week/week-sky';
import { saveReview } from '@/db/actions';
import { newId } from '@/db/repo';
import { addWeekTask, doneInWeek, moveInWeek, placeWeekTask, postponeWeekTask, removeInWeek, removeWeekTask, weekSlot } from '@/db/week';
import { useAppData } from '@/hooks/use-app-data';
import { useBlockEditor } from '@/hooks/use-block-editor';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { addDays, fromKey, mondayOf, nowHM, plural, slotRecords, toPlace, waitingToday, weekday, weekRange, weekRelative, weekStuck, weekTasksOf, weekView, WEEK_TASKS_MAX, type Data, type DayKey, type Slot, type ToPlace, inPlan } from '@/logic';

const SOFT = '#D5D1C7';
/** Ligne « Bilan écrit », sous l'image. */
const REVIEW = 44;
/** Un peu moins d'image quand il y a la liste « À caler ». */
const SKY_LIST = 276;
/** Le panneau se ferme avant que la fiche s'ouvre (deux fenêtres à la suite). */
const CLOSE_MS = 350;
const NAME_MAX = 24;
const short = (s: string) => (s.length > NAME_MAX ? `${s.slice(0, NAME_MAX).trimEnd()}…` : s);

/** Onglet Semaine (lot 63a) : un paysage calme, « Planning tenu », puis sept lignes ; toucher un jour l'ouvre et permet de recaler. */
export default function WeekScreen() {
  const c = useTheme();
  const app = useAppData();
  const { db, today, reload } = app;
  const { top } = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const { setEditor, remove, sheet, undoBar, undoLine, setUndo } = useBlockEditor();
  const params = useLocalSearchParams<{ bilan?: string; t?: string }>();
  /** Lundi de la semaine affichée ; null : la semaine en cours */
  const [week, setWeek] = useState<DayKey | null>(null);
  /** Jour ouvert dans le panneau */
  const [day, setDay] = useState<DayKey | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  /** Tâche de « À caler » touchée : le prochain jour touché la reçoit */
  const [pick, setPick] = useState<ToPlace | null>(null);
  const [adding, setAdding] = useState(false);
  /** Tâches ajoutées depuis la dernière action : tapées vite, elles comptent dans les six avant d'être relues */
  const added = useRef(new Set<string>());
  /** Hauteur de l'écran sans la barre d'onglets */
  const [room, setRoom] = useState(0);
  // « Bilan de la semaine à écrire › Faire » (Aujourd'hui) ouvre directement le bilan de la semaine en cours.
  useOnChange(`${params.bilan ?? ''}|${params.t ?? ''}`, () => {
    if (!params.bilan) return;
    setWeek(null);
    setDay(null);
    setPick(null);
    setReviewOpen(true);
  });

  const current = mondayOf(today);
  const monday = week ?? current;
  const view = app.data ? weekView(app.data, monday, today) : null;
  const list = app.data && view && monday >= current ? toPlace(app.data, view.days, monday, today) : null;
  const fit = useWeekList(list ?? [], !!pick);
  // Le retour d'Android quitte d'abord la tâche touchée ou le champ.
  const focused = useIsFocused();
  // Onglet quitté : la tâche touchée a pu être faite ou déplacée ailleurs.
  useOnChange(String(focused), () => {
    if (!focused) setPick(null);
  });
  useEffect(() => {
    if (!focused || !(pick || adding)) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setPick(null);
      setAdding(false);
      return true;
    });
    return () => sub.remove();
  }, [focused, pick, adding]);

  if (!app.data || !view) return <Screen title="Semaine" subtitle="Chargement…" />;
  const data: Data = app.data;

  const show = (m: DayKey) => {
    setPick(null);
    setAdding(false);
    added.current.clear();
    setWeek(m === current ? null : m);
  };
  const { pct, days } = view;
  const relative = monday === current ? '' : `, ${weekRelative(monday, today)}`;
  const ahead = days.flatMap((d) => d.line).filter((x) => x.state === 'avenir').length;
  const review = data.reviews[monday];
  const written = !!review && [review.good, review.hard, review.change].some((x) => x.trim());

  // Tout tient sans défiler : les lignes prennent leur place, l'image se contente du reste.
  const free = room - top - (written ? REVIEW : 0) - (list ? fit.height : 0);
  const full = list ? SKY_LIST : WEEK_SKY;
  const row = Math.round(Math.min(ROW_MAX * fontScale, Math.max(ROW_MIN * fontScale, (free - full) / 7)));
  const sky = room ? Math.min(full, Math.max(WEEK_SKY_MIN, free - 7 * row)) : full;

  /** Fait l'action, ferme le panneau, et propose de l'annuler : à la place du titre de la liste, ou sur l'image. */
  const act = async (text: string, action: () => Promise<() => Promise<void>>) => {
    setDay(null);
    setPick(null);
    setAdding(false);
    added.current.clear();
    const undo = await action();
    await reload();
    setUndo({ text, undo });
  };
  const say = (text: string) => setUndo({ text, undo: async () => {}, plain: true });
  const later = (open: () => void) => {
    setDay(null);
    setTimeout(open, CLOSE_MS);
  };
  const dayName = (to: DayKey) => `${fromKey(to).toLocaleDateString('fr-FR', { weekday: 'long' })}${mondayOf(to) > current && monday === current ? ' prochain' : ''}`;
  const onRemove = (s: Slot) => {
    const r = slotRecords(data, s.id);
    // Des séries notées, ou une séance du programme : la question d'Aujourd'hui se pose d'abord.
    if (r.sets || r.workout || inPlan(data, s)) return later(() => void remove(s, 'today'));
    void act(`${short(s.title)}\u00a0: supprimé`, () => removeInWeek(db, data, s));
  };

  // « À caler » : toucher une tâche, puis un jour (ou une des actions à la place de la liste).
  const missed = pick?.missed ?? null;
  const waiting = missed && waitingToday(data, missed, today);
  const stuck = !!missed && weekStuck(data, waiting ?? missed.slot, today) === 'reportee';
  const canPlace = (to: DayKey) => to >= today && !stuck && to !== (waiting ?? missed?.slot)?.date;
  const place = (x: ToPlace, to: DayKey) => {
    const when = dayName(to);
    // Un raté calé la semaine prochaine : retour à la semaine où il était.
    if (x.missed) setWeek(null);
    void act(`${short(x.title)}\u00a0: ${when}${x.missed && monday > current ? ' prochain' : ''}`, () => (x.task ? placeWeekTask(db, data, x.task, to, today) : moveInWeek(db, data, x.missed.slot, to, today, nowHM())));
  };
  const nextWeek = (x: ToPlace) => {
    const next = addDays(current, 7);
    // Un raté garde son jour raté : il lui faut un jour de la semaine prochaine, pas une place dans la liste.
    if (!x.task) return setWeek(monday === current ? next : null);
    if (weekTasksOf(data, next, today).length >= WEEK_TASKS_MAX) {
      setPick(null);
      return say(`Déjà ${WEEK_TASKS_MAX} la semaine prochaine.`);
    }
    void act(`${short(x.title)}\u00a0: semaine prochaine`, () => postponeWeekTask(db, x.task, next));
  };
  const actions = !pick
    ? []
    : [
        {
          label: missed && !waiting ? 'C’était fait' : 'C’est fait',
          onPress: () =>
            void act(`${short(pick.title)}\u00a0: fait`, () =>
              pick.task ? placeWeekTask(db, data, pick.task, today, today, true) : doneInWeek(db, data, waiting ? { ...pick.missed, slot: waiting, day: today } : pick.missed),
            ),
        },
        ...(stuck || missed?.slot.kind === 'seance' || (pick.task && monday !== current) ? [] : [{ label: monday === current ? 'Semaine prochaine' : 'Cette semaine', onPress: () => nextWeek(pick) }]),
        { label: 'Supprimer', danger: true, onPress: () => (pick.task ? void act(`${short(pick.title)}\u00a0: supprimé`, () => removeWeekTask(db, pick.task)) : onRemove(pick.missed.slot)) },
      ];
  const used = () => new Set([...weekTasksOf(data, monday, today).map((x) => x.id), ...added.current]).size;
  const onAdding = (open: boolean) => {
    if (open && used() >= WEEK_TASKS_MAX) return say(`${WEEK_TASKS_MAX} au plus. Cale ou supprime d’abord.`);
    if (open) setUndo(null);
    setAdding(open);
  };

  const bar = (
    <View style={styles.bar}>
      <Pressable onPress={() => show(addDays(monday, -7))} accessibilityRole="button" accessibilityLabel="Semaine précédente" style={({ pressed }) => [styles.arrow, styles.arrowLeft, pressed && styles.pressed]}>
        <LineIcon name="gauche" size={20} color={SOFT} />
      </Pressable>
      <Pressable
        onPress={() => show(current)}
        disabled={monday === current}
        accessibilityRole="button"
        accessibilityLabel={monday === current ? `${weekRange(monday)}, cette semaine` : `${weekRange(monday)}${relative}. Revenir à cette semaine`}
        style={({ pressed }) => [styles.date, pressed && styles.pressed]}>
        <Text style={styles.barText} numberOfLines={1}>
          {weekRange(monday)}
        </Text>
      </Pressable>
      <Pressable onPress={() => show(addDays(monday, 7))} accessibilityRole="button" accessibilityLabel="Semaine suivante" style={({ pressed }) => [styles.arrow, pressed && styles.pressed]}>
        <LineIcon name="droite" size={20} color={SOFT} />
      </Pressable>
      <Pressable onPress={() => router.navigate('/objectifs')} accessibilityRole="button" style={({ pressed }) => [styles.goals, pressed && styles.pressed]}>
        <Text style={styles.barText}>Objectifs</Text>
      </Pressable>
    </View>
  );
  const title =
    pct != null ? (
      <SkyTitle sub={`Planning tenu${relative}`} title={`${pct}\u00a0%`} />
    ) : monday < current ? (
      <SkyTitle sub={`Planning tenu${relative}`} title="Rien de prévu" />
    ) : (
      <SkyTitle sub={`En plus du quotidien${relative}`} title={ahead ? plural(ahead, 'activité') : 'Rien de prévu'} />
    );

  return (
    <View style={styles.flex} onLayout={(e) => setRoom(e.nativeEvent.layout.height)}>
      <Screen fit hero={<WeekSky height={sky} walker={monday > current ? null : monday < current ? 6 : (weekday(today) + 6) % 7} long={pct == null} bar={bar} title={title} note={list ? null : undoBar} />}>
        {written ? (
          <Pressable onPress={() => setReviewOpen(true)} accessibilityRole="button" style={({ pressed }) => [styles.review, pressed && styles.pressed]}>
            <LineIcon name="crayon" size={18} color={c.textSecondary} />
            <Text style={[styles.reviewText, { color: c.textSecondary }]}>Bilan écrit</Text>
          </Pressable>
        ) : null}
        {list ? (
          <WeekList
            items={list}
            fit={fit}
            title={monday === current ? 'À caler cette semaine' : 'À caler'}
            pick={pick}
            stuck={stuck ? 'reportée 3 fois' : null}
            onPick={(x) => {
              setPick(x);
              setAdding(false);
              setUndo(null);
              if (!x) setWeek(pick?.missed ? null : week);
            }}
            actions={actions}
            adding={adding}
            onAdding={onAdding}
            onAdd={(title) => {
              const id = newId();
              added.current.add(id);
              if (used() >= WEEK_TASKS_MAX) setAdding(false);
              void addWeekTask(db, monday, title, id).then(reload);
            }}
            note={undoLine}
          />
        ) : null}
        {days.map((d, i) => (
          <WeekRow key={d.day} line={d} index={i} today={today} height={row} placing={pick ? (canPlace(d.day) ? 'oui' : 'non') : undefined} onPress={() => (pick ? place(pick, d.day) : setDay(d.day))} />
        ))}
      </Screen>

      <DayPanel
        data={data}
        days={days}
        day={day}
        today={today}
        onDay={setDay}
        onClose={() => setDay(null)}
        onMove={(x, to) => void act(`${short(x.slot.title)}\u00a0: ${dayName(to)}`, () => moveInWeek(db, data, x.slot, to, today, nowHM()))}
        onDone={(x) => void act(`${short(x.slot.title)}\u00a0: fait`, () => doneInWeek(db, data, x))}
        onEdit={(s) =>
          later(() =>
            void weekSlot(db, data, s).then(async (slot) => {
              await reload();
              setEditor({ mode: 'edit', slot, timed: !slot.done && slot.date >= today });
            }),
          )
        }
        onRemove={onRemove}
        onAdd={(d) => later(() => setEditor({ mode: 'new', day: d }))}
        onOpenDay={(d) => {
          setDay(null);
          router.navigate({ pathname: '/', params: { day: d, t: String(Date.now()) } });
        }}
      />
      <Sheet visible={reviewOpen} onClose={() => setReviewOpen(false)} title="Bilan de la semaine">
        <WeekReview weekStart={monday} review={review} previous={data.reviews[addDays(monday, -7)]} readOnly={monday < current} onSave={(f) => void saveReview(db, monday, f).then(reload)} />
      </Sheet>
      {sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 44, marginTop: 8 },
  arrow: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center' },
  // La flèche s'aligne sur la marge de l'écran, sa zone de toucher déborde dans la marge.
  arrowLeft: { marginLeft: -12 },
  date: { flexShrink: 1, minHeight: 44, justifyContent: 'center' },
  barText: { fontSize: 16, lineHeight: 21, color: SOFT },
  goals: { marginLeft: 'auto', minHeight: 44, justifyContent: 'center', paddingLeft: 12 },
  review: { flexDirection: 'row', alignItems: 'center', gap: 10, height: REVIEW, paddingHorizontal: 24 },
  reviewText: { fontSize: 15, lineHeight: 20 },
});
