import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AppState, BackHandler, Keyboard, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, Vibration, View } from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { LineIcon } from '@/components/line-icon';
import { BigButton, FocusScreen, useNow } from '@/components/session/focus';
import { LIVE_SKY_MIN, LiveSky, liveSkyHeight } from '@/components/session/live-sky';
import { ExerciseSwitch, UpcomingRows } from '@/components/session/exercise-rows';
import { openExercises } from '@/components/session/open-exercises';
import { RetexEditor, RetexToast, type RetexDraft } from '@/components/session/retex';
import { FixSheet, NUMBER_ROW, SetNumbers, type Fix } from '@/components/session/set-numbers';
import { Button, Field, Screen } from '@/components/ui';
import { Display, MaxContentWidth, Spacing } from '@/constants/theme';
import { addMeasure, correctSet, deleteSessionRecords, extendWorkout, finishWorkout, keepFreeSession, lastNotedSet, setRetex, setSlotDone, setWorkoutNote, setWorkoutRest, setWorkoutRpe, startWorkout, undoLastSet, WORKOUT_NOTE_MAX } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useKeepScreenOn } from '@/hooks/use-keep-screen-on';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  addSeconds,
  cancelSessionLabel,
  cleanRetex,
  countdownAlarm,
  countdownProgress,
  DOUBLE_TAP_MS,
  exerciseTypeOf,
  formatClock,
  formatPace,
  formatSeconds,
  inSentence,
  isFinished,
  isFreeSession,
  lastNotedExercise,
  lastSetLabel,
  lastSets,
  loadByHand,
  nextSetText,
  notePrefill,
  nowHM,
  openExercisesAfter,
  paceSecPerKm,
  planSummary,
  poseOf,
  previousNote,
  remainingSec,
  restAfter,
  restEndSeenLive,
  sessionPosition,
  sessionProgram,
  setFields,
  setLabel,
  setsByExercise,
  shareLabel,
  SIGNAL_CHANNELS,
  slotMeasures,
  slotRecords,
  startCountdown,
  startLoad,
  sumSets,
  totalSets,
  type ChosenExercise,
  type Countdown,
  type DoneSet,
  type Exercise,
  type Program,
  type Slot,
} from '@/logic';
import { hasExactAlarmPermission, requestExactAlarmPermission } from '@/notifications/reminders';
import { cancelTimerEnd, hasTimerPermission, requestTimerPermission, scheduleTimerEnd } from '@/notifications/timer';

const REST_STEP = 15;

/** Sous le ciel, clavier ouvert : la ligne « Dernière fois », puis le bouton et ses marges. */
const LAST_LINE = 34;
const FOOT = 88;
/** Retex : libellé, champ de trois lignes et « Enregistrer », avant d'être mesurés. */
const RETEX_ROOM = 185;

const planned = (ex: Exercise): DoneSet => ({ value: ex.target, load: ex.load ?? 0, seconds: null });

/**
 * Séance en cours (lot 58a) : un ciel d'Aube avec un bonhomme qui fait l'exercice, puis se repose. En série : kilos et
 * répétitions en grand (− / +, ou au clavier en les touchant) et « Valider la série ». En repos : le chrono, le soleil qui
 * monte, la prochaine série, celle qui vient d'être notée (à corriger d'un toucher) et la suite. Chaque série est notée
 * comme mesure du bloc ; la séance réalisée garde sa durée, et le ressenti (1 à 10) est demandé à la fin. L'ordre des
 * exercices est libre et la séance peut finir avant la fin (lot 58b) : elle compte alors comme faite, « 5 sur 7 ».
 */
export default function SessionScreen() {
  // `reprendre` : « Reprendre » une séance finie avant la fin, depuis Séances.
  const { slot: slotId, reprendre } = useLocalSearchParams<{ slot?: string; reprendre?: string }>();
  const { db, data, today, reload } = useAppData();
  const c = useTheme();

  const slot: Slot | undefined = data && slotId ? Object.values(data.slots).flat().find((s) => s.id === slotId) : undefined;
  const program: Program | undefined = data && slot ? sessionProgram(data, slot) : undefined;

  /** Séries validées par exercice ; null tant que les données ne sont pas chargées (reprise d'après les mesures déjà notées). */
  const [counts, setCounts] = useState<number[] | null>(null);
  /** Exercice choisi dans « Tu fais quoi ? », ou celui de la dernière série validée ici ; null à l'ouverture */
  const [chosen, setChosen] = useState<ChosenExercise | null>(null);
  /** Séance finie avant la fin et reprise ; `ended` : finie ici, « Reprendre » reste proposé même passé minuit */
  const [resumed, setResumed] = useState(reprendre === '1');
  const [ended, setEnded] = useState(false);
  /** Retex en cours d'écriture (lot 58c), à la place des chiffres ou du repos, qui continue */
  const [writing, setWriting] = useState<RetexDraft | null>(null);
  useOnChange(slotId, () => {
    setChosen(null);
    setResumed(reprendre === '1');
    setEnded(false);
    setWriting(null);
  });
  const [val, setVal] = useState<DoneSet>({ value: 0, load: 0, seconds: null });
  /** Un chiffre est ouvert au clavier : le ciel se réduit, le reste s'efface */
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
  const [menuOpen, setMenuOpen] = useState(false);
  /** Correction de la dernière série ouverte ; le repos continue derrière */
  const [fix, setFix] = useState<Fix | null>(null);
  /** Dernière série validée ou corrigée ici, affichée sans attendre la relecture des données ; `count` : son rang dans la séance */
  const [noted, setNoted] = useState<{ count: number; set: DoneSet; exercise: string } | null>(null);
  /** « À venir » au complet, pendant le repos */
  const [allNext, setAllNext] = useState(false);
  const [writingRoom, setWritingRoom] = useState(RETEX_ROOM);
  const [askLeave, setAskLeave] = useState(false);
  const [toast, setToast] = useState('');
  const rewritten = !!writing && cleanRetex(writing.text) !== writing.start;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const now = useNow(!!rest && !restOver);
  useKeepScreenOn('seance');
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [room, setRoom] = useState(height);

  // Les données arrivent après le premier rendu (et reviennent de l'écran Intervalles) : la reprise est recalculée.
  // Séance modifiée en route (« Modifier la séance ») : aussi.
  const measures = data && slotId ? slotMeasures(Object.values(data.measures).flat(), slotId) : [];
  const measuresKey = data ? measures.length : -1;
  useOnChange(`${slotId}|${program?.id}|${measuresKey}|${program?.exercises.map((e) => `${e.id}:${e.sets}`).join()}`, () => {
    if (!program || !slot || !data) return setCounts(null);
    setCounts(setsByExercise(program, measures, slot.id));
  });
  // Séance finie puis reprise : la durée s'allonge du temps passé depuis la reprise ou la série d'avant.
  const since = useRef(0);
  useEffect(() => {
    since.current = Date.now();
  }, [resumed, measuresKey]);

  const done = counts && sumSets(counts);
  /** Exercice de la dernière série notée : celle qu'on corrige, et là où la séance reprend à l'ouverture. */
  const notedHere = noted && noted.count === done && program ? program.exercises.findIndex((e) => e.id === noted.exercise) : -1;
  const lastEx = notedHere >= 0 ? notedHere : program && slot ? lastNotedExercise(program, measures, slot.id) : null;
  const pos = program && counts?.length === program.exercises.length ? sessionPosition(program, counts, chosen ?? (lastEx === null ? null : program.exercises[lastEx])) : null;
  const ex = program && pos ? program.exercises[pos.ex] : undefined;
  /** Séries du même exercice à la dernière séance du même nom (lot 20) : charge préremplie et ligne grise. */
  const last = data && slot && ex ? lastSets(data, slot, ex.measureTypeId) : [];
  /** Charge réglée à la main en préparant (lot 57b), qui passe avant la dernière fois ; '' sinon. */
  const hand = data && slot && ex && loadByHand(data, slot, ex, last) ? String(ex.load ?? 0) : '';
  const shownHand = useRef({ type: '', hand: '' });
  /** « Annuler la série » (lot 26) : réalisé retiré de la base, remis à l'écran au retour sur cette série. */
  const restored = useRef<DoneSet | null>(null);
  useOnChange(pos ? `${program?.id}-${pos.ex}-${pos.set}-${hand}` : '', () => {
    if (!ex || !pos) return;
    // Changée pendant la séance (« Modifier la séance ») : elle passe aussi avant la série d'avant.
    const type = ex.measureTypeId ?? '';
    const sameEx = shownHand.current.type === type;
    const changed = sameEx && shownHand.current.hand !== hand;
    shownHand.current = { type, hand };
    if (restored.current) {
      setVal(restored.current);
      restored.current = null;
      return;
    }
    // Charge de la série d'avant : celle qu'on vient de valider (l'écran n'attend pas la relecture des données) ; à la
    // reprise d'une séance, la dernière série notée.
    const before = measures.filter((m) => m.typeId === ex.measureTypeId);
    // Exercice repris après un autre (lot 58b) : la charge à l'écran est celle de l'autre, elle ne compte pas.
    const previous = pos.set > 0 && !changed ? (sameEx && val.load) || (before[before.length - 1]?.load ?? null) : null;
    setVal({ ...planned(ex), load: ex.kind === 'reps' ? startLoad(last, pos.set, previous, ex.load, !!hand) : 0 });
  });

  // Une seule autorisation demandée, au début. La notification de fin reste programmée en quittant l'écran :
  // le repos continue ailleurs (Aujourd'hui, arrière-plan, appli fermée).
  useEffect(() => {
    void requestTimerPermission();
  }, []);

  // Repos gardé dans la séance : repris à l'arrivée sur l'écran (une fois les données chargées). Fini entre-temps :
  // « Repos terminé ».
  const workout = data && slotId ? data.workouts.find((w) => w.slotId === slotId) : undefined;
  const savedRest = workout?.rest;
  useOnChange(`${slotId}|${!!data}`, () => {
    if (!data || !savedRest) return;
    const cd: Countdown = { endAt: savedRest.endAt, totalMs: savedRest.totalMs, pausedLeft: null };
    setRest(cd);
    setRestOver(isFinished(cd, Date.now()));
    setResumed(true); // un repos en cours : la séance continue, même si elle avait été finie avant la fin
  });

  const persistRest = (cd: Countdown | null) => {
    if (slot) void setWorkoutRest(db, slot.id, cd ? { endAt: cd.endAt, totalMs: cd.totalMs } : null).catch(() => {});
  };

  /** S5 : heure de la dernière série validée, et question « valider encore ? » après un double toucher */
  const lastValid = useRef(0);
  const [askDouble, setAskDouble] = useState(false);

  const resting = !!rest && !restOver && !isFinished(rest, now);
  const atRest = resting || restOver;
  // Clavier : le ciel cède juste la place qu'il faut pour que les chiffres et « Valider la série » restent visibles.
  const keyboard = useReanimatedKeyboardAnimation();
  const full = liveSkyHeight(room, insets.top);
  const need = writing ? writingRoom + insets.bottom : ex && !atRest ? setFields(ex, true).length * NUMBER_ROW + LAST_LINE + FOOT + insets.bottom : 0;
  const lowest = LIVE_SKY_MIN + insets.top;
  const still = !!fix; // le clavier de la correction, posée par-dessus, ne fait pas bouger l'écran
  const skyHeight = useDerivedValue(() => Math.min(full, Math.max(lowest, room - need - (still ? 0 : Math.abs(keyboard.height.get())))));
  const lifted = useAnimatedStyle(() => ({ paddingBottom: insets.bottom + (still ? 0 : Math.abs(keyboard.height.get())) }));

  /** Repos arrivé à 0 : compté une fois par fin vue en direct, pour vibrer et effacer le repos de la séance. */
  const [liveEnds, setLiveEnds] = useState(0);
  const reachedEnd = !!rest && !restOver && isFinished(rest, now);
  useOnChange(reachedEnd, () => {
    if (!reachedEnd || !rest) return;
    // Fin vue sous les yeux (écran affiché, appli ouverte) : on revient à la série, comme avant. Fini pendant
    // qu'on était ailleurs (autre écran, arrière-plan, appli fermée) : « Repos terminé » jusqu'au toucher.
    if (restEndSeenLive(rest, now, focused && AppState.currentState === 'active')) {
      // Retex en cours d'écriture : la saisie reste, on revient à la série en la quittant.
      if (writing) {
        setRestOver(true);
        setWriting({ ...writing, restEnded: true });
      } else setRest(null);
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

  const leaveRetex = () => {
    Keyboard.dismiss();
    if (writing?.restEnded) {
      setRest(null);
      setRestOver(false);
    }
    setError('');
    setWriting(null);
  };
  /** Retour, flèche ou « Fermer » : un retex changé demande avant d'être perdu. */
  const closeRetex = () => {
    if (!rewritten) return leaveRetex();
    Keyboard.dismiss();
    setAskLeave(true);
  };
  useEffect(() => {
    if (!writing || !focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeRetex();
      return true;
    });
    return () => sub.remove();
  });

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
  const restSaved = !!savedRest;
  useEffect(() => {
    // Déjà faite (reprise après « Finir maintenant ») : il reste à arrêter un repos, si un exercice vient d'être retiré.
    if (!complete || !slot || (slot.done && !restSaved)) return;
    void (async () => {
      await cancelTimerEnd();
      await finishSession(db, slot);
      await reload();
    })();
  }, [complete, slot, restSaved, db, reload]);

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
  /** Finie avant la fin, et pas reprise : l'écran de fin, avec « Reprendre » le jour même. */
  const early = !!done && workout?.durationSec != null && !resumed && !rest;
  if (!pos || !ex || early || !counts)
    return (
      <Finished
        share={counts && pos ? shareLabel(program.exercises.map((e) => e.sets), counts) : ''}
        sets={done ?? 0}
        onResume={pos && (ended || slot.date === today) ? () => setResumed(true) : undefined}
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
    Keyboard.dismiss();
    setTyping(false);
    setAllNext(false);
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
      if (workout?.durationSec != null) await extendWorkout(db, slot.id, since.current);
      setNoted({ count: done + 1, set: val, exercise: ex.id });
      // Avec le repos, d'un seul coup : sinon il annonce un instant la série qui vient d'être faite.
      const after = counts.map((n, i) => (i === pos.ex ? n + 1 : n));
      setCounts(after);
      setChosen(ex);
      const pause = restAfter(program, counts, pos.ex);
      if (pause > 0) {
        const cd = startCountdown(Date.now(), pause);
        setRest(cd);
        setRestOver(false);
        await setWorkoutRest(db, slot.id, cd);
        schedule(cd, sessionPosition(program, after, ex));
      }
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

  /** Passer à un autre exercice (lot 58b) : celui qu'on laisse reste à finir. Un repos en cours continue, et annonce le nouveau. */
  const goTo = (i: number) => {
    const target = program.exercises[i];
    setChosen(target);
    setListOpen(false);
    setAllNext(false);
    setAskDouble(false);
    setError('');
    scroll.current?.scrollTo({ y: 0, animated: false });
    if (resting && rest) schedule(rest, sessionPosition(program, counts, target));
  };

  /** Série que la correction change ou supprime : la dernière validée, quel que soit son exercice. */
  const fixedEx = lastEx === null ? undefined : program.exercises[lastEx];
  const typeId = fixedEx?.measureTypeId;
  /** Ce qui a été noté pour cette série ; après une validation, ce qui était à l'écran. */
  const lastNoted = notedHere >= 0 ? noted!.set : measures.findLast((m) => m.typeId === typeId);
  const fixedSet = lastEx === null ? 0 : counts[lastEx];
  const openFix = async () => {
    const m = typeId ? await lastNotedSet(db, slot.id, typeId).catch(() => null) : null;
    if (!m || !fixedEx) return setError('La série n’a pas pu être ouverte. Réessaie.');
    setError('');
    setFix({ id: m.id, exercise: fixedEx, set: fixedSet, weighted: !!(m.load || fixedEx.load), value: { value: m.value, load: m.load ?? 0, seconds: m.seconds } });
  };
  /** « Corriger » : la série change, le repos continue. La charge corrigée sert à la suivante, comme si elle avait été validée ainsi. */
  const saveFix = async (v: DoneSet) => {
    if (busy || !fix) return;
    setBusy(true);
    setError('');
    try {
      await correctSet(db, fix.id, v);
      setNoted({ count: done ?? 0, set: v, exercise: fixedEx!.id });
      if (ex.kind === 'reps' && pos.set > 0 && fixedEx === ex) setVal({ ...val, load: startLoad(last, pos.set, v.load || null, ex.load, !!hand) });
      setFix(null);
      await reload();
    } catch {
      setError('La série n’a pas pu être corrigée. Réessaie.');
    } finally {
      setBusy(false);
    }
  };
  const undo = async () => {
    if (busy || !done || !typeId || lastEx === null) return;
    setBusy(true);
    setError('');
    try {
      const back = await undoLastSet(db, slot.id, typeId);
      setFix(null);
      setNoted(null);
      setRest(null);
      setRestOver(false);
      setAskDouble(false);
      lastValid.current = 0; // revalider tout de suite n'est pas un double toucher
      void cancelTimerEnd();
      if (back) restored.current = { value: back.value, load: back.load ?? 0, seconds: back.seconds };
      setChosen(fixedEx!);
      setCounts(counts.map((n, i) => (i === lastEx ? n - 1 : n)));
      // Plus rien de noté dans une séance reprise après « Finir maintenant » : elle redevient prévue.
      if (measures.length === 1 && slot.done) await setSlotDone(db, slot, false);
      await reload();
    } catch {
      setError('La série n’a pas pu être supprimée. Réessaie.');
    } finally {
      setBusy(false);
    }
  };
  /** Le retex d'un exercice, ouvert avec l'ancien texte. */
  const openRetex = (e: Exercise) => {
    const t = data.measureTypes.find((x) => x.id === e.measureTypeId);
    if (!t) return;
    setError('');
    setToast('');
    setWriting({ typeId: t.id, exercise: e.name, start: t.retex ?? '', text: t.retex ?? '' });
  };
  const saveRetex = async () => {
    if (busy || !writing) return;
    setBusy(true);
    setError('');
    try {
      await setRetex(db, writing.typeId, writing.text);
      await reload();
      setToast(cleanRetex(writing.text) ? 'Retex gardé pour la prochaine fois.' : 'Retex effacé.');
      leaveRetex();
    } catch {
      setError('Le retex n’a pas pu être enregistré. Réessaie.');
    } finally {
      setBusy(false);
    }
  };
  /** « Finir maintenant » (lot 58b) : la séance est faite, avec ce qui est noté. */
  const finishNow = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await cancelTimerEnd();
      await finishSession(db, slot);
      setRest(null);
      setRestOver(false);
      setAllNext(false);
      await reload();
      setEnded(true);
      setResumed(false);
    } catch {
      setError('La séance n’a pas pu être finie. Réessaie.');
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

  const left = rest ? remainingSec(rest, now) : 0;
  const pace = ex.kind === 'distance' ? paceSecPerKm(val.seconds, val.value) : null;
  const lastLabel = lastSetLabel(ex, last, pos.set) || (last.length && ex.kind !== 'intervalles' ? 'Pas fait la dernière fois' : '');
  const weighted = !!ex.load || last.some((m) => !!m.load);
  /** Note de la dernière fois : à l'ouverture seulement, avant la première série (lot 48a). */
  const lastNote = done === 0 ? previousNote(data, slot) : '';
  const type = data.measureTypes.find((t) => t.id === ex.measureTypeId);
  const upcoming = openExercisesAfter(program, counts, pos.ex);
  const following = upcoming.length ? program.exercises[upcoming[0]] : null;
  const followingLeft = following && counts[upcoming[0]] ? `, reste ${following.sets - counts[upcoming[0]]}` : '';
  /** « À venir » : replié, un toucher l'ouvre ; ouvert (ou un seul exercice), un toucher sur un exercice y passe. */
  const pickNext = allNext || upcoming.length === 1;
  const next = nextSetText(ex, val.load);
  const setOf = `série ${pos.set + 1} sur ${ex.sets}`;

  const menu: Panel = {
    title: program.name,
    actions: [
      ...(sets && !atRest ? [{ icon: 'crayon' as const, label: 'Corriger la dernière série', spoken: 'Corriger la dernière série', opens: true, onPress: () => void openFix() }] : []),
      // Au repos et sous la scène, le retex a sa ligne. Ici : le premier, y compris pour un dernier exercice, sans repos après lui.
      ...(!atRest && type && !type.retex ? [{ icon: 'crayon' as const, label: 'Écrire un retex', spoken: 'Écrire un retex', opens: true, onPress: () => openRetex(ex) }] : []),
      { icon: 'liste', label: 'Modifier la séance', spoken: 'Modifier la séance', opens: true, onPress: () => openExercises(data, slot, true) },
      ...(done ? [{ icon: 'drapeau' as const, label: 'Finir maintenant', spoken: 'Finir maintenant', onPress: () => void finishNow() }] : []),
      ...(sets
        ? [
            {
              icon: 'croix' as const,
              label: 'Annuler la séance',
              spoken: 'Annuler la séance',
              danger: true,
              ask: {
                note: cancelSessionLabel(sets),
                actions: [
                  { label: 'Garder', spoken: 'Garder la séance' },
                  { label: 'Annuler la séance', spoken: 'Annuler la séance', danger: true, onPress: () => void cancelSession() },
                ],
              },
            },
          ]
        : []),
    ],
  };

  const leavePanel: Panel = {
    title: 'Abandonner les modifications\u00a0?',
    note: 'Ton retex ne sera pas enregistré.',
    actions: [
      { label: 'Abandonner', spoken: 'Abandonner', onPress: leaveRetex },
      { label: 'Continuer', spoken: 'Continuer' },
    ],
  };

  const upcomingRows = <UpcomingRows program={program} counts={counts} ranks={allNext ? upcoming : upcoming.slice(0, 2)} oneLine={!allNext} onPick={pickNext ? goTo : undefined} />;
  const upcomingTitle = <Text style={[styles.line, { color: c.textSecondary }]}>À venir</Text>;

  return (
    <Animated.View onLayout={(e) => setRoom(e.nativeEvent.layout.height)} style={[styles.page, { backgroundColor: c.background }, lifted]}>
      <LiveSky
        height={skyHeight}
        full={full}
        name={program.name}
        pose={atRest ? 'sit' : poseOf(ex.name, type ? exerciseTypeOf(type) : null, ex.kind)}
        share={total ? (done ?? 0) / total : 0}
        rise={atRest ? (rest && !restOver ? countdownProgress(rest, now) : 1) : null}
        sub={atRest ? 'Repos' : `Exercice ${pos.ex + 1} sur ${program.exercises.length}, ${ex.kind === 'intervalles' ? 'intervalles' : setOf}`}
        title={resting ? `Repos : ${left} secondes restantes` : restOver ? 'Repos terminé' : ex.name}
        clock={resting ? formatClock(left) : undefined}
        typing={typing || !!writing}
        onBack={() => (writing ? closeRetex() : router.canGoBack() ? router.back() : router.navigate('/'))}
        onMenu={
          writing
            ? undefined
            : () => {
                Keyboard.dismiss();
                setMenuOpen(true);
              }
        }
      />
      {writing ? (
        <RetexEditor draft={writing} canSave={rewritten && !busy} error={error} onChange={(text) => setWriting((w) => w && { ...w, text })} onSave={() => void saveRetex()} onClose={closeRetex} onHeight={setWritingRoom} />
      ) : (
        <>
        <ScrollView style={styles.flex} contentContainerStyle={[styles.body, typing && styles.close, allNext && atRest && styles.whole]} onContentSizeChange={() => allNext && atRest && scroll.current?.scrollToEnd()} ref={scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {atRest ? (
            <>
              <Text style={[styles.line, styles.soft]}>{`${ex.kind === 'intervalles' ? 'Intervalles' : `Série ${pos.set + 1} sur ${ex.sets}`}, ${inSentence(ex.name)}`}</Text>
              <Text style={[styles.nextSet, { color: c.text }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
                {next.main}
                {next.times ? <Text style={[styles.times, { color: c.textSecondary }]}> × </Text> : null}
                {next.times}
              </Text>
              {lastLabel ? <Text style={[styles.line, { color: c.textSecondary }]}>{lastLabel}</Text> : null}
              {resting && inexact ? (
                <Pressable onPress={() => void requestExactAlarmPermission().then((ok) => setInexact(!ok))} accessibilityRole="button" accessibilityLabel="Autoriser les alarmes pour un bip de fin à l’heure" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <LineIcon name="reveil" size={22} color={c.textSecondary} />
                  <Text style={[styles.rowText, styles.soft]}>Bip à l’heure même en veille : autoriser les alarmes</Text>
                </Pressable>
              ) : null}
              {fixedEx && lastNoted ? (
                <Pressable onPress={() => void openFix()} accessibilityRole="button" accessibilityLabel={`Corriger la série ${fixedSet} de ${fixedEx.name}, ${setLabel(fixedEx, lastNoted)}`} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <LineIcon name="coche" size={22} color={c.textSecondary} />
                  <Text style={[styles.rowText, styles.soft]} numberOfLines={2}>
                    {`Série ${fixedSet}${fixedEx === ex ? '' : `, ${inSentence(fixedEx.name)}`}`}
                  </Text>
                  <Text style={[styles.rowEnd, { color: c.textSecondary }]}>{setLabel(fixedEx, lastNoted)}</Text>
                </Pressable>
              ) : null}
              {fixedEx?.measureTypeId ? (
                <Pressable onPress={() => openRetex(fixedEx)} accessibilityRole="button" accessibilityLabel={`Retex, ${inSentence(fixedEx.name)}`} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <LineIcon name="crayon" size={22} color={c.textSecondary} />
                  <Text style={[styles.rowText, styles.soft]} numberOfLines={2}>
                    {`Retex, ${inSentence(fixedEx.name)}`}
                  </Text>
                </Pressable>
              ) : null}
              {!upcoming.length ? null : pickNext ? (
                <>
                  {allNext ? (
                    <Pressable onPress={() => setAllNext(false)} hitSlop={{ top: 12, bottom: 6 }} accessibilityRole="button" accessibilityState={{ expanded: true }} accessibilityLabel="Réduire les exercices à venir" style={({ pressed }) => pressed && styles.pressed}>
                      {upcomingTitle}
                    </Pressable>
                  ) : (
                    upcomingTitle
                  )}
                  {upcomingRows}
                </>
              ) : (
                <Pressable onPress={() => setAllNext(true)} accessibilityRole="button" accessibilityState={{ expanded: false }} accessibilityLabel="Voir tous les exercices à venir" style={({ pressed }) => pressed && styles.pressed}>
                  {upcomingTitle}
                  {upcomingRows}
                  {/* Le second s'estompe sous un voile noir : son texte, lui, garde sa couleur. */}
                  <View pointerEvents="none" style={styles.veil} />
                </Pressable>
              )}
            </>
          ) : (
            <>
              {typing ? null : (
                <>
                  {type?.retex ? (
                    <Pressable onPress={() => openRetex(ex)} accessibilityRole="button" accessibilityLabel={`Ton retex, pour tout l’exercice : ${type.retex}`} style={({ pressed }) => [styles.row, styles.retex, pressed && styles.pressed]}>
                      <LineIcon name="crayon" size={22} color={c.textSecondary} />
                      <View style={styles.flex}>
                        <Text style={[styles.retexText, { color: c.text }]}>{type.retex}</Text>
                        <Text style={[styles.retexHint, { color: c.textSecondary }]}>Ton retex, pour tout l’exercice</Text>
                      </View>
                    </Pressable>
                  ) : ex.note ? (
                    <View style={styles.row}>
                      <LineIcon name="crayon" size={22} color={c.textSecondary} />
                      <Text style={[styles.rowText, { color: c.text }]} numberOfLines={3}>
                        {ex.note}
                      </Text>
                    </View>
                  ) : null}
                  {lastNote ? (
                    <Text style={[styles.lastNote, { color: c.text }]} numberOfLines={4}>
                      <Text style={{ color: c.textSecondary }}>Note de la dernière fois : </Text>
                      {lastNote}
                    </Text>
                  ) : null}
                </>
              )}
              <View style={typing ? null : styles.middle}>
                {ex.kind === 'intervalles' ? (
                  <>
                    <Text style={[styles.interval, { color: c.text }]}>{formatClock(ex.target)}</Text>
                    <Text style={[styles.under, { color: c.textSecondary }]} numberOfLines={4}>
                      {ex.intervals ? planSummary(ex.intervals) : ''}
                    </Text>
                  </>
                ) : (
                  <>
                    <SetNumbers exercise={ex} weighted={weighted} value={val} onChange={setVal} time={last[pos.set]?.seconds} onTyping={setTyping} />
                    <Text style={[styles.under, { color: c.textSecondary }]} numberOfLines={1}>
                      {[pace ? `Allure ${formatPace(pace)}` : '', lastLabel].filter(Boolean).join('. ')}
                    </Text>
                  </>
                )}
              </View>
              {typing ? null : (
                <Pressable onPress={() => setListOpen(true)} accessibilityRole="button" accessibilityLabel={following ? `Ensuite : ${following.name}${followingLeft}. Changer d’exercice` : 'Dernier exercice. Voir la séance'} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <Text style={[styles.rowText, { color: c.text }]} numberOfLines={1}>
                    <Text style={{ color: c.textSecondary }}>{upcoming.length ? 'Ensuite\u2002' : 'Dernier exercice'}</Text>
                    {following ? following.name + followingLeft : null}
                  </Text>
                  <LineIcon name="droite" size={20} color={c.textSecondary} />
                </Pressable>
              )}
            </>
          )}
        </ScrollView>

        <View style={[styles.foot, typing && styles.footClose]}>
          {allNext && atRest ? <View pointerEvents="none" style={styles.footFade} /> : null}
          <RetexToast text={toast} onDone={setToast} />
          {error && !fix ? (
            <Text style={[styles.under, { color: c.warn }]} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          {resting ? (
            <View style={styles.pair}>
              <RestStep sec={-REST_STEP} onPress={() => changeRest(-REST_STEP)} />
              <BigButton label="Passer" accessibilityLabel="Passer le repos" variant="quiet" onPress={skip} style={styles.flex} />
              <RestStep sec={REST_STEP} onPress={() => changeRest(REST_STEP)} />
            </View>
          ) : restOver ? (
            <BigButton label="Série suivante" accessibilityLabel="Fin du repos : passer à la série suivante" onPress={skip} />
          ) : ex.kind === 'intervalles' ? (
            <BigButton label="Lancer les intervalles" onPress={() => router.push({ pathname: '/intervalles', params: { slot: slot.id, ex: String(pos.ex) } })} />
          ) : askDouble ? (
            <View style={styles.ask}>
              <Text style={[styles.under, { color: c.text }]} accessibilityRole="alert">
                Une série vient d’être validée. Valider aussi celle-ci ?
              </Text>
              <View style={styles.pair}>
                <BigButton label="Annuler" accessibilityLabel="Ne pas valider la série" variant="quiet" onPress={() => setAskDouble(false)} style={styles.flex} />
                <BigButton label="Valider" accessibilityLabel="Valider quand même la série" onPress={() => void validate(true)} disabled={busy} style={styles.flex} />
              </View>
            </View>
          ) : (
            <BigButton label="Valider la série" onPress={() => void validate()} disabled={busy} />
          )}
        </View>
        </>
      )}

      <FixSheet fix={fix} busy={busy} error={error} onClose={() => setFix(null)} onSave={(v) => void saveFix(v)} onDelete={() => void undo()} />
      <ExerciseSwitch visible={listOpen} program={program} counts={counts} current={pos.ex} onPick={goTo} onClose={() => setListOpen(false)} />
      <ActionPanel panel={menuOpen ? menu : null} onClose={() => setMenuOpen(false)} />
      <ActionPanel panel={askLeave ? leavePanel : null} onClose={() => setAskLeave(false)} />
    </Animated.View>
  );
}

/** La séance est faite : repos arrêté, durée enregistrée (celle d'une séance reprise ne change pas), bloc coché. */
async function finishSession(db: ReturnType<typeof useAppData>['db'], slot: Slot) {
  await setWorkoutRest(db, slot.id, null);
  await finishWorkout(db, slot.id, Date.now());
  if (!slot.done) await setSlotDone(db, slot, true);
}

/** « −15 s » et « +15 s », de part et d'autre de « Passer ». */
function RestStep({ sec, onPress }: { sec: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${sec < 0 ? 'Retirer' : 'Ajouter'} ${Math.abs(sec)} secondes de repos`} style={({ pressed }) => [styles.restStep, sec > 0 && styles.restMore, pressed && styles.pressed]}>
      <Text style={[styles.restText, styles.soft]}>{`${sec < 0 ? '−' : '+'}${Math.abs(sec)} s`}</Text>
    </Pressable>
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
  share,
  sets,
  onResume,
  onRpe,
  onNote,
  onKeep,
}: {
  program: Program;
  slot: Slot;
  data: NonNullable<ReturnType<typeof useAppData>['data']>;
  /** « 5 sur 7 » si elle est finie avant la fin (lot 58b), sinon '' */
  share: string;
  /** Séries notées */
  sets: number;
  onResume?: () => void;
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
  /** « Reprendre » : ce qui vient d'être écrit est gardé, l'écran de fin le retrouvera. */
  const resume = async () => {
    if (edited) await onNote(note);
    onResume?.();
  };
  const finish = async () => {
    // Nom tapé sans avoir touché « Garder » : c'est bien pour le garder.
    if (!kept && modelName?.trim() && !(await keep())) return;
    await onNote(note);
    if (router.canGoBack()) router.back();
    else router.navigate('/seances');
  };
  return (
    <Screen title="Séance terminée" subtitle={[program.name, share].filter(Boolean).join(', ')} back="/seances">
      <View style={styles.doneHead}>
        {share ? null : <Text style={[styles.kicker, { color: c.accent }]}>ϟ CHARGÉ À BLOC</Text>}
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
      {onResume ? <Button label="Reprendre" accessibilityLabel="Reprendre la séance" variant="ghost" onPress={() => void resume()} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { flex: 1 },
  top: { fontSize: 14 },
  body: { flexGrow: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: Spacing.four, paddingTop: 6 },
  foot: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', gap: 10, paddingHorizontal: Spacing.four, paddingTop: 10, paddingBottom: 22 },
  // Clavier ouvert : les chiffres et le bouton se serrent.
  close: { paddingTop: 0 },
  // « À venir » au complet : le dernier exercice passe au-dessus du dégradé.
  whole: { paddingBottom: 36 },
  footClose: { paddingTop: 4, paddingBottom: 10 },
  footFade: { position: 'absolute', left: 0, right: 0, top: -36, height: 36, backgroundImage: 'linear-gradient(180deg, rgba(11,11,12,0) 0%, #0B0B0C 100%)' },
  soft: { color: '#D5D1C7' },
  pressed: { opacity: 0.6 },
  line: { fontSize: 15, lineHeight: 20 },
  nextSet: { fontFamily: Display.medium, fontSize: 42, lineHeight: 52, letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  times: { fontFamily: Display.regular, fontSize: 28 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 50 },
  rowText: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 22 },
  retex: { paddingVertical: 4 },
  retexText: { fontSize: 16, lineHeight: 22 },
  retexHint: { fontSize: 14, lineHeight: 19 },
  rowEnd: { flexShrink: 0, fontSize: 16 },
  lastNote: { fontSize: 15, lineHeight: 21, marginTop: 6 },
  middle: { marginVertical: 'auto' },
  under: { fontSize: 15, lineHeight: 20, textAlign: 'center', marginTop: 6 },
  interval: { fontFamily: Display.medium, fontSize: 80, lineHeight: 90, letterSpacing: -2, textAlign: 'center', fontVariant: ['tabular-nums'] },
  veil: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 52, backgroundImage: 'linear-gradient(180deg, rgba(11,11,12,0) 0%, rgba(11,11,12,0.85) 85%)' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  hint: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  kicker: { fontSize: 13, letterSpacing: 1.3, fontWeight: '500' },
  doneHead: { alignItems: 'center', gap: 6, marginTop: Spacing.two },
  doneLine: { fontFamily: Display.medium, fontSize: 20, fontVariant: ['tabular-nums'] },
  noteField: { minHeight: 88, textAlignVertical: 'top' },
  noteHint: { fontSize: 13, marginTop: -Spacing.one },
  keep: { gap: Spacing.two },
  finish: { marginTop: Spacing.four },
  pair: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  restStep: { minWidth: 72, minHeight: 56, justifyContent: 'center' },
  restMore: { alignItems: 'flex-end' },
  restText: { fontSize: 17 },
  ask: { gap: 10 },
  undo: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.two },
  undoText: { fontSize: 14 },
  empty: { fontSize: 18, fontWeight: '600', textAlign: 'center' },
  rpe: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, maxWidth: 320 },
  rpeDot: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  rpeText: { fontFamily: Display.semibold, fontSize: 15 },
});
