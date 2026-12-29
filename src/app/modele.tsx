import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Field, Muted, Row, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { archiveProgram, saveProgram } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useExerciseComposer } from '@/hooks/use-exercise-composer';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { checkProgramDraft, programToDraft, type Program } from '@/logic';

/**
 * Éditeur de modèle de séance (plein écran), jusqu'au lot 57e2 : exercices réordonnables, puis « Ajouter un exercice » en
 * tuiles (lot P3b, `useExerciseComposer`) ; le bouton d'enregistrement reste en bas de l'écran.
 */
export default function ModelScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { db, data, reload } = useAppData();
  const c = useTheme();

  const current: Program | undefined = data?.programs.find((p) => p.id === id);

  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const composer = useExerciseComposer(data, error, setError);

  // Brouillon rempli quand les données arrivent (ou en changeant de modèle).
  useOnChange(`${id}|${!!data}|${current?.id}`, () => {
    if (!data) return;
    const d = current ? programToDraft(current) : { name: '', exercises: [] };
    setName(d.name);
    composer.load(d.exercises);
  });

  const leave = () => (router.canGoBack() ? router.back() : router.navigate('/modeles'));

  const save = async () => {
    const r = checkProgramDraft({ name, exercises: composer.exercises });
    if (!r.ok) {
      setError(r.error);
      return composer.showError(r.error);
    }
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await saveProgram(db, { id: current?.id, ...r.value });
      await reload();
      leave();
    } catch {
      setError('Le modèle n’a pas pu être enregistré. Réessaie.');
      setBusy(false);
    }
  };

  if (data && id && !current)
    return (
      <Screen title="Modèle" back="/modeles">
        <Muted>Modèle introuvable.</Muted>
      </Screen>
    );

  const footer = (
    <>
      {error ? <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">{error}</Text> : null}
      <Button label="Enregistrer le modèle" onPress={() => void save()} disabled={busy} style={styles.big} />
    </>
  );
  const archive =
    current ? (
      confirmArchive ? (
        <View style={styles.archive}>
          <Muted>Il ne sera plus proposé. Les séances déjà notées restent dans l’historique.</Muted>
          <Row>
            <Button label="Annuler" variant="ghost" onPress={() => setConfirmArchive(false)} style={styles.flex} />
            <Button label="Archiver" onPress={() => void archiveProgram(db, current.id).then(reload).then(leave)} style={styles.flex} />
          </Row>
        </View>
      ) : (
        <Button label="Archiver le modèle" variant="ghost" onPress={() => setConfirmArchive(true)} style={styles.archive} />
      )
    ) : null;

  return (
    <>
      <Screen
        title={current ? 'Modèle' : 'Nouveau modèle'}
        back="/modeles"
        scrollEnabled={!composer.dragging}
        footer={footer}
        tail={
          <>
            {composer.picker}
            {archive}
          </>
        }>
        <Field label="NOM DU MODÈLE" accessibilityLabel="Nom du modèle" value={name} onChangeText={setName} placeholder="Haut du corps" maxLength={60} />

        <Muted>Touche un exercice pour le modifier. Appui long sur ≡ puis glisse pour changer l’ordre.</Muted>
        {composer.list}
      </Screen>
      {composer.sheet}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  big: { minHeight: 52 },
  archive: { gap: Spacing.one, marginTop: Spacing.four },
  error: { fontSize: 14, lineHeight: 20 },
});
