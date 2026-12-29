import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LineIcon, type LineIconName } from '@/components/line-icon';
import { Muted, Sheet } from '@/components/ui';
import { Display } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { PLAN_LOSS } from '@/logic';

export type PanelAction = {
  /** Absente quand le panneau pose une question (« Tu changes quoi ? ») */
  icon?: LineIconName;
  label: string;
  /** Précision à droite (« 19:00 ») */
  hint?: string;
  /** Explication sous l'action (« Tu le colles, Aube le lit ») */
  detail?: string;
  /** Nom lu à la place de « Action : élément » */
  spoken?: string;
  /** Supprimer, retirer : à part en bas, en rouge clair */
  danger?: boolean;
  /** Ouvre une autre fenêtre : le panneau se ferme d'abord */
  opens?: boolean;
  /** Question posée dans le panneau avant d'agir, à la place de `onPress` ; son titre est la question (« Supprimer Pull A ? ») */
  ask?: { title: string; note?: string; actions: PanelAction[] };
  onPress?: () => void;
};
export type Panel = { title: string; note?: string; actions: PanelAction[] };

/** Question avant de supprimer une séance du programme (lot 65a) : rien ne part sans la réponse. */
export const askPlanLoss = (title: string, onYes: () => void): Panel => ({
  title: `Supprimer ${title}\u00a0?`,
  note: PLAN_LOSS,
  actions: [
    { label: 'Garder', spoken: 'Garder la séance' },
    { label: 'Supprimer', spoken: `Oui, supprimer ${title}`, danger: true, onPress: onYes },
  ],
});

/** Temps laissé à une fenêtre pour se fermer avant que la suivante s'ouvre. */
const CLOSE_MS = 350;

/**
 * Menu d'un appui long, le même dans toute l'appli (lot 52) : un panneau monte du bas sur l'écran assombri, le nom de
 * l'élément en titre, une action par ligne. Toucher à côté, le glisser ou le bouton retour le ferme, sans « Annuler ».
 */
export function ActionPanel({ panel, onClose }: { panel: Panel | null; onClose: () => void }) {
  // Le contenu reste connu pendant que le panneau descend, sinon il se viderait sous les yeux.
  const [shown, setShown] = useState<Panel | null>(null);
  const [ask, setAsk] = useState<PanelAction['ask'] | null>(null);
  if (panel && panel !== shown) {
    setShown(panel);
    setAsk(null);
  }
  const press = (a: PanelAction) => {
    if (a.ask) return setAsk(a.ask);
    onClose();
    if (a.opens) setTimeout(() => a.onPress?.(), CLOSE_MS);
    else a.onPress?.();
  };
  const page = ask ?? shown;
  /** Sans icône, c'est une question : le contrôle visuel vérifie que son titre la pose. */
  const question = !!ask || !!page?.actions.every((a) => !a.icon);
  return (
    <Sheet visible={!!panel} onClose={onClose} title={page?.title ?? ''} light onBack={ask ? () => setAsk(null) : undefined}>
      <View testID={question ? 'panneau-question' : 'panneau'} {...{ dataSet: { titre: page?.title ?? '' } }}>
        {page?.note ? <Muted>{page.note}</Muted> : null}
        {page?.actions.map((a) => (
          <ActionRow key={a.label} action={a} title={shown?.title ?? ''} apart={!!a.danger && !question && !!page.actions.some((x) => !x.danger)} onPress={() => press(a)} />
        ))}
      </View>
    </Sheet>
  );
}

function ActionRow({ action, title, apart, onPress }: { action: PanelAction; title: string; apart: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={action.spoken ?? `${action.label} : ${title}`}
      style={({ pressed }) => [styles.row, action.detail ? styles.tall : null, apart && [styles.apart, { borderTopColor: c.line }], pressed && { opacity: 0.6 }]}>
      {action.icon ? <LineIcon name={action.icon} color={action.danger ? c.miss : c.textSecondary} /> : null}
      <View style={styles.texts}>
        <Text style={[styles.label, { color: action.danger ? c.miss : c.text }]}>{action.label}</Text>
        {action.detail ? <Text style={[styles.detail, { color: c.textSecondary }]}>{action.detail}</Text> : null}
      </View>
      {action.hint ? <Text style={[styles.hint, { color: c.textSecondary }]}>{action.hint}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52, paddingVertical: 12 },
  apart: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 6, paddingTop: 6, minHeight: 58 },
  tall: { minHeight: 64 },
  texts: { flex: 1, minWidth: 0 },
  label: { fontSize: 16, lineHeight: 21 },
  detail: { fontSize: 14, lineHeight: 19, marginTop: 1 },
  hint: { fontFamily: Display.regular, fontVariant: ['tabular-nums'], fontSize: 15 },
});
