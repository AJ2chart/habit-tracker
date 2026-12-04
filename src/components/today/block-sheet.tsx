import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { shiftTime, TimeRange } from '@/components/time-field';
import { Button, Chip, Field, Muted, Row, Sheet, TextButton } from '@/components/ui';
import { Display, Radius, Spacing } from '@/constants/theme';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  BLOCK_KINDS,
  DEFAULT_REMINDER_BY_KIND,
  fromKey,
  KIND_LABELS,
  optionsSummary,
  REPEAT_LABELS,
  REMINDER_CHOICES,
  reminderLabel,
  type BlockKind,
  type Data,
  type NewBlock,
  type RecurringRule,
  type RuleType,
} from '@/logic';

const DAY_CHIPS: [number, string][] = [
  [1, 'L'],
  [2, 'M'],
  [3, 'M'],
  [4, 'J'],
  [5, 'V'],
  [6, 'S'],
  [0, 'D'],
];
const REPEATS = Object.entries(REPEAT_LABELS).map(([value, label]) => ({ value: value as 'once' | RuleType, label }));

/** Ajout d'un bloc, ou modification d'un bloc répété si `rule` est fourni. */
export function BlockSheet({
  visible,
  day,
  data,
  rule,
  onClose,
  onSubmit,
  onAddMeasureType,
}: {
  visible: boolean;
  day: string;
  data: Data;
  rule?: RecurringRule | null;
  onClose: () => void;
  onSubmit: (b: NewBlock) => void;
  /** Crée un type de mesure et renvoie son identifiant */
  onAddMeasureType: (name: string, unit: string) => Promise<string>;
}) {
  const c = useTheme();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<BlockKind>('tache');
  const [untimed, setUntimed] = useState(false);
  const [start, setStart] = useState('10:00');
  const [end, setEnd] = useState('11:00');
  const [repeat, setRepeat] = useState<NewBlock['repeat']>('once');
  const [days, setDays] = useState<number[]>([]);
  const [work, setWork] = useState(false);
  const [reminderMin, setReminderMin] = useState<number | null>(null);
  /** Rappel choisi à la main : ne plus le changer quand le type change */
  const [reminderSet, setReminderSet] = useState(false);
  const [measureIds, setMeasureIds] = useState<string[]>([]);
  const [habitId, setHabitId] = useState<string | null>(null);
  const [programId, setProgramId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [newMeasure, setNewMeasure] = useState<{ name: string; unit: string } | null>(null);

  useOnChange(visible ? `${day}|${rule?.id ?? ''}` : null, () => {
    if (!visible) return;
    // Par défaut : la prochaine heure pleine (aujourd'hui) ou 09:00, pour une heure.
    const now = new Date();
    const isToday = day === `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const next = isToday ? `${String(Math.min(22, now.getHours() + 1)).padStart(2, '0')}:00` : '09:00';
    const k = rule?.kind ?? 'tache';
    setTitle(rule?.title ?? '');
    setKind(k);
    setUntimed(!!rule?.untimed);
    setStart(rule && !rule.untimed ? rule.start : next);
    setEnd(rule && !rule.untimed ? rule.end : shiftTime(next, 60));
    setRepeat(rule?.type ?? 'once');
    setDays(rule && rule.type === 'custom' ? rule.days : [fromKey(day).getDay()]);
    setWork(!!rule?.work);
    setReminderMin(rule ? (rule.reminderMin ?? null) : DEFAULT_REMINDER_BY_KIND[k]);
    setReminderSet(!!rule);
    setMeasureIds(rule?.measureIds ?? []);
    setHabitId(rule?.habitId ?? null);
    setProgramId(rule?.programId ?? null);
    setOpen(false);
    setNewMeasure(null);
  });

  const pickKind = (k: BlockKind) => {
    setKind(k);
    if (!reminderSet) setReminderMin(DEFAULT_REMINDER_BY_KIND[k]);
  };

  const timesOk = untimed || end > start;
  const ok = title.trim().length > 0 && timesOk && (repeat !== 'custom' || days.length > 0);
  const summary = optionsSummary({ repeat, untimed, reminderMin, work, measureIds }, data);
  const types = data.measureTypes.filter((t) => !t.archived);
  const habits = data.habits.filter((h) => !h.archived);
  // Programmes proposés : ceux en cours, et celui déjà lié même s'il a été archivé depuis.
  const programs = data.programs.filter((p) => !p.archived || p.id === programId);

  const createMeasure = async () => {
    if (!newMeasure?.name.trim()) return;
    const id = await onAddMeasureType(newMeasure.name.trim(), newMeasure.unit.trim());
    setMeasureIds((l) => [...l, id]);
    setNewMeasure(null);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={rule ? 'Modifier le bloc' : 'Nouveau bloc'}>
      <View style={styles.group}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>NOM</Text>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="Ex. Course à pied"
          placeholderTextColor={c.faint}
          accessibilityLabel="Nom du bloc"
          autoFocus={!rule}
          style={[styles.name, { color: c.text, borderBottomColor: title ? c.accent : c.line }]}
        />
      </View>

      <View style={styles.group}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>TYPE</Text>
        <Row style={{ gap: 6 }}>
          {BLOCK_KINDS.map((k) => (
            <Chip key={k} label={KIND_LABELS[k]} selected={kind === k} onPress={() => pickKind(k)} style={styles.flex} />
          ))}
        </Row>
      </View>

      {kind === 'seance' ? (
        <View style={styles.group}>
          <Text style={[styles.kicker, { color: c.textSecondary }]}>PROGRAMME</Text>
          {programs.length ? (
            <Row style={{ flexWrap: 'wrap' }}>
              <Chip label="Aucun" accessibilityLabel="Programme : aucun" selected={programId === null} onPress={() => setProgramId(null)} style={styles.repeatChip} />
              {programs.map((p) => (
                <Chip
                  key={p.id}
                  label={p.name}
                  accessibilityLabel={`Programme : ${p.name}`}
                  selected={programId === p.id}
                  onPress={() => setProgramId(p.id)}
                  style={styles.repeatChip}
                />
              ))}
            </Row>
          ) : (
            <Muted>Aucun programme pour l’instant : crée-le dans Réglages, puis lie-le ici.</Muted>
          )}
        </View>
      ) : null}

      <View style={styles.group}>
        <Text style={[styles.kicker, { color: c.textSecondary }]}>QUAND</Text>
        <View style={[styles.segment, { borderColor: c.line }]}>
          {[
            [false, 'À une heure'],
            [true, 'Dans la journée'],
          ].map(([v, label]) => {
            const on = untimed === v;
            return (
              <Pressable
                key={String(v)}
                onPress={() => setUntimed(v as boolean)}
                accessibilityRole="button"
                aria-selected={on}
                accessibilityState={{ selected: on }}
                style={[styles.segmentBtn, on && { backgroundColor: c.backgroundSelected }]}>
                <Text style={[styles.segmentText, { color: on ? c.text : c.textSecondary, fontWeight: on ? '600' : '400' }]}>{label as string}</Text>
              </Pressable>
            );
          })}
        </View>
        {!untimed ? (
          <TimeRange
            startLabel="Début"
            endLabel="Fin"
            start={start}
            end={end}
            onStart={(v) => {
              // La fin suit le début en gardant la même durée.
              const len = Math.max(15, Number(end.slice(0, 2)) * 60 + Number(end.slice(3)) - (Number(start.slice(0, 2)) * 60 + Number(start.slice(3))));
              setStart(v);
              setEnd(shiftTime(v, len));
            }}
            onEnd={setEnd}
          />
        ) : null}
        {!timesOk ? <Text style={{ color: c.warn, fontSize: 13 }}>La fin doit être après le début.</Text> : null}
      </View>

      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`Options : ${summary}`}
        style={[styles.options, { borderColor: c.line }]}>
        <View style={styles.flex}>
          <Text style={[styles.optionsTitle, { color: c.text }]}>Options</Text>
          <Text style={[styles.optionsSummary, { color: c.textSecondary }]} numberOfLines={2}>
            {summary}
          </Text>
        </View>
        <Text style={[styles.chevron, { color: c.textSecondary }]}>{open ? '⌃' : '⌄'}</Text>
      </Pressable>

      {open ? (
        <View style={styles.optionsBody}>
          <View style={styles.group}>
            <Muted>Répétition</Muted>
            <View style={styles.wrap}>
              {REPEATS.filter((r) => !rule || r.value !== 'once').map((r) => (
                <Chip key={r.value} label={r.label} selected={repeat === r.value} onPress={() => setRepeat(r.value)} style={styles.repeatChip} />
              ))}
            </View>
            {repeat === 'custom' ? (
              <Row>
                {DAY_CHIPS.map(([wd, l]) => (
                  <Chip
                    key={wd}
                    label={l}
                    selected={days.includes(wd)}
                    style={styles.flex}
                    onPress={() => setDays(days.includes(wd) ? days.filter((x) => x !== wd) : [...days, wd])}
                  />
                ))}
              </Row>
            ) : null}
          </View>

          {repeat !== 'once' ? (
            <Pressable
              onPress={() => setWork(!work)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: work }}
              aria-checked={work}
              style={styles.checkRow}>
              <View style={[styles.check, { borderColor: work ? c.accent : c.faint, backgroundColor: work ? c.accent : 'transparent' }]}>
                {work ? <Text style={[styles.checkMark, { color: c.onAccent }]}>✓</Text> : null}
              </View>
              <View style={styles.flex}>
                <Text style={{ color: c.text, fontSize: 15 }}>Lié au travail</Text>
                <Muted>En pause les jours off et en vacances.</Muted>
              </View>
            </Pressable>
          ) : null}

          {!untimed ? (
            <View style={styles.group}>
              <Muted>Rappel sur la montre</Muted>
              <Row>
                {REMINDER_CHOICES.map((m) => (
                  <Chip
                    key={String(m)}
                    label={reminderLabel(m)}
                    selected={reminderMin === m}
                    style={styles.flex}
                    onPress={() => {
                      setReminderMin(m);
                      setReminderSet(true);
                    }}
                  />
                ))}
              </Row>
            </View>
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
                    selected={measureIds.includes(t.id)}
                    style={styles.repeatChip}
                    onPress={() => setMeasureIds(measureIds.includes(t.id) ? measureIds.filter((x) => x !== t.id) : [...measureIds, t.id])}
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
              <Muted>Lier à une habitude</Muted>
              <View style={styles.wrap}>
                <Chip label="Aucune" selected={habitId === null} onPress={() => setHabitId(null)} style={styles.repeatChip} />
                {habits.map((h) => (
                  <Chip key={h.id} label={h.name} selected={habitId === h.id} onPress={() => setHabitId(h.id)} style={styles.repeatChip} />
                ))}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      <Button
        label={rule ? 'Enregistrer' : 'Ajouter au planning'}
        disabled={!ok}
        style={styles.submit}
        onPress={() => onSubmit({ title: title.trim(), kind, untimed, start, end, repeat, days, work: repeat !== 'once' && work, reminderMin: untimed ? null : reminderMin, measureIds, habitId, programId: kind === 'seance' ? programId : null })}
      />
      {rule ? <Muted>Les changements s’appliquent à partir d’aujourd’hui. Les jours passés, faits ou décrits restent tels quels.</Muted> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  group: { gap: Spacing.two },
  kicker: { fontSize: 11, fontWeight: '600', letterSpacing: 1.2 },
  name: { fontFamily: Display.medium, fontSize: 20, minHeight: 48, borderBottomWidth: 2, paddingVertical: 6 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  repeatChip: { paddingHorizontal: 12 },
  segment: { flexDirection: 'row', borderWidth: 1, borderRadius: Radius.control, padding: 3, gap: 3 },
  segmentBtn: { flex: 1, minHeight: 44, borderRadius: Radius.control - 3, alignItems: 'center', justifyContent: 'center' },
  segmentText: { fontSize: 14 },
  options: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderTopWidth: 1, borderBottomWidth: 1, paddingVertical: 8 },
  optionsTitle: { fontSize: 15, fontWeight: '600' },
  optionsSummary: { fontSize: 13 },
  chevron: { fontSize: 18, width: 24, textAlign: 'center' },
  optionsBody: { gap: Spacing.four },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  check: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  checkMark: { fontSize: 14, fontWeight: '700' },
  submit: { minHeight: 56, borderRadius: 28 },
});
