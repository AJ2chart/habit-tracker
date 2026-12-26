import { StyleSheet, Text, View } from 'react-native';

import { Button, Sheet } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { catchUpQuestion, type DayKey, type Slot } from '@/logic';

/** Lot 48d : une séance du même type vient d'être ratée ; la rattraper la déplace, au lieu d'en compter une de plus. */
export function CatchUpSheet({ missed, today, onYes, onNo, onClose }: { missed: Slot; today: DayKey; onYes: () => void; onNo: () => void; onClose: () => void }) {
  const c = useTheme();
  return (
    <Sheet visible onClose={onClose} title="Séance pas faite">
      <Text style={[styles.text, { color: c.text }]}>{catchUpQuestion(missed, today)}</Text>
      <View style={styles.col}>
        <Button label="Oui, la rattraper" onPress={onYes} />
        <Button label="Non, une de plus" variant="ghost" onPress={onNo} />
        <Button label="Annuler" variant="ghost" onPress={onClose} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  col: { gap: Spacing.two },
  text: { fontSize: 16, lineHeight: 22 },
});
