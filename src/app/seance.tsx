import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BigButton, FocusScreen, RoundButton, useNow } from '@/components/session/focus';
import { Display, Spacing } from '@/constants/theme';
import { addMeasure, setSlotDone } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useKeepScreenOn } from '@/hooks/use-keep-screen-on';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  addSeconds,
  countdownAlarm,
  countdownProgress,
  formatClock,
  isFinished,
  nowHM,
  positionAfter,
  remainingSec,
  restAfter,
  setsDoneForSlot,
  startCountdown,
  totalSets,
  upNextLabel,
  valueStep,
  type Countdown,
  type Program,
  type Slot,
} from '@/logic';
import { cancelTimerEnd, requestTimerPermission, scheduleTimerEnd } from '@/notifications/timer';

const MORE_SEC = 15;

/** Taille du très gros chiffre selon sa longueur : il tient toujours entre − et + (petit écran compris). */
const bigSize = (text: string, roomy = false) => {
  const n = text.length;
  const size = n <= 2 ? 96 : n === 3 ? 80 : n === 4 ? 64 : 52;
  return roomy ? Math.min(96, size + 32) : size;
};

/**
 * Écran Séance : un seul geste principal à la fois. En série : répétitions (ou durée) en très gros,
 * − / +, « Valider la série ». En repos : le chrono qui décompte, « +15 s » et « Passer ».
 * Chaque série validée est notée comme mesure du bloc ; à la fin, le bloc est coché.
 */
export default function SessionScreen() {
  const { slot: slotId } = useLocalSearchParams<{ slot?: string }>();
  const { db, data, reload } = useAppData();
  const c = useTheme();

  const slot: Slot | undefined = data && slotId ? Object.values(data.slots).flat().find((s) => s.id === slotId) : undefined;
  const program: Program | undefined = slot?.programId ? data?.programs.find((p) => p.id === slot.programId) : undefined;

  /** Séries validées ; null tant que les données ne sont pas chargées (reprise d'après les mesures déjà notées). */
  const [done, setDone] = useState<number | null>(null);
  const [value, setValue] = useState(0);
  const [rest, setRest] = useState<Countdown | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const now = useNow(!!rest);
  useKeepScreenOn('seance');

  // Les données arrivent après le premier rendu : la reprise est calculée dès qu'elles sont là.
  useOnChange(`${slotId}|${!!program}`, () => {
    if (!program || !slot || !data) return setDone(null);
    setDone(setsDoneForSlot(program, Object.values(data.measures).flat(), slot.id));
  });

  const pos = program && done !== null ? positionAfter(program, done) : null;
  const ex = program && pos ? program.exercises[pos.ex] : undefined;
  useOnChange(pos ? `${pos.ex}-${pos.set}` : '', () => {
    if (ex) setValue(ex.target);
  });

  // Une seule autorisation demandée, au début ; la notification de fin est annulée en quittant l'écran.
  useEffect(() => {
    void requestTimerPermission();
    return () => void cancelTimerEnd();
  }, []);

  const resting = !!rest && !isFinished(rest, now);
  const wasResting = useRef(false);
  useEffect(() => {
    // Repos fini (chrono à 0) : on revient à la série ; la notification a déjà sonné.
    if (wasResting.current && !resting) setRest(null);
    wasResting.current = resting;
  }, [resting]);

  if (!data) return <FocusScreen title={<Text style={[styles.top, { color: c.textSecondary }]}>Séance</Text>}>{null}</FocusScreen>;

  if (!slot || !program || !program.exercises.length)
    return (
      <FocusScreen title={<Text style={[styles.top, { color: c.textSecondary }]}>Séance</Text>}>
        <View style={styles.center}>
          <Text style={[styles.empty, { color: c.text }]}>{!slot ? 'Bloc introuvable.' : 'Ce bloc n’a pas de programme avec des exercices.'}</Text>
          <Text style={[styles.hint, { color: c.textSecondary }]}>Crée ou modifie un programme dans Réglages, puis lie-le au bloc Séance.</Text>
        </View>
        <BigButton label="Retour" variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/'))} />
      </FocusScreen>
    );

  const total = totalSets(program);
  const header = (
    <Text style={[styles.top, { color: c.textSecondary }]} numberOfLines={1}>
      {program.name}
      {pos ? <Text style={styles.num}>{` · ${pos.ex + 1}/${program.exercises.length}`}</Text> : null}
    </Text>
  );

  if (!pos || !ex) return <Finished program={program} slot={slot} data={data} header={header} />;

  const schedule = (cd: Countdown) => {
    const at = countdownAlarm(cd, Date.now());
    const next = positionAfter(program, (done ?? 0) + 1);
    const nextEx = next ? program.exercises[next.ex] : null;
    if (at && nextEx) void scheduleTimerEnd(at, 'Repos terminé', `${nextEx.name} : série ${next!.set + 1} sur ${nextEx.sets}`);
  };

  const validate = async () => {
    if (busy || done === null) return;
    setBusy(true);
    setError('');
    try {
      if (ex.measureTypeId) await addMeasure(db, { date: slot.date, typeId: ex.measureTypeId, value, time: nowHM(), slotId: slot.id });
      const pause = restAfter(program, pos);
      const n = done + 1;
      if (n >= total) {
        await setSlotDone(db, slot, true);
        await cancelTimerEnd();
      } else if (pause > 0) {
        const cd = startCountdown(Date.now(), pause);
        setRest(cd);
        schedule(cd);
      }
      setDone(n);
      await reload();
    } catch {
      setError('La série n’a pas pu être enregistrée. Réessaie.');
    } finally {
      setBusy(false);
    }
  };

  const more = () => {
    if (!rest) return;
    const cd = addSeconds(rest, Date.now(), MORE_SEC);
    setRest(cd);
    schedule(cd); // remplace la notification précédente
  };
  const skip = () => {
    setRest(null);
    void cancelTimerEnd();
  };

  const step = valueStep(ex.kind);
  const shown = ex.kind === 'duree' ? formatClock(value) : String(value);
  const unit = ex.kind === 'duree' ? 'durée' : 'répétitions';
  const left = rest ? remainingSec(rest, now) : 0;

  return (
    <FocusScreen title={header}>
      <View style={styles.head}>
        <Text style={[styles.exercise, { color: c.text }]} numberOfLines={2} adjustsFontSizeToFit accessibilityRole="header">
          {ex.name}
        </Text>
        <View style={styles.dots} accessible accessibilityLabel={`Série ${pos.set + 1} sur ${ex.sets}`}>
          {Array.from({ length: ex.sets }, (_, i) => (
            <View key={i} style={[styles.dot, { backgroundColor: i < pos.set ? c.text : i === pos.set ? c.accent : c.faint }]} />
          ))}
        </View>
        <Text style={[styles.hint, { color: c.textSecondary }]}>
          {resting ? `Prochaine série : ${pos.set + 1} sur ${ex.sets}` : `Série ${pos.set + 1} sur ${ex.sets}`}
        </Text>
      </View>

      <View style={styles.center}>
        {resting && rest ? (
          <>
            <Text style={[styles.kicker, { color: c.accent }]}>ϟ RECHARGE</Text>
            <Text
              style={[styles.huge, { color: c.text, fontSize: bigSize(formatClock(left), true), lineHeight: bigSize(formatClock(left), true) + 8 }]}
              accessibilityLabel={`Repos : ${left} secondes restantes`}>
              {formatClock(left)}
            </Text>
            <View style={[styles.bar, { backgroundColor: c.line }]}>
              <View style={[styles.barFill, { width: `${Math.round(countdownProgress(rest, now) * 100)}%`, backgroundColor: c.accent }]} />
            </View>
          </>
        ) : (
          <>
            <View style={styles.counter}>
              <RoundButton
                glyph="−"
                label={ex.kind === 'duree' ? `${step} secondes de moins` : 'Une répétition de moins'}
                onPress={() => setValue(Math.max(0, value - step))}
              />
              <Text
                style={[styles.huge, styles.value, { color: c.text, fontSize: bigSize(shown), lineHeight: bigSize(shown) + 8 }]}
                accessibilityLabel={`${shown} ${unit}`}>
                {shown}
              </Text>
              <RoundButton
                glyph="+"
                label={ex.kind === 'duree' ? `${step} secondes de plus` : 'Une répétition de plus'}
                onPress={() => setValue(value + step)}
              />
            </View>
            <Text style={[styles.hint, { color: c.textSecondary }]}>
              {`${unit} · objectif `}
              <Text style={styles.num}>{ex.kind === 'duree' ? formatClock(ex.target) : ex.target}</Text>
            </Text>
          </>
        )}
      </View>

      <View style={styles.bottom}>
        {error ? <Text style={[styles.hint, { color: c.warn, textAlign: 'center' }]} accessibilityRole="alert">{error}</Text> : null}
        {resting ? (
          <View style={styles.pair}>
            <BigButton label={`+${MORE_SEC} s`} accessibilityLabel={`Ajouter ${MORE_SEC} secondes de repos`} variant="ghost" onPress={more} style={styles.flex} />
            <BigButton label="Passer" accessibilityLabel="Passer le repos" variant="light" onPress={skip} style={styles.flex} />
          </View>
        ) : (
          <BigButton label="Valider la série" onPress={() => void validate()} disabled={busy} />
        )}
        <Text style={[styles.next, { color: c.textSecondary }]} numberOfLines={1}>
          {upNextLabel(program, pos)}
        </Text>
      </View>
    </FocusScreen>
  );
}

/** Fin de séance : le bloc est coché ; récapitulatif des séries notées. */
function Finished({ program, slot, data, header }: { program: Program; slot: Slot; data: NonNullable<ReturnType<typeof useAppData>['data']>; header: ReactNode }) {
  const c = useTheme();
  const measures = Object.values(data.measures)
    .flat()
    .filter((m) => m.slotId === slot.id);
  return (
    <FocusScreen title={header}>
      <View style={styles.center}>
        <Text style={[styles.kicker, { color: c.accent }]}>ϟ CHARGÉ À BLOC</Text>
        <Text style={[styles.exercise, { color: c.text }]} accessibilityRole="header">
          Séance terminée
        </Text>
        <View style={styles.recap}>
          {program.exercises.map((e) => {
            const vals = measures.filter((m) => m.typeId === e.measureTypeId).map((m) => (e.kind === 'duree' ? formatClock(m.value) : String(m.value)));
            return (
              <Text key={e.id} style={[styles.hint, { color: c.textSecondary }]}>
                {`${e.name} : `}
                <Text style={[styles.num, { color: c.text }]}>{vals.join(' · ') || '—'}</Text>
              </Text>
            );
          })}
        </View>
      </View>
      <BigButton label="Retour à Aujourd’hui" onPress={() => router.navigate('/')} />
    </FocusScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { fontSize: 14 },
  num: { fontFamily: Display.medium, fontVariant: ['tabular-nums'] },
  head: { alignItems: 'center', gap: 14, marginTop: Spacing.four },
  exercise: { fontFamily: Display.bold, fontSize: 36, letterSpacing: -0.7, textAlign: 'center' },
  dots: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  hint: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  kicker: { fontSize: 13, letterSpacing: 1.3, fontWeight: '600' },
  huge: { fontFamily: Display.regular, fontSize: 96, lineHeight: 104, letterSpacing: -2.5, fontVariant: ['tabular-nums'] },
  value: { flex: 1, textAlign: 'center' },
  bar: { width: 200, height: 3, borderRadius: 2, overflow: 'hidden', marginTop: 10 },
  barFill: { height: 3 },
  counter: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', gap: 12 },
  bottom: { gap: Spacing.three },
  pair: { flexDirection: 'row', gap: 10 },
  next: { fontSize: 13, textAlign: 'center' },
  recap: { gap: 6, marginTop: Spacing.two },
  empty: { fontSize: 18, fontWeight: '600', textAlign: 'center' },
});
