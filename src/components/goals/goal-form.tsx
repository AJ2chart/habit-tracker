import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { Sheet, Unfold } from '@/components/ui';
import { Display, Radius } from '@/constants/theme';
import { deleteGoalParts, saveGoal } from '@/db/actions';
import { extendGoalPlan } from '@/db/goal-plan';
import { useAppData } from '@/hooks/use-app-data';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { formatDayShort, GOAL_AREAS, GOAL_TITLE_MAX, goalAmount, goalDraft, goalPlan, NEW_GOAL, type Goal, type GoalDraft } from '@/logic';

export type GoalTarget = { goal: Goal | null };

/** Fiche d'un objectif (lot 62a), la même pour créer et modifier. « Créer » reste au-dessus du clavier ; il devient « Voir mon plan » si Aube a quelque chose à proposer (lot 62e1). */
export function GoalForm({ target, onClose, onSaved, onRemove }: { target: GoalTarget | null; onClose: () => void; onSaved?: (id: string, area: string, asks: boolean) => void; onRemove?: (g: Goal) => void }) {
  const c = useTheme();
  const { db, data, today, reload } = useAppData();
  const editing = target?.goal ?? null;
  const [start, setStart] = useState(NEW_GOAL);
  const [d, setD] = useState(NEW_GOAL);
  /** Étapes et chiffres retirés, effacés à « Enregistrer » */
  const [gone, setGone] = useState<string[]>([]);
  const [listOpen, setListOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useOnChange(target, () => {
    if (!target) return;
    const opened = target.goal ? goalDraft(target.goal) : NEW_GOAL;
    setStart(opened);
    setD(opened);
    setGone([]);
    setListOpen(false);
    setSaving(false);
    setError('');
  });
  if (!target || !data) return null;

  const plan = goalPlan(data, d, editing, today);
  const change = (p: Partial<GoalDraft>) => setD((x) => ({ ...x, ...p }));
  const enabled = plan.canSave && !saving;
  const save = async () => {
    if (!enabled) return;
    setSaving(true);
    setError('');
    try {
      const id = await saveGoal(db, plan, today, editing?.id);
      if (gone.length) await deleteGoalParts(db, gone);
      // Date repoussée : les mois ajoutés reçoivent leur tâche (lot 62e1).
      if (editing && plan.due !== editing.due) await extendGoalPlan(db, data, { ...editing, title: plan.title, area: plan.area, target: plan.target, start: plan.start, unit: plan.unit, due: plan.due, typeId: plan.typeId, amounts: editing.amounts.filter((a) => !gone.includes(a.id)) }, today);
      await reload();
      onClose();
      onSaved?.(id, plan.area, plan.asks);
    } catch {
      setSaving(false);
      setError('L’objectif n’a pas pu être enregistré. Réessaie.');
    }
  };
  const measured = plan.exercises.find((t) => t.id === plan.typeId);
  const parts = editing
    ? plan.target == null
      ? editing.steps.map((s) => ({ id: s.id, label: s.title, hint: '' }))
      : plan.typeId
        ? []
        : editing.amounts.map((a) => ({ id: a.id, label: goalAmount(a.amount, plan.unit), hint: formatDayShort(a.date) })).reverse()
    : [];
  const kept = parts.filter((p) => !gone.includes(p.id));

  return (
    <Sheet
      visible
      black
      light
      title={editing ? 'Modifier l’objectif' : 'Nouvel objectif'}
      dirty={gone.length > 0 || (Object.keys(d) as (keyof GoalDraft)[]).some((k) => d[k] !== start[k])}
      onClose={onClose}
      onFold={listOpen ? () => setListOpen(false) : undefined}
      right={
        <Pressable onPress={onClose} hitSlop={14} accessibilityRole="button" accessibilityLabel="Annuler et fermer la fiche">
          <Text style={[styles.cancel, { color: c.textSecondary }]}>Annuler</Text>
        </Pressable>
      }
      footer={
        <>
          {/* Collé au-dessus du bouton : la réponse se lit pendant la saisie, clavier ouvert (lot 62d1). */}
          <View accessibilityLiveRegion="polite" style={styles.told}>
            {error || !plan.lines.length ? (
              error || plan.say ? <Text style={[styles.say, { color: error || plan.wrong ? c.miss : c.textSecondary }]}>{error || plan.say}</Text> : null
            ) : (
              plan.lines.map((l) => (
                <Text key={l.text} style={[styles.answer, { color: l.bad ? c.miss : c.text }]}>
                  {l.text}
                </Text>
              ))
            )}
            {!error && plan.wiser ? (
              <Pressable onPress={() => change({ due: plan.wiser })} accessibilityRole="button" style={({ pressed }) => [styles.wiser, pressed && styles.pressed]}>
                <Text style={[styles.answer, styles.link, { color: c.text }]}>{`Viser ${plan.wiser}`}</Text>
              </Pressable>
            ) : null}
          </View>
          <Pressable onPress={() => void save()} disabled={!enabled} accessibilityRole="button" accessibilityState={{ disabled: !enabled }} style={({ pressed }) => [styles.submit, { backgroundColor: enabled ? c.accent : c.backgroundSelected }, pressed && styles.pressed]}>
            <Text style={[styles.submitText, { color: enabled ? c.onAccent : c.textSecondary }]}>{editing ? 'Enregistrer' : plan.asks ? 'Voir mon plan' : 'Créer'}</Text>
          </Pressable>
        </>
      }>
      <View style={styles.form}>
        <Input label="Quoi ?" value={d.title} onChangeText={(title) => change({ title })} placeholder="Ex. développé couché" maxLength={GOAL_TITLE_MAX} autoFocus={!editing} />
        <Input label="Jusqu’où ? Vide si ça avance par étapes" value={d.aim} onChangeText={(aim) => change({ aim })} placeholder="Ex. 100 kg" maxLength={24} autoCapitalize="none" />
        {plan.asksStart ? <Input label="Tu pars de combien ? Vide si ça s’ajoute" value={d.start} onChangeText={(start) => change({ start })} placeholder={plan.unit === 'kg' ? 'Ex. 82 kg' : 'Ex. 10'} maxLength={24} autoCapitalize="none" /> : null}
        <Input label="Pour quand ? Facultatif" value={d.due} onChangeText={(due) => change({ due })} placeholder="Ex. juin 2027" maxLength={24} autoCapitalize="none" />
        <View>
          <Text style={[styles.label, { color: c.textSecondary }]}>Dans quoi ?</Text>
          <View style={styles.areas}>
            {GOAL_AREAS.map((a) => {
              const on = a === plan.area;
              return (
                <Pressable key={a} onPress={() => change({ area: a })} accessibilityRole="button" accessibilityState={{ selected: on }} aria-selected={on} style={({ pressed }) => [styles.area, pressed && styles.pressed]}>
                  <Text style={[styles.areaText, { color: on ? c.text : c.textSecondary, borderBottomColor: on ? c.accent : 'transparent' }]}>{a}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        {plan.exercises.length ? (
          <View>
            <Pressable onPress={() => setListOpen(!listOpen)} accessibilityRole="button" accessibilityState={{ expanded: listOpen }} aria-expanded={listOpen} accessibilityLabel={`Exercice qui le mesure : ${measured?.name ?? 'aucun'}`} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
              <Text style={[styles.text, { color: c.textSecondary }]}>Exercice</Text>
              <Text style={[styles.text, styles.value, { color: c.text }]}>{measured?.name ?? 'Aucun, je note'}</Text>
              <LineIcon name={listOpen ? 'haut' : 'bas'} size={18} color={c.textSecondary} />
            </Pressable>
            {listOpen ? (
              <Unfold>
                {[...plan.exercises.map((t) => ({ id: t.id as string | null, name: t.name })), { id: null, name: 'Aucun, je note' }].map((t) => (
                  <Pressable
                    key={t.id ?? 'aucun'}
                    onPress={() => {
                      change({ typeId: t.id });
                      setListOpen(false);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: t.id === plan.typeId }}
                    aria-selected={t.id === plan.typeId}
                    style={({ pressed }) => [styles.row, styles.choice, pressed && styles.pressed]}>
                    <Text style={[styles.text, styles.flex, { color: t.id ? c.text : c.textSecondary }]}>{t.name}</Text>
                    {t.id === plan.typeId ? <LineIcon name="coche" size={18} color={c.accent} /> : null}
                  </Pressable>
                ))}
              </Unfold>
            ) : null}
          </View>
        ) : null}
        {kept.length ? (
          <View>
            <Text style={[styles.label, { color: c.textSecondary }]}>{plan.target == null ? 'Étapes' : 'Chiffres notés'}</Text>
            {kept.map((p) => (
              <View key={p.id} style={styles.row}>
                <Text style={[styles.text, styles.flex, { color: c.text }]}>{p.label}</Text>
                {p.hint ? <Text style={[styles.text, { color: c.textSecondary }]}>{p.hint}</Text> : null}
                <Pressable onPress={() => setGone((x) => [...x, p.id])} accessibilityRole="button" accessibilityLabel={`Retirer ${p.label}${p.hint ? `, ${p.hint}` : ''}`} style={({ pressed }) => [styles.cross, pressed && styles.pressed]}>
                  <LineIcon name="croix" size={18} color={c.textSecondary} />
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
        {editing && onRemove ? (
          <Pressable onPress={() => onRemove(editing)} accessibilityRole="button" style={({ pressed }) => [styles.row, styles.remove, pressed && styles.pressed]}>
            <LineIcon name="poubelle" size={20} color={c.miss} />
            <Text style={[styles.text, { color: c.miss }]}>Retirer cet objectif</Text>
          </Pressable>
        ) : null}
      </View>
    </Sheet>
  );
}

/** Libellé gris, grand champ souligné ; le trait passe au jaune pendant la saisie. */
export function Input({ label, ...props }: TextInputProps & { label: string }) {
  const c = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: c.textSecondary }]}>{label}</Text>
      <TextInput
        placeholderTextColor={c.textSecondary}
        accessibilityLabel={label}
        returnKeyType="done"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        {...props}
        style={[styles.input, { color: c.text, borderBottomColor: focused ? c.accent : c.faint, fontFamily: props.value ? Display.medium : Display.regular }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  flex: { flex: 1, minWidth: 0 },
  form: { gap: 20 },
  field: { minWidth: 0 },
  label: { fontSize: 15, lineHeight: 20 },
  input: { outlineStyle: 'solid', outlineWidth: 0, minHeight: 48, minWidth: 0, fontSize: 22, borderBottomWidth: 1, paddingHorizontal: 0, paddingVertical: 6 },
  areas: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 },
  area: { minHeight: 44, justifyContent: 'center' },
  areaText: { fontSize: 16, borderBottomWidth: 2, paddingBottom: 3 },
  told: { paddingBottom: 12 },
  say: { fontSize: 15, lineHeight: 20 },
  answer: { fontSize: 16, lineHeight: 23 },
  wiser: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  link: { textDecorationLine: 'underline' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  choice: { paddingLeft: 16 },
  text: { fontSize: 16, lineHeight: 21 },
  value: { flex: 1, minWidth: 0, textAlign: 'right' },
  cross: { width: 44, height: 44, marginRight: -13, alignItems: 'center', justifyContent: 'center' },
  remove: { marginTop: 4 },
  cancel: { fontSize: 14 },
  submit: { minHeight: 52, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  submitText: { fontSize: 16, fontFamily: Display.medium },
});
