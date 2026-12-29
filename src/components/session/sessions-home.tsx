import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { PlanReviewLines, type ReviewList } from '@/components/session/plan-review';
import { ClimbDetail, ClimbLine, LaunchIcons } from '@/components/session/climb-lines';
import { openExercises, openPlanned } from '@/components/session/open-exercises';
import { ClimbScene, ClimbSky, ReliefScene } from '@/components/session/climb-sky';
import { EditSessionSheet } from '@/components/session/edit-session-sheet';
import { SessionSheet } from '@/components/session/session-sheet';
import { TilePanel } from '@/components/session/tile-panel';
import { Muted, Screen } from '@/components/ui';
import { ensureOccurrences, putBack, saveWorkoutEdit, setSlotDone, updateSlotBlock } from '@/db/actions';
import { saveSettings } from '@/db/settings';
import { useAppData } from '@/hooks/use-app-data';
import { useBlockEditor } from '@/hooks/use-block-editor';
import { useSettings } from '@/hooks/use-settings';
import {
  besideClimb,
  canResume,
  climbFinished,
  climbHead,
  climbOf,
  climbPoint,
  climbRest,
  climbSpots,
  climbSub,
  comingPlan,
  daySessions,
  dayWord,
  defaultPreset,
  doneTitle,
  freeHead,
  lastToRedo,
  nextAim,
  opensSession,
  parseTiles,
  partialLabel,
  planClimb,
  plannedExercises,
  planReview,
  plural,
  presetScreen,
  reliefCount,
  removedToday,
  serializeTiles,
  sessionDone,
  sessionHistory,
  sessionRelief,
  sessionStarted,
  slotWhen,
  type Slot,
  type TileId,
  type TilePreset,
  type TileSettings,
} from '@/logic';

/** Lancer un préréglage de tuile : minuteur simple (Méditation), respiration (lot 21) ou séquence (Intervalles). */
const launch = (tile: TileId, p: TilePreset) => router.push({ pathname: presetScreen(p), params: { tile, p: p.id } });

/** Le détail d'une séance s'affiche quand le doigt s'arrête, pas à chaque cran (lot 48a). */
const REST_MS = 200;

/**
 * Onglet Séances. Un programme en cours (lot 48a) : sa montagne, une séance par point. Sinon (lot 48b) : les séances des
 * 30 derniers jours en relief. Un programme fini (lot 48c) : son bilan. Dessous, l'essentiel en quelques lignes, ou le détail de la séance choisie au doigt.
 * `planId` : le bilan de ce programme, ouvert depuis Programmes, sans le reste de l'onglet.
 */
export function SessionsHome({ planId }: { planId?: string }) {
  const { width } = useWindowDimensions();
  const { db, data, today, reload } = useAppData();
  const { setEditor, slotPanel, remove, sheet: blockSheet, undoBar } = useBlockEditor();
  /** Fiche « Voir la séance » ouverte */
  const [sheetId, setSheetId] = useState<string | null>(null);
  /** Séance faite en cours de correction (« Modifier », S2b) */
  const [editId, setEditId] = useState<string | null>(null);
  const settings = useSettings(db, data);
  /** Tuiles modifiées dans le panneau (gardées ici : les réglages ne sont relus qu'avec les données) */
  const [tilesEdit, setTilesEdit] = useState<Record<TileId, TileSettings> | null>(null);
  /** Panneau d'une tuile ouvert (appui long) */
  const [panel, setPanel] = useState<TileId | null>(null);
  /** Menu d'une séance du jour hors programme (appui long, lot 61) : celui d'Aujourd'hui */
  const [menu, setMenu] = useState<Panel | null>(null);
  /** Séance choisie sous le sentier ; null : le soleil est à sa place */
  const [chosen, setChosen] = useState<string | null>(null);
  /** Même chose, une fois le doigt arrêté : c'est elle que montre le détail */
  const [settled, setSettled] = useState<string | null>(null);
  const [follow, setFollow] = useState(false);
  /** « Montrer les autres Pull A » */
  const [same, setSame] = useState(false);
  /** Liste du bilan dépliée : les échecs, ou tous les exercices */
  const [list, setList] = useState<ReviewList | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setSettled(chosen), REST_MS);
    return () => clearTimeout(t);
  }, [chosen]);

  const climb = useMemo(() => {
    if (!data) return null;
    if (planId == null) return climbOf(data, today);
    const plan = data.imports.find((p) => p.id === planId && !p.removed);
    return plan ? planClimb(data, plan, today) : null;
  }, [data, today, planId]);
  const review = useMemo(() => (data && climb && climbFinished(climb) ? planReview(data, climb) : null), [data, climb]);
  const relief = useMemo(() => (data && !climb ? sessionRelief(data, today) : null), [data, today, climb]);

  if (!data) return <Screen title="Séances" subtitle="Chargement…" />;
  if (planId != null && !climb)
    return (
      <Screen title="Bilan" back="/programmes">
        <Muted>Ce programme n’existe plus.</Muted>
      </Screen>
    );

  const tiles = tilesEdit ?? parseTiles(settings);
  const changeTile = (id: TileId, t: TileSettings) => {
    const next = { ...tiles, [id]: t };
    setTilesEdit(next);
    void saveSettings(db, serializeTiles(next));
  };
  const sessions = climb?.sessions ?? relief?.sessions ?? [];
  const todays = daySessions(data, today);
  const known = [...todays, ...sessions.map((s) => s.slot)];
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
    setChosen(null);
    router.navigate({ pathname: '/seance', params: { slot: id } });
  };
  /** « Voir la séance » : celle du programme à faire s'ouvre directement, les autres dans leur fiche. */
  const view = async (s: Slot) => {
    if (!openPlanned(data, { ...s, id: await realId(s) }, today)) setSheetId(s.id);
  };
  const restore = async (s: Slot) => {
    await putBack(db, s.id);
    await reload();
  };
  const move = async (s: Slot) => setEditor({ mode: 'edit', slot: { ...s, id: await realId(s) } });
  const slotMenu = async (slot: Slot) => {
    const s = { ...slot, id: await realId(slot) };
    setMenu(slotPanel(s, () => void setSlotDone(db, s, !s.done).then(reload), () => void doNow(s)));
  };
  const sheets = (
    <>
      {blockSheet}
      <ActionPanel panel={menu} onClose={() => setMenu(null)} />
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
          void realId(s).then((id) => openExercises(data, { ...s, id }));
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

  const current = climb?.current ?? sessions.length;
  const spots = relief?.spots ?? climbSpots(sessions.length, !!review);
  /** Jour de repos : la séance où est posé le soleil s'ouvre aussi (lot 61) */
  const rest = !!climb && climbRest(climb, today);
  const find = (id: string | null) => {
    const i = sessions.findIndex((s) => s.slot.id === id);
    return i < 0 || (i === current && !rest) ? null : i;
  };
  const index = find(chosen);
  const detail = index == null ? null : find(settled);
  /** Séances du jour hors programme : la première à faire prend le titre un jour sans séance du programme (lot 65a) */
  const outside = climb ? besideClimb(todays, climb) : [];
  const removed = planId == null ? removedToday(data, today) : [];
  const head = climb ? climbHead(data, climb, today, outside, removed) : freeHead(data, today);
  const pick = index == null ? null : sessions[index];
  const shown = pick ?? sessions.find((s) => s.slot.id === head.slot?.id);
  const several = !!shown && sessions.filter((s) => s.type === shown.type).length > 1;
  const type = same && several ? shown.type : null;
  const goLabel = head.slot && sessionStarted(data, head.slot) ? 'Reprendre' : 'Commencer';
  const choose = (i: number | null) => {
    setSame(false);
    setList(null);
    setChosen(i == null ? null : sessions[i].slot.id);
  };
  const canStart = head.start && !!head.slot && opensSession(head.slot);
  const compose = () => router.push('/seance-libre');
  const next = climb?.next;
  /** Séance du jour faite ou notée ✕ : son détail s'affiche sans toucher le sentier, puis la prochaine (lot 48d). */
  const over = climb && !review && sessions[current].state !== 'avenir' ? sessions[current] : null;
  /** Le titre montre autre chose que la prochaine séance du programme : elle a sa ligne */
  const nextLine = !!next && (!!over || (rest && head.slot?.id !== next.id));
  const planned = rest && next && !nextLine ? plannedExercises(data, next) : null;
  const aim = next && !over && !rest ? nextAim(data, next) : null;
  // Une séance de la routine du matin reste dans l'Historique, mais n'est pas nommée ici (lot 44a).
  const history = sessionHistory(data);
  const last = history.find((s) => !s.routineStep);
  const lastLabel = (s: Slot) => `${doneTitle(data, s)}, ${dayWord(s.date, today)}`;
  const redo = climb ? undefined : lastToRedo(data);
  const coming = comingPlan(data, today);
  // Séances du jour que le titre ne montre pas : hors programme, ou une autre que la première à faire.
  const beside = (climb ? outside : todays).filter((s) => s.id !== head.slot?.id);
  /** Séance du programme supprimée aujourd'hui : elle se remet à sa place, d'un toucher */
  const backLines = removed.filter((s) => s.id !== head.back?.id).map((s) => <ClimbLine key={s.id} icon="refaire" label={`Remettre ${s.title}`} value="supprimée" onPress={() => void restore(s)} />);
  const freeLine = <ClimbLine icon="plus" label="Composer une séance" onPress={compose} />;

  const details = (s: (typeof sessions)[number]) => (
    <ClimbDetail
      data={data}
      session={s}
      onEdit={'removed' in s.slot ? undefined : () => setEditId(s.slot.id)}
      onResume={canResume(data, s.slot, today) ? () => router.navigate({ pathname: '/seance', params: { slot: s.slot.id, reprendre: '1' } }) : undefined}
      onView={() => void view(s.slot)}
      onDoNow={() => void doNow(s.slot)}
      onMove={() => void move(s.slot)}
      onRemove={'removed' in s.slot ? undefined : () => void realId(s.slot).then((id) => remove({ ...s.slot, id }, 'today'))}
    />
  );

  return (
    <View style={styles.page}>
    <Screen
      hero={
        <ClimbSky
          scene={climb ? <ClimbScene climb={climb} width={width} same={type} risen={!!review && index == null} /> : relief ? <ReliefScene relief={relief} width={width} same={type} /> : null}
          spots={spots}
          home={climb ? climbPoint(current, sessions.length) : spots[current]}
          current={current}
          rest={rest}
          finished={!!review}
          back={planId != null ? '/programmes' : undefined}
          name={planId != null ? climb?.plan.name : undefined}
          state={(pick ?? over)?.state ?? 'faite'}
          count={climb && review && index == null ? plural(climb.weeks, 'semaine') : climb ? `séance ${Math.min((index ?? current) + 1, sessions.length)} sur ${sessions.length}` : reliefCount(sessions.length)}
          label={climb ? 'Ton programme' : 'Tes séances'}
          index={index}
          onPick={choose}
          follow={follow}
          onFollow={setFollow}
          onMenu={!pick && head.slot && (!climb || outside.some((s) => s.id === head.slot?.id)) ? () => void slotMenu(head.slot!) : undefined}
          title={pick ? pick.slot.title : head.title}
          sub={pick ? climbSub(data, pick) : head.sub}
          same={type}
          low={!!climb && !review && !canStart && !head.back}
          onSame={several ? () => setSame(!same) : undefined}
          button={
            pick
              ? { label: review ? 'Revenir au bilan' : 'Revenir à aujourd’hui', onPress: () => choose(null), back: true }
              : canStart
                ? { label: goLabel, accessibilityLabel: `${goLabel} ${head.title}`, onPress: () => void start(head.slot!) }
                : head.back
                  ? { label: `Remettre ${head.back.title}`, onPress: () => void restore(head.back!) }
                  : climb
                    ? review && planId == null
                      ? coming
                        ? { label: 'Voir la suite', accessibilityLabel: `Voir la suite, commence ${dayWord(coming.start, today)}`, onPress: () => router.push({ pathname: '/programme-semaine', params: { plan: coming.id } }) }
                        : { label: 'Choisir la suite', onPress: () => router.push('/nouveau-programme') }
                      : null
                    : { label: 'Composer', accessibilityLabel: 'Composer une séance libre', onPress: compose }
          }
        />
      }>
      {planId == null ? <LaunchIcons tiles={tiles} onLaunch={(id) => launch(id, defaultPreset(tiles[id]))} onPanel={setPanel} /> : null}
      <View style={index !== detail && styles.waiting}>
        {detail != null ? (
          details(sessions[detail])
        ) : review && (list || planId != null) ? (
          <PlanReviewLines data={data} review={review} list={list} onList={setList} />
        ) : (
          <>
            {over ? details(over) : null}
            {planned ? <ClimbLine icon="liste" label="Exercices prévus" hint={planned.hint} value={`${planned.count}`} onPress={() => choose(current)} /> : null}
            {beside.map((s) => {
              const done = sessionDone(data, s);
              const failed = !done && !!data.sessionFails[today]?.includes(s.id);
              return (
                <ClimbLine
                  key={s.id}
                  icon={done ? 'coche' : failed ? 'croix' : 'haltere'}
                  bad={failed}
                  label={s.title}
                  value={done ? partialLabel(data, s) || 'faite' : failed ? 'échec' : s.untimed || !s.start ? 'aujourd’hui' : s.start}
                  onPress={() => (!opensSession(s) ? void move(s) : done && !canResume(data, s, today) ? setEditId(s.id) : void start(s))}
                  onLongPress={'removed' in s ? undefined : () => void slotMenu(s)}
                  accessibilityHint={'removed' in s ? undefined : 'Appui long : déplacer, modifier, supprimer'}
                  accessibilityLabel={`${!opensSession(s) ? 'Modifier le bloc' : done ? (canResume(data, s, today) ? 'Voir la séance' : 'Modifier la séance faite') : 'Commencer'} ${s.title}`}
                />
              );
            })}
            {backLines}
            {review ? (
              <PlanReviewLines data={data} review={review} list={list} onList={setList} />
            ) : climb ? (
              <>
                {aim ? (
                  <ClimbLine icon="progres" label={aim.name} hint={`Dernière fois ${aim.last}`} value={aim.aim} onPress={() => router.push({ pathname: '/analyse-exercice', params: { exercice: aim.typeId, periode: 'all' } })} />
                ) : null}
                {next && nextLine ? <ClimbLine icon="haltere" label={`Prochaine\u00a0: ${next.title}`} value={slotWhen(next, today)} onPress={() => choose(sessions.findIndex((s) => s.slot.id === next.id))} /> : null}
                <ClimbLine icon="calendrier" label="Programme" value={`semaine ${climb.week} sur ${climb.weeks}`} onPress={() => router.push({ pathname: '/programme-semaine', params: { plan: climb.plan.id } })} />
              </>
            ) : (
              <>
                {head.slot ? freeLine : null}
                {redo ? <ClimbLine icon="refaire" label="Refaire la dernière" value={lastLabel(redo)} onPress={() => router.push({ pathname: '/seance-libre', params: { refaire: redo.id } })} /> : null}
                <ClimbLine icon="calendrier" label={coming ? 'Programme' : 'Lancer un programme'} value={coming ? `commence ${dayWord(coming.start, today)}` : undefined} onPress={() => (coming ? router.push({ pathname: '/programme-semaine', params: { plan: coming.id } }) : router.push('/nouveau-programme'))} />
              </>
            )}
            {review ? null : <ClimbLine icon="historique" label="Historique" value={!last ? (history.length ? undefined : 'rien encore') : relief?.sessions.length ? `${relief.sessions.length} en 30 jours` : lastLabel(last)} onPress={() => router.push('/historique')} />}
            {climb ? freeLine : null}
          </>
        )}
      </View>
      {sheets}
    </Screen>
    {undoBar}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  waiting: { opacity: 0.25 },
});
