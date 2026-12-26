import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { DayDetail, LevelDot, longDay, useQuestionLabels } from '@/components/day/day-detail';
import { Highlighted } from '@/components/journal/rich-text';
import { NoteSymbol } from '@/components/notepad/note-icon';
import { Card, Chip, ListScreen, Muted, Screen, TextButton } from '@/components/ui';
import { MoodColors, Radius, Spacing } from '@/constants/theme';
import { useAppData } from '@/hooks/use-app-data';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  dayActivityLine,
  daySummary,
  frequentTags,
  fromKey,
  journalDays,
  journalMonthLine,
  journalMonths,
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

const monthTitle = (m: string) => {
  const t = fromKey(`${m}-01`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const sameFilter = (a: JournalFilter, b: JournalFilter) => a.kind === b.kind && (a.kind !== 'tag' || (b.kind === 'tag' && a.tag === b.tag));

/** Où le mot cherché a été trouvé (au-dessus de l'extrait). */
function hitLabel(h: DayResult['hits'][number]): string | null {
  if (h.kind === 'journal' && h.label) return `${h.label} · note rapide`;
  if (h.kind === 'morning') return h.label ? `Ce matin · ${h.label}` : 'Ce matin';
  if (h.kind === 'slot') return `${h.label} · créneau`;
  if (h.kind === 'note') return `${h.label} · description`;
  if (h.kind === 'habit') return 'Habitude cochée';
  if (h.kind === 'review') return `Bilan de la semaine · ${h.label}`;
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
  const date = fromKey(k);
  const weekdayShort = date.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '');
  return (
    <View style={[styles.row, !first && !open && { borderTopColor: c.line, borderTopWidth: StyleSheet.hairlineWidth }, open && { backgroundColor: c.backgroundSelected, borderRadius: Radius.control }]}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        accessibilityLabel={`${longDay(k)}${s.mood != null ? `, humeur ${s.mood + 1} sur 5` : ''}. ${open ? 'Replier' : 'Déplier'}`}
        style={({ pressed }) => [styles.rowHead, pressed && { opacity: 0.6 }]}>
        {/* Barre à la couleur de l'humeur du soir : la liste se lit d'un coup d'œil. */}
        <View style={[styles.moodBar, { backgroundColor: s.mood != null ? MoodColors[s.mood] : c.line }]} />
        <View style={styles.dateCol}>
          <Text style={[styles.dayNum, { color: k === today ? c.accent : c.text }]}>{String(date.getDate())}</Text>
          <Text style={[styles.weekday, { color: c.textSecondary }]}>{weekdayShort}</Text>
        </View>
        <View style={styles.content}>
          <View style={styles.rowTop}>
            <Text style={[styles.activity, { color: c.text }]} numberOfLines={1}>
              {future ? 'À venir' : activity}
            </Text>
            {s.energyAm != null || s.mood != null ? (
              <View style={styles.levels} accessibilityLabel="Énergie du matin, puis humeur du soir">
                <LevelDot level={s.energyAm} size={8} />
                <Text style={{ color: c.textSecondary, fontSize: 10 }}>→</Text>
                <LevelDot level={s.mood} size={11} />
              </View>
            ) : null}
            <Text style={{ color: c.textSecondary, fontSize: 12 }}>{open ? '▴' : '▾'}</Text>
          </View>
          {!open && !hits && text ? (
            <Text style={[styles.preview, { color: c.textSecondary }]} numberOfLines={1}>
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
        </View>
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

  const q = query.trim();
  // Texte libre : tous les jours trouvés (même à venir), avec les extraits ; « #tag » et pastilles : jours consignés.
  const textSearch = !!q && !q.startsWith('#');
  // Calculs sur tout l'historique : refaits seulement si les données, la recherche ou le filtre changent
  // (pas en dépliant une ligne ni en affichant plus de jours).
  const found = useMemo(() => {
    if (!data) return null;
    const results = textSearch ? search(data, q, questions).filter((r) => matchesJournalFilter(data, r.date, filter)) : null;
    return {
      keys: results ? results.map((r) => r.date) : journalDays(data, today, q, filter, questions),
      hitsOf: new Map(results?.map((r) => [r.date, r.hits]) ?? []),
    };
  }, [data, today, q, textSearch, filter, questions]);
  const overview = useMemo(() => (data ? { total: journalDays(data, today, '', { kind: 'all' }).length, tags: frequentTags(data, today) } : null), [data, today]);
  const months = useMemo(() => (data && found ? journalMonths(data, found.keys.slice(0, shown)) : []), [data, found, shown]);

  if (!data || !found || !overview) return <Screen title="Journal" subtitle="Chargement…" />;

  const { keys, hitsOf } = found;
  const { total, tags } = overview;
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

  const empty = !total && !textSearch;
  const top = (
    <>
      <View style={[styles.searchBox, { backgroundColor: c.backgroundElement, borderColor: c.line }]}>
        <NoteSymbol name="search" size={18} color={c.textSecondary} />
        <TextInput
          value={query}
          onChangeText={(v) => {
            setQuery(v);
            setShown(PAGE);
          }}
          placeholder="Un mot ou un #tag"
          placeholderTextColor={c.textSecondary}
          returnKeyType="search"
          autoCorrect={false}
          accessibilityLabel="Rechercher dans le journal, l'emploi du temps et les bilans"
          style={[styles.searchInput, { color: c.text }]}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel="Effacer la recherche">
            <Text style={{ color: c.textSecondary, fontSize: 16 }}>✕</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Rangée qui défile de côté : marquée comme voulue pour le contrôle visuel (data-defile="lateral" sur le web). */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.pills}
        style={styles.pillsScroll}
        {...({ dataSet: { defile: 'lateral' } } as object)}>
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
      </ScrollView>

      {empty ? (
        <Card title="Pas encore d'entrée">
          <Muted>Remplis le check-in du matin et le journal du soir dans l’onglet Aujourd’hui. Tes journées apparaîtront ici, une ligne par jour.</Muted>
        </Card>
      ) : (
        <>
          <Muted style={{ paddingHorizontal: 4 }}>
            {q || filter.kind !== 'all'
              ? `${plural(keys.length, 'jour trouvé', 'jours trouvés')}${q ? ` pour « ${q} »` : ''}`
              : 'Touche un jour pour voir son détail.'}
          </Muted>
          {!keys.length ? (
            <Card>
              <Muted>Aucun résultat. Essaie un autre mot (sans te soucier des accents) ou une autre pastille.</Muted>
            </Card>
          ) : null}
        </>
      )}
    </>
  );

  // Une carte par mois, avec son résumé ; seules les cartes visibles sont dessinées, et les jours au-delà
  // de la page attendent « Afficher plus ».
  return (
    <ListScreen
      title="Journal"
      subtitle={plural(total, 'jour consigné', 'jours consignés')}
      top={top}
      items={empty ? [] : months}
      keyOf={(g) => g.month}
      renderItem={(g) => (
        <Card title={monthTitle(g.month)}>
          <Muted>{journalMonthLine(g)}</Muted>
          <View>
            {g.days.map((k, i) => (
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
          </View>
        </Card>
      )}
      footer={
        !empty && keys.length > shown ? (
          <View style={{ alignItems: 'center' }}>
            <TextButton label={`Afficher plus (${keys.length - shown})`} onPress={() => setShown(shown + PAGE)} />
          </View>
        ) : undefined
      }
    />
  );
}

const styles = StyleSheet.create({
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12 },
  searchInput: { flex: 1, paddingVertical: 11, fontSize: 15 },
  pillsScroll: { flexGrow: 0, marginHorizontal: -Spacing.three },
  pills: { flexDirection: 'row', gap: 6, paddingHorizontal: Spacing.three },
  pill: { flexGrow: 0, paddingHorizontal: 12 },
  row: { paddingVertical: 10, paddingRight: 6, gap: Spacing.two },
  rowHead: { flexDirection: 'row', alignItems: 'stretch', gap: 10 },
  moodBar: { width: 4, borderRadius: 2 },
  dateCol: { width: 34, alignItems: 'center' },
  dayNum: { fontSize: 20, fontWeight: '600', fontVariant: ['tabular-nums'], lineHeight: 24 },
  weekday: { fontSize: 11 },
  content: { flex: 1, gap: 3, justifyContent: 'center' },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  activity: { flex: 1, fontSize: 14, fontWeight: '500' },
  levels: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  preview: { fontSize: 13, lineHeight: 18 },
  detail: { gap: Spacing.two, paddingTop: Spacing.one, paddingLeft: 14 },
});
