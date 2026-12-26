import { StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { useTheme } from '@/hooks/use-theme';
import type { HabitState } from '@/logic';

/** Case carrée d'une tâche ou d'une habitude : ✓ fait (jaune), ✕ échec (rouge clair), vide = pas noté. */
export function Box({ state }: { state: HabitState }) {
  const c = useTheme();
  const border = state === 'fait' ? c.accent : state === 'echec' ? c.miss : c.textSecondary;
  return (
    <View style={[styles.box, { borderColor: border }, state === 'fait' && { backgroundColor: c.accent }]}>
      {state ? <LineIcon name={state === 'fait' ? 'coche' : 'croix'} size={14} color={state === 'fait' ? c.onAccent : c.miss} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
