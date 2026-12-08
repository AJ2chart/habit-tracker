import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { DayDetail, LevelDot, longDay, useQuestionLabels } from '@/components/day/day-detail';
import { Highlighted } from '@/components/journal/rich-text';
import { Card, Chip, Muted, Screen, TextButton } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useAppData } from '@/hooks/use-app-data';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  dayActivityLine,
  daySummary,
  frequentTags,
  fromKey,
  journalDays,
  matchesJournalFilter,
  plural,
  search,
  type Data,
  type DayKey,
  type DayResult,
  type JournalFilter,
} from '@/logic';

/** Lignes affichées d'un coup (les suivantes avec « Afficher plus »). */
const PAGE = 40;

const rowDate = (k: string) => {
  const s = fromKey(k).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: k.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' }).replace(/\./g, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const sameFilter = (a: JournalFilter, b: JournalFilter) => a.kind === b.kind && (a.kind !== 'tag' || (b.kind === 'tag' && a.tag === b.tag));

/** Où le mot cherché a été trouvé (au-dessus de l'extrait). */
function hitLabel(h: DayResult['hits'][number]): string | null {
  if (h.kind === 'journal' && h.label) return `${h.label} · note rapide`;
  if (h.kind === 'morning') return h.label ? `Ce matin · ${h.label}` : 'Ce matin';
  if (h.kind === 'slot') return `${h.label} · créneau`;
  if (h.kind === 'note') return `${h.label} · description`;
  if (h.kind === 'habit') return 'Habitude cochée';
  if (h.kind === 'review') return `Revue de la semaine · ${h.label}`;
  return null;
}

/** Une ligne par jour : date, énergie du matin → humeur du soir, séance et habitudes, début du soir ; touchée, elle se déplie. */
function DayRow({
  data,
  k,
  today,
  first,
  open,
  onToggle,
  hits,
  questions,
  onTag,
}: {
  data: Data;
  k: DayKey;
  today: DayKey;
  first: boolean;
  open: boolean;
  onToggle: () => void;
  hits?: DayResult['hits'];
  questions: Record<string, string>;
  onTag: (t: string) => void;
}) {
  const c = useTheme();
  const s = daySummary(data, k);
  const text = data.journal[k]?.text?.trim();
  const activity = dayActivityLine(s);
  const future = k > today;
  return (
    <View style={[styles.row, !first && { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth }]}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        accessibilityLabel={`${longDay(k)}${s.mood != null ? `, humeur ${s.mood + 1} sur 5` : ''}. ${open ? 'Replier' : 'Déplier'}`}
        style={({ pressed }) => [styles.rowHead, pressed && { opacity: 0.6 }]}>
        <View style={styles.rowTop}>
          <Text style={[styles.date, { color: c.text }]}>
            {rowDate(k)}
            {future ? <Text style={{ color: c.textSecondary, fontWeight: '400' }}> · à venir</Text> : null}
          </Text>
          {s.energyAm != null || s.mood != null ? (
            <View style={styles.levels}>
              <LevelDot level={s.energyAm} size={8} />
              <Text style={{ color: c.textSecondary, fontSize: 11 }}>→</Text>
              <LevelDot level={s.mood} size={11} />
            </View>
          ) : null}
          <Text style={{ color: c.textSecondary, fontSize: 12 }}>{open ? '▴' : '▾'}</Text>
        </View>
        {activity ? <Muted>{activity}</Muted> : null}
        {!open && !hits && text ? (
          <Text style={[styles.preview, { color: c.text }]} numberOfLines={2}>
            {text}
          </Text>
        ) : null}
        {!open && hits
          ? hits.map((h, i) => (
              <View key={i} style={{ gap: 1 }}>
                {hitLabel(h) ? <Muted>{hitLabel(h)!}</Muted> : null}
                <Highlighted segments={h.segments} />
              </View>
            ))
          : null}
      </Pressable>
      {open ? (
        <View style={styles.detail}>
          <DayDetail data={data} day={k} questions={questions} onTag={onTag} />
          <View style={{ alignItems: 'flex-start' }}>
            <TextButton
              label="Ouvrir cette journée ›"
              onPress={() => router.navigate({ pathname: '/', params: { day: k, t: String(Date.now()) } })}
              accessibilityLabel={`Ouvrir la journée du ${longDay(k)}`}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

export default function JournalScreen() {
  const c = useTheme();
  const { db, data, today } = useAppData();
  const questions = useQuestionLabels(db, data);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<JournalFilter>({ kind: 'all' });
  const [open, setOpen] = useState<DayKey | null>(null);
  const [shown, setShown] = useState(PAGE);
  // Recherche demandée par un autre onglet (étiquette touchée dans l'Analyse ou le détail d'un jour) : ?q=#tag, t = horodatage.
  const params = useLocalSearchParams<{ q?: string; t?: string }>();
  useOnChange(`${params.q ?? ''}|${params.t ?? ''}`, () => {
    if (params.q) {
      setQuery(params.q);
      setFilter({ kind: 'all' });
    }
  });

  if (!data) return <Screen title="Journal" subtitle="Chargement…" />;

  const q = query.trim();
  // Texte libre : tous les jours trouvés (même à venir), avec les extraits ; « #tag » et pastilles : jours consignés.
  const textSearch = !!q && !q.startsWith('#');
  const results = textSearch ? search(data, q, questions).filter((r) => matchesJournalFilter(data, r.date, filter)) : null;
  const keys = results ? results.map((r) => r.date) : journalDays(data, today, q, filter, questions);
  const hitsOf = new Map(results?.map((r) => [r.date, r.hits]) ?? []);
  const total = journalDays(data, today, '', { kind: 'all' }).length;
  const tags = frequentTags(data, today);
  const searchTag = (t: string) => {
    setQuery(`#${t}`);
    setFilter({ kind: 'all' });
    setOpen(null);
    setShown(PAGE);
  };
  const pills: { label: string; f: JournalFilter; a11y?: string }[] = [
    { label: 'Tous', f: { kind: 'all' } },
    { label: 'Jours difficiles', f: { kind: 'hard' } },
    { label: 'Avec sport', f: { kind: 'sport' } },
    ...tags.map((t) => ({ label: `#${t}`, f: { kind: 'tag', tag: t } as JournalFilter, a11y: `Filtrer : #${t}` })),
  ];

  return (
    <Screen title="Journal" subtitle={plural(total, 'jour consigné', 'jours consignés')}>
      <View style={[styles.searchBox, { backgroundColor: c.backgroundElement, borderColor: c.line }]}>
        <Text style={{ color: c.textSecondary, fontSize: 16 }}>⌕</Text>
        <TextInput
          value={query}
          onChangeText={(v) => {
            setQuery(v);
            setShown(PAGE);
          }}
          placeholder="Rechercher : dentiste, #sommeil, réunion…"
          placeholderTextColor={c.textSecondary}
          returnKeyType="search"
          autoCorrect={false}
          accessibilityLabel="Rechercher dans le journal, l'emploi du temps et les revues"
          style={[styles.searchInput, { color: c.text }]}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Effacer la recherche">
            <Text style={{ color: c.textSecondary, fontSize: 16 }}>✕</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.pills}>
        {pills.map((p) => (
          <Chip
            key={p.label}
            label={p.label}
            selected={sameFilter(filter, p.f)}
            accessibilityLabel={p.a11y}
            onPress={() => {
              setFilter(p.f);
              setOpen(null);
              setShown(PAGE);
            }}
            style={styles.pill}
          />
        ))}
      </View>

      {!total && !textSearch ? (
        <Card title="Pas encore d'entrée">
          <Muted>Remplis le check-in du matin et le journal du soir dans l’onglet Aujourd’hui. Tes journées apparaîtront ici, une ligne par jour.</Muted>
        </Card>
      ) : (
        <Card>
          <Muted>
            {q || filter.kind !== 'all'
              ? `${plural(keys.length, 'jour trouvé', 'jours trouvés')}${q ? ` pour « ${q} »` : ''}`
              : 'Touche un jour pour voir son détail.'}
          </Muted>
          {!keys.length ? <Muted>{q ? 'Aucun résultat. Essaie un autre mot, sans te soucier des accents.' : 'Aucun jour ne correspond à ce filtre.'}</Muted> : null}
          {keys.slice(0, shown).map((k, i) => (
            <DayRow
              key={k}
              data={data}
              k={k}
              today={today}
              first={i === 0}
              open={open === k}
              onToggle={() => setOpen(open === k ? null : k)}
              hits={hitsOf.get(k)}
              questions={questions}
              onTag={searchTag}
            />
          ))}
          {keys.length > shown ? (
            <View style={{ alignItems: 'center' }}>
              <TextButton label={`Afficher plus (${keys.length - shown})`} onPress={() => setShown(shown + PAGE)} />
            </View>
          ) : null}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12 },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: 15 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: { flexGrow: 0, paddingHorizontal: 12 },
  row: { paddingVertical: 10, gap: Spacing.two },
  rowHead: { gap: 3 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  date: { flex: 1, fontSize: 15, fontWeight: '600' },
  levels: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  preview: { fontSize: 14, lineHeight: 20 },
  detail: { gap: Spacing.two, paddingTop: Spacing.one },
});
