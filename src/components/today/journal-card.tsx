import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Card, Chip } from '@/components/ui';
import { EnergyLabels, MoodColors, MoodLabels, Radius } from '@/constants/theme';
import { useAutoGrow } from '@/hooks/use-auto-grow';
import { useAutosaveText } from '@/hooks/use-autosave-text';
import { useTheme } from '@/hooks/use-theme';
import {
  PRIORITY_KEPT_LABELS,
  PRIORITY_QUESTION,
  tagsOf,
  toggleTag,
  type Energy,
  type Mood,
  type MorningEntry,
  type MorningQuestion,
  type PriorityKept,
} from '@/logic';
import { useOnChange } from '@/hooks/use-on-change';

type Entry = { mood: Mood | null; energy: Energy | null; text: string };

/** Humeur et énergie, enregistrées au toucher (toucher de nouveau pour retirer). */
function MoodEnergy({ mood, energy, onChange }: { mood: Mood | null; energy: Energy | null; onChange: (mood: Mood | null, energy: Energy | null) => void }) {
  const c = useTheme();
  return (
    <>
      <View style={styles.row} accessibilityLabel="Humeur">
        {MoodLabels.map((l, i) => (
          <Chip key={l} label={l} selected={mood === i} style={styles.flex} fixed onPress={() => onChange(mood === i ? null : (i as Mood), energy)}>
            <View style={[styles.dot, { backgroundColor: MoodColors[i] }]} />
          </Chip>
        ))}
      </View>
      <Text style={[styles.label, { color: c.textSecondary }]}>Énergie</Text>
      <View style={styles.row} accessibilityLabel="Énergie">
        {EnergyLabels.map((l, i) => (
          <Chip key={l} label={l} selected={energy === i} style={styles.flex} fixed onPress={() => onChange(mood, energy === i ? null : (i as Energy))}>
            <View style={[styles.batt, { borderColor: c.textSecondary }]}>
              <View style={{ width: `${(i + 1) * 20}%` as `${number}%`, height: '100%', backgroundColor: c.text, borderRadius: 1 }} />
            </View>
          </Chip>
        ))}
      </View>
    </>
  );
}

const INPUT_MIN = 48;
/** Environ 12 lignes ; au-delà, le champ défile (le clavier garde la ligne tapée visible). */
const INPUT_MAX = 280;

/** Champ de texte multiligne qui grandit avec le texte. */
function NoteInput({ value, onChangeText, onBlur, placeholder, label }: { value: string; onChangeText: (t: string) => void; onBlur: () => void; placeholder: string; label: string }) {
  const c = useTheme();
  const ref = useAutoGrow(value, INPUT_MIN, INPUT_MAX);
  return (
    <TextInput
      ref={ref}
      value={value}
      onChangeText={onChangeText}
      onBlur={onBlur}
      multiline
      placeholder={placeholder}
      placeholderTextColor={c.textSecondary}
      accessibilityLabel={label}
      style={[styles.input, { color: c.text, backgroundColor: c.background, borderColor: c.line }]}
    />
  );
}

/**
 * Journal du jour. Humeur et énergie s'enregistrent au toucher ;
 * la note s'enregistre 0,6 s après la dernière frappe et en quittant le champ.
 */
export function JournalCard({
  day,
  entry,
  onSave,
  title = 'Journal',
  placeholder = 'Une note sur ta journée… #étiquettes',
  tags = [],
  header,
  footer,
}: {
  day: string;
  entry: Entry | undefined;
  onSave: (e: Entry) => void;
  title?: string;
  placeholder?: string;
  /** Étiquettes proposées sous la note, dans l'ordre */
  tags?: string[];
  /** Haut de carte (rappel de la priorité du matin, le soir) */
  header?: ReactNode;
  /** Bas de carte (bouton « Terminé », par exemple) */
  footer?: ReactNode;
}) {
  const mood = entry?.mood ?? null;
  const energy = entry?.energy ?? null;
  const note = useAutosaveText(day, entry?.text ?? '', (t) => onSave({ mood, energy, text: t }));

  return (
    <Card title={title}>
      {header}
      <MoodEnergy mood={mood} energy={energy} onChange={(m, e) => onSave({ mood: m, energy: e, text: note.text })} />
      <NoteInput value={note.text} onChangeText={note.change} onBlur={note.blur} placeholder={placeholder} label={`${title} : note`} />
      {tags.length ? <TagPicker text={note.text} tags={tags} onToggle={(tag) => note.set(toggleTag(note.text, tag))} /> : null}
      {footer}
    </Card>
  );
}

/** Une question guidée du matin : libellé en petit au-dessus, réponse facultative. */
function QuestionField({ day, label, value, onSave, children }: { day: string; label: string; value: string; onSave: (t: string) => void; children?: (text: string, set: (t: string) => void) => ReactNode }) {
  const c = useTheme();
  const f = useAutosaveText(day, value, onSave);
  return (
    <View style={styles.question}>
      <Text style={[styles.label, { color: c.textSecondary }]}>{label}</Text>
      <NoteInput value={f.text} onChangeText={f.change} onBlur={f.blur} placeholder="Facultatif" label={label} />
      {children?.(f.text, f.set)}
    </View>
  );
}

/** Nombre d'étiquettes visibles avant « + ». */
const VISIBLE_TAGS = 8;

/**
 * Étiquettes à toucher pour les ajouter à la note (ou les retirer). Celles déjà dans la note
 * passent devant, en surbrillance ; « + » montre toutes les autres.
 */
function TagPicker({ text, tags, onToggle }: { text: string; tags: string[]; onToggle: (tag: string) => void }) {
  const c = useTheme();
  const [all, setAll] = useState(false);
  const used = tagsOf(text);
  const rest = tags.filter((t) => !used.includes(t.toLowerCase()));
  const shown = all ? rest : rest.slice(0, Math.max(0, VISIBLE_TAGS - used.length));
  const hidden = rest.length - shown.length;
  const pill = (tag: string, on: boolean) => (
    <Pressable
      key={tag}
      onPress={() => onToggle(tag)}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={on ? `Retirer l'étiquette ${tag}` : `Ajouter l'étiquette ${tag}`}
      hitSlop={4}
      style={({ pressed }) => [
        styles.tag,
        { borderColor: on ? c.text : c.line, backgroundColor: on ? c.backgroundSelected : 'transparent' },
        pressed && { opacity: 0.6 },
      ]}>
      <Text style={[styles.tagText, { color: on ? c.text : c.textSecondary }]}>{`#${tag}`}</Text>
    </Pressable>
  );
  return (
    <View style={styles.tags}>
      {used.map((t) => pill(t, true))}
      {shown.map((t) => pill(t, false))}
      {hidden > 0 || all ? (
        <Pressable
          onPress={() => setAll(!all)}
          accessibilityRole="button"
          accessibilityLabel={all ? 'Moins d’étiquettes' : `${hidden} autres étiquettes`}
          hitSlop={4}
          style={[styles.tag, { borderColor: c.line, borderStyle: 'dashed' }]}>
          <Text style={[styles.tagText, { color: c.textSecondary }]}>{all ? 'Moins' : `+ ${hidden}`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * Carte humeur repliable (matin ou soir) : une ligne de résumé une fois l'humeur notée
 * (toucher pour modifier), sinon la carte complète. « Terminé » replie la carte ;
 * tout est déjà enregistré au fil de la saisie.
 */
function FoldingMoodCard({
  day,
  label,
  mood,
  energy,
  details,
  startEditing,
  onDone,
  children,
}: {
  day: string;
  label: string;
  /** Ouverte directement en modification */
  startEditing?: boolean;
  /** Appelé par « Terminé » */
  onDone?: () => void;
  mood: Mood | null;
  energy: Energy | null;
  /** Fin du résumé replié, sur une ligne */
  details: string[];
  /** Carte complète, avec le bas de carte à y placer */
  children: (footer: ReactNode) => ReactNode;
}) {
  const c = useTheme();
  const [editing, setEditing] = useState(mood == null || !!startEditing);
  useOnChange(day, () => setEditing(mood == null || !!startEditing));

  if (mood != null && !editing) {
    return (
      <Pressable onPress={() => setEditing(true)} accessibilityRole="button" accessibilityLabel={`Modifier : ${label.toLowerCase()}`}>
        <Card>
          <View style={styles.summary}>
            <Text style={[styles.label, { color: c.textSecondary }]}>{label}</Text>
            <View style={[styles.dot, { backgroundColor: MoodColors[mood], alignSelf: 'center' }]} />
            <Text style={[styles.summaryText, { color: c.text }]}>{MoodLabels[mood]}</Text>
            {energy != null ? <Text style={[styles.summaryText, { color: c.textSecondary }]}>{`· énergie ${EnergyLabels[energy].toLowerCase()}`}</Text> : null}
            {details.length ? (
              <Text numberOfLines={1} style={[styles.summaryText, { color: c.textSecondary, flex: 1 }]}>{`· ${details.join(' · ')}`}</Text>
            ) : null}
          </View>
        </Card>
      </Pressable>
    );
  }

  return children(
    mood != null ? (
      <View style={{ alignItems: 'flex-end' }}>
        <Button
          label="Terminé"
          onPress={() => {
            setEditing(false);
            onDone?.();
          }}
          style={{ paddingVertical: 9 }}
        />
      </View>
    ) : null,
  );
}

/**
 * Matin : humeur et énergie, puis les questions guidées, toutes facultatives et les mêmes chaque jour.
 * « Ma priorité du jour » passe devant (colonne `note`, avec ses #étiquettes) ; chaque réponse
 * s'enregistre seule, 0,6 s après la dernière frappe.
 */
export function MorningMoodCard({
  day,
  entry,
  questions,
  onSave,
  tags = [],
  startEditing,
  onDone,
}: {
  day: string;
  entry: MorningEntry | undefined;
  startEditing?: boolean;
  onDone?: () => void;
  /** Questions réglables, après la priorité */
  questions: MorningQuestion[];
  onSave: (patch: { mood?: Mood | null; energy?: Energy | null; note?: string; answers?: Record<string, string> }) => void;
  tags?: string[];
}) {
  const mood = entry?.mood ?? null;
  const energy = entry?.energy ?? null;
  return (
    <FoldingMoodCard day={day} label="Ce matin" mood={mood} energy={energy} details={entry?.note.trim() ? [entry.note.trim()] : []} startEditing={startEditing} onDone={onDone}>
      {(footer) => (
        <Card title="Ce matin">
          <MoodEnergy mood={mood} energy={energy} onChange={(m, e) => onSave({ mood: m, energy: e })} />
          <QuestionField day={day} label={PRIORITY_QUESTION.label} value={entry?.note ?? ''} onSave={(t) => onSave({ note: t })}>
            {(text, set) => (tags.length ? <TagPicker text={text} tags={tags} onToggle={(tag) => set(toggleTag(text, tag))} /> : null)}
          </QuestionField>
          {questions.map((q) => (
            <QuestionField key={q.id} day={day} label={q.label} value={entry?.answers[q.id] ?? ''} onSave={(t) => onSave({ answers: { [q.id]: t } })} />
          ))}
          {footer}
        </Card>
      )}
    </FoldingMoodCard>
  );
}

const KEPT_SUMMARY: Record<PriorityKept, string> = { 2: 'priorité tenue', 1: 'priorité tenue en partie', 0: 'priorité non tenue' };

/** Le soir : rappel de la priorité du matin, et si elle a été tenue. */
function PriorityReview({ priority, kept, onChange }: { priority: string; kept: PriorityKept | null; onChange: (v: PriorityKept | null) => void }) {
  const c = useTheme();
  return (
    <View style={[styles.review, { borderColor: c.line }]}>
      <Text style={[styles.label, { color: c.textSecondary }]}>Ta priorité de ce matin</Text>
      <Text style={[styles.reviewText, { color: c.text }]} numberOfLines={4}>
        {priority}
      </Text>
      <View style={styles.row} accessibilityLabel="Priorité tenue ?">
        {([2, 1, 0] as const).map((v) => (
          <Chip key={v} label={PRIORITY_KEPT_LABELS[v]} selected={kept === v} style={styles.flex} onPress={() => onChange(kept === v ? null : v)} />
        ))}
      </View>
    </View>
  );
}

/** Journal du soir : même comportement que le matin, avec le rappel de la priorité du matin si elle a été écrite. */
export function EveningMoodCard({
  day,
  entry,
  onSave,
  tags,
  morning,
  onPriorityKept,
}: {
  day: string;
  entry: Entry | undefined;
  onSave: (e: Entry) => void;
  tags?: string[];
  morning?: MorningEntry;
  onPriorityKept: (v: PriorityKept | null) => void;
}) {
  const priority = morning?.note.trim() ?? '';
  const kept = morning?.priorityKept ?? null;
  const details = [priority && kept != null ? KEPT_SUMMARY[kept] : '', entry?.text ?? ''].filter(Boolean);
  return (
    <FoldingMoodCard day={day} label="Ce soir" mood={entry?.mood ?? null} energy={entry?.energy ?? null} details={details}>
      {(footer) => (
        <JournalCard
          day={day}
          title="Ce soir"
          placeholder="Une note sur ta journée… #étiquettes"
          tags={tags}
          entry={entry}
          onSave={onSave}
          header={priority ? <PriorityReview priority={priority} kept={kept} onChange={onPriorityKept} /> : null}
          footer={footer}
        />
      )}
    </FoldingMoodCard>
  );
}

const styles = StyleSheet.create({
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  tagText: { fontSize: 13, fontWeight: '500' },
  summary: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  summaryText: { fontSize: 15 },
  row: { flexDirection: 'row', gap: 6 },
  flex: { flex: 1 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  batt: { width: 22, height: 10, borderWidth: 1.5, borderRadius: 3, padding: 1 },
  label: { fontSize: 13 },
  question: { gap: 6 },
  review: { gap: 6, borderWidth: 1, borderRadius: Radius.control, padding: 10 },
  reviewText: { fontSize: 15, lineHeight: 20 },
  input: { minHeight: INPUT_MIN, maxHeight: INPUT_MAX, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, textAlignVertical: 'top' },
});
