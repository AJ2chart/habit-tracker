import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SettingsGroup } from '@/components/settings/settings-list';
import { Button, Card, Muted, Row } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { addDays, formatDayShort, modelGroups, type Data, type DayKey, type Plan, type Program } from '@/logic';

/**
 * Modèles de séance (écran Modèles, ouvert depuis l'onglet Séances), rangés par programme puis « Mes modèles » (lot 29) :
 * toucher = éditeur plein écran. Exercices sur une seule ligne, sans séries ni charges.
 */
export function ModelsList({ data, today }: { data: Pick<Data, 'programs' | 'imports'>; today: DayKey }) {
  const c = useTheme();
  const row = (p: Program) => (
    <Pressable
      key={p.id}
      onPress={() => router.push({ pathname: '/modele', params: { id: p.id } })}
      accessibilityRole="button"
      accessibilityLabel={`Modifier le modèle ${p.name}`}
      style={({ pressed }) => [styles.model, pressed && { opacity: 0.6 }]}>
      <View style={styles.flex}>
        <Text style={[styles.itemName, { color: c.text }]}>{p.name}</Text>
        <Text style={[styles.itemMeta, { color: c.textSecondary }]} numberOfLines={1}>
          {p.exercises.map((e) => e.name).join(' · ')}
        </Text>
      </View>
      <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
    </Pressable>
  );
  const add = (
    <Pressable key="nouveau" onPress={() => router.push('/modele')} accessibilityRole="button" style={({ pressed }) => [styles.model, pressed && { opacity: 0.6 }]}>
      <Text style={[styles.rowLabel, { color: c.text }]}>+ Nouveau modèle</Text>
    </Pressable>
  );
  return modelGroups(data, today).map(({ plan, models }) => (
    <SettingsGroup key={plan?.id ?? 'miens'} title={plan ? plan.name.toUpperCase() : 'MES MODÈLES'}>
      {plan ? models.map(row) : [...models.map(row), add]}
    </SettingsGroup>
  ));
}

/**
 * Programmes importés (écran Programmes, ouvert depuis l'onglet Séances), avec « Retirer ce programme »
 * (ses blocs à venir partent, les séances faites restent), et « Importer un programme ».
 */
export function PlansList({
  imports,
  onRemovePlan,
  hours,
  onHours,
  onExport,
}: {
  imports: Plan[];
  onRemovePlan: (id: string) => Promise<void>;
  /** P1 : résumé des heures des séances à venir (« Lun, Mer 18:00 ») ; absent = plus de séance à venir */
  hours?: Record<string, string>;
  onHours?: (id: string) => void;
  /** P2a : « Exporter en tableau » (fichier .xlsx partagé) ; renvoie un message d'erreur, ou null */
  onExport?: (id: string) => Promise<string | null>;
}) {
  const c = useTheme();
  const [confirm, setConfirm] = useState<string | null>(null);
  const [exportError, setExportError] = useState<{ id: string; text: string } | null>(null);
  const plans = imports.filter((p) => !p.removed);
  return (
    <Card>
      {plans.length ? null : <Muted>Un programme de plusieurs semaines (en JSON) remplit le planning de ses séances.</Muted>}
      {plans.map((p) => (
        <View key={p.id} style={[styles.plan, { borderTopColor: c.line }]}>
          <Text style={[styles.itemName, { color: c.text }]}>{p.name}</Text>
          <Text style={[styles.itemMeta, { color: c.textSecondary }]}>
            {`${p.weeks} semaine${p.weeks > 1 ? 's' : ''} · du ${formatDayShort(p.start)} au ${formatDayShort(addDays(p.start, p.weeks * 7 - 1))}`}
          </Text>
          <Pressable
            onPress={() => router.push({ pathname: '/programme', params: { plan: p.id } })}
            accessibilityRole="button"
            accessibilityLabel={`Semaines du programme ${p.name}`}
            style={({ pressed }) => [styles.item, { borderTopColor: c.line }, pressed && { opacity: 0.6 }]}>
            <View style={styles.flex}>
              <Text style={[styles.rowLabel, { color: c.text }]}>Semaines</Text>
              <Text style={[styles.itemMeta, { color: c.textSecondary }]} numberOfLines={2}>
                {p.deloadWeeks?.length ? `Deload : ${p.deloadWeeks.map((w) => `S${w}`).join(', ')}` : 'Séances et deload'}
              </Text>
            </View>
            <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
          </Pressable>
          {hours?.[p.id] && onHours ? (
            <Pressable
              onPress={() => onHours(p.id)}
              accessibilityRole="button"
              accessibilityLabel={`Heures du programme ${p.name}`}
              style={({ pressed }) => [styles.item, { borderTopColor: c.line }, pressed && { opacity: 0.6 }]}>
              <View style={styles.flex}>
                <Text style={[styles.rowLabel, { color: c.text }]}>Heures</Text>
                <Text style={[styles.itemMeta, { color: c.textSecondary }]} numberOfLines={2}>
                  {hours[p.id]}
                </Text>
              </View>
              <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
            </Pressable>
          ) : null}
          {onExport ? (
            <Button
              label="Exporter en tableau"
              variant="small"
              accessibilityLabel={`Exporter le programme ${p.name} en tableau`}
              onPress={() => void onExport(p.id).then((text) => setExportError(text ? { id: p.id, text } : null))}
            />
          ) : null}
          {onExport ? (
            <Button
              label="Importer un tableau"
              variant="small"
              accessibilityLabel={`Importer un tableau pour le programme ${p.name}`}
              onPress={() => router.push({ pathname: '/import-tableau', params: { plan: p.id } })}
            />
          ) : null}
          {exportError?.id === p.id ? (
            <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">
              {exportError.text}
            </Text>
          ) : null}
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
  model: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 52, paddingVertical: Spacing.one },
  itemName: { fontSize: 16, fontWeight: '600' },
  rowLabel: { fontSize: 15 },
  itemMeta: { fontSize: 13, fontFamily: Display.regular },
  chevron: { fontSize: 22 },
  plan: { gap: Spacing.one, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.two },
  confirm: { gap: Spacing.one },
  error: { fontSize: 14, lineHeight: 20 },
});
