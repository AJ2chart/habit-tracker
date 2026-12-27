import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { LineIcon, type LineIconName } from '@/components/line-icon';
import { shiftTime, TimeRange } from '@/components/time-field';
import { SkyBand } from '@/components/today/sky';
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
  type SkyState,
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

/** Icône de chaque type ; la coche plutôt que le rond vide, qui veut dire « pas fait » dans le planning. */
const KIND_ICONS: Record<BlockKind, LineIconName> = { tache: 'coche', rdv: 'calendrier', seance: 'haltere' };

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
type Page = 'main' | 'quand' | 'repeat' | 'reminder' | 'category' | 'model' | 'link' | 'practiceTile' | 'kind';

const PAGE_TITLES: Record<Exclude<Page, 'main'>, string> = {
  quand: 'Quand',
  repeat: 'Répétition',
  reminder: 'Rappel',
  category: 'Catégorie',
  model: 'Modèle',
  link: 'Habitude ou pratique',
  practiceTile: 'Pratique',
  kind: 'Type',
};

/** Description : une ligne tant qu'elle est vide, quatre au plus (au-delà, elle défile). */
const NOTE_MIN = 44;
const NOTE_MAX = 108;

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
      <View style={[styles.track, { backgroundColor: value ? c.text : c.backgroundSelected, borderColor: value ? c.text : c.faint }]}>
        <View style={[styles.knob, { backgroundColor: value ? c.background : c.textSecondary, alignSelf: value ? 'flex-end' : 'flex-start' }]} />
      </View>
    </Pressable>
  );
}

/**
 * Ligne d'un réglage, comme une ligne du planning (lot 55a) : icône, nom, valeur à droite ; ouvre son choix.
 * Réglée : toute en blanc ; vide (`empty`) : toute en gris. Lue « Nom : valeur », ou `a11y`.
 */
function SettingRow({ icon, label, value, sub, dot, empty, a11y, onPress }: { icon?: LineIconName; label: string; value?: string; sub?: string; dot?: string; empty?: boolean; a11y?: string; onPress: () => void }) {
  const c = useTheme();
  const color = empty ? c.textSecondary : c.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? (value != null ? `${label} : ${value}` : label)}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      {icon ? <LineIcon name={icon} size={22} color={color} /> : null}
      <View style={styles.rowLeft}>
        <View style={styles.rowTop}>
          <Text style={[styles.rowLabel, styles.rowLeft, { color }]}>{label}</Text>
          {value != null ? (
            <View style={styles.rowValue}>
              {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
              <Text style={[styles.rowValueText, { color }]} numberOfLines={1}>
                {value}
              </Text>
            </View>
          ) : null}
        </View>
        {sub ? (
          <Text style={[styles.rowSub, { color: c.textSecondary }]} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

/** Choix dans une page de réglage : en blanc et coché s'il est en cours, sinon en gris. Lu « Réglage : choix ». */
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
        <Text style={[styles.rowLabel, { color: selected ? c.text : c.textSecondary }]}>{label}</Text>
        {sub ? <Text style={[styles.rowSub, { color: c.textSecondary }]}>{sub}</Text> : null}
      </View>
      {selected ? <LineIcon name="coche" size={20} color={c.text} /> : null}
    </Pressable>
  );
}

/** Description, sans cadre : grandit avec son texte. */
function NoteField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const c = useTheme();
  const ref = useAutoGrow(value, NOTE_MIN, NOTE_MAX);
  return (
    <TextInput
      ref={ref}
      value={value}
      onChangeText={onChange}
      multiline
      placeholder={placeholder}
      placeholderTextColor={c.textSecondary}
      accessibilityLabel="Description"
      style={[styles.note, { color: c.text }]}
    />
  );
}

/**
 * Fiche d'un bloc (lot 15, style du lot 55a), nouvelle ou « Modifier » : le ciel du moment, le titre en grand et la
 * description, modifiables sur place, puis une ligne par réglage qui ouvre son choix dans la même feuille. À la création,
 * les trois types restent en haut ; ensuite, le type est une ligne. Une séance prend titre, durée et catégorie de son
 * modèle. Un seul jaune : « Enregistrer », dès qu'il y a quelque chose à enregistrer.
 * Pour une occurrence d'un bloc répété, enregistrer et supprimer demandent « cette occurrence » ou « toutes ».
 */
export function BlockEditor({
  target,
  data,
  tiles,
  sky,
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
  /** Ciel d'Aujourd'hui à cet instant, pour le bandeau du haut */
  sky: SkyState | null;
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
  /** Tuile dont on choisit le préréglage (page « Pratique », 2ᵉ niveau) */
  const [practiceTile, setPracticeTile] = useState<TileId>('meditation');
  const [ask, setAsk] = useState<'save' | 'delete' | null>(null);

  const key = target ? (target.mode === 'new' ? `new|${target.day}|${JSON.stringify(target.prefill ?? {})}` : `edit|${target.slot.id}|${target.timed ? 1 : 0}`) : null;
  useOnChange(key, () => {
    if (!target) return;
    const first = initialDraft(target, data);
    setD(first);
    setStart(first);
    setReminderSet(target.mode === 'edit');
    setPage('main');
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
  const linkLabel = practice ? practiceLabel(tiles, practice) : habit ? habit.name : 'Aucune';
  // « Enregistrer » : gris tant que rien n'a changé. Une tâche sans heure ouverte pour lui en donner une a déjà changé.
  const saved = target.mode === 'edit' && target.timed && target.slot.untimed ? { ...start, untimed: true } : start;
  const canSave = ok && (isNew || draftChanged(saved, d));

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
    if (!canSave) return;
    // Occurrence d'un bloc répété, à la même date : demander « cette occurrence » ou « toutes ».
    if (rule && !moved && ask !== 'save') return setAsk('save');
    onSave(finalDraft(), 'one');
  };
  const saveScope = (scope: EditScope) => {
    setAsk(null);
    onSave(finalDraft(), scope);
  };

  const back = () => setPage(page === 'practiceTile' ? 'link' : 'main');
  const pickPractice = (v: string, tile: TileId) => {
    // Sans titre, le bloc prend le nom de la tuile (« Méditation »).
    set({ practice: v, ...(!d.title.trim() ? { title: TILE_NAMES[tile] } : {}) });
    setPage('main');
  };
  /** Une habitude ou une pratique, jamais les deux (lot 18). */
  const pickHabit = (habitId: string | null) => {
    set({ habitId, practice: null });
    setPage('main');
  };
  const title = page === 'main' ? (isNew ? 'Nouveau' : 'Modifier') : PAGE_TITLES[page];
  const cancel = (
    <Pressable onPress={onClose} hitSlop={14} accessibilityRole="button" accessibilityLabel="Annuler et fermer la fiche">
      <Text style={styles.cancel}>Annuler</Text>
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
        <View>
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
        </View>
        {d.repeat === 'custom' ? (
          <>
            <Row>
              {DAY_CHIPS.map(([wd, l, full]) => (
                <Chip
                  key={wd}
                  label={l}
                  accessibilityLabel={full}
                  selected={d.days.includes(wd)}
                  style={{ ...styles.flex, ...(d.days.includes(wd) ? { borderColor: c.text, backgroundColor: c.backgroundSelected } : {}) }}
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
        <View>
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
        </View>
        <Muted>Notification sur le téléphone (et la montre) avant le début du bloc.</Muted>
      </>
    );
  } else if (page === 'category') {
    body = (
      <View>
        <Option label="Aucune" a11y="Catégorie : Aucune" selected={d.categoryId === null} onPress={() => (set({ categoryId: null }), back())} />
        {categories.map((cat) => (
          <Option key={cat.id} label={cat.name} a11y={`Catégorie : ${cat.name}`} dot={cat.color} selected={d.categoryId === cat.id} onPress={() => (set({ categoryId: cat.id }), back())} />
        ))}
      </View>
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
        <View>
          <Option label={FREE_SESSION} a11y="Séance libre" sub="Sans modèle : touche les exercices à faire" selected={isFreeSession(program)} onPress={pickFree} />
        </View>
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
            <View>{planModels.map(option)}</View>
          </View>
        ) : null}
        {ch.others.length ? (
          <View style={styles.modelGroup}>
            <Text style={[styles.kicker, { color: c.textSecondary }]}>{ch.plan ? 'AUTRES MODÈLES' : 'MODÈLES'}</Text>
            <View>{ch.others.map(option)}</View>
          </View>
        ) : null}
        {planModels.length || ch.others.length ? null : <Muted>Aucun modèle de séance pour l’instant : crée-le dans Séances › Modèles, puis choisis-le ici.</Muted>}
      </>
    );
  } else if (page === 'kind') {
    body = (
      <View>
        {BLOCK_KINDS.map((k) => (
          <Option key={k} label={KIND_LABELS[k]} a11y={`Type : ${KIND_LABELS[k]}`} selected={d.kind === k} onPress={() => (pickKind(k), back())} />
        ))}
      </View>
    );
  } else if (page === 'link') {
    // Lot 18 : pour une tâche, mêmes pratiques que l'appui long des tuiles Séances — une tuile, puis l'un de ses préréglages.
    body = (
      <>
        <Option label="Aucune" a11y="Habitude ou pratique : Aucune" selected={!practice && !habit} onPress={() => pickHabit(null)} />
        {d.kind === 'tache' ? (
          <View>
            <Text style={[styles.section, { color: c.text }]}>Pratique</Text>
            <Muted>Se lance depuis Aujourd’hui ; à la fin, le bloc est coché avec l’habitude de la tuile.</Muted>
            {TILE_IDS.map((t) => (
              <SettingRow
                key={t}
                label={TILE_NAMES[t]}
                empty={!practice?.startsWith(`${t}:`)}
                value={practice?.startsWith(`${t}:`) ? practiceLabel(tiles, practice).split(' · ').slice(1).join(' · ') : undefined}
                a11y={`Pratique : ${TILE_NAMES[t]}`}
                onPress={() => {
                  setPracticeTile(t);
                  setPage('practiceTile');
                }}
              />
            ))}
          </View>
        ) : null}
        <View>
          <Text style={[styles.section, { color: c.text }]}>Habitude</Text>
          <Muted>{habits.length ? 'Cocher le bloc coche l’habitude.' : 'Aucune habitude. Crée-la avec le « + » du journal du soir.'}</Muted>
          {habits.map((h) => (
            <Option key={h.id} label={h.name} a11y={`Habitude : ${h.name}`} selected={!practice && d.habitId === h.id} onPress={() => pickHabit(h.id)} />
          ))}
        </View>
      </>
    );
  } else if (page === 'practiceTile') {
    const t = tiles[practiceTile];
    body = (
      <>
        <Muted>{TILE_NAMES[practiceTile]}</Muted>
        <View>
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
        </View>
      </>
    );
  } else {
    /** Séance avec modèle : son titre vient du modèle, il ne se modifie pas ici. */
    const fromModel = seance && !!d.programId;
    const titleStyle = [styles.title, d.title.length > 24 && styles.titleLong, { color: c.text }];
    body = (
      <View>
        {/* Type : trois choix en haut à la création, une ligne ensuite */}
        {isNew ? (
          <View style={styles.tiles}>
            {BLOCK_KINDS.map((k) => {
              const on = d.kind === k;
              const color = on ? c.text : c.textSecondary;
              return (
                <Pressable
                  key={k}
                  onPress={() => pickKind(k)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  aria-selected={on}
                  accessibilityLabel={`Type : ${KIND_LABELS[k]}`}
                  style={({ pressed }) => [styles.tile, pressed && { opacity: 0.6 }]}>
                  <LineIcon name={KIND_ICONS[k]} size={22} color={color} />
                  <Text style={[styles.tileLabel, { color }, on && styles.tileOn]}>{KIND_LABELS[k]}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {fromModel ? (
          <Text style={titleStyle} numberOfLines={1}>
            {d.title}
          </Text>
        ) : (
          <TextInput
            value={d.title}
            onChangeText={(t) => set({ title: t })}
            placeholder={seance ? 'Titre de la séance' : 'Ajouter un titre'}
            placeholderTextColor={c.textSecondary}
            accessibilityLabel="Titre du bloc"
            autoFocus={isNew && !d.title && !seance}
            maxLength={80}
            returnKeyType="done"
            style={[titleStyle, styles.titleInput, { borderBottomColor: c.faint }]}
          />
        )}
        {seance ? <Muted style={styles.hint}>Titre, durée et catégorie viennent du modèle. Les séries se notent pendant la séance.</Muted> : null}
        {/* Une séance n'a de description que si elle en avait déjà une. */}
        {!seance || start.note || d.note ? (
          <NoteField value={d.note} onChange={(note) => set({ note })} placeholder={d.kind === 'rdv' ? 'Ajouter un lieu ou une description' : 'Ajouter une description'} />
        ) : null}

        {seance ? (
          <SettingRow
            icon="haltere"
            label="Modèle"
            value={program ? program.name : 'Aucun'}
            sub={program ? [modelSummary(data, program.id), category?.name].filter(Boolean).join(' · ') : undefined}
            empty={!program}
            a11y={`Modèle : ${program ? program.name : 'aucun'}`}
            onPress={() => {
              setDeloadView(!!program && isDeload(program.name));
              setPage('model');
            }}
          />
        ) : null}
        <SettingRow icon="calendrier" label={whenDay(d.date)} value={d.untimed ? 'Sans heure' : `${d.start} → ${d.end}`} a11y={`Quand : ${whenLabel(d)}`} onPress={() => setPage('quand')} />
        {!timesOk ? <Text style={{ color: c.miss, fontSize: 13 }}>La fin doit être après le début.</Text> : null}
        <SettingRow icon="refaire" label="Répétition" value={repeatLabel} empty={!repeated} onPress={() => setPage('repeat')} />
        {!d.untimed ? <SettingRow icon="chrono" label="Rappel" value={reminderRowLabel(d.reminderMin)} empty={d.reminderMin === null} onPress={() => setPage('reminder')} /> : null}
        {!seance ? <SettingRow icon="dossier" label="Catégorie" value={category ? category.name : 'Aucune'} dot={category?.color} empty={!category} onPress={() => setPage('category')} /> : null}
        <SettingRow icon="habitudes" label="Habitude ou pratique" value={linkLabel} empty={linkLabel === 'Aucune'} onPress={() => setPage('link')} />
        {repeated ? (
          <Pressable
            onPress={() => set({ work: !d.work })}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: d.work }}
            aria-checked={d.work}
            accessibilityLabel="Lié au travail"
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
            <LineIcon name="mallette" size={22} color={d.work ? c.text : c.textSecondary} />
            <View style={styles.rowLeft}>
              <Text style={[styles.rowLabel, { color: d.work ? c.text : c.textSecondary }]}>Lié au travail</Text>
              <Text style={[styles.rowSub, { color: c.textSecondary }]}>En pause les jours off et en vacances.</Text>
            </View>
            <Text style={[styles.rowValueText, { color: d.work ? c.text : c.textSecondary }]}>{d.work ? 'Oui' : 'Non'}</Text>
          </Pressable>
        ) : null}
        {!isNew ? <SettingRow icon="liste" label="Type" value={KIND_LABELS[d.kind]} onPress={() => setPage('kind')} /> : null}

        {/* Actions */}
        {ask === 'save' ? (
          <View style={[styles.ask, styles.actions, { borderColor: c.accent }]}>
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
            disabled={!canSave}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSave }}
            accessibilityLabel={isNew ? 'Enregistrer' : 'Enregistrer les modifications'}
            // Désactivé : fond gris et texte clair, pas de transparence (sur Android, « texte à contraste élevé » détoure un texte sombre sur fond sombre).
            style={({ pressed }) => [styles.submit, styles.actions, { backgroundColor: canSave ? c.accent : c.backgroundSelected }, pressed && { opacity: 0.7 }]}>
            <Text style={[styles.submitText, { color: canSave ? c.onAccent : c.textSecondary }]}>Enregistrer</Text>
          </Pressable>
        )}

        {editing ? (
          ask === 'delete' ? (
            <View style={[styles.ask, styles.askDelete, { borderColor: c.warn }]}>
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
            <Row style={styles.foot}>
              {([['Dupliquer', c.textSecondary, onDuplicate], ['Supprimer', c.miss, () => setAsk('delete')]] as const).map(([label, color, onPress]) => (
                <Pressable key={label} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [styles.footBtn, pressed && { opacity: 0.6 }]}>
                  <Text style={[styles.footText, { color }]}>{label}</Text>
                </Pressable>
              ))}
            </Row>
          )
        ) : null}
      </View>
    );
  }

  return (
    <Sheet visible onClose={onClose} dirty={draftChanged(start, d)} title={title} light black band={page === 'main' && sky ? <SkyBand state={sky} /> : undefined} onBack={page === 'main' ? undefined : back} right={page === 'main' ? cancel : undefined}>
      {body}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  cancel: { fontSize: 14, color: '#D5D1C7' },
  tiles: { flexDirection: 'row', marginBottom: Spacing.two },
  tile: { flex: 1, minHeight: 58, alignItems: 'center', justifyContent: 'center', gap: 4 },
  tileLabel: { fontSize: 13 },
  tileOn: { fontWeight: '600' },
  title: { fontFamily: Display.regular, fontSize: 27, lineHeight: 34, paddingVertical: 4 },
  titleLong: { fontSize: 21 },
  titleInput: { height: 46, lineHeight: undefined, borderBottomWidth: 1, paddingHorizontal: 0, textAlignVertical: 'center' },
  hint: { paddingVertical: 6 },
  note: { minHeight: NOTE_MIN, maxHeight: NOTE_MAX, fontSize: 15, lineHeight: 21, paddingHorizontal: 0, paddingVertical: 11, textAlignVertical: 'top' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 48, paddingVertical: 5 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowLabel: { fontSize: 16, lineHeight: 21 },
  rowValue: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1, maxWidth: '62%' },
  rowValueText: { fontFamily: Display.regular, fontSize: 15, flexShrink: 1, textAlign: 'right' },
  section: { fontSize: 16, fontWeight: '500', paddingBottom: 2 },
  actions: { marginTop: Spacing.three },
  askDelete: { marginTop: Spacing.two },
  submit: { minHeight: 52, borderRadius: Radius.control, alignItems: 'center', justifyContent: 'center' },
  foot: { justifyContent: 'space-between', marginTop: Spacing.one },
  footBtn: { minHeight: 48, justifyContent: 'center' },
  footText: { fontSize: 15 },
  kicker: { fontSize: 11, letterSpacing: 0.7 },
  rowLeft: { flex: 1, minWidth: 0, gap: 1 },
  rowSub: { fontSize: 12, lineHeight: 16 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  modelGroup: { gap: Spacing.two },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: 32 },
  segment: { flexDirection: 'row', borderWidth: 1, borderRadius: 10, padding: 2 },
  segmentBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  segmentText: { fontSize: 13 },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44 },
  dateBtn: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  dateChevron: { fontSize: 24, lineHeight: 28 },
  date: { flex: 1, textAlign: 'center', fontFamily: Display.medium, fontSize: 17 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: Spacing.two },
  toggleLabel: { fontSize: 15 },
  track: { width: 48, height: 28, borderRadius: 14, borderWidth: 1, padding: 3, justifyContent: 'center' },
  knob: { width: 20, height: 20, borderRadius: 10 },
  ask: { borderWidth: 1, borderRadius: Radius.control, padding: 12, gap: Spacing.two },
  askTitle: { fontSize: 15, fontWeight: '600' },
  submitText: { fontSize: 16, fontFamily: Display.medium },
});
