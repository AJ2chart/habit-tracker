import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BigButton, FocusScreen, useNow } from '@/components/session/focus';
import { Display, Spacing } from '@/constants/theme';
import { saveTimedStep } from '@/db/actions';
import { loadSettings } from '@/db/settings';
import { useAppData } from '@/hooks/use-app-data';
import { useKeepScreenOn } from '@/hooks/use-keep-screen-on';
import { useTheme } from '@/hooks/use-theme';
import {
  BREATH_SEC,
  breathPhase,
  countdownAlarm,
  countdownProgress,
  elapsedMs,
  formatLongClock,
  isFinished,
  isPaused,
  linkedHabit,
  nowHM,
  parseRoutine,
  parseTiles,
  pauseCountdown,
  remainingSec,
  resumeCountdown,
  startCountdown,
  TILE_IDS,
  TILE_NAMES,
  type Countdown,
  type TileSettings,
} from '@/logic';
import { cancelTimerEnd, requestTimerPermission, scheduleTimerEnd } from '@/notifications/timer';

const RING = 280;
const RADIUS = 134;
const DOTS = 72;

const notifyEnd = (cd: Countdown) => {
  const at = countdownAlarm(cd, Date.now());
  if (at) void scheduleTimerEnd(at, 'Méditation terminée', 'Touche « Terminer » pour noter la durée.', 'meditation');
};

/**
 * Minuteur d'une étape de routine qui a une durée (méditation…) : anneau qui se remplit, temps restant,
 * Inspire / Expire (4 s / 4 s), pause, « Terminer ». La durée faite est notée et l'étape cochée.
 */
export default function MeditationScreen() {
  // `tile` + `p` : lancée depuis une tuile « Lancer » de l'onglet Séances (S3), préréglage `p` ; `min` : durée directe.
  // `bloc` (lot 18) : lancée depuis un bloc d'Aujourd'hui, coché à la fin ; `etape` (lot 44a) : étape de la routine du matin, cochée à la fin.
  const { habit: habitId, min: minParam, tile: tileParam, p: presetId, bloc, etape } = useLocalSearchParams<{ habit?: string; min?: string; tile?: string; p?: string; bloc?: string; etape?: string }>();
  const tile = TILE_IDS.find((t) => t === tileParam);
  /** Réglages de la tuile (habitude liée), connus une fois les réglages lus */
  const [tileSettings, setTileSettings] = useState<TileSettings | null>(null);
  const { db, data, today } = useAppData();
  const c = useTheme();
  /** Durée réglée (minutes) ; undefined pendant le chargement, 0 = étape sans minuteur */
  const [minutes, setMinutes] = useState<number | undefined>(undefined);
  const [cd, setCd] = useState<Countdown | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = !!cd && !isPaused(cd);
  const now = useNow(running, 100);
  const finished = !!cd && isFinished(cd, now);
  useKeepScreenOn('meditation', !finished);

  // Démarre dès que la durée est connue (on vient de toucher « Go »).
  useEffect(() => {
    let off = false;
    void loadSettings(db).then((s) => {
      if (off) return;
      const t = tile ? parseTiles(s)[tile] : null;
      setTileSettings(t);
      const min = habitId
        ? (parseRoutine(s).flatMap((x) => (x.kind === 'habit' && x.habitId === habitId ? [x.minutes ?? 0] : []))[0] ?? 0)
        : t
          ? (t.presets.find((x) => x.id === presetId)?.minutes ?? 0)
          : Math.max(0, Math.round(Number(minParam) || 0));
      setMinutes(min);
      if (!min) return;
      const start = startCountdown(Date.now(), min * 60);
      setCd(start);
      void requestTimerPermission().then(() => notifyEnd(start));
    });
    return () => {
      off = true;
      void cancelTimerEnd();
    };
  }, [db, habitId, minParam, tile, presetId]);

  const habit = data?.habits.find((h) => h.id === habitId);
  /** Tuile : l'habitude liée (cochée à la fin), sinon le nom de la tuile pour la pratique enregistrée */
  const tileHabit = tile && data && tileSettings ? linkedHabit(data.habits, tileSettings) : undefined;
  const title = (
    <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
      <Text style={{ color: c.accent }}>ϟ </Text>
      {habit?.name ?? 'Méditation'}
    </Text>
  );

  if (minutes === 0 || (data && habitId && !habit))
    return (
      <FocusScreen title={title}>
        <View style={styles.center}>
          <Text style={[styles.empty, { color: c.text }]}>{tile ? 'Préréglage introuvable.' : habit ? 'Cette étape n’a pas de minuteur.' : 'Étape introuvable.'}</Text>
          <Text style={[styles.hint, { color: c.textSecondary }]}>
            {tile ? 'Il a peut-être été supprimé : choisis-en un autre par un appui long sur la tuile.' : 'Choisis sa durée dans Réglages › Matin, en touchant l’étape.'}
          </Text>
        </View>
        <BigButton label="Retour" variant="ghost" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/'))} />
      </FocusScreen>
    );

  if (!cd) return <FocusScreen title={title}>{null}</FocusScreen>;

  const toggle = () => {
    if (finished) return;
    if (running) {
      setCd(pauseCountdown(cd, Date.now()));
      void cancelTimerEnd();
    } else {
      const next = resumeCountdown(cd, Date.now());
      setCd(next);
      notifyEnd(next);
    }
  };

  const finish = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await cancelTimerEnd();
      const seconds = Math.round(elapsedMs(cd, Date.now()) / 1000);
      if (habit) await saveTimedStep(db, { date: today, time: nowHM(), habitId: habit.id, name: habit.name, seconds });
      // Tuile « Lancer » (S3) : pratique toujours enregistrée ; habitude liée cochée s'il y en a une.
      else if (tile) await saveTimedStep(db, { date: today, time: nowHM(), habitId: tileHabit?.id ?? null, name: tileHabit?.name ?? TILE_NAMES[tile], seconds, slotId: bloc ?? null, routineStep: etape ?? null });
      if (router.canGoBack()) router.back();
      else router.navigate('/');
    } catch {
      setError('La durée n’a pas pu être enregistrée. Réessaie.');
      setBusy(false);
    }
  };

  const progress = countdownProgress(cd, now);
  const elapsed = elapsedMs(cd, now);
  const left = remainingSec(cd, now);
  const status = finished ? 'Terminé' : !running ? 'En pause' : breathPhase(elapsed);
  // Souffle : le disque grandit en 4 s (inspire) puis se resserre en 4 s (expire) ; figé en pause.
  const cycle = (2 * Math.PI * elapsed) / (2 * BREATH_SEC * 1000);
  const scale = finished ? 0.6 : 0.6 + 0.4 * ((1 - Math.cos(cycle)) / 2);

  return (
    <FocusScreen title={title}>
      <View style={styles.center}>
        <View style={styles.ring} accessible accessibilityLabel={`${Math.round(progress * 100)} % du temps écoulé`}>
          {Array.from({ length: DOTS }, (_, i) => {
            const a = (2 * Math.PI * i) / DOTS - Math.PI / 2;
            const lit = i / DOTS < progress;
            const size = lit ? 5 : 3;
            return (
              <View
                key={i}
                style={[
                  styles.dot,
                  {
                    left: RING / 2 + RADIUS * Math.cos(a) - size / 2,
                    top: RING / 2 + RADIUS * Math.sin(a) - size / 2,
                    width: size,
                    height: size,
                    borderRadius: size / 2,
                    backgroundColor: lit ? c.accent : c.faint,
                  },
                ]}
              />
            );
          })}
          <View style={[styles.breath, { backgroundColor: c.accent, transform: [{ scale }] }]} />
          <View style={styles.inner}>
            <Text style={[styles.clock, { color: c.text }]} accessibilityLabel={`${left} secondes restantes`}>
              {formatLongClock(left)}
            </Text>
            <Text style={[styles.hint, { color: c.textSecondary }]} accessibilityLiveRegion="polite">
              {status}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.bottom}>
        {error ? <Text style={[styles.hint, { color: c.warn }]} accessibilityRole="alert">{error}</Text> : null}
        {!finished ? (
          <Pressable
            onPress={toggle}
            accessibilityRole="button"
            accessibilityLabel={running ? 'Mettre en pause' : 'Reprendre'}
            style={({ pressed }) => [styles.play, { backgroundColor: c.text }, pressed && { opacity: 0.7 }]}>
            <Text style={[styles.playGlyph, { color: c.onAccent }]}>{running ? '❚❚' : '▶'}</Text>
          </Pressable>
        ) : null}
        <BigButton label="Terminer" variant={finished ? 'accent' : 'ghost'} onPress={() => void finish()} disabled={busy} style={styles.finish} />
      </View>
    </FocusScreen>
  );
}

const styles = StyleSheet.create({
  title: { fontWeight: '500', fontSize: 20 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.two },
  ring: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute' },
  breath: { position: 'absolute', width: 220, height: 220, borderRadius: 110, opacity: 0.12 },
  inner: { alignItems: 'center', gap: 6 },
  clock: { fontFamily: Display.regular, fontSize: 60, lineHeight: 66, letterSpacing: -1.2, fontVariant: ['tabular-nums'] },
  hint: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  empty: { fontSize: 18, fontWeight: '600', textAlign: 'center' },
  bottom: { alignItems: 'center', gap: Spacing.three },
  play: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center' },
  playGlyph: { fontSize: 26, fontWeight: '700' },
  finish: { alignSelf: 'stretch' },
});
