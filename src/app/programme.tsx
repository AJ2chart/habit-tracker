import { useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CatchUpSheet } from '@/components/session/catch-up-sheet';
import { PlanSessionSheet } from '@/components/session/plan-session-sheet';
import { Button, Card, Muted, Screen } from '@/components/ui';
import { Display, Radius, Spacing } from '@/constants/theme';
import { savePlanSession, setPlanDeload } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { catchUp } from '@/hooks/use-block-editor';
import { useTheme } from '@/hooks/use-theme';
import { currentPlanWeek, formatDayShort, missedTwin, partialLabel, planSessionSummary, planWeeks, weekRange, weekRelative, type PlanSessionInput, type Slot } from '@/logic';

const PILL = 66;
const GAP = Spacing.two;

/**
 * P3a : un programme semaine par semaine (« Semaines » dans Programmes). Pastilles S1, S2… ; séances de la semaine
 * choisie (toucher une séance à venir = changer son jour, son heure ou son modèle) ; « + Ajouter une séance » ;
 * interrupteur « Semaine deload » (une série de moins par exercice).
 */
export default function PlanWeeksScreen() {
  const { plan: planId } = useLocalSearchParams<{ plan?: string }>();
  const { db, data, today } = useAppData();
  const c = useTheme();
  /** Semaine choisie ; null = celle d'aujourd'hui */
  const [picked, setPicked] = useState<number | null>(null);
  /** Séance ouverte dans la feuille ; 'new' = ajout */
  const [editing, setEditing] = useState<Slot | 'new' | null>(null);
  /** Lot 48d : la séance ajoutée vient d'être ratée — la rattraper, ou en ajouter une de plus ? */
  const [asking, setAsking] = useState<{ value: PlanSessionInput; missed: Slot } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pills = useRef<ComponentRef<typeof ScrollView>>(null);
  const placed = useRef(false);

  const plan = data?.imports.find((p) => p.id === planId && !p.removed);
  if (!data) return <Screen title="Semaines" back="/programmes" />;
  if (!plan)
    return (
      <Screen title="Semaines" back="/programmes">
        <Muted>Ce programme n’existe plus.</Muted>
      </Screen>
    );

  const weeks = planWeeks(data, plan, today);
  const week = weeks[Math.min(picked ?? currentPlanWeek(plan, weeks.length, today), weeks.length) - 1];

  const answer = async (yes: boolean) => {
    if (!asking) return;
    const { value, missed } = asking;
    setAsking(null);
    setError('');
    try {
      if (yes) await catchUp(db, data, missed, { ...value, programId: value.model?.id ?? null });
      else await savePlanSession(db, plan.id, today, value);
    } catch {
      setError('La séance n’a pas pu être enregistrée. Réessaie.');
    }
  };

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await setPlanDeload(db, plan.id, week.week, !week.deload);
    } catch {
      setError('La semaine n’a pas pu être changée. Réessaie.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title="Semaines" back="/programmes">
      <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
        {plan.name}
      </Text>
      {/* Rangée qui défile de côté, voulue (data-defile="lateral" pour le contrôle visuel). */}
      <ScrollView
        ref={pills}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.pills}
        style={styles.pillsScroll}
        onContentSizeChange={() => {
          // À l'ouverture seulement : la semaine en cours est visible, même dans un long programme.
          if (!placed.current) pills.current?.scrollTo({ x: Math.max(0, (week.week - 2) * (PILL + GAP)), animated: false });
          placed.current = true;
        }}
        {...({ dataSet: { defile: 'lateral' } } as object)}>
        {weeks.map((w) => {
          const on = w.week === week.week;
          return (
            <Pressable
              key={w.week}
              onPress={() => {
                setPicked(w.week);
                setError('');
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              aria-selected={on}
              accessibilityLabel={`Semaine ${w.week}${w.deload ? ', deload' : ''}`}
              style={({ pressed }) => [styles.pill, { borderColor: on ? c.accent : c.line, backgroundColor: on ? c.goalSoft : 'transparent' }, pressed && { opacity: 0.7 }]}>
              <Text style={[styles.pillText, { color: on ? c.text : c.textSecondary }]}>{`S${w.week}`}</Text>
              {w.deload ? <Text style={[styles.pillSub, { color: c.accent }]}>deload</Text> : null}
            </Pressable>
          );
        })}
      </ScrollView>

      <Card>
        <View>
          <Text style={[styles.weekTitle, { color: c.text }]}>{`Semaine ${week.week} · ${weekRange(week.monday)}`}</Text>
          <Muted>{weekRelative(week.monday, today)}</Muted>
        </View>
        {week.past ? (
          week.deload ? <Muted>Semaine deload.</Muted> : null
        ) : (
          <Pressable
            onPress={() => void toggle()}
            accessibilityRole="switch"
            accessibilityState={{ checked: week.deload }}
            aria-checked={week.deload}
            accessibilityLabel="Semaine deload"
            style={({ pressed }) => [styles.row, { borderTopColor: c.line }, pressed && { opacity: 0.7 }]}>
            <View style={styles.flex}>
              <Text style={[styles.name, { color: c.text }]}>Semaine deload</Text>
              <Muted>Une série de moins par exercice (au moins 1), mêmes répétitions et charges.</Muted>
            </View>
            <View style={[styles.track, { borderColor: week.deload ? c.accent : c.faint, backgroundColor: week.deload ? c.accent : 'transparent' }]}>
              <View style={[styles.thumb, { backgroundColor: week.deload ? c.onAccent : c.textSecondary, alignSelf: week.deload ? 'flex-end' : 'flex-start' }]} />
            </View>
          </Pressable>
        )}
        {error ? (
          <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        {week.sessions.length ? null : <Muted>Aucune séance cette semaine-là.</Muted>}
        {week.sessions.map(({ slot, state }) => {
          const open = state === 'à venir';
          const when = `${formatDayShort(slot.date, true)} · ${slot.start || 'sans heure'}`;
          const body = (
            <>
              <View style={styles.flex}>
                <Text style={[styles.name, { color: open ? c.text : c.textSecondary }]} numberOfLines={2}>
                  {slot.title}
                </Text>
                <Text style={[styles.meta, { color: c.textSecondary }]}>{when}</Text>
                <Text style={[styles.meta, { color: c.textSecondary }]}>{planSessionSummary(data, slot)}</Text>
              </View>
              {open ? <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text> : <Text style={[styles.meta, { color: state === 'faite' ? c.accent : c.textSecondary }]}>{state === 'faite' ? partialLabel(data, slot) || 'faite ✓' : state}</Text>}
            </>
          );
          return open ? (
            <Pressable
              key={slot.id}
              onPress={() => setEditing(slot)}
              accessibilityRole="button"
              accessibilityLabel={`Modifier ${slot.title}, ${when}`}
              style={({ pressed }) => [styles.row, { borderTopColor: c.line }, pressed && { opacity: 0.6 }]}>
              {body}
            </Pressable>
          ) : (
            <View key={slot.id} style={[styles.row, { borderTopColor: c.line }]}>
              {body}
            </View>
          );
        })}
        {week.past ? null : <Button label="+ Ajouter une séance" variant="small" onPress={() => setEditing('new')} />}
      </Card>

      {editing ? (
        <PlanSessionSheet
          key={editing === 'new' ? 'new' : editing.id}
          data={data}
          monday={week.monday}
          today={today}
          slot={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={async (v) => {
            const missed = v.id ? null : missedTwin(data, { date: v.date, programId: v.model?.id ?? null, title: v.model?.name ?? '' }, today);
            if (!missed) return savePlanSession(db, plan.id, today, v);
            // La feuille se ferme avant que la question s'ouvre (deux fenêtres à la suite).
            setTimeout(() => setAsking({ value: v, missed }), 350);
          }}
        />
      ) : null}
      {asking ? <CatchUpSheet missed={asking.missed} today={today} onClose={() => setAsking(null)} onYes={() => void answer(true)} onNo={() => void answer(false)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  pillsScroll: { flexGrow: 0, marginHorizontal: -Spacing.three },
  pills: { gap: GAP, paddingHorizontal: Spacing.three },
  pill: { width: PILL, height: 52, borderWidth: 1, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontSize: 15, fontFamily: Display.medium },
  pillSub: { fontSize: 12 },
  weekTitle: { fontSize: 17, fontWeight: '500' },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: Spacing.two },
  name: { fontSize: 16, fontWeight: '600' },
  meta: { fontSize: 13, fontFamily: Display.regular },
  chevron: { fontSize: 22 },
  track: { width: 48, height: 28, borderRadius: 14, borderWidth: 1, padding: 3, justifyContent: 'center' },
  thumb: { width: 20, height: 20, borderRadius: 10 },
  error: { fontSize: 14, lineHeight: 20 },
});
