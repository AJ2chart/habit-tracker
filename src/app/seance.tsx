import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';

import { BigButton, FocusScreen, RoundButton, useNow } from '@/components/session/focus';
import { openExercises } from '@/components/session/open-exercises';
import { ExerciseList } from '@/components/session/session-sheet';
import { Button, Field, IconButton, MenuRow, Muted, Row, Screen, Sheet } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { addMeasure, deleteSessionRecords, finishWorkout, keepFreeSession, setSlotDone, setWorkoutNote, setWorkoutRest, setWorkoutRpe, startWorkout, undoLastSet, WORKOUT_NOTE_MAX } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useKeepScreenOn } from '@/hooks/use-keep-screen-on';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  addSeconds,
  cancelSessionLabel,
  countdownAlarm,
  countdownProgress,
  decimalInput,
  formatClock,
  formatClockInput,
  formatDistance,
  formatLoad,
  formatPace,
  formatSeconds,
  DOUBLE_TAP_MS,
  isFinished,
  isFreeSession,
  lastSetLabel,
  lastSets,
  loadByHand,
  SIGNAL_CHANNELS,
  LOAD_STEP,
  MAX_DISTANCE_KM,
  MAX_LOAD_KG,
  notePrefill,
  nowHM,
  paceSecPerKm,
  parseCount,
  parseDecimal,
  parseDuration,
  planSummary,
  positionAfter,
  previousNote,
  remainingSec,
  restEndSeenLive,
  restAfter,
  sessionProgram,
  setsDoneForSlot,
  slotRecords,
  startCountdown,
  startLoad,
  totalSets,
  undoTypeId,
  upNextLabel,
  valueStep,
  type Countdown,
  type Exercise,
  type Program,
  type Slot,
  draftChanged,
} from '@/logic';
import { hasExactAlarmPermission, requestExactAlarmPermission } from '@/notifications/reminders';
import { cancelTimerEnd, hasTimerPermission, requestTimerPermission, scheduleTimerEnd } from '@/notifications/timer';

const REST_STEP = 15;

/** Taille du très gros chiffre selon sa longueur : il tient toujours entre − et + (petit écran compris). */
const bigSize = (text: string, roomy = false) => {
  const n = text.length;
  const size = n <= 2 ? 96 : n === 3 ? 80 : n === 4 ? 64 : n <= 6 ? 52 : 40;
  return roomy ? Math.min(96, size + 32) : size;
};

/** Réalisé d'une série : valeur principale (reps, secondes ou mètres), charge (kg) et temps (distance). */
interface Done {
  value: number;
  load: number;
  seconds: number | null;
}
const planned = (ex: Exercise): Done => ({ value: ex.target, load: ex.load ?? 0, seconds: null });

/**
 * Écran Séance : un seul geste principal à la fois. En série : le réalisé en très gros (prérempli avec le
 * prévu), − / +, « Saisir » au clavier, « Valider la série ». En repos : le chrono qui décompte, −15 s / +15 s
 * et « Passer ». Un exercice en intervalles se lance dans son écran. Chaque série est notée comme mesure du
 * bloc ; la séance réalisée garde sa durée, et le ressenti (1 à 10) est demandé à la fin.
 */
export default function SessionScreen() {
  const { slot: slotId } = useLocalSearchParams<{ slot?: string }>();
  const { db, data, reload } = useAppData();
  const c = useTheme();

  const slot: Slot | undefined = data && slotId ? Object.values(data.slots).flat().find((s) => s.id === slotId) : undefined;
  const program: Program | undefined = data && slot ? sessionProgram(data, slot) : undefined;

  /** Séries validées ; null tant que les données ne sont pas chargées (reprise d'après les mesures déjà notées). */
  const [done, setDone] = useState<number | null>(null);
  const [val, setVal] = useState<Done>({ value: 0, load: 0, seconds: null });
  const [typing, setTyping] = useState(false);
  /** Repos en cours, gardé aussi dans la séance (base) : il survit à l'écran quitté et à l'appli fermée. */
  const [rest, setRest] = useState<Countdown | null>(null);
  /** Repos fini pendant qu'on était ailleurs : « Repos terminé », sans passer tout seul à la série suivante. */
  const [restOver, setRestOver] = useState(false);
  /** Android : « Alarmes et rappels » refusée, la fin de repos peut sonner en retard téléphone en veille. */
  const [inexact, setInexact] = useState(false);
  const focused = useIsFocused();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [listOpen, setListOpen] = useState(false);
  /** Menu « ⋮ » (lot 41), et sa question avant d'annuler la séance */
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const now = useNow(!!rest && !restOver);
  useKeepScreenOn('seance');

  // Les données arrivent après le premier rendu (et reviennent de l'écran Intervalles) : la reprise est recalculée.
  const measuresKey = data ? Object.values(data.measures).flat().filter((m) => m.slotId === slotId).length : -1;
  useOnChange(`${slotId}|${program?.id}|${measuresKey}`, () => {
    if (!program || !slot || !data) return setDone(null);
    setDone(setsDoneForSlot(program, Object.values(data.measures).flat(), slot.id));
  });

  const pos = program && done !== null ? positionAfter(program, done) : null;
  const ex = program && pos ? program.exercises[pos.ex] : undefined;
  /** Séries du même exercice à la dernière séance du même nom (lot 20) : charge préremplie et ligne grise. */
  const last = data && slot && ex ? lastSets(data, slot, ex.measureTypeId) : [];
  /** Charge réglée à la main en préparant (lot 57b), qui passe avant la dernière fois ; '' sinon. */
  const hand = data && slot && ex && loadByHand(data, slot, ex, last) ? String(ex.load ?? 0) : '';
  const shownHand = useRef({ type: '', hand: '' });
  /** « Annuler la série » (lot 26) : réalisé retiré de la base, remis à l'écran au retour sur cette série. */
  const restored = useRef<Done | null>(null);
  useOnChange(pos ? `${program?.id}-${pos.ex}-${pos.set}-${hand}` : '', () => {
    if (!ex || !pos) return;
    // Changée pendant la séance (« Modifier la séance ») : elle passe aussi avant la série d'avant.
    const type = ex.measureTypeId ?? '';
    const changed = shownHand.current.type === type && shownHand.current.hand !== hand;
    shownHand.current = { type, hand };
    if (restored.current) {
      setVal(restored.current);
      restored.current = null;
      return;
    }
    // Charge de la série d'avant : celle qu'on vient de valider (l'écran n'attend pas la relecture des données) ; à la
    // reprise d'une séance, la dernière série notée.
    const today = data && slot ? (data.measures[slot.date] ?? []).filter((m) => m.slotId === slot.id && m.typeId === ex.measureTypeId) : [];
    const previous = pos.set > 0 && !changed ? val.load || (today[today.length - 1]?.load ?? null) : null;
    setVal({ ...planned(ex), load: ex.kind === 'reps' ? startLoad(last, pos.set, previous, ex.load, !!hand) : 0 });
  });

  // Une seule autorisation demandée, au début. La notification de fin reste programmée en quittant l'écran :
  // le repos continue ailleurs (Aujourd'hui, arrière-plan, appli fermée).
  useEffect(() => {
    void requestTimerPermission();
  }, []);

  // Repos gardé dans la séance : repris à l'arrivée sur l'écran (une fois les données chargées). Fini entre-temps :
  // « Repos terminé ».
  const savedRest = data && slotId ? data.workouts.find((w) => w.slotId === slotId)?.rest : undefined;
  useOnChange(`${slotId}|${!!data}`, () => {
    if (!data || !savedRest) return;
    const cd: Countdown = { endAt: savedRest.endAt, totalMs: savedRest.totalMs, pausedLeft: null };
    setRest(cd);
    setRestOver(isFinished(cd, Date.now()));
  });

  const persistRest = (cd: Countdown | null) => {
    if (slot) void setWorkoutRest(db, slot.id, cd ? { endAt: cd.endAt, totalMs: cd.totalMs } : null).catch(() => {});
  };

  /** S5 : heure de la dernière série validée, et question « valider encore ? » après un double toucher */
  const lastValid = useRef(0);
  const [askDouble, setAskDouble] = useState(false);

  const resting = !!rest && !restOver && !isFinished(rest, now);
  /** Repos arrivé à 0 : compté une fois par fin vue en direct, pour vibrer et effacer le repos de la séance. */
  const [liveEnds, setLiveEnds] = useState(0);
  const reachedEnd = !!rest && !restOver && isFinished(rest, now);
  useOnChange(reachedEnd, () => {
    if (!reachedEnd || !rest) return;
    // Fin vue sous les yeux (écran affiché, appli ouverte) : on revient à la série, comme avant. Fini pendant
    // qu'on était ailleurs (autre écran, arrière-plan, appli fermée) : « Repos terminé » jusqu'au toucher.
    if (restEndSeenLive(rest, now, focused && AppState.currentState === 'active')) {
      setRest(null);
      setLiveEnds((n) => n + 1);
    } else setRestOver(true);
  });
  useEffect(() => {
    if (!liveEnds) return;
    // La notification a déjà sonné. Notifications refusées : l'écran vibre lui-même (appli ouverte seulement),
    // pas quand on passe le repos.
    if (slotId) void setWorkoutRest(db, slotId, null).catch(() => {});
    void hasTimerPermission().then((ok) => {
      if (!ok) Vibration.vibrate(SIGNAL_CHANNELS.repos.vibration);
    });
  }, [liveEnds, db, slotId]);

  // Repos en cours : vérifie « Alarmes et rappels » (et au retour de la page Android qui la donne).
  const restKey = rest?.endAt ?? 0;
  useEffect(() => {
    if (!restKey) return;
    const check = () => void hasExactAlarmPermission().then((ok) => setInexact(!ok));
    check();
    const sub = AppState.addEventListener('change', (st) => st === 'active' && check());
    return () => sub.remove();
  }, [restKey]);

  // Toutes les séries notées (y compris par l'écran Intervalles) : bloc coché et durée de la séance enregistrée.
  const complete = !!program && done !== null && done >= totalSets(program) && totalSets(program) > 0;
  useEffect(() => {
    if (!complete || !slot || slot.done) return;
    void (async () => {
      await cancelTimerEnd();
      await setWorkoutRest(db, slot.id, null);
      await finishWorkout(db, slot.id, Date.now());
      await setSlotDone(db, slot, true);
      await reload();
    })();
  }, [complete, slot, db, reload]);

  if (!data) return <FocusScreen title={<Text style={[styles.top, { color: c.textSecondary }]}>Séance</Text>}>{null}</FocusScreen>;

  if (!slot || !program || !program.exercises.length)
    return (
      <FocusScreen title={<Text style={[styles.top, { color: c.textSecondary }]}>Séance</Text>}>
        <View style={styles.center}>
          <Text style={[styles.empty, { color: c.text }]}>{!slot ? 'Bloc introuvable.' : 'Ce bloc n’a pas de modèle de séance avec des exercices.'}</Text>
          <Text style={[styles.hint, { color: c.textSecondary }]}>Crée ou modifie un modèle dans Séances › Modèles, puis lie-le au bloc Séance.</Text>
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

  if (!pos || !ex)
    return (
      <Finished
        program={program}
        slot={slot}
        data={data}
        onRpe={(n) => void setWorkoutRpe(db, slot.id, n).then(reload)}
        onNote={async (note) => {
          await setWorkoutNote(db, slot.id, note);
          await reload();
        }}
        onKeep={async (name) => {
          await keepFreeSession(db, program.id, name);
          await reload();
        }}
      />
    );

  /** Notification de fin du repos (remplace la précédente) ; `next` : la série qui suit le repos. */
  const schedule = (cd: Countdown, next: { ex: number; set: number } | null) => {
    const at = countdownAlarm(cd, Date.now());
    const nextEx = next ? program.exercises[next.ex] : null;
    if (at && next && nextEx) void scheduleTimerEnd(at, 'Repos terminé', `${nextEx.name} : série ${next.set + 1} sur ${nextEx.sets}`, 'repos');
  };

  const validate = async (confirmed = false) => {
    if (busy || done === null) return;
    // Série validée juste après la précédente : sans doute un double toucher, on demande confirmation.
    if (!confirmed && Date.now() - lastValid.current < DOUBLE_TAP_MS) return setAskDouble(true);
    setAskDouble(false);
    lastValid.current = Date.now();
    setBusy(true);
    setError('');
    try {
      await startWorkout(db, slot, Date.now()); // sans effet si la séance est déjà commencée
      if (ex.measureTypeId)
        await addMeasure(db, {
          date: slot.date,
          typeId: ex.measureTypeId,
          value: val.value,
          time: nowHM(),
          slotId: slot.id,
          load: ex.kind === 'reps' ? val.load : null,
          seconds: ex.kind === 'distance' ? val.seconds : null,
        });
      const pause = restAfter(program, pos);
      if (done + 1 < total && pause > 0) {
        const cd = startCountdown(Date.now(), pause);
        setRest(cd);
        setRestOver(false);
        await setWorkoutRest(db, slot.id, cd);
        schedule(cd, positionAfter(program, done + 1));
      }
      setDone(done + 1);
      await reload();
    } catch {
      setError('La série n’a pas pu être enregistrée. Réessaie.');
    } finally {
      setBusy(false);
    }
  };

  const changeRest = (sec: number) => {
    if (!rest) return;
    const cd = addSeconds(rest, Date.now(), sec);
    setRest(cd);
    persistRest(cd);
    if (isFinished(cd, Date.now())) void cancelTimerEnd();
    else schedule(cd, pos); // remplace la notification précédente
  };
  /** « Passer » le repos, ou quitter « Repos terminé » : la notification est annulée (et retirée si affichée). */
  const skip = () => {
    setRest(null);
    setRestOver(false);
    persistRest(null);
    void cancelTimerEnd();
  };

  /** Série qu'« Annuler la série » (repos) et « Annuler la dernière série » (menu) retirent : la dernière validée. */
  const prev = done ? positionAfter(program, done - 1) : null;
  const prevEx = prev ? program.exercises[prev.ex] : undefined;
  const undo = async () => {
    const typeId = undoTypeId(program, Object.values(data.measures).flat(), slot.id, done ?? 0);
    if (busy || !done || !typeId) return;
    setBusy(true);
    setError('');
    try {
      const back = await undoLastSet(db, slot.id, typeId);
      setRest(null);
      setRestOver(false);
      setAskDouble(false);
      lastValid.current = 0; // revalider tout de suite n'est pas un double toucher
      void cancelTimerEnd();
      if (back && typeId === prevEx?.measureTypeId) restored.current = { value: back.value, load: back.load ?? 0, seconds: back.seconds };
      setDone(done - 1);
      await reload();
    } catch {
      setError('La série n’a pas pu être annulée. Réessaie.');
    } finally {
      setBusy(false);
    }
  };
  /** « Annuler la séance » (lot 41) : tout ce qui est noté est effacé, le bloc reste à sa place, non fait. */
  const sets = slotRecords(data, slot.id).sets;
  const cancelSession = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setMenuOpen(false);
    try {
      await deleteSessionRecords(db, slot.id);
      if (slot.done) await setSlotDone(db, slot, false); // l'habitude liée se décoche aussi
      await cancelTimerEnd();
      await reload();
      if (router.canGoBack()) router.back();
      else router.navigate('/seances');
    } catch {
      setError('La séance n’a pas pu être annulée. Réessaie.');
      setBusy(false);
    }
  };
  const undoLink =
    (resting || restOver) && prev && prevEx?.measureTypeId ? (
      <Pressable onPress={() => void undo()} disabled={busy} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Annuler la série ${prev.set + 1} de ${prevEx.name}`} style={styles.undo}>
        <Text style={[styles.undoText, { color: c.textSecondary }]}>{`↶ Annuler la série ${prev.set + 1}`}</Text>
      </Pressable>
    ) : null;

  const step = valueStep(ex.kind);
  const shown = ex.kind === 'duree' ? formatClock(val.value) : ex.kind === 'distance' ? formatDistance(val.value) : String(val.value);
  const unit = ex.kind === 'duree' ? 'durée' : ex.kind === 'distance' ? 'distance' : 'répétitions';
  const goal = ex.kind === 'duree' ? formatClock(ex.target) : ex.kind === 'distance' ? formatDistance(ex.target) : String(ex.target);
  const left = rest ? remainingSec(rest, now) : 0;
  const pace = ex.kind === 'distance' ? paceSecPerKm(val.seconds, val.value) : null;
  const lastLabel = lastSetLabel(ex, last, pos.set);
  /** Note de la dernière fois : à l'ouverture seulement, avant la première série (lot 48a). */
  const lastNote = done === 0 ? previousNote(data, slot) : '';

  // En séance, le haut de l'écran ouvre la liste de tous les exercices (où on en est, ce qui reste).
  const listButton = (
    <Pressable onPress={() => setListOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Voir les exercices de la séance" style={({ pressed }) => [styles.listBtn, pressed && { opacity: 0.6 }]}>
      <View style={styles.listTitle}>{header}</View>
      <Text style={[styles.listGlyph, { color: c.textSecondary }]}>☰</Text>
    </Pressable>
  );

  return (
    <FocusScreen
      title={listButton}
      right={
        <IconButton
          label="Options de la séance"
          glyph="⋮"
          onPress={() => {
            setConfirmCancel(false);
            setMenuOpen(true);
          }}
        />
      }>
      <View style={styles.head}>
        <Text style={[styles.exercise, { color: c.text }]} numberOfLines={2} adjustsFontSizeToFit accessibilityRole="header">
          {ex.name}
        </Text>
        {ex.kind !== 'intervalles' ? (
          <View style={styles.dots} accessible accessibilityLabel={`Série ${pos.set + 1} sur ${ex.sets}`}>
            {Array.from({ length: ex.sets }, (_, i) => (
              <View key={i} style={[styles.dot, { backgroundColor: i < pos.set ? c.text : i === pos.set ? c.accent : c.faint }]} />
            ))}
          </View>
        ) : null}
        <Text style={[styles.hint, { color: c.textSecondary }]} numberOfLines={2}>
          {ex.kind === 'intervalles' ? 'Intervalles' : resting || restOver ? `Prochaine série : ${pos.set + 1} sur ${ex.sets}` : `Série ${pos.set + 1} sur ${ex.sets}`}
          {ex.note ? ` · ${ex.note}` : ''}
        </Text>
        {lastNote ? (
          <Text style={[styles.hint, styles.lastNote, { color: c.text }]} numberOfLines={4}>
            <Text style={{ color: c.textSecondary }}>Note de la dernière fois : </Text>
            {lastNote}
          </Text>
        ) : null}
      </View>

      <View style={styles.center}>
        {resting && rest ? (
          <>
            <Text style={[styles.kicker, { color: c.accent }]}>REPOS</Text>
            <Text
              style={[styles.huge, { color: c.text, fontSize: bigSize(formatClock(left), true), lineHeight: bigSize(formatClock(left), true) + 8 }]}
              accessibilityLabel={`Repos : ${left} secondes restantes`}>
              {formatClock(left)}
            </Text>
            <View style={[styles.bar, { backgroundColor: c.line }]}>
              <View style={[styles.barFill, { width: `${Math.round(countdownProgress(rest, now) * 100)}%`, backgroundColor: c.accent }]} />
            </View>
            {inexact ? (
              <Pressable onPress={() => void requestExactAlarmPermission().then((ok) => setInexact(!ok))} hitSlop={10} accessibilityRole="button" accessibilityLabel="Autoriser les alarmes pour un bip de fin à l’heure">
                <Text style={[styles.type, styles.alarm, { color: c.goal }]}>Bip à l’heure même en veille : autoriser les alarmes</Text>
              </Pressable>
            ) : null}
          </>
        ) : restOver ? (
          <>
            <Text style={[styles.kicker, { color: c.accent }]}>ϟ RECHARGÉ</Text>
            <Text style={[styles.over, { color: c.text }]} accessibilityRole="alert">
              Repos terminé
            </Text>
          </>
        ) : ex.kind === 'intervalles' ? (
          <>
            <Text style={[styles.huge, { color: c.text, fontSize: bigSize(formatClock(ex.target)), lineHeight: bigSize(formatClock(ex.target)) + 8 }]}>{formatClock(ex.target)}</Text>
            <Text style={[styles.hint, { color: c.textSecondary }]} numberOfLines={4}>
              {ex.intervals ? planSummary(ex.intervals) : ''}
            </Text>
          </>
        ) : (
          <>
            <View style={styles.counter}>
              <RoundButton
                glyph="−"
                label={ex.kind === 'duree' ? `${step} secondes de moins` : ex.kind === 'distance' ? `${step} mètres de moins` : 'Une répétition de moins'}
                onPress={() => setVal({ ...val, value: Math.max(0, val.value - step) })}
              />
              <Text style={[styles.huge, styles.value, { color: c.text, fontSize: bigSize(shown), lineHeight: bigSize(shown) + 8 }]} accessibilityLabel={`${shown} ${unit}`}>
                {shown}
              </Text>
              <RoundButton
                glyph="+"
                label={ex.kind === 'duree' ? `${step} secondes de plus` : ex.kind === 'distance' ? `${step} mètres de plus` : 'Une répétition de plus'}
                onPress={() => setVal({ ...val, value: val.value + step })}
              />
            </View>
            <Text style={[styles.hint, { color: c.textSecondary }]}>
              {`${unit} · objectif `}
              <Text style={styles.num}>{goal}</Text>
            </Text>
            {lastLabel ? (
              <Text style={[styles.hint, { color: c.textSecondary }]} numberOfLines={1}>
                {lastLabel}
              </Text>
            ) : null}
            {ex.kind === 'reps' ? (
              <View style={styles.small}>
                <RoundButton glyph="−" label={`${decimalInput(LOAD_STEP)} kg de moins`} onPress={() => setVal({ ...val, load: Math.max(0, val.load - LOAD_STEP) })} />
                <Text style={[styles.load, { color: c.text }]} accessibilityLabel={val.load ? `Charge ${formatLoad(val.load)}` : 'Sans charge'}>
                  {val.load ? formatLoad(val.load) : 'sans charge'}
                </Text>
                <RoundButton glyph="+" label={`${decimalInput(LOAD_STEP)} kg de plus`} onPress={() => setVal({ ...val, load: val.load + LOAD_STEP })} />
              </View>
            ) : null}
            {ex.kind === 'distance' ? (
              <Text style={[styles.hint, { color: c.textSecondary }]}>
                {'temps '}
                <Text style={[styles.num, { color: c.text }]}>{val.seconds ? formatClock(val.seconds) : '—'}</Text>
                {pace ? ` · allure ${formatPace(pace)}` : ''}
              </Text>
            ) : null}
            <Pressable onPress={() => setTyping(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Saisir le réalisé au clavier">
              <Text style={[styles.type, { color: c.goal }]}>Saisir au clavier</Text>
            </Pressable>
          </>
        )}
      </View>

      <View style={styles.bottom}>
        {error ? <Text style={[styles.hint, { color: c.warn, textAlign: 'center' }]} accessibilityRole="alert">{error}</Text> : null}
        {resting ? (
          <View style={styles.pair}>
            <BigButton label={`−${REST_STEP} s`} accessibilityLabel={`Retirer ${REST_STEP} secondes de repos`} variant="ghost" onPress={() => changeRest(-REST_STEP)} style={styles.flex} />
            <BigButton label={`+${REST_STEP} s`} accessibilityLabel={`Ajouter ${REST_STEP} secondes de repos`} variant="ghost" onPress={() => changeRest(REST_STEP)} style={styles.flex} />
            <BigButton label="Passer" accessibilityLabel="Passer le repos" variant="light" onPress={skip} style={styles.flex} />
          </View>
        ) : restOver ? (
          <BigButton label="Série suivante" accessibilityLabel="Fin du repos : passer à la série suivante" onPress={skip} />
        ) : ex.kind === 'intervalles' ? (
          <BigButton label="Lancer les intervalles" onPress={() => router.push({ pathname: '/intervalles', params: { slot: slot.id, ex: String(pos.ex) } })} />
        ) : askDouble ? (
          <View style={styles.ask}>
            <Text style={[styles.hint, { color: c.text, textAlign: 'center' }]} accessibilityRole="alert">
              Une série vient d’être validée. Valider aussi celle-ci ?
            </Text>
            <View style={styles.pair}>
              <BigButton label="Annuler" accessibilityLabel="Ne pas valider la série" variant="ghost" onPress={() => setAskDouble(false)} style={styles.flex} />
              <BigButton label="Valider" accessibilityLabel="Valider quand même la série" onPress={() => void validate(true)} disabled={busy} style={styles.flex} />
            </View>
          </View>
        ) : (
          <BigButton label="Valider la série" onPress={() => void validate()} disabled={busy} />
        )}
        {undoLink}
        <Text style={[styles.next, { color: c.textSecondary }]} numberOfLines={1}>
          {upNextLabel(program, pos)}
        </Text>
      </View>

      <DoneSheet visible={typing} exercise={ex} value={val} onClose={() => setTyping(false)} onSave={(v) => setVal(v)} />
      <Sheet visible={listOpen} onClose={() => setListOpen(false)} title={program.name}>
        <ExerciseList program={program} done={done ?? 0} active />
        <Button label="Retour à la séance" variant="ghost" onPress={() => setListOpen(false)} />
      </Sheet>
      <Sheet visible={menuOpen} onClose={() => setMenuOpen(false)} title={program.name}>
        {confirmCancel ? (
          <View style={styles.menu}>
            <Muted>{cancelSessionLabel(sets)}</Muted>
            <Row>
              <Button label="Garder" accessibilityLabel="Garder la séance" variant="ghost" onPress={() => setMenuOpen(false)} style={styles.flex} />
              <Button label="Annuler la séance" onPress={() => void cancelSession()} style={styles.wide} />
            </Row>
          </View>
        ) : (
          <View style={styles.menu}>
            {sets ? (
              <MenuRow
                label="Annuler la dernière série"
                onPress={() => {
                  setMenuOpen(false);
                  void undo();
                }}
              />
            ) : null}
            <MenuRow
              label="Modifier la séance"
              onPress={() => {
                setMenuOpen(false);
                openExercises(data, slot, true);
              }}
            />
            {sets ? <MenuRow label="Annuler la séance" color={c.miss} onPress={() => setConfirmCancel(true)} /> : null}
          </View>
        )}
      </Sheet>
    </FocusScreen>
  );
}

/** Saisie au clavier du réalisé d'une série (feuille : le clavier ne cache jamais le champ). */
function DoneSheet({ visible, exercise: ex, value, onClose, onSave }: { visible: boolean; exercise: Exercise; value: Done; onClose: () => void; onSave: (v: Done) => void }) {
  const c = useTheme();
  const [main, setMain] = useState('');
  const [load, setLoad] = useState('');
  const [time, setTime] = useState('');
  const [error, setError] = useState('');
  /** Valeurs à l'ouverture : retour ou voile sur une saisie modifiée demandent confirmation (lot 25). */
  const [start, setStart] = useState({ main: '', load: '', time: '' });
  useOnChange(visible, () => {
    if (!visible) return;
    const init = {
      main: ex.kind === 'duree' ? formatClockInput(value.value) : ex.kind === 'distance' ? decimalInput(value.value / 1000) : String(value.value),
      load: value.load ? decimalInput(value.load) : '',
      time: value.seconds ? formatClockInput(value.seconds) : '',
    };
    setMain(init.main);
    setLoad(init.load);
    setTime(init.time);
    setStart(init);
    setError('');
  });
  const save = () => {
    let v: number | null;
    if (ex.kind === 'duree') v = parseDuration(main);
    else if (ex.kind === 'distance') {
      const km = parseDecimal(main, 0, MAX_DISTANCE_KM);
      v = km == null ? null : Math.round(km * 1000);
    } else v = parseCount(main, 0, 9999);
    if (v == null) return setError(ex.kind === 'duree' ? 'Durée invalide (ex. 0:45 ou 45).' : ex.kind === 'distance' ? 'Distance invalide, en km (ex. 5 ou 0,4).' : 'Nombre de répétitions invalide.');
    const kg = load.trim() ? parseDecimal(load, 0, MAX_LOAD_KG) : 0;
    if (kg == null) return setError('Charge invalide, en kg (ex. 12,5).');
    const sec = time.trim() ? parseDuration(time) : null;
    if (time.trim() && sec == null) return setError('Temps invalide (ex. 25:30).');
    onSave({ value: v, load: kg, seconds: sec || null });
    onClose();
  };
  return (
    <Sheet visible={visible} onClose={onClose} dirty={draftChanged(start, { main, load, time })} title="Réalisé">
      <Field
        label={ex.kind === 'duree' ? 'DURÉE' : ex.kind === 'distance' ? 'DISTANCE (KM)' : 'RÉPÉTITIONS'}
        accessibilityLabel={ex.kind === 'duree' ? 'Durée réalisée' : ex.kind === 'distance' ? 'Distance réalisée en km' : 'Répétitions réalisées'}
        value={main}
        onChangeText={setMain}
        keyboardType={ex.kind === 'reps' ? 'number-pad' : ex.kind === 'distance' ? 'decimal-pad' : 'default'}
        maxLength={8}
        style={styles.num}
      />
      {ex.kind === 'reps' ? (
        <Field label="CHARGE (KG)" accessibilityLabel="Charge en kg" value={load} onChangeText={setLoad} keyboardType="decimal-pad" placeholder="sans" maxLength={6} style={styles.num} />
      ) : null}
      {ex.kind === 'distance' ? (
        <Field label="TEMPS" accessibilityLabel="Temps de la série" value={time} onChangeText={setTime} placeholder="25:30" maxLength={8} style={styles.num} />
      ) : null}
      {error ? <Text style={[styles.hint, { color: c.warn, textAlign: 'left' }]} accessibilityRole="alert">{error}</Text> : null}
      <Row>
        <Button label="Annuler" variant="ghost" onPress={onClose} style={styles.flex} />
        <Button label="OK" onPress={save} style={styles.flex} />
      </Row>
    </Sheet>
  );
}

/** Fin de séance : le bloc est coché ; récapitulatif des séries notées, durée et ressenti de l'effort (facultatif). */
/**
 * Fin de séance (S2) : durée et nombre de séries, ressenti 1 à 10 (facultatif), note « Pour la prochaine fois »
 * pré-remplie avec celle de la dernière séance du même modèle (modifiable ou effaçable), « Terminer » enregistre
 * et revient d'où l'on vient. Dans un `Screen` : le champ n'est jamais recouvert par le clavier. Le détail des
 * séries est dans la carte du jour (onglet Séances), plus ici.
 */
function Finished({
  program,
  slot,
  data,
  onRpe,
  onNote,
  onKeep,
}: {
  program: Program;
  slot: Slot;
  data: NonNullable<ReturnType<typeof useAppData>['data']>;
  onRpe: (n: number | null) => void;
  onNote: (note: string) => Promise<void>;
  /** Séance libre : « Garder comme modèle » (lot P3b) */
  onKeep: (name: string) => Promise<void>;
}) {
  const c = useTheme();
  const workout = data.workouts.find((w) => w.slotId === slot.id);
  const [rpe, setRpe] = useState<number | null>(workout?.rpe ?? null);
  // Pré-remplie une seule fois, à l'arrivée sur l'écran.
  const [prefill] = useState(() => notePrefill(data, slot));
  const [note, setNote] = useState(prefill.note);
  const [edited, setEdited] = useState(false);
  const sets = setsDoneForSlot(program, Object.values(data.measures).flat(), slot.id);
  const pick = (n: number) => {
    const next = rpe === n ? null : n;
    setRpe(next);
    onRpe(next);
  };
  /** Nom du modèle en cours de saisie ; null tant que « + Garder comme modèle » n'est pas touché */
  const [modelName, setModelName] = useState<string | null>(null);
  const [kept, setKept] = useState(false);
  const [keepError, setKeepError] = useState('');
  const keep = async () => {
    if (!modelName?.trim()) {
      setKeepError('Donne un nom au modèle.');
      return false;
    }
    try {
      await onKeep(modelName);
      setKept(true);
      setKeepError('');
      return true;
    } catch {
      setKeepError('Le modèle n’a pas pu être enregistré. Réessaie.');
      return false;
    }
  };
  const finish = async () => {
    // Nom tapé sans avoir touché « Garder » : c'est bien pour le garder.
    if (!kept && modelName?.trim() && !(await keep())) return;
    await onNote(note);
    if (router.canGoBack()) router.back();
    else router.navigate('/seances');
  };
  return (
    <Screen title="Séance terminée" subtitle={program.name} back="/seances">
      <View style={styles.doneHead}>
        <Text style={[styles.kicker, { color: c.accent }]}>ϟ CHARGÉ À BLOC</Text>
        <Text style={[styles.doneLine, { color: c.text }]}>
          {[workout?.durationSec != null ? formatSeconds(workout.durationSec) : '', `${sets} série${sets > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Text style={[styles.kicker, { color: c.textSecondary, marginTop: Spacing.three }]}>RESSENTI (FACULTATIF)</Text>
      <View style={styles.rpe}>
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
          <Pressable
            key={n}
            onPress={() => pick(n)}
            accessibilityRole="button"
            accessibilityLabel={`Effort ${n} sur 10`}
            accessibilityState={{ selected: rpe === n }}
            aria-selected={rpe === n}
            style={({ pressed }) => [
              styles.rpeDot,
              { borderColor: rpe === n ? c.accent : c.line, backgroundColor: rpe === n ? c.accent : 'transparent' },
              pressed && { opacity: 0.6 },
            ]}>
            <Text style={[styles.rpeText, { color: rpe === n ? c.onAccent : c.text }]}>{n}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={[styles.hint, { color: c.textSecondary }]}>1 = très facile · 10 = maximal</Text>
      <Field
        label="Pour la prochaine fois"
        accessibilityLabel="Pour la prochaine fois"
        value={note}
        onChangeText={(t) => {
          setNote(t);
          setEdited(true);
        }}
        onBlur={() => void onNote(note)}
        multiline
        maxLength={WORKOUT_NOTE_MAX}
        placeholder="Ex. forme au rowing, ajouter des dips"
        style={styles.noteField}
      />
      {prefill.fromLast && !edited ? <Text style={[styles.noteHint, { color: c.textSecondary }]}>Reprise de la dernière fois. Modifie ou efface.</Text> : null}
      {kept ? (
        <Text style={[styles.hint, { color: c.textSecondary }]}>{`Gardé dans Modèles : ${program.name}`}</Text>
      ) : isFreeSession(program) ? (
        modelName === null ? (
          <Pressable onPress={() => setModelName('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Garder comme modèle" style={styles.undo}>
            <Text style={[styles.undoText, { color: c.textSecondary }]}>+ Garder comme modèle</Text>
          </Pressable>
        ) : (
          <View style={styles.keep}>
            <Field label="NOM DU MODÈLE" accessibilityLabel="Nom du modèle à garder" value={modelName} onChangeText={setModelName} placeholder="Haut du corps" maxLength={60} autoFocus />
            {keepError ? <Text style={[styles.hint, { color: c.warn, textAlign: 'left' }]} accessibilityRole="alert">{keepError}</Text> : null}
            <Button label="Garder" accessibilityLabel="Garder ce modèle" variant="ghost" onPress={() => void keep()} />
          </View>
        )
      ) : null}
      <Button label="Terminer" onPress={() => void finish()} style={styles.finish} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { fontSize: 14 },
  num: { fontFamily: Display.medium, fontVariant: ['tabular-nums'] },
  menu: { gap: Spacing.two },
  // « Annuler la séance » tient sur une ligne à 360 px, à côté de « Garder ».
  wide: { flex: 1.8 },
  listBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, maxWidth: '100%' },
  listTitle: { flexShrink: 1, minWidth: 0 },
  // La poignée garde sa taille : c'est le titre à côté qui rétrécit (vu écrasée avec un long programme).
  listGlyph: { fontSize: 16, flexShrink: 0 },
  head: { alignItems: 'center', gap: 14, marginTop: Spacing.four },
  exercise: { fontFamily: Display.bold, fontSize: 36, letterSpacing: -0.7, textAlign: 'center' },
  dots: { flexDirection: 'row', gap: 10, flexWrap: 'wrap', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  hint: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  lastNote: { marginTop: Spacing.two },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  kicker: { fontSize: 13, letterSpacing: 1.3, fontWeight: '500' },
  doneHead: { alignItems: 'center', gap: 6, marginTop: Spacing.two },
  doneLine: { fontFamily: Display.medium, fontSize: 20, fontVariant: ['tabular-nums'] },
  noteField: { minHeight: 88, textAlignVertical: 'top' },
  noteHint: { fontSize: 13, marginTop: -Spacing.one },
  keep: { gap: Spacing.two },
  finish: { marginTop: Spacing.four },
  huge: { fontFamily: Display.regular, fontSize: 96, lineHeight: 104, letterSpacing: -2.5, fontVariant: ['tabular-nums'] },
  value: { flex: 1, textAlign: 'center' },
  bar: { width: 200, height: 3, borderRadius: 2, overflow: 'hidden', marginTop: 10 },
  barFill: { height: 3 },
  counter: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', gap: 12 },
  small: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: Spacing.one },
  load: { fontFamily: Display.medium, fontSize: 20, minWidth: 110, textAlign: 'center', fontVariant: ['tabular-nums'] },
  type: { fontSize: 14, fontWeight: '600', marginTop: Spacing.one },
  alarm: { textAlign: 'center', marginTop: Spacing.two },
  over: { fontFamily: Display.bold, fontSize: 36, letterSpacing: -0.7, textAlign: 'center' },
  bottom: { gap: Spacing.three },
  pair: { flexDirection: 'row', gap: 10 },
  ask: { gap: 10 },
  next: { fontSize: 13, textAlign: 'center' },
  undo: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.two },
  undoText: { fontSize: 14 },
  recap: { gap: 6, marginTop: Spacing.two },
  empty: { fontSize: 18, fontWeight: '600', textAlign: 'center' },
  rpe: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, maxWidth: 320 },
  rpeDot: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  rpeText: { fontFamily: Display.semibold, fontSize: 15 },
});
