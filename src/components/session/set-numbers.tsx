import { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { Button, Sheet } from '@/components/ui';
import { Display, Radius } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { BODYWEIGHT, inSentence, setFields, setFieldText, stepSetField, typeSetField, type DoneSet, type Exercise, type SetField } from '@/logic';

/** Hauteur d'une ligne ; l'écran compte dessus pour garder les deux visibles, clavier ouvert. */
export const NUMBER_ROW = 66;
const BIG = 58;
/** Petit écran : clavier ouvert, chaque point compte. */
const SMALL = { screen: 700, row: 58, number: 50 };
const LEAVE_MS = 180;
const UNIT_GAP = 8;
/** Écart visible entre le nombre et son unité, le même pour « 12,5 kg » et « 8 reps ». */
const UNIT_AIR = 12;
const TIGHT = 1.5;
/** Ligne d'écriture d'un chiffre (Space Grotesk) sous le milieu de son champ, en part de sa taille ; et celle de l'unité sous son haut. */
const DIGIT_BASE = 0.346;
const UNIT_BASE = 19;

type Props = {
  exercise: Pick<Exercise, 'kind' | 'target'>;
  /** Une charge est prévue ou notée la dernière fois : « kg », sinon « kg de lest » */
  weighted: boolean;
  value: DoneSet;
  onChange: (v: DoneSet) => void;
  /** Temps de la dernière fois : point de départ d'un temps pas encore noté */
  time?: number | null;
  /** Un champ s'ouvre ou se ferme */
  onTyping: (on: boolean) => void;
};

/** Les nombres d'une série, à la même taille (lot 58a) : − et + de chaque côté, ou le clavier sur place en touchant le chiffre. */
export function SetNumbers({ exercise, weighted, value, onChange, time, onTyping }: Props) {
  // Un champ quitté : on attend la fin du toucher en cours, sinon le bouton visé bougerait sous le doigt.
  const leave = useRef<ReturnType<typeof setTimeout>>(undefined);
  const typed = (on: boolean) => {
    clearTimeout(leave.current);
    if (on) onTyping(true);
    else leave.current = setTimeout(() => onTyping(false), LEAVE_MS);
  };
  useEffect(() => {
    // Clavier fermé par le retour d'Android : le champ garde le focus, on le quitte pour que le ciel revienne.
    const sub = Keyboard.addListener('keyboardDidHide', () => Keyboard.dismiss());
    return () => {
      clearTimeout(leave.current);
      sub.remove();
    };
  }, []);
  return (
    <View>
      {setFields(exercise, weighted).map((f) => (
        <NumberRow
          key={f.key}
          field={f}
          none={f.key === 'load' && !value.load ? BODYWEIGHT : ''}
          text={setFieldText(exercise, f.key, value)}
          onType={(t) => {
            const next = typeSetField(exercise, f.key, value, t);
            if (next) onChange(next);
          }}
          onStep={(dir) => onChange(stepSetField(exercise, f.key, value, dir, time))}
          onTyping={typed}
        />
      ))}
    </View>
  );
}

function NumberRow({ field, none, text, onType, onStep, onTyping }: { field: SetField; /** À zéro, écrit à la place du nombre : « Poids du corps » (lot 65a) */ none: string; text: string; onType: (t: string) => void; onStep: (dir: 1 | -1) => void; onTyping: (on: boolean) => void }) {
  const c = useTheme();
  const { width, height } = useWindowDimensions();
  const small = height < SMALL.screen;
  const row = small ? SMALL.row : NUMBER_ROW;
  /** Texte en train d'être tapé ; null : la valeur retenue. Une saisie illisible s'efface en quittant le champ. */
  const [draft, setDraft] = useState<string | null>(null);
  /** « Poids du corps » touché : le champ s'ouvre, vide */
  const [opened, setOpened] = useState(false);
  const shown = draft ?? (none ? '' : text);
  // Le chiffre est au milieu, son unité à droite (lot 65b1) : les deux tiennent toujours entre − et +, petit écran compris.
  const [unit, ...rest] = field.unit.split(' ');
  const under = rest.join(' ');
  const room = Math.min(width, 440) - 48 - 88 - 2 * (UNIT_GAP + Math.max(unit.length * 11, under.length * 7.5));
  // Largeur de chaque signe, en part de sa taille : la virgule et le 1 sont plus étroits, l'unité doit rester près du nombre.
  const chars = Math.max(0.64, [...shown].reduce((w, s) => w + (s === '1' ? 0.45 : /\d/.test(s) ? 0.64 : 0.3), 0)) + 0.12;
  const size = Math.min(small ? SMALL.number : BIG, room / chars);
  // Largeur vraiment dessinée (le champ, lui, a de la marge) : l'unité se pose à la même distance de tous les nombres.
  const drawn = [...(shown || '–')].reduce((w, s) => w + (s === '1' ? 0.435 : s === ',' || s === ':' ? 0.275 : 0.61) * size - TIGHT, 0);
  const button = (dir: 1 | -1) => (
    <Pressable
      onPress={() => {
        setDraft(null);
        setOpened(false);
        onStep(dir);
      }}
      accessibilityRole="button"
      accessibilityLabel={dir > 0 ? field.more : field.less}
      style={({ pressed }) => [styles.step, dir > 0 ? styles.plus : styles.minus, pressed && styles.pressed]}>
      <LineIcon name={dir > 0 ? 'plus' : 'moins'} size={28} color="#D5D1C7" />
    </Pressable>
  );
  if (none && !opened && draft == null)
    return (
      <View style={[styles.row, { height: row }]}>
        <View style={[styles.step, styles.minus]} />
        <Pressable onPress={() => setOpened(true)} accessibilityRole="button" accessibilityLabel={`${none}. Écrire une charge`} style={({ pressed }) => [styles.none, pressed && styles.pressed]}>
          <Text style={[styles.noneText, { color: c.text }]} maxFontSizeMultiplier={1.1} numberOfLines={1} adjustsFontSizeToFit>
            {none}
          </Text>
        </Pressable>
        {button(1)}
      </View>
    );
  return (
    <View style={[styles.row, { height: row }]}>
      {button(-1)}
      <View style={styles.middle}>
        <TextInput
          autoFocus={opened}
          value={shown}
          onChangeText={(t) => {
            setDraft(t);
            onType(t);
          }}
          onFocus={() => onTyping(true)}
          onBlur={() => {
            setDraft(null);
            setOpened(false);
            onTyping(false);
          }}
          onSubmitEditing={() => Keyboard.dismiss()}
          selectTextOnFocus
          selectionColor={c.accent}
          keyboardType={field.decimal ? 'decimal-pad' : 'number-pad'}
          returnKeyType="done"
          maxLength={6}
          placeholder="–"
          placeholderTextColor={c.textSecondary}
          allowFontScaling={false}
          accessibilityLabel={field.label}
          style={[styles.number, { color: c.text, fontSize: size, height: row - 2, width: size * chars, borderBottomColor: draft == null ? 'transparent' : c.text }]}
        />
        {/* Posée sur la ligne du chiffre : chiffres et unités n'ont pas la même hauteur de lettre, on la calcule. */}
        <View pointerEvents="none" style={[styles.unitBox, { marginLeft: drawn / 2 + UNIT_AIR, top: row / 2 + size * DIGIT_BASE - UNIT_BASE }]}>
          <Text style={[styles.unit, { color: c.textSecondary }]} allowFontScaling={false} numberOfLines={1}>
            {unit}
          </Text>
          {under ? (
            <Text style={[styles.under, { color: c.textSecondary }]} allowFontScaling={false} numberOfLines={1}>
              {under}
            </Text>
          ) : null}
        </View>
      </View>
      {button(1)}
    </View>
  );
}

/** Série notée à corriger : son exercice, son rang et ce qui a été noté. */
export interface Fix {
  id: string;
  exercise: Pick<Exercise, 'kind' | 'target' | 'name'>;
  set: number;
  weighted: boolean;
  value: DoneSet;
}

/**
 * Correction de la dernière série (lot 58a), ouverte pendant le repos sans l'arrêter, ou depuis « ··· ». Clavier ouvert,
 * le panneau passe en haut : « Corriger » reste au-dessus du clavier.
 */
export function FixSheet({ fix, busy, error, onClose, onSave, onDelete }: { fix: Fix | null; busy: boolean; error: string; onClose: () => void; onSave: (v: DoneSet) => void; onDelete: () => void }) {
  const c = useTheme();
  // Le contenu reste connu pendant que le panneau descend.
  const [shown, setShown] = useState<Fix | null>(null);
  const [value, setValue] = useState<DoneSet | null>(null);
  const [typing, setTyping] = useState(false);
  if (fix && fix !== shown) {
    setShown(fix);
    setValue(fix.value);
    setTyping(false);
  }
  const changed = !!shown && !!value && (value.value !== shown.value.value || value.load !== shown.value.load || value.seconds !== shown.value.seconds);
  return (
    <Sheet visible={!!fix} onClose={onClose} title={shown ? `Série ${shown.set}, ${inSentence(shown.exercise.name)}` : ''} light dirty={changed} raised={typing}>
      {shown && value ? (
        <View>
          <SetNumbers exercise={shown.exercise} weighted={shown.weighted} value={value} onChange={setValue} time={shown.value.seconds} onTyping={setTyping} />
          {error ? (
            <Text style={[styles.error, { color: c.warn }]} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <Button
            label="Corriger"
            disabled={busy || !changed}
            onPress={() => {
              Keyboard.dismiss();
              onSave(value);
            }}
            style={styles.save}
          />
          {typing ? null : (
            <Pressable onPress={onDelete} disabled={busy} accessibilityRole="button" style={({ pressed }) => [styles.remove, pressed && styles.pressed]}>
              <LineIcon name="poubelle" size={22} color={c.miss} />
              <Text style={[styles.removeText, { color: c.miss }]}>Supprimer cette série</Text>
            </Pressable>
          )}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  middle: { flex: 1, minWidth: 0, height: '100%', alignItems: 'center', justifyContent: 'center' },
  step: { width: 60, height: 60, alignItems: 'center', justifyContent: 'center' },
  minus: { marginLeft: -16 },
  plus: { marginRight: -16 },
  number: { padding: 0, textAlign: 'center', fontFamily: Display.medium, letterSpacing: -TIGHT, borderBottomWidth: 2, includeFontPadding: false, outlineStyle: 'solid', outlineWidth: 0, flexShrink: 0 },
  none: { flex: 1, minWidth: 0, height: 60, alignItems: 'center', justifyContent: 'center' },
  noneText: { fontFamily: Display.medium, fontSize: 26, lineHeight: 34, letterSpacing: -0.4 },
  unitBox: { position: 'absolute', left: '50%' },
  unit: { fontSize: 20, lineHeight: 24, includeFontPadding: false },
  under: { fontSize: 14, lineHeight: 15, includeFontPadding: false },
  pressed: { opacity: 0.5 },
  error: { fontSize: 14, lineHeight: 20 },
  save: { minHeight: 54, borderRadius: Radius.big, marginTop: 12 },
  remove: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52 },
  removeText: { fontSize: 16 },
});
