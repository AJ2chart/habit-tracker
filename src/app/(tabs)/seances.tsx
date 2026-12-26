import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ClimbDetail, ClimbLine, LaunchIcons } from '@/components/session/climb-lines';
import { ClimbSky } from '@/components/session/climb-sky';
import { EditSessionSheet } from '@/components/session/edit-session-sheet';
import { dayTag, SessionCard } from '@/components/session/session-card';
import { TilePanel } from '@/components/session/tile-panel';
import { SessionSheet } from '@/components/session/session-sheet';
import { Button, Card, IconButton, Muted, Screen, TextButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { ensureOccurrences, saveWorkoutEdit, updateSlotBlock } from '@/db/actions';
import { saveSettings } from '@/db/settings';
import { useAppData } from '@/hooks/use-app-data';
import { useBlockEditor } from '@/hooks/use-block-editor';
import { useSettings } from '@/hooks/use-settings';
import { useTheme } from '@/hooks/use-theme';
import {
  addDays,
  besideClimb,
  climbHead,
  climbOf,
  climbSub,
  dayWord,
  defaultPreset,
  fromKey,
  nextAim,
  opensSession,
  parseTiles,
  planLabel,
  presetHint,
  presetScreen,
  serializeTiles,
  sessionHistory,
  exercisesLabel,
  sessionDone,
  sessionProgram,
  setsDoneForSlot,
  sessionModels,
  sessionWeek,
  sessionWeekCount,
  weekRange,
  weekRelative,
  TILE_IDS,
  TILE_NAMES,
  type SessionDay,
  type TileId,
  type TilePreset,
  type TileSettings,
  type Slot,
} from '@/logic';

const LETTERS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const STATE_SPOKEN = { faite: 'séance faite', prevue: 'séance prévue', manquee: 'séance manquée', repos: 'repos' } as const;
const longDay = (k: string) => fromKey(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

/** Lancer un préréglage de tuile : minuteur simple (Méditation), respiration (lot 21) ou séquence (Intervalles). */
const launch = (tile: TileId, p: TilePreset) => router.push({ pathname: presetScreen(p), params: { tile, p: p.id } });

/** Le détail d'une séance s'affiche quand le doigt s'arrête, pas à chaque cran (lot 48a). */
const REST_MS = 200;

/**
 * Onglet Séances. Un programme en cours (lot 48a) : sa montagne, puis l'essentiel en quelques lignes. Sinon, l'écran
 * d'avant, en attendant le lot 48b (chantier Séances, S1) : compteur de la semaine, pastilles des 7 jours (toucher = la carte
 * de ce jour), carte du jour choisi (Commencer, détail fait, prévu, manquée ou repos), tuiles « Lancer ».
 */
export default function SessionsScreen() {
  const c = useTheme();
  const { db, data, today, reload } = useAppData();
  const { setEditor, sheet: blockSheet } = useBlockEditor();
  const [picked, setPicked] = useState<string | null>(null);
  /** Fiche « Voir la séance » ouverte */
  const [sheetId, setSheetId] = useState<string | null>(null);
  /** Séance faite en cours de correction (« Modifier », S2b) */
  const [editId, setEditId] = useState<string | null>(null);
  const settings = useSettings(db, data);
  /** Tuiles modifiées dans le panneau (gardées ici : les réglages ne sont relus qu'avec les données) */
  const [tilesEdit, setTilesEdit] = useState<Record<TileId, TileSettings> | null>(null);
  /** Panneau d'une tuile ouvert (appui long) */
  const [panel, setPanel] = useState<TileId | null>(null);
  /** Séance choisie sur la montagne ; null : le soleil est à sa place */
  const [chosen, setChosen] = useState<string | null>(null);
  /** Même chose, une fois le doigt arrêté : c'est elle que montre le détail */
  const [settled, setSettled] = useState<string | null>(null);
  const [follow, setFollow] = useState(false);
  /** « Montrer les autres Pull A » */
  const [same, setSame] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSettled(chosen), REST_MS);
    return () => clearTimeout(t);
  }, [chosen]);

  if (!data) return <Screen title="Séances" subtitle="Chargement…" />;

  const tiles = tilesEdit ?? parseTiles(settings);
  const changeTile = (id: TileId, t: TileSettings) => {
    const next = { ...tiles, [id]: t };
    setTilesEdit(next);
    void saveSettings(db, serializeTiles(next));
  };
  const day = picked ?? today;
  const week = sessionWeek(data, day, today);
  const { done, planned } = sessionWeekCount(data, week);
  const relative = weekRelative(day, today);
  const isCurrentWeek = relative === 'cette semaine';
  // Autre semaine : la semaine d'abord (« Semaine prochaine · 0 / 8 »), pour ne jamais lire « 8 semaine ».
  const subtitle = isCurrentWeek
    ? planned
      ? `${done} / ${planned} cette semaine`
      : 'Aucune séance prévue cette semaine'
    : `${relative.charAt(0).toUpperCase()}${relative.slice(1)} · ${planned ? `${done} / ${planned}` : 'aucune séance prévue'}`;
  const selected = week.find((d) => d.day === day)!;
  const climb = climbOf(data, today);
  const known = [...selected.sessions, ...sessionWeek(data, today, today).flatMap((d) => d.sessions), ...(climb?.sessions.map((s) => s.slot) ?? [])];
  const editSlot = known.find((s) => s.id === editId) ?? null;
  const sheetSlot = known.find((s) => s.id === sheetId) ?? null;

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
    setChosen(null);
    router.navigate({ pathname: '/seance', params: { slot: id } });
  };
  const move = async (s: Slot) => setEditor({ mode: 'edit', slot: { ...s, id: await realId(s) } });
  const planNew = () => {
    const sport = data.categories.find((x) => !x.archived && x.name.trim().toLowerCase() === 'sport');
    setEditor({ mode: 'new', day, prefill: { kind: 'seance', categoryId: sport?.id ?? null } });
  };

  const sheets = (
    <>
      {blockSheet}
      {panel ? (
        <TilePanel
          tile={panel}
          settings={tiles[panel]}
          habits={data.habits}
          onClose={() => setPanel(null)}
          onLaunch={(p) => {
            const id = panel;
            setPanel(null);
            launch(id, p);
          }}
          onChange={(t) => changeTile(panel, t)}
        />
      ) : null}
      {editSlot ? (
        <EditSessionSheet
          slot={editSlot}
          data={data}
          onClose={() => setEditId(null)}
          onSave={async (edit, typeIds) => {
            await saveWorkoutEdit(db, editSlot, typeIds, edit);
            await reload();
          }}
        />
      ) : null}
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
    </>
  );

  if (climb) {
    const find = (id: string | null) => {
      const i = climb.sessions.findIndex((s) => s.slot.id === id);
      return i < 0 || i === climb.current ? null : i;
    };
    const index = find(chosen);
    const detail = index == null ? null : find(settled);
    const head = climbHead(data, climb, today);
    const pick = index == null ? null : climb.sessions[index];
    const shown = pick ?? climb.sessions.find((s) => s.slot.id === head.slot?.id);
    const several = !!shown && climb.sessions.filter((s) => s.type === shown.type).length > 1;
    const program = head.slot ? sessionProgram(data, head.slot) : undefined;
    const started = !!head.slot && !!program && setsDoneForSlot(program, data.measures[head.slot.date] ?? [], head.slot.id) > 0;
    const goLabel = started ? 'Reprendre' : 'Commencer';
    const choose = (i: number | null) => {
      setSame(false);
      setChosen(i == null ? null : climb.sessions[i].slot.id);
    };
    const next = climb.sessions[climb.current]?.slot;
    const aim = next ? nextAim(data, next) : null;
    const last = sessionHistory(data)[0];
    const todays = sessionWeek(data, today, today).find((d) => d.day === today)!.sessions;
    return (
      <Screen
        hero={
          <ClimbSky
            climb={climb}
            index={index}
            onPick={choose}
            follow={follow}
            onFollow={setFollow}
            title={pick ? pick.slot.title : head.title}
            sub={pick ? climbSub(pick) : head.sub}
            same={same && several ? shown.type : null}
            onSame={several ? () => setSame(!same) : undefined}
            button={
              pick
                ? { label: 'Revenir à aujourd’hui', onPress: () => choose(null), back: true }
                : head.start && head.slot && opensSession(head.slot)
                  ? { label: goLabel, accessibilityLabel: `${goLabel} ${head.title}`, onPress: () => void start(head.slot!) }
                  : null
            }
          />
        }>
        <LaunchIcons tiles={tiles} onLaunch={(id) => launch(id, defaultPreset(tiles[id]))} onPanel={setPanel} />
        <View style={index !== detail && styles.waiting}>
          {detail != null ? (
            <ClimbDetail
              data={data}
              session={climb.sessions[detail]}
              onEdit={() => setEditId(climb.sessions[detail].slot.id)}
              onView={() => setSheetId(climb.sessions[detail].slot.id)}
              onDoNow={() => void doNow(climb.sessions[detail].slot)}
              onMove={() => void move(climb.sessions[detail].slot)}
            />
          ) : (
            <>
              {besideClimb(todays, climb).map((s) => {
                const done = sessionDone(data, s);
                return (
                  <ClimbLine
                    key={s.id}
                    icon={done ? 'coche' : 'haltere'}
                    label={s.title}
                    value={done ? 'faite' : s.untimed || !s.start ? 'aujourd’hui' : s.start}
                    onPress={() => (!opensSession(s) ? void move(s) : done ? setEditId(s.id) : void start(s))}
                    accessibilityLabel={`${done ? 'Modifier la séance faite' : opensSession(s) ? 'Commencer' : 'Modifier le bloc'} ${s.title}`}
                  />
                );
              })}
              {aim ? (
                <ClimbLine icon="progres" label={aim.name} hint={`Dernière fois ${aim.last}`} value={`vise ${aim.aim}`} onPress={() => router.push({ pathname: '/analyse-exercice', params: { exercice: aim.typeId, periode: 'all' } })} />
              ) : null}
              <ClimbLine icon="calendrier" label="Programme" value={`semaine ${climb.week} sur ${climb.weeks}`} onPress={() => router.push('/programmes')} />
              <ClimbLine icon="historique" label="Historique" value={last ? `${last.title}, ${dayWord(last.date, today)}` : 'rien encore'} onPress={() => router.push('/historique')} />
              <ClimbLine icon="plus" label="Séance libre" onPress={() => router.push('/seance-libre')} />
            </>
          )}
        </View>
        {sheets}
      </Screen>
    );
  }

  return (
    <Screen title="Séances" subtitle={subtitle}>
      <View style={styles.weekNav}>
        <IconButton label="Semaine précédente" glyph="‹" onPress={() => setPicked(addDays(day, -7))} />
        <Text style={[styles.weekLabel, { color: c.text }]} numberOfLines={1}>
          {weekRange(day)}
        </Text>
        <IconButton label="Semaine suivante" glyph="›" onPress={() => setPicked(addDays(day, 7))} />
      </View>
      {isCurrentWeek ? null : (
        <View style={styles.backToday}>
          <TextButton label="Revenir à aujourd’hui" onPress={() => setPicked(null)} />
        </View>
      )}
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
            onEdit={() => setEditId(s.id)}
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
        {TILE_IDS.map((id) => {
          const p = defaultPreset(tiles[id]);
          return (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityLabel={`Lancer ${TILE_NAMES[id]}, ${presetHint(p)}`}
              accessibilityHint="Appui long : choisir un préréglage"
              onPress={() => launch(id, p)}
              onLongPress={() => setPanel(id)}
              delayLongPress={450}
              style={({ pressed }) => [styles.tile, { borderColor: c.cardBorder, backgroundColor: c.backgroundElement }, pressed && styles.pressed]}>
              <Text style={[styles.tileLabel, { color: c.text }]} numberOfLines={1}>
                {TILE_NAMES[id]}
              </Text>
              <Text style={[styles.tileHint, { color: c.textSecondary }]} numberOfLines={1}>
                {presetHint(p)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.links, { borderColor: c.cardBorder, backgroundColor: c.backgroundElement }]}>
        {[
          // Lot P3b : composer une séance du jour sans modèle, en touchant des tuiles.
          { label: 'Séance libre', value: 'Composer', href: '/seance-libre' as const },
          { label: 'Programme', value: planLabel(data, today), href: '/programmes' as const },
          { label: 'Modèles', value: String(sessionModels(data).length), href: '/modeles' as const },
          { label: 'Historique', value: String(sessionHistory(data).length), href: '/historique' as const },
          { label: 'Exercices', value: exercisesLabel(data), href: '/exercices' as const },
        ].map((l, i) => (
          <Pressable
            key={l.href}
            accessibilityRole="button"
            accessibilityLabel={`${l.label} : ${l.value}`}
            onPress={() => router.push(l.href)}
            style={({ pressed }) => [styles.link, i > 0 && { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth }, pressed && styles.pressed]}>
            <Text style={[styles.linkLabel, { color: c.text }]}>{l.label}</Text>
            <Text style={[styles.linkValue, { color: c.textSecondary }]} numberOfLines={1}>
              {l.value}
            </Text>
            <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
          </Pressable>
        ))}
      </View>

      {sheets}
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
            <View style={[styles.pill, look, isToday && d.state !== 'faite' && { borderColor: c.accent, borderWidth: 1.5 }]}>
              <Text style={[styles.pillText, { color: d.state === 'faite' ? c.onAccent : d.state === 'repos' ? c.textSecondary : c.text }]}>{LETTERS[i]}</Text>
            </View>
            <View style={[styles.pillMark, isSel && { backgroundColor: c.text }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  pills: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: Spacing.three },
  pillCol: { alignItems: 'center', gap: 6, minWidth: 40 },
  pill: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  pillText: { fontSize: 14, fontWeight: '600' },
  pillMark: { width: 5, height: 5, borderRadius: 3 },
  kicker: { fontSize: 12, fontWeight: '500', letterSpacing: 1 },
  title: { fontSize: 24, fontWeight: '500', marginTop: 4 },
  action: { marginTop: Spacing.three },
  section: { fontSize: 12, fontWeight: '500', letterSpacing: 1, marginTop: Spacing.four, marginBottom: Spacing.two },
  tiles: { flexDirection: 'row', gap: Spacing.two },
  tile: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 10, gap: 4 },
  tileLabel: { fontSize: 15, fontWeight: '600' },
  tileHint: { fontSize: 13 },
  links: { borderWidth: 1, borderRadius: 16, marginTop: Spacing.four, overflow: 'hidden' },
  link: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 52, paddingHorizontal: Spacing.three },
  linkLabel: { fontSize: 16, fontWeight: '600' },
  linkValue: { flex: 1, minWidth: 0, fontSize: 15, textAlign: 'right' },
  chevron: { fontSize: 22 },
  weekNav: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, marginBottom: Spacing.two },
  weekLabel: { flex: 1, minWidth: 0, textAlign: 'center', fontSize: 16, fontWeight: '600' },
  backToday: { alignItems: 'center', marginBottom: Spacing.two },
  pressed: { opacity: 0.6 },
  waiting: { opacity: 0.25 },
});
