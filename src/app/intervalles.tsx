import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';

import { BigButton, FocusScreen, useNow } from '@/components/session/focus';
import { Display, Spacing } from '@/constants/theme';
import { addMeasure, saveTimedStep, startWorkout } from '@/db/actions';
import { loadSettings } from '@/db/settings';
import { useAppData } from '@/hooks/use-app-data';
import { useKeepScreenOn } from '@/hooks/use-keep-screen-on';
import { useTheme } from '@/hooks/use-theme';
import {
  countdownProgress,
  elapsedMs,
  flattenPlan,
  formatClock,
  formatSeconds,
  intervalChanges,
  intervalSignal,
  upcomingChanges,
  SIGNAL_CHANNELS,
  intervalAt,
  isFinished,
  isPaused,
  nowHM,
  linkedHabit,
  parseMorningSettings,
  parseTiles,
  pauseCountdown,
  presetById,
  resumeCountdown,
  setRemaining,
  startCountdown,
  type Countdown,
  TILE_IDS,
  TILE_NAMES,
  type IntervalPlan,
  type TileSettings,
} from '@/logic';
import { cancelIntervalChanges, hasTimerPermission, requestTimerPermission, scheduleIntervalChanges, signalIntervalNow } from '@/notifications/timer';

const LEAD_SEC = 3;

/**
 * Exécution d'une séquence d'intervalles : décompte de 3 s, grand chrono de l'intervalle en cours, nom du
 * suivant, barre de progression globale ; pause, passer, arrêter. Écran gardé allumé. Signaux (lot 22) :
 * appli ouverte, l'écran déclenche lui-même chaque changement à l'heure exacte (bip ou gong, vibration) ;
 * appli en arrière-plan ou écran verrouillé, notifications programmées d'avance (relayées par la montre),
 * annulées au retour dans l'appli : jamais deux signaux pour un même changement.
 * Ouvert depuis l'écran Séance (`slot` + `ex`) ou une étape de la routine du matin (`habit`).
 */
export default function IntervalsScreen() {
  // `tile` + `p` : lancé depuis une tuile « Lancer » de l'onglet Séances (S3), préréglage `p` ; `preset` : préréglage fourni.
  const {
    slot: slotId,
    ex: exParam,
    habit: habitId,
    preset: presetParam,
    tile: tileParam,
    p: tilePresetId,
    bloc,
  } = useLocalSearchParams<{ slot?: string; ex?: string; habit?: string; preset?: string; tile?: string; p?: string; bloc?: string }>();
  const tile = TILE_IDS.find((t) => t === tileParam);
  const { db, data, today } = useAppData();
  const c = useTheme();

  const slot = data && slotId ? Object.values(data.slots).flat().find((s) => s.id === slotId) : undefined;
  const exercise = slot ? data?.programs.find((p) => p.id === slot.programId)?.exercises[Number(exParam)] : undefined;
  const habit = data && habitId ? data.habits.find((h) => h.id === habitId) : undefined;
  const [morningPlan, setMorningPlan] = useState<IntervalPlan | null | undefined>(habitId ? undefined : null);
  useEffect(() => {
    if (!habitId) return;
    void loadSettings(db).then((s) => setMorningPlan(presetById(parseMorningSettings(s).sequences[habitId])?.plan ?? null));
  }, [db, habitId]);
  /** Tuile : réglages lus (préréglage et habitude liée) ; undefined pendant le chargement */
  const [tileSettings, setTileSettings] = useState<TileSettings | null | undefined>(tile ? undefined : null);
  useEffect(() => {
    if (!tile) return;
    void loadSettings(db).then((s) => setTileSettings(parseTiles(s)[tile]));
  }, [db, tile]);
  const tilePreset = tileSettings?.presets.find((x) => x.id === tilePresetId);
  const tileHabit = tile && data && tileSettings ? linkedHabit(data.habits, tileSettings) : undefined;

  const preset = presetById(presetParam);
  const plan = exercise?.intervals ?? morningPlan ?? tilePreset?.plan ?? preset?.plan ?? null;
  const title = exercise?.name ?? habit?.name ?? (tile && tilePreset ? `${TILE_NAMES[tile]} · ${tilePreset.name}` : undefined) ?? preset?.name ?? 'Intervalles';
  const flat = plan ? flattenPlan(plan) : [];
  const total = flat.reduce((n, i) => n + i.sec, 0);

  /** Fin du décompte de départ (3 s après l'ouverture, ou dès que la séquence est connue si elle arrive après) */
  const [leadEnd] = useState(() => Date.now() + LEAD_SEC * 1000);
  const [cd, setCd] = useState<Countdown | null>(null);
  const [startedMs, setStartedMs] = useState(0);
  const [stoppedMs, setStoppedMs] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = !cd || (!isPaused(cd) && stoppedMs == null);
  const now = useNow(running, 100);
  const finished = stoppedMs != null || (!!cd && isFinished(cd, now));
  useKeepScreenOn('intervalles', !finished);

  // Valeurs à jour pour le démarrage différé (les données rechargées ne relancent pas la séquence).
  const latest = useRef({ flat, plan, total, title });
  /** Vrai juste après le départ : le premier intervalle sonne aussi (début de séance, gong de méditation). */
  const justStarted = useRef(false);
  useEffect(() => {
    latest.current = { flat, plan, total, title };
  });

  // Décompte de 3 s (une vibration par seconde), puis la séquence démarre ; notifications annulées en quittant.
  const ready = !!plan;
  useEffect(() => {
    if (!ready) return;
    void requestTimerPermission();
    const wait = Math.max(0, leadEnd - Date.now());
    const timers = Array.from({ length: Math.ceil(wait / 1000) }, (_, k) => setTimeout(() => Vibration.vibrate(60), wait - (k + 1) * 1000 + 1));
    timers.push(
      setTimeout(() => {
        const l = latest.current;
        if (!l.plan) return;
        const start = startCountdown(Date.now(), l.total);
        setStartedMs(Date.now());
        justStarted.current = true;
        setCd(start);
      }, wait),
    );
    return () => timers.forEach(clearTimeout);
  }, [ready, leadEnd]);
  useEffect(() => () => void cancelIntervalChanges(), []);
  const leadLeft = cd ? 0 : Math.ceil(Math.max(0, leadEnd - now) / 1000);

  const pos = cd ? intervalAt(flat, elapsedMs(cd, now) / 1000) : null;

  // Signaux (lot 22). Relancés à chaque départ, reprise ou « Passer » (heure de fin changée) ; coupés en pause et à l'arrêt.
  const live = cd && !isPaused(cd) && stoppedMs == null ? cd : null;
  useEffect(() => {
    const l = latest.current;
    if (!live || !l.plan) return;
    const sound = l.plan.sound;
    const changes = intervalChanges(l.flat, live.endAt, l.title);
    const withDueNow = justStarted.current;
    justStarted.current = false;
    let timers: ReturnType<typeof setTimeout>[] = [];
    let allowed = false;
    const clearTimers = () => {
      timers.forEach(clearTimeout);
      timers = [];
    };
    const fire = (title: string, body: string) => {
      if (allowed) void signalIntervalNow(title, body, sound);
      else Vibration.vibrate(SIGNAL_CHANNELS[intervalSignal(sound)].vibration);
    };
    // Appli ouverte : l'écran sonne lui-même, à l'heure exacte.
    // `turn` : un passage plus récent (arrière-plan, sortie de l'écran) annule celui-ci.
    let turn = 0;
    const foreground = (due: boolean) => {
      clearTimers();
      const mine = ++turn;
      void cancelIntervalChanges();
      // Autorisation lue d'abord : sinon le signal du départ partirait en simple vibration.
      void hasTimerPermission().then((ok) => {
        if (mine !== turn) return;
        allowed = ok;
        for (const c of upcomingChanges(changes, Date.now(), due)) timers.push(setTimeout(() => fire(c.title, c.body), Math.max(0, c.at - Date.now())));
      });
    };
    // Arrière-plan ou écran verrouillé : notifications programmées pour les changements restants.
    const background = () => {
      clearTimers();
      turn += 1;
      void scheduleIntervalChanges(
        upcomingChanges(changes, Date.now()).map((c) => ({ ...c, at: new Date(c.at) })),
        sound,
      );
    };
    if (AppState.currentState === 'active') foreground(withDueNow);
    else background();
    const sub = AppState.addEventListener('change', (st) => (st === 'active' ? foreground(false) : background()));
    return () => {
      sub.remove();
      turn += 1;
      clearTimers();
      void cancelIntervalChanges();
    };
  }, [live]);

  const header = (
    <Text style={[styles.top, { color: c.textSecondary }]} numberOfLines={1}>
      <Text style={{ color: c.accent }}>ϟ </Text>
      {title}
    </Text>
  );
  const back = () => (router.canGoBack() ? router.back() : router.navigate('/'));

  if (data && morningPlan !== undefined && tileSettings !== undefined && !plan)
    return (
      <FocusScreen title={header}>
        <View style={styles.center}>
          <Text style={[styles.empty, { color: c.text }]}>{tile ? 'Préréglage introuvable.' : 'Pas de séquence d’intervalles ici.'}</Text>
          <Text style={[styles.hint, { color: c.textSecondary }]}>
            {tile
              ? 'Il a peut-être été supprimé : choisis-en un autre par un appui long sur la tuile.'
              : 'Choisis un préréglage dans Réglages (routine du matin) ou dans le modèle de séance.'}
          </Text>
        </View>
        <BigButton label="Retour" variant="ghost" onPress={back} />
      </FocusScreen>
    );
  if (!plan) return <FocusScreen title={header}>{null}</FocusScreen>;

  if (!cd)
    return (
      <FocusScreen title={header}>
        <View style={styles.center}>
          <Text style={[styles.kicker, { color: c.accent }]}>PRÊT ?</Text>
          <Text style={[styles.huge, { color: c.text }]} accessibilityLabel={`Départ dans ${leadLeft} secondes`}>
            {leadLeft}
          </Text>
          <Text style={[styles.hint, { color: c.textSecondary }]}>{`D’abord : ${flat[0]?.name ?? ''}`}</Text>
        </View>
        <BigButton label="Annuler" variant="ghost" onPress={back} />
      </FocusScreen>
    );

  const doneSec = Math.round((stoppedMs ?? elapsedMs(cd, now)) / 1000);

  if (finished) {
    const save = async () => {
      if (busy) return;
      setBusy(true);
      setError('');
      try {
        await cancelIntervalChanges();
        if (slot && exercise?.measureTypeId) {
          await startWorkout(db, slot, startedMs);
          await addMeasure(db, { date: slot.date, typeId: exercise.measureTypeId, value: doneSec, time: nowHM(), slotId: slot.id });
        } else if (habit) await saveTimedStep(db, { date: today, time: nowHM(), habitId: habit.id, name: habit.name, seconds: doneSec });
        // Tuile « Lancer » (S3) : pratique toujours enregistrée ; habitude liée cochée s'il y en a une.
        else if (tile) await saveTimedStep(db, { date: today, time: nowHM(), habitId: tileHabit?.id ?? null, name: tileHabit?.name ?? TILE_NAMES[tile], seconds: doneSec, slotId: bloc ?? null });
        back();
      } catch {
        setError('La durée n’a pas pu être enregistrée. Réessaie.');
        setBusy(false);
      }
    };
    return (
      <FocusScreen title={header}>
        <View style={styles.center}>
          <Text style={[styles.kicker, { color: c.accent }]}>{stoppedMs != null ? 'ARRÊTÉ' : 'ϟ CHARGÉ À BLOC'}</Text>
          <Text style={[styles.done, { color: c.text }]} accessibilityRole="header">
            {stoppedMs != null ? 'Séquence arrêtée' : 'Séquence terminée'}
          </Text>
          <Text style={[styles.hint, { color: c.textSecondary }]}>
            {'Temps fait : '}
            <Text style={[styles.num, { color: c.text }]}>{formatSeconds(doneSec)}</Text>
          </Text>
        </View>
        <View style={styles.bottom}>
          {error ? <Text style={[styles.hint, { color: c.warn }]} accessibilityRole="alert">{error}</Text> : null}
          <BigButton label="Enregistrer" onPress={() => void save()} disabled={busy || doneSec <= 0} />
          <BigButton label="Quitter sans enregistrer" variant="ghost" onPress={back} />
        </View>
      </FocusScreen>
    );
  }

  const cur = pos ? flat[pos.index] : undefined;
  const next = pos ? flat[pos.index + 1] : undefined;
  const left = pos ? Math.ceil(pos.leftSec) : 0;
  const paused = isPaused(cd);

  const toggle = () => {
    const t = Date.now();
    if (paused) {
      setCd(resumeCountdown(cd, t));
    } else setCd(pauseCountdown(cd, t));
  };
  const skip = () => {
    if (!pos) return;
    const t = Date.now();
    setCd(setRemaining(cd, t, next ? (total - next.startSec) * 1000 : 0));
  };
  const stop = () => {
    setStoppedMs(elapsedMs(cd, Date.now()));
  };

  return (
    <FocusScreen title={header}>
      <View style={styles.head}>
        <Text style={[styles.name, { color: c.text }]} numberOfLines={2} adjustsFontSizeToFit accessibilityLiveRegion="polite">
          {cur?.name ?? ''}
        </Text>
        <Text style={[styles.hint, { color: c.textSecondary }]}>
          {cur?.round ? <Text style={styles.num}>{`${cur.round} · `}</Text> : null}
          {`Intervalle ${(pos?.index ?? 0) + 1} sur ${flat.length}`}
        </Text>
      </View>

      <View style={styles.center}>
        <Text style={[styles.huge, { color: left <= LEAD_SEC ? c.accent : c.text }]} accessibilityLabel={`${left} secondes restantes`}>
          {formatClock(left)}
        </Text>
        {paused ? <Text style={[styles.kicker, { color: c.textSecondary }]}>EN PAUSE</Text> : null}
        <View style={[styles.bar, { backgroundColor: c.line }]} accessible accessibilityLabel={`${Math.round(countdownProgress(cd, now) * 100)} % de la séquence`}>
          <View style={[styles.barFill, { width: `${Math.round(countdownProgress(cd, now) * 100)}%`, backgroundColor: c.accent }]} />
        </View>
        <Text style={[styles.next, { color: c.textSecondary }]} numberOfLines={1}>
          {next ? `Ensuite : ${next.name} · ${formatSeconds(next.sec)}` : 'Ensuite : fin'}
        </Text>
      </View>

      <View style={styles.bottom}>
        <View style={styles.controls}>
          <BigButton label="Arrêter" variant="ghost" onPress={stop} style={styles.flex} />
          <Pressable
            onPress={toggle}
            accessibilityRole="button"
            accessibilityLabel={paused ? 'Reprendre' : 'Mettre en pause'}
            style={({ pressed }) => [styles.play, { backgroundColor: c.text }, pressed && { opacity: 0.7 }]}>
            <Text style={[styles.playGlyph, { color: c.onAccent }]}>{paused ? '▶' : '❚❚'}</Text>
          </Pressable>
          <BigButton label="Passer" accessibilityLabel="Passer à l’intervalle suivant" variant="ghost" onPress={skip} style={styles.flex} />
        </View>
      </View>
    </FocusScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { fontSize: 14 },
  num: { fontFamily: Display.medium, fontVariant: ['tabular-nums'] },
  head: { alignItems: 'center', gap: 10, marginTop: Spacing.four },
  name: { fontFamily: Display.bold, fontSize: 40, letterSpacing: -0.8, textAlign: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  kicker: { fontSize: 13, letterSpacing: 1.3, fontWeight: '500' },
  huge: { fontFamily: Display.regular, fontSize: 112, lineHeight: 120, letterSpacing: -3, fontVariant: ['tabular-nums'] },
  done: { fontFamily: Display.bold, fontSize: 32, textAlign: 'center' },
  hint: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  empty: { fontSize: 18, fontWeight: '600', textAlign: 'center' },
  bar: { alignSelf: 'stretch', height: 4, borderRadius: 2, overflow: 'hidden', marginTop: Spacing.two },
  barFill: { height: 4 },
  next: { fontSize: 15, textAlign: 'center' },
  bottom: { gap: Spacing.three },
  controls: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  play: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center' },
  playGlyph: { fontSize: 26, fontWeight: '700' },
});
