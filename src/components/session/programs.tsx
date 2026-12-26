import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SettingsGroup } from '@/components/settings/settings-list';
import { Button, Card, IconButton, MenuRow, Muted, Row, Sheet } from '@/components/ui';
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
 * Programmes importés (écran Programmes, ouvert depuis l'onglet Séances), puis « + Importer un programme ».
 * Menu « ⋮ » de chaque programme (lot 39) : exporter ou importer un tableau, retirer (ses blocs à venir partent,
 * les séances faites restent).
 */
export function PlansList({
  imports,
  onRemovePlan,
  hours,
  onHours,
  reviews,
  onExport,
}: {
  imports: Plan[];
  onRemovePlan: (id: string) => Promise<void>;
  /** P1 : résumé des heures des séances à venir (« Lun, Mer 18:00 ») ; absent = plus de séance à venir */
  hours?: Record<string, string>;
  onHours?: (id: string) => void;
  /** Lot 48c : « 21 sur 24 séances tenues » de chaque programme fini */
  reviews?: Record<string, string>;
  /** P2a : « Exporter en tableau » (fichier .xlsx partagé) ; renvoie un message d'erreur, ou null */
  onExport: (id: string) => Promise<string | null>;
}) {
  const c = useTheme();
  // Le programme du menu reste connu pendant que la feuille descend (sinon elle se viderait sous les yeux).
  const [menu, setMenu] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [exportError, setExportError] = useState<{ id: string; text: string } | null>(null);
  const plans = imports.filter((p) => !p.removed);
  const menuPlan = imports.find((p) => p.id === menu);
  const close = () => setOpen(false);
  return (
    <>
      <Card>
        {plans.length ? null : <Muted>Un programme de plusieurs semaines (en JSON) remplit le planning de ses séances.</Muted>}
        {plans.map((p) => (
          <View key={p.id} style={[styles.plan, { borderTopColor: c.line }]}>
            <Row>
              <View style={styles.flex}>
                <Text style={[styles.itemName, { color: c.text }]}>{p.name}</Text>
                <Text style={[styles.itemMeta, { color: c.textSecondary }]}>
                  {`${p.weeks} semaine${p.weeks > 1 ? 's' : ''} · du ${formatDayShort(p.start)} au ${formatDayShort(addDays(p.start, p.weeks * 7 - 1))}`}
                </Text>
              </View>
              <IconButton
                label={`Options du programme ${p.name}`}
                glyph="⋮"
                onPress={() => {
                  setExportError(null);
                  setMenu(p.id);
                  setConfirming(false);
                  setOpen(true);
                }}
              />
            </Row>
            {reviews?.[p.id] ? (
              <Pressable
                onPress={() => router.push({ pathname: '/bilan', params: { plan: p.id } })}
                accessibilityRole="button"
                accessibilityLabel={`Bilan du programme ${p.name}`}
                style={({ pressed }) => [styles.item, { borderTopColor: c.line }, pressed && { opacity: 0.6 }]}>
                <View style={styles.flex}>
                  <Text style={[styles.rowLabel, { color: c.text }]}>Bilan</Text>
                  <Text style={[styles.itemMeta, { color: c.textSecondary }]} numberOfLines={2}>
                    {reviews[p.id]}
                  </Text>
                </View>
                <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
              </Pressable>
            ) : null}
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
            {exportError?.id === p.id ? (
              <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">
                {exportError.text}
              </Text>
            ) : null}
          </View>
        ))}
      </Card>
      <Pressable onPress={() => router.push('/import-programme')} accessibilityRole="button" style={({ pressed }) => [styles.add, pressed && { opacity: 0.6 }]}>
        <Text style={[styles.rowLabel, { color: c.text }]}>+ Importer un programme</Text>
      </Pressable>
      {/* Au nom du programme : on voit à quoi l'action s'applique, même pendant la confirmation. */}
      <Sheet visible={open} onClose={close} title={menuPlan?.name ?? ''}>
        {menuPlan && confirming ? (
          <View style={styles.menu}>
            <Muted>Ses séances à venir quittent le planning. Les séances déjà faites restent.</Muted>
            <Row>
              <Button label="Annuler" variant="ghost" onPress={close} style={styles.flex} />
              <Button label="Retirer" onPress={() => void onRemovePlan(menuPlan.id).then(close)} style={styles.flex} />
            </Row>
          </View>
        ) : menuPlan ? (
          <View style={styles.menu}>
            <MenuRow
              label="Exporter en tableau"
              onPress={() => {
                close();
                void onExport(menuPlan.id).then((text) => setExportError(text ? { id: menuPlan.id, text } : null));
              }}
            />
            <MenuRow
              label="Importer un tableau"
              onPress={() => {
                close();
                router.push({ pathname: '/import-tableau', params: { plan: menuPlan.id } });
              }}
            />
            <MenuRow label="Retirer ce programme" color={c.miss} onPress={() => setConfirming(true)} />
          </View>
        ) : null}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  item: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: Spacing.one },
  model: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 52, paddingVertical: Spacing.one },
  itemName: { fontSize: 16, fontWeight: '600' },
  rowLabel: { fontSize: 15 },
  itemMeta: { fontSize: 13, fontFamily: Display.regular },
  chevron: { fontSize: 22 },
  plan: { gap: Spacing.one, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing.two },
  menu: { gap: Spacing.two },
  add: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: Spacing.one },
  error: { fontSize: 14, lineHeight: 20 },
});
