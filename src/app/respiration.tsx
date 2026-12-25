import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { BigButton, FocusScreen, useNow } from '@/components/session/focus';
import { Spacing } from '@/constants/theme';
import { saveTimedStep } from '@/db/actions';
import { loadSettings } from '@/db/settings';
import { useAppData } from '@/hooks/use-app-data';
import { useKeepScreenOn } from '@/hooks/use-keep-screen-on';
import { useTheme } from '@/hooks/use-theme';
import {
  breathAt,
  breathTotalLabel,
  elapsedMs,
  isFinished,
  isPaused,
  linkedHabit,
  nowHM,
  parseTiles,
  pauseCountdown,
  planTotalSec,
  resumeCountdown,
  startCountdown,
  TILE_IDS,
  TILE_NAMES,
  type Countdown,
  type TileSettings,
} from '@/logic';

/** Diamètre du cercle plein */
const SIZE = 240;
/** Temps pour s'installer avant la première inspiration (sans décompte affiché) */
const LEAD_MS = 3000;

/**
 * Mode Respiration (lot 21) : un préréglage de respiration de la tuile Méditation. Le cercle grossit à
 * l'inspiration, reste plein pendant la rétention, rétrécit à l'expiration ; nom de la phase au centre, un
 * point par seconde de la phase, « Cycle n / N ». Ni son, ni vibration, ni notification ; écran gardé allumé.
 * « Terminer » enregistre la durée faite (comme la méditation) ; la flèche retour n'enregistre rien.
 */
export default function BreathScreen() {
  const { tile: tileParam, p: presetId, bloc, etape } = useLocalSearchParams<{ tile?: string; p?: string; bloc?: string; etape?: string }>();
  const tile = TILE_IDS.find((t) => t === tileParam);
  const { db, data, today } = useAppData();
  const c = useTheme();
  /** Réglages de la tuile ; undefined pendant le chargement */
  const [tileSettings, setTileSettings] = useState<TileSettings | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    void loadSettings(db).then((s) => !off && setTileSettings(tile ? parseTiles(s)[tile] : null));
    return () => {
      off = true;
    };
  }, [db, tile]);
  const preset = tileSettings?.presets.find((x) => x.id === presetId);
  const plan = preset?.plan ?? null;
  const total = plan ? planTotalSec(plan) : 0;
  const tileHabit = tile && data && tileSettings ? linkedHabit(data.habits, tileSettings) : undefined;

  const [cd, setCd] = useState<Countdown | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = !cd || !isPaused(cd);
  const now = useNow(!!plan && running, 50);
  const finished = !!cd && isFinished(cd, now);
  useKeepScreenOn('respiration', !finished);

  // Le préréglage connu : 3 s pour s'installer, puis la première inspiration.
  useEffect(() => {
    if (!total) return;
    const id = setTimeout(() => setCd(startCountdown(Date.now(), total)), LEAD_MS);
    return () => clearTimeout(id);
  }, [total]);

  const title = (
    <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
      <Text style={{ color: c.accent }}>ϟ </Text>
      {tile && preset ? `${TILE_NAMES[tile]} · ${preset.name}` : 'Respiration'}
    </Text>
  );
  const back = () => (router.canGoBack() ? router.back() : router.navigate('/'));

  if (tileSettings !== undefined && !plan)
    return (
      <FocusScreen title={title}>
        <View style={styles.center}>
          <Text style={[styles.empty, { color: c.text }]}>Préréglage introuvable.</Text>
          <Text style={[styles.hint, { color: c.textSecondary }]}>Il a peut-être été supprimé : choisis-en un autre par un appui long sur la tuile.</Text>
        </View>
        <BigButton label="Retour" variant="ghost" onPress={back} />
      </FocusScreen>
    );
  if (!plan) return <FocusScreen title={title}>{null}</FocusScreen>;

  const elapsedSec = cd ? elapsedMs(cd, now) / 1000 : 0;
  const state = cd && !finished ? breathAt(plan, elapsedSec) : null;
  const first = breathAt(plan, 0);
  const scale = state?.scale ?? first?.scale ?? 0.35;
  const paused = !!cd && isPaused(cd);
  const phase = finished ? 'Terminé' : !cd ? 'Installe-toi' : (state?.name ?? '');

  const toggle = () => {
    if (!cd || finished) return;
    setCd(paused ? resumeCountdown(cd, Date.now()) : pauseCountdown(cd, Date.now()));
  };

  const finish = async () => {
    if (busy) return;
    const seconds = cd ? Math.round(elapsedMs(cd, Date.now()) / 1000) : 0;
    if (seconds <= 0) return back();
    setBusy(true);
    setError('');
    try {
      // Pratique toujours enregistrée aujourd'hui (Analyse) ; habitude liée de la tuile cochée s'il y en a une.
      if (tile) await saveTimedStep(db, { date: today, time: nowHM(), habitId: tileHabit?.id ?? null, name: tileHabit?.name ?? TILE_NAMES[tile], seconds, slotId: bloc ?? null, routineStep: etape ?? null });
      back();
    } catch {
      setError('La durée n’a pas pu être enregistrée. Réessaie.');
      setBusy(false);
    }
  };

  const cycleText = state ? `Cycle ${state.cycle} / ${state.cycles}` : first ? `${first.cycles} cycles` : '';

  return (
    <FocusScreen title={title}>
      <View style={styles.center}>
        <View style={styles.stage}>
          <View
            style={[styles.circle, { backgroundColor: c.accent, transform: [{ scale }] }]}
            accessible
            accessibilityLabel={`Cercle de respiration, ${Math.round(scale * 100)} %`}
          />
          <View style={styles.inner}>
            <Text style={[styles.phase, { color: c.text }]} accessibilityLiveRegion="polite">
              {phase}
            </Text>
            {paused ? <Text style={[styles.kicker, { color: c.textSecondary }]}>EN PAUSE</Text> : null}
          </View>
        </View>
        <View style={styles.dots} accessible accessibilityLabel={state ? `Seconde ${state.second} sur ${state.seconds}` : 'Secondes de la phase'}>
          {Array.from({ length: state?.seconds ?? 0 }, (_, i) => (
            <View key={i} style={[styles.dot, { backgroundColor: i < (state?.second ?? 0) ? c.accent : c.faint }]} />
          ))}
        </View>
        <Text style={[styles.hint, { color: c.textSecondary }]}>
          {finished ? `Temps fait : ${breathTotalLabel(elapsedSec)}` : `${cycleText} · ${breathTotalLabel(total)}`}
        </Text>
      </View>

      <View style={styles.bottom}>
        {error ? <Text style={[styles.hint, { color: c.warn }]} accessibilityRole="alert">{error}</Text> : null}
        {cd && !finished ? (
          <Pressable
            onPress={toggle}
            accessibilityRole="button"
            accessibilityLabel={paused ? 'Reprendre' : 'Mettre en pause'}
            style={({ pressed }) => [styles.play, { backgroundColor: c.text }, pressed && { opacity: 0.7 }]}>
            <Text style={[styles.playGlyph, { color: c.onAccent }]}>{paused ? '▶' : '❚❚'}</Text>
          </Pressable>
        ) : null}
        <BigButton label="Terminer" variant={finished ? 'accent' : 'ghost'} onPress={() => void finish()} disabled={busy} style={styles.finish} />
      </View>
    </FocusScreen>
  );
}

const styles = StyleSheet.create({
  title: { fontWeight: '500', fontSize: 20 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.three },
  stage: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  circle: { position: 'absolute', width: SIZE, height: SIZE, borderRadius: SIZE / 2, opacity: 0.22 },
  inner: { alignItems: 'center', gap: 6 },
  phase: { fontSize: 28, fontWeight: '500', textAlign: 'center' },
  kicker: { fontSize: 13, letterSpacing: 1.3, fontWeight: '500' },
  dots: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, minHeight: 8, maxWidth: SIZE },
  dot: { width: 8, height: 8, borderRadius: 4 },
  hint: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  empty: { fontSize: 18, fontWeight: '600', textAlign: 'center' },
  bottom: { alignItems: 'center', gap: Spacing.three },
  play: { width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center' },
  playGlyph: { fontSize: 26, fontWeight: '700' },
  finish: { alignSelf: 'stretch' },
});
