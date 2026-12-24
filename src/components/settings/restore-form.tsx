import { File } from 'expo-file-system';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { decryptBackup, readEnvelope } from '@/backup/crypto';
import { Button, Field, Muted, Row } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { summarize, type Dump } from '@/db/backup';
import { useTheme } from '@/hooks/use-theme';
import { plural } from '@/logic';

/**
 * Choisir un fichier de sauvegarde, le déchiffrer, vérifier son contenu puis confirmer : commun à Réglages ›
 * Sauvegarde et à l'écran de secours. `onRestore` fait la restauration ; ses erreurs s'affichent ici.
 */
export function RestoreForm({ onRestore, onCancel, warning, confirmLabel }: { onRestore: (dump: Dump) => Promise<void>; onCancel: () => void; warning: string; confirmLabel: string }) {
  const c = useTheme();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fileText, setFileText] = useState<string | null>(null);
  const [pasted, setPasted] = useState('');
  const [pending, setPending] = useState<Dump | null>(null);

  const pickFile = async () => {
    setError(null);
    try {
      const r = await File.pickFileAsync();
      if (r.canceled) return;
      const picked = Array.isArray(r.result) ? r.result[0] : r.result;
      const text = await picked.text();
      readEnvelope(text);
      setFileText(text);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible de lire ce fichier.');
    }
  };

  const unlock = async () => {
    setError(null);
    const text = fileText ?? pasted.trim();
    if (!text) return setError('Choisis d’abord un fichier de sauvegarde.');
    try {
      setBusy('Déchiffrement en cours… quelques secondes.');
      const dump = JSON.parse(await decryptBackup(text, pw)) as Dump;
      setBusy(null);
      setPending(dump);
    } catch (e) {
      setBusy(null);
      setError(e instanceof Error ? e.message : 'Déchiffrement impossible.');
    }
  };

  const restore = async () => {
    if (!pending) return;
    try {
      setBusy('Restauration en cours…');
      await onRestore(pending);
    } catch (e) {
      setBusy(null);
      setError(e instanceof Error ? e.message : 'La restauration a échoué ; tes données actuelles sont intactes.');
    }
  };

  const s = pending ? summarize(pending) : null;

  return (
    <View style={styles.block}>
      {!pending || !s ? (
        <>
          <Button label={fileText ? 'Fichier sélectionné ✓' : 'Choisir le fichier de sauvegarde'} variant="ghost" onPress={pickFile} />
          {!fileText ? <Field label="Ou colle ici le contenu de la sauvegarde" value={pasted} onChangeText={setPasted} multiline style={{ maxHeight: 90 }} autoCapitalize="none" /> : null}
          <Field label="Mot de passe de la sauvegarde" value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none" />
          <Row style={{ justifyContent: 'flex-end' }}>
            <Button label="Annuler" variant="ghost" onPress={onCancel} />
            <Button label="Ouvrir" onPress={unlock} disabled={!!busy} />
          </Row>
        </>
      ) : (
        <>
          <Text style={{ color: c.text, fontSize: 15, lineHeight: 21 }}>
            {`Sauvegarde du ${new Date(pending.exportedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })} : ${plural(s.days, 'jour')} de journal, ${plural(s.habits, 'habitude')}, ${plural(s.slots, 'créneau', 'créneaux')}, ${plural(s.goals, 'objectif')}.`}
          </Text>
          <Text style={{ color: c.warn, fontSize: 13, lineHeight: 18 }}>
            {warning}
          </Text>
          <Row style={{ justifyContent: 'flex-end' }}>
            <Button label="Annuler" variant="ghost" onPress={onCancel} />
            <Button label={confirmLabel} onPress={restore} disabled={!!busy} />
          </Row>
        </>
      )}
      {busy ? (
        <Row>
          <ActivityIndicator />
          <Muted>{busy}</Muted>
        </Row>
      ) : null}
      {error ? <Text style={{ color: c.warn, fontSize: 13, lineHeight: 18 }}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.two },
});
