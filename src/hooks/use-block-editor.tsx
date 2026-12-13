import { useState } from 'react';

import { BlockEditor, type BlockDraft, type EditorTarget, type EditScope } from '@/components/today/block-sheet';
import type { RemoveMode } from '@/components/today/timeline';
import {
  addMeasureType,
  addRule,
  addSlot,
  duplicateSlot,
  endRuleAfter,
  makeSlotRepeat,
  skipSlot,
  stopRepeating,
  updateRule,
  updateSlotBlock,
} from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { requestReminderPermission } from '@/notifications/reminders';
import { addDays, ruleShape, type Data, type Slot } from '@/logic';

/**
 * Éditeur de bloc partagé (Aujourd'hui, onglet Séances) : état de la feuille, enregistrement (ponctuel ou
 * répété), retrait, duplication. Sorti de l'écran Aujourd'hui tel quel pour que l'onglet Séances ouvre le
 * même éditeur (« + Planifier une séance », « Déplacer »). `sheet` est la feuille à poser dans l'écran.
 */
export function useBlockEditor() {
  const app = useAppData();
  const { db, today, reload } = app;
  // Les fonctions ne servent qu'une fois l'éditeur ouvert, donc les données chargées.
  const data = app.data as Data;
  /** Éditeur de bloc ouvert : nouveau bloc, ou bloc existant */
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const editingSlot = editor?.mode === 'edit' ? editor.slot : null;

  const run = async (fn: () => Promise<unknown>) => {
    await fn();
    await reload();
  };

  const remove = (s: Slot, mode: RemoveMode) =>
    run(async () => {
      if (mode === 'stop') await stopRepeating(db, s);
      else await skipSlot(db, s);
      setEditor(null);
    });

  /**
   * Enregistre l'éditeur. Nouveau bloc : ponctuel ou répété à partir de sa date. Bloc existant : « cette
   * occurrence » ne change que lui (une date changée le détache de sa répétition) ; « toutes » change la
   * répétition à partir de ce jour (ou l'arrête après ce jour si « Aucune » est choisie).
   */
  const saveBlock = (b: BlockDraft, scope: EditScope) =>
    run(async () => {
      // Un rappel demandé : l'autorisation d'envoyer des notifications est demandée si besoin (une seule fois).
      if (b.reminderMin != null && !b.untimed) await requestReminderPermission();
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
      };
      const shape = ruleShape(b.repeat, b.days, b.date);
      const s = editingSlot;
      setEditor(null);
      if (!s) {
        if (!shape) await addSlot(db, { date: b.date, ...fields, note: b.note }, data);
        else await addRule(db, { ...fields, ...shape, from: b.date, work: b.work, note: b.note });
        return;
      }
      const rule = s.ruleId ? data.rules.find((r) => r.id === s.ruleId && !r.until) : undefined;
      if (!rule) {
        await updateSlotBlock(db, s.id, { ...fields, date: b.date, note: b.note });
        if (shape) await makeSlotRepeat(db, s.id, { ...fields, ...shape, from: b.date, work: b.work, note: b.note });
        return;
      }
      if (scope === 'one') return void (await updateSlotBlock(db, s.id, { ...fields, date: b.date, note: b.note }));
      // « Toutes » : la description va sur la répétition ; une description propre à ce jour est gardée si elle existait.
      await updateSlotBlock(db, s.id, { ...fields, ...(s.note ? { note: b.note } : {}) });
      if (!shape) return void (await endRuleAfter(db, rule.id, s.date));
      const from = s.date >= today ? addDays(s.date, 1) : today;
      await updateRule(db, rule.id, { ...fields, ...shape, work: b.work, note: b.note }, from);
    });

  const deleteBlock = (scope: EditScope) => {
    const s = editingSlot;
    if (!s) return;
    void remove(s, scope === 'all' ? 'stop' : 'today');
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

  const sheet = app.data ? (
    <BlockEditor
      target={editor}
      data={app.data}
      onClose={() => setEditor(null)}
      onSave={saveBlock}
      onDuplicate={duplicateBlock}
      onDelete={deleteBlock}
      onAddMeasureType={async (name, unit) => {
        const id = await addMeasureType(db, { name, unit, kind: 'nombre' });
        await reload();
        return id;
      }}
    />
  ) : null;

  return { editor, setEditor, editingSlot, remove, sheet };
}
