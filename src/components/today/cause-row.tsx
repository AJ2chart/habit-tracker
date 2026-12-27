import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { LineIcon } from '@/components/line-icon';
import { Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { CAUSE_MAX, cleanCause, type Cause } from '@/logic';

/** Fond d'une cause choisie : rouge clair très assombri (maquette du lot 45). */
const PICKED = '#3A211C';

/**
 * Causes d'un échec (lot 45a2), sous la croix : une rangée à toucher, plusieurs possibles, qui défile de côté ; « + »
 * pour écrire la sienne ; appui long → « Réglée ». Une cause réglée n'est plus proposée, sauf là où elle est choisie.
 */
export function CauseRow({ name, causes, picked, flush, onPick, onAdd, onSettle }: { name: string; /** Aligné sur la marge de l'écran, pas sous un nom (calendrier d'une habitude) */ flush?: boolean; causes: Cause[]; picked: string[]; onPick: (id: string, on: boolean) => void; onAdd: (text: string) => void; onSettle: (id: string) => void }) {
  const c = useTheme();
  const [draft, setDraft] = useState<string | null>(null);
  const [menu, setMenu] = useState<Panel | null>(null);
  const row = useRef<ComponentRef<typeof ScrollView>>(null);
  const add = () => {
    if (draft && cleanCause(draft)) {
      onAdd(draft);
      row.current?.scrollTo({ x: 0, animated: false }); // la cause écrite arrive en tête de rangée
    }
    setDraft(null);
  };
  return (
    <View>
      <ScrollView
        ref={row}
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.bleed}
        contentContainerStyle={[styles.row, flush && styles.flush]}
        {...({ dataSet: { defile: 'lateral' } } as object)}>
        {causes
          .filter((x) => !x.settledOn || picked.includes(x.id))
          .map((x) => {
            const on = picked.includes(x.id);
            return (
              <Pressable
                key={x.id}
                onPress={() => onPick(x.id, !on)}
                onLongPress={x.settledOn ? undefined : () => setMenu({ title: x.name, actions: [{ icon: 'coche', label: 'Réglée', onPress: () => onSettle(x.id) }] })}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                aria-selected={on}
                accessibilityLabel={`${name}, cause : ${x.name}${x.settledOn ? ', réglée' : ''}`}
                accessibilityHint={x.settledOn ? undefined : 'Appui long : réglée'}
                style={({ pressed }) => [styles.hit, pressed && { opacity: 0.6 }]}>
                <View style={[styles.chip, { borderColor: on ? c.miss : c.faint }, on && { backgroundColor: PICKED }]}>
                  <Text style={[styles.text, { color: on ? c.text : c.textSecondary }]}>{x.name}</Text>
                  {x.settledOn ? <LineIcon name="coche" size={14} color={c.textSecondary} /> : null}
                </View>
              </Pressable>
            );
          })}
        <Pressable
          onPress={() => setDraft(draft === null ? '' : null)}
          accessibilityRole="button"
          accessibilityLabel={`${name} : ajouter une cause`}
          style={({ pressed }) => [styles.hit, pressed && { opacity: 0.6 }]}>
          <View style={[styles.chip, { borderColor: c.faint }]}>
            <LineIcon name="plus" size={16} color={c.textSecondary} />
          </View>
        </Pressable>
      </ScrollView>
      {draft !== null ? (
        <View style={[styles.add, flush && { paddingLeft: 0 }]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={add}
            autoFocus
            maxLength={CAUSE_MAX}
            returnKeyType="done"
            placeholder="Nouvelle cause"
            placeholderTextColor={c.textSecondary}
            accessibilityLabel="Nouvelle cause"
            style={[styles.input, { color: c.text, backgroundColor: c.background, borderColor: c.textSecondary }]}
          />
          <Pressable onPress={add} accessibilityRole="button" accessibilityLabel="Valider la cause" style={({ pressed }) => [styles.ok, { backgroundColor: c.backgroundSelected }, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.okText, { color: c.text }]}>OK</Text>
          </Pressable>
        </View>
      ) : null}
      <ActionPanel panel={menu} onClose={() => setMenu(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  // D'un bord à l'autre de l'écran ; la première cause est sous le nom.
  bleed: { marginHorizontal: -24 },
  row: { paddingLeft: 54, paddingRight: 24, gap: 6 },
  flush: { paddingLeft: 24 },
  hit: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 34, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 10 },
  text: { fontSize: 14, lineHeight: 19 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 30, paddingVertical: 4 },
  input: { flex: 1, minWidth: 0, height: 44, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 0, fontSize: 16 },
  ok: { height: 44, paddingHorizontal: 16, borderRadius: Radius.control, justifyContent: 'center' },
  okText: { fontSize: 15 },
});
