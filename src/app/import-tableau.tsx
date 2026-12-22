import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { pickFile } from '@/components/session/pick-file';
import { Button, Card, Muted, Screen } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { replacePlanSessions } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { parsePlanSheet, planReimport, plural, XLSX_MIME, type ReimportCheck } from '@/logic';

/**
 * Lot P2b : « Importer un tableau » d'un programme. Le tableau donné par « Exporter en tableau », modifié dans
 * Excel, remplace les séances à venir non commencées ; séances faites ou commencées et historique restent.
 * Erreurs en français avec le numéro de ligne d'Excel, puis aperçu avant de remplacer.
 */
export default function ImportSheetScreen() {
  const { plan: planId } = useLocalSearchParams<{ plan: string }>();
  const { db, data, today } = useAppData();
  const c = useTheme();
  const plan = data?.imports.find((p) => p.id === planId && !p.removed) ?? null;
  const [file, setFile] = useState<string | null>(null);
  const [check, setCheck] = useState<ReimportCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const choose = async () => {
    if (!plan || !data) return;
    setError('');
    let picked;
    try {
      picked = await pickFile([XLSX_MIME, 'application/octet-stream', 'application/vnd.ms-excel'], '.xlsx');
    } catch {
      return setError('Le fichier n’a pas pu être ouvert.');
    }
    if (!picked) return;
    setFile(picked.name);
    const sheet = parsePlanSheet(picked.bytes);
    setCheck(sheet.ok ? planReimport(data, plan, sheet.sessions, today) : sheet);
  };

  const run = async () => {
    if (!plan || !check?.ok || busy) return;
    setBusy(true);
    setError('');
    try {
      // Écriture par le db de useAppData : séances, modèles, rappels et widgets sont relus d'eux-mêmes.
      await replacePlanSessions(db, plan.id, today, check.value);
      if (router.canGoBack()) router.back();
      else router.navigate('/programmes');
    } catch {
      setError('Le tableau n’a pas pu être importé. Rien n’a changé.');
      setBusy(false);
    }
  };

  const r = check?.ok ? check.value : null;
  const created = r ? r.models.filter((m) => !m.id).map((m) => m.name) : [];
  const changed = r ? r.models.filter((m) => m.id && m.changed).map((m) => m.name) : [];

  return (
    <Screen title="Tableau" back="/programmes">
      {data && !plan ? <Muted>Ce programme n’existe plus.</Muted> : null}
      {plan ? (
        <>
          <Muted>{`Choisis le tableau .xlsx de « ${plan.name} » (celui d’« Exporter en tableau », modifié dans Excel). Il remplace les séances à venir pas encore commencées ; les séances faites restent.`}</Muted>
          <Button label={file ? 'Choisir un autre fichier' : 'Choisir le fichier'} variant={r ? 'ghost' : 'primary'} onPress={() => void choose()} disabled={busy} />
          {file ? <Text style={[styles.file, { color: c.textSecondary }]} numberOfLines={2}>{file}</Text> : null}
        </>
      ) : null}

      {check && !check.ok ? (
        <Card title="À corriger">
          {check.errors.map((e, i) => (
            <Text key={i} style={[styles.error, { color: c.warn }]} accessibilityRole="alert">
              {e}
            </Text>
          ))}
          <Muted>Corrige le tableau dans Excel, enregistre-le, puis choisis-le de nouveau.</Muted>
        </Card>
      ) : null}

      {r && plan ? (
        <Card title={plan.name}>
          <Text style={[styles.big, { color: c.text }]}>{`${plural(r.sessions.length, 'séance à venir', 'séances à venir')} (au lieu de ${r.replaced})`}</Text>
          {created.length ? <Line label={created.length > 1 ? 'Nouveaux modèles' : 'Nouveau modèle'} text={created.join('\n')} /> : null}
          {changed.length ? <Line label={changed.length > 1 ? 'Modèles modifiés' : 'Modèle modifié'} text={changed.join('\n')} /> : null}
          {r.types.length ? <Line label={r.types.length > 1 ? 'Types d’exercice modifiés' : 'Type d’exercice modifié'} text={r.types.map((t) => `${t.name} : ${t.type}`).join('\n')} /> : null}
          {r.ignored ? <Muted>{`${plural(r.ignored, 'séance du tableau ignorée', 'séances du tableau ignorées')} : passée, faite ou commencée.`}</Muted> : null}
          {r.weeks > plan.weeks ? <Muted>{`Le programme passe de ${plan.weeks} à ${r.weeks} semaines.`}</Muted> : null}
          {error ? <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">{error}</Text> : null}
          <View style={styles.go}>
            <Button label={`Remplacer par ${plural(r.sessions.length, 'séance')}`} onPress={() => void run()} disabled={busy} />
          </View>
        </Card>
      ) : error ? (
        <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">{error}</Text>
      ) : null}
    </Screen>
  );
}

function Line({ label, text }: { label: string; text: string }) {
  const c = useTheme();
  return (
    <View style={styles.line}>
      <Text style={[styles.lineLabel, { color: c.textSecondary }]}>{label}</Text>
      <Text style={[styles.lineText, { color: c.text }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  file: { fontSize: 13, fontFamily: Display.regular },
  error: { fontSize: 14, lineHeight: 20 },
  big: { fontSize: 16, fontFamily: Display.semibold },
  go: { marginTop: Spacing.one },
  line: { gap: 2 },
  lineLabel: { fontSize: 13 },
  lineText: { fontSize: 15 },
});
