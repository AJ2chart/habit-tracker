import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { shiftTime, TimeRange } from '@/components/time-field';
import { Button, Chip, Field, Muted, Row, Sheet, TextButton } from '@/components/ui';
import { Display, Radius, Spacing } from '@/constants/theme';
import { useAutoGrow } from '@/hooks/use-auto-grow';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  addDays,
  BLOCK_KINDS,
  categoryChoices,
  DEFAULT_REMINDER_BY_KIND,
  fromKey,
  KIND_LABELS,
  opensSession,
  REMINDER_CHOICES,
  reminderLabel,
  repeatChoiceOf,
  REPEAT_CHOICES,
  setsDoneForSlot,
  slotNote,
  toKey,
  type BlockKind,
  type Data,
  type RepeatChoice,
  type Slot,
} from '@/logic';

const DAY_CHIPS: [number, string, string][] = [
  [1, 'L', 'lundi'],
  [2, 'M', 'mardi'],
  [3, 'M', 'mercredi'],
  [4, 'J', 'jeudi'],
  [5, 'V', 'vendredi'],
  [6, 'S', 'samedi'],
  [0, 'D', 'dimanche'],
];

/** Ce que l'éditeur renvoie. */
export type BlockDraft = {
  title: string;
  date: string;
  untimed: boolean;
  start: string;
  end: string;
  repeat: RepeatChoice;
  /** Jours au choix (0 = dimanche) */
  days: number[];
  note: string;
  categoryId: string | null;
  reminderMin: number | null;
  kind: BlockKind;
  work: boolean;
  measureIds: string[];
  habitId: string | null;
  programId: string | null;
};

/** Pour un bloc répété : modifier ou supprimer cette occurrence seulement, ou toutes à partir de ce jour. */
export type EditScope = 'one' | 'all';

/** Ce que l'éditeur ouvre : un nouveau bloc (éventuellement pré-rempli) ou un bloc existant. */
export type EditorTarget =
  | { mode: 'new'; day: string; prefill?: Partial<BlockDraft> }
  /** `timed` : « Planifier » une tâche sans heure (l'éditeur s'ouvre avec une heure) */
  | { mode: 'edit'; slot: Slot; timed?: boolean };

const pad = (n: number) => String(n).padStart(2, '0');
/** Prochaine heure pleine (aujourd'hui) ou 09:00. */
function nextHour(day: string) {
  const now = new Date();
  return day === toKey(now) ? `${pad(Math.min(22, now.getHours() + 1))}:00` : '09:00';
}
const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

function initialDraft(t: EditorTarget, data: Data): BlockDraft {
  if (t.mode === 'new') {
    const h = nextHour(t.day);
    return {
      title: '',
      date: t.day,
      untimed: false,
      start: h,
      end: shiftTime(h, 60),
      repeat: 'once',
      days: [fromKey(t.day).getDay()],
      note: '',
      categoryId: null,
      reminderMin: DEFAULT_REMINDER_BY_KIND.tache,
      kind: 'tache',
      work: false,
      measureIds: [],
      habitId: null,
      programId: null,
      ...t.prefill,
    };
  }
  const s = t.slot;
  const rule = s.ruleId ? data.rules.find((r) => r.id === s.ruleId && !r.until) : undefined;
  const timed = t.timed && s.untimed;
  const h = nextHour(s.date);
  return {
    title: s.title,
    date: s.date,
    untimed: timed ? false : !!s.untimed,
    start: s.untimed ? h : s.start,
    end: s.untimed ? shiftTime(h, 60) : s.end,
    repeat: repeatChoiceOf(rule),
    days: rule?.type === 'custom' ? rule.days : [fromKey(s.date).getDay()],
    note: slotNote(data, s),
    categoryId: s.categoryId ?? null,
    reminderMin: s.reminderMin ?? null,
    kind: s.kind ?? 'tache',
    work: !!rule?.work,
    measureIds: s.measureIds ?? [],
    habitId: s.habitId,
    programId: s.programId ?? null,
  };
}

/** Interrupteur « Toute la journée ». */
function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={() => onChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: value }} aria-checked={value} accessibilityLabel={label} style={styles.toggleRow}>
      <Text style={[styles.toggleLabel, { color: c.text }]}>{label}</Text>
      <View style={[styles.track, { backgroundColor: value ? c.accent : c.backgroundSelected, borderColor: value ? c.accent : c.faint }]}>
        <View style={[styles.knob, { backgroundColor: value ? c.onAccent : c.textSecondary, alignSelf: value ? 'flex-end' : 'flex-start' }]} />
      </View>
    </Pressable>
  );
}

/**
 * Éditeur de bloc plein écran, inspiré d'un agenda : titre en grand (clavier ouvert à la création),
 * date · début → fin, « Toute la journée », répétition, description, catégorie, rappel ; type, programme,
 * mesures et habitude liée dans « Plus d'options ». Actions : enregistrer, dupliquer, supprimer (confirmé).
 * Pour une occurrence d'un bloc répété, enregistrer et supprimer demandent « cette occurrence » ou « toutes ».
 */
export function BlockEditor({
  target,
  data,
  onClose,
  onSave,
  onDuplicate,
  onDelete,
  onAddMeasureType,
  pinned = false,
  onPin,
  onStartSession,
}: {
  target: EditorTarget | null;
  data: Data;
  onClose: () => void;
  onSave: (d: BlockDraft, scope: EditScope) => void;
  onDuplicate: () => void;
  onDelete: (scope: EditScope) => void;
  /** Crée un type de mesure et renvoie son identifiant */
  onAddMeasureType: (name: string, unit: string) => Promise<string>;
  /** Ce bloc est la priorité du jour */
  pinned?: boolean;
  /** Épingler (ou retirer) ce bloc comme priorité du jour ; absent pour un nouveau bloc */
  onPin?: (on: boolean) => void;
  /** Ouvre l'écran Séance (bloc Séance lié à un programme) */
  onStartSession?: () => void;
}) {
  const c = useTheme();
  const [d, setD] = useState<BlockDraft>(() => (target ? initialDraft(target, data) : initialDraft({ mode: 'new', day: toKey(new Date()) }, data)));
  const [reminderSet, setReminderSet] = useState(false);
  const [more, setMore] = useState(false);
  const [ask, setAsk] = useState<'save' | 'delete' | null>(null);
  const [newMeasure, setNewMeasure] = useState<{ name: string; unit: string } | null>(null);
  const noteRef = useAutoGrow(d.note, 72, 240);

  const key = target ? (target.mode === 'new' ? `new|${target.day}|${JSON.stringify(target.prefill ?? {})}` : `edit|${target.slot.id}|${target.timed ? 1 : 0}`) : null;
  useOnChange(key, () => {
    if (!target) return;
    setD(initialDraft(target, data));
    setReminderSet(target.mode === 'edit');
    setMore(false);
    setAsk(null);
    setNewMeasure(null);
  });

  if (!target) return null;
  const set = (p: Partial<BlockDraft>) => {
    setD((x) => ({ ...x, ...p }));
    setAsk(null);
  };
  const editing = target.mode === 'edit' ? target.slot : null;
  const rule = editing?.ruleId ? data.rules.find((r) => r.id === editing.ruleId && !r.until) : undefined;
  const isNew = !editing;
  const moved = !!editing && d.date !== editing.date;

  const timesOk = d.untimed || d.end > d.start;
  const ok = d.title.trim().length > 0 && timesOk && (d.repeat !== 'custom' || d.days.length > 0);
  const types = data.measureTypes.filter((t) => !t.archived);
  const habits = data.habits.filter((h) => !h.archived || h.id === d.habitId);
  // Copies « juste aujourd'hui » et modèles archivés : proposés seulement s'ils sont déjà liés au bloc.
  const programs = data.programs.filter((p) => (!p.archived && !p.sourceId) || p.id === d.programId);
  const categories = categoryChoices(data, d.categoryId);
  // Ancien délai de rappel (10 min, 1 h) : gardé et affiché tant qu'on n'en choisit pas un autre.
  const reminders = REMINDER_CHOICES.includes(d.reminderMin) ? REMINDER_CHOICES : [...REMINDER_CHOICES, d.reminderMin];
  const program = editing && opensSession(editing) ? data.programs.find((p) => p.id === editing.programId) : undefined;
  const dateLabel = fromKey(d.date).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  const moreSummary = [KIND_LABELS[d.kind], d.work && d.repeat !== 'once' ? 'lié au travail' : '', d.measureIds.length ? `${d.measureIds.length} à noter` : '', d.habitId ? 'habitude liée' : '']
    .filter(Boolean)
    .join(' · ');

  const save = () => {
    if (!ok) return;
    // Occurrence d'un bloc répété, à la même date : demander « cette occurrence » ou « toutes ».
    if (rule && !moved && ask !== 'save') return setAsk('save');
    onSave({ ...d, title: d.title.trim(), reminderMin: d.untimed ? null : d.reminderMin, programId: d.kind === 'seance' ? d.programId : null, work: d.repeat !== 'once' && d.work }, 'one');
  };
  const saveScope = (scope: EditScope) => {
    setAsk(null);
    onSave({ ...d, title: d.title.trim(), reminderMin: d.untimed ? null : d.reminderMin, programId: d.kind === 'seance' ? d.programId : null, work: d.repeat !== 'once' && d.work }, scope);
  };
  const createMeasure = async () => {
    if (!newMeasure?.name.trim()) return;
    const id = await onAddMeasureType(newMeasure.name.trim(), newMeasure.unit.trim());
    set({ measureIds: [...d.measureIds, id] });
    setNewMeasure(null);
  };

  return (
    <Sheet visible onClose={onClose} title={isNew ? 'Nouveau bloc' : 'Modifier le bloc'} full>
      <View style={styles.titleRow}>
        <TextInput
          value={d.title}
          onChangeText={(title) => set({ title })}
          placeholder="Ajouter un titre"
          placeholderTextColor={c.faint}
          accessibilityLabel="Titre du bloc"
          autoFocus={isNew && !d.title}
          maxLength={80}
          returnKeyType="done"
          style={[styles.title, { color: c.text, borderBottomColor: d.title ? c.accent : c.line }]}
        />
        {onPin ? (
          <Pressable
            onPress={() => onPin(!pinned)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityState={{ selected: pinned }}
            aria-selected={pinned}
            accessibilityLabel={pinned ? 'Retirer de la priorité du jour' : 'Épingler comme priorité du jour'}
            style={({ pressed }) => [styles.star, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.starText, { color: pinned ? c.accent : c.textSecondary }]}>{pinned ? '★' : '☆'}</Text>
          </Pressable>
        ) : null}
      </View>
      {pinned ? <Text style={[styles.hint, { color: c.accent }]}>★ Priorité du jour</Text> : null}

      {program && onStartSession ? (
        <View style={styles.group}>
          <Muted>{`Modèle : ${program.name}`}</Muted>
          <Button
            label={editing!.done ? 'Voir la séance' : setsDoneForSlot(program, data.measures[editing!.date] ?? [], editing!.id) > 0 ? 'Reprendre la séance' : 'Commencer la séance'}
            onPress={onStartSession}
            style={{ minHeight: 52 }}
          />
        </View>
      ) : null}

      {/* Date · début → fin */}
      <View style={styles.group}>
        <View style={styles.dateRow}>
          <Pressable onPress={() => set({ date: addDays(d.date, -1) })} hitSlop={8} accessibilityRole="button" accessibilityLabel="Jour précédent" style={styles.dateBtn}>
            <Text style={[styles.dateChevron, { color: c.textSecondary }]}>‹</Text>
          </Pressable>
          <Text style={[styles.date, { color: c.text }]} accessibilityLabel={`Date : ${dateLabel}`}>
            {dateLabel}
          </Text>
          <Pressable onPress={() => set({ date: addDays(d.date, 1) })} hitSlop={8} accessibilityRole="button" accessibilityLabel="Jour suivant" style={styles.dateBtn}>
            <Text style={[styles.dateChevron, { color: c.textSecondary }]}>›</Text>
          </Pressable>
        </View>
        {moved && rule ? <Muted>Cette occurrence quitte la répétition et passe à ce jour.</Muted> : null}
        {!d.untimed ? (
          <TimeRange
            startLabel="Début"
            endLabel="Fin"
            start={d.start}
            end={d.end}
            onStart={(v) => {
              // La fin suit le début en gardant la même durée.
              const len = Math.max(15, toMin(d.end) - toMin(d.start));
              set({ start: v, end: shiftTime(v, len) });
            }}
            onEnd={(end) => set({ end })}
          />
        ) : null}
        {!timesOk ? <Text style={{ color: c.warn, fontSize: 13 }}>La fin doit être après le début.</Text> : null}
        <Toggle label="Toute la journée" value={d.untimed} onChange={(untimed) => set({ untimed })} />
      </View>

      {/* Récurrence */}
      <View style={styles.group}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>RÉPÉTITION</Text>
        <View style={styles.wrap}>
          {REPEAT_CHOICES.map((r) => (
            <Chip key={r.value} label={r.label} accessibilityLabel={`Répétition : ${r.label}`} selected={d.repeat === r.value} onPress={() => set({ repeat: r.value })} style={styles.chip} />
          ))}
        </View>
        {d.repeat === 'custom' ? (
          <Row>
            {DAY_CHIPS.map(([wd, l, full]) => (
              <Chip
                key={wd}
                label={l}
                accessibilityLabel={full}
                selected={d.days.includes(wd)}
                style={styles.flex}
                onPress={() => set({ days: d.days.includes(wd) ? d.days.filter((x) => x !== wd) : [...d.days, wd] })}
              />
            ))}
          </Row>
        ) : null}
      </View>

      {/* Description */}
      <View style={styles.group}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>DESCRIPTION</Text>
        <TextInput
          ref={noteRef}
          value={d.note}
          onChangeText={(note) => set({ note })}
          multiline
          placeholder="Détails, lieu, ce qu’il faut retenir…"
          placeholderTextColor={c.textSecondary}
          accessibilityLabel="Description"
          style={[styles.note, { color: c.text, backgroundColor: c.background, borderColor: c.line }]}
        />
      </View>

      {/* Catégorie */}
      <View style={styles.group}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>CATÉGORIE</Text>
        <View style={styles.wrap}>
          <Chip label="Aucune" accessibilityLabel="Catégorie : aucune" selected={d.categoryId === null} onPress={() => set({ categoryId: null })} style={styles.chip} />
          {categories.map((cat) => (
            <Chip key={cat.id} label={cat.name} accessibilityLabel={`Catégorie : ${cat.name}`} selected={d.categoryId === cat.id} onPress={() => set({ categoryId: cat.id })} style={styles.chip}>
              <View style={[styles.catDot, { backgroundColor: cat.color }]} />
            </Chip>
          ))}
        </View>
      </View>

      {/* Rappel */}
      {!d.untimed ? (
        <View style={styles.group}>
          <Text style={[styles.kicker, { color: c.textSecondary }]}>RAPPEL (NOTIFICATION, MONTRE)</Text>
          <View style={styles.wrap}>
            {reminders.map((m) => (
              <Chip
                key={String(m)}
                label={m == null || m === 0 ? reminderLabel(m) : `${reminderLabel(m)} avant`}
                accessibilityLabel={`Rappel : ${reminderLabel(m)}`}
                selected={d.reminderMin === m}
                style={styles.chip}
                onPress={() => {
                  set({ reminderMin: m });
                  setReminderSet(true);
                }}
              />
            ))}
          </View>
        </View>
      ) : null}

      {/* Plus d'options */}
      <Pressable
        onPress={() => setMore(!more)}
        accessibilityRole="button"
        accessibilityState={{ expanded: more }}
        accessibilityLabel={`Plus d’options : ${moreSummary}`}
        style={[styles.options, { borderColor: c.line }]}>
        <View style={styles.flex}>
          <Text style={[styles.optionsTitle, { color: c.text }]}>Plus d’options</Text>
          <Text style={[styles.optionsSummary, { color: c.textSecondary }]} numberOfLines={2}>
            {moreSummary}
          </Text>
        </View>
        <Text style={[styles.chevron, { color: c.textSecondary }]}>{more ? '⌃' : '⌄'}</Text>
      </Pressable>

      {more ? (
        <View style={styles.optionsBody}>
          <View style={styles.group}>
            <Muted>Type</Muted>
            <View style={styles.wrap}>
              {BLOCK_KINDS.map((k) => (
                <Chip
                  key={k}
                  label={KIND_LABELS[k]}
                  accessibilityLabel={`Type : ${KIND_LABELS[k]}`}
                  selected={d.kind === k}
                  style={styles.chip}
                  onPress={() => set({ kind: k, ...(reminderSet ? {} : { reminderMin: DEFAULT_REMINDER_BY_KIND[k] }) })}
                />
              ))}
            </View>
          </View>

          {d.kind === 'seance' ? (
            <View style={styles.group}>
              <Muted>Modèle de séance</Muted>
              {programs.length ? (
                <View style={styles.wrap}>
                  <Chip label="Aucun" accessibilityLabel="Modèle : aucun" selected={d.programId === null} onPress={() => set({ programId: null })} style={styles.chip} />
                  {programs.map((p) => (
                    <Chip key={p.id} label={p.name} accessibilityLabel={`Modèle : ${p.name}`} selected={d.programId === p.id} onPress={() => set({ programId: p.id })} style={styles.chip} />
                  ))}
                </View>
              ) : (
                <Muted>Aucun modèle de séance pour l’instant : crée-le dans Réglages (Sport), puis lie-le ici.</Muted>
              )}
            </View>
          ) : null}

          {d.repeat !== 'once' ? (
            <Pressable onPress={() => set({ work: !d.work })} accessibilityRole="checkbox" accessibilityState={{ checked: d.work }} aria-checked={d.work} style={styles.checkRow}>
              <View style={[styles.check, { borderColor: d.work ? c.accent : c.faint, backgroundColor: d.work ? c.accent : 'transparent' }]}>
                {d.work ? <Text style={[styles.checkMark, { color: c.onAccent }]}>✓</Text> : null}
              </View>
              <View style={styles.flex}>
                <Text style={{ color: c.text, fontSize: 15 }}>Lié au travail</Text>
                <Muted>En pause les jours off et en vacances.</Muted>
              </View>
            </Pressable>
          ) : null}

          <View style={styles.group}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Muted>À noter après</Muted>
              {!newMeasure ? <TextButton label="+ Mesure" onPress={() => setNewMeasure({ name: '', unit: '' })} accessibilityLabel="Créer une mesure" /> : null}
            </Row>
            {types.length ? (
              <View style={styles.wrap}>
                {types.map((t) => (
                  <Chip
                    key={t.id}
                    label={t.unit ? `${t.name} (${t.unit})` : t.name}
                    selected={d.measureIds.includes(t.id)}
                    style={styles.chip}
                    onPress={() => set({ measureIds: d.measureIds.includes(t.id) ? d.measureIds.filter((x) => x !== t.id) : [...d.measureIds, t.id] })}
                  />
                ))}
              </View>
            ) : !newMeasure ? (
              <Muted>Aucune mesure pour l’instant (km, durée, répétitions…).</Muted>
            ) : null}
            {newMeasure ? (
              <View style={styles.group}>
                <Row style={{ alignItems: 'flex-end' }}>
                  <View style={styles.flex}>
                    <Field label="Mesure" value={newMeasure.name} onChangeText={(name) => setNewMeasure({ ...newMeasure, name })} placeholder="Ex. Distance" accessibilityLabel="Nom de la mesure" autoFocus />
                  </View>
                  <View style={{ width: 96 }}>
                    <Field label="Unité" value={newMeasure.unit} onChangeText={(unit) => setNewMeasure({ ...newMeasure, unit })} placeholder="km" accessibilityLabel="Unité de la mesure" />
                  </View>
                </Row>
                <Row style={{ justifyContent: 'flex-end' }}>
                  <Button label="Annuler" variant="small" onPress={() => setNewMeasure(null)} />
                  <Button label="Créer la mesure" variant="small" disabled={!newMeasure.name.trim()} onPress={() => void createMeasure()} />
                </Row>
              </View>
            ) : null}
          </View>

          {habits.length ? (
            <View style={styles.group}>
              <Muted>Lier à une habitude (cocher le bloc coche l’habitude)</Muted>
              <View style={styles.wrap}>
                <Chip label="Aucune" accessibilityLabel="Habitude : aucune" selected={d.habitId === null} onPress={() => set({ habitId: null })} style={styles.chip} />
                {habits.map((h) => (
                  <Chip key={h.id} label={h.name} accessibilityLabel={`Habitude : ${h.name}`} selected={d.habitId === h.id} onPress={() => set({ habitId: h.id })} style={styles.chip} />
                ))}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Actions */}
      {ask === 'save' ? (
        <View style={[styles.ask, { borderColor: c.accent }]}>
          <Text style={[styles.askTitle, { color: c.text }]}>Bloc répété : modifier…</Text>
          <Row style={{ flexWrap: 'wrap' }}>
            <Button label="Cette occurrence" variant="small" onPress={() => saveScope('one')} />
            <Button label="Toutes les suivantes" variant="small" onPress={() => saveScope('all')} />
          </Row>
          <Muted>« Toutes » s’applique à partir de ce jour ; les jours passés restent tels quels.</Muted>
        </View>
      ) : (
        <Button label={isNew ? 'Enregistrer' : 'Enregistrer les modifications'} disabled={!ok} style={styles.submit} onPress={save} />
      )}

      {editing ? (
        ask === 'delete' ? (
          <View style={[styles.ask, { borderColor: c.warn }]}>
            <Text style={[styles.askTitle, { color: c.text }]}>{editing.ruleId ? 'Supprimer…' : 'Supprimer ce bloc ?'}</Text>
            <Row style={{ flexWrap: 'wrap' }}>
              {editing.ruleId ? (
                <>
                  <Button label="Cette occurrence" variant="small" onPress={() => onDelete('one')} />
                  {rule ? <Button label="Toutes les suivantes" variant="small" onPress={() => onDelete('all')} /> : null}
                </>
              ) : (
                <Button label="Oui, supprimer" variant="small" onPress={() => onDelete('one')} />
              )}
              <Button label="Annuler" variant="small" onPress={() => setAsk(null)} />
            </Row>
            {editing.ruleId && rule ? <Muted>« Toutes » arrête la répétition à partir de ce jour ; l’historique reste.</Muted> : null}
          </View>
        ) : (
          <Row style={{ justifyContent: 'space-between' }}>
            <Button label="Dupliquer" variant="small" onPress={onDuplicate} />
            <Button label="Supprimer" variant="small" onPress={() => setAsk('delete')} />
          </Row>
        )
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  group: { gap: Spacing.two },
  kicker: { fontSize: 11, fontWeight: '600', letterSpacing: 1.2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  title: { flex: 1, fontFamily: Display.semibold, fontSize: 26, minHeight: 56, borderBottomWidth: 2, paddingVertical: 6 },
  star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  starText: { fontSize: 26 },
  hint: { fontSize: 13, fontWeight: '600', marginTop: -Spacing.two },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  dateBtn: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  dateChevron: { fontSize: 24, lineHeight: 28 },
  date: { flex: 1, textAlign: 'center', fontFamily: Display.medium, fontSize: 17 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: Spacing.two },
  toggleLabel: { fontSize: 15 },
  track: { width: 48, height: 28, borderRadius: 14, borderWidth: 1, padding: 3, justifyContent: 'center' },
  knob: { width: 20, height: 20, borderRadius: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12 },
  catDot: { width: 10, height: 10, borderRadius: 5 },
  note: { minHeight: 72, maxHeight: 240, borderWidth: 1, borderRadius: Radius.control, padding: 12, fontSize: 15, lineHeight: 21, textAlignVertical: 'top' },
  options: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderTopWidth: 1, borderBottomWidth: 1, paddingVertical: 8 },
  optionsTitle: { fontSize: 15, fontWeight: '600' },
  optionsSummary: { fontSize: 13 },
  chevron: { fontSize: 18, width: 24, textAlign: 'center' },
  optionsBody: { gap: Spacing.four },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  checkMark: { fontSize: 14, fontWeight: '700' },
  ask: { borderWidth: 1, borderRadius: Radius.control, padding: 12, gap: Spacing.two },
  askTitle: { fontSize: 15, fontWeight: '600' },
  submit: { minHeight: 56, borderRadius: 28 },
});
