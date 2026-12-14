import { Card, Field, Muted, Screen } from '@/components/ui';
import { useSettingsScreen } from '@/hooks/use-settings-screen';
import { FIRST_NAME_MAX } from '@/logic';

/** Réglages › Prénom : enregistré à chaque lettre. */
export default function FirstNameScreen() {
  const s = useSettingsScreen();
  return (
    <Screen title="Prénom" back="/reglages">
      <Card>
        <Field
          label="Prénom"
          accessibilityLabel="Prénom"
          value={s.firstName}
          onChangeText={s.changeFirstName}
          placeholder="Pour le bonjour d’Aujourd’hui"
          maxLength={FIRST_NAME_MAX}
          autoCapitalize="words"
          autoComplete="given-name"
        />
        <Muted>Affiché en haut d’Aujourd’hui (« Bonjour … »). Laisse vide pour un simple « Bonjour ». Reste sur ce téléphone, chiffré.</Muted>
      </Card>
    </Screen>
  );
}
