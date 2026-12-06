import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Button, Card, Muted, Row } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { addDays, exerciseSummary, formatDayShort, type Plan, type Program } from '@/logic';

/**
 * Sport (Réglages) : modèles de séance (ouverts dans l'éditeur plein écran) et programmes importés,
 * avec « Retirer ce programme » (ses blocs à venir partent, les séances faites restent).
 */
export function ProgramsCard({ programs, imports, onRemovePlan }: { programs: Program[]; imports: Plan[]; onRemovePlan: (id: string) => Promise<void> }) {
  const c = useTheme();
  const [confirm, setConfirm] = useState<string | null>(null);
  // Les copies « juste aujourd'hui » sont propres à un bloc : jamais listées.
  const models = programs.filter((p) => !p.archived && !p.sourceId);
  const plans = imports.filter((p) => !p.removed);
  return (
    <Card title="Sport">
      <Muted>Un modèle se lie à un bloc Séance : l’écran Séance enchaîne ses séries et ses repos.</Muted>
      {models.map((p) => (
        <Pressable
          key={p.id}
          onPress={() => router.push({ pathname: '/modele', params: { id: p.id } })}
          accessibilityRole="button"
          accessibilityLabel={`Modifier le modèle ${p.name}`}
          style={({ pressed }) => [styles.item, { borderTopColor: c.line }, pressed && { opacity: 0.6 }]}>
          <View style={styles.flex}>
            <Text style={[styles.itemName, { color: c.text }]}>{p.name}</Text>
            <Text style={[styles.itemMeta, { color: c.textSecondary }]} numberOfLines={2}>
              {p.exercises.map((e) => `${e.name} ${exerciseSummary(e)}`).join(' · ')}
            </Text>
          </View>
          <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
        </Pressable>
      ))}
      <Button label="+ Nouveau modèle" variant="small" onPress={() => router.push('/modele')} />

      <Text style={[styles.section, { color: c.text }]}>Programmes</Text>
      {plans.length ? null : <Muted>Un programme de plusieurs semaines (en JSON) remplit le planning de ses séances.</Muted>}
      {plans.map((p) => (
        <View key={p.id} style={[styles.plan, { borderTopColor: c.line }]}>
          <Text style={[styles.itemName, { color: c.text }]}>{p.name}</Text>
          <Text style={[styles.itemMeta, { color: c.textSecondary }]}>
            {`${p.weeks} semaine${p.weeks > 1 ? 's' : ''} · du ${formatDayShort(p.start)} au ${formatDayShort(addDays(p.start, p.weeks * 7 - 1))}`}
          </Text>
          {confirm === p.id ? (
            <View style={styles.confirm}>
              <Muted>Ses séances à venir quittent le planning. Les séances déjà faites restent.</Muted>
              <Row>
                <Button label="Annuler" variant="ghost" onPress={() => setConfirm(null)} style={styles.flex} />
                <Button label="Retirer" onPress={() => void onRemovePlan(p.id).then(() => setConfirm(null))} style={styles.flex} />
              </Row>
            </View>
          ) : (
            <Button label="Retirer ce programme" variant="small" onPress={() => setConfirm(p.id)} />
          )}
        </View>
      ))}
      <Button label="Importer un programme" variant="small" onPress={() => router.push('/import-programme')} />
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  item: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: Spacing.one },
  itemName: { fontSize: 16, fontWeight: '600' },
  itemMeta: { fontSize: 13, fontFamily: Display.regular },
  chevron: { fontSize: 22 },
  section: { fontSize: 15, fontFamily: Display.semibold, marginTop: Spacing.two },
  plan: { gap: Spacing.one, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.two },
  confirm: { gap: Spacing.one },
});
