import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Card, Chip, Sheet, TextButton } from '@/components/ui';
import { Display, EnergyLabels, MoodColors, MoodLabels, Radius } from '@/constants/theme';
import { useAutoGrow } from '@/hooks/use-auto-grow';
import { useAutosaveText } from '@/hooks/use-autosave-text';
import { useTheme } from '@/hooks/use-theme';
import {
  PARADE,
  PRIORITY_KEPT_LABELS,
  PRIORITY_QUESTION,
  WAKE_QUESTION,
  answerLabel,
  cleanTag,
  searchTags,
  tagsOf,
  toggleTag,
  type Energy,
  type Mood,
  type MorningEntry,
  type MorningQuestion,
  type PriorityKept,
  type Slot,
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
  allTags,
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
  /** Toutes les étiquettes (recherche, « Tous les tags ») */
  allTags?: string[];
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
      {tags.length ? <TagPicker text={note.text} tags={tags} all={allTags} onToggle={(tag) => note.set(toggleTag(note.text, tag))} /> : null}
      {footer}
    </Card>
  );
}

/** Une question guidée du matin : libellé en petit au-dessus, réponse facultative. */
function QuestionField({
  day,
  label,
  value,
  onSave,
  placeholder = 'Facultatif',
  children,
}: {
  day: string;
  label: string;
  value: string;
  onSave: (t: string) => void;
  placeholder?: string;
  children?: (text: string, set: (t: string) => void) => ReactNode;
}) {
  const c = useTheme();
  const f = useAutosaveText(day, value, onSave);
  return (
    <View style={styles.question}>
      <Text style={[styles.label, { color: c.textSecondary }]}>{label}</Text>
      <NoteInput value={f.text} onChangeText={f.change} onBlur={f.blur} placeholder={placeholder} label={label} />
      {children?.(f.text, f.set)}
    </View>
  );
}

/** Nombre de pastilles d'étiquettes proposées (les plus utilisées ou récentes). */
const TOP_TAGS = 6;

/**
 * Étiquettes à toucher pour les ajouter à la note (ou les retirer) : celles déjà dans la note,
 * puis les 6 plus utilisées. Un champ de recherche propose les autres au fil de la frappe
 * (ou en crée une nouvelle) ; la liste complète est dans la feuille « Tous les tags ».
 */
function TagPicker({ text, tags, all = tags, onToggle }: { text: string; tags: string[]; all?: string[]; onToggle: (tag: string) => void }) {
  const c = useTheme();
  const [query, setQuery] = useState('');
  const [sheet, setSheet] = useState(false);
  const used = tagsOf(text);
  const isUsed = (t: string) => used.includes(t.toLowerCase());
  const top = tags.filter((t) => !isUsed(t)).slice(0, Math.max(0, TOP_TAGS - used.length));
  const found = searchTags([...new Set([...all, ...tags])], query);
  const created = cleanTag(query);
  const canCreate = !!created && !found.some((t) => t.toLowerCase() === created);
  const pick = (tag: string) => {
    onToggle(tag);
    setQuery('');
  };
  const pill = (tag: string, on: boolean, onPress = () => onToggle(tag)) => (
    <Pressable
      key={tag}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={on ? `Retirer l'étiquette ${tag}` : `Ajouter l'étiquette ${tag}`}
      hitSlop={4}
      style={({ pressed }) => [
        styles.tag,
        { borderColor: on ? c.accent : c.line, backgroundColor: on ? c.backgroundSelected : 'transparent' },
        pressed && { opacity: 0.6 },
      ]}>
      <Text style={[styles.tagText, { color: on ? c.text : c.textSecondary }]}>{`#${tag}`}</Text>
    </Pressable>
  );
  return (
    <View style={styles.tagBox}>
      <View style={styles.tags}>
        {used.map((t) => pill(t, true))}
        {top.map((t) => pill(t, false))}
      </View>
      <View style={styles.tagSearchRow}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => (found[0] ? pick(found[0]) : canCreate ? pick(created) : undefined)}
          placeholder="Chercher ou créer un tag"
          placeholderTextColor={c.textSecondary}
          accessibilityLabel="Chercher ou créer un tag"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          submitBehavior="submit"
          style={[styles.tagSearch, { color: c.text, backgroundColor: c.background, borderColor: c.line }]}
        />
        <TextButton label="Tous les tags" onPress={() => setSheet(true)} accessibilityLabel="Tous les tags" />
      </View>
      {query.trim() ? (
        <View style={styles.tags}>
          {found.map((t) => pill(t, isUsed(t), () => pick(t)))}
          {canCreate ? (
            <Pressable
              onPress={() => pick(created)}
              accessibilityRole="button"
              accessibilityLabel={`Créer l'étiquette ${created}`}
              hitSlop={4}
              style={({ pressed }) => [styles.tag, { borderColor: c.accent, borderStyle: 'dashed' }, pressed && { opacity: 0.6 }]}>
              <Text style={[styles.tagText, { color: c.accent }]}>{`Créer #${created}`}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <Sheet visible={sheet} onClose={() => setSheet(false)} title="Tous les tags">
        <View style={styles.tags}>
          {[...new Set([...used, ...all])].map((t) => pill(t, isUsed(t)))}
        </View>
        <Button label="Terminé" onPress={() => setSheet(false)} />
      </Sheet>
    </View>
  );
}

/**
 * Carte repliable (matin ou soir) : une ligne de résumé une fois remplie (toucher pour modifier),
 * sinon la carte complète. « Terminé » replie la carte ; tout est déjà enregistré au fil de la saisie.
 */
function FoldingCard({
  day,
  label,
  filled,
  summary,
  startEditing,
  onDone,
  children,
}: {
  day: string;
  label: string;
  /** Assez rempli pour se replier (humeur du soir, énergie du matin) */
  filled: boolean;
  /** Contenu de la ligne repliée, après le libellé */
  summary: ReactNode;
  /** Ouverte directement en modification */
  startEditing?: boolean;
  /** Appelé par « Terminé » */
  onDone?: () => void;
  /** Carte complète, avec le bas de carte à y placer */
  children: (footer: ReactNode) => ReactNode;
}) {
  const c = useTheme();
  const [editing, setEditing] = useState(!filled || !!startEditing);
  useOnChange(day, () => setEditing(!filled || !!startEditing));

  if (filled && !editing) {
    return (
      <Pressable onPress={() => setEditing(true)} accessibilityRole="button" accessibilityLabel={`Modifier : ${label.toLowerCase()}`}>
        <Card>
          <View style={styles.summary}>
            <Text style={[styles.label, { color: c.textSecondary }]}>{label}</Text>
            {summary}
          </View>
        </Card>
      </Pressable>
    );
  }

  return children(
    filled ? (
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

/** Fin de ligne repliée : « · priorité … », sur une ligne. */
function SummaryDetails({ details }: { details: string[] }) {
  const c = useTheme();
  return details.length ? (
    <Text numberOfLines={1} style={[styles.summaryText, { color: c.textSecondary, flex: 1 }]}>{`· ${details.join(' · ')}`}</Text>
  ) : null;
}

/**
 * Énergie du matin, dessinée comme la batterie de Volt : 5 crans à toucher (toucher le cran choisi le retire).
 * Valeur enregistrée 0 à 4 (« Vide » à « Pleine »), affichée de 1 à 5.
 */
export function EnergyBattery({ value, onChange }: { value: Energy | null; onChange: (v: Energy | null) => void }) {
  const c = useTheme();
  return (
    <View style={styles.energy}>
      <View style={styles.energyHead}>
        <Text style={[styles.label, { color: c.textSecondary }]}>Mon énergie</Text>
        <Text style={[styles.energyValue, { color: value != null ? c.accent : c.textSecondary }]}>
          {value != null ? `${value + 1}/5 · ${EnergyLabels[value]}` : 'Touche un cran'}
        </Text>
      </View>
      <View style={styles.energyRow} accessibilityLabel="Énergie">
        <View style={[styles.energyBody, { borderColor: c.text }]}>
          {EnergyLabels.map((l, i) => {
            const on = value != null && i <= value;
            return (
              <Pressable
                key={l}
                onPress={() => onChange(value === i ? null : (i as Energy))}
                accessibilityRole="button"
                accessibilityState={{ selected: value === i }}
                aria-selected={value === i}
                accessibilityLabel={`Énergie ${i + 1} sur 5`}
                hitSlop={{ top: 8, bottom: 8 }}
                style={({ pressed }) => [styles.energyCell, { backgroundColor: on ? c.accent : c.backgroundSelected }, pressed && { opacity: 0.6 }]}
              />
            );
          })}
        </View>
        <View style={[styles.energyTip, { backgroundColor: c.text }]} />
      </View>
    </View>
  );
}

/** Petite batterie du résumé replié (lecture seule). */
function EnergyMini({ value }: { value: Energy }) {
  const c = useTheme();
  return (
    <View style={[styles.energyMini, { borderColor: c.textSecondary }]}>
      <View style={{ width: `${(value + 1) * 20}%` as `${number}%`, height: '100%', backgroundColor: c.accent, borderRadius: 1 }} />
    </View>
  );
}

/** Nombre de blocs proposés pour la priorité avant « + N autres ». */
const PRIORITY_CHOICES = 5;

/**
 * « Ma priorité du jour » : une étoile à toucher sur un bloc ou une tâche du planning (épinglé),
 * ou une nouvelle tâche créée ici. Une priorité écrite avant déc. 2026 reste affichée en lecture.
 */
function PriorityPicker({
  slots,
  pinnedId,
  legacy,
  onPin,
  onNewTask,
}: {
  slots: Slot[];
  pinnedId: string | null;
  legacy: string;
  onPin: (id: string | null) => void;
  onNewTask: (title: string) => void;
}) {
  const c = useTheme();
  const [more, setMore] = useState(false);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const ordered = [...slots.filter((s) => s.id === pinnedId), ...slots.filter((s) => s.id !== pinnedId)];
  const shown = more ? ordered : ordered.slice(0, PRIORITY_CHOICES);
  const hidden = ordered.length - shown.length;
  const submit = () => {
    const t = title.trim();
    if (!t) return;
    onNewTask(t);
    setTitle('');
    setAdding(false);
  };
  return (
    <View style={styles.question}>
      <Text style={[styles.label, { color: c.textSecondary }]}>{PRIORITY_QUESTION.label}</Text>
      {legacy && !pinnedId ? <Text style={[styles.legacy, { color: c.textSecondary }]}>{`Écrit ce matin : ${legacy}`}</Text> : null}
      {shown.map((s) => {
        const on = s.id === pinnedId;
        return (
          <Pressable
            key={s.id}
            onPress={() => onPin(on ? null : s.id)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            accessibilityLabel={on ? `Retirer la priorité ${s.title}` : `Choisir comme priorité : ${s.title}`}
            style={({ pressed }) => [styles.prio, { borderColor: on ? c.accent : c.line, backgroundColor: on ? c.backgroundSelected : 'transparent' }, pressed && { opacity: 0.6 }]}>
            <Text style={[styles.star, { color: on ? c.accent : c.textSecondary }]}>{on ? '★' : '☆'}</Text>
            <Text numberOfLines={1} style={[styles.prioTitle, { color: c.text }]}>
              {s.title}
            </Text>
            <Text style={[styles.prioTime, { color: c.textSecondary }]}>{s.untimed ? 'sans heure' : s.start}</Text>
          </Pressable>
        );
      })}
      {hidden > 0 || more ? (
        <TextButton label={more ? 'Moins' : `+ ${hidden} autres`} onPress={() => setMore(!more)} accessibilityLabel={more ? 'Moins de blocs' : `${hidden} autres blocs`} />
      ) : null}
      {adding ? (
        <View style={styles.tagSearchRow}>
          <TextInput
            value={title}
            onChangeText={setTitle}
            onSubmitEditing={submit}
            autoFocus
            placeholder="Nom de la tâche"
            placeholderTextColor={c.textSecondary}
            accessibilityLabel="Nom de la nouvelle tâche prioritaire"
            returnKeyType="done"
            submitBehavior="submit"
            maxLength={80}
            style={[styles.tagSearch, { color: c.text, backgroundColor: c.background, borderColor: c.line }]}
          />
          <Button label="Ajouter" onPress={submit} style={{ paddingVertical: 9 }} />
        </View>
      ) : (
        <TextButton label="+ Nouvelle tâche" onPress={() => setAdding(true)} accessibilityLabel="Nouvelle tâche prioritaire" />
      )}
    </View>
  );
}

/** Champ court d'une ligne, enregistré 0,6 s après la dernière frappe (« Ma parade »). */
function ShortField({ day, label, value, onSave }: { day: string; label: string; value: string; onSave: (t: string) => void }) {
  const c = useTheme();
  const f = useAutosaveText(day, value, onSave);
  return (
    <View style={styles.question}>
      <Text style={[styles.label, { color: c.textSecondary }]}>{label}</Text>
      <TextInput
        value={f.text}
        onChangeText={f.change}
        onBlur={f.blur}
        placeholder="En une phrase"
        placeholderTextColor={c.textSecondary}
        accessibilityLabel={label}
        maxLength={140}
        returnKeyType="done"
        style={[styles.tagSearch, { color: c.text, backgroundColor: c.background, borderColor: c.line }]}
      />
    </View>
  );
}

export type MorningPatch = { energy?: Energy | null; answers?: Record<string, string>; prioritySlot?: string | null };

/**
 * Matin, dans un ordre fixe (pour l'analyse) : l'énergie (batterie à 5 crans), « Ressenti au réveil » avec
 * ses #étiquettes, la priorité du jour (un bloc épinglé), puis les questions guidées (« dérailler » suivie
 * de « Ma parade », « Ce qui me motive »…), toutes facultatives et les mêmes chaque jour.
 * Les réponses à des questions retirées restent affichées, en lecture.
 */
export function MorningMoodCard({
  day,
  entry,
  questions,
  onSave,
  tags = [],
  allTags,
  slots,
  pinnedId,
  onNewTask,
  startEditing,
  onDone,
}: {
  day: string;
  entry: MorningEntry | undefined;
  startEditing?: boolean;
  onDone?: () => void;
  /** Questions réglables, après la priorité */
  questions: MorningQuestion[];
  onSave: (patch: MorningPatch) => void;
  /** Étiquettes proposées en pastilles */
  tags?: string[];
  /** Toutes les étiquettes (recherche, « Tous les tags ») */
  allTags?: string[];
  /** Blocs du jour pouvant devenir la priorité */
  slots: Slot[];
  pinnedId: string | null;
  onNewTask: (title: string) => void;
}) {
  const c = useTheme();
  const energy = entry?.energy ?? null;
  const mood = entry?.mood ?? null;
  const answers = entry?.answers ?? {};
  const legacy = entry?.note.trim() ?? '';
  const priority = slots.find((s) => s.id === pinnedId)?.title ?? legacy;
  const ids = new Set([...questions.map((q) => q.id), WAKE_QUESTION.id]);
  const hasParade = ids.has(PARADE.parentId);
  // Réponses à des questions qui ne sont plus posées : lisibles, pas modifiables.
  const old = Object.entries(answers).filter(([id, a]) => a.trim() && !ids.has(id) && !(id === PARADE.id && hasParade));
  return (
    <FoldingCard
      day={day}
      label="Ce matin"
      filled={energy != null || mood != null}
      startEditing={startEditing}
      onDone={onDone}
      summary={
        <>
          {energy != null ? (
            <>
              <EnergyMini value={energy} />
              <Text style={[styles.summaryText, { color: c.text }]}>{`Énergie ${energy + 1}/5`}</Text>
            </>
          ) : mood != null ? (
            <Text style={[styles.summaryText, { color: c.text }]}>{MoodLabels[mood]}</Text>
          ) : null}
          <SummaryDetails details={priority ? [`★ ${priority}`] : []} />
        </>
      }>
      {(footer) => (
        <Card title="Ce matin">
          <EnergyBattery value={energy} onChange={(e) => onSave({ energy: e })} />
          {mood != null ? <Text style={[styles.legacy, { color: c.textSecondary }]}>{`Humeur notée ce matin : ${MoodLabels[mood].toLowerCase()}`}</Text> : null}
          <QuestionField
            day={day}
            label={WAKE_QUESTION.label}
            value={answers[WAKE_QUESTION.id] ?? ''}
            placeholder="En quelques mots (facultatif)"
            onSave={(t) => onSave({ answers: { [WAKE_QUESTION.id]: t } })}>
            {tags.length ? (text, set) => <TagPicker text={text} tags={tags} all={allTags} onToggle={(tag) => set(toggleTag(text, tag))} /> : undefined}
          </QuestionField>
          <PriorityPicker slots={slots} pinnedId={pinnedId} legacy={legacy} onPin={(id) => onSave({ prioritySlot: id })} onNewTask={onNewTask} />
          {questions.map((q) => (
            <View key={q.id} style={styles.question}>
              <QuestionField day={day} label={q.label} value={answers[q.id] ?? ''} onSave={(t) => onSave({ answers: { [q.id]: t } })} />
              {q.id === PARADE.parentId ? <ShortField day={day} label={PARADE.label} value={answers[PARADE.id] ?? ''} onSave={(t) => onSave({ answers: { [PARADE.id]: t } })} /> : null}
            </View>
          ))}
          {old.map(([id, a]) => (
            <View key={id} style={styles.question} accessibilityLabel={`Réponse d'avant : ${answerLabel(id, questions)}`}>
              <Text style={[styles.label, { color: c.textSecondary }]}>{answerLabel(id, questions)}</Text>
              <Text style={[styles.reviewText, { color: c.text }]}>{a}</Text>
            </View>
          ))}
          {footer}
        </Card>
      )}
    </FoldingCard>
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
  allTags,
  priority,
  kept,
  onPriorityKept,
}: {
  day: string;
  entry: Entry | undefined;
  onSave: (e: Entry) => void;
  tags?: string[];
  allTags?: string[];
  /** Priorité du matin (bloc épinglé ou ancienne priorité écrite), "" sans priorité */
  priority: string;
  kept: PriorityKept | null;
  onPriorityKept: (v: PriorityKept | null) => void;
}) {
  const c = useTheme();
  const mood = entry?.mood ?? null;
  const energy = entry?.energy ?? null;
  const details = [priority && kept != null ? KEPT_SUMMARY[kept] : '', entry?.text ?? ''].filter(Boolean);
  return (
    <FoldingCard
      day={day}
      label="Ce soir"
      filled={mood != null}
      summary={
        mood != null ? (
          <>
            <View style={[styles.dot, { backgroundColor: MoodColors[mood], alignSelf: 'center' }]} />
            <Text style={[styles.summaryText, { color: c.text }]}>{MoodLabels[mood]}</Text>
            {energy != null ? <Text style={[styles.summaryText, { color: c.textSecondary }]}>{`· énergie ${EnergyLabels[energy].toLowerCase()}`}</Text> : null}
            <SummaryDetails details={details} />
          </>
        ) : null
      }>
      {(footer) => (
        <JournalCard
          day={day}
          title="Ce soir"
          placeholder="Une note sur ta journée… #étiquettes"
          tags={tags}
          allTags={allTags}
          entry={entry}
          onSave={onSave}
          header={priority ? <PriorityReview priority={priority} kept={kept} onChange={onPriorityKept} /> : null}
          footer={footer}
        />
      )}
    </FoldingCard>
  );
}

const styles = StyleSheet.create({
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tagBox: { gap: 8 },
  tagSearchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tagSearch: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, fontSize: 15 },
  energy: { gap: 8 },
  energyHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  energyValue: { fontFamily: Display.semibold, fontSize: 15, fontVariant: ['tabular-nums'] },
  energyRow: { flexDirection: 'row', alignItems: 'center' },
  energyBody: { flex: 1, flexDirection: 'row', gap: 4, height: 52, borderWidth: 3, borderRadius: 14, padding: 4 },
  energyCell: { flex: 1, borderRadius: 7 },
  energyTip: { width: 6, height: 22, borderTopRightRadius: 3, borderBottomRightRadius: 3 },
  energyMini: { width: 22, height: 10, borderWidth: 1.5, borderRadius: 3, padding: 1, alignSelf: 'center' },
  legacy: { fontSize: 13, fontStyle: 'italic' },
  prio: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12 },
  star: { fontSize: 18, width: 20, textAlign: 'center' },
  prioTitle: { flex: 1, fontSize: 15 },
  prioTime: { fontSize: 12, fontVariant: ['tabular-nums'] },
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
