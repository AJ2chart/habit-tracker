import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { Body, Muted } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { WeeklyReview } from '@/logic';
import { useOnChange } from '@/hooks/use-on-change';

type Fields = { good: string; hard: string; change: string };
const QUESTIONS: [keyof Fields, string][] = [
  ['good', "Qu'as-tu bien fait ?"],
  ['hard', "Où as-tu échoué ?"],
  ['change', 'Que changes-tu la semaine prochaine ?'],
];

/** Bilan de la semaine en trois questions (feuille ouverte depuis Semaine), enregistrée 0,6 s après la dernière frappe et en quittant un champ. `readOnly` : semaine passée. */
export function WeekReview({
  weekStart,
  review,
  previous,
  readOnly,
  onSave,
}: {
  weekStart: string;
  review: WeeklyReview | undefined;
  previous: WeeklyReview | undefined;
  readOnly: boolean;
  onSave: (f: Fields) => void;
}) {
  const c = useTheme();
  const [f, setF] = useState<Fields>({ good: review?.good ?? '', hard: review?.hard ?? '', change: review?.change ?? '' });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useOnChange(weekStart, () => setF({ good: review?.good ?? '', hard: review?.hard ?? '', change: review?.change ?? '' }));

  const flush = (next: Fields) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (next.good !== (review?.good ?? '') || next.hard !== (review?.hard ?? '') || next.change !== (review?.change ?? '')) onSave(next);
  };

  // En quittant l'écran, enregistre ce qui était encore en attente (comme le journal).
  const pending = useRef(() => {});
  useEffect(() => {
    pending.current = () => {
      if (timer.current) flush(f);
    };
  });
  useEffect(() => () => pending.current(), []);

  return (
    <View style={styles.wrap}>
      {QUESTIONS.filter(([k]) => !readOnly || f[k].trim()).map(([k, label]) => (
        <View key={k} style={{ gap: 4 }}>
          <Muted>{label}</Muted>
          {readOnly ? (
            <Body>{f[k]}</Body>
          ) : (
            <TextInput
              value={f[k]}
              multiline
              onChangeText={(t) => {
                const next = { ...f, [k]: t };
                setF(next);
                if (timer.current) clearTimeout(timer.current);
                timer.current = setTimeout(() => flush(next), 600);
              }}
              onBlur={() => flush(f)}
              accessibilityLabel={label}
              style={[styles.input, { color: c.text, backgroundColor: c.background, borderColor: c.line }]}
            />
          )}
        </View>
      ))}
      {previous?.change && !readOnly ? (
        <Text style={[styles.prev, { color: c.textSecondary }]}>
          {'Ton engagement de la semaine dernière : '}
          <Text style={{ color: c.text, fontWeight: '600' }}>{previous.change}</Text>
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.three },
  input: { minHeight: 56, borderWidth: 1, borderRadius: Radius.control, padding: 10, fontSize: 15, textAlignVertical: 'top' },
  prev: { fontSize: 13, lineHeight: 18, marginTop: Spacing.one },
});
