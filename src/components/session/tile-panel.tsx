import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { IntervalEditor } from '@/components/session/exercise-sheet';
import { Button, Chip, Field, Muted, Row, Sheet, TextButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  defaultTiles,
  draftChanged,
  PRESET_MINUTES_MAX,
  PRESET_NAME_MAX,
  presetDraft,
  presetHint,
  removePreset,
  savePresetDraft,
  tileAllowsMinutes,
  type PresetDraft,
  suggestedHabit,
  TILE_NAMES,
  type Habit,
  type TileId,
  type TilePreset,
  type TileSettings,
} from '@/logic';

/**
 * Panneau d'une tuile « Lancer » (appui long sur la tuile, S3) : toucher une ligne la lance une fois sans changer
 * le défaut ; appui long sur une ligne : définir par défaut, modifier, supprimer ; « + Nouveau préréglage » (S3b) ;
 * habitude liée (proposée si une habitude
 * porte le nom de la tuile) ; « Rétablir les préréglages d'origine » en bas.
 */
export function TilePanel({
  tile,
  settings,
  habits,
  onClose,
  onLaunch,
  onChange,
}: {
  tile: TileId;
  settings: TileSettings;
  habits: Habit[];
  onClose: () => void;
  onLaunch: (p: TilePreset) => void;
  onChange: (t: TileSettings) => void;
}) {
  const c = useTheme();
  /** Ligne dont les actions sont ouvertes (appui long) */
  const [actions, setActions] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  /** Préréglage en cours d'édition : id null = nouveau */
  const [editing, setEditing] = useState<{ id: string | null; draft: PresetDraft; start: PresetDraft } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = habits.filter((h) => !h.archived);
  const suggested = settings.habitId ? undefined : suggestedHabit(habits, tile);
  const linked = active.find((h) => h.id === settings.habitId);

  if (editing) {
    const d = editing.draft;
    const set = (patch: Partial<PresetDraft>) => setEditing({ ...editing, draft: { ...d, ...patch } });
    const setBreath = (patch: Partial<PresetDraft['breath']>) => set({ breath: { ...d.breath, ...patch } });
    const save = () => {
      const r = savePresetDraft(settings, tile, d, editing.id, () => `custom-${Date.now().toString(36)}`);
      if (!r.ok) return setError(r.error);
      onChange(r.value);
      setEditing(null);
      setError(null);
    };
    const cancel = () => {
      setEditing(null);
      setError(null);
    };
    return (
      // « Enregistrer » en haut, toujours visible : sur le téléphone, le bas de la feuille pouvait rester hors
      // d'atteinte sans défilement possible (vu au lot 21 avec l'éditeur de respiration).
      <Sheet
        visible
        full
        onClose={cancel}
        dirty={draftChanged(editing.start, d)}
        title={editing.id ? 'Modifier le préréglage' : 'Nouveau préréglage'}
        right={<TextButton label="Enregistrer" accessibilityLabel="Enregistrer le préréglage" onPress={save} />}>
        <Muted>{`Tuile ${TILE_NAMES[tile]}`}</Muted>
        {error ? <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">{error}</Text> : null}
        <Field label="NOM" accessibilityLabel="Nom du préréglage" value={d.name} onChangeText={(name) => set({ name })} placeholder="Ex. 15 min du soir" maxLength={PRESET_NAME_MAX} />
        {tileAllowsMinutes(tile) ? (
          <Row>
            <Chip label="Minuteur" selected={d.mode === 'minutes'} onPress={() => set({ mode: 'minutes' })} style={styles.flex} />
            <Chip label="Séquence" selected={d.mode === 'sequence'} onPress={() => set({ mode: 'sequence' })} style={styles.flex} />
            <Chip label="Respiration" selected={d.mode === 'breath'} onPress={() => set({ mode: 'breath' })} style={styles.flex} />
          </Row>
        ) : null}
        {d.mode === 'breath' && tileAllowsMinutes(tile) ? (
          <>
            <Field label="CYCLES" accessibilityLabel="Nombre de cycles" value={d.breath.cycles} onChangeText={(cycles) => setBreath({ cycles })} keyboardType="number-pad" maxLength={2} placeholder="10" />
            <Row>
              <View style={styles.flex}>
                <Field label="INSPIRE (S)" accessibilityLabel="Secondes pour inspirer" value={d.breath.inhale} onChangeText={(inhale) => setBreath({ inhale })} keyboardType="number-pad" maxLength={2} placeholder="4" />
              </View>
              <View style={styles.flex}>
                <Field label="BLOQUE, PLEIN (S)" accessibilityLabel="Secondes à bloquer poumons pleins" value={d.breath.holdIn} onChangeText={(holdIn) => setBreath({ holdIn })} keyboardType="number-pad" maxLength={2} placeholder="0" />
              </View>
            </Row>
            <Row>
              <View style={styles.flex}>
                <Field label="EXPIRE (S)" accessibilityLabel="Secondes pour expirer" value={d.breath.exhale} onChangeText={(exhale) => setBreath({ exhale })} keyboardType="number-pad" maxLength={2} placeholder="4" />
              </View>
              <View style={styles.flex}>
                <Field label="BLOQUE, VIDE (S)" accessibilityLabel="Secondes à bloquer poumons vides" value={d.breath.holdOut} onChangeText={(holdOut) => setBreath({ holdOut })} keyboardType="number-pad" maxLength={2} placeholder="0" />
              </View>
            </Row>
            <Muted>Bloque à 0 : pas de pause. Un cercle guide la respiration, sans son ni vibration.</Muted>
          </>
        ) : d.mode === 'minutes' && tileAllowsMinutes(tile) ? (
          <Field
            label="DURÉE (MINUTES)"
            accessibilityLabel="Durée en minutes du préréglage"
            value={d.minutes}
            onChangeText={(minutes) => set({ minutes })}
            keyboardType="number-pad"
            maxLength={String(PRESET_MINUTES_MAX).length}
            placeholder="10"
          />
        ) : (
          <IntervalEditor of="du préréglage" value={d.intervals} onChange={(intervals) => set({ intervals })} onPreset={(name, intervals) => set({ intervals, name: d.name.trim() ? d.name : name })} />
        )}
        {d.mode === 'sequence' || !tileAllowsMinutes(tile) ? <Muted>Durées : 1:30, 90 ou 1 min 30.</Muted> : null}
        <Button label="Annuler" variant="ghost" onPress={cancel} />
      </Sheet>
    );
  }

  return (
    <Sheet visible onClose={onClose} title={TILE_NAMES[tile]}>
      <View>
        {settings.presets.map((p, i) => {
          const isDefault = p.id === settings.defaultId;
          return (
            <View key={p.id} style={[styles.item, i > 0 && { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Lancer ${p.name}, ${presetHint(p)}${isDefault ? ', par défaut' : ''}`}
                accessibilityHint="Appui long : définir par défaut, modifier ou supprimer"
                onPress={() => onLaunch(p)}
                onLongPress={() => setActions(actions === p.id ? null : p.id)}
                delayLongPress={450}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
                  {p.name}
                </Text>
                <Text style={[styles.hint, { color: c.textSecondary }]}>{presetHint(p)}</Text>
                {isDefault ? <Text style={[styles.badge, { color: c.accent, borderColor: c.accent }]}>par défaut</Text> : null}
              </Pressable>
              {actions === p.id ? (
                <View style={styles.actions}>
                  {isDefault ? null : (
                    <Button
                      label="Par défaut"
                      accessibilityLabel={`Définir ${p.name} par défaut`}
                      variant="small"
                      onPress={() => {
                        onChange({ ...settings, defaultId: p.id });
                        setActions(null);
                      }}
                    />
                  )}
                  <Button
                    label="Modifier"
                    accessibilityLabel={`Modifier le préréglage ${p.name}`}
                    variant="small"
                    onPress={() => {
                      setEditing({ id: p.id, draft: presetDraft(tile, p), start: presetDraft(tile, p) });
                      setActions(null);
                    }}
                  />
                  {settings.presets.length > 1 ? (
                    <Button
                      label="Supprimer"
                      accessibilityLabel={`Supprimer le préréglage ${p.name}`}
                      variant="small"
                      onPress={() => {
                        onChange(removePreset(settings, p.id));
                        setActions(null);
                      }}
                    />
                  ) : null}
                  <Button label="Annuler" variant="small" onPress={() => setActions(null)} />
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Nouveau préréglage ${TILE_NAMES[tile]}`}
        onPress={() => {
          setEditing({ id: null, draft: presetDraft(tile), start: presetDraft(tile) });
          setActions(null);
        }}
        style={({ pressed }) => [styles.add, { borderColor: c.line }, pressed && styles.pressed]}>
        <Text style={[styles.addText, { color: c.text }]}>+ Nouveau préréglage</Text>
      </Pressable>
      <Muted>Appui long sur une ligne : définir par défaut, modifier, supprimer. Ce qui est déjà fait reste dans l’Analyse.</Muted>

      <Text style={[styles.kicker, { color: c.textSecondary }]}>HABITUDE LIÉE</Text>
      {suggested ? (
        <View style={styles.suggest}>
          <Text style={[styles.suggestText, { color: c.text }]}>{`Lier à l’habitude « ${suggested.name} » ?`}</Text>
          <Button label="Lier" accessibilityLabel={`Lier à l’habitude ${suggested.name}`} variant="small" onPress={() => onChange({ ...settings, habitId: suggested.id })} />
        </View>
      ) : null}
      <Row style={styles.chips}>
        <Chip label="Aucune" selected={!linked} onPress={() => onChange({ ...settings, habitId: null })} accessibilityLabel="Habitude liée : aucune" />
        {active.map((h) => (
          <Chip key={h.id} label={h.name} selected={linked?.id === h.id} onPress={() => onChange({ ...settings, habitId: h.id })} accessibilityLabel={`Habitude liée : ${h.name}`} />
        ))}
      </Row>
      <Muted>{linked ? `« ${linked.name} » est cochée quand tu finis une pratique de cette tuile.` : 'La durée faite est enregistrée même sans habitude liée.'}</Muted>

      {confirmReset ? (
        <View style={styles.confirm}>
          <Muted>Les préréglages de cette tuile reviennent à ceux d’origine. L’habitude liée et ce qui est déjà fait restent.</Muted>
          <Row>
            <Button label="Annuler" variant="ghost" onPress={() => setConfirmReset(false)} style={styles.flex} />
            <Button
              label="Rétablir"
              onPress={() => {
                onChange({ ...defaultTiles()[tile], habitId: settings.habitId });
                setConfirmReset(false);
              }}
              style={styles.flex}
            />
          </Row>
        </View>
      ) : (
        <View style={styles.reset}>
          <TextButton label="Rétablir les préréglages d’origine" onPress={() => setConfirmReset(true)} />
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  item: { paddingVertical: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 52 },
  name: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '600' },
  hint: { fontSize: 14 },
  badge: { fontSize: 12, fontWeight: '600', borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, paddingBottom: Spacing.two },
  pressed: { opacity: 0.6 },
  kicker: { fontSize: 12, fontWeight: '500', letterSpacing: 1, marginTop: Spacing.two },
  suggest: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  suggestText: { flex: 1, minWidth: 0, fontSize: 15 },
  chips: { flexWrap: 'wrap' },
  confirm: { gap: Spacing.one },
  add: { minHeight: 44, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  addText: { fontSize: 15 },
  error: { fontSize: 14, lineHeight: 20 },
  reset: { alignItems: 'center', paddingVertical: Spacing.two },
});
