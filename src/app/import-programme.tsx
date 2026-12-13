import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Card, Field, IconButton, Muted, Row, Screen } from '@/components/ui';
import { Display, Spacing } from '@/constants/theme';
import { importPlan } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { addDays, defaultPlanStart, formatDayShort, mondayOf, parseProgram, planPreview, type ImportCheck } from '@/logic';

/**
 * Import d'un programme (JSON version 1, voir docs/format-programme.md) : texte collé, vérification avec
 * messages en français (ligne et champ), aperçu, choix du lundi de la semaine 1, puis création des
 * modèles et des blocs Séance dans le planning.
 */
export default function ImportProgramScreen() {
  const { db, today, reload } = useAppData();
  const c = useTheme();
  const [text, setText] = useState('');
  const [check, setCheck] = useState<ImportCheck | null>(null);
  const [start, setStart] = useState(() => defaultPlanStart(today));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const verify = () => {
    setCheck(parseProgram(text));
    setError('');
  };
  const program = check?.ok ? check.program : null;
  const preview = program ? planPreview(program, start) : null;
  const firstMonday = mondayOf(today);

  const run = async () => {
    if (!program || busy) return;
    setBusy(true);
    setError('');
    try {
      await importPlan(db, program, start);
      await reload();
      if (router.canGoBack()) router.back();
      else router.navigate('/programmes');
    } catch {
      setError('Le programme n’a pas pu être importé. Rien n’a été ajouté.');
      setBusy(false);
    }
  };

  return (
    <Screen title="Importer" back="/programmes">
      <Muted>Colle le programme au format JSON (demande-le à Claude avec le format de docs/format-programme.md).</Muted>
      <Field
        label="PROGRAMME (JSON)"
        accessibilityLabel="Texte du programme"
        value={text}
        onChangeText={(v) => {
          setText(v);
          setCheck(null);
        }}
        placeholder={'{\n  "version": 1,\n  "nom": "…",\n  …\n}'}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        style={styles.paste}
      />
      <Button label="Vérifier" variant={program ? 'ghost' : 'primary'} onPress={verify} disabled={!text.trim()} />

      {check && !check.ok ? (
        <Card title="À corriger">
          {check.errors.map((e, i) => (
            <Text key={i} style={[styles.error, { color: c.warn }]} accessibilityRole="alert">
              {e}
            </Text>
          ))}
        </Card>
      ) : null}

      {program && preview ? (
        <Card title={program.name}>
          <Text style={[styles.big, { color: c.text }]}>
            <Text style={styles.num}>{preview.sessions}</Text>
            {` séance${preview.sessions > 1 ? 's' : ''} · `}
            <Text style={styles.num}>{program.weeks}</Text>
            {` semaine${program.weeks > 1 ? 's' : ''} · `}
            <Text style={styles.num}>{preview.models}</Text>
            {` modèle${preview.models > 1 ? 's' : ''}`}
          </Text>
          <Muted>{`Du ${formatDayShort(preview.from, true)} au ${formatDayShort(preview.to, true)}`}</Muted>
          <Text style={[styles.label, { color: c.textSecondary }]}>LA SEMAINE 1 COMMENCE LE</Text>
          <Row>
            <IconButton label="Semaine précédente" glyph="‹" onPress={() => setStart(addDays(start, -7) < firstMonday ? start : addDays(start, -7))} />
            <Text style={[styles.start, { color: c.text }]} accessibilityLiveRegion="polite">
              {formatDayShort(preview.from, true)}
            </Text>
            <IconButton label="Semaine suivante" glyph="›" onPress={() => setStart(addDays(start, 7))} />
          </Row>
          {error ? <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">{error}</Text> : null}
          <View style={styles.go}>
            <Button label={`Importer ${preview.sessions} séance${preview.sessions > 1 ? 's' : ''}`} onPress={() => void run()} disabled={busy} />
          </View>
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  paste: { minHeight: 180, maxHeight: 320, textAlignVertical: 'top', fontFamily: Display.regular, fontSize: 13 },
  error: { fontSize: 14, lineHeight: 20 },
  big: { fontSize: 16 },
  num: { fontFamily: Display.semibold, fontVariant: ['tabular-nums'] },
  label: { fontSize: 13, marginTop: Spacing.one },
  start: { flex: 1, textAlign: 'center', fontFamily: Display.semibold, fontSize: 17 },
  go: { marginTop: Spacing.one },
});
