import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { DayDetail, longDay, useQuestionLabels } from '@/components/day/day-detail';
import { EveningDot, JournalSky } from '@/components/journal/journal-sky';
import { Highlighted } from '@/components/journal/rich-text';
import { NoteSymbol } from '@/components/notepad/note-icon';
import { Card, Chip, IconButton, ListScreen, Muted, Screen, TextButton } from '@/components/ui';
import { MoodLabels, Radius, Spacing } from '@/constants/theme';
import { useAppData } from '@/hooks/use-app-data';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  frequentTags,
  fromKey,
  habitsKept,
  isEveningWritten,
  journalDays,
  journalMonthLine,
  journalMonths,
  matchesJournalFilter,
  plural,
  search,
  skyEvenings,
  withEmptyDays,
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
/** « Samedi 26 » : le mois est au-dessus. */
const dayTitle = (k: DayKey) => longDay(k).split(' ').slice(0, 2).join(' ');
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

/** Une entrée par jour (lot 50) : humeur du soir, habitudes tenues, note ; touchée, elle se déplie. */
function DayRow({
  data,
  k,
  today,
  open,
  onToggle,
  hits,
  questions,
  onTag,
}: {
  data: Data;
  k: DayKey;
  today: DayKey;
  open: boolean;
  onToggle: () => void;
  hits?: DayResult['hits'];
  questions: Record<string, string>;
  onTag: (t: string) => void;
}) {
  const c = useTheme();
  const evening = data.journal[k];
  const text = evening?.text.trim();
  const written = isEveningWritten(data, k);
  const habits = habitsKept(data, k);
  const future = k > today;
  const side = future ? 'à venir' : habits ? `habitudes ${habits}` : null;
  const note = text || (written || future ? null : k === today ? 'Pas encore écrit.' : 'Pas écrit.');
  return (
    <View>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        aria-expanded={open}
        accessibilityLabel={`${[longDay(k), evening?.mood != null ? `humeur ${MoodLabels[evening.mood].toLowerCase()}` : null, side, hits ? null : note?.replace(/\.$/, '')].filter(Boolean).join(', ')}. ${open ? 'Replier' : 'Déplier'}`}
        style={({ pressed }) => [styles.entry, pressed && { opacity: 0.6 }]}>
        <View style={styles.dot}>
          <EveningDot written={written} mood={evening?.mood ?? null} />
        </View>
        <View style={styles.content}>
          <View style={styles.entryTop}>
            <Text style={[styles.day, { color: k === today ? c.accent : c.text }]}>{dayTitle(k)}</Text>
            {side ? <Text style={[styles.side, { color: c.textSecondary }]}>{side}</Text> : null}
          </View>
          {!open && !hits && note ? (
            <Text style={[styles.note, { color: text ? '#D5D1C7' : c.textSecondary }]} numberOfLines={3}>
              {note}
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
  /** Recherche et filtres, derrière la loupe du ciel (lot 50) */
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<JournalFilter>({ kind: 'all' });
  const [open, setOpen] = useState<DayKey | null>(null);
  const [shown, setShown] = useState(PAGE);
  // Recherche demandée par un autre onglet (étiquette touchée dans l'Analyse ou le détail d'un jour) : ?q=#tag, t = horodatage.
  const params = useLocalSearchParams<{ q?: string; t?: string }>();
  useOnChange(`${params.q ?? ''}|${params.t ?? ''}`, () => {
    if (params.q) {
      setSearching(true);
      setQuery(params.q);
      setFilter({ kind: 'all' });
      setOpen(null);
      setShown(PAGE);
    }
  });
  const closeSearch = () => {
    setSearching(false);
    setQuery('');
    setFilter({ kind: 'all' });
    setOpen(null);
    setShown(PAGE);
  };
  // Retour d'Android : ferme la recherche au lieu de quitter l'onglet.
  const focused = useIsFocused();
  useEffect(() => {
    if (!searching || !focused) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSearch();
      return true;
    });
    return () => sub.remove();
  }, [searching, focused]);

  const q = query.trim();
  // Texte libre : tous les jours trouvés (même à venir), avec les extraits ; « #tag » et pastilles : jours consignés.
  const textSearch = !!q && !q.startsWith('#');
  // Calculs sur tout l'historique : refaits seulement si les données, la recherche ou le filtre changent
  // (pas en dépliant une ligne ni en affichant plus de jours).
  const found = useMemo(() => {
    if (!data) return null;
    const results = textSearch ? search(data, q, questions).filter((r) => matchesJournalFilter(data, r.date, filter)) : null;
    return {
      keys: results ? results.map((r) => r.date) : q || filter.kind !== 'all' ? journalDays(data, today, q, filter, questions) : withEmptyDays(journalDays(data, today, '', filter), today),
      hitsOf: new Map(results?.map((r) => [r.date, r.hits]) ?? []),
    };
  }, [data, today, q, textSearch, filter, questions]);
  const overview = useMemo(() => (data ? { total: journalDays(data, today, '', { kind: 'all' }).length, tags: frequentTags(data, today), evenings: skyEvenings(data, today) } : null), [data, today]);
  const months = useMemo(() => (data && found ? journalMonths(data, found.keys.slice(0, shown)) : []), [data, found, shown]);

  if (!data || !found || !overview) return <Screen title="Journal" subtitle="Chargement…" />;

  const { keys, hitsOf } = found;
  const { total, tags, evenings } = overview;
  const searchTag = (t: string) => {
    setSearching(true);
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
  const emptyCard = (
    <Card title="Pas encore d'entrée">
      <Muted>Remplis le check-in du matin et le journal du soir dans l’onglet Aujourd’hui. Tes journées apparaîtront ici, une ligne par jour.</Muted>
    </Card>
  );
  const searchTop = (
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
          // Ouverte par la loupe : clavier prêt ; ouverte par une étiquette : les résultats d'abord.
          autoFocus={!query}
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
        emptyCard
      ) : (
        <>
          {q || filter.kind !== 'all' ? (
            <Muted style={{ paddingHorizontal: 4 }}>{`${plural(keys.length, 'jour trouvé', 'jours trouvés')}${q ? ` pour « ${q} »` : ''}`}</Muted>
          ) : null}
          {!keys.length ? (
            <Card>
              <Muted>Aucun résultat. Essaie un autre mot (sans te soucier des accents) ou une autre pastille.</Muted>
            </Card>
          ) : null}
        </>
      )}
    </>
  );

  // Un groupe par mois, avec son résumé ; seuls les mois visibles sont dessinés, et les jours au-delà de la page
  // attendent « Afficher plus ». `key` : la liste repart d'en haut en ouvrant ou en fermant la recherche.
  return (
    <ListScreen
      key={searching ? 'recherche' : 'ciel'}
      title="Rechercher"
      right={<IconButton label="Fermer la recherche" glyph="✕" onPress={closeSearch} />}
      hero={searching ? undefined : <JournalSky evenings={evenings} onSearch={() => setSearching(true)} />}
      top={searching ? searchTop : empty ? emptyCard : undefined}
      items={empty ? [] : months}
      keyOf={(g) => g.month}
      renderItem={(g) => (
        <View>
          <View style={styles.month}>
            <Text style={[styles.monthTitle, { color: c.text }]}>{monthTitle(g.month)}</Text>
            <Text style={[styles.side, { color: c.textSecondary }]}>{journalMonthLine(g)}</Text>
          </View>
          {g.days.map((k) => (
            <DayRow
              key={k}
              data={data}
              k={k}
              today={today}
              open={open === k}
              onToggle={() => setOpen(open === k ? null : k)}
              hits={hitsOf.get(k)}
              questions={questions}
              onTag={searchTag}
            />
          ))}
        </View>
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
  month: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10, paddingTop: Spacing.two },
  monthTitle: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  entry: { flexDirection: 'row', gap: 14, paddingVertical: 9, minHeight: 44 },
  dot: { paddingTop: 5 },
  content: { flex: 1, gap: 2 },
  entryTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  day: { fontSize: 16, lineHeight: 22, fontWeight: '500' },
  side: { fontSize: 14, lineHeight: 20 },
  note: { fontSize: 15, lineHeight: 20 },
  detail: { gap: Spacing.two, paddingTop: Spacing.one, paddingBottom: Spacing.two, paddingLeft: 26 },
});
