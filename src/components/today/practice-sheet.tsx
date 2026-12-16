import { StyleSheet, View } from 'react-native';

import { Button, Muted, Sheet } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { presetHint, TILE_NAMES, whenLabel, type Slot, type TileId, type TilePreset } from '@/logic';

/**
 * Lot 18 : détail d'un bloc avec pratique (toucher son rond sur Aujourd'hui) : la pratique et sa durée, « Lancer »
 * (minuteur ou intervalles du préréglage), « Modifier le bloc ». Le bloc est coché à la fin de la pratique.
 */
export function PracticeSheet({
  slot,
  practice,
  onClose,
  onLaunch,
  onEditBlock,
}: {
  slot: Slot | null;
  practice: { tile: TileId; preset: TilePreset } | null;
  onClose: () => void;
  onLaunch: () => void;
  onEditBlock: () => void;
}) {
  if (!slot || !practice) return null;
  const what = `${TILE_NAMES[practice.tile]} · ${practice.preset.name}`;
  return (
    <Sheet visible onClose={onClose} title={slot.title}>
      <Muted>{[whenLabel({ ...slot, untimed: !!slot.untimed }), slot.done ? 'Fait' : ''].filter(Boolean).join(' · ')}</Muted>
      {/* Durée ajoutée seulement si le nom du préréglage ne la dit pas déjà (« 10 min »). */}
      <Muted>{presetHint(practice.preset) === practice.preset.name ? what : `${what} · ${presetHint(practice.preset)}`}</Muted>
      <View style={styles.col}>
        <Button label="Lancer" accessibilityLabel={`Lancer : ${what}`} onPress={onLaunch} />
        <Button label="Modifier le bloc" variant="ghost" onPress={onEditBlock} />
      </View>
      <Muted>À la fin, le bloc est coché et la pratique compte dans l’Analyse. Quitter avant la fin n’enregistre rien.</Muted>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  col: { gap: Spacing.two },
});
