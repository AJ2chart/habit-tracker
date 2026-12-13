import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SessionSheet } from '@/components/session/session-sheet';
import { Button, Card, Muted, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { ensureOccurrences, updateSlotBlock } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useBlockEditor } from '@/hooks/use-block-editor';
import { useTheme } from '@/hooks/use-theme';
import {
  blockMinutes,
  doneExercises,
  exerciseSummary,
  formatDuration,
  formatSeconds,
  fromKey,
  opensSession,
  sessionDone,
  sessionMeta,
  sessionProgram,
  sessionWeek,
  sessionWeekCount,
  setsDoneForSlot,
  slotNote,
  type Data,
  type SessionDay,
  type Slot,
} from '@/logic';

const LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const STATE_SPOKEN = { faite: 'séance faite', prevue: 'séance prévue', manquee: 'séance manquée', repos: 'repos' } as const;
/** « LUN. 8 » */
const dayTag = (k: string) => fromKey(k).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }).toUpperCase();
const longDay = (k: string) => fromKey(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

/** Tuiles « Lancer » : réglage actuel (les préréglages au choix arrivent en S3). */
const TILES: { label: string; hint: string; href: Href }[] = [
  { label: 'Stretching', hint: '6 min', href: { pathname: '/intervalles', params: { preset: 'stretching' } } },
  { label: 'Méditation', hint: '10 min', href: { pathname: '/meditation', params: { min: '10' } } },
  { label: 'Fractionné', hint: '30/30', href: { pathname: '/intervalles', params: { preset: 'hiit-30-30' } } },
];

/**
 * Onglet Séances (chantier Séances, S1) : compteur de la semaine, pastilles des 7 jours (toucher = la carte
 * de ce jour), carte du jour choisi (Commencer, détail fait, prévu, manquée ou repos), tuiles « Lancer ».
 */
export default function SessionsScreen() {
  const c = useTheme();
  const { db, data, today, reload } = useAppData();
  const { setEditor, sheet: blockSheet } = useBlockEditor();
  const [picked, setPicked] = useState<string | null>(null);
  /** Fiche « Voir la séance » ouverte */
  const [sheetId, setSheetId] = useState<string | null>(null);

  if (!data) return <Screen title="Séances" subtitle="Chargement…" />;

  const day = picked ?? today;
  const week = sessionWeek(data, day, today);
  const { done, planned } = sessionWeekCount(data, week);
  const selected = week.find((d) => d.day === day)!;
  const sheetSlot = sheetId ? (selected.sessions.find((s) => s.id === sheetId) ?? null) : null;

  /** Une répétition pas encore créée (id « v… ») est créée en base avant d'être ouverte ou déplacée. */
  const realId = async (s: Slot) => {
    if (!s.id.startsWith('v')) return s.id;
    await ensureOccurrences(db, data, s.date);
    const row = await db.getFirstAsync<{ id: string }>('SELECT id FROM slots WHERE rule_id = ? AND date = ?', s.ruleId, s.date);
    await reload();
    return row?.id ?? s.id;
  };
  const start = async (s: Slot) => router.navigate({ pathname: '/seance', params: { slot: await realId(s) } });
  const doNow = async (s: Slot) => {
    const id = await realId(s);
    await updateSlotBlock(db, id, { date: today });
    await reload();
    setPicked(today);
    router.navigate({ pathname: '/seance', params: { slot: id } });
  };
  const move = async (s: Slot) => setEditor({ mode: 'edit', slot: { ...s, id: await realId(s) } });
  const planNew = () => {
    const sport = data.categories.find((x) => !x.archived && x.name.trim().toLowerCase() === 'sport');
    setEditor({ mode: 'new', day, prefill: { kind: 'seance', categoryId: sport?.id ?? null } });
  };

  return (
    <Screen title="Séances" subtitle={planned ? `${done} / ${planned} cette semaine` : 'Aucune séance prévue cette semaine'}>
      <Pills week={week} day={day} today={today} onPick={setPicked} />

      {selected.sessions.length ? (
        selected.sessions.map((s) => (
          <SessionCard
            key={s.id}
            data={data}
            slot={s}
            today={today}
            onStart={() => void start(s)}
            onView={() => setSheetId(s.id)}
            onDoNow={() => void doNow(s)}
            onMove={() => void move(s)}
          />
        ))
      ) : (
        <Card>
          <Text style={[styles.kicker, { color: c.textSecondary }]}>{day === today ? "AUJOURD'HUI" : dayTag(day)}</Text>
          <Text style={[styles.title, { color: c.text }]}>Repos</Text>
          <Muted>Aucune séance ce jour-là</Muted>
          <Button label="+ Planifier une séance" variant="ghost" onPress={planNew} style={styles.action} />
        </Card>
      )}

      <Text style={[styles.section, { color: c.textSecondary }]}>LANCER</Text>
      <View style={styles.tiles}>
        {TILES.map((t) => (
          <Pressable
            key={t.label}
            accessibilityRole="button"
            accessibilityLabel={`Lancer ${t.label}, ${t.hint}`}
            onPress={() => router.push(t.href)}
            style={({ pressed }) => [styles.tile, { borderColor: c.cardBorder, backgroundColor: c.backgroundElement }, pressed && styles.pressed]}>
            <Text style={[styles.tileLabel, { color: c.text }]} numberOfLines={1}>
              {t.label}
            </Text>
            <Text style={[styles.tileHint, { color: c.textSecondary }]}>{t.hint}</Text>
          </Pressable>
        ))}
      </View>

      {blockSheet}
      <SessionSheet
        slot={sheetSlot}
        data={data}
        onClose={() => setSheetId(null)}
        onStart={() => {
          if (!sheetSlot) return;
          setSheetId(null);
          void start(sheetSlot);
        }}
        onEditExercises={() => {
          if (!sheetSlot) return;
          const s = sheetSlot;
          setSheetId(null);
          void realId(s).then((id) => router.push({ pathname: '/modele', params: { slot: id } }));
        }}
        onEditBlock={() => {
          if (!sheetSlot) return;
          const s = sheetSlot;
          setSheetId(null);
          // Laisse la fiche se fermer avant d'ouvrir l'éditeur (deux fenêtres à la suite).
          setTimeout(() => void move(s), 350);
        }}
      />
    </Screen>
  );
}

/** Rangée des 7 jours : plein jaune = faite, pointillés = prévue, cercle rouge fin = manquée, gris = repos ; contour jaune = aujourd'hui. */
function Pills({ week, day, today, onPick }: { week: SessionDay[]; day: string; today: string; onPick: (d: string) => void }) {
  const c = useTheme();
  return (
    <View style={styles.pills}>
      {week.map((d, i) => {
        const isSel = d.day === day;
        const isToday = d.day === today;
        const look =
          d.state === 'faite'
            ? { backgroundColor: c.accent, borderColor: c.accent }
            : d.state === 'prevue'
              ? { borderColor: c.textSecondary, borderStyle: 'dashed' as const }
              : d.state === 'manquee'
                ? { borderColor: c.warn }
                : { backgroundColor: c.backgroundElement, borderColor: c.backgroundElement };
        return (
          <Pressable
            key={d.day}
            accessibilityRole="button"
            accessibilityState={{ selected: isSel }}
            accessibilityLabel={`${longDay(d.day)}${isToday ? ", aujourd'hui" : ''} : ${STATE_SPOKEN[d.state]}`}
            onPress={() => onPick(d.day)}
            hitSlop={4}
            style={styles.pillCol}>
            <View style={[styles.pill, look, isToday && d.state !== 'faite' && { borderColor: c.accent, borderWidth: 2 }]}>
              <Text style={[styles.pillText, { color: d.state === 'faite' ? c.onAccent : d.state === 'repos' ? c.textSecondary : c.text }]}>{LETTERS[i]}</Text>
            </View>
            <View style={[styles.pillMark, isSel && { backgroundColor: c.text }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** Carte d'une séance du jour choisi. */
function SessionCard({
  data,
  slot,
  today,
  onStart,
  onView,
  onDoNow,
  onMove,
}: {
  data: Data;
  slot: Slot;
  today: string;
  onStart: () => void;
  onView: () => void;
  onDoNow: () => void;
  onMove: () => void;
}) {
  const c = useTheme();
  const isDone = sessionDone(data, slot);
  const isToday = slot.date === today;
  const missed = !isDone && slot.date < today;
  const program = sessionProgram(data, slot);
  const workout = data.workouts.find((w) => w.slotId === slot.id);
  const note = slotNote(data, slot);

  const kicker = [isToday ? "AUJOURD'HUI" : dayTag(slot.date), slot.untimed || !slot.start ? '' : slot.start, isDone ? 'FAITE' : ''].filter(Boolean).join(' · ');
  const length = isDone
    ? [workout?.durationSec ? formatSeconds(workout.durationSec) : '', workout?.rpe ? `ressenti ${workout.rpe}/10` : ''].filter(Boolean).join(' · ')
    : slot.untimed || !slot.start || !slot.end
      ? ''
      : formatDuration(blockMinutes(slot.start, slot.end));
  /** Faite : ce qui a été fait ; à venir ou manquée (autre jour) : ce qui est prévu. Aujourd'hui pas faite : le résumé suffit. */
  const lines = isDone
    ? doneExercises(data, slot)
    : !isToday && program
      ? program.exercises.map((e) => ({ name: e.name, summary: exerciseSummary(e) }))
      : [];
  const started = !!program && setsDoneForSlot(program, data.measures[slot.date] ?? [], slot.id) > 0;

  return (
    <Card>
      <View style={styles.kickerRow}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>{kicker}</Text>
        {missed ? <Text style={[styles.kicker, { color: c.warn }]}>MANQUÉE</Text> : null}
      </View>
      <Text style={[styles.title, { color: c.text }]} numberOfLines={2}>
        {slot.title}
      </Text>
      {length ? <Text style={[styles.length, { color: c.text }]}>{length}</Text> : null}
      {!isDone && program ? <Muted>{sessionMeta(data, slot)}</Muted> : null}
      {lines.length ? (
        <View style={styles.lines}>
          {lines.map((l, i) => (
            <View key={i} style={[styles.line, { borderTopColor: c.line }]}>
              <Text style={[styles.lineName, { color: c.text }]} numberOfLines={2}>
                {l.name}
              </Text>
              <Text style={[styles.lineValue, { color: c.textSecondary }]} numberOfLines={2}>
                {l.summary}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {note ? <Muted style={styles.note}>{note}</Muted> : null}

      {isToday && !isDone && opensSession(slot) ? (
        <Button label={started ? 'Reprendre' : 'Commencer'} onPress={onStart} style={styles.action} />
      ) : missed ? (
        <View style={styles.actionsRow}>
          <Button label="Faire maintenant" variant="ghost" onPress={onDoNow} />
          <Button label="Déplacer" variant="ghost" onPress={onMove} />
        </View>
      ) : !isDone && opensSession(slot) ? (
        <Button label="Voir la séance" variant="ghost" onPress={onView} style={styles.action} />
      ) : !opensSession(slot) ? (
        <Button label="Modifier le bloc" variant="ghost" onPress={onMove} style={styles.action} />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  pills: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: Spacing.three },
  pillCol: { alignItems: 'center', gap: 6, minWidth: 40 },
  pill: { width: 38, height: 38, borderRadius: 19, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontSize: 14, fontWeight: '600' },
  pillMark: { width: 5, height: 5, borderRadius: 3 },
  kickerRow: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  kicker: { fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  title: { fontSize: 24, fontWeight: '700', marginTop: 4 },
  length: { fontSize: 16, fontWeight: '600', marginTop: 2 },
  lines: { marginTop: Spacing.two },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.three, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth },
  lineName: { fontSize: 15, flexShrink: 1 },
  lineValue: { fontSize: 15, flexShrink: 1, textAlign: 'right' },
  note: { marginTop: Spacing.two, fontStyle: 'italic' },
  action: { marginTop: Spacing.three },
  actionsRow: { gap: Spacing.two, marginTop: Spacing.three },
  section: { fontSize: 12, fontWeight: '700', letterSpacing: 1, marginTop: Spacing.four, marginBottom: Spacing.two },
  tiles: { flexDirection: 'row', gap: Spacing.two },
  tile: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 10, gap: 4 },
  tileLabel: { fontSize: 15, fontWeight: '600' },
  tileHint: { fontSize: 13 },
  pressed: { opacity: 0.6 },
});
