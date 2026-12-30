import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { Input } from '@/components/goals/goal-form';
import { PlanSky } from '@/components/goals/goal-sky';
import { ReadingAnswer } from '@/components/goals/reading-plan';
import { HabitSheet, StopList, type HabitTarget } from '@/components/habits/habit-sheet';
import { LineIcon } from '@/components/line-icon';
import { openExercises } from '@/components/session/open-exercises';
import { PlanPage } from '@/components/session/plan-page';
import { TimeRow } from '@/components/time-field';
import { Muted, Sheet } from '@/components/ui';
import { Display } from '@/constants/theme';
import { applyReadingPlan, linkHabit } from '@/db/goal-habit';
import { applyGoalPlan } from '@/db/goal-plan';
import { useAppData } from '@/hooks/use-app-data';
import { useMinute } from '@/hooks/use-minute';
import { useTheme } from '@/hooks/use-theme';
import { askClaude, claudeAim, GOAL_TITLE_MAX, goalAmount, goalAreas, goalAsk, goalDue, HABIT_MAX, habitRules, lastPlan, nowHM, READ_NOW, READING_HOUR, readingFact, readingHabit, readingPlan, type GoalChoice, type GoalMark } from '@/logic';

/** Heure proposée pour une habitude reliée à un objectif, quand Aube n'en connaît pas. */
const HABIT_HOUR = '18:00';

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/objectifs'));

/**
 * « Ton plan » (lot 62e1), après la fiche d'un objectif ou depuis sa page : une seule question, et la réponse arrive dans le
 * planning. « Plus tard » et le retour gardent l'objectif sans plan.
 */
export default function GoalPlanScreen() {
  const c = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { db, data, today, reload } = useAppData();
  const [picked, setPicked] = useState<number | null>(null);
  /** Séance choisie sous « Une 2e séance… » */
  const [session, setSession] = useState(0);
  /** Première étape ; null : pas touchée, celle qui attend déjà est proposée */
  const [text, setText] = useState<string | null>(null);
  /** Heure de l'activité d'une habitude (lot 62e2) ; null : pas touchée */
  const [hour, setHour] = useState<string | null>(null);
  /** Cinq habitudes déjà : laquelle arrêter ? */
  const [stopping, setStopping] = useState(false);
  const [form, setForm] = useState<HabitTarget | null>(null);
  const now = useMinute(data);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const area = useMemo(() => (data ? goalAreas(data, today) : []).find((a) => a.goals.some((g) => g.goal.id === id)), [data, today, id]);
  const v = area?.goals.find((g) => g.goal.id === id);
  const found = useMemo(() => {
    const ask = data && v ? goalAsk(data, v, today) : null;
    if (!data || !v || !ask) return null;
    const reads = ask.kind === 'livres';
    // Déjà planifiée, l'habitude garde son heure ; à plusieurs heures, rien à régler ici.
    const known = reads ? readingHabit(data) : undefined;
    const rules = known ? habitRules(data, known.id, today) : [];
    const at = rules.length > 1 ? null : (hour ?? (rules[0]?.start || READING_HOUR));
    return { ...ask, fact: reads ? readingFact(data, today) : ask.fact, at, reading: reads && picked != null ? readingPlan(data, v, READ_NOW[picked].pages, at ?? rules[0].start, today, now) : null };
  }, [data, v, today, picked, hour, now]);
  // Une fois validé, la question posée reste à l'écran le temps de le quitter : ses choix changent dès l'enregistrement.
  const [sent, setSent] = useState<typeof found>(null);
  const ask = sent ?? found;
  if (!data) return <PlanPage label="Ton plan" onBack={leave} />;
  if (!area || !v || !ask)
    return (
      <PlanPage label="Ton plan" onBack={leave}>
        <Muted>{v ? 'Rien à prévoir pour cet objectif.' : 'Cet objectif n’existe plus.'}</Muted>
      </PlanPage>
    );

  const { goal } = v;
  const reading = ask.reading;
  const steps = ask.kind === 'etapes';
  const step = text ?? ask.step;
  const choice = picked == null ? null : (ask.choices[picked] ?? null);
  const answer = choice?.answer;
  const ready = reading ? !reading.tooMuch : !!choice && (!steps || !!step.trim());
  /** Habitude choisie pas encore dans le planning : son heure se règle ici, « Sans heure » ne l'y met pas. */
  const plansHabit = answer?.do === 'habitude' && (!answer.id || (data.habits.find((h) => h.id === answer.id)?.perWeek === 7 && !habitRules(data, answer.id, today).length));
  const habitHour = hour ?? HABIT_HOUR;
  const open = () => router.dismissTo({ pathname: '/objectif', params: { id: goal.id } });
  /** Écrit, puis revient sur la page de l'objectif ; un échec se dit et laisse réessayer. */
  const write = async (job: () => Promise<unknown>) => {
    setBusy(true);
    setSent(ask);
    try {
      await job();
      await reload();
    } catch {
      setBusy(false);
      setSent(null);
      setError('Pas enregistré. Réessaie.');
      return false;
    }
    open();
    return true;
  };
  const read = (stopId: string | null) => {
    if (reading) void write(() => applyReadingPlan(db, data, goal, reading, ask.at ?? '', today, stopId));
  };
  const link = (habitId: string) => void write(() => linkHabit(db, data, goal, habitId, plansHabit ? habitHour : '', nowHM(), today));
  const go = async () => {
    if (!ready || busy) return;
    setError('');
    if (reading) return reading.needsStop ? setStopping(true) : read(null);
    if (!answer) return;
    if (answer.do === 'habitude') return answer.id ? link(answer.id) : setForm({ mode: 'new', small: true });
    if (answer.do === 'programme') {
      Share.share({ message: askClaude(data, today, lastPlan(data, today), claudeAim(data, v)) }).catch((e: unknown) => {
        // Menu refermé sans choisir : ce n'est pas une panne.
        if ((e as Error)?.name !== 'AbortError') setError('Le menu Partager n’a pas pu s’ouvrir. Réessaie.');
      });
      return;
    }
    const written = await write(() => applyGoalPlan(db, data, goal, answer, step, today));
    if (written && answer.do === 'seance') openExercises(answer.sessions[session]);
  };
  const says = !choice || !ready ? '' : steps ? `« ${step.trim()} » ${choice.says}` : choice.says;

  return (
    <PlanPage
      label="Ton plan"
      onBack={leave}
      hero={
        <PlanSky
          goals={area.goals}
          id={goal.id}
          sub={steps ? 'Par étapes' : goal.title}
          title={steps ? goal.title : goalAmount(goal.target!, goal.unit)}
          name={steps}
          note={goalDue(v)}
          onLater={open}
          onBack={leave}
        />
      }
      footer={{ label: answer?.do === 'programme' ? 'Préparer le message' : 'C’est parti', onPress: () => void go(), disabled: !ready || busy }}>
      {ask.fact ? <Text style={[styles.fact, { color: c.textSecondary }]}>{ask.fact}</Text> : null}
      <Text style={[styles.question, { color: c.text }]}>{ask.question}</Text>
      {steps ? (
        <View style={styles.field}>
          <Input label={v.current ? 'Prochaine étape' : 'Première étape'} value={step} onChangeText={setText} placeholder="Ex. remplir le dossier" maxLength={GOAL_TITLE_MAX} />
        </View>
      ) : null}
      {ask.kind === 'livres' ? <ReadingAnswer level={picked} onLevel={setPicked} plan={reading} hour={ask.at} onHour={setHour} /> : null}
      <View accessibilityRole="radiogroup">
        {ask.choices.map((x, i) => (
          <Choice key={x.label} choice={x} on={i === picked} session={session} onPick={() => setPicked(i)} onSession={setSession} />
        ))}
      </View>
      {choice?.marks.length ? <Marks marks={choice.marks} /> : null}
      {plansHabit ? <TimeRow label="Chaque jour dans ton planning" value={habitHour} onChange={setHour} suggested={HABIT_HOUR} /> : null}
      {error || says ? (
        <Text accessibilityLiveRegion="polite" style={[styles.says, { color: error ? c.miss : c.text }]}>
          {error || says}
        </Text>
      ) : null}
      <Sheet visible={stopping} light title={`${HABIT_MAX} habitudes, c’est le max.`} onClose={() => setStopping(false)}>
        <StopList
          data={data}
          today={today}
          onStop={(stopId) => {
            setStopping(false);
            read(stopId);
          }}
          onKeep={() => {
            // Refusé : l'objectif reste, sans habitude.
            setStopping(false);
            open();
          }}
        />
      </Sheet>
      <HabitSheet target={form} onClose={() => setForm(null)} onSaved={link} />
    </PlanPage>
  );
}

/** Un choix : rond coché en blanc (le jaune est au bouton), et les séances à ouvrir s'il y en a. */
function Choice({ choice, on, session, onPick, onSession }: { choice: GoalChoice; on: boolean; session: number; onPick: () => void; onSession: (i: number) => void }) {
  const c = useTheme();
  const { answer } = choice;
  return (
    <>
      <Pressable onPress={onPick} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={[choice.label, choice.hint].filter(Boolean).join('. ')} style={({ pressed }) => [styles.choice, !!choice.hint && styles.tall, pressed && styles.pressed]}>
        <View style={[styles.round, on ? { backgroundColor: c.text, borderColor: c.text } : { borderColor: c.textSecondary }]}>{on ? <LineIcon name="coche" size={16} color={c.background} /> : null}</View>
        <View style={styles.flex}>
          <Text style={[styles.label, { color: c.text }]}>{choice.label}</Text>
          {choice.hint ? <Text style={[styles.hint, { color: c.textSecondary }]}>{choice.hint}</Text> : null}
        </View>
      </Pressable>
      {on && answer.do === 'seance' ? (
        <View style={styles.sessions}>
          {answer.sessions.map((s, i) => (
            <Pressable key={s.id} onPress={() => onSession(i)} accessibilityRole="button" accessibilityState={{ selected: i === session }} aria-selected={i === session} style={({ pressed }) => [styles.session, pressed && styles.pressed]}>
              <Text style={[styles.sessionText, { color: i === session ? c.text : c.textSecondary, borderBottomColor: i === session ? c.text : 'transparent' }]}>{s.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
}

/** Le chemin en quatre repères au plus : « janv. 27,5 », …, « juin 50 kg ». */
function Marks({ marks }: { marks: GoalMark[] }) {
  const c = useTheme();
  return (
    <View style={styles.marks} testID="reperes">
      {marks.map((m) => (
        <View key={m.when}>
          <Text style={[styles.when, { color: c.textSecondary }]}>{m.when}</Text>
          <Text style={[styles.amount, { color: c.text }]}>{m.value}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  flex: { flex: 1, minWidth: 0 },
  fact: { fontSize: 16, lineHeight: 23, marginTop: 8 },
  question: { fontSize: 17, lineHeight: 23, fontWeight: '500', marginTop: 14, marginBottom: 4 },
  field: { marginTop: 8, marginBottom: 10 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 54, paddingVertical: 6 },
  tall: { minHeight: 64 },
  round: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 16, lineHeight: 21 },
  hint: { fontSize: 14, lineHeight: 19, marginTop: 1 },
  sessions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, paddingLeft: 42 },
  session: { minHeight: 44, justifyContent: 'center' },
  sessionText: { fontSize: 15, borderBottomWidth: 2, paddingBottom: 3 },
  marks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 8, rowGap: 6, marginTop: 14 },
  when: { fontSize: 14, lineHeight: 19 },
  amount: { fontFamily: Display.medium, fontSize: 18, lineHeight: 24 },
  says: { fontSize: 16, lineHeight: 23, marginTop: 14 },
});
