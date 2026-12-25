import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SortableList } from '@/components/sortable-list';
import { Button, Card, Chip, MenuRow, Muted, Row, Sheet, TextButton } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  CHECKIN_STEP,
  habitStep,
  INTERVAL_PRESETS,
  morningChecklist,
  moveItem,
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
  type PresetId,
  type RecurringRule,
  type RoutineStep,
  type TileId,
  type TileSettings,
} from '@/logic';

/** Durées proposées pour une habitude minutée ; 0 = pas de minuteur. */
const STEP_MINUTES = [0, 5, 10, 15, 20, 30];

/**
 * Réglages › Matin, la routine (lot 44a) : ses étapes dans l'ordre (poignée pour déplacer, toucher pour régler ou
 * retirer), puis « Ajouter une étape ». Chaque changement est enregistré tout de suite.
 */
export function RoutineCard({ data, today, tiles, steps, onChange, onDragChange }: { data: Data; today: DayKey; tiles: Record<TileId, TileSettings>; steps: RoutineStep[]; onChange: (s: RoutineStep[]) => void; onDragChange: (dragging: boolean) => void }) {
  const c = useTheme();
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  /** Étapes qui existent encore (habitude non archivée, modèle présent), avec leur nom. */
  const items = morningChecklist(data, today, { routine: steps });
  const shown = items.map((i) => ({ item: i, step: steps.find((s) => s.id === i.key)! }));
  const list = shown.map((x) => x.step);
  const open = shown.find((x) => x.step.id === openId);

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
        <Sheet visible onClose={() => setAdding(false)} title="Ajouter une étape">
          {has(CHECKIN_STEP.id) ? null : <MenuRow label="Check-in" onPress={() => add(CHECKIN_STEP)} />}
          {TILE_IDS.map((t) => {
            const presets = tiles[t].presets.filter((p) => !has(`practice-${practiceKey(t, p.id)}`));
            return presets.length ? (
              <View key={t} style={styles.group}>
                <Muted>{TILE_NAMES[t]}</Muted>
                <Row style={{ flexWrap: 'wrap' }}>
                  {presets.map((p) => (
                    <Chip
                      key={p.id}
                      label={presetHint(p) === p.name || p.short ? p.name : `${p.name} · ${presetHint(p)}`}
                      accessibilityLabel={`Ajouter ${TILE_NAMES[t]}, ${p.name}`}
                      onPress={() => add(practiceStep(tiles, practiceKey(t, p.id)))}
                    />
                  ))}
                </Row>
              </View>
            ) : null;
          })}
          {models.length ? (
            <View style={styles.group}>
              <Muted>Séances</Muted>
              <Row style={{ flexWrap: 'wrap' }}>
                {models.map((p) => (
                  <Chip key={p.id} label={p.name} accessibilityLabel={`Ajouter la séance ${p.name}`} onPress={() => add(sessionStep(p.id))} />
                ))}
              </Row>
            </View>
          ) : null}
          {habits.length ? (
            <View style={styles.group}>
              <Muted>Habitudes</Muted>
              <Row style={{ flexWrap: 'wrap' }}>
                {habits.map((h) => (
                  <Chip key={h.id} label={h.name} accessibilityLabel={`Ajouter l’habitude ${h.name}`} onPress={() => add(habitStep(h.id))} />
                ))}
              </Row>
            </View>
          ) : null}
        </Sheet>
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
  group: { gap: Spacing.one },
  duplicate: { gap: 4, paddingTop: Spacing.one },
  actions: { flexDirection: 'row', gap: Spacing.four, minHeight: 44, alignItems: 'center' },
});
