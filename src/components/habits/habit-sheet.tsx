import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View, type TextInputProps } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { SkyBand } from '@/components/today/sky';
import { Muted, Sheet } from '@/components/ui';
import { Display, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { saveHabit } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { draftChanged, HABIT_MAX, habitDraft, habitPlan, NEW_HABIT, placedHabits, toggleSmall, type Data, type Habit, type HabitDraft, type SkyState } from '@/logic';

import { PathPreview } from './habit-sky';

/** Ce que la fiche ouvre ; `small` : « Démarrer petit » déjà allumé (lot 62e2) ; `lighter` : « Trop haut ? », paliers déjà proposés. */
export type HabitTarget = { mode: 'new'; small?: boolean } | { mode: 'edit'; habit: Habit; lighter?: boolean };

/** Bandeau du haut : le ciel ambré de l'écran Habitudes. */
const AMBER: SkyState = { y: 0, side: 0, moon: false, glow: 1, light: 1, night: 0, stars: 0 };

/**
 * Fiche d'une habitude (lot 56b), la même pour créer et modifier, partout où une habitude se crée. À la 6e, elle demande
 * d'abord laquelle arrêter ; rien n'est arrêté avant « Commencer ».
 */
export function HabitSheet({ target, onClose, onSaved }: { target: HabitTarget | null; onClose: () => void; onSaved?: (id: string, stopId: string | null) => void }) {
  const { db, data, today, reload } = useAppData();
  const editing = target?.mode === 'edit' ? target.habit : null;
  const [start, setStart] = useState(NEW_HABIT);
  const [d, setD] = useState(NEW_HABIT);
  /** Nom d'avant « Démarrer petit », rendu si on l'éteint */
  const [was, setWas] = useState<string | null>(null);
  const [stopId, setStopId] = useState<string | null>(null);
  /** La liste des habitudes à arrêter : avant la fiche (à la 6e), ou au moment d'enregistrer */
  const [asking, setAsking] = useState<'first' | 'save' | null>(null);
  const [saving, setSaving] = useState(false);
  useOnChange(target, () => {
    if (!target) return;
    const opened = target.mode === 'edit' ? habitDraft(target.habit) : NEW_HABIT;
    const small = (target.mode === 'edit' ? target.lighter : target.small) ? toggleSmall(opened, null) : { draft: opened, was: null };
    setStart(target.mode === 'new' ? small.draft : opened);
    setD(small.draft);
    setWas(small.was);
    setStopId(null);
    setSaving(false);
    setAsking(target.mode === 'new' && data && habitPlan(data, NEW_HABIT, null, NEW_HABIT, today).needsStop ? 'first' : null);
  });
  if (!target || !data) return null;

  const plan = habitPlan(data, d, editing, start, today);
  const stopping = plan.needsStop ? data.habits.find((h) => h.id === stopId) : undefined;
  const save = async (stop: string | null) => {
    if (saving) return;
    setSaving(true);
    const id = await saveHabit(db, plan, today, stop);
    await reload();
    onSaved?.(id, stop);
    onClose();
  };
  const submit = () => (plan.needsStop && !stopping ? setAsking('save') : void save(stopping?.id ?? null));

  if (asking)
    return (
      <Sheet visible onClose={onClose} onBack={asking === 'save' ? () => setAsking(null) : undefined} light title={`${HABIT_MAX} habitudes, c’est le max.`}>
        <StopList
          data={data}
          today={today}
          except={editing?.id}
          onStop={(id) => {
            setAsking(null);
            setStopId(id);
            if (asking === 'save') void save(id);
          }}
          onKeep={() => (asking === 'save' ? setAsking(null) : onClose())}
        />
      </Sheet>
    );
  return (
    <Sheet
      visible
      black
      light
      band={<SkyBand state={AMBER} />}
      title={editing ? 'Modifier' : 'Nouvelle habitude'}
      dirty={draftChanged(start, d)}
      onClose={onClose}
      right={<Cancel onPress={onClose} />}
      footer={<Submit label={editing ? 'Enregistrer' : 'Commencer'} enabled={plan.canSave && !saving} onPress={submit} />}>
      <Form d={d} onChange={(p) => setD((x) => ({ ...x, ...p }))} autoFocus={!editing} onSmall={() => {
        const next = toggleSmall(d, was);
        setD(next.draft);
        setWas(next.was);
      }} path={plan.path} say={[stopping && `${stopping.name} s’arrête quand tu commences.`, plan.say].filter(Boolean).join(' ')} />
    </Sheet>
  );
}

function Form({ d, onChange, onSmall, autoFocus, path, say }: { d: HabitDraft; onChange: (p: Partial<HabitDraft>) => void; onSmall: () => void; autoFocus: boolean; path: { done: number; steps: string[] | null; anchored: boolean }; say: string }) {
  const c = useTheme();
  const { width } = useWindowDimensions();
  const step = (by: 1 | -1, off: boolean) => (
    <Pressable onPress={() => onChange({ perWeek: d.perWeek + by })} disabled={off} accessibilityRole="button" accessibilityLabel={by < 0 ? 'Moins souvent' : 'Plus souvent'} accessibilityState={{ disabled: off }} style={({ pressed }) => [styles.step, pressed && styles.pressed]}>
      <LineIcon name={by < 0 ? 'moins' : 'plus'} size={20} color={off ? c.faint : c.textSecondary} />
    </Pressable>
  );
  const digits = (key: 'from' | 'to') => (t: string) => onChange({ [key]: t.replace(/\D/g, '').slice(0, 4) });
  return (
    <View style={styles.form}>
      <TextInput
        value={d.name}
        onChangeText={(name) => onChange({ name })}
        placeholder="Nom"
        placeholderTextColor={c.textSecondary}
        accessibilityLabel="Nom de l’habitude"
        autoFocus={autoFocus}
        maxLength={80}
        returnKeyType="done"
        style={[styles.name, { color: c.text, borderBottomColor: c.faint }]}
      />
      <Line label="Après quoi ?">
        <Input value={d.after} onChangeText={(after) => onChange({ after })} placeholder="facultatif" accessibilityLabel="Après quoi ?" maxLength={40} style={styles.after} />
      </Line>
      <Line label="Objectif">
        <View style={styles.steps}>
          {step(-1, d.perWeek < 2)}
          <Text style={[styles.text, styles.often, { color: c.text }]}>{d.perWeek === 7 ? 'tous les jours' : `${d.perWeek} par semaine`}</Text>
          {step(1, d.perWeek > 6)}
        </View>
      </Line>
      <Pressable onPress={onSmall} accessibilityRole="switch" accessibilityState={{ checked: d.small }} aria-checked={d.small} accessibilityLabel="Démarrer petit" style={({ pressed }) => [styles.line, pressed && styles.pressed]}>
        <View style={styles.flex}>
          <Text style={[styles.text, { color: c.text }]}>Démarrer petit</Text>
          <Text style={[styles.small, { color: c.textSecondary }]}>puis monter jusqu’à l’allure de croisière</Text>
        </View>
        <View style={[styles.track, { borderColor: d.small ? c.text : c.textSecondary }]}>
          <View style={[styles.knob, { backgroundColor: d.small ? c.text : c.textSecondary, alignSelf: d.small ? 'flex-end' : 'flex-start' }]} />
        </View>
      </Pressable>
      {d.small ? (
        <>
          <Line label="Je démarre à">
            <Input value={d.from} onChangeText={digits('from')} placeholder="5" accessibilityLabel="Je démarre à" keyboardType="number-pad" style={styles.number} />
            <Text style={[styles.text, styles.unit, { color: c.text }]}>
              {d.unit}
            </Text>
          </Line>
          <Line label="Allure de croisière">
            <Input value={d.to} onChangeText={digits('to')} placeholder="20" accessibilityLabel="Allure de croisière" keyboardType="number-pad" style={styles.number} />
            <Input value={d.unit} onChangeText={(unit) => onChange({ unit })} placeholder="pages, min" accessibilityLabel="Unité" maxLength={20} autoCapitalize="none" style={styles.unit} />
          </Line>
        </>
      ) : null}
      <View style={styles.path}>
        <PathPreview {...path} width={Math.min(width, MaxContentWidth)} />
      </View>
      <Text accessibilityLiveRegion="polite" style={[styles.say, { color: c.textSecondary }]}>
        {say}
      </Text>
    </View>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  const c = useTheme();
  return (
    <View style={styles.line}>
      <Text style={[styles.text, styles.flex, { color: c.text }]}>{label}</Text>
      {children}
    </View>
  );
}

function Input({ style, ...props }: TextInputProps) {
  const c = useTheme();
  return <TextInput placeholderTextColor={c.textSecondary} returnKeyType="done" {...props} style={[styles.input, { color: c.text }, style]} />;
}

function Cancel({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={14} accessibilityRole="button" accessibilityLabel="Annuler et fermer la fiche">
      <Text style={styles.cancel}>Annuler</Text>
    </Pressable>
  );
}

function Submit({ label, enabled, onPress }: { label: string; enabled: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} disabled={!enabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !enabled }} style={({ pressed }) => [styles.submit, { backgroundColor: enabled ? c.accent : c.backgroundSelected }, pressed && { opacity: 0.7 }]}>
      <Text style={[styles.submitText, { color: enabled ? c.onAccent : c.textSecondary }]}>{label}</Text>
    </Pressable>
  );
}

/** À la 6e habitude (lot 56a) : celles qu'on peut arrêter ; les ancrées n'occupent pas de place. */
export function StopList({ data, today, except, onStop, onKeep }: { data: Data; today: string; except?: string; onStop: (id: string) => void; onKeep: () => void }) {
  const c = useTheme();
  const row = (key: string, label: string, spoken: string, color: string, onPress: () => void) => (
    <Pressable key={key} onPress={onPress} accessibilityRole="button" accessibilityLabel={spoken} style={({ pressed }) => [styles.stop, pressed && styles.pressed]}>
      <Text style={[styles.text, { color }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View>
      <Muted>{'Laquelle tu arrêtes\u00a0? Son historique reste.'}</Muted>
      {placedHabits(data, today)
        .filter((h) => h.id !== except)
        .map((h) => row(h.id, h.name, `Arrêter ${h.name}`, c.text, () => onStop(h.id)))}
      {row('garder', `Aucune, je garde ces ${HABIT_MAX}`, `Aucune, je garde ces ${HABIT_MAX}`, c.textSecondary, onKeep)}
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  flex: { flex: 1, minWidth: 0 },
  // Remonté sous les collines : sur un petit écran, les deux lignes sous le chemin restent lisibles sans défiler.
  form: { marginTop: -Spacing.two },
  name: { minHeight: 52, fontFamily: Display.regular, fontSize: 27, borderBottomWidth: 1, paddingHorizontal: 0, paddingVertical: 6, marginBottom: Spacing.two },
  line: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 48 },
  text: { fontSize: 16, lineHeight: 21 },
  small: { fontSize: 14, lineHeight: 19 },
  input: { minHeight: 44, minWidth: 0, fontSize: 16, textAlign: 'right', paddingHorizontal: 0, paddingVertical: 8 },
  after: { width: '58%' },
  number: { width: 52, fontFamily: Display.medium },
  unit: { width: 96, textAlign: 'right' },
  steps: { flexDirection: 'row', alignItems: 'center', marginRight: -12 },
  step: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  often: { minWidth: 112, textAlign: 'center' },
  track: { width: 46, height: 28, borderRadius: 14, borderWidth: 1.5, padding: 3, justifyContent: 'center' },
  knob: { width: 18, height: 18, borderRadius: 9 },
  path: { marginHorizontal: -Spacing.four, alignItems: 'center' },
  say: { fontSize: 14, lineHeight: 20, minHeight: 40, marginTop: Spacing.one },
  cancel: { fontSize: 14, color: '#D5D1C7' },
  submit: { minHeight: 52, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  submitText: { fontSize: 16, fontFamily: Display.medium },
  stop: { minHeight: 52, justifyContent: 'center' },
});
