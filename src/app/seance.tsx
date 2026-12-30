import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { AppState, BackHandler, Image, Keyboard, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, Vibration, View, type LayoutChangeEvent } from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { LineIcon } from '@/components/line-icon';
import { BigButton, FocusScreen, useNow } from '@/components/session/focus';
import { LIVE_SKY_MIN, LiveSky, liveSkyHeight } from '@/components/session/live-sky';
import { ExerciseSwitch, UpcomingRows } from '@/components/session/exercise-rows';
import { openExercises } from '@/components/session/open-exercises';
import { PhraseEditor, RetexToast, type RetexDraft } from '@/components/session/retex';
import { SessionEnd } from '@/components/session/session-end';
import { FixSheet, NUMBER_ROW, SetNumbers, type Fix } from '@/components/session/set-numbers';
import { Display, MaxContentWidth, Spacing } from '@/constants/theme';
import { addMeasure, correctSet, deleteSessionRecords, extendWorkout, finishWorkout, lastNotedSet, setRetex, setSlotDone, setWorkoutRest, startWorkout, undoLastSet } from '@/db/actions';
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
  exerciseSets,
  exerciseTypeOf,
  formatClock,
  formatPace,
  goalLine,
  inSentence,
  isFinished,
  isWeighted,
  lastNotedExercise,
  lastSetLabel,
  lastSets,
  loadByHand,
  loadOrigin,
  nextSetText,
  nowHM,
  openExercisesAfter,
  paceSecPerKm,
  planSummary,
  poseOf,
  proposedLoad,
  remainingSec,
  restAfter,
  RETEX_MAX,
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
  sumSets,
  totalSets,
  withNextLoads,
  type ChosenExercise,
  type Countdown,
  type DoneSet,
  type Exercise,
  type Measure,
  type Program,
  type ProposedLoad,
  type Slot,
} from '@/logic';
import { hasExactAlarmPermission, requestExactAlarmPermission } from '@/notifications/reminders';
import { cancelTimerEnd, hasTimerPermission, requestTimerPermission, scheduleTimerEnd } from '@/notifications/timer';

const REST_STEP = 15;

/** Sous le ciel, clavier ouvert : la ligne « Dernière fois », puis le bouton et ses marges. */
const LAST_LINE = 34;
const FOOT = 88;
/** Au repos, le ciel garde au moins la place du chrono. */
const CLOCK_SKY = 164;
const BODY_TOP = 6;
/** Air gardé autour des chiffres quand le ciel cède sa place. */
const AIR = 12;
/** Suite du repos : titre « À venir », une ligne d'exercice, ou la ligne seule qui les remplace quand la place manque. */
const NEXT_TITLE = 30;
const NEXT_ROW = 46;
const NEXT_LINE = 44;
/** « À venir » au complet : le dernier exercice passe au-dessus du dégradé. */
const WHOLE_END = 36;
const WHOLE_TOP = 10;
/** Retex : libellé, champ de trois lignes et « Enregistrer », avant d'être mesurés. */
const RETEX_ROOM = 185;

const planned = (ex: Exercise): DoneSet => ({ value: ex.target, load: ex.load ?? 0, seconds: null });

/**
 * Séance en cours (lot 58a) : un ciel d'Aube avec un bonhomme qui fait l'exercice, puis se repose. En série : kilos et
 * répétitions en grand (− / +, ou au clavier en les touchant) et « Valider la série ». En repos : le chrono, le soleil qui
 * monte, la prochaine série, celle qui vient d'être notée (à corriger d'un toucher) et la suite. Chaque série est notée
 * comme mesure du bloc ; la séance réalisée garde sa durée, et l'écran de fin (`SessionEnd`) prend le relais. L'ordre des
 * exercices est libre et la séance peut finir avant la fin (lot 58b) : elle compte alors comme faite, « 5 sur 7 ».
 */
export default function SessionScreen() {
  // `reprendre` : « Reprendre » une séance finie avant la fin, depuis Séances.
  const { slot: slotId, reprendre } = useLocalSearchParams<{ slot?: string; reprendre?: string }>();
  const { db, data, today, reload } = useAppData();
  const c = useTheme();

  const slot: Slot | undefined = data && slotId ? Object.values(data.slots).flat().find((s) => s.id === slotId) : undefined;
  const program: Program | undefined = data && slot ? sessionProgram(data, slot) : undefined;

  /** Séries validées par exercice juste après une validation, avant la relecture des données ; `key` : l'état d'avant */
  const [ahead, setAhead] = useState<{ key: string; counts: number[] } | null>(null);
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
  /** Enregistrement en cours : le menu « ··· » l'attend pour s'ouvrir (lot 64e). Sinon « Finir » et « Annuler » étaient ignorés, et ses lignes bougeaient sous le doigt. */
  const saving = useRef<Promise<void>>(Promise.resolve());
  const save = (job: () => Promise<void>, failure: string) => {
    setBusy(true);
    setError('');
    saving.current = job()
      .catch(() => setError(failure))
      .finally(() => setBusy(false));
    return saving.current;
  };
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

  // Séries validées par exercice, d'après ce qui est noté : la séance reprend là où elle s'était arrêtée, même modifiée en
  // route (« Modifier la séance »). null tant que les données ne sont pas chargées.
  const measures = data && slotId ? slotMeasures(Object.values(data.measures).flat(), slotId) : [];
  const measuresKey = data ? measures.length : -1;
  const countsKey = `${slotId}|${program?.id}|${measuresKey}|${program?.exercises.map((e) => `${e.id}:${e.sets}`).join()}`;
  const counts = !program || !slot ? null : ahead?.key === countsKey ? ahead.counts : setsByExercise(program, measures, slot.id);
  const setCounts = (list: number[]) => setAhead({ key: countsKey, counts: list });
  // Séance finie puis reprise : la durée s'allonge du temps passé depuis la reprise ou la série d'avant.
  const since = useRef(0);
  useEffect(() => {
    since.current = Date.now();
  }, [resumed, measuresKey]);

  const done = counts && sumSets(counts);
  /** Exercice de la dernière série notée : celle qu'on corrige, et là où la séance reprend à l'ouverture. */
  const notedHere = noted && noted.count === done && program ? program.exercises.findIndex((e) => e.id === noted.exercise) : -1;
  const lastEx = notedHere >= 0 ? notedHere : program && slot ? lastNotedExercise(program, measures, slot.id) : null;
  const pos = program && counts ? sessionPosition(program, counts, chosen ?? (lastEx === null ? null : program.exercises[lastEx])) : null;
  const ex = program && pos ? program.exercises[pos.ex] : undefined;
  /** Séries du même exercice à la dernière séance du même nom (lot 20) : charge préremplie et ligne grise. */
  const last = data && slot && ex ? lastSets(data, slot, ex.measureTypeId) : [];
  /** Charge réglée à la main en préparant (lot 57b), qui passe avant la dernière fois ; '' sinon. */
  const hand = data && slot && ex && loadByHand(data, slot, ex, last) ? String(ex.load ?? 0) : '';
  /** Exercice à l'écran et sa charge réglée ; `changed` : la série où elle vient de changer, pendant la séance */
  const [shownHand, setShownHand] = useState({ type: '', hand: '', changed: -1 });
  /**
   * Charge proposée pour la prochaine série (lot 65a), d'après celles déjà notées pour cet exercice ; `corrected` : la
   * dernière, corrigée à l'instant. La série tout juste validée compte sans attendre la relecture des données.
   */
  const propose = (at = shownHand, corrected?: DoneSet): ProposedLoad => {
    if (!program || !counts || !ex || !pos || ex.kind !== 'reps') return { load: 0, from: '' };
    const list: Pick<Measure, 'load'>[] = exerciseSets(program, counts, pos.ex, measures);
    const fresh = corrected ?? (notedHere === pos.ex ? noted!.set : undefined);
    const sets = fresh ? [...list.slice(0, pos.set - 1), fresh] : list;
    return proposedLoad({ last, noted: sets, planned: ex.load, byHand: !!hand, justSet: !!hand && at.changed === pos.set });
  };
  /** « Annuler la série » (lot 26) : réalisé retiré de la base, remis à l'écran au retour sur cette série. */
  const restored = useRef<DoneSet | null>(null);
  // La charge suit l'exercice, pas sa place (lot 65a) : déplacé, remplacé ou ajouté avant, celui à l'écran est relu.
  const twin = program && ex && pos ? program.exercises.slice(0, pos.ex).filter((e) => e.measureTypeId === ex.measureTypeId).length : 0;
  useOnChange(ex && pos ? [slotId, ex.measureTypeId ?? ex.id, twin, ex.kind, ex.target, pos.set, hand].join('|') : '', () => {
    if (!ex || !pos) return;
    // Changée pendant la séance (« Modifier la séance ») : elle passe aussi avant la série d'avant.
    const type = ex.measureTypeId ?? '';
    const changed = shownHand.type === type && shownHand.hand !== hand;
    const at = { type, hand, changed: changed ? pos.set : shownHand.type === type ? shownHand.changed : -1 };
    setShownHand(at);
    if (restored.current) {
      setVal(restored.current);
      restored.current = null;
      return;
    }
    setVal({ ...planned(ex), load: propose(at).load });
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
  /** Hauteurs mesurées : rien ne défile (lot 65b1). La suite du repos se raccourcit, puis le ciel cède la place qui manque. */
  const [heights, setHeights] = useState({ top: 0, middle: 0, end: 0, rest: 0 });
  const measure = (part: keyof typeof heights) => (e: LayoutChangeEvent) => {
    const h = Math.ceil(e.nativeEvent.layout.height);
    if (part !== 'middle' || !typing) setHeights((old) => (old[part] === h ? old : { ...old, [part]: h }));
  };
  const numbers = ex && !atRest ? setFields(ex, true).length * NUMBER_ROW + LAST_LINE : 0;
  // « À venir » déplié : le ciel cède la place, sinon la prochaine série passait à moitié dessous.
  const nextRoom = allNext && program && counts && pos ? WHOLE_TOP + NEXT_TITLE + openExercisesAfter(program, counts, pos.ex).length * NEXT_ROW + WHOLE_END : NEXT_LINE;
  const shown = typing ? 0 : BODY_TOP + (atRest ? heights.rest + nextRoom : heights.top + heights.middle + heights.end + AIR);
  const need = writing ? writingRoom + insets.bottom : Math.max(numbers, shown) + FOOT + insets.bottom;
  const lowest = (atRest && !writing ? CLOCK_SKY : LIVE_SKY_MIN) + insets.top;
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
  /** Flèche et retour d'Android (lot 65b1) : fermer le retex, sinon l'onglet Séances ; la séance et son repos continuent. */
  const back = () => (writing ? closeRetex() : router.dismissTo('/seances'));
  /** L'écran de fin a son propre retour (`SessionEnd`). */
  const running = !!ex && !(!!done && workout?.durationSec != null && !resumed && !rest);
  useEffect(() => {
    if (!focused || !running) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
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
          <Text style={[styles.empty, { color: c.text }]}>{!slot ? 'Bloc introuvable.' : 'Pas d’exercices dans cette séance.'}</Text>
          <Text style={[styles.hint, { color: c.textSecondary }]}>{slot ? 'Touche le bloc dans ta journée pour choisir une séance, ou en créer une.' : 'Il a peut-être été supprimé.'}</Text>
        </View>
        <BigButton label="Retour" variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/'))} />
      </FocusScreen>
    );

  const total = totalSets(program);
  // Finie, ou arrêtée avant la fin et pas reprise : l'écran de fin, avec « Reprendre » le jour même.
  if (!pos || !ex || !running || !counts)
    return (
      <SessionEnd
        key={slot.id}
        data={data}
        slot={slot}
        program={program}
        share={counts && pos ? shareLabel(program.exercises.map((e) => e.sets), counts) : ''}
        sets={done ?? 0}
        onResume={pos && (ended || slot.date === today) ? () => setResumed(true) : undefined}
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
    await save(async () => {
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
    }, 'La série n’a pas pu être enregistrée. Réessaie.');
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
    setFix({ id: m.id, exercise: fixedEx, set: fixedSet, weighted: isWeighted(lastSets(data, slot, typeId), m.load || fixedEx.load), value: { value: m.value, load: m.load ?? 0, seconds: m.seconds } });
  };
  /** « Corriger » : la série change, le repos continue. La charge corrigée sert à la suivante, comme si elle avait été validée ainsi. */
  const saveFix = async (v: DoneSet) => {
    if (busy || !fix) return;
    await save(async () => {
      await correctSet(db, fix.id, v);
      setNoted({ count: done ?? 0, set: v, exercise: fixedEx!.id });
      if (ex.kind === 'reps' && fixedEx === ex) setVal({ ...val, load: propose(shownHand, v).load });
      setFix(null);
      await reload();
    }, 'La série n’a pas pu être corrigée. Réessaie.');
  };
  const undo = async () => {
    if (busy || !done || !typeId || lastEx === null) return;
    await save(async () => {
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
    }, 'La série n’a pas pu être supprimée. Réessaie.');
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
    await save(async () => {
      await setRetex(db, writing.typeId, writing.text);
      await reload();
      setToast(cleanRetex(writing.text) ? 'Retex gardé pour la prochaine fois.' : 'Retex effacé.');
      leaveRetex();
    }, 'Le retex n’a pas pu être enregistré. Réessaie.');
  };
  /** « Finir maintenant » (lot 58b) : la séance est faite, avec ce qui est noté. */
  const finishNow = async () => {
    if (busy) return;
    await save(async () => {
      await cancelTimerEnd();
      await finishSession(db, slot);
      setRest(null);
      setRestOver(false);
      setAllNext(false);
      await reload();
      setEnded(true);
      setResumed(false);
    }, 'La séance n’a pas pu être finie. Réessaie.');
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
  /** La même ligne, avec l'objectif de l'exercice (lot 62b). L'allure prend déjà toute la place : seule l'étoile la remplace. */
  const goal = goalLine(data, ex, val, lastLabel, today);
  const reached = goal.reached ? (
    <View style={styles.reached}>
      <Image source={require('@/assets/images/ciel/etoile-eclat.png')} tintColor={c.accent} style={styles.star} />
      <Text style={[styles.line, { color: c.text }]}>{goal.text}</Text>
    </View>
  ) : null;
  /** D'où vient la charge affichée, tant qu'elle est celle proposée et qu'elle n'est pas celle de la dernière fois (lot 65a). */
  const proposed = propose();
  const origin = val.load === proposed.load ? loadOrigin(proposed) : '';
  /** Les exercices tels que la séance les proposera, pour « À venir » et « Tu fais quoi ? » */
  const coming = withNextLoads(data, slot, program);
  const weighted = isWeighted(last, ex.load);
  const type = data.measureTypes.find((t) => t.id === ex.measureTypeId);
  const upcoming = openExercisesAfter(program, counts, pos.ex);
  const following = upcoming.length ? program.exercises[upcoming[0]] : null;
  const followingLeft = following && counts[upcoming[0]] ? `, reste ${following.sets - counts[upcoming[0]]}` : '';
  /** « À venir » : replié, un toucher l'ouvre ; ouvert (ou un seul exercice), un toucher sur un exercice y passe. */
  const pickNext = allNext || upcoming.length === 1;
  const next = nextSetText(ex, val.load);
  /** Exercices à venir que le repos montre sans défiler ; 0 : une seule ligne. */
  const spare = room - full - FOOT - insets.bottom - BODY_TOP - heights.rest - NEXT_TITLE;
  const fits = allNext ? upcoming.length : Math.max(0, Math.min(2, upcoming.length, Math.floor(spare / NEXT_ROW)));
  const setOf = `série ${pos.set + 1} sur ${ex.sets}`;

  const menu: Panel = {
    title: program.name,
    actions: [
      ...(sets && !atRest ? [{ icon: 'crayon' as const, label: 'Corriger la dernière série', spoken: 'Corriger la dernière série', opens: true, onPress: () => void openFix() }] : []),
      { icon: 'liste', label: 'Modifier la séance', spoken: 'Modifier la séance', opens: true, onPress: () => openExercises(slot, true) },
      ...(done ? [{ icon: 'drapeau' as const, label: 'Finir maintenant', spoken: 'Finir maintenant', onPress: () => void finishNow() }] : []),
      ...(sets
        ? [
            {
              icon: 'croix' as const,
              label: 'Annuler la séance',
              spoken: 'Annuler la séance',
              danger: true,
              ask: {
                title: 'Annuler la séance\u00a0?',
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

  const upcomingRows = <UpcomingRows program={coming} counts={counts} ranks={upcoming.slice(0, fits)} oneLine={!allNext} onPick={pickNext ? goTo : undefined} />;
  const upcomingTitle = <Text style={[styles.line, styles.nextTitle, allNext && styles.wholeTitle, { color: c.textSecondary }]}>À venir</Text>;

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
        onBack={back}
        onMenu={
          writing
            ? undefined
            : () => {
                Keyboard.dismiss();
                void saving.current.then(() => setMenuOpen(true));
              }
        }
      />
      {writing ? (
        <PhraseEditor label={`Retex, ${inSentence(writing.exercise)}`} placeholder="Une phrase pour la prochaine fois" what="le retex" text={writing.text} max={RETEX_MAX} canSave={rewritten && !busy} error={error} onChange={(text) => setWriting((w) => w && { ...w, text })} onSave={() => void saveRetex()} onClose={closeRetex} onHeight={setWritingRoom} />
      ) : (
        <>
        <ScrollView style={styles.flex} contentContainerStyle={[styles.body, typing && styles.close, allNext && atRest && styles.whole]} ref={scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {atRest ? (
            <>
              <View onLayout={measure('rest')}>
              <Text style={[styles.line, styles.soft]}>{`${ex.kind === 'intervalles' ? 'Intervalles' : `Série ${pos.set + 1} sur ${ex.sets}`}, ${inSentence(ex.name)}`}</Text>
              <Text style={[styles.nextSet, { color: c.text }]} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.2}>
                {next.main}
                {next.times ? <Text style={[styles.times, { color: c.textSecondary }]}> × </Text> : null}
                {next.times}
              </Text>
              {reached ?? (goal.text ? <Text style={[styles.line, { color: c.textSecondary }]}>{goal.text}</Text> : null)}
              {/* « À venir » déplié : la prochaine série et la liste, le reste revient en repliant. */}
              {resting && inexact && !allNext ? (
                <Pressable onPress={() => void requestExactAlarmPermission().then((ok) => setInexact(!ok))} accessibilityRole="button" accessibilityLabel="Autoriser les alarmes pour un bip de fin à l’heure" style={({ pressed }) => [styles.row, styles.alarm, pressed && styles.pressed]}>
                  <LineIcon name="reveil" size={22} color={c.textSecondary} />
                  <Text style={[styles.rowText, styles.soft]}>Bip à l’heure même en veille : autoriser les alarmes</Text>
                </Pressable>
              ) : null}
              {fixedEx && lastNoted && !allNext ? (
                <Pressable onPress={() => void openFix()} accessibilityRole="button" accessibilityLabel={`Corriger la série ${fixedSet} de ${fixedEx.name}, ${setLabel(fixedEx, lastNoted)}`} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <LineIcon name="coche" size={22} color={c.textSecondary} />
                  <Text style={[styles.rowText, styles.soft]} numberOfLines={2}>
                    {`Série ${fixedSet}${fixedEx === ex ? '' : `, ${inSentence(fixedEx.name)}`}`}
                  </Text>
                  <Text style={[styles.rowEnd, { color: c.textSecondary }]}>{setLabel(fixedEx, lastNoted)}</Text>
                </Pressable>
              ) : null}
              {fixedEx?.measureTypeId && !allNext ? (
                <Pressable onPress={() => openRetex(fixedEx)} accessibilityRole="button" accessibilityLabel={`Retex, ${inSentence(fixedEx.name)}`} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                  <LineIcon name="crayon" size={22} color={c.textSecondary} />
                  <Text style={[styles.rowText, styles.soft]} numberOfLines={2}>
                    {`Retex, ${inSentence(fixedEx.name)}`}
                  </Text>
                </Pressable>
              ) : null}
              </View>
              {!upcoming.length ? null : !fits ? (
                <Pressable onPress={() => setAllNext(true)} accessibilityRole="button" accessibilityState={{ expanded: false }} accessibilityLabel="Voir tous les exercices à venir" style={({ pressed }) => [styles.nextLine, pressed && styles.pressed]}>
                  <Text style={[styles.rowText, { color: c.text }]} numberOfLines={1}>
                    <Text style={{ color: c.textSecondary }}>{'À venir\u2002'}</Text>
                    {following?.name}
                  </Text>
                  <LineIcon name="droite" size={20} color={c.textSecondary} />
                </Pressable>
              ) : pickNext ? (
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
                  {fits > 1 ? <View pointerEvents="none" style={styles.veil} /> : null}
                </Pressable>
              )}
            </>
          ) : (
            <>
              {typing ? null : (
                <View onLayout={measure('top')}>
                  <RetexLine retex={type?.retex ?? ''} note={ex.note ?? ''} onPress={type ? () => openRetex(ex) : undefined} />
                </View>
              )}
              <View onLayout={measure('middle')} style={typing ? null : styles.middle}>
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
                    {origin && !typing ? (
                      <Text style={[styles.under, styles.origin, { color: c.text }]} numberOfLines={1}>
                        {origin}
                      </Text>
                    ) : null}
                    {reached ? (
                      <View style={styles.reachedSet}>{reached}</View>
                    ) : (
                      <Text style={[styles.under, { color: c.textSecondary }]} numberOfLines={1}>
                        {pace ? [`Allure ${formatPace(pace)}`, lastLabel].filter(Boolean).join('. ') : goal.text}
                      </Text>
                    )}
                  </>
                )}
              </View>
              {typing ? null : (
                <Pressable onPress={() => setListOpen(true)} onLayout={measure('end')} accessibilityRole="button" accessibilityLabel={following ? `Ensuite : ${following.name}${followingLeft}. Changer d’exercice` : 'Dernier exercice. Voir la séance'} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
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
      <ExerciseSwitch visible={listOpen} program={coming} counts={counts} current={pos.ex} onPick={goTo} onClose={() => setListOpen(false)} />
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

/**
 * Sous un exercice (lot 65b1) : son retex, qui le suit d'une séance à l'autre ; sinon sa consigne, écrite en préparant ;
 * sinon « Ajouter un retex ». Toucher l'écrit.
 */
function RetexLine({ retex, note, onPress }: { retex: string; note: string; onPress?: () => void }) {
  const c = useTheme();
  if (!retex && !note && !onPress) return null;
  const main = retex || note;
  const hint = retex ? 'Ton retex, pour tout l’exercice' : note && onPress ? 'Ajouter un retex' : '';
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={retex ? `${hint} : ${retex}` : onPress ? 'Ajouter un retex' : note} style={({ pressed }) => [styles.row, main ? styles.retex : null, pressed && styles.pressed]}>
      <LineIcon name="crayon" size={22} color={c.textSecondary} />
      <View style={styles.flex}>
        <Text style={[styles.retexText, { color: main ? c.text : c.textSecondary }]} numberOfLines={retex ? undefined : 3}>
          {main || 'Ajouter un retex'}
        </Text>
        {hint ? <Text style={[styles.retexHint, { color: c.textSecondary }]}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

/** « −15 s » et « +15 s », de part et d'autre de « Passer ». */
function RestStep({ sec, onPress }: { sec: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${sec < 0 ? 'Retirer' : 'Ajouter'} ${Math.abs(sec)} secondes de repos`} style={({ pressed }) => [styles.restStep, sec > 0 && styles.restMore, pressed && styles.pressed]}>
      <Text style={[styles.restText, styles.soft]}>{`${sec < 0 ? '−' : '+'}${Math.abs(sec)} s`}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { flex: 1 },
  top: { fontSize: 14 },
  body: { flexGrow: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: Spacing.four, paddingTop: BODY_TOP },
  foot: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', gap: 10, paddingHorizontal: Spacing.four, paddingTop: 10, paddingBottom: 22 },
  // Clavier ouvert : les chiffres et le bouton se serrent.
  close: { paddingTop: 0 },
  whole: { paddingBottom: WHOLE_END },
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
  alarm: { marginTop: 8 },
  nextTitle: { marginTop: NEXT_TITLE - 20 },
  wholeTitle: { marginTop: NEXT_TITLE - 20 + WHOLE_TOP },
  nextLine: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: NEXT_LINE },
  middle: { marginVertical: 'auto' },
  reached: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  reachedSet: { alignItems: 'center', marginTop: 6 },
  star: { width: 18, height: 18 },
  under: { fontSize: 15, lineHeight: 20, textAlign: 'center', marginTop: 6 },
  origin: { marginBottom: -4 },
  interval: { fontFamily: Display.medium, fontSize: 80, lineHeight: 90, letterSpacing: -2, textAlign: 'center', fontVariant: ['tabular-nums'] },
  veil: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 52, backgroundImage: 'linear-gradient(180deg, rgba(11,11,12,0) 0%, rgba(11,11,12,0.85) 85%)' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  hint: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  pair: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  restStep: { minWidth: 72, minHeight: 56, justifyContent: 'center' },
  restMore: { alignItems: 'flex-end' },
  restText: { fontSize: 17 },
  ask: { gap: 10 },
  empty: { fontSize: 18, fontWeight: '600', textAlign: 'center' },
});
