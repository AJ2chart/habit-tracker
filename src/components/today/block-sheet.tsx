import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { shiftTime, TimeRange } from '@/components/time-field';
import { Button, Chip, Muted, Row, Sheet } from '@/components/ui';
import { Display, Radius, Spacing } from '@/constants/theme';
import { useAutoGrow } from '@/hooks/use-auto-grow';
import { useOnChange } from '@/hooks/use-on-change';
import { useTheme } from '@/hooks/use-theme';
import {
  addDays,
  BLOCK_KINDS,
  categoryChoices,
  DEFAULT_REMINDER_BY_KIND,
  draftChanged,
  fromKey,
  KIND_LABELS,
  isDeload,
  FREE_SESSION,
  isFreeSession,
  modelChoices,
  modelMinutes,
  modelSummary,
  practiceKey,
  practiceLabel,
  presetHint,
  REMINDER_CHOICES,
  reminderRowLabel,
  repeatChoiceOf,
  REPEAT_CHOICES,
  slotNote,
  toKey,
  whenDay,
  whenLabel,
  TILE_IDS,
  TILE_NAMES,
  type BlockKind,
  type Data,
  type RepeatChoice,
  type Slot,
  type TileId,
  type TileSettings,
} from '@/logic';

const DAY_CHIPS: [number, string, string][] = [
  [1, 'L', 'lundi'],
  [2, 'M', 'mardi'],
  [3, 'M', 'mercredi'],
  [4, 'J', 'jeudi'],
  [5, 'V', 'vendredi'],
  [6, 'S', 'samedi'],
  [0, 'D', 'dimanche'],
];

/** Aplat des groupes et des tuiles : un peu plus clair que la feuille, sans bordure (maquette du lot 15). */
const PANEL = 'rgba(255,255,255,0.055)';
/** Filet entre deux lignes d'un groupe. */
const RULE = 'rgba(255,255,255,0.07)';

/**
 * Icône au trait fin de chaque type (coche, calendrier, haltère), dessinée avec des vues : pas de bibliothèque
 * d'icônes à code natif (elle demanderait une nouvelle version Android).
 */
function KindIcon({ kind, color }: { kind: BlockKind; color: string }) {
  if (kind === 'tache')
    return (
      <View style={styles.icon}>
        <View style={[styles.check2, { borderColor: color }]} />
      </View>
    );
  if (kind === 'rdv')
    return (
      <View style={styles.icon}>
        <View style={[styles.cal, { borderColor: color }]}>
          <View style={[styles.calBar, { backgroundColor: color }]} />
        </View>
        <View style={[styles.calRing, { left: 6, backgroundColor: color }]} />
        <View style={[styles.calRing, { right: 6, backgroundColor: color }]} />
      </View>
    );
  return (
    <View style={[styles.icon, styles.dumbbell]}>
      <View style={[styles.plate, { backgroundColor: color }]} />
      <View style={[styles.plateBig, { backgroundColor: color }]} />
      <View style={[styles.bar, { backgroundColor: color }]} />
      <View style={[styles.plateBig, { backgroundColor: color }]} />
      <View style={[styles.plate, { backgroundColor: color }]} />
    </View>
  );
}

/** Ce que l'éditeur renvoie. */
export type BlockDraft = {
  title: string;
  date: string;
  untimed: boolean;
  start: string;
  end: string;
  repeat: RepeatChoice;
  /** Jours au choix (0 = dimanche) */
  days: number[];
  note: string;
  categoryId: string | null;
  reminderMin: number | null;
  kind: BlockKind;
  work: boolean;
  /** Mesures « à noter après » d'avant le lot 15 : plus modifiables dans la fiche, mais gardées telles quelles */
  measureIds: string[];
  habitId: string | null;
  programId: string | null;
  /** Lot 18 : pratique d'une tuile Séances (Tâche seulement), « tuile:préréglage » ; null = aucune */
  practice: string | null;
};

/** Pour un bloc répété : modifier ou supprimer cette occurrence seulement, ou toutes à partir de ce jour. */
export type EditScope = 'one' | 'all';

/** Ce que l'éditeur ouvre : un nouveau bloc (éventuellement pré-rempli) ou un bloc existant. */
export type EditorTarget =
  /** `deload` : copie d'une séance en semaine deload (lot 52), qui garde sa série de moins */
  | { mode: 'new'; day: string; prefill?: Partial<BlockDraft>; deload?: boolean }
  /** `timed` : « Planifier » une tâche sans heure (l'éditeur s'ouvre avec une heure) */
  | { mode: 'edit'; slot: Slot; timed?: boolean };

/** Page de la fiche : la fiche elle-même, ou le choix d'un de ses réglages. */
type Page = 'main' | 'quand' | 'repeat' | 'reminder' | 'category' | 'model' | 'plus' | 'habit' | 'practice' | 'practiceTile';

const PAGE_TITLES: Record<Exclude<Page, 'main'>, string> = {
  quand: 'Quand',
  repeat: 'Répétition',
  reminder: 'Rappel',
  category: 'Catégorie',
  model: 'Modèle',
  plus: 'Plus',
  habit: 'Habitude liée',
  practice: 'Pratique',
  practiceTile: 'Pratique',
};

const pad = (n: number) => String(n).padStart(2, '0');
/** Prochaine heure pleine (aujourd'hui) ou 09:00. */
function nextHour(day: string) {
  const now = new Date();
  return day === toKey(now) ? `${pad(Math.min(22, now.getHours() + 1))}:00` : '09:00';
}
const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

/** Catégorie Sport (celle d'une séance), si elle existe encore. */
const sportCategory = (data: Data) =>
  data.categories.find((x) => !x.archived && x.id === 'cat-sport') ?? data.categories.find((x) => !x.archived && x.name.trim().toLowerCase() === 'sport');

function initialDraft(t: EditorTarget, data: Data): BlockDraft {
  if (t.mode === 'new') {
    const h = nextHour(t.day);
    const kind = t.prefill?.kind ?? 'tache';
    return {
      title: '',
      date: t.day,
      untimed: false,
      start: h,
      end: shiftTime(h, 60),
      repeat: 'once',
      days: [fromKey(t.day).getDay()],
      note: '',
      categoryId: null,
      reminderMin: DEFAULT_REMINDER_BY_KIND[kind],
      kind,
      work: false,
      measureIds: [],
      habitId: null,
      programId: null,
      practice: null,
      ...t.prefill,
    };
  }
  const s = t.slot;
  const rule = s.ruleId ? data.rules.find((r) => r.id === s.ruleId && !r.until) : undefined;
  const timed = t.timed && s.untimed;
  const h = nextHour(s.date);
  return {
    title: s.title,
    date: s.date,
    untimed: timed ? false : !!s.untimed,
    start: s.untimed ? h : s.start,
    end: s.untimed ? shiftTime(h, 60) : s.end,
    repeat: repeatChoiceOf(rule),
    days: rule?.type === 'custom' ? rule.days : [fromKey(s.date).getDay()],
    note: slotNote(data, s),
    categoryId: s.categoryId ?? null,
    reminderMin: s.reminderMin ?? null,
    kind: s.kind ?? 'tache',
    work: !!rule?.work,
    measureIds: s.measureIds ?? [],
    habitId: s.habitId,
    programId: s.programId ?? null,
    practice: s.practice ?? null,
  };
}

/** Interrupteur (« Sans heure »). */
function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const c = useTheme();
  return (
    <Pressable onPress={() => onChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: value }} aria-checked={value} accessibilityLabel={label} style={styles.toggleRow}>
      <Text style={[styles.toggleLabel, { color: c.text }]}>{label}</Text>
      <View style={[styles.track, { backgroundColor: value ? c.accent : c.backgroundSelected, borderColor: value ? c.accent : c.faint }]}>
        <View style={[styles.knob, { backgroundColor: value ? c.onAccent : c.textSecondary, alignSelf: value ? 'flex-end' : 'flex-start' }]} />
      </View>
    </Pressable>
  );
}

/** Lignes groupées dans un cadre arrondi, séparées d'un filet. */
function Group({ children }: { children: ReactNode }) {
  const rows = (Array.isArray(children) ? children : [children]).filter(Boolean);
  return (
    <View style={[styles.box, { backgroundColor: PANEL }]}>
      {rows.map((row, i) => (
        <View key={i} style={i > 0 && { borderTopColor: RULE, borderTopWidth: StyleSheet.hairlineWidth }}>
          {row}
        </View>
      ))}
    </View>
  );
}

/** Ligne d'un réglage : nom à gauche, valeur à droite et ›, ouvre son choix. Lue « Nom : valeur ». */
function SettingRow({ label, value, sub, dot, onPress }: { label: string; value?: string; sub?: string; dot?: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={value != null ? `${label} : ${value}` : sub ? `${label} : ${sub}` : label}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <View style={styles.rowLeft}>
        <Text style={[styles.rowLabel, { color: c.text }]}>{label}</Text>
        {sub ? (
          <Text style={[styles.rowSub, { color: c.textSecondary }]} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      {value != null ? (
        <View style={styles.rowValue}>
          {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
          <Text style={[styles.rowValueText, { color: c.text }]} numberOfLines={1}>
            {value}
          </Text>
        </View>
      ) : null}
      <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
    </Pressable>
  );
}

/** Choix dans une page de réglage : coché s'il est en cours. Lu « Réglage : choix ». */
function Option({ label, a11y, selected, sub, dot, onPress }: { label: string; a11y: string; selected: boolean; sub?: string; dot?: string; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      aria-selected={selected}
      accessibilityLabel={a11y}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      <View style={styles.rowLeft}>
        <Text style={[styles.rowLabel, { color: selected ? c.accent : c.text, fontWeight: selected ? '600' : '400' }]}>{label}</Text>
        {sub ? <Text style={[styles.rowSub, { color: c.textSecondary }]}>{sub}</Text> : null}
      </View>
      {selected ? <Text style={[styles.check, { color: c.accent }]}>✓</Text> : null}
    </Pressable>
  );
}

/**
 * Fiche d'un bloc (lot 15), nouvelle ou « Modifier le bloc » : le type d'abord (Tâche, RDV, Séance), puis le
 * titre — ou, pour une séance, la carte du modèle d'où viennent titre, durée et catégorie Sport. Ensuite une
 * ligne par réglage (Quand, Répétition, Rappel, Catégorie) qui ouvre son choix dans la même feuille,
 * « + Description » replié, « Plus » (habitude liée, lié au travail). Dupliquer et Supprimer en bas.
 * Pour une occurrence d'un bloc répété, enregistrer et supprimer demandent « cette occurrence » ou « toutes ».
 */
export function BlockEditor({
  target,
  data,
  tiles,
  onClose,
  onSave,
  onFree,
  onDuplicate,
  onDelete,
}: {
  target: EditorTarget | null;
  data: Data;
  /** Tuiles « Lancer » de l'onglet Séances (préréglages), pour la ligne « Pratique » */
  tiles: Record<TileId, TileSettings>;
  onClose: () => void;
  onSave: (d: BlockDraft, scope: EditScope) => void;
  /** « Séance libre » (lot P3b) : le bloc tel que saisi, à écrire une fois la séance composée */
  onFree: (d: BlockDraft) => void;
  onDuplicate: () => void;
  onDelete: (scope: EditScope) => void;
}) {
  const c = useTheme();
  const [d, setD] = useState<BlockDraft>(() => (target ? initialDraft(target, data) : initialDraft({ mode: 'new', day: toKey(new Date()) }, data)));
  /** Fiche telle qu'ouverte : retour ou voile sur une fiche modifiée demandent confirmation (lot 25). */
  const [start, setStart] = useState(d);
  const [reminderSet, setReminderSet] = useState(false);
  const [page, setPage] = useState<Page>('main');
  /** Choix du modèle : versions deload du programme affichées plutôt que les normales */
  const [deloadView, setDeloadView] = useState(false);
  const [descOpen, setDescOpen] = useState(false);
  /** Tuile dont on choisit le préréglage (page « Pratique », 2ᵉ niveau) */
  const [practiceTile, setPracticeTile] = useState<TileId>('meditation');
  const [ask, setAsk] = useState<'save' | 'delete' | null>(null);
  const noteRef = useAutoGrow(d.note, 72, 200);

  const key = target ? (target.mode === 'new' ? `new|${target.day}|${JSON.stringify(target.prefill ?? {})}` : `edit|${target.slot.id}|${target.timed ? 1 : 0}`) : null;
  useOnChange(key, () => {
    if (!target) return;
    const first = initialDraft(target, data);
    setD(first);
    setStart(first);
    setReminderSet(target.mode === 'edit');
    setPage('main');
    setDescOpen(false);
    setDeloadView(false);
    setAsk(null);
  });

  if (!target) return null;
  const set = (p: Partial<BlockDraft>) => {
    setD((x) => ({ ...x, ...p }));
    setAsk(null);
  };
  const editing = target.mode === 'edit' ? target.slot : null;
  const rule = editing?.ruleId ? data.rules.find((r) => r.id === editing.ruleId && !r.until) : undefined;
  const isNew = !editing;
  const moved = !!editing && d.date !== editing.date;
  const seance = d.kind === 'seance';
  const repeated = d.repeat !== 'once';

  const timesOk = d.untimed || d.end > d.start;
  const ok = d.title.trim().length > 0 && timesOk && (d.repeat !== 'custom' || d.days.length > 0);
  const habits = data.habits.filter((h) => !h.archived || h.id === d.habitId);
  // Copies « juste aujourd'hui » et modèles archivés : proposés seulement s'ils sont déjà liés au bloc.
  const program = d.programId ? data.programs.find((p) => p.id === d.programId) : undefined;
  const categories = categoryChoices(data, d.categoryId);
  const category = categories.find((x) => x.id === d.categoryId);
  const habit = data.habits.find((h) => h.id === d.habitId);
  // Ancien délai de rappel (10 min, 1 h) : gardé et affiché tant qu'on n'en choisit pas un autre.
  const reminders = REMINDER_CHOICES.includes(d.reminderMin) ? REMINDER_CHOICES : [...REMINDER_CHOICES, d.reminderMin];
  const repeatLabel = REPEAT_CHOICES.find((r) => r.value === d.repeat)?.label ?? '';
  // Lot 18 : une tâche avec pratique coche l'habitude de la tuile ; la sienne est masquée (jamais deux habitudes cochées).
  const practice = d.kind === 'tache' ? d.practice : null;
  const plusSummary = [practice ? practiceLabel(tiles, practice) : habit ? habit.name : 'Aucune habitude', repeated ? (d.work ? 'lié au travail' : 'pas lié au travail') : ''].filter(Boolean).join(' · ');

  const pickKind = (k: BlockKind) => {
    if (k === d.kind) return;
    const sport = sportCategory(data);
    set({
      kind: k,
      ...(reminderSet ? {} : { reminderMin: DEFAULT_REMINDER_BY_KIND[k] }),
      // Une séance est rangée dans Sport (la catégorie vient du modèle).
      ...(k === 'seance' && sport ? { categoryId: sport.id } : {}),
    });
  };
  const pickModel = (id: string) => {
    const p = data.programs.find((x) => x.id === id);
    const min = modelMinutes(data, id);
    const sport = sportCategory(data);
    set({
      programId: id,
      title: p?.name ?? d.title,
      ...(sport ? { categoryId: sport.id } : {}),
      // La fin suit la durée estimée du modèle.
      ...(min && !d.untimed ? { end: shiftTime(d.start, min) } : {}),
    });
    setPage('main');
  };

  const pickFree = () => {
    if (isFreeSession(program)) return setPage('main'); // déjà choisie : ses exercices se changent dans la fiche de la séance
    const sport = sportCategory(data);
    // Titre d'un modèle : remplacé ; titre écrit à la main (séance sans modèle) : gardé.
    const title = (d.programId ? '' : d.title.trim()) || FREE_SESSION;
    onFree({ ...finalDraft(), title, programId: null, ...(sport ? { categoryId: sport.id } : {}) });
  };

  const finalDraft = (): BlockDraft => ({
    ...d,
    title: d.title.trim(),
    reminderMin: d.untimed ? null : d.reminderMin,
    programId: seance ? d.programId : null,
    practice,
    habitId: practice ? null : d.habitId,
    work: repeated && d.work,
  });
  const save = () => {
    if (!ok) return;
    // Occurrence d'un bloc répété, à la même date : demander « cette occurrence » ou « toutes ».
    if (rule && !moved && ask !== 'save') return setAsk('save');
    onSave(finalDraft(), 'one');
  };
  const saveScope = (scope: EditScope) => {
    setAsk(null);
    onSave(finalDraft(), scope);
  };

  const back = () => setPage(page === 'practiceTile' ? 'practice' : page === 'habit' || page === 'practice' ? 'plus' : 'main');
  const pickPractice = (v: string | null, tile?: TileId) => {
    // Sans titre, le bloc prend le nom de la tuile (« Méditation »).
    set({ practice: v, ...(tile && !d.title.trim() ? { title: TILE_NAMES[tile] } : {}) });
    setPage('plus');
  };
  const title = page === 'main' ? (isNew ? 'Nouveau bloc' : 'Modifier le bloc') : PAGE_TITLES[page];
  const cancel = (
    <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Annuler et fermer la fiche">
      <Text style={[styles.cancel, { color: c.textSecondary }]}>Annuler</Text>
    </Pressable>
  );

  let body: ReactNode;
  if (page === 'quand') {
    body = (
      <>
        <View style={styles.dateRow}>
          <Pressable onPress={() => set({ date: addDays(d.date, -1) })} hitSlop={8} accessibilityRole="button" accessibilityLabel="Jour précédent" style={styles.dateBtn}>
            <Text style={[styles.dateChevron, { color: c.textSecondary }]}>‹</Text>
          </Pressable>
          <Text style={[styles.date, { color: c.text }]} accessibilityLabel={`Date : ${whenDay(d.date)}`}>
            {whenDay(d.date)}
          </Text>
          <Pressable onPress={() => set({ date: addDays(d.date, 1) })} hitSlop={8} accessibilityRole="button" accessibilityLabel="Jour suivant" style={styles.dateBtn}>
            <Text style={[styles.dateChevron, { color: c.textSecondary }]}>›</Text>
          </Pressable>
        </View>
        {moved && rule ? <Muted>Cette occurrence quitte la répétition et passe à ce jour.</Muted> : null}
        <Toggle label="Sans heure" value={d.untimed} onChange={(untimed) => set({ untimed })} />
        {!d.untimed ? (
          <TimeRange
            startLabel="Début"
            endLabel="Fin"
            start={d.start}
            end={d.end}
            onStart={(v) => {
              // La fin suit le début en gardant la même durée.
              const len = Math.max(15, toMin(d.end) - toMin(d.start));
              set({ start: v, end: shiftTime(v, len) });
            }}
            onEnd={(end) => set({ end })}
          />
        ) : null}
        {!timesOk ? <Text style={{ color: c.warn, fontSize: 13 }}>La fin doit être après le début.</Text> : null}
        <Button label="OK" disabled={!timesOk} onPress={back} />
      </>
    );
  } else if (page === 'repeat') {
    body = (
      <>
        <Group>
          {REPEAT_CHOICES.map((r) => (
            <Option
              key={r.value}
              label={r.label}
              a11y={`Répétition : ${r.label}`}
              selected={d.repeat === r.value}
              onPress={() => {
                set({ repeat: r.value });
                if (r.value !== 'custom') back();
              }}
            />
          ))}
        </Group>
        {d.repeat === 'custom' ? (
          <>
            <Row>
              {DAY_CHIPS.map(([wd, l, full]) => (
                <Chip
                  key={wd}
                  label={l}
                  accessibilityLabel={full}
                  selected={d.days.includes(wd)}
                  style={styles.flex}
                  onPress={() => set({ days: d.days.includes(wd) ? d.days.filter((x) => x !== wd) : [...d.days, wd] })}
                />
              ))}
            </Row>
            <Button label="OK" disabled={!d.days.length} onPress={back} />
          </>
        ) : null}
      </>
    );
  } else if (page === 'reminder') {
    body = (
      <>
        <Group>
          {reminders.map((m) => (
            <Option
              key={String(m)}
              label={reminderRowLabel(m)}
              a11y={`Rappel : ${reminderRowLabel(m)}`}
              selected={d.reminderMin === m}
              onPress={() => {
                set({ reminderMin: m });
                setReminderSet(true);
                back();
              }}
            />
          ))}
        </Group>
        <Muted>Notification sur le téléphone (et la montre) avant le début du bloc.</Muted>
      </>
    );
  } else if (page === 'category') {
    body = (
      <Group>
        <Option label="Aucune" a11y="Catégorie : Aucune" selected={d.categoryId === null} onPress={() => (set({ categoryId: null }), back())} />
        {categories.map((cat) => (
          <Option key={cat.id} label={cat.name} a11y={`Catégorie : ${cat.name}`} dot={cat.color} selected={d.categoryId === cat.id} onPress={() => (set({ categoryId: cat.id }), back())} />
        ))}
      </Group>
    );
  } else if (page === 'model') {
    // Lot 15b : modèles du programme en cours d'abord (versions normales ou deload), puis les autres.
    const ch = modelChoices(data, d.date, d.programId);
    const both = ch.normal.length > 0 && ch.deload.length > 0;
    const planModels = both ? (deloadView ? ch.deload : ch.normal) : [...ch.normal, ...ch.deload];
    const option = (p: (typeof planModels)[number]) => (
      <Option key={p.id} label={p.name} a11y={`Modèle : ${p.name}`} sub={modelSummary(data, p.id)} selected={d.programId === p.id} onPress={() => pickModel(p.id)} />
    );
    body = (
      <>
        <Group>
          <Option label={FREE_SESSION} a11y="Séance libre" sub="Sans modèle : touche les exercices à faire" selected={isFreeSession(program)} onPress={pickFree} />
        </Group>
        {ch.plan ? (
          <View style={styles.modelGroup}>
            <View style={styles.sectionHead}>
              <Text style={[styles.kicker, styles.flex, { color: c.textSecondary }]} numberOfLines={1}>
                {`${ch.upcoming ? 'PROGRAMME À VENIR' : 'PROGRAMME EN COURS'} · ${ch.plan.name.toUpperCase()}`}
              </Text>
              {both ? (
                <View style={[styles.segment, { borderColor: c.line }]}>
                  {([false, true] as const).map((dl) => {
                    const on = deloadView === dl;
                    return (
                      <Pressable
                        key={String(dl)}
                        onPress={() => setDeloadView(dl)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        aria-selected={on}
                        accessibilityLabel={`Versions : ${dl ? 'Deload' : 'Normal'}`}
                        style={[styles.segmentBtn, on && { backgroundColor: c.text }]}>
                        <Text style={[styles.segmentText, { color: on ? c.background : c.textSecondary }]}>{dl ? 'Deload' : 'Normal'}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>
            <Group>{planModels.map(option)}</Group>
          </View>
        ) : null}
        {ch.others.length ? (
          <View style={styles.modelGroup}>
            <Text style={[styles.kicker, { color: c.textSecondary }]}>{ch.plan ? 'AUTRES MODÈLES' : 'MODÈLES'}</Text>
            <Group>{ch.others.map(option)}</Group>
          </View>
        ) : null}
        {planModels.length || ch.others.length ? null : <Muted>Aucun modèle de séance pour l’instant : crée-le dans Séances › Modèles, puis choisis-le ici.</Muted>}
      </>
    );
  } else if (page === 'plus') {
    body = (
      <Group>
        {d.kind === 'tache' ? <SettingRow label="Pratique" value={practiceLabel(tiles, practice)} onPress={() => setPage('practice')} /> : null}
        {!practice ? <SettingRow label="Habitude liée" value={habit ? habit.name : 'Aucune'} onPress={() => setPage('habit')} /> : null}
        {repeated ? (
          <Pressable onPress={() => set({ work: !d.work })} accessibilityRole="checkbox" accessibilityState={{ checked: d.work }} aria-checked={d.work} accessibilityLabel="Lié au travail" style={styles.row}>
            <View style={styles.rowLeft}>
              <Text style={[styles.rowLabel, { color: c.text }]}>Lié au travail</Text>
              <Text style={[styles.rowSub, { color: c.textSecondary }]}>En pause les jours off et en vacances.</Text>
            </View>
            <View style={[styles.box24, { borderColor: d.work ? c.accent : c.faint, backgroundColor: d.work ? c.accent : 'transparent' }]}>
              {d.work ? <Text style={[styles.checkMark, { color: c.onAccent }]}>✓</Text> : null}
            </View>
          </Pressable>
        ) : null}
      </Group>
    );
  } else if (page === 'practice') {
    // Lot 18 : même liste que l'appui long des tuiles Séances — une tuile, puis l'un de ses préréglages.
    body = (
      <>
        <Muted>Le bloc lance la pratique depuis Aujourd’hui ; à la fin, il est coché avec l’habitude de la tuile.</Muted>
        <Group>
          <Option label="Aucune" a11y="Pratique : Aucune" selected={!practice} onPress={() => pickPractice(null)} />
          {TILE_IDS.map((t) => (
            <SettingRow
              key={t}
              label={TILE_NAMES[t]}
              value={practice?.startsWith(`${t}:`) ? '✓' : undefined}
              onPress={() => {
                setPracticeTile(t);
                setPage('practiceTile');
              }}
            />
          ))}
        </Group>
      </>
    );
  } else if (page === 'practiceTile') {
    const t = tiles[practiceTile];
    body = (
      <>
        <Muted>{TILE_NAMES[practiceTile]}</Muted>
        <Group>
          {t.presets.map((p) => {
            const v = practiceKey(practiceTile, p.id);
            return (
              <Option
                key={p.id}
                label={p.name}
                a11y={`Pratique : ${TILE_NAMES[practiceTile]} · ${p.name}`}
                sub={`${presetHint(p)}${p.id === t.defaultId ? ' · par défaut' : ''}`}
                selected={practiceLabel(tiles, practice) === `${TILE_NAMES[practiceTile]} · ${p.name}`}
                onPress={() => pickPractice(v, practiceTile)}
              />
            );
          })}
        </Group>
      </>
    );
  } else if (page === 'habit') {
    body = (
      <>
        <Muted>Cocher le bloc coche l’habitude.</Muted>
        {habits.length ? (
          <Group>
            <Option label="Aucune" a11y="Habitude : Aucune" selected={d.habitId === null} onPress={() => (set({ habitId: null }), back())} />
            {habits.map((h) => (
              <Option key={h.id} label={h.name} a11y={`Habitude : ${h.name}`} selected={d.habitId === h.id} onPress={() => (set({ habitId: h.id }), back())} />
            ))}
          </Group>
        ) : (
          <Muted>Aucune habitude. Crée-la avec le « + » du journal du soir.</Muted>
        )}
      </>
    );
  } else {
    body = (
      // Espaces plus serrés que ceux de la feuille : la fiche tient sur un écran sans défiler.
      <View style={styles.main}>
        {/* Type */}
        <View style={styles.tiles}>
          {BLOCK_KINDS.map((k) => {
            const on = d.kind === k;
            return (
              <Pressable
                key={k}
                onPress={() => pickKind(k)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                aria-selected={on}
                accessibilityLabel={`Type : ${KIND_LABELS[k]}`}
                style={({ pressed }) => [styles.tile, { borderColor: on ? c.accent : 'transparent', backgroundColor: on ? c.goalSoft : PANEL }, pressed && { opacity: 0.7 }]}>
                <KindIcon kind={k} color={on ? c.accent : c.text} />
                <Text style={[styles.tileLabel, { color: on ? c.accent : c.text }]}>{KIND_LABELS[k]}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* Séance : carte du modèle ; sinon (ou séance sans modèle) le titre */}
        {seance ? (
          <Pressable
            onPress={() => {
              setDeloadView(!!program && isDeload(program.name));
              setPage('model');
            }}
            accessibilityRole="button"
            accessibilityLabel={`Modèle : ${program ? program.name : 'aucun'}`}
            style={({ pressed }) => [styles.modelCard, { borderColor: RULE, backgroundColor: PANEL }, pressed && { opacity: 0.7 }]}>
            <View style={styles.rowLeft}>
              <Text style={[styles.kicker, { color: c.textSecondary }]}>MODÈLE</Text>
              <Text style={[styles.modelName, { color: program ? c.text : c.textSecondary }]} numberOfLines={1}>
                {program ? program.name : 'Choisir un modèle'}
              </Text>
              {program ? (
                <Text style={[styles.rowSub, { color: c.textSecondary }]} numberOfLines={1}>
                  {[modelSummary(data, program.id), category?.name].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
            </View>
            <Text style={[styles.chevron, { color: c.textSecondary }]}>›</Text>
          </Pressable>
        ) : null}
        {!seance || !d.programId ? (
          <View>
            <Text style={[styles.kicker, { color: c.textSecondary }]}>TITRE</Text>
            <TextInput
              value={d.title}
              onChangeText={(t) => set({ title: t })}
              placeholder={seance ? 'Titre de la séance' : 'Ajouter un titre'}
              placeholderTextColor={c.textSecondary}
              accessibilityLabel="Titre du bloc"
              autoFocus={isNew && !d.title && !seance}
              maxLength={80}
              returnKeyType="done"
              style={[styles.title, { color: c.text, borderBottomColor: d.title ? c.accent : c.line }]}
            />
          </View>
        ) : null}

        <Group>
          <SettingRow label="Quand" value={whenLabel(d)} onPress={() => setPage('quand')} />
          <SettingRow label="Répétition" value={repeatLabel} onPress={() => setPage('repeat')} />
          {!d.untimed ? <SettingRow label="Rappel" value={reminderRowLabel(d.reminderMin)} onPress={() => setPage('reminder')} /> : null}
          {!seance ? <SettingRow label="Catégorie" value={category ? category.name : 'Aucune'} dot={category?.color} onPress={() => setPage('category')} /> : null}
        </Group>
        {!timesOk ? <Text style={{ color: c.warn, fontSize: 13 }}>La fin doit être après le début.</Text> : null}
        {seance ? <Muted>Titre, durée et catégorie viennent du modèle. Les séries se notent pendant la séance.</Muted> : null}

        {/* Description, repliée tant qu'elle est vide */}
        {d.note || descOpen ? (
          <TextInput
            ref={noteRef}
            value={d.note}
            onChangeText={(note) => set({ note })}
            multiline
            autoFocus={descOpen && !d.note}
            placeholder={d.kind === 'rdv' ? 'Lieu, ce qu’il faut apporter…' : 'Détails, ce qu’il faut retenir…'}
            placeholderTextColor={c.textSecondary}
            accessibilityLabel="Description"
            style={[styles.note, { color: c.text, backgroundColor: c.background, borderColor: c.line }]}
          />
        ) : !seance ? (
          <Pressable onPress={() => setDescOpen(true)} hitSlop={8} accessibilityRole="button" style={styles.addDesc}>
            <Text style={{ color: c.textSecondary, fontSize: 14 }}>{d.kind === 'rdv' ? '+ Lieu ou description' : '+ Description'}</Text>
          </Pressable>
        ) : null}

        <Group>
          <SettingRow label="Plus" sub={plusSummary} onPress={() => setPage('plus')} />
        </Group>

        {/* Actions */}
        {ask === 'save' ? (
          <View style={[styles.ask, { borderColor: c.accent }]}>
            <Text style={[styles.askTitle, { color: c.text }]}>Bloc répété : modifier…</Text>
            <Row style={{ flexWrap: 'wrap' }}>
              <Button label="Cette occurrence" variant="small" onPress={() => saveScope('one')} />
              <Button label="Toutes les suivantes" variant="small" onPress={() => saveScope('all')} />
            </Row>
            <Muted>« Toutes » s’applique à partir de ce jour ; les jours passés restent tels quels.</Muted>
          </View>
        ) : (
          <Pressable
            onPress={save}
            disabled={!ok}
            accessibilityRole="button"
            accessibilityState={{ disabled: !ok }}
            // Désactivé : fond gris et texte clair, pas de transparence (sur Android, « texte à contraste élevé » détoure un texte sombre sur fond sombre).
            style={({ pressed }) => [styles.submit, { backgroundColor: ok ? c.accent : c.backgroundSelected }, pressed && { opacity: 0.7 }]}>
            <Text style={[styles.submitText, { color: ok ? c.onAccent : c.textSecondary }]}>{isNew ? 'Enregistrer' : 'Enregistrer les modifications'}</Text>
          </Pressable>
        )}

        {editing ? (
          ask === 'delete' ? (
            <View style={[styles.ask, { borderColor: c.warn }]}>
              <Text style={[styles.askTitle, { color: c.text }]}>{editing.ruleId ? 'Supprimer…' : 'Supprimer ce bloc ?'}</Text>
              <Row style={{ flexWrap: 'wrap' }}>
                {editing.ruleId ? (
                  <>
                    <Button label="Cette occurrence" variant="small" onPress={() => onDelete('one')} />
                    {rule ? <Button label="Toutes les suivantes" variant="small" onPress={() => onDelete('all')} /> : null}
                  </>
                ) : (
                  <Button label="Oui, supprimer" variant="small" onPress={() => onDelete('one')} />
                )}
                <Button label="Annuler" variant="small" onPress={() => setAsk(null)} />
              </Row>
              {editing.ruleId && rule ? <Muted>« Toutes » arrête la répétition à partir de ce jour ; l’historique reste.</Muted> : null}
            </View>
          ) : (
            <Row style={{ justifyContent: 'space-between' }}>
              <Button label="Dupliquer" variant="small" onPress={onDuplicate} />
              <Button label="Supprimer" variant="small" onPress={() => setAsk('delete')} />
            </Row>
          )
        ) : null}
      </View>
    );
  }

  return (
    <Sheet visible onClose={onClose} dirty={draftChanged(start, d)} title={title} light full onBack={page === 'main' ? undefined : back} right={page === 'main' ? cancel : undefined}>
      {body}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  main: { gap: Spacing.three },
  kicker: { fontSize: 11, letterSpacing: 0.7 },
  cancel: { fontSize: 15 },
  tiles: { flexDirection: 'row', gap: Spacing.two },
  tile: { flex: 1, minHeight: 58, borderWidth: 1.5, borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8 },
  icon: { width: 22, height: 20, alignItems: 'center', justifyContent: 'center' },
  check2: { width: 7, height: 13, borderRightWidth: 1.6, borderBottomWidth: 1.6, transform: [{ rotate: '45deg' }], marginTop: -3 },
  cal: { width: 17, height: 15, borderWidth: 1.5, borderRadius: 3, marginTop: 3 },
  calBar: { height: 1.5, marginTop: 3 },
  calRing: { position: 'absolute', top: 0, width: 1.6, height: 5, borderRadius: 1 },
  dumbbell: { flexDirection: 'row', gap: 1 },
  plate: { width: 1.6, height: 6, borderRadius: 1 },
  plateBig: { width: 2.4, height: 10, borderRadius: 1 },
  bar: { width: 8, height: 1.6 },
  tileLabel: { fontSize: 12 },
  title: { fontWeight: '400', fontSize: 21, minHeight: 46, borderBottomWidth: 1.5, paddingVertical: 6 },
  box: { borderRadius: 14, paddingHorizontal: 14, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 6 },
  rowLeft: { flex: 1, minWidth: 0, gap: 1 },
  rowLabel: { fontSize: 15 },
  rowSub: { fontSize: 12, lineHeight: 16 },
  rowValue: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, maxWidth: '68%' },
  rowValueText: { fontSize: 14, flexShrink: 1, textAlign: 'right', opacity: 0.8 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  chevron: { fontSize: 20, lineHeight: 22 },
  check: { fontSize: 16, fontWeight: '700' },
  modelCard: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  modelGroup: { gap: Spacing.two },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 32 },
  segment: { flexDirection: 'row', borderWidth: 1, borderRadius: 10, padding: 2 },
  segmentBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  segmentText: { fontSize: 13 },
  modelName: { fontFamily: Display.regular, fontSize: 19 },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  dateBtn: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  dateChevron: { fontSize: 24, lineHeight: 28 },
  date: { flex: 1, textAlign: 'center', fontFamily: Display.medium, fontSize: 17 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: Spacing.two },
  toggleLabel: { fontSize: 15 },
  track: { width: 48, height: 28, borderRadius: 14, borderWidth: 1, padding: 3, justifyContent: 'center' },
  knob: { width: 20, height: 20, borderRadius: 10 },
  note: { minHeight: 72, maxHeight: 200, borderWidth: 1, borderRadius: Radius.control, padding: 12, fontSize: 15, lineHeight: 21, textAlignVertical: 'top' },
  addDesc: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 4 },
  box24: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  checkMark: { fontSize: 14, fontWeight: '700' },
  ask: { borderWidth: 1, borderRadius: Radius.control, padding: 12, gap: Spacing.two },
  askTitle: { fontSize: 15, fontWeight: '600' },
  submit: { minHeight: 52, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  submitText: { fontSize: 16, fontFamily: Display.medium },
});
