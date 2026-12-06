import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card, Muted } from '@/components/ui';
import { EnergyLabels, MoodLabels, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { computeDayShift, computeInsights, dayShiftReadiness, formatDuration, insightReadiness, insightTips, priorityStats, type Data } from '@/logic';

const WD_SHORT = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];

/** Deux barres : jours difficiles (rouge) contre bons jours (vert). */
function Compare({ label, bad, good, badText, goodText }: { label: string; bad: number; good: number; badText: string; goodText: string }) {
  const c = useTheme();
  return (
    <View style={{ gap: 4 }}>
      <View style={styles.compareHead}>
        <Text style={[styles.compareLabel, { color: c.text }]} numberOfLines={1}>
          {label}
        </Text>
        <Text style={[styles.compareNums, { color: c.textSecondary }]}>
          <Text style={{ color: c.warn }}>{badText}</Text>
          {'  ·  '}
          <Text style={{ color: '#2C7A68' }}>{goodText}</Text>
        </Text>
      </View>
      <View style={[styles.track, { backgroundColor: c.backgroundSelected }]}>
        <View style={{ width: `${Math.max(2, Math.min(100, bad))}%` as `${number}%`, height: '100%', backgroundColor: c.warn, borderRadius: 3 }} />
      </View>
      <View style={[styles.track, { backgroundColor: c.backgroundSelected }]}>
        <View style={{ width: `${Math.max(2, Math.min(100, good))}%` as `${number}%`, height: '100%', backgroundColor: '#2C7A68', borderRadius: 3 }} />
      </View>
    </View>
  );
}

/** Matin → soir : comment la forme (énergie) évolue dans la journée, et ce qui accompagne les baisses. */
function DayShiftCard({ data, today }: { data: Data; today: string }) {
  const c = useTheme();
  const shift = computeDayShift(data, today);
  if (!shift) {
    const n = dayShiftReadiness(data, today);
    // Rien à montrer tant que le matin et le soir ne sont pas notés.
    if (!Object.keys(data.morning).length) return null;
    return (
      <Card title="Matin → soir">
        <Muted>{`Note ton énergie le matin et le soir pour voir comment tes journées la font évoluer. Il faut 5 jours notés les deux fois ; pour l'instant : ${n}.`}</Muted>
      </Card>
    );
  }
  const total = shift.days;
  const seg = (n: number, color: string) => (n ? <View style={{ flex: n, backgroundColor: color }} /> : null);
  const avg = shift.average;
  const trend =
    Math.abs(avg) < 0.25
      ? 'En moyenne, ta forme reste stable entre le matin et le soir.'
      : avg < 0
        ? "En moyenne, ta forme baisse au fil de la journée."
        : "En moyenne, ta forme monte au fil de la journée.";
  return (
    <Card title="Matin → soir">
      <Muted>{`${total} jours notés matin et soir · ${trend}`}</Muted>
      <View style={[styles.split, { backgroundColor: c.backgroundSelected }]}>
        {seg(shift.drops, c.warn)}
        {seg(shift.stable, c.textSecondary)}
        {seg(shift.rises, '#2C7A68')}
      </View>
      <Text style={[styles.compareNums, { color: c.textSecondary }]}>
        <Text style={{ color: c.warn }}>{`${shift.drops} en baisse`}</Text>
        {`  ·  ${shift.stable} stables  ·  `}
        <Text style={{ color: '#2C7A68' }}>{`${shift.rises} en hausse`}</Text>
      </Text>
      {shift.causes.length ? (
        <>
          <Muted>Ce qui accompagne les journées en baisse (causes probables, pas certaines)</Muted>
          {shift.causes.map((cause, i) => (
            <View key={i} style={styles.tip}>
              <Text style={[styles.tipNum, { color: c.warn }]}>•</Text>
              <Text style={[styles.tipText, { color: c.text }]}>{cause.text}</Text>
            </View>
          ))}
        </>
      ) : shift.drops >= 2 ? (
        <Muted>Pas de point commun net entre les journées en baisse pour l’instant. Des #étiquettes dans la note du soir aideront à les repérer.</Muted>
      ) : null}
    </Card>
  );
}

/** Priorités du matin tenues ou non (bilan noté le soir), et l'humeur du soir selon le cas. */
function PriorityCard({ data, today }: { data: Data; today: string }) {
  const c = useTheme();
  const s = priorityStats(data, today);
  if (!s.answered) {
    // Rien tant qu'aucune priorité n'est choisie ; ensuite, une explication.
    if (!s.set) return null;
    return (
      <Card title="Priorité du jour">
        <Muted>Le soir, dis si ta priorité du matin a été tenue pour suivre ton taux de réussite ici.</Muted>
      </Card>
    );
  }
  const seg = (n: number, color: string) => (n ? <View style={{ flex: n, backgroundColor: color }} /> : null);
  const moodName = (m: number) => MoodLabels[Math.round(m)].toLowerCase();
  return (
    <Card title="Priorité du jour">
      <Muted>{`30 derniers jours · ${s.rate} % de priorités tenues · ${s.answered} bilan${s.answered > 1 ? 's' : ''} sur ${s.set} priorité${s.set > 1 ? 's' : ''} choisie${s.set > 1 ? 's' : ''}`}</Muted>
      <View style={[styles.split, { backgroundColor: c.backgroundSelected }]}>
        {seg(s.kept, '#2C7A68')}
        {seg(s.partial, c.textSecondary)}
        {seg(s.missed, c.warn)}
      </View>
      <Text style={[styles.compareNums, { color: c.textSecondary }]}>
        <Text style={{ color: '#2C7A68' }}>{`${s.kept} tenue${s.kept > 1 ? 's' : ''}`}</Text>
        {`  ·  ${s.partial} en partie  ·  `}
        <Text style={{ color: c.warn }}>{`${s.missed} non tenue${s.missed > 1 ? 's' : ''}`}</Text>
      </Text>
      {s.mood ? (
        <Muted>
          {Math.abs(s.mood.kept - s.mood.missed) < 0.25
            ? `L’humeur du soir est la même, que la priorité soit tenue ou non (${moodName(s.mood.kept)} en moyenne).`
            : `Humeur du soir en moyenne : ${moodName(s.mood.kept)} quand la priorité est tenue, ${moodName(s.mood.missed)} quand elle ne l’est pas.`}
        </Muted>
      ) : null}
    </Card>
  );
}

/** Analyse des 30 derniers jours : ce qui distingue les jours difficiles des bons jours. */
export function AnalysisView({ data, today, onTag }: { data: Data; today: string; onTag: (tag: string) => void }) {
  const c = useTheme();
  const ins = computeInsights(data, today);

  if (!ins) {
    const r = insightReadiness(data, today);
    return (
      <>
      <DayShiftCard data={data} today={today} />
      <PriorityCard data={data} today={today} />
      <Card title="Pas encore assez de données">
        <Muted>
          {`L'analyse compare tes jours difficiles et tes bons jours sur les 30 derniers jours. Il faut au moins 2 jours de chaque. Pour l'instant : ${r.bad} difficile${r.bad > 1 ? 's' : ''}, ${r.good} bon${r.good > 1 ? 's' : ''}, sur ${r.noted} jour${r.noted > 1 ? 's' : ''} noté${r.noted > 1 ? 's' : ''}. Continue à noter ton humeur chaque jour.`}
        </Muted>
      </Card>
      </>
    );
  }

  const tips = insightTips(ins, data);
  const maxRate = Math.max(...ins.weekdays.map((w) => (w.total ? w.bad / w.total : 0)), 0.01);

  return (
    <>
      <Muted style={{ textAlign: 'center' }}>{`30 derniers jours · ${ins.badDays} difficiles · ${ins.goodDays} bons`}</Muted>

      {tips.length ? (
        <Card title="Pistes">
          {tips.map((t, i) => (
            <View key={i} style={styles.tip}>
              <Text style={[styles.tipNum, { color: c.goal }]}>{i + 1}</Text>
              <Text style={[styles.tipText, { color: c.text }]}>{t}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      <DayShiftCard data={data} today={today} />
      <PriorityCard data={data} today={today} />

      {ins.habits.length || ins.slots ? (
        <Card title="Habitudes et emploi du temps">
          {ins.habits.map((h) => (
            <Compare key={h.habitId} label={h.name} bad={h.bad} good={h.good} badText={`${h.bad} %`} goodText={`${h.good} %`} />
          ))}
          {ins.slots ? <Compare label="Emploi du temps respecté" bad={ins.slots.bad} good={ins.slots.good} badText={`${ins.slots.bad} %`} goodText={`${ins.slots.good} %`} /> : null}
        </Card>
      ) : null}

      {ins.sleep || ins.energy ? (
        <Card title="Sommeil et énergie">
          {ins.sleep ? (
            <Compare
              label="Nuit précédente"
              bad={(ins.sleep.badMinutes / 600) * 100}
              good={(ins.sleep.goodMinutes / 600) * 100}
              badText={formatDuration(ins.sleep.badMinutes)}
              goodText={formatDuration(ins.sleep.goodMinutes)}
            />
          ) : null}
          {ins.energy ? (
            <Compare
              label="Énergie"
              bad={((ins.energy.bad + 1) / 5) * 100}
              good={((ins.energy.good + 1) / 5) * 100}
              badText={EnergyLabels[Math.round(ins.energy.bad)]}
              goodText={EnergyLabels[Math.round(ins.energy.good)]}
            />
          ) : null}
        </Card>
      ) : null}

      <Card title="Jours difficiles par jour de la semaine">
        <View style={styles.bars}>
          {ins.weekdays.map((w) => {
            const rate = w.total ? w.bad / w.total : 0;
            return (
              <View key={w.weekday} style={styles.barCol}>
                <Text style={[styles.barNum, { color: c.textSecondary }]}>{w.bad ? String(w.bad) : ''}</Text>
                <View style={[styles.barTrack, { backgroundColor: c.backgroundSelected }]}>
                  <View style={{ height: `${Math.round((rate / maxRate) * 100)}%` as `${number}%`, backgroundColor: c.warn, borderRadius: 4 }} />
                </View>
                <Text style={[styles.barLabel, { color: c.textSecondary }]}>{WD_SHORT[w.weekday]}</Text>
              </View>
            );
          })}
        </View>
      </Card>

      {ins.badTags.length || ins.goodTags.length ? (
        <Card title="Étiquettes">
          {ins.badTags.length ? (
            <View style={styles.tagRow}>
              <Muted>Jours difficiles</Muted>
              {ins.badTags.map((t) => (
                <Pressable key={t.tag} onPress={() => onTag(t.tag)} accessibilityRole="button" style={[styles.tag, { borderColor: c.warn }]}>
                  <Text style={{ color: c.warn, fontSize: 13, fontWeight: '500' }}>{`#${t.tag} · ${t.count}`}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          {ins.goodTags.length ? (
            <View style={styles.tagRow}>
              <Muted>Bons jours</Muted>
              {ins.goodTags.map((t) => (
                <Pressable key={t.tag} onPress={() => onTag(t.tag)} accessibilityRole="button" style={[styles.tag, { borderColor: c.line }]}>
                  <Text style={{ color: c.text, fontSize: 13, fontWeight: '500' }}>{`#${t.tag} · ${t.count}`}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  tip: { flexDirection: 'row', gap: Spacing.two },
  tipNum: { fontSize: 15, fontWeight: '700', width: 16 },
  tipText: { flex: 1, fontSize: 15, lineHeight: 21 },
  split: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden' },
  compareHead: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.two },
  compareLabel: { flex: 1, fontSize: 14, fontWeight: '500' },
  compareNums: { fontSize: 13, fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  bars: { flexDirection: 'row', gap: 6, height: 90, alignItems: 'flex-end' },
  barCol: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
  barNum: { fontSize: 11, fontVariant: ['tabular-nums'] },
  barTrack: { flex: 1, width: '100%', borderRadius: 4, justifyContent: 'flex-end', overflow: 'hidden' },
  barLabel: { fontSize: 11 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  tag: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
});
