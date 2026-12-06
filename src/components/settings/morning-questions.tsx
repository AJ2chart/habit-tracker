import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Button, Muted, TextButton } from '@/components/ui';
import { Radius } from '@/constants/theme';
import { useAutoGrow } from '@/hooks/use-auto-grow';
import { useAutosaveText } from '@/hooks/use-autosave-text';
import { useTheme } from '@/hooks/use-theme';
import { MAX_QUESTION_LENGTH, MAX_QUESTIONS, newQuestionId, PRIORITY_QUESTION, type MorningQuestion } from '@/logic';

/** Une question réglable : renommer (garde ses réponses) ou supprimer. */
function QuestionRow({ q, onRename, onDelete }: { q: MorningQuestion; onRename: (label: string) => void; onDelete: () => void }) {
  const c = useTheme();
  const f = useAutosaveText(q.id, q.label, (t) => {
    if (t.trim()) onRename(t.trim());
  });
  const ref = useAutoGrow(f.text, 44, 160);
  return (
    <View style={styles.row}>
      <TextInput
        ref={ref}
        value={f.text}
        onChangeText={f.change}
        // Laissé vide : la question garde son ancien libellé.
        onBlur={() => (f.text.trim() ? f.blur() : f.set(q.label))}
        maxLength={MAX_QUESTION_LENGTH}
        multiline
        accessibilityLabel={`Renommer la question ${q.label}`}
        style={[styles.input, { color: c.text, backgroundColor: c.background, borderColor: c.line }]}
      />
      <TextButton label="Supprimer" accessibilityLabel={`Supprimer la question ${q.label}`} onPress={onDelete} />
    </View>
  );
}

/**
 * Questions guidées du matin. « Ma priorité du jour » reste toujours en tête ; les autres se
 * renomment, se suppriment ou s'ajoutent (5 au plus). Mêmes questions chaque jour, pour comparer.
 */
export function MorningQuestions({ questions, onChange }: { questions: MorningQuestion[]; onChange: (qs: MorningQuestion[]) => void }) {
  const c = useTheme();
  const [draft, setDraft] = useState('');
  const full = questions.length >= MAX_QUESTIONS;
  const add = () => {
    const label = draft.trim();
    if (!label || full) return;
    onChange([...questions, { id: newQuestionId(questions), label }]);
    setDraft('');
  };
  return (
    <View style={styles.wrap}>
      <Muted>Questions du matin (toutes facultatives, les mêmes chaque jour pour comparer tes réponses)</Muted>
      <View style={[styles.fixed, { borderColor: c.line }]}>
        <Text style={[styles.fixedText, { color: c.text }]}>{PRIORITY_QUESTION.label}</Text>
        <Muted>Toujours présente : un bloc du planning, marqué d’une étoile</Muted>
      </View>
      {questions.map((q) => (
        <QuestionRow
          key={q.id}
          q={q}
          onRename={(label) => onChange(questions.map((x) => (x.id === q.id ? { ...x, label } : x)))}
          onDelete={() => onChange(questions.filter((x) => x.id !== q.id))}
        />
      ))}
      {full ? (
        <Muted>{`${MAX_QUESTIONS} questions au maximum, en plus de la priorité.`}</Muted>
      ) : (
        <View style={styles.row}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={add}
            maxLength={MAX_QUESTION_LENGTH}
            placeholder="Nouvelle question…"
            placeholderTextColor={c.textSecondary}
            returnKeyType="done"
            accessibilityLabel="Nouvelle question du matin"
            style={[styles.input, { color: c.text, backgroundColor: c.background, borderColor: c.line }]}
          />
          <Button label="Ajouter" variant="small" disabled={!draft.trim()} onPress={add} />
        </View>
      )}
      <Muted>Supprimer une question masque ses réponses sans les effacer.</Muted>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fixed: { borderWidth: 1, borderStyle: 'dashed', borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 10, gap: 2 },
  fixedText: { fontSize: 15 },
  input: { flex: 1, minHeight: 44, maxHeight: 160, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, textAlignVertical: 'top' },
});
