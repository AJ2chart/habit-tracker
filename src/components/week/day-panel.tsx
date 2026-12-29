import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { longDay } from '@/components/day/day-detail';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { Muted, Sheet } from '@/components/ui';
import { DAY_LETTERS, shortDay } from '@/components/week/week-row';
import { Display, MoodLabels } from '@/constants/theme';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import { addDays, daySummary, formatDuration, fromKey, mondayOf, pendingCopy, weekStuck, weekView, type Data, type DayKey, type Slot, type WeekItem, type WeekLine } from '@/logic';

/** Points de charge d'un jour, au plus. */
const MAX_DOTS = 4;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** « Mardi 29 » */
const dayTitle = (day: DayKey) => capitalize(fromKey(day).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' }));

export type DayActions = {
  onMove: (item: WeekItem, to: DayKey) => void;
  onDone: (item: WeekItem) => void;
  onEdit: (slot: Slot) => void;
  onRemove: (slot: Slot) => void;
  onAdd: (day: DayKey) => void;
  onOpenDay: (day: DayKey) => void;
};

/** Une ligne du panneau : icône (ou sa place vide), nom, valeur à droite. */
function Row({ icon, iconColor, label, value, color, spoken, onPress }: { icon?: LineIconName; iconColor?: string; label: string; value?: string; color: string; spoken?: string; onPress?: () => void }) {
  const c = useTheme();
  return (
    <Pressable disabled={!onPress} onPress={onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={spoken} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.icon}>{icon ? <LineIcon name={icon} size={18} color={iconColor ?? c.textSecondary} /> : null}</View>
      <Text numberOfLines={2} style={[styles.label, { color }]}>
        {label}
      </Text>
      {value ? <Text style={[styles.value, { color: c.textSecondary }]}>{value}</Text> : null}
    </Pressable>
  );
}

/** Les sept jours où mettre une activité, avec leur charge en points ; les jours passés et le sien sont éteints. */
function DayPicker({ days, today, current, onPick }: { days: WeekLine[]; today: DayKey; current: DayKey; onPick: (day: DayKey) => void }) {
  const c = useTheme();
  return (
    <View style={styles.picker}>
      {days.map((d, i) => {
        const here = d.day === current;
        const off = here || d.day < today;
        const load = d.items.filter((x) => x.state !== 'recale').length;
        return (
          <Pressable
            key={d.day}
            disabled={off}
            onPress={() => onPick(d.day)}
            accessibilityRole="button"
            accessibilityState={{ disabled: off, selected: here }}
            accessibilityLabel={`Mettre à ${longDay(d.day).toLowerCase()}, ${load} activité${load > 1 ? 's' : ''}`}
            style={({ pressed }) => [styles.pick, here && { backgroundColor: c.backgroundSelected }, pressed && styles.pressed]}>
            <Text style={[styles.pickLetter, { color: off && !here ? c.off : c.textSecondary }]}>{DAY_LETTERS[i]}</Text>
            <Text style={[styles.pickNumber, { color: off && !here ? c.off : c.text }]}>{Number(d.day.slice(8))}</Text>
            <View style={styles.dots}>
              {Array.from({ length: Math.min(MAX_DOTS, load) }, (_, n) => (
                <View key={n} style={[styles.dot, { backgroundColor: off && !here ? c.faint : c.textSecondary }]} />
              ))}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Une activité : la mettre à un autre jour, dire qu'elle était faite, la modifier ou la supprimer. */
function ItemView({ data, today, item, onMove, onDone, onEdit, onRemove }: { data: Data; today: DayKey; item: WeekItem } & Pick<DayActions, 'onMove' | 'onDone' | 'onEdit' | 'onRemove'>) {
  const c = useTheme();
  const [next, setNext] = useState(false);
  const { slot, state } = item;
  const missed = state === 'rate';
  // Ratée et déjà copiée : c'est sa copie qui se déplace, donc elle qui compte ses reports.
  const stuck = weekStuck(data, (missed && pendingCopy(data.slots, slot)) || slot, today);
  const session = slot.kind === 'seance';
  const own = mondayOf(item.day);
  // Une semaine passée n'a plus de jour libre : on recale dans celle en cours. Une séance ne change jamais de semaine.
  const base = own < mondayOf(today) ? mondayOf(today) : own;
  const movable = state !== 'fait' && !stuck && !(session && base !== own);
  const monday = next ? addDays(base, 7) : base;
  const when = slot.untimed ? 'sans heure' : `à ${slot.start.replace(/^0/, '')}`;
  return (
    <View>
      <Text style={[styles.sub, { color: c.textSecondary }]}>
        {`${longDay(item.day)}, ${when}`}
        {missed ? <Text style={{ color: c.miss }}>{', pas fait'}</Text> : null}
      </Text>
      {stuck && state !== 'fait' ? <Muted style={styles.note}>{stuck === 'notee' ? 'Des séries sont déjà notées : elle reste à ce jour.' : 'Reportée 3 fois. Tu la fais ou tu la supprimes.'}</Muted> : null}
      {movable ? (
        <>
          {monday !== own ? <Text style={[styles.sub, styles.which, { color: c.text }]}>{next ? 'Semaine prochaine' : 'Cette semaine'}</Text> : null}
          <DayPicker days={weekView(data, monday, today).days} today={today} current={slot.date} onPick={(day) => onMove(item, day)} />
          {session || base > mondayOf(today) ? null : <Row icon={next ? 'gauche' : 'droite'} label={next ? 'Cette semaine' : 'Semaine prochaine'} color={c.text} onPress={() => setNext(!next)} />}
        </>
      ) : null}
      {missed || (stuck === 'reportee' && state !== 'fait') ? <Row icon="coche" label={missed ? 'C’était fait' : 'C’est fait'} color={c.text} onPress={() => onDone(item)} /> : null}
      <Row icon={state === 'avenir' ? 'chrono' : 'crayon'} label={state === 'avenir' ? 'Changer l’heure' : 'Modifier'} color={c.text} onPress={() => onEdit(slot)} />
      {state === 'fait' ? null : <Row icon="poubelle" iconColor={c.miss} label={slot.ruleId ? 'Supprimer ce jour-là' : 'Supprimer'} color={c.miss} onPress={() => onRemove(slot)} />}
    </View>
  );
}

/**
 * Le jour touché dans la Semaine (lot 63a), dans un panneau : ses activités, ce qui revient chaque jour, puis la nuit,
 * l'humeur et les habitudes d'un jour passé. Toucher une activité la montre à la place ; le retour d'Android revient au jour.
 */
export function DayPanel({ data, days, day, today, onDay, onClose, ...actions }: { data: Data; days: WeekLine[]; day: DayKey | null; today: DayKey; onDay: (day: DayKey) => void; onClose: () => void } & DayActions) {
  const c = useTheme();
  const [open, setOpen] = useState<string | null>(null);
  // Le contenu reste connu pendant que le panneau descend.
  const [shown, setShown] = useState<DayKey | null>(day);
  if (day && day !== shown) setShown(day);
  useOnChange(day ?? '', () => day && setOpen(null));
  const at = days.findIndex((d) => d.day === shown);
  const line = days[at];
  const item = line?.items.find((x) => x.key === open);
  let content: ReactNode = null;
  if (item) content = <ItemView key={item.key} data={data} today={today} item={item} {...actions} />;
  else if (line) {
    const past = line.day < today;
    const s = daySummary(data, line.day);
    const facts = past
      ? [s.sleepMin != null && `Nuit ${formatDuration(s.sleepMin)}`, s.mood != null && `Humeur ${MoodLabels[s.mood].toLowerCase()}`, s.habitsTotal > 0 && `Habitudes ${s.habitsDone} sur ${s.habitsTotal}`].filter((x) => typeof x === 'string')
      : [];
    const { done, total } = line.routine;
    content = (
      <View>
        {line.items.map((x) => {
          const state = x.state === 'fait' ? 'fait' : x.state === 'rate' ? 'pas fait' : '';
          const value = x.to ? `→ ${shortDay(x.to, line.day)}` : x.slot.untimed ? 'sans heure' : x.slot.start.replace(/^0/, '');
          return (
            <Row
              key={x.key}
              icon={x.state === 'fait' ? 'coche' : x.state === 'avenir' ? undefined : 'croix'}
              iconColor={x.state === 'rate' ? c.miss : c.textSecondary}
              label={x.slot.title}
              value={value}
              color={x.state === 'rate' ? c.miss : x.state === 'avenir' ? c.text : c.textSecondary}
              spoken={[x.slot.title, x.to ? `recalé à ${longDay(x.to).toLowerCase()}` : value, state].filter(Boolean).join(', ')}
              onPress={x.state === 'recale' ? undefined : () => setOpen(x.key)}
            />
          );
        })}
        {line.items.length ? null : <Row label="Rien de spécial" color={c.textSecondary} />}
        {total ? <Row label="Ce qui revient chaque jour" value={line.day > today ? String(total) : `${done} sur ${total}`} color={c.textSecondary} /> : null}
        {facts.length ? (
          <View style={styles.facts}>
            {facts.map((f) => (
              <Text key={f} style={[styles.fact, { color: c.textSecondary }]}>
                {f}
              </Text>
            ))}
          </View>
        ) : null}
        {past ? null : <Row icon="plus" label="Ajouter" color={c.text} onPress={() => actions.onAdd(line.day)} />}
        <Row icon="droite" label="Voir toute la journée" color={c.text} onPress={() => actions.onOpenDay(line.day)} />
      </View>
    );
  }
  const arrow = (to: number, icon: 'gauche' | 'droite', label: string) => (
    <Pressable disabled={!days[to]} onPress={() => onDay(days[to].day)} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !days[to] }} style={({ pressed }) => [styles.arrow, icon === 'gauche' && styles.arrowLeft, pressed && styles.pressed]}>
      <LineIcon name={icon} size={20} color={days[to] ? c.text : c.faint} />
    </Pressable>
  );
  return (
    <Sheet
      visible={!!day}
      onClose={onClose}
      light
      title={item?.slot.title ?? ''}
      onBack={item ? () => setOpen(null) : undefined}
      head={
        item || !line ? undefined : (
          <>
            {arrow(at - 1, 'gauche', 'Jour précédent')}
            <Text accessibilityRole="header" style={[styles.title, { color: c.text }]}>
              {dayTitle(line.day)}
            </Text>
            {arrow(at + 1, 'droite', 'Jour suivant')}
            <Text style={[styles.pct, { color: c.textSecondary }]}>{line.day === today ? 'aujourd’hui' : line.pct != null ? `${line.pct}\u00a0%` : ''}</Text>
          </>
        )
      }>
      {content}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50 },
  icon: { width: 18, alignItems: 'center' },
  label: { flex: 1, minWidth: 0, fontSize: 16, lineHeight: 21 },
  value: { fontFamily: Display.regular, fontVariant: ['tabular-nums'], fontSize: 15 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 4, paddingVertical: 12 },
  fact: { fontSize: 15, lineHeight: 20 },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  arrowLeft: { marginLeft: -12 },
  title: { minWidth: 112, textAlign: 'center', fontSize: 19, fontWeight: '500' },
  pct: { flex: 1, textAlign: 'right', fontFamily: Display.regular, fontSize: 16 },
  sub: { fontSize: 15, lineHeight: 20 },
  which: { marginTop: 14 },
  note: { marginTop: 10 },
  picker: { flexDirection: 'row', marginHorizontal: -8, marginTop: 14, marginBottom: 8 },
  pick: { flex: 1, minHeight: 78, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: 16 },
  pickLetter: { fontSize: 14, lineHeight: 18 },
  pickNumber: { fontFamily: Display.medium, fontSize: 20, lineHeight: 26 },
  dots: { flexDirection: 'row', gap: 3, height: 5 },
  dot: { width: 5, height: 5, borderRadius: 3 },
});
