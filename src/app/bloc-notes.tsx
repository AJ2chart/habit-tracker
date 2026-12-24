import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { NoteIcon, NoteSymbol } from '@/components/notepad/note-icon';
import { IconButton, Muted, Screen } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useAppData } from '@/hooks/use-app-data';
import { useTheme } from '@/hooks/use-theme';
import { noteChecks, notePreview, notepadSections, noteTitle, noteWhen, tileWeight, twoColumns, type DayKey, type NotepadNote } from '@/logic';

/**
 * Bloc-notes (lot 23) : notes libres, à part des notes du jour, ouvert depuis la section « Notes » d'Aujourd'hui.
 * « Chercher », puis « Épinglées » et « Récentes » (dernière modification d'abord), en tuiles sur deux colonnes de
 * hauteur variable. Toucher une tuile ouvre la note ; le « + » gris en haut à droite en crée une (lot 23b).
 */
export default function NotepadScreen() {
  const c = useTheme();
  const { data, today } = useAppData();
  const [query, setQuery] = useState('');
  const notes = data?.notepad ?? [];
  const { pinned, recent } = notepadSections(notes, query);
  const found = pinned.length + recent.length;

  return (
    <Screen title="Bloc-notes" back="/" right={<IconButton label="Nouvelle note" glyph="+" onPress={() => router.push('/note')} />}>
      <View style={[styles.searchBox, { backgroundColor: c.backgroundElement, borderColor: c.line }]}>
        <NoteSymbol name="search" size={18} color={c.textSecondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Chercher"
          placeholderTextColor={c.textSecondary}
          returnKeyType="search"
          autoCorrect={false}
          accessibilityLabel="Chercher dans le bloc-notes"
          style={[styles.searchInput, { color: c.text }]}
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Effacer la recherche">
            <Text style={{ color: c.textSecondary, fontSize: 16 }}>✕</Text>
          </Pressable>
        ) : null}
      </View>

      {!data ? null : !notes.length ? (
        <Muted>Aucune note pour l’instant. Listes, idées, mémos ou brouillons : ils se rangent ici, à part des notes du jour.</Muted>
      ) : !found ? (
        <Muted>{`Aucune note ne contient « ${query.trim()} ».`}</Muted>
      ) : (
        <>
          {pinned.length ? <Section title="ÉPINGLÉES" notes={pinned} today={today} /> : null}
          {recent.length ? <Section title="RÉCENTES" notes={recent} today={today} /> : null}
        </>
      )}
    </Screen>
  );
}

function Section({ title, notes, today }: { title: string; notes: NotepadNote[]; today: DayKey }) {
  const c = useTheme();
  const cols = twoColumns(notes, tileWeight);
  return (
    <View style={styles.section}>
      <Text style={[styles.kicker, { color: c.textSecondary }]}>{title}</Text>
      <View style={styles.columns}>
        {cols.map((col, i) => (
          <View key={i} style={styles.column}>
            {col.map((n) => (
              <Tile key={n.id} note={n} today={today} />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

/** Tuile : titre (s'il y en a un), aperçu de 4 lignes au plus (cases non cochées pour une liste), heure ou date. */
function Tile({ note, today }: { note: NotepadNote; today: DayKey }) {
  const c = useTheme();
  const { lines } = notePreview(note);
  const checks = noteChecks(note);
  const when = noteWhen(note.updatedAt, today);
  const title = note.title.trim();
  // 4 lignes d'aperçu en tout : chaque ligne en prend une, la dernière garde ce qui reste (un long paragraphe).
  const left = (i: number) => (i === lines.length - 1 ? 4 - i : 1);
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/note', params: { id: note.id } })}
      accessibilityRole="button"
      accessibilityLabel={`Note : ${noteTitle(note)}, ${when}`}
      style={({ pressed }) => [styles.tile, { backgroundColor: c.backgroundElement }, pressed && { opacity: 0.7 }]}>
      {title || note.icon ? (
        <View style={styles.titleRow}>
          {note.icon ? <NoteIcon icon={note.icon} size={18} /> : null}
          {title ? (
            <Text style={[styles.tileTitle, { color: c.text }]} numberOfLines={2}>
              {title}
            </Text>
          ) : null}
        </View>
      ) : null}
      {lines.map((l, i) => (
        <View key={i} style={styles.line}>
          {l.kind === 'check' ? <View style={[styles.box, { borderColor: c.textSecondary }]} /> : null}
          <Text style={[styles.lineText, { color: c.text }]} numberOfLines={left(i)}>
            {l.text}
          </Text>
        </View>
      ))}
      {/* Rien à montrer : une liste finie (cases toutes cochées, cachées de l'aperçu) ou une note vide. */}
      {!lines.length && checks.total ? (
        <Text style={[styles.lineText, { color: c.textSecondary }]}>{`Tout est coché (${checks.total})`}</Text>
      ) : !title && !lines.length ? (
        <Text style={[styles.lineText, { color: c.textSecondary }]}>Note vide</Text>
      ) : null}
      <Text style={[styles.when, { color: c.textSecondary }]}>{when}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, borderWidth: 1, borderRadius: Radius.control, paddingHorizontal: 12 },
  searchInput: { flex: 1, minWidth: 0, paddingVertical: 11, fontSize: 15 },
  section: { gap: 8 },
  kicker: { fontSize: 11, letterSpacing: 0.66 },
  columns: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  column: { flex: 1, minWidth: 0, gap: 10 },
  tile: { borderRadius: Radius.card - 4, padding: 14, gap: 6 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tileTitle: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 21 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  box: { width: 13, height: 13, borderRadius: 2, borderWidth: 1.5, marginTop: 3 },
  lineText: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 19 },
  when: { fontSize: 12, fontVariant: ['tabular-nums'] },
});
