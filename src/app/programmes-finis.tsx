import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PlanPage } from '@/components/session/plan-page';
import { Display } from '@/constants/theme';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { finishedPlans } from '@/logic';

const leave = () => (router.canGoBack() ? router.back() : router.navigate('/seances'));

/** « Programmes finis » (lot 57e1) : le dernier d'abord, ses dates et ses séances tenues ; toucher ouvre son bilan. */
export default function FinishedPlansScreen() {
  const { data, today } = useAppData();
  const c = useTheme();
  const list = data ? finishedPlans(data, today) : [];
  return (
    <PlanPage label="Programme" onBack={leave} title="Programmes finis" sub={!data ? undefined : list.length ? 'Séances tenues' : 'Aucun pour l’instant. Le bilan d’un programme arrive ici après sa dernière séance.'}>
      <View style={styles.list}>
        {list.map(({ plan, dates, held }) => (
          <Pressable
            key={plan.id}
            onPress={() => router.push({ pathname: '/bilan', params: { plan: plan.id } })}
            accessibilityRole="button"
            accessibilityLabel={`Bilan de ${plan.name}, ${dates}, ${held} séances tenues`}
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
            <View style={styles.texts}>
              <Text style={[styles.name, { color: c.text }]} numberOfLines={2}>
                {plan.name}
              </Text>
              <Text style={[styles.dates, { color: c.textSecondary }]}>{dates}</Text>
            </View>
            <Text style={[styles.held, { color: c.text }]}>{held}</Text>
          </Pressable>
        ))}
      </View>
    </PlanPage>
  );
}

const styles = StyleSheet.create({
  list: { marginTop: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68 },
  texts: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, lineHeight: 22 },
  dates: { fontSize: 14, lineHeight: 19 },
  held: { fontFamily: Display.medium, fontVariant: ['tabular-nums'], fontSize: 16 },
});
