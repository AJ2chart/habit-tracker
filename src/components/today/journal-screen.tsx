import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionPanel, type Panel } from '@/components/action-panel';
import { LineIcon } from '@/components/line-icon';
import { Button } from '@/components/ui';
import { Display, MoodColors, MoodLabels, Radius } from '@/constants/theme';
import { useAutoGrow } from '@/hooks/use-auto-grow';
import { useAutosaveText } from '@/hooks/use-autosave-text';
import { useTheme } from '@/hooks/use-theme';
import { eveningPrompt, nextHabitState, type Cause, type Energy, type EveningLine, type HabitState, type Mood } from '@/logic';

import { CauseRow } from './cause-row';
import { Box } from './habit-box';
import { SkyScreen } from './sky-screen';

type Entry = { mood: Mood | null; energy: Energy | null; text: string };

/** Humeur en cinq ronds colorés ; toucher le rond choisi le retire. */
function MoodChoice({ value, onChange }: { value: Mood | null; onChange: (v: Mood | null) => void }) {
  const c = useTheme();
  return (
    <View style={styles.mood}>
      {MoodLabels.map((l, i) => {
        const on = value === i;
        return (
          <Pressable
            key={l}
            onPress={() => onChange(on ? null : (i as Mood))}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            accessibilityLabel={`Humeur ${l.toLowerCase()}`}
            style={({ pressed }) => [styles.moodItem, pressed && { opacity: 0.6 }]}>
            <View style={[styles.moodDot, { backgroundColor: MoodColors[i] }, on && { outlineWidth: 2, outlineStyle: 'solid', outlineColor: c.text, outlineOffset: 3 }]} />
            <Text numberOfLines={1} style={[styles.moodText, { color: on ? c.text : c.textSecondary }]}>
              {l}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const STATE_LABEL = { fait: 'fait', echec: 'échec' } as const;

/** Une habitude ou une séance : un appui passe à l'état suivant (fait, échec, pas noté). La croix n'a pas de texte. */
function LineRow({ item, state, onPress, onLongPress }: { item: EveningLine; state: HabitState; onPress: () => void; onLongPress?: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: state === 'echec' ? 'mixed' : state === 'fait' }}
      aria-checked={state === 'echec' ? 'mixed' : state === 'fait'}
      accessibilityLabel={`${item.name}, ${state ? STATE_LABEL[state] : 'pas noté'}`}
      accessibilityHint={`Appui : fait, échec, puis pas noté${onLongPress ? ' ; appui long : planifier à une heure, modifier' : ''}`}
      style={({ pressed }) => [styles.line, pressed && { opacity: 0.6 }]}>
      <Box state={state} />
      <Text style={[styles.lineName, { color: state === 'echec' ? c.textSecondary : c.text }]}>{item.name}</Text>
      {/* L'heure vient de l'appli : elle disparaît dès que l'habitude est touchée à la main. */}
      {state === 'fait' && item.time ? <Text style={[styles.lineTime, { color: c.textSecondary }]}>{`faite à ${item.time}`}</Text> : null}
    </Pressable>
  );
}

/** Trois lignes de question ; au-delà d'environ 7 lignes écrites, le champ défile et reste entier au-dessus du clavier. */
const INPUT_MIN = 92;
const INPUT_MAX = 170;

/**
 * Journal du soir en plein écran (lot 45a1) : humeur, habitudes du jour et séances pas faites (lot 45a2) à trois
 * états, avec les causes sous un échec, note toujours visible,
 * « Enregistrer » en bas. Seule l'humeur est obligatoire. La note s'enregistre au fil de la frappe et une habitude dès
 * qu'on la touche ; l'humeur, par « Enregistrer ». L'énergie d'un soir déjà notée est gardée telle quelle.
 * Lot 45a3 : les habitudes se créent (« + » du titre), se planifient et se modifient (appui long) ici, plus sur Aujourd'hui ; le reste
 * se gère dans l'écran Habitudes (lot 56b).
 * Lot 45b1 : `caught`, soir oublié, proposé après le check-in du lendemain (« Hier soir », « Passer ») ; `late` : c'est
 * le soir de la veille, les textes parlent d'hier et d'aujourd'hui.
 * Monté à l'ouverture, pour un seul jour.
 */
export function JournalScreen({
  day,
  sub,
  late = false,
  caught = false,
  entry,
  lines,
  causes,
  onState,
  onCause,
  onAddCause,
  onSettle,
  hasHabits,
  onAdd,
  onPlan,
  onEdit,
  onManage,
  sheets,
  onSave,
  onClose,
}: {
  day: string;
  sub: string;
  late?: boolean;
  caught?: boolean;
  entry: Entry | undefined;
  /** Habitudes du jour, puis toutes les séances du jour : celles déjà faites à l'ouverture ne sont pas montrées */
  lines: EveningLine[];
  /** Causes dans l'ordre à proposer, réglées comprises */
  causes: Cause[];
  onState: (line: EveningLine, state: HabitState) => void;
  onCause: (lineId: string, causeId: string, on: boolean) => void;
  /** Écrit une cause pour cet échec ; renvoie son identifiant une fois les données relues */
  onAddCause: (lineId: string, text: string) => Promise<string | null>;
  onSettle: (causeId: string) => void;
  /** Il existe des habitudes, même si aucune n'est à noter ici (toutes à une heure ou dans la routine) */
  hasHabits: boolean;
  onAdd: () => void;
  onPlan: (habitId: string) => void;
  /** La fiche de l'habitude, par-dessus le journal */
  onEdit: (habitId: string) => void;
  /** L'écran Habitudes : le journal se ferme */
  onManage: () => void;
  /** Fiches ouvertes d'ici : dans cette fenêtre, pour passer au-dessus d'elle sans la fermer (l'humeur choisie reste) */
  sheets: ReactNode;
  onSave: (e: Entry) => void;
  onClose: () => void;
}) {
  const c = useTheme();
  const savedMood = entry?.mood ?? null;
  const energy = entry?.energy ?? null;
  const [mood, setMood] = useState<Mood | null>(savedMood);
  /** Habitudes touchées ici : affichées tout de suite, sans attendre la relecture (deux appuis rapides = échec). */
  const [marks, setMarks] = useState<Record<string, HabitState>>({});
  const stateOf = (l: EveningLine) => (l.id in marks ? marks[l.id] : l.state);
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const causesOf = (l: EveningLine) => picks[l.id] ?? l.causes;
  /** Séances déjà faites à l'ouverture : pas de ligne. Une séance cochée ici garde la sienne, sous le doigt. */
  const [doneBefore] = useState(() => new Set(lines.filter((l) => l.kind === 'seance' && l.state === 'fait').map((l) => l.id)));
  const note = useAutosaveText(day, entry?.text ?? '', (t) => onSave({ mood: savedMood, energy, text: t }));
  const input = useAutoGrow(note.text, INPUT_MIN, INPUT_MAX);
  const mark = (l: EveningLine) => {
    const next = nextHabitState(stateOf(l));
    setMarks({ ...marks, [l.id]: next });
    setPicks({ ...picks, [l.id]: [] }); // les causes partent avec l'échec
    onState(l, next);
  };
  const pick = (l: EveningLine, id: string, on: boolean) => {
    setPicks({ ...picks, [l.id]: on ? [...causesOf(l), id] : causesOf(l).filter((x) => x !== id) });
    onCause(l.id, id, on);
  };
  const add = async (l: EveningLine, text: string) => {
    const id = await onAddCause(l.id, text);
    if (id) setPicks((p) => ({ ...p, [l.id]: [...new Set([...(p[l.id] ?? l.causes), id])] }));
  };
  const failed = lines.filter((l) => stateOf(l) === 'echec' && !doneBefore.has(l.id)).map((l) => ({ ...l, causes: causesOf(l) }));
  /** Menu d'appui long d'une habitude */
  const [menu, setMenu] = useState<Panel | null>(null);
  const openMenu = (l: EveningLine) =>
    setMenu({
      title: l.name,
      actions: [
        { icon: 'calendrier', label: 'Planifier', opens: true, onPress: () => onPlan(l.id) },
        { icon: 'crayon', label: 'Modifier', opens: true, onPress: () => onEdit(l.id) },
      ],
    });
  const rows = (list: EveningLine[]) =>
        list.map((l) => (
          <View key={l.id}>
            <LineRow item={l} state={stateOf(l)} onPress={() => mark(l)} onLongPress={l.kind === 'habitude' ? () => openMenu(l) : undefined} />
            {stateOf(l) === 'echec' ? (
              <CauseRow name={l.name} causes={causes} picked={causesOf(l)} onPick={(id, on) => pick(l, id, on)} onAdd={(text) => void add(l, text)} onSettle={onSettle} />
            ) : null}
          </View>
        ));
  /** Vers l'écran Habitudes : l'humeur déjà choisie est gardée, comme la note. */
  const manage = () => {
    if (mood != null) {
      note.cancel();
      onSave({ mood, energy, text: note.text });
    }
    onManage();
  };
  const habits = lines.filter((l) => l.kind === 'habitude');
  const sessions = lines.filter((l) => l.kind === 'seance' && !doneBefore.has(l.id));

  return (
    <SkyScreen
      visible
      night
      title={caught ? 'Hier soir' : 'Journal'}
      sub={sub}
      quit={caught ? 'Passer' : undefined}
      quitLabel={caught ? 'Passer le journal d’hier soir' : 'Quitter le journal'}
      onClose={onClose}
      footer={
        <Button
          label="Enregistrer"
          accessibilityLabel={late ? 'Enregistrer hier soir' : 'Enregistrer ce soir'}
          // Gris plus clair que d'habitude : le bas du ciel de nuit a la couleur d'un bouton désactivé.
          style={mood == null ? { ...styles.save, backgroundColor: c.faint } : styles.save}
          disabled={mood == null}
          onPress={() => {
            note.cancel();
            onSave({ mood, energy, text: note.text });
            onClose();
          }}
        />
      }>
      <MoodChoice value={mood} onChange={setMood} />
      <View style={[styles.section, styles.first]}>
        <View>
          <Text style={[styles.kicker, { color: c.textSecondary }]}>{late ? 'Habitudes d’hier' : 'Habitudes du jour'}</Text>
          {/* Gris et petit : le seul bouton jaune est « Enregistrer ». */}
          <Pressable onPress={onAdd} accessibilityRole="button" accessibilityLabel="Nouvelle habitude" style={({ pressed }) => [styles.add, pressed && { opacity: 0.6 }]}>
            <LineIcon name="plus" size={18} color={c.textSecondary} />
          </Pressable>
        </View>
        {rows(habits)}
        {habits.length ? null : hasHabits ? (
          <Pressable onPress={manage} accessibilityRole="button" accessibilityLabel="Gérer les habitudes" style={({ pressed }) => [styles.manage, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.hint, { color: c.textSecondary }]}>Rien à noter ici · Gérer les habitudes ›</Text>
          </Pressable>
        ) : (
          <Text style={[styles.hint, { color: c.textSecondary }]}>Aucune habitude pour l’instant.</Text>
        )}
      </View>
      {sessions.length ? (
        <View style={styles.section}>
          <Text style={[styles.kicker, { color: c.textSecondary }]}>{`${sessions.length > 1 ? 'Séances' : 'Séance'} ${late ? 'd’hier' : 'du jour'}`}</Text>
          {rows(sessions)}
        </View>
      ) : null}
      <TextInput
        ref={input}
        value={note.text}
        onChangeText={note.change}
        onBlur={note.blur}
        multiline
        placeholder={eveningPrompt(mood, failed, late)}
        placeholderTextColor={c.textSecondary}
        accessibilityLabel={late ? 'Hier soir : note' : 'Ce soir : note'}
        style={[styles.input, { color: c.text, backgroundColor: c.background, borderColor: c.textSecondary }]}
      />
      <ActionPanel panel={menu} onClose={() => setMenu(null)} />
      {sheets}
    </SkyScreen>
  );
}

const styles = StyleSheet.create({
  save: { minHeight: 52, borderRadius: Radius.big },
  mood: { flexDirection: 'row' },
  moodItem: { flex: 1, minWidth: 0, alignItems: 'center', gap: 8, minHeight: 64, paddingTop: 5 },
  moodDot: { width: 34, height: 34, borderRadius: 17 },
  moodText: { fontSize: 13 },
  section: { paddingTop: 16 },
  // Le « + » du titre ne mord pas sur les humeurs.
  first: { paddingTop: 20 },
  kicker: { fontSize: 15, lineHeight: 20, paddingBottom: 4 },
  // Zone de toucher de 44 px posée sur le titre sans l'agrandir : elle finit où commencent les habitudes.
  add: { position: 'absolute', top: -20, right: -12, width: 44, height: 44, paddingTop: 16, alignItems: 'center', justifyContent: 'center' },
  manage: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  hint: { fontSize: 14, lineHeight: 19 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 4 },
  lineName: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 21 },
  lineTime: { fontFamily: Display.regular, fontSize: 14 },
  input: { minHeight: INPUT_MIN, maxHeight: INPUT_MAX, marginTop: 16, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, lineHeight: 22, textAlignVertical: 'top' },
});
