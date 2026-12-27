import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { SortableList } from '@/components/sortable-list';
import { Glyph, rowStyles } from '@/components/today/activity-parts';
import { FULL_TITLE, StopHabitList } from '@/components/today/sheets';
import { SkyScreen } from '@/components/today/sky-screen';
import { Button, Card, Chip, Muted, Row, Sheet, TextButton } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  CHECKIN_STEP,
  fold,
  habitsFull,
  habitStep,
  INTERVAL_PRESETS,
  morningChecklist,
  moveItem,
  nameIcon,
  practiceKey,
  practiceStep,
  presetHint,
  ruleLabel,
  sessionModels,
  sessionStep,
  slotTimeLabel,
  TILE_IDS,
  TILE_NAMES,
  type Data,
  type DayKey,
  type Habit,
  type PresetId,
  type Program,
  type RecurringRule,
  type RoutineStep,
  type TileId,
  type TilePreset,
  type TileSettings,
} from '@/logic';

/** Durées proposées pour une habitude minutée ; 0 = pas de minuteur. */
const STEP_MINUTES = [0, 5, 10, 15, 20, 30];

/**
 * Réglages › Matin, la routine (lot 44a) : ses étapes dans l'ordre (poignée pour déplacer, toucher pour régler ou
 * retirer), puis « Ajouter une étape ». Chaque changement est enregistré tout de suite.
 */
export function RoutineCard({ data, today, tiles, steps, onChange, onNewHabit, onDragChange }: { data: Data; today: DayKey; tiles: Record<TileId, TileSettings>; steps: RoutineStep[]; onChange: (s: RoutineStep[]) => void; onNewHabit: (name: string, stopId?: string) => Promise<string>; onDragChange: (dragging: boolean) => void }) {
  const c = useTheme();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  /** Étapes qui existent encore (habitude non archivée, modèle présent), avec leur nom. */
  const items = morningChecklist(data, today, { routine: steps });
  const shown = items.map((i) => ({ item: i, step: steps.find((s) => s.id === i.key)! }));
  const list = shown.map((x) => x.step);
  const open = shown.find((x) => x.step.id === openId);

  /** Habitude à créer alors qu'il y en a déjà 5 (lot 56a) : attend de savoir laquelle arrêter */
  const [waiting, setWaiting] = useState<string | null>(null);
  const create = (name: string, stopId?: string) => {
    setWaiting(null);
    setAdding(false);
    void onNewHabit(name, stopId).then((id) => onChange([...list.filter((s) => s.id !== `habit-${stopId}`), habitStep(id)]));
  };

  const add = (s: RoutineStep | null) => {
    setAdding(false);
    if (s) onChange([...list, s]);
  };
  const has = (id: string) => list.some((s) => s.id === id);
  const habits = data.habits.filter((h) => !h.archived && !has(`habit-${h.id}`));
  const models = sessionModels(data).filter((p) => !has(`session-${p.id}`));

  const habit = open?.step.kind === 'habit' ? open.step : null;
  const setHabit = (extra: { minutes?: number; preset?: PresetId }) => habit && onChange(list.map((s) => (s.id === habit.id ? habitStep(habit.habitId, extra) : s)));

  return (
    <Card title="Routine du matin">
      <Muted>Une seule activité, ses étapes dans l’ordre. Appui long sur ≡ pour déplacer, toucher pour régler ou retirer.</Muted>
      <SortableList
        items={shown}
        keyOf={(x) => x.step.id}
        gap={8}
        onDragChange={onDragChange}
        onMove={(from, to) => onChange(moveItem(list, from, to))}
        handleLabel={(x) => `Déplacer l’étape ${x.item.label}`}
        renderItem={(x, i, handle, lifted) => (
          <View style={[styles.row, { borderColor: lifted ? c.accent : c.line, backgroundColor: c.backgroundElement }]}>
            {handle(<Text style={[styles.grip, { color: lifted ? c.accent : c.textSecondary }]}>≡</Text>)}
            <Pressable
              onPress={() => setOpenId(x.step.id)}
              accessibilityRole="button"
              accessibilityLabel={`Étape ${i + 1}, ${x.item.label}. Régler`}
              style={({ pressed }) => [styles.body, pressed && { opacity: 0.6 }]}>
              <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
                {x.item.label}
              </Text>
              {x.item.hint ? (
                <Text style={[styles.hint, { color: c.textSecondary }]} numberOfLines={1}>
                  {x.item.hint}
                </Text>
              ) : null}
            </Pressable>
            <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
          </View>
        )}
      />
      {shown.length ? null : <Muted>Aucune étape : la routine ne s’affiche pas.</Muted>}
      <Button label="+ Ajouter une étape" variant="ghost" onPress={() => setAdding(true)} />

      {adding ? (
        <AddStepScreen
          tiles={tiles}
          has={has}
          models={models}
          habits={habits}
          onAdd={add}
          onNewHabit={(name) => {
            // Une habitude du même nom existe déjà : elle est reprise, pas créée en double.
            const known = data.habits.find((h) => !h.archived && fold(h.name) === fold(name));
            if (known) return add(has(`habit-${known.id}`) ? null : habitStep(known.id));
            if (habitsFull(data)) setWaiting(name);
            else create(name);
          }}
          onClose={() => setAdding(false)}
          sheets={
            <Sheet visible={waiting != null} onClose={() => setWaiting(null)} light title={FULL_TITLE}>
              <StopHabitList data={data} onStop={(id) => waiting && create(waiting, id)} />
            </Sheet>
          }
        />
      ) : null}

      {open ? (
        <Sheet visible onClose={() => setOpenId(null)} title={open.item.label}>
          {open.item.hint ? <Muted>{open.item.hint}</Muted> : null}
          {habit ? (
            <>
              <Muted>Minuteur</Muted>
              <Row style={{ flexWrap: 'wrap' }}>
                {STEP_MINUTES.map((m) => (
                  <Chip
                    key={m}
                    label={m ? `${m} min` : 'Aucun'}
                    accessibilityLabel={`Minuteur de ${open.item.label} : ${m ? `${m} min` : 'aucun'}`}
                    selected={(habit.minutes ?? 0) === m}
                    onPress={() => setHabit(m ? { minutes: m } : {})}
                  />
                ))}
              </Row>
              <Muted>Ou une séquence d’intervalles</Muted>
              <Row style={{ flexWrap: 'wrap' }}>
                {[undefined, ...INTERVAL_PRESETS].map((p) => (
                  <Chip
                    key={p?.id ?? 'aucune'}
                    label={p?.name ?? 'Aucune'}
                    accessibilityLabel={`Séquence de ${open.item.label} : ${p?.name ?? 'Aucune'}`}
                    selected={habit.preset === p?.id}
                    onPress={() => setHabit(p ? { preset: p.id } : { minutes: habit.minutes })}
                  />
                ))}
              </Row>
            </>
          ) : null}
          <Button
            label="Retirer de la routine"
            variant="ghost"
            onPress={() => {
              setOpenId(null);
              onChange(list.filter((s) => s.id !== open.step.id));
            }}
          />
        </Sheet>
      ) : null}
    </Card>
  );
}

/**
 * « Ajouter une étape » (lot 54a) : une ligne par pratique (ses préréglages dessous s'il y en a plusieurs), séance ou
 * habitude. « Nouvelle habitude » la crée et l'ajoute à la routine d'un coup.
 */
function AddStepScreen({
  tiles,
  has,
  models,
  habits,
  onAdd,
  onNewHabit,
  onClose,
  sheets,
}: {
  tiles: Record<TileId, TileSettings>;
  /** L'étape est déjà dans la routine */
  has: (id: string) => boolean;
  models: Program[];
  habits: Habit[];
  onAdd: (s: RoutineStep | null) => void;
  onNewHabit: (name: string) => void;
  onClose: () => void;
  /** Fiche ouverte d'ici, dans cette fenêtre : le nom écrit reste si on la ferme */
  sheets: ReactNode;
}) {
  const c = useTheme();
  const [tile, setTile] = useState<TileId | null>(null);
  /** Nom de l'habitude à créer ; null : champ fermé */
  const [name, setName] = useState<string | null>(null);
  const presetsOf = (t: TileId) => tiles[t].presets.filter((p) => !has(`practice-${practiceKey(t, p.id)}`));
  const practices = TILE_IDS.filter((t) => presetsOf(t).length);
  const create = () => name?.trim() && onNewHabit(name.trim());
  const presetRow = (t: TileId, p: TilePreset, sub: boolean) => (
    <StepRow
      key={p.id}
      icon={sub ? undefined : <Glyph icon={t} color={c.textSecondary} />}
      label={sub ? (presetHint(p) === p.name || p.short ? p.name : `${p.name} · ${presetHint(p)}`) : TILE_NAMES[t]}
      spoken={`Ajouter ${TILE_NAMES[t]}, ${p.name}`}
      onPress={() => onAdd(practiceStep(tiles, practiceKey(t, p.id)))}
    />
  );
  return (
    <SkyScreen
      visible
      plain
      sub="Routine du matin"
      title="Ajouter une étape"
      quit="Fermer"
      quitLabel="Fermer Ajouter une étape"
      onClose={onClose}
      footer={name != null ? <Button label="Ajouter à la routine" disabled={!name.trim()} onPress={create} style={styles.addNew} /> : undefined}>
      {has(CHECKIN_STEP.id) ? null : <StepRow icon={<Glyph icon="checkin" color={c.textSecondary} />} label="Check-in" spoken="Check-in" onPress={() => onAdd(CHECKIN_STEP)} />}
      {practices.length ? <GroupTitle text="Pratiques" /> : null}
      {practices.map((t) => {
        const presets = presetsOf(t);
        if (presets.length === 1) return presetRow(t, presets[0], false);
        const open = tile === t;
        return (
          <View key={t}>
            <StepRow
              icon={<Glyph icon={t} color={c.textSecondary} />}
              label={TILE_NAMES[t]}
              spoken={`${TILE_NAMES[t]}, ${presets.length} choix`}
              expanded={open}
              onPress={() => setTile(open ? null : t)}
            />
            {open ? presets.map((p) => presetRow(t, p, true)) : null}
          </View>
        );
      })}
      {models.length ? <GroupTitle text="Séances" /> : null}
      {models.map((p) => (
        <StepRow key={p.id} icon={<Glyph icon="seance" color={c.textSecondary} />} label={p.name} spoken={`Ajouter la séance ${p.name}`} onPress={() => onAdd(sessionStep(p.id))} />
      ))}
      <GroupTitle text="Habitudes" />
      {habits.map((h) => (
        <StepRow key={h.id} icon={<Glyph icon={nameIcon(h.name) ?? 'tache'} color={c.textSecondary} />} label={h.name} spoken={`Ajouter l’habitude ${h.name}`} onPress={() => onAdd(habitStep(h.id))} />
      ))}
      <StepRow icon={<LineIcon name="plus" color={c.textSecondary} />} label="Nouvelle habitude" spoken="Nouvelle habitude" expanded={name != null} chevron={false} onPress={() => setName(name == null ? '' : null)} />
      {name != null ? (
        <TextInput
          autoFocus
          value={name}
          onChangeText={setName}
          onSubmitEditing={create}
          returnKeyType="done"
          placeholder="Boire de l’eau"
          placeholderTextColor={c.textSecondary}
          accessibilityLabel="Nom de la nouvelle habitude"
          style={[styles.newInput, { color: c.text, borderBottomColor: c.faint }]}
        />
      ) : null}
      {sheets}
    </SkyScreen>
  );
}

function GroupTitle({ text }: { text: string }) {
  const c = useTheme();
  return <Text style={[styles.groupTitle, { color: c.textSecondary }]}>{text}</Text>;
}

function StepRow({ icon, label, spoken, expanded, chevron = true, onPress }: { icon?: ReactNode; label: string; spoken: string; expanded?: boolean; chevron?: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={spoken}
      aria-expanded={expanded}
      accessibilityState={expanded == null ? undefined : { expanded }}
      style={({ pressed }) => [rowStyles.line, pressed && { opacity: 0.6 }]}>
      <View style={rowStyles.icon}>{icon}</View>
      <Text style={[rowStyles.title, styles.stepName, { color: c.text }]}>{label}</Text>
      {expanded != null && chevron ? <LineIcon name={expanded ? 'haut' : 'bas'} color={c.textSecondary} /> : null}
    </Pressable>
  );
}

/** Blocs répétés qui font la même chose qu'une étape : proposer de les arrêter, jamais sans demander (lot 44a). */
export function DuplicatesCard({ list, onStop, onKeep }: { list: { rule: RecurringRule; step: string }[]; onStop: (r: RecurringRule) => void; onKeep: (r: RecurringRule) => void }) {
  const c = useTheme();
  if (!list.length) return null;
  return (
    <Card title="En double avec la routine">
      <Muted>Ces blocs répétés font la même chose qu’une étape. Si tu les arrêtes, ils ne reviennent plus ; ce qui est déjà fait reste dans l’historique.</Muted>
      {list.map(({ rule, step }) => (
        <View key={rule.id} style={styles.duplicate}>
          <Text style={[styles.name, { color: c.text }]}>{rule.title}</Text>
          <Muted>{`${ruleLabel(rule)} · ${slotTimeLabel({ start: rule.start, end: rule.end, untimed: rule.untimed })} · étape « ${step} »`}</Muted>
          <View style={styles.actions}>
            <TextButton label="Arrêter ce bloc" accessibilityLabel={`Arrêter le bloc répété ${rule.title}`} onPress={() => onStop(rule)} />
            <TextButton label="Le garder" accessibilityLabel={`Garder le bloc répété ${rule.title}`} color={c.textSecondary} onPress={() => onKeep(rule)} />
          </View>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 56, borderWidth: 1, borderRadius: Radius.control, paddingRight: Spacing.two },
  grip: { fontSize: 22, width: 44, textAlign: 'center', lineHeight: 56 },
  body: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center', paddingVertical: Spacing.one, gap: 2 },
  name: { fontSize: 15, fontWeight: '500' },
  hint: { fontSize: 13 },
  chevron: { fontSize: 22 },
  groupTitle: { fontSize: 14, lineHeight: 18, paddingTop: 16, paddingBottom: 4 },
  stepName: { flex: 1, minWidth: 0 },
  newInput: { minHeight: 44, fontSize: 16, paddingHorizontal: 0, paddingVertical: 10, borderBottomWidth: 1 },
  addNew: { minHeight: 52, borderRadius: Radius.big },
  duplicate: { gap: 4, paddingTop: Spacing.one },
  actions: { flexDirection: 'row', gap: Spacing.four, minHeight: 44, alignItems: 'center' },
});
