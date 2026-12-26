import { router, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CauseItem, HabitDays } from '@/components/analysis/habit-cards';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { useTheme } from '@/hooks/use-theme';
import type { AnalysisLines, Period, TextLine } from '@/logic';

type Name = 'Habitudes' | 'Sport' | 'Sommeil' | 'Humeur';

/** Une composante : son chiffre clé, toujours visible ; touchée, l'essentiel dessous et l'accès à son écran. */
function Line({ name, icon, value, bad, open, onToggle, all, href, children }: { name: Name; icon: LineIconName; value: string; bad?: boolean; open: boolean; onToggle: () => void; all: string; href: Href; children: ReactNode }) {
  const c = useTheme();
  return (
    <View>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        accessibilityLabel={`${name} : ${value}. ${open ? 'Replier' : 'Déplier'}`}
        style={({ pressed }) => [styles.line, pressed && styles.pressed]}>
        <LineIcon name={icon} size={20} color={c.textSecondary} />
        <Text style={[styles.name, { color: c.text }]}>{name}</Text>
        <Text style={[styles.value, { color: bad ? c.miss : c.textSecondary }]} numberOfLines={1}>
          {value}
        </Text>
        <LineIcon name={open ? 'haut' : 'bas'} size={18} color={c.textSecondary} />
      </Pressable>
      {open ? (
        <View style={styles.detail}>
          {children}
          <Pressable onPress={() => router.push(href)} accessibilityRole="button" style={({ pressed }) => [styles.all, pressed && styles.pressed]}>
            <Text style={[styles.allText, { color: c.text }]}>{all}</Text>
            <LineIcon name="droite" size={16} color={c.text} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/** Une ligne par composante (lot 49) ; une seule ouverte à la fois, Habitudes au départ (maquette). */
export function ComponentLines({ lines, period }: { lines: AnalysisLines; period: Period }) {
  const c = useTheme();
  const [open, setOpen] = useState<Name | null>('Habitudes');
  const common = (name: Name) => ({ name, open: open === name, onToggle: () => setOpen(open === name ? null : name) });
  const params = { periode: period };
  const { habits } = lines;
  const max = Math.max(1, ...habits.causes.filter((x) => !x.settled).map((x) => x.count));
  const fact = (text: string) => (
    <Text key={text} style={[styles.fact, { color: c.textSecondary }]}>
      {text}
    </Text>
  );
  const plain: [Name, LineIconName, TextLine, string, Href][] = [
    ['Sport', 'haltere', lines.sport, 'Tout le sport', { pathname: '/analyse-sport', params }],
    ['Sommeil', 'lit', lines.sleep, 'Tout le sommeil', { pathname: '/analyse-sommeil', params }],
    ['Humeur', 'humeur', lines.mood, 'Toute l’humeur', { pathname: '/analyse-humeur', params }],
  ];
  return (
    <View>
      <Line {...common('Habitudes')} icon="habitudes" value={habits.value} bad={habits.bad} all="Toutes les habitudes" href={{ pathname: '/analyse-habitudes', params }}>
        {habits.focus ? (
          <>
            <Text style={[styles.focus, { color: c.text }]}>{habits.focus.habit.name}</Text>
            <HabitDays stats={habits.focus} />
            {habits.causes.map((x) => (
              <CauseItem key={x.id} cause={x} max={max} />
            ))}
          </>
        ) : null}
        {fact(habits.line)}
      </Line>
      {plain.map(([name, icon, line, all, href]) => (
        <Line key={name} {...common(name)} icon={icon} value={line.value} all={all} href={href}>
          {line.facts.map(fact)}
        </Line>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50 },
  name: { fontSize: 16 },
  value: { flex: 1, minWidth: 0, textAlign: 'right', fontSize: 15, fontVariant: ['tabular-nums'] },
  detail: { paddingLeft: 34, gap: 8 },
  focus: { fontSize: 15 },
  fact: { fontSize: 15, lineHeight: 20 },
  all: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, minHeight: 44 },
  allText: { fontSize: 15 },
});
