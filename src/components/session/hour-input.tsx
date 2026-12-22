import { StyleSheet, TextInput } from 'react-native';

import { Display, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { formatHourInput } from '@/logic';

/**
 * Heure des séances d'un jour (import d'un programme, feuille « Heures ») : clavier des chiffres, deux-points placés
 * d'eux-mêmes (« 1830 » → « 18:30 »), « --:-- » quand le champ est vide (= sans heure fixe).
 */
export function HourInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const c = useTheme();
  return (
    <TextInput
      accessibilityLabel={label}
      value={value}
      onChangeText={(t) => onChange(formatHourInput(t))}
      placeholder="--:--"
      placeholderTextColor={c.textSecondary}
      keyboardType="number-pad"
      maxLength={5}
      style={[styles.time, { color: c.text, borderColor: c.line }]}
    />
  );
}

const styles = StyleSheet.create({
  time: { width: 76, minHeight: 44, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 8, fontSize: 16, textAlign: 'center', fontFamily: Display.medium },
});
