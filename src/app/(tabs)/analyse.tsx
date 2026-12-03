import { router } from 'expo-router';

import { AnalysisView } from '@/components/journal/analysis-view';
import { Screen } from '@/components/ui';
import { useAppData } from '@/hooks/use-app-data';

/** Onglet Analyse : ce qui se dégage des journées (jours difficiles, causes probables, priorité tenue…). */
export default function AnalyseScreen() {
  const { data, today } = useAppData();
  if (!data) return <Screen title="Analyse" subtitle="Chargement…" />;
  return (
    <Screen title="Analyse" subtitle="Ce qui se dégage de tes journées">
      {/* Une étiquette touchée ouvre le Journal sur sa recherche. */}
      <AnalysisView data={data} today={today} onTag={(tag) => router.navigate({ pathname: '/journal', params: { q: `#${tag}`, t: String(Date.now()) } })} />
    </Screen>
  );
}
