import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Chip, Muted, Row, Sheet, TextButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  defaultTiles,
  presetHint,
  removePreset,
  suggestedHabit,
  TILE_NAMES,
  type Habit,
  type TileId,
  type TilePreset,
  type TileSettings,
} from '@/logic';

/**
 * Panneau d'une tuile « Lancer » (appui long sur la tuile, S3) : toucher une ligne la lance une fois sans changer
 * le défaut ; appui long sur une ligne : définir par défaut, supprimer ; habitude liée (proposée si une habitude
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
  const active = habits.filter((h) => !h.archived);
  const suggested = settings.habitId ? undefined : suggestedHabit(habits, tile);
  const linked = active.find((h) => h.id === settings.habitId);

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
                accessibilityHint="Appui long : définir par défaut ou supprimer"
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
      <Muted>Appui long sur une ligne : définir par défaut, supprimer. Ce qui est déjà fait reste dans l’Analyse.</Muted>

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
  kicker: { fontSize: 12, fontWeight: '700', letterSpacing: 1, marginTop: Spacing.two },
  suggest: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  suggestText: { flex: 1, minWidth: 0, fontSize: 15 },
  chips: { flexWrap: 'wrap' },
  confirm: { gap: Spacing.one },
  reset: { alignItems: 'center', paddingVertical: Spacing.two },
});
