import { router, useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Keyboard, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { BigButton } from '@/components/session/focus';
import { LIVE_SKY_MIN, LiveSky, liveSkyHeight } from '@/components/session/live-sky';
import { PhraseEditor, RetexToast } from '@/components/session/retex';
import { Display, MaxContentWidth, Spacing } from '@/constants/theme';
import { keepFreeSession, setWorkoutNote, setWorkoutRpe, WORKOUT_NOTE_MAX } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { formatDuration, isFreeSession, plural, sinceLast, stoppedAt, totalSets, wholeMinutes, type Data, type Program, type Slot } from '@/logic';

/** Champ et « Enregistrer », avant d'être mesurés. */
const WRITING_ROOM = 185;
/** Hauteur du soleil dans le décor : jour levé, ou selon ce qui a été fait. */
const SUN_UP = 204;
const sunAt = (part: number) => Math.round(312 - 70 * part);

/** Les deux textes qui s'écrivent ici, sur le même écran que le retex. */
const TEXTS = {
  note: { label: 'Note de séance', placeholder: 'Bien dormi ? Mal quelque part ?', what: 'la note', max: WORKOUT_NOTE_MAX, lost: 'Ta note ne sera pas enregistrée.', failed: 'La note n’a pas pu être enregistrée. Réessaie.' },
  nom: { label: 'Son nom, pour la retrouver', placeholder: 'Haut du corps', what: 'le nom', max: 60, lost: 'La séance ne sera pas gardée.', failed: 'La séance n’a pas pu être gardée. Réessaie.' },
} as const;

/**
 * Fin de séance (lot 58d). Complète : bras levés, jour levé. Finie avant la fin : assis, le soleil à sa hauteur, « Arrêtée à 1 série sur 20 ».
 * Dessous, ce qui a bougé depuis la dernière fois, le ressenti et la note, facultatifs.
 */
export function SessionEnd({ data, slot, program, share, sets, onResume }: {
  data: Data;
  slot: Slot;
  program: Program;
  /** « 5 sur 7 » si elle est finie avant la fin (lot 58b), sinon '' */
  share: string;
  /** Séries notées */
  sets: number;
  onResume?: () => void;
}) {
  const c = useTheme();
  const { db, reload } = useAppData();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const focused = useIsFocused();
  const [room, setRoom] = useState(height);
  const [writingRoom, setWritingRoom] = useState(WRITING_ROOM);
  const [writing, setWriting] = useState<{ what: keyof typeof TEXTS; start: string; text: string } | null>(null);
  /** Hauteur de la page et de son contenu : petit écran, le bas s'estompe pour dire qu'il y a une suite */
  const [page, setPage] = useState(0);
  const [content, setContent] = useState(0);
  const [askLeave, setAskLeave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const workout = data.workouts.find((w) => w.slotId === slot.id);
  const [felt, setFelt] = useState<number | null>(null);
  const rpe = felt ?? workout?.rpe ?? null;
  const note = workout?.note ?? '';
  const gaps = sinceLast(data, slot);
  const part = Math.min(1, sets / Math.max(1, totalSets(program)));

  // Clavier : le ciel cède juste la place du champ et de « Enregistrer », comme pour le retex.
  const keyboard = useReanimatedKeyboardAnimation();
  const full = liveSkyHeight(room, insets.top);
  const lowest = LIVE_SKY_MIN + insets.top;
  const need = writing ? writingRoom + insets.bottom : 0;
  const skyHeight = useDerivedValue(() => Math.min(full, Math.max(lowest, room - need - Math.abs(keyboard.height.get()))));
  const lifted = useAnimatedStyle(() => ({ paddingBottom: insets.bottom + Math.abs(keyboard.height.get()) }));

  const texts = writing && TEXTS[writing.what];
  const changed = !!writing && writing.text.trim() !== writing.start.trim();
  const open = (what: keyof typeof TEXTS, start: string) => {
    setError('');
    setToast('');
    setWriting({ what, start, text: start });
  };
  const leave = () => {
    Keyboard.dismiss();
    setError('');
    setWriting(null);
  };
  const back = () => (router.canGoBack() ? router.back() : router.navigate('/seances'));
  const close = () => {
    if (!changed) return leave();
    Keyboard.dismiss();
    setAskLeave(true);
  };
  // Retour d'Android : la même chose que la flèche.
  useEffect(() => {
    if (!focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (writing) close();
      else back();
      return true;
    });
    return () => sub.remove();
  });

  const save = async () => {
    if (busy || !writing || !texts) return;
    setBusy(true);
    setError('');
    try {
      if (writing.what === 'note') await setWorkoutNote(db, slot.id, writing.text);
      else await keepFreeSession(db, program.id, writing.text);
      await reload();
      if (writing.what === 'nom') setToast('Gardée. Elle est dans « Mes séances ».');
      leave();
    } catch {
      setError(texts.failed);
    } finally {
      setBusy(false);
    }
  };
  const saveRpe = (n: number) =>
    void setWorkoutRpe(db, slot.id, n)
      .then(reload)
      .catch(() => {
        setFelt(null);
        setError('Le ressenti n’a pas pu être enregistré. Réessaie.');
      });

  const leavePanel: Panel = {
    title: 'Abandonner les modifications\u00a0?',
    note: texts?.lost,
    actions: [
      { label: 'Abandonner', spoken: 'Abandonner', onPress: leave },
      { label: 'Continuer', spoken: 'Continuer' },
    ],
  };

  return (
    <Animated.View onLayout={(e) => setRoom(e.nativeEvent.layout.height)} style={[styles.flex, { backgroundColor: c.background }, lifted]}>
      <LiveSky
        height={skyHeight}
        full={full}
        name="Séance finie"
        pose={share ? 'sit' : 'win'}
        share={part}
        rise={null}
        sun={share ? sunAt(part) : SUN_UP}
        sub={[share ? stoppedAt(sets, totalSets(program)) : '', workout?.durationSec != null ? formatDuration(wholeMinutes(workout.durationSec)!) : '', share ? '' : plural(sets, 'série')].filter(Boolean).join(', ')}
        title={share ? program.name : `${program.name}, faite`}
        typing={!!writing}
        onBack={() => (writing ? close() : back())}
      />
      {writing && texts ? (
        <PhraseEditor
          label={texts.label}
          placeholder={texts.placeholder}
          what={texts.what}
          text={writing.text}
          max={texts.max}
          canSave={changed && !busy && (writing.what === 'note' || !!writing.text.trim())}
          error={error}
          onChange={(text) => setWriting((w) => w && { ...w, text })}
          onSave={() => void save()}
          onClose={close}
          onHeight={setWritingRoom}
        />
      ) : (
        <>
          <ScrollView onLayout={(e) => setPage(e.nativeEvent.layout.height)} onContentSizeChange={(_, h) => setContent(h)} style={styles.flex} contentContainerStyle={[styles.body, content > page + 1 && styles.longer]} showsVerticalScrollIndicator={false}>
            {gaps ? (
              <View>
                <Text style={[styles.small, { color: c.textSecondary }]}>Depuis la dernière fois</Text>
                {gaps.map((g, i) => (
                  <View key={i} style={styles.gap} accessible accessibilityLabel={`${g.name}, ${g.up ? 'mieux' : 'moins bien'}, ${g.text}`}>
                    <View style={g.up ? styles.up : styles.down}>
                      <LineIcon name="retour" size={20} color={g.up ? c.textSecondary : c.miss} />
                    </View>
                    <Text style={[styles.rowText, { color: c.text }]} numberOfLines={2}>
                      {g.name}
                    </Text>
                    <Text style={[styles.gapEnd, { color: g.up ? c.text : c.miss }]}>{g.text}</Text>
                  </View>
                ))}
                {gaps.length ? null : <Text style={[styles.same, { color: c.text }]}>Pareil. Ni mieux, ni moins bien.</Text>}
              </View>
            ) : null}
            <View style={styles.middle}>
              <Effort value={rpe} onChange={setFelt} onDone={saveRpe} />
            </View>
            <View>
              <Row icon="crayon" label={note || 'Note de séance'} end={note ? '' : 'facultatif'} spoken={note ? `Note de séance : ${note}` : 'Écrire une note de séance'} onPress={() => open('note', note)} />
              {isFreeSession(program) ? <Row icon="refaire" label="La garder pour la refaire" onPress={() => open('nom', '')} /> : null}
            </View>
          </ScrollView>
          <View style={styles.foot}>
            {content > page + 1 ? <View pointerEvents="none" style={styles.fade} /> : null}
            <RetexToast text={toast} onDone={setToast} />
            {error ? (
              <Text style={[styles.small, { color: c.warn }]} accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
            <View style={styles.pair}>
              {onResume ? <BigButton label="Reprendre" accessibilityLabel="Reprendre la séance" variant="quiet" onPress={onResume} style={styles.flex} /> : null}
              <BigButton label="Terminer" onPress={back} style={styles.flex} />
            </View>
          </View>
        </>
      )}
      <ActionPanel panel={askLeave ? leavePanel : null} onClose={() => setAskLeave(false)} />
    </Animated.View>
  );
}

function Row({ icon, label, end, spoken, onPress }: { icon: LineIconName; label: string; end?: string; spoken?: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={spoken ?? label} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <LineIcon name={icon} size={22} color={c.textSecondary} />
      <Text style={[styles.rowText, { color: c.text }]} numberOfLines={3}>
        {label}
      </Text>
      {end ? <Text style={[styles.rowEnd, { color: c.textSecondary }]}>{end}</Text> : null}
    </Pressable>
  );
}

const MAX = 10;
const THUMB = 26;

/** Ressenti de 1 à 10, au doigt. Pas touché : « – », un rond vide, et rien n'est noté. */
export function Effort({ value, onChange, onDone }: { value: number | null; onChange: (n: number) => void; onDone: (n: number) => void }) {
  const c = useTheme();
  const [width, setWidth] = useState(0);
  const span = Math.max(1, width - THUMB);
  const under = (x: number) => 1 + Math.round(Math.min(1, Math.max(0, (x - THUMB / 2) / span)) * (MAX - 1));
  const pick = (x: number) => {
    onChange(under(x));
    onDone(under(x));
  };
  // De côté : le rond suit le doigt, noté au relâcher ; de haut en bas : la page défile, sans rien noter.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-6, 6])
    .failOffsetY([-14, 14])
    .onUpdate((e) => onChange(under(e.x)))
    .onEnd((e) => pick(e.x));
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e, ok) => {
      if (ok) pick(e.x);
    });
  const step = (by: number) => {
    const n = value == null ? 5 : Math.min(MAX, Math.max(1, value + by));
    onChange(n);
    onDone(n);
  };
  const at = (((value ?? 5) - 1) / (MAX - 1)) * span;
  return (
    <View>
      <View style={styles.ends}>
        <Text style={[styles.small, { color: c.textSecondary }]}>Ressenti</Text>
        <Text style={[styles.small, { color: c.textSecondary }]}>
          <Text style={[styles.felt, { color: c.text }]}>{value ?? '–'}</Text> sur 10
        </Text>
      </View>
      <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Ressenti de 1 à 10"
          accessibilityValue={{ min: 1, max: MAX, now: value ?? undefined, text: value == null ? 'pas noté' : `${value} sur 10` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
          style={styles.track}>
          <View style={[styles.bar, { backgroundColor: c.faint }]} />
          {value == null ? null : <View style={[styles.bar, styles.filled, { width: at + THUMB / 2, backgroundColor: c.text }]} />}
          <View style={[styles.thumb, { left: at, borderColor: value == null ? c.textSecondary : c.text, backgroundColor: value == null ? c.background : c.text }]} />
        </View>
      </GestureDetector>
      <View style={styles.ends}>
        <Text style={[styles.tiny, { color: c.textSecondary }]}>facile</Text>
        <Text style={[styles.tiny, { color: c.textSecondary }]}>à fond</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { flexGrow: 1, width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: Spacing.four, paddingTop: 6 },
  longer: { paddingBottom: 24 },
  fade: { position: 'absolute', left: 0, right: 0, top: -36, height: 36, backgroundImage: 'linear-gradient(180deg, rgba(11,11,12,0) 0%, #0B0B0C 100%)' },
  small: { fontSize: 15, lineHeight: 20 },
  tiny: { fontSize: 14, lineHeight: 19 },
  gap: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 42 },
  // La flèche « Retour », tournée vers le haut ou vers le bas.
  up: { transform: [{ rotate: '90deg' }] },
  down: { transform: [{ rotate: '-90deg' }] },
  gapEnd: { flexShrink: 0, fontFamily: Display.regular, fontSize: 16, fontVariant: ['tabular-nums'] },
  same: { fontSize: 16, lineHeight: 22, marginVertical: 8 },
  middle: { marginVertical: 'auto', paddingVertical: 10 },
  ends: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  felt: { fontFamily: Display.medium, fontSize: 26, lineHeight: 32, fontVariant: ['tabular-nums'] },
  track: { height: 44, justifyContent: 'center' },
  bar: { height: 2, borderRadius: 1 },
  filled: { position: 'absolute', left: 0 },
  thumb: { position: 'absolute', width: THUMB, height: THUMB, borderRadius: THUMB / 2, borderWidth: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 50, paddingVertical: 4 },
  rowText: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 22 },
  rowEnd: { flexShrink: 0, fontSize: 15 },
  pressed: { opacity: 0.6 },
  foot: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', gap: 10, paddingHorizontal: Spacing.four, paddingTop: 10, paddingBottom: 22 },
  pair: { flexDirection: 'row', gap: 10 },
});
