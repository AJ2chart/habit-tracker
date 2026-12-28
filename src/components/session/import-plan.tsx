import { useState } from 'react';
import { Keyboard, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { LineIcon, type LineIconName } from '@/components/line-icon';
import { PlanPage } from '@/components/session/plan-page';
import { StepLine } from '@/components/session/start-panel';
import { TimeRow } from '@/components/time-field';
import { useTheme } from '@/hooks/use-theme';
import {
  addDays,
  askClaude,
  fixForClaude,
  formatDayShort,
  lateRow,
  overlapNote,
  planSpan,
  plural,
  readPaste,
  weekdayLabel,
  type Data,
  type DayKey,
  type ImportedProgram,
  type Paste,
  type Plan,
  type PlanRow,
} from '@/logic';

/** Au-delà d'autant de caractères d'un coup, c'est un collage : le clavier se ferme pour montrer le résultat. */
const PASTED = 20;

/** « Colle le texte » (lot 57d1) : lu dès qu'il est collé ; les erreurs repartent vers Claude par le menu Partager. */
export function PastePlan({ data, today, last, onBack, onRead }: { data: Data; today: DayKey; last: Plan | null; onBack: () => void; onRead: (p: ImportedProgram) => void }) {
  const c = useTheme();
  const [text, setText] = useState('');
  const [read, setRead] = useState<Paste>({ state: 'vide' });
  const [shareError, setShareError] = useState('');

  const change = (next: string) => {
    const r = readPaste(next);
    if (r.state === 'ok' || next.length - text.length > PASTED) Keyboard.dismiss();
    setText(next);
    setRead(r);
    setShareError('');
    if (r.state === 'ok') onRead(r.program);
  };
  const share = (message: string) => {
    setShareError('');
    Share.share({ message }).catch((e: unknown) => {
      // Menu refermé sans choisir : ce n'est pas une panne.
      if ((e as Error)?.name !== 'AbortError') setShareError('Le menu Partager n’a pas pu s’ouvrir. Réessaie.');
    });
  };
  const wrong = read.state === 'faux' ? read : null;
  return (
    <PlanPage key="coller" label="Nouveau programme" onBack={onBack} title="Colle le texte" sub="Toute la réponse de Claude, d’un coup.">
      <TextInput
        accessibilityLabel="Texte du programme"
        value={text}
        onChangeText={change}
        placeholder="Appui long, puis Coller"
        placeholderTextColor={c.textSecondary}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        style={[styles.paste, { color: c.textSecondary, borderColor: c.line }]}
      />
      {wrong ? (
        <View style={styles.wrong} accessibilityLiveRegion="polite">
          <Text style={[styles.wrongTitle, { color: c.miss }]} accessibilityRole="alert">
            {wrong.cut === 'rien' ? 'Il n’y a pas de programme dans ce texte.' : wrong.cut ? 'Il manque un bout du texte.' : `${plural(wrong.errors.length, 'chose')} à corriger`}
          </Text>
          {wrong.cut ? <Text style={[styles.text, { color: c.textSecondary }]}>Copie tout, de la première à la dernière accolade.</Text> : null}
          {wrong.cut
            ? null
            : wrong.errors.map((e) => (
                <Text key={e} style={[styles.text, { color: c.textSecondary }]}>
                  {e}
                </Text>
              ))}
        </View>
      ) : null}
      {wrong && wrong.cut !== 'rien' ? (
        <ActionLine icon="exporter" label="Envoyer à Claude" sub={wrong.cut ? 'Pour qu’il le redonne en entier' : 'La liste de ce qui ne va pas'} onPress={() => share(fixForClaude(wrong.errors))} />
      ) : (
        <ActionLine icon="exporter" label="Demander un programme à Claude" sub="Avec le mode d’emploi, tes exercices et tes dernières charges" onPress={() => share(askClaude(data, today, last))} />
      )}
      {shareError ? (
        <Text style={[styles.text, { color: c.miss }]} accessibilityRole="alert">
          {shareError}
        </Text>
      ) : null}
    </PlanPage>
  );
}

function ActionLine({ icon, label, sub, onPress }: { icon: LineIconName; label: string; sub: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.share, pressed && { opacity: 0.6 }]}>
      <LineIcon name={icon} size={22} color={c.textSecondary} />
      <View style={styles.texts}>
        <Text style={[styles.shareLabel, { color: c.text }]}>{label}</Text>
        <Text style={[styles.sub, { color: c.textSecondary }]}>{sub}</Text>
      </View>
    </Pressable>
  );
}

/** « Remplace tes 13 séances à venir, celles déjà faites restent » */
const replacedLabel = (n: number) => `${n > 1 ? `Remplace tes ${n} séances à venir` : n ? 'Remplace ta séance à venir' : 'S’ajoute à ton programme'}, celles déjà faites restent`;

/** Tableau Excel refusé (lot 57d2) : chaque erreur avec sa ligne, et un autre fichier à choisir. */
export function SheetErrors({ file, errors, busy, onBack, onChoose }: { file: string; errors: string[]; busy: boolean; onBack: () => void; onChoose: () => void }) {
  const c = useTheme();
  return (
    <PlanPage
      key="tableau"
      label="Nouveau programme"
      onBack={onBack}
      title="Tableau à corriger"
      sub={file ? `${file}.xlsx` : undefined}
      footer={{ label: 'Choisir un autre fichier', onPress: onChoose, disabled: busy }}>
      <View style={styles.wrong} accessibilityLiveRegion="polite">
        {errors.map((e) => (
          <Text key={e} style={[styles.text, { color: c.miss }]} accessibilityRole="alert">
            {e}
          </Text>
        ))}
        <Text style={[styles.text, { color: c.textSecondary }]}>Corrige-le dans Excel, enregistre-le, puis choisis-le de nouveau.</Text>
      </View>
    </PlanPage>
  );
}

/**
 * Récapitulatif avant d'importer (lot 57d1) : une ligne par séance de la semaine et son heure, ce qui change, le début.
 * Tableau du programme en cours (lot 57d2) : `replace`, ses séances à venir sont remplacées ; `swap` passe à l'autre choix.
 */
export function ImportRecap({
  data,
  today,
  program,
  rows,
  changes,
  replace,
  swap,
  start,
  min,
  error,
  busy,
  onHour,
  onStart,
  onBack,
  onImport,
}: {
  data: Data;
  today: DayKey;
  program: ImportedProgram;
  rows: PlanRow[];
  /** Ce qui change d'une semaine à l'autre */
  changes: string[];
  /** Nombre de séances à venir remplacées ; absent : nouveau programme */
  replace?: number;
  swap?: { label: string; sub: string; onPress: () => void };
  start: DayKey;
  /** Premier lundi possible */
  min: DayKey;
  error: string;
  busy: boolean;
  onHour: (key: string, hour: string) => void;
  onStart: (d: DayKey) => void;
  onBack: () => void;
  onImport: () => void;
}) {
  const c = useTheme();
  /** Heures de départ : « Sans heure » touchée de nouveau repart de là */
  const [first] = useState(rows);
  const count = plural(program.sessions.length, 'séance');
  const replacing = replace !== undefined;
  const overlap = replacing ? '' : overlapNote(data, start, program.weeks, today);
  return (
    <PlanPage
      key="recap"
      label="Nouveau programme"
      onBack={onBack}
      title={program.name}
      sub={`${replacing ? replacedLabel(replace) : plural(program.weeks, 'semaine')}. Touche une séance pour changer son heure, toutes les semaines.`}
      notice={
        error ? (
          <Text style={[styles.notice, { color: c.miss }]} accessibilityRole="alert">
            {error}
          </Text>
        ) : null
      }
      footer={{ label: replacing ? `${replace ? 'Remplacer par' : 'Ajouter'} ${count}` : `Importer ${count}`, onPress: onImport, disabled: busy || rows.some((r) => lateRow(r)) }}>
      {/* En haut : sous une semaine pleine, on ne verrait que le bouton « Remplacer ». */}
      {swap ? <ActionLine icon="refaire" {...swap} /> : null}
      <View style={styles.rows}>
        {rows.map((r, i) => {
          const day = weekdayLabel(r.weekday);
          const late = lateRow(r);
          return (
            <View key={r.key}>
              <TimeRow
                day={rows[i - 1]?.weekday === r.weekday ? '' : `${day.slice(0, 3)}.`}
                label={r.name}
                spoken={`${day}, ${r.name}`}
                sub={r.exercises ? plural(r.exercises, 'exercice') : undefined}
                value={r.hour}
                suggested={first.find((x) => x.key === r.key)?.hour || '18:00'}
                onChange={(hour) => onHour(r.key, hour)}
              />
              {late ? (
                <Text style={[styles.late, { color: c.miss }]} accessibilityRole="alert">
                  {late}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
      {changes.length ? (
        <View style={styles.changes}>
          {changes.map((t) => (
            <Text key={t} style={[styles.text, { color: c.textSecondary }]}>
              {t}
            </Text>
          ))}
        </View>
      ) : null}
      {replacing ? null : (
        <View style={[styles.start, { borderTopColor: c.line }]}>
          <StepLine label="Début" value={formatDayShort(start, true)} less={start > min ? () => onStart(addDays(start, -7)) : undefined} more={() => onStart(addDays(start, 7))} />
          <Text style={[styles.text, { color: c.textSecondary }]}>{planSpan(start, program.weeks)}</Text>
          {overlap ? <Text style={[styles.text, { color: c.text }]}>{overlap}</Text> : null}
        </View>
      )}
    </PlanPage>
  );
}

const styles = StyleSheet.create({
  paste: { height: 180, marginTop: 20, borderWidth: 1, borderRadius: 16, padding: 16, fontSize: 14, lineHeight: 21, textAlignVertical: 'top' },
  wrong: { marginTop: 20, gap: 6 },
  wrongTitle: { fontSize: 16, lineHeight: 22 },
  text: { fontSize: 15, lineHeight: 21 },
  share: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, marginTop: 14 },
  texts: { flex: 1, minWidth: 0 },
  shareLabel: { fontSize: 16, lineHeight: 21 },
  sub: { fontSize: 14, lineHeight: 19, marginTop: 1 },
  rows: { marginTop: 18 },
  late: { fontSize: 14, lineHeight: 19, marginLeft: 52, marginBottom: 8 },
  changes: { marginTop: 14, gap: 4 },
  start: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 18, paddingTop: 6, gap: 4 },
  notice: { fontSize: 14, lineHeight: 20, textAlign: 'center', paddingHorizontal: 24, paddingTop: 8 },
});
