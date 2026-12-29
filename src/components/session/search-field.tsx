import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { NoteSymbol } from '@/components/notepad/note-icon';
import { useTheme } from '@/hooks/use-theme';
import { NAME_MAX } from '@/logic';

/** Recherche d'un exercice (lots 57a et 57e1) : un trait dessous, blanc dès qu'on écrit, et la croix qui efface. */
export function SearchField({ value, onChange, on, placeholder, label }: { value: string; onChange: (v: string) => void; /** La liste montre ce qui est cherché */ on: boolean; placeholder: string; label: string }) {
  const c = useTheme();
  return (
    <View style={[styles.search, { borderBottomColor: on ? c.text : c.faint }]}>
      <NoteSymbol name="search" size={22} color={c.textSecondary} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={c.textSecondary}
        accessibilityLabel={label}
        autoCorrect={false}
        returnKeyType="done"
        maxLength={NAME_MAX}
        style={[styles.input, { color: c.text }]}
      />
      {value ? (
        <Pressable onPress={() => onChange('')} accessibilityRole="button" accessibilityLabel="Effacer la recherche" style={styles.clear}>
          <LineIcon name="croix" size={18} color={c.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderBottomWidth: 1, marginTop: 14, marginBottom: 10 },
  input: { flex: 1, minWidth: 0, height: 52, padding: 0, fontSize: 16, outlineStyle: 'solid', outlineWidth: 0 },
  clear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
