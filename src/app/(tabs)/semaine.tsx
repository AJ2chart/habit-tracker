import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { SkyTitle } from '@/components/today/sky';
import { Screen, Sheet } from '@/components/ui';
import { DayPanel } from '@/components/week/day-panel';
import { WeekReview } from '@/components/week/week-review';
import { ROW_MAX, ROW_MIN, WeekRow } from '@/components/week/week-row';
import { WEEK_SKY, WEEK_SKY_MIN, WeekSky } from '@/components/week/week-sky';
import { saveReview } from '@/db/actions';
import { doneInWeek, moveInWeek, removeInWeek, weekSlot } from '@/db/week';
import { useAppData } from '@/hooks/use-app-data';
import { useBlockEditor } from '@/hooks/use-block-editor';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { addDays, fromKey, mondayOf, nowHM, plural, slotRecords, weekday, weekRange, weekRelative, weekView, type Data, type DayKey, type Slot } from '@/logic';

const SOFT = '#D5D1C7';
/** Ligne « Bilan écrit », sous l'image. */
const REVIEW = 44;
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
  const { setEditor, remove, sheet, undoBar, setUndo } = useBlockEditor();
  const params = useLocalSearchParams<{ bilan?: string; t?: string }>();
  /** Lundi de la semaine affichée ; null : la semaine en cours */
  const [week, setWeek] = useState<DayKey | null>(null);
  /** Jour ouvert dans le panneau */
  const [day, setDay] = useState<DayKey | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  /** Hauteur de l'écran sans la barre d'onglets */
  const [room, setRoom] = useState(0);
  // « Bilan de la semaine à écrire › Faire » (Aujourd'hui) ouvre directement le bilan de la semaine en cours.
  useOnChange(`${params.bilan ?? ''}|${params.t ?? ''}`, () => {
    if (!params.bilan) return;
    setWeek(null);
    setDay(null);
    setReviewOpen(true);
  });

  if (!app.data) return <Screen title="Semaine" subtitle="Chargement…" />;
  const data: Data = app.data;

  const current = mondayOf(today);
  const monday = week ?? current;
  const show = (m: DayKey) => setWeek(m === current ? null : m);
  const { pct, days } = weekView(data, monday, today);
  const relative = monday === current ? '' : `, ${weekRelative(monday, today)}`;
  const ahead = days.flatMap((d) => d.line).filter((x) => x.state === 'avenir').length;
  const review = data.reviews[monday];
  const written = !!review && [review.good, review.hard, review.change].some((x) => x.trim());

  // Tout tient sans défiler : les lignes prennent leur place, l'image se contente du reste.
  const free = room - top - (written ? REVIEW : 0);
  const row = Math.round(Math.min(ROW_MAX * fontScale, Math.max(ROW_MIN * fontScale, (free - WEEK_SKY) / 7)));
  const sky = room ? Math.min(WEEK_SKY, Math.max(WEEK_SKY_MIN, free - 7 * row)) : WEEK_SKY;

  /** Fait l'action, ferme le panneau, et propose de l'annuler sous l'image. */
  const act = async (text: string, action: () => Promise<() => Promise<void>>) => {
    setDay(null);
    const undo = await action();
    await reload();
    setUndo({ text, undo });
  };
  const later = (open: () => void) => {
    setDay(null);
    setTimeout(open, CLOSE_MS);
  };
  const dayName = (to: DayKey) => `${fromKey(to).toLocaleDateString('fr-FR', { weekday: 'long' })}${mondayOf(to) > current && monday === current ? ' prochain' : ''}`;
  const onRemove = (s: Slot) => {
    const r = slotRecords(data, s.id);
    // Des séries notées : la question d'Aujourd'hui (les garder ou non) se pose d'abord.
    if (r.sets || r.workout) return later(() => void remove(s, 'today'));
    void act(`${short(s.title)}\u00a0: supprimé`, () => removeInWeek(db, data, s));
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
      <Screen fit hero={<WeekSky height={sky} walker={monday > current ? null : monday < current ? 6 : (weekday(today) + 6) % 7} bar={bar} title={title} note={undoBar} />}>
        {written ? (
          <Pressable onPress={() => setReviewOpen(true)} accessibilityRole="button" style={({ pressed }) => [styles.review, pressed && styles.pressed]}>
            <LineIcon name="crayon" size={18} color={c.textSecondary} />
            <Text style={[styles.reviewText, { color: c.textSecondary }]}>Bilan écrit</Text>
          </Pressable>
        ) : null}
        {days.map((d, i) => (
          <WeekRow key={d.day} line={d} index={i} today={today} height={row} onPress={() => setDay(d.day)} />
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
