import { router } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { TaggedText } from '@/components/journal/rich-text';
import { Muted, Sheet, TextButton } from '@/components/ui';
import { EnergyLabels, MoodColors, MoodLabels, Spacing } from '@/constants/theme';
import { useSettings } from '@/hooks/use-settings';
import { useTheme } from '@/hooks/use-theme';
import { answerLabel, compactDuration, daySummary, formatDuration, fromKey, parseMorningSettings, PARADE, PREPARE, PREPARE_LABELS, priorityText, readableAnswers, RETIRED_QUESTIONS, sleepLevel, toKey, WAKE_QUESTION, type Data, type DayKey } from '@/logic';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const longDay = (k: DayKey) => capitalize(fromKey(k).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }));
const KEPT = ['Non tenue', 'En partie', 'Tenue'] as const;

/** Pastille de couleur (palette de l'humeur, niveau 0 à 4) ; grise sans valeur. */
export function LevelDot({ level, size = 10 }: { level: number | null | undefined; size?: number }) {
  const c = useTheme();
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: level != null ? MoodColors[level] : c.line }} />;
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  const c = useTheme();
  return (
    <View style={styles.line}>
      <Text style={[styles.lineLabel, { color: c.textSecondary }]}>{label}</Text>
      <View style={styles.lineValue}>{typeof children === 'string' ? <Text style={[styles.value, { color: c.text }]}>{children}</Text> : children}</View>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const c = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.kicker, { color: c.textSecondary }]}>{title}</Text>
      {children}
    </View>
  );
}

/**
 * Détail d'un jour, le même depuis Semaine, Analyse et Journal : check-in (nuit, énergie, priorité, réponses),
 * entrée du soir, notes rapides, séance et habitudes, étiquettes. `questions` : libellés des questions du matin.
 */
export function DayDetail({ data, day, questions, onTag }: { data: Data; day: DayKey; questions: Record<string, string>; onTag?: (tag: string) => void }) {
  const c = useTheme();
  const s = daySummary(data, day);
  const night = data.sleep[day];
  const m = data.morning[day];
  const j = data.journal[day];
  const prio = priorityText(data, day);
  const answers = readableAnswers(m?.answers).filter(([id]) => id !== PREPARE.tags); // ses étiquettes sont plus bas, avec les autres
  const notes = data.notes[day] ?? [];
  const checked = data.habits.filter((h) => (data.checks[day] ?? []).includes(h.id));
  const future = day > toKey(new Date());
  const morningEmpty = !night && m?.energy == null && m?.mood == null && !prio && !answers.length;

  return (
    <View style={styles.wrap}>
      <Section title="CHECK-IN DU MATIN">
        {morningEmpty ? <Muted>{future ? 'Pas de check-in ce jour-là.' : 'Check-in non fait.'}</Muted> : null}
        {night ? (
          <Line label="Nuit">
            <View style={styles.inline}>
              <LevelDot level={sleepLevel(s.sleepMin!)} size={8} />
              <Text style={[styles.value, { color: c.text }]}>{`${night.bed} → ${night.wake} · ${formatDuration(s.sleepMin!)}`}</Text>
            </View>
          </Line>
        ) : null}
        {m?.energy != null ? (
          <Line label="Énergie">
            <View style={styles.inline}>
              <LevelDot level={m.energy} size={8} />
              <Text style={[styles.value, { color: c.text }]}>{`${m.energy + 1}/5 · ${EnergyLabels[m.energy].toLowerCase()}`}</Text>
            </View>
          </Line>
        ) : m?.mood != null ? (
          <Line label="Humeur">{MoodLabels[m.mood]}</Line>
        ) : null}
        {prio ? <Line label="Priorité">{m?.priorityKept != null ? `${prio} · ${KEPT[m.priorityKept].toLowerCase()}` : prio}</Line> : null}
        {answers.map(([id, text]) => (
          <View key={id} style={styles.answer}>
            {/* Question supprimée depuis : la réponse reste lisible, sous « Autre question » (comme sur Aujourd'hui). */}
            <Muted>{questions[id] ?? 'Autre question'}</Muted>
            <TaggedText text={text} onTag={onTag} />
          </View>
        ))}
      </Section>

      <Section title="SOIR">
        {j && (j.mood != null || j.energy != null || j.text) ? (
          <>
            {j.mood != null ? (
              <Line label="Humeur">
                <View style={styles.inline}>
                  <LevelDot level={j.mood} size={8} />
                  <Text style={[styles.value, { color: c.text }]}>{`${j.mood + 1}/5 · ${MoodLabels[j.mood].toLowerCase()}`}</Text>
                </View>
              </Line>
            ) : null}
            {j.energy != null ? <Line label="Énergie">{`${j.energy + 1}/5 · ${EnergyLabels[j.energy].toLowerCase()}`}</Line> : null}
            {j.text ? <TaggedText text={j.text} onTag={onTag} /> : null}
          </>
        ) : (
          <Muted>{future ? 'Pas d’entrée du soir.' : 'Journal non rempli.'}</Muted>
        )}
      </Section>

      {notes.length ? (
        <Section title="NOTES RAPIDES">
          {notes.map((n) => (
            <View key={n.id} style={styles.note}>
              <Text style={[styles.noteTime, { color: c.textSecondary }]}>{n.time}</Text>
              <TaggedText text={n.text} onTag={onTag} style={{ flex: 1 }} />
            </View>
          ))}
        </Section>
      ) : null}

      <Section title="SÉANCE ET HABITUDES">
        <Line label="Séance">{s.sport ? (s.sportMin ? `Faite · ${compactDuration(s.sportMin)}` : 'Faite') : s.sessionsPlanned ? (future ? 'Prévue' : 'Prévue, pas faite') : 'Aucune'}</Line>
        {s.habitsTotal ? <Line label="Habitudes">{`${s.habitsDone}/${s.habitsTotal}${checked.length ? ` · ${checked.map((h) => h.name).join(', ')}` : ''}`}</Line> : null}
      </Section>

      {s.tags.length ? (
        <Section title="ÉTIQUETTES">
          <TaggedText text={s.tags.map((t) => `#${t}`).join('  ')} onTag={onTag} />
        </Section>
      ) : null}
    </View>
  );
}

/** Le détail du jour dans une fenêtre du bas (Semaine, Analyse), avec un lien vers la journée. */
export function DayDetailSheet({ data, day, questions, onClose }: { data: Data; day: DayKey | null; questions: Record<string, string>; onClose: () => void }) {
  return (
    <Sheet visible={!!day} onClose={onClose} title={day ? longDay(day) : ''}>
      {day ? (
        <>
          <DayDetail
            data={data}
            day={day}
            questions={questions}
            onTag={(tag) => {
              onClose();
              router.navigate({ pathname: '/journal', params: { q: `#${tag}`, t: String(Date.now()) } });
            }}
          />
          <View style={{ alignItems: 'flex-start' }}>
            <TextButton
              label="Ouvrir cette journée ›"
              onPress={() => {
                onClose();
                router.navigate({ pathname: '/', params: { day, t: String(Date.now()) } });
              }}
              accessibilityLabel={`Ouvrir la journée du ${longDay(day)}`}
            />
          </View>
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.three },
  section: { gap: 6 },
  kicker: { fontSize: 11, fontWeight: '500', letterSpacing: 1.4 },
  line: { flexDirection: 'row', gap: Spacing.two },
  lineLabel: { width: 78, fontSize: 13, paddingTop: 1 },
  lineValue: { flex: 1 },
  value: { fontSize: 15, lineHeight: 20 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  answer: { gap: 2 },
  note: { flexDirection: 'row', gap: Spacing.two },
  noteTime: { width: 44, fontSize: 13, fontVariant: ['tabular-nums'], paddingTop: 2 },
});

/** Libellés des questions du matin (identifiant → libellé), pour le détail du jour et la recherche. */
export function useQuestionLabels(db: Parameters<typeof useSettings>[0], data: unknown): Record<string, string> {
  const settings = useSettings(db, data);
  // Même objet tant que les réglages ne changent pas : les calculs qui en dépendent (recherche du Journal) ne
  // sont pas refaits à chaque affichage.
  return useMemo(() => {
    const questions = parseMorningSettings(settings).questions;
    // Mêmes libellés qu'Aujourd'hui : questions actuelles, « Ressenti au réveil », « Ma parade », questions retirées.
    const ids = [...questions.map((q) => q.id), WAKE_QUESTION.id, PARADE.id, ...Object.keys(RETIRED_QUESTIONS), ...Object.keys(PREPARE_LABELS)];
    return Object.fromEntries(ids.map((id) => [id, answerLabel(id, questions)])) as Record<string, string>;
  }, [settings]);
}
