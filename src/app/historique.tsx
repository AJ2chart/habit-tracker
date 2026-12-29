import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { LineIcon } from '@/components/line-icon';
import { PlanBar, PlanTitle } from '@/components/session/plan-page';
import { Muted } from '@/components/ui';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { dayTitle, doneLength, doneTitle, plural, sessionHistory } from '@/logic';

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/seances'));

/**
 * Historique des séances (S1b, refait au lot 65b2) : les séances faites, la plus récente d'abord ; toucher une ligne l'ouvre.
 * Une séance dont le bloc a été supprimé est listée aussi (« retirée du planning »). Seules les lignes visibles sont dessinées.
 */
export default function HistoryScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const { data, today } = useAppData();
  const items = data ? sessionHistory(data) : [];
  return (
    <SafeAreaView edges={['top']} style={[styles.page, { backgroundColor: c.background }]}>
      <PlanBar label="Séances" onBack={leave} />
      <FlatList
        data={items}
        keyExtractor={(s) => s.id}
        contentContainerStyle={[styles.content, { paddingBottom: Spacing.five + insets.bottom }]}
        ListHeaderComponent={
          <View style={styles.head}>
            <PlanTitle title="Historique" sub={!data ? 'Chargement…' : items.length ? `${plural(items.length, 'séance')} ${items.length > 1 ? 'faites' : 'faite'}` : undefined} />
            {data && !items.length ? <Muted>Aucune séance faite pour l’instant. Elles s’ajoutent ici à la fin de chaque séance.</Muted> : null}
          </View>
        }
        renderItem={({ item: s }) => {
          const day = dayTitle(s.date, today);
          const line = [doneTitle(data!, s), doneLength(data!, s), s.removed ? 'retirée du planning' : ''].filter(Boolean).join(', ');
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${day}, ${line}`}
              onPress={() => router.push({ pathname: '/seance-faite', params: { slot: s.id } })}
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
              <View style={styles.main}>
                <Text style={[styles.day, { color: c.text }]}>{day}</Text>
                <Text style={[styles.line, { color: c.textSecondary }]}>{line}</Text>
              </View>
              <LineIcon name="droite" size={20} color={c.off} />
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { width: '100%', maxWidth: MaxContentWidth, alignSelf: 'center', paddingHorizontal: Spacing.four },
  head: { marginBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 62, paddingVertical: 8 },
  main: { flex: 1, minWidth: 0 },
  day: { fontSize: 16, lineHeight: 22 },
  line: { fontSize: 14, lineHeight: 19 },
});
