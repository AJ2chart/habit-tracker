import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Field, Muted, Row, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { archiveProgram, saveProgram, saveProgramForSlot, updateSlotBlock } from '@/db/actions';
import { useAppData } from '@/hooks/use-app-data';
import { useExerciseComposer } from '@/hooks/use-exercise-composer';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { checkProgramDraft, FREE_SESSION, isDeloadSession, isFreeSession, keepSetsByHand, programToDraft, type Program } from '@/logic';

/**
 * Éditeur de modèle de séance (plein écran) : exercices réordonnables, puis « Ajouter un exercice » en tuiles
 * (lot P3b, `useExerciseComposer`) ; le bouton d'enregistrement reste en bas de l'écran. Ouvert depuis l'écran Séance (`slot`) : on choisit
 * « Juste aujourd'hui » (copie pour ce bloc) ou « Modifier le modèle » ;
 * une séance libre n'a pas de modèle : « Enregistrer la séance » suffit.
 */
export default function ModelScreen() {
  const { id, slot: slotId } = useLocalSearchParams<{ id?: string; slot?: string }>();
  const { db, data, reload } = useAppData();
  const c = useTheme();

  const slot = data && slotId ? Object.values(data.slots).flat().find((s) => s.id === slotId) : undefined;
  const current: Program | undefined = data?.programs.find((p) => p.id === (slot ? slot.programId : id));
  /** Modèle d'origine (celui qu'on modifie avec « Modifier le modèle ») */
  const model = current?.sourceId ? data?.programs.find((p) => p.id === current.sourceId) : current;

  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const composer = useExerciseComposer(data, error, setError);
  const free = isFreeSession(current);

  // Brouillon rempli quand les données arrivent (ou en changeant de modèle).
  useOnChange(`${id}|${slotId}|${!!data}|${current?.id}`, () => {
    if (!data) return;
    const d = current ? programToDraft(current) : { name: '', exercises: [] };
    setName(d.name);
    composer.load(d.exercises);
  });

  const leave = () => (router.canGoBack() ? router.back() : router.navigate('/modeles'));

  const save = async (mode: 'model' | 'today') => {
    const r = checkProgramDraft({ name, exercises: composer.exercises });
    if (!r.ok) {
      setError(r.error);
      return composer.showError(r.error);
    }
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (mode === 'today' && slot) await saveProgramForSlot(db, slot.id, { name: r.value.name, exercises: current ? keepSetsByHand(current, r.value.exercises) : r.value.exercises });
      else {
        const saved = await saveProgram(db, { id: model?.id, ...r.value });
        // Le bloc avait une copie du jour : il repart sur le modèle modifié.
        if (slot && slot.programId !== saved) await updateSlotBlock(db, slot.id, { programId: saved });
      }
      await reload();
      leave();
    } catch {
      setError('Le modèle n’a pas pu être enregistré. Réessaie.');
      setBusy(false);
    }
  };

  if (data && (id || slotId) && !current)
    return (
      <Screen title="Modèle" back="/modeles">
        <Muted>{slotId ? 'Ce bloc n’a pas de modèle de séance.' : 'Modèle introuvable.'}</Muted>
      </Screen>
    );

  const footer = (
    <>
      {error ? <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">{error}</Text> : null}
      {free ? (
        <Button label="Enregistrer la séance" onPress={() => void save('today')} disabled={busy} style={styles.big} />
      ) : slot ? (
        <>
          <Muted>Enregistrer pour…</Muted>
          <Row>
            <Button label="Juste aujourd’hui" variant="ghost" onPress={() => void save('today')} disabled={busy} style={styles.half} />
            <Button label="Modifier le modèle" onPress={() => void save('model')} disabled={busy} style={styles.half} />
          </Row>
        </>
      ) : (
        <Button label="Enregistrer le modèle" onPress={() => void save('model')} disabled={busy} style={styles.big} />
      )}
    </>
  );
  const archive =
    !slot && current ? (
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
        title={free ? FREE_SESSION : slot ? 'Séance du bloc' : current ? 'Modèle' : 'Nouveau modèle'}
        back="/modeles"
        scrollEnabled={!composer.dragging}
        footer={footer}
        tail={
          <>
            {composer.picker}
            {archive}
          </>
        }>
        {free ? null : <Field label="NOM DU MODÈLE" accessibilityLabel="Nom du modèle" value={name} onChangeText={setName} placeholder="Haut du corps" maxLength={60} />}

        {slot && isDeloadSession(slot, current) ? (
          <Muted>Semaine deload : garde ici les séries normales, la séance en retire une par exercice{current?.exercises.some((e) => e.setsByHand) ? ', sauf ceux que tu as réglés' : ''}.</Muted>
        ) : null}
        <Muted>Touche un exercice pour le modifier. Appui long sur ≡ puis glisse pour changer l’ordre.</Muted>
        {composer.list}
      </Screen>
      {composer.sheet}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  half: { flex: 1, paddingHorizontal: Spacing.two },
  big: { minHeight: 52 },
  archive: { gap: Spacing.one, marginTop: Spacing.four },
  error: { fontSize: 14, lineHeight: 20 },
});
