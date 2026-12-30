import { useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';

import { Display } from '@/constants/theme';
import { useAutoGrow } from '@/hooks/use-auto-grow';
import { useTheme } from '@/hooks/use-theme';
import { NAME_MAX } from '@/logic';

/** Nom modifiable sur place, en grand titre (fiche d'un exercice, d'une séance hors programme) ; sur plusieurs lignes s'il est long. */
export function NameField({ value, onChange, onDone, label }: { value: string; onChange: (v: string) => void; /** Champ quitté */ onDone?: () => void; label: string }) {
  const c = useTheme();
  const field = useAutoGrow(value, 50, 170);
  const [typing, setTyping] = useState(false);
  return (
    <TextInput
      ref={field}
      value={value}
      onChangeText={(t) => onChange(t.replace(/\s*\n\s*/g, ' '))}
      onFocus={() => setTyping(true)}
      onBlur={() => {
        setTyping(false);
        onDone?.();
      }}
      accessibilityLabel={label}
      autoCorrect={false}
      maxLength={NAME_MAX}
      multiline
      submitBehavior="blurAndSubmit"
      returnKeyType="done"
      style={[styles.name, { color: c.text, borderBottomColor: typing ? c.text : c.faint }]}
    />
  );
}

const styles = StyleSheet.create({
  name: { fontFamily: Display.medium, fontSize: 32, lineHeight: 38, letterSpacing: -0.3, minHeight: 50, paddingHorizontal: 0, paddingTop: 4, paddingBottom: 7, marginTop: 14, marginBottom: 10, borderBottomWidth: 1, textAlignVertical: 'top', outlineStyle: 'solid', outlineWidth: 0 },
});
