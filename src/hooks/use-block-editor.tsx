import { router, useIsFocused } from 'expo-router';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BlockEditor, type BlockDraft, type EditorTarget, type EditScope } from '@/components/today/block-sheet';
import { CatchUpSheet } from '@/components/session/catch-up-sheet';
import type { RemoveMode } from '@/components/today/activity-parts';
import { UndoBar, type Undo } from '@/components/undo-bar';
import { ActionPanel, askPlanLoss, type Panel, type PanelAction } from '@/components/action-panel';
import { Button, Muted, Sheet } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import {
  addRule,
  addSlot,
  deleteSessionRecords,
  duplicateSlot,
  ensureOccurrences,
  endRuleAfter,
  linkCopy,
  makeSlotRepeat,
  markDeload,
  moveSlot,
  skipSlot,
  stopRepeating,
  updateRule,
  updateSlotBlock,
} from '@/db/actions';
import { loadData } from '@/db/repo';
import { undoable } from '@/db/undo';
import { useAppData } from '@/hooks/use-app-data';
import { useMinute } from '@/hooks/use-minute';
import { useSettings } from '@/hooks/use-settings';
import { requestReminderPermission } from '@/notifications/reminders';
import { useTheme } from '@/hooks/use-theme';
import {
  addDays,
  canCatchUp,
  caughtProgram,
  copyMoment,
  missedTwin,
  movesAsCopy,
  moveTarget,
  mustDecide,
  nowHM,
  opensSession,
  parseTiles,
  pendingCopy,
  recordsLabel,
  sessionType,
  ruleShape,
  slotNote,
  slotRecords,
  untimedSession,
  type Data,
  type DayKey,
  type MoveTo,
  type Slot,
  dayRoutine,
  inPlan,
  PLAN_LOSS,
  isMorningEntryDone,
  parseMorningSettings,
  skyState,
} from '@/logic';

/**
 * Écrit un bloc saisi dans la fiche. Nouveau bloc (`s` null) : ponctuel ou répété à partir de sa date. Bloc existant :
 * « cette occurrence » ne change que lui (une date changée le détache de sa répétition) ; « toutes » change la
 * répétition à partir de ce jour (ou l'arrête après ce jour si « Aucune » est choisie). Renvoie l'id du bloc, ou null
 * si ce jour n'en a pas (répétition qui ne tombe pas ce jour-là).
 */
export async function writeBlock(db: SQLiteDatabase, data: Data, today: DayKey, b: BlockDraft, scope: EditScope, s: Slot | null): Promise<string | null> {
  const fields = {
    title: b.title,
    start: b.start,
    end: b.end,
    habitId: b.habitId,
    kind: b.kind,
    untimed: b.untimed,
    reminderMin: b.reminderMin,
    measureIds: b.measureIds,
    programId: b.programId,
    categoryId: b.categoryId,
    practice: b.practice,
  };
  const shape = ruleShape(b.repeat, b.days, b.date);
  if (!s) {
    if (!shape) return addSlot(db, { date: b.date, ...fields, note: b.note }, data, today);
    const ruleId = await addRule(db, { ...fields, ...shape, from: b.date, work: b.work, note: b.note });
    await ensureOccurrences(db, await loadData(db), b.date);
    return (await db.getFirstAsync<{ id: string }>('SELECT id FROM slots WHERE rule_id = ? AND date = ?', ruleId, b.date))?.id ?? null;
  }
  const rule = s.ruleId ? data.rules.find((r) => r.id === s.ruleId && !r.until) : undefined;
  if (!rule) {
    await updateSlotBlock(db, s.id, { ...fields, date: b.date, note: b.note }, today);
    if (shape) await makeSlotRepeat(db, s.id, { ...fields, ...shape, from: b.date, work: b.work, note: b.note });
    return s.id;
  }
  if (scope === 'one') {
    await updateSlotBlock(db, s.id, { ...fields, date: b.date, note: b.note }, today);
    return s.id;
  }
  // « Toutes » : la description va sur la répétition ; une description propre à ce jour est gardée si elle existait.
  await updateSlotBlock(db, s.id, { ...fields, ...(s.note ? { note: b.note } : {}) });
  if (!shape) await endRuleAfter(db, rule.id, s.date);
  else await updateRule(db, rule.id, { ...fields, ...shape, work: b.work, note: b.note }, s.date >= today ? addDays(s.date, 1) : today);
  return s.id;
}

/** Rattrape une séance ratée (lot 48d) : elle passe au jour et à l'heure choisis, rien n'est créé. */
export const catchUp = (db: SQLiteDatabase, data: Data, missed: Slot, b: Pick<BlockDraft, 'date' | 'start' | 'end' | 'untimed' | 'programId'> & { reminderMin?: number | null }) => {
  const programId = caughtProgram(data, missed, b.programId);
  return updateSlotBlock(db, missed.id, {
    date: b.date,
    untimed: b.untimed,
    ...(b.untimed ? {} : { start: b.start, end: b.end }),
    ...(b.reminderMin !== undefined ? { reminderMin: b.reminderMin } : {}),
    ...(programId ? { programId } : {}),
  });
};

/** Séance à supprimer dès que l'écran d'avant réapparaît (lot 57a) : la question et « Annuler » s'y affichent. */
let removeNext: Slot | null = null;
/** `s` : la question « une séance de moins » a déjà été posée sur son écran. */
export const removeOnReturn = (s: Slot) => {
  removeNext = s;
};
/** Rendue une seule fois. Hors du composant : le compilateur React y relirait la variable déjà vidée. */
const takeRemoval = () => {
  const s = removeNext;
  removeNext = null;
  return s;
};

/**
 * Éditeur de bloc partagé (Aujourd'hui, onglet Séances) : état de la feuille, enregistrement (ponctuel ou
 * répété), retrait, duplication. Sorti de l'écran Aujourd'hui tel quel pour que l'onglet Séances ouvre le
 * même éditeur (« + Planifier une séance », « Déplacer »). `sheet` est la feuille à poser dans l'écran.
 * `tabs` : false sur un écran sans la barre d'onglets.
 */
export function useBlockEditor({ tabs = true }: { tabs?: boolean } = {}) {
  const app = useAppData();
  const { db, today, reload } = app;
  // Les fonctions ne servent qu'une fois l'éditeur ouvert, donc les données chargées.
  const data = app.data as Data;
  /** Éditeur de bloc ouvert : nouveau bloc, ou bloc existant */
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const editingSlot = editor?.mode === 'edit' ? editor.slot : null;
  /** Lot 18 : préréglages des tuiles Séances, pour la ligne « Pratique » de la fiche */
  const settings = useSettings(db, app.data);
  const now = useMinute(app.data);
  /** Ciel d'Aujourd'hui à cet instant, en haut de la fiche (lot 55a), quel que soit le jour du bloc. */
  const skyNow = () => skyState(data, { day: today, today, now, routine: dayRoutine(data, today, today, parseMorningSettings(settings)), checkInDone: isMorningEntryDone(data, today) });

  const run = async (fn: () => Promise<unknown>) => {
    await fn();
    await reload();
  };

  const c = useTheme();
  /** S5 : bloc Séance déjà noté à retirer — on demande s'il faut effacer aussi ses séries */
  const [askRemove, setAskRemove] = useState<{ slot: Slot; mode: RemoveMode; label: string } | null>(null);
  /** Lot 65a : séance du programme à supprimer, « une séance de moins » */
  const [loss, setLoss] = useState<Panel | null>(null);
  /** S5 : nouvelle séance à heure fixe un jour qui a déjà une séance sans heure — on propose de planifier celle-ci */
  const [askPlan, setAskPlan] = useState<{ draft: BlockDraft; existing: Slot } | null>(null);

  /** Lot 48d : la même séance vient d'être ratée — on propose de la rattraper plutôt que d'en ajouter une */
  const [askCatchUp, setAskCatchUp] = useState<{ draft: BlockDraft; missed: Slot; deload: boolean } | null>(null);

  /** Lot 52 : ce qui vient d'être supprimé ou déplacé, annulable quelques secondes (bandeau `UndoBar`) */
  const [undo, setUndo] = useState<Undo | null>(null);
  const clearUndo = useCallback(() => setUndo(null), []);

  const doRemove = (s: Slot, mode: RemoveMode, records: boolean) =>
    run(async () => {
      const back = await undoable(db, s, async () => {
        // Séries effacées d'abord (transaction à part : jamais une transaction dans une autre).
        if (records) await deleteSessionRecords(db, s.id);
        if (mode === 'stop') await stopRepeating(db, s);
        else await skipSlot(db, s);
      });
      setEditor(null);
      setUndo({ text: 'Supprimé', undo: back });
    });

  /** « Ce soir », « Demain » : une activité déjà passée reste à sa place, sa copie part (`movesAsCopy`). */
  const move = (s: Slot, to: MoveTo) =>
    run(async () => {
      const now = nowHM();
      const target = moveTarget(s, to, today, now);
      if (!target) return;
      const back = await undoable(db, s, () => moveSlot(db, s, target, movesAsCopy(data, s, today, now), data, today));
      setUndo({ text: to === 'demain' ? 'Déplacé à demain' : `Déplacé à ce soir, ${target.start}`, undo: back });
    });

  /** « Choisir un moment » : la fiche s'ouvre avec une heure ; pour une activité déjà passée, sur une copie. */
  const pickMoment = (s: Slot) => {
    const now = nowHM();
    if (!movesAsCopy(data, s, today, now)) return setEditor({ mode: 'edit', slot: s, timed: true });
    // Lot 53 : ratée et déjà copiée, c'est sa copie qu'on place.
    const twin = pendingCopy(data.slots, s);
    if (twin) return setEditor({ mode: 'edit', slot: twin, timed: true });
    const prefill = {
      ...copyMoment(s, today, now),
      title: s.title,
      note: slotNote(data, s),
      categoryId: s.categoryId ?? null,
      reminderMin: s.reminderMin ?? null,
      kind: s.kind ?? 'tache',
      measureIds: s.measureIds ?? [],
      habitId: s.habitId,
      programId: s.programId ?? null,
      practice: s.practice ?? null,
    };
    setEditor({ mode: 'new', day: today, prefill, deload: s.deload, copyOf: s });
  };

  /** « Ce soir », « Demain », « Choisir un moment » : celles qui ont lieu d'être. Après 3 reports, plus moyen de repousser (lot 54b). */
  const moveActions = (s: Slot): PanelAction[] => {
    const now = nowHM();
    const tonight = moveTarget(s, 'soir', today, now);
    const tomorrow = moveTarget(s, 'demain', today, now);
    const stuck = mustDecide(s, today);
    const actions: PanelAction[] = [];
    if (tonight) actions.push({ icon: 'lune', label: 'Ce soir', hint: tonight.start, onPress: () => void move(s, 'soir') });
    if (tomorrow && !stuck) actions.push({ icon: 'reveil', label: 'Demain', hint: tomorrow.start || undefined, onPress: () => void move(s, 'demain') });
    if (!s.done && !stuck) actions.push({ icon: 'calendrier', label: 'Choisir un moment', opens: true, onPress: () => pickMoment(s) });
    return actions;
  };
  const postponedNote = (s: Slot) => (mustDecide(s, today) ? `Reportée ${s.postponed} fois. Tu la fais ou tu la supprimes.` : undefined);
  const notedSlot = (s: Slot) => {
    const r = slotRecords(data, s.id);
    return !!r.sets || r.workout;
  };
  /** La même question, posée sur place dans le menu d'appui long. */
  const lossAsk = (s: Slot) => {
    const { note, actions } = askPlanLoss(s.title, () => void doRemove(s, 'today', false));
    return { note, actions };
  };
  const removeAction = (s: Slot, label: string, mode: RemoveMode): PanelAction => ({ icon: 'poubelle', label, danger: true, onPress: () => void remove(s, mode) });

  /** Appui long sur un bloc ou une tâche (lot 52). « Fait » seulement pour ce que l'appui simple ouvre (séance, pratique). */
  const slotPanel = (s: Slot, onToggle: () => void, onDoNow: () => void): Panel => {
    const actions: PanelAction[] = [];
    // Déplacée et non copiée, sinon le programme compterait un échec et une séance de trop.
    if (canCatchUp(data, s, today)) actions.push({ icon: 'haltere', label: 'Faire maintenant', opens: true, onPress: onDoNow });
    if (opensSession(s) || s.practice) actions.push({ icon: s.done ? 'refaire' : 'coche', label: s.done ? 'Pas fait' : 'Fait', onPress: onToggle });
    actions.push(...moveActions(s));
    actions.push({ icon: 'crayon', label: 'Modifier', opens: true, onPress: () => setEditor({ mode: 'edit', slot: s }) });
    const del = (label: string, mode: RemoveMode) => removeAction(s, label, mode);
    actions.push(
      s.ruleId
        ? { icon: 'poubelle', label: 'Supprimer', danger: true, ask: { actions: [del(s.date === today ? 'Juste aujourd’hui' : 'Juste ce jour-là', 'today'), del('Ne plus répéter', 'stop')] } }
        : { ...del('Supprimer', 'today'), ...(inPlan(data, s) && !notedSlot(s) ? { ask: lossAsk(s) } : {}) },
    );
    return { title: s.title, note: postponedNote(s), actions };
  };

  /**
   * Tâche en retard de « Prépare ta journée » (lot 54b) : décider quand la faire, ou la supprimer. `keep` la garde pour
   * aujourd'hui et renvoie de quoi l'annuler.
   */
  const latePanel = (s: Slot, keep: () => Promise<() => Promise<void>>): Panel => ({
    title: s.title,
    note: postponedNote(s),
    actions: [
      {
        icon: 'soleil',
        label: 'Aujourd’hui',
        onPress: () =>
          void run(async () => {
            const back = await keep();
            setUndo({ text: 'Dans tes tâches du jour', undo: back });
          }),
      },
      ...moveActions(s),
      removeAction(s, 'Supprimer', 'today'),
    ],
  });

  /** Retirer un bloc. Séance déjà notée : quoi faire de ses séries ? Séance du programme : prévenir (`asked` : c'est fait). */
  const remove = (s: Slot, mode: RemoveMode, asked = false) => {
    const r = s.kind === 'seance' ? slotRecords(data, s.id) : { sets: 0, workout: false };
    if (!r.sets && !r.workout) {
      if (asked || !inPlan(data, s)) return doRemove(s, mode, false);
      return setLoss(askPlanLoss(s.title, () => void doRemove(s, mode, false)));
    }
    setEditor(null);
    // La feuille du bloc, ou le menu d'appui long, se ferme avant que la question s'ouvre (deux fenêtres à la suite).
    setTimeout(() => setAskRemove({ slot: s, mode, label: recordsLabel(r) }), 350);
  };

  // Séance supprimée depuis son écran (`removeOnReturn`) : c'est l'écran retrouvé qui la supprime.
  const focused = useIsFocused();
  useEffect(() => {
    const s = focused && app.data ? takeRemoval() : null;
    if (s) void remove(s, 'today', true);
  });

  /** Enregistre l'éditeur (`writeBlock`). */
  const saveBlock = (b: BlockDraft, scope: EditScope, force = false, asDeload = false) =>
    run(async () => {
      // Un rappel demandé : l'autorisation d'envoyer des notifications est demandée si besoin (une seule fois).
      if (b.reminderMin != null && !b.untimed) await requestReminderPermission();
      const s = editingSlot;
      const missedTask = editor?.mode === 'new' ? editor.copyOf : undefined;
      const deload = asDeload || (editor?.mode === 'new' && !!editor.deload && editor.prefill?.programId === b.programId);
      setEditor(null);
      if (!s && !ruleShape(b.repeat, b.days, b.date) && !force && b.kind === 'seance') {
        // Une seule question : la même séance ratée ces derniers jours (lot 48d), sauf si elle est aussi prévue ce jour-là
        // sans heure ; sinon, une séance sans heure déjà prévue : la planifier plutôt qu'en ajouter une 2ᵉ.
        await ensureOccurrences(db, data, b.date);
        const fresh = await loadData(db);
        const existing = b.untimed ? undefined : untimedSession(fresh, b.date);
        const missed = existing && sessionType(fresh, existing) === sessionType(fresh, b) ? null : missedTwin(fresh, b, today);
        if (missed) return void setTimeout(() => setAskCatchUp({ draft: b, missed, deload }), 350);
        if (existing) return void setTimeout(() => setAskPlan({ draft: b, existing }), 350);
      }
      const id = await writeBlock(db, data, today, b, scope, s);
      if (id && deload) await markDeload(db, id);
      if (id && missedTask && b.kind === 'tache' && b.repeat === 'once') await linkCopy(db, id, missedTask, b.date, today);
    });

  /** « Séance libre » choisie dans la fiche (lot P3b) : les tuiles s'ouvrent, le bloc est écrit à « Commencer ». */
  const composeFree = (b: BlockDraft) => {
    const s = editingSlot;
    setEditor(null);
    if (b.reminderMin != null && !b.untimed) void requestReminderPermission();
    router.push({ pathname: '/seance-libre', params: { bloc: JSON.stringify(b), ...(s ? { slot: s.id } : {}) } });
  };

  const deleteBlock = (scope: EditScope) => {
    const s = editingSlot;
    if (!s) return;
    void remove(s, scope === 'all' ? 'stop' : 'today', true);
  };

  const duplicateBlock = () => {
    const s = editingSlot;
    if (!s) return;
    const ruleNote = s.ruleId ? data.rules.find((r) => r.id === s.ruleId)?.note ?? '' : '';
    void run(async () => {
      const id = await duplicateSlot(db, s, data, ruleNote);
      setEditor(null);
      // Ouvre la copie, pour la modifier aussitôt (laisse la feuille se fermer avant).
      const copy = { ...s, id, ruleId: null, done: false, carried: 0, note: s.note || ruleNote };
      setTimeout(() => setEditor({ mode: 'edit', slot: copy }), 350);
    });
  };

  /** Planifier la séance sans heure déjà prévue à l'heure choisie, au lieu d'en ajouter une autre. */
  const planExisting = (b: BlockDraft, existing: Slot) =>
    run(async () => {
      setAskPlan(null);
      if (b.reminderMin != null) await requestReminderPermission();
      await updateSlotBlock(db, existing.id, { untimed: false, start: b.start, end: b.end, reminderMin: b.reminderMin });
    });

  const guards = (
    <>
      {askRemove ? (
        <Sheet visible onClose={() => setAskRemove(null)} title="Séance déjà notée">
          <Muted>{`« ${askRemove.slot.title} » a ${askRemove.label}. Gardées, elles restent dans l’Analyse et l’Historique. Supprimées, la séance ne compte plus nulle part.${inPlan(data, askRemove.slot) ? ` ${PLAN_LOSS}` : ''}`}</Muted>
          <View style={styles.col}>
            <Button
              label="Supprimer aussi les séries"
              onPress={() => {
                const a = askRemove;
                setAskRemove(null);
                void doRemove(a.slot, a.mode, true);
              }}
            />
            <Button
              label="Garder les séries"
              variant="ghost"
              onPress={() => {
                const a = askRemove;
                setAskRemove(null);
                void doRemove(a.slot, a.mode, false);
              }}
            />
            <Button label="Annuler" variant="ghost" onPress={() => setAskRemove(null)} />
          </View>
        </Sheet>
      ) : null}
      <ActionPanel panel={loss} onClose={() => setLoss(null)} />
      {askCatchUp ? (
        <CatchUpSheet
          missed={askCatchUp.missed}
          today={today}
          onClose={() => setAskCatchUp(null)}
          onYes={() => {
            const a = askCatchUp;
            setAskCatchUp(null);
            void run(() => catchUp(db, data, a.missed, a.draft));
          }}
          onNo={() => {
            const a = askCatchUp;
            setAskCatchUp(null);
            void saveBlock(a.draft, 'one', true, a.deload);
          }}
        />
      ) : null}
      {askPlan ? (
        <Sheet visible onClose={() => setAskPlan(null)} title="Séance déjà prévue">
          <Text style={[styles.text, { color: c.text }]}>
            {`« ${askPlan.existing.title} » est déjà prévue ce jour-là, sans heure. La planifier à ${askPlan.draft.start} plutôt que d’ajouter une 2ᵉ séance ?`}
          </Text>
          <View style={styles.col}>
            <Button
              label={`Planifier « ${askPlan.existing.title} » à ${askPlan.draft.start}`}
              onPress={() => void planExisting(askPlan.draft, askPlan.existing)}
            />
            <Button
              label="Ajouter quand même"
              variant="ghost"
              onPress={() => {
                const b = askPlan.draft;
                setAskPlan(null);
                void saveBlock(b, 'one', true);
              }}
            />
            <Button label="Annuler" variant="ghost" onPress={() => setAskPlan(null)} />
          </View>
        </Sheet>
      ) : null}
    </>
  );

  const editorSheet = app.data ? (
    <BlockEditor
      target={editor}
      data={app.data}
      tiles={parseTiles(settings)}
      sky={editor ? skyNow() : null}
      onClose={() => setEditor(null)}
      onSave={saveBlock}
      onFree={composeFree}
      onDuplicate={duplicateBlock}
      onDelete={deleteBlock}
    />
  ) : null;

  const sheet = (
    <>
      {editorSheet}
      {guards}
    </>
  );

  const bar = (inline: boolean) => undo ? (
    <UndoBar
      inline={inline}
      system={!tabs}
      item={undo}
      onDone={clearUndo}
      onUndo={() => {
        setUndo(null);
        void run(undo.undo);
      }}
    />
  ) : null;

  return { editor, setEditor, editingSlot, slotPanel, latePanel, remove, sheet, undoBar: bar(false), undoLine: bar(true), setUndo };
}

const styles = StyleSheet.create({
  col: { gap: Spacing.two },
  text: { fontSize: 16, lineHeight: 22 },
});
