import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { BackHandler, Keyboard, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { abandonPanel, DraftSession } from '@/components/session/draft-session';
import { ExerciseChoice, type Picked } from '@/components/session/exercise-choice';
import { PlanPage } from '@/components/session/plan-page';
import { useTheme } from '@/hooks/use-theme';
import { firstType, freeSessionName, kindLabel, SESSION_KINDS, type Data, type DayKey, type ExerciseDraft, type SessionKind } from '@/logic';

const ICONS: Record<SessionKind, LineIconName> = { Pull: 'type-pull', Push: 'type-push', Jambes: 'type-legs', Gainage: 'haltere', Hybride: 'type-hybride', Cardio: 'type-cardio' };

/**
 * Ajouter une séance un jour (lot 57c) : son type ou la même qu'un autre jour, puis ses exercices, puis leurs réglages.
 * Sert à composer un programme et au « + » d'un programme lancé.
 */
export function AddSession({
  data,
  today,
  label,
  day,
  when,
  others,
  taken,
  created,
  hour,
  error,
  busy,
  onBack,
  onSame,
  onDone,
  action,
}: {
  data: Data;
  today: DayKey;
  /** D'où l'on vient, dans la barre du haut */
  label: string;
  /** « Lundi », ou « Nouvelle séance » */
  day: string;
  /** Jour écrit à côté de l'heure (« Lundi 7 décembre ») ; absent, hors programme : ni jour ni heure, et un nom à changer sur place */
  when?: string;
  /** Noms des séances à reprendre */
  others: string[];
  /** Noms déjà pris */
  taken: string[];
  created?: ExerciseDraft[];
  /** Heure de départ */
  hour: string;
  error?: string;
  busy?: boolean;
  onBack: () => void;
  onSame: (name: string) => void;
  onDone: (name: string, drafts: ExerciseDraft[], hour: string) => void;
  /** Bouton qui valide, à la place de « Ajouter à lundi » */
  action?: string;
}) {
  const c = useTheme();
  const { height } = useWindowDimensions();
  const [kind, setKind] = useState<SessionKind | null>(null);
  const [picks, setPicks] = useState<Picked[]>([]);
  /** Exercices choisis : on les règle. Le retour rend la liste, choix gardés. */
  const [settling, setSettling] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);

  const back = () => {
    if (!kind) return onBack();
    const leave = () => {
      setKind(null);
      setPicks([]);
    };
    if (!picks.length) return leave();
    Keyboard.dismiss();
    setPanel(abandonPanel('Abandonner cette séance\u00a0?', 'Les exercices choisis ne seront pas gardés.', leave));
  };
  const focused = useIsFocused();
  useEffect(() => {
    // La séance en réglage gère elle-même le retour.
    if (!focused || settling) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      back();
      return true;
    });
    return () => sub.remove();
  });

  if (kind && settling) {
    const name = freeSessionName(kind, taken);
    return (
      <DraftSession
        data={data}
        today={today}
        label={when ? undefined : day}
        name={name}
        when={when}
        initial={picks.map((p) => p.d)}
        created={created}
        hour={hour}
        suggested={hour}
        fresh
        action={action ?? `Ajouter à ${day.toLowerCase()}`}
        rename={!when}
        error={error}
        busy={busy}
        onBack={() => setSettling(false)}
        onSave={(drafts, h, given) => onDone(given, drafts, h)}
      />
    );
  }
  if (kind)
    return (
      <View style={styles.flex}>
        <ExerciseChoice
          key={kind}
          data={data}
          session={day}
          title={kindLabel(kind)}
          type={firstType(kind)}
          sure={kind !== 'Hybride'}
          present={[]}
          created={created}
          picks={picks}
          onPicks={setPicks}
          onBack={back}
          onAdd={() => setSettling(true)}
        />
        <ActionPanel panel={panel} onClose={() => setPanel(null)} />
      </View>
    );
  return (
    <PlanPage key="type" label={label} onBack={back} title={day} sub="Quel type de séance ?">
      <View style={styles.kinds}>
        {SESSION_KINDS.map((k) => (
          <Pressable
            key={k.kind}
            onPress={() => setKind(k.kind)}
            accessibilityRole="button"
            accessibilityLabel={`${k.label}, ${k.hint}`}
            style={({ pressed }) => [styles.row, { minHeight: Math.min(84, Math.max(62, (height - 330) / 7)) }, pressed && { opacity: 0.6 }]}>
            <LineIcon name={ICONS[k.kind]} size={24} color={c.textSecondary} />
            <View style={styles.texts}>
              <Text style={[styles.name, { color: c.text }]}>{k.label}</Text>
              <Text style={[styles.hint, { color: c.textSecondary }]}>{k.hint}</Text>
            </View>
          </Pressable>
        ))}
      </View>
      {others.length ? (
        <>
          <Text style={[styles.or, { color: c.textSecondary }]}>Ou la même qu’un autre jour</Text>
          {others.map((name) => (
            <Pressable key={name} onPress={() => onSame(name)} disabled={busy} accessibilityRole="button" accessibilityLabel={`Reprendre ${name}`} style={({ pressed }) => [styles.row, styles.other, pressed && { opacity: 0.6 }]}>
              <LineIcon name="haltere" size={24} color={c.textSecondary} />
              <Text style={[styles.name, styles.texts, { color: c.text }]} numberOfLines={2}>
                {name}
              </Text>
            </Pressable>
          ))}
        </>
      ) : null}
      {error ? (
        <Text style={[styles.hint, { color: c.miss }]} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </PlanPage>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  kinds: { marginTop: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  other: { minHeight: 56 },
  texts: { flex: 1, minWidth: 0 },
  name: { fontSize: 17, lineHeight: 23 },
  hint: { fontSize: 14, lineHeight: 19 },
  or: { fontSize: 14, lineHeight: 20, marginTop: 26, marginBottom: 6 },
});
