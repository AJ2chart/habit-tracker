import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { encryptBackup } from '@/backup/crypto';
import { saveBackup } from '@/backup/save';
import { forgetShared, saveTarget } from '@/backup/target';
import { RestoreForm } from '@/components/settings/restore-form';
import { Button, Card, Field, Muted, Row } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { dumpDatabase, restoreBackup } from '@/db/backup';
import { saveSettings } from '@/db/settings';
import { useTheme } from '@/hooks/use-theme';
import type { SQLiteDatabase } from 'expo-sqlite';
import { BACKUP_DUE_DAYS, daysSinceBackup } from '@/logic';

type Mode = 'idle' | 'export' | 'arrived' | 'import';
const fileName = () => `habit-tracker-${new Date().toISOString().slice(0, 10)}.json`;
const random = (n: number) => Crypto.getRandomValues(new Uint8Array(n));

export function BackupCard({ db, lastBackup, onDone }: { db: SQLiteDatabase; lastBackup: string | null; onDone: () => void }) {
  const c = useTheme();
  const [mode, setMode] = useState<Mode>('idle');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  /** Fichier envoyé par le partage, en attente de « Le fichier est bien arrivé ? » */
  const [name, setName] = useState('');

  const reset = () => {
    setMode('idle');
    setPw('');
    setPw2('');
    setError(null);
  };

  // Heure lue une fois à l'ouverture de l'écran (pas pendant chaque rendu).
  const [now] = useState(() => Date.now());
  const daysSince = daysSinceBackup(lastBackup, now);

  const noteDone = async (message: string) => {
    await saveSettings(db, { last_backup: new Date().toISOString() });
    reset();
    setInfo(message);
    onDone();
  };
  const arrived = async () => {
    try {
      await noteDone('Sauvegarde notée.');
      forgetShared(name);
    } catch {
      setError('La date n’a pas pu être notée. Réessaie.');
    }
  };

  const doExport = async () => {
    setError(null);
    if (pw.length < 8) return setError('Choisis un mot de passe d’au moins 8 caractères.');
    if (pw !== pw2) return setError('Les deux mots de passe ne correspondent pas.');
    try {
      setBusy('Chiffrement en cours… quelques secondes.');
      const dump = await dumpDatabase(db);
      const text = await encryptBackup(JSON.stringify(dump), pw, random);
      setBusy(null);
      const file = fileName();
      const res = await saveBackup(saveTarget, file, text);
      if (res === 'cancelled') return setError('Sauvegarde annulée : rien n’a été enregistré.');
      if (res === 'shared') {
        // Android répond « partagé » même si rien n'est parti : la date attend la réponse de l'utilisateur.
        reset();
        setName(file);
        return setMode('arrived');
      }
      await noteDone('Sauvegarde enregistrée dans le dossier choisi.');
    } catch (e) {
      setBusy(null);
      setError(e instanceof Error ? e.message : 'La sauvegarde a échoué.');
    }
  };

  return (
    <Card title="Sauvegarde">
      <Muted>
        {lastBackup
          ? `Dernière sauvegarde : il y a ${daysSince === 0 ? "moins d'un jour" : `${daysSince} jour${daysSince! > 1 ? 's' : ''}`}.`
          : 'Aucune sauvegarde pour l’instant. Tes données n’existent que sur ce téléphone.'}
      </Muted>
      {daysSince !== null && daysSince >= BACKUP_DUE_DAYS ? <Text style={{ color: c.warn, fontSize: 13 }}>Refais une sauvegarde maintenant.</Text> : null}
      {info && mode === 'idle' ? <Text style={{ color: c.text, fontSize: 13 }}>{info}</Text> : null}

      {mode === 'idle' ? (
        <Row>
          <Button label="Exporter" onPress={() => { setInfo(null); setMode('export'); }} style={styles.flex} />
          <Button label="Restaurer" variant="ghost" onPress={() => { setInfo(null); setMode('import'); }} style={styles.flex} />
        </Row>
      ) : null}

      {mode === 'export' ? (
        <View style={styles.block}>
          <Muted>Le fichier sera chiffré avec ce mot de passe. Sans lui, personne ne pourra le lire, toi compris : note-le en lieu sûr.</Muted>
          <Field label="Mot de passe (8 caractères minimum)" value={pw} onChangeText={setPw} secureTextEntry autoCapitalize="none" />
          <Field label="Confirmer le mot de passe" value={pw2} onChangeText={setPw2} secureTextEntry autoCapitalize="none" />
          <Row style={{ justifyContent: 'flex-end' }}>
            <Button label="Annuler" variant="ghost" onPress={reset} />
            <Button label="Enregistrer" onPress={doExport} disabled={!!busy} />
          </Row>
        </View>
      ) : null}

      {mode === 'arrived' ? (
        <View style={styles.block}>
          <Text style={{ color: c.text, fontSize: 15, lineHeight: 21 }}>Le fichier est bien arrivé ?</Text>
          <Muted>Vérifie là où tu l’as envoyé. La sauvegarde n’est notée comme faite que si tu réponds oui.</Muted>
          <Row style={{ justifyContent: 'flex-end' }}>
            <Button label="Non" variant="ghost" onPress={() => { forgetShared(name); reset(); setInfo('Sauvegarde non notée : tu peux recommencer quand tu veux.'); }} />
            <Button label="Oui" onPress={() => void arrived()} />
          </Row>
        </View>
      ) : null}

      {mode === 'import' ? (
        <RestoreForm
          onRestore={async (dump) => {
            await restoreBackup(db, dump);
            reset();
            setInfo('Données restaurées.');
            onDone();
          }}
          onCancel={reset}
          warning="La restauration remplace toutes les données actuelles de l’appli par celles de la sauvegarde."
          confirmLabel="Remplacer"
        />
      ) : null}

      {busy ? (
        <Row>
          <ActivityIndicator />
          <Muted>{busy}</Muted>
        </Row>
      ) : null}
      {error ? <Text style={{ color: c.warn, fontSize: 13, lineHeight: 18 }}>{error}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  block: { gap: Spacing.two },
});
