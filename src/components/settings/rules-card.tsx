import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Card, Muted, TextButton } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ruleLabel, type RecurringRule } from '@/logic';

/** Tâches répétées en cours, avec arrêt (confirmé) : les jours passés restent dans l'historique. */
export function RulesCard({ rules, onStop }: { rules: RecurringRule[]; onStop: (id: string) => void }) {
  const c = useTheme();
  const [confirm, setConfirm] = useState<string | null>(null);
  if (!rules.length)
    return (
      <Card title="Tâches répétées">
        <Muted>Aucune tâche répétée en cours. Une répétition se crée dans la fiche d’un bloc.</Muted>
      </Card>
    );
  return (
    <Card title={`Tâches répétées · ${rules.length}`}>
      {rules.map((r, i) => (
        <View key={r.id} style={[styles.rule, i > 0 && { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth }]}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: c.text }]}>{r.title}</Text>
              <Muted>{`${ruleLabel(r)} · ${r.start}–${r.end}`}</Muted>
            </View>
            {confirm === r.id ? null : <TextButton label="Arrêter" onPress={() => setConfirm(r.id)} accessibilityLabel={`Arrêter la répétition de ${r.title}`} />}
          </View>
          {confirm === r.id ? (
            // Ce que fait `stopRule` : aujourd'hui compris, sauf les blocs déjà faits ou avec leur propre description.
            <>
              <Muted>Elle disparaît d’aujourd’hui et des jours à venir. Ce qui est déjà fait, ou qui a sa propre description, reste.</Muted>
              <View style={styles.actions}>
                <TextButton label="Annuler" color={c.text} onPress={() => setConfirm(null)} accessibilityLabel={`Annuler : garder la répétition de ${r.title}`} />
                <TextButton
                  label="Arrêter"
                  color={c.miss}
                  onPress={() => {
                    onStop(r.id);
                    setConfirm(null);
                  }}
                  accessibilityLabel={`Arrêter pour de bon : ${r.title}`}
                />
              </View>
            </>
          ) : null}
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  rule: { paddingVertical: 8, gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 32, minHeight: 32, alignItems: 'center' },
  title: { fontSize: 15, fontWeight: '500' },
});
