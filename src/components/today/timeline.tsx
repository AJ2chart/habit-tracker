import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Display, Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { blockDetail, carriedLabel, categoryOf, nowIndex, slotNote, type Data, type FlowItem, type Slot } from "@/logic";

/** Ce qu'on fait d'un bloc retiré : seulement ce jour-là, ou toute la répétition à partir de ce jour. */
export type RemoveMode = "today" | "stop";

type RowActions = {
  data: Data;
  onToggle: (s: Slot) => void;
  onOpen: (s: Slot) => void;
  onRemove: (s: Slot, mode: RemoveMode) => void;
};


/**
 * Ligne de la frise avec ses actions à l'appui long (lot 7, à la place du glisser) : la ligne est « soulevée »
 * (contour jaune, légère ombre) et ses actions s'affichent dessous : « Planifier » pour un bloc sans heure,
 * « Juste aujourd'hui » et « Ne plus répéter » pour un bloc répété, « Retirer » pour un bloc ponctuel, « Annuler ».
 */
export function LongPressRow({
  slot,
  open,
  onClose,
  onRemove,
  onPlan,
  children,
}: {
  slot: Slot;
  /** Menu ouvert sur cette ligne */
  open: boolean;
  onClose: () => void;
  onRemove: RowActions["onRemove"];
  /** Bloc sans heure : « Planifier » (lui donner une heure) */
  onPlan?: (s: Slot) => void;
  children: ReactNode;
}) {
  const c = useTheme();
  const act = (fn: () => void) => () => {
    onClose();
    fn();
  };
  /** `filled` : bouton jaune plein ; sinon contour jaune (« Ne plus répéter », l'action la plus forte, se distingue). */
  const action = (label: string, onPress: () => void, filled: boolean) => (
    <Pressable
      key={label}
      onPress={act(onPress)}
      accessibilityRole="button"
      accessibilityLabel={`${label} : ${slot.title}`}
      style={({ pressed }) => [
        styles.action,
        filled ? { backgroundColor: c.accent } : { backgroundColor: c.backgroundElement, borderWidth: 1, borderColor: c.accent },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Text style={[styles.actionText, { color: filled ? c.onAccent : c.accent }]}>{label}</Text>
    </Pressable>
  );
  return (
    <View>
      {/* Ligne soulevée : contour jaune et légère ombre (bordure transparente sinon : rien ne bouge). */}
      <View
        style={[
          styles.lift,
          open
            ? { borderColor: c.accent, backgroundColor: c.backgroundElement, boxShadow: `0 4px 14px rgba(0,0,0,0.45), 0 0 8px ${c.accent}55` }
            : { borderColor: "transparent" },
        ]}
      >
        {children}
      </View>
      {open ? (
        <View style={[styles.actions, slot.untimed && { paddingLeft: 32 }]}>
          {onPlan ? action("Planifier", () => onPlan(slot), true) : null}
          {slot.ruleId
            ? [action("Juste aujourd’hui", () => onRemove(slot, "today"), !onPlan), action("Ne plus répéter", () => onRemove(slot, "stop"), false)]
            : action("Retirer", () => onRemove(slot, "today"), !onPlan)}
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={`Annuler : ${slot.title}`}
            style={({ pressed }) => [styles.action, styles.cancel, { borderColor: c.line }, pressed && { opacity: 0.7 }]}
          >
            <Text style={[styles.actionText, { color: c.textSecondary }]}>Annuler</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

/** Détail d'un bloc sous son titre (description de sa répétition comprise ; l'habitude a sa propre marque). */
const detailOf = (data: Data, s: Slot) => blockDetail({ ...s, note: slotNote(data, s) });

/** Marque discrète « habitude » d'un bloc ou d'une ligne liée à une habitude. */
export function HabitBadge() {
  const c = useTheme();
  return (
    <View style={[styles.badge, { borderColor: c.faint }]} accessibilityLabel="habitude">
      <Text style={[styles.badgeText, { color: c.textSecondary }]}>habitude</Text>
    </View>
  );
}

/** Pastille de couleur de la catégorie, devant le titre. */
export function CategoryDot({ data, slot }: { data: Data; slot: Slot }) {
  const cat = categoryOf(data, slot.categoryId);
  return cat ? <View style={[styles.catDot, { backgroundColor: cat.color }]} accessibilityLabel={`Catégorie ${cat.name}`} /> : null;
}

/** Ligne fixe de la frise (check-in du matin, journal du soir) : un toucher la déplie. */
export interface FixedRow {
  title: string;
  /** Résumé sous le titre (« nuit 7 h 30 · bien », « À écrire ») */
  detail: string;
  done: boolean;
  /** Mise en avant (journal du soir à écrire après 21:00) */
  current?: boolean;
  open: boolean;
  onToggle: () => void;
  /** Contenu déplié */
  body: ReactNode;
  /** Formulaire (saisie du matin, journal du soir) : toute la largeur, sinon ses choix seraient coupés au petit écran */
  wide?: boolean;
}

/** Point de la frise : creux à venir, jaune lumineux en cours, gris avec ✓ une fois fait. */
function Dot({ done, current }: { done: boolean; current: boolean }) {
  const c = useTheme();
  if (done)
    return (
      <View style={[styles.doneDot, { backgroundColor: c.backgroundSelected, borderColor: c.textSecondary }]}>
        <Text style={[styles.doneMark, { color: c.textSecondary }]}>✓</Text>
      </View>
    );
  return (
    <View
      style={[
        styles.dot,
        current ? { backgroundColor: c.accent, borderColor: c.accent, boxShadow: `0 0 10px ${c.accent}` } : { backgroundColor: c.background, borderColor: c.faint },
      ]}
    />
  );
}

/**
 * Frise de toute la journée : check-in au réveil, blocs à heure fixe, journal du soir à 21:00.
 * Les blocs faits sont grisés avec un ✓ ; un bloc se coche sur son point et s'ouvre sur son titre.
 */
export function Timeline({
  items,
  untimed = [],
  onPlan,
  onAddUntimed,
  currentId,
  checkIn,
  evening,
  onJournalLayout,
  now,
  onNowLayout,
  ...a
}: RowActions & {
  items: FlowItem[];
  /** Blocs sans heure du jour (tâches, séances importées) : section « Sans horaire » en tête de la frise */
  untimed?: Slot[];
  /** Appui long sur un bloc sans heure → « Planifier » : lui donner une heure (le même bloc descend dans la frise) */
  onPlan?: (s: Slot) => void;
  /** Ligne « + » d'ajout rapide en bas de « Sans horaire » (lot 10) : titre seul, sans heure ni catégorie */
  onAddUntimed?: (title: string) => void;
  currentId: string | null;
  checkIn?: FixedRow;
  evening?: FixedRow;
  /** Position de la ligne du journal dans la frise, pour y défiler (« Écrire maintenant ») */
  onJournalLayout?: (y: number) => void;
  /** Heure actuelle "HH:MM" (aujourd'hui seulement) : ligne « maintenant » jaune à sa place */
  now?: string;
  /** Position de la ligne « maintenant », pour y défiler à l'ouverture */
  onNowLayout?: (y: number) => void;
}) {
  const c = useTheme();
  /** Ligne dont le menu d'appui long est ouvert (une seule à la fois, sans horaire comprise) */
  const [menu, setMenu] = useState<string | null>(null);
  const nowAt = now ? nowIndex(items, now) : -1;
  const nowLine = (
    <View key="now" style={styles.nowRow} onLayout={onNowLayout ? (e) => onNowLayout(e.nativeEvent.layout.y) : undefined} accessibilityLabel={`Maintenant, ${now}`}>
      <Text style={[styles.nowTime, { color: c.accent }]}>{now}</Text>
      <View style={[styles.nowDot, { backgroundColor: c.accent, boxShadow: `0 0 8px ${c.accent}` }]} />
      <View style={[styles.nowLine, { backgroundColor: c.accent }]} />
    </View>
  );
  const rail = (i: number, done: boolean, current: boolean, onPress: (() => void) | undefined, label: string, checked: boolean | undefined) => {
    const line = <View style={[styles.line, { backgroundColor: c.line }, i === 0 && styles.lineFirst, i === items.length - 1 && styles.lineLast]} />;
    if (!onPress)
      return (
        <View style={styles.rail} accessibilityLabel={label || undefined}>
          {line}
          <Dot done={done} current={current} />
        </View>
      );
    return (
      <Pressable onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked }} aria-checked={checked} accessibilityLabel={label} style={styles.rail}>
        {line}
        <Dot done={done} current={current} />
      </Pressable>
    );
  };
  const timeText = (t: string, done: boolean, current: boolean) => (
    <Text style={[styles.time, { color: current ? c.accent : done ? c.textSecondary : c.text }]}>{t}</Text>
  );

  return (
    <View>
      {untimed.length || onAddUntimed ? <UntimedSection slots={untimed} onPlan={onPlan} onAdd={onAddUntimed} menu={menu} setMenu={setMenu} {...a} /> : null}
      {items.map((item, i) => {
        const row = renderItem(item, i);
        return i === nowAt ? [nowLine, row] : row;
      })}
      {nowAt === items.length ? nowLine : null}
    </View>
  );

  function renderItem(item: FlowItem, i: number) {
        if (item.kind !== 'slot') {
          const f = item.kind === 'checkin' ? checkIn : evening;
          if (!f) return null;
          const current = !!f.current && !f.done;
          return (
            <View key={item.kind} onLayout={item.kind === 'journal' && onJournalLayout ? (e) => onJournalLayout(e.nativeEvent.layout.y) : undefined}>
              <View style={styles.row}>
                {timeText(item.time, f.done, current)}
                {rail(i, f.done, current, undefined, f.done ? `${f.title} fait` : '', undefined)}
                <Pressable
                  style={styles.main}
                  onPress={f.onToggle}
                  accessibilityRole="button"
                  aria-expanded={f.open}
                  accessibilityState={{ expanded: f.open }}
                  accessibilityLabel={`${f.title} : ${f.detail}`}>
                  <View style={styles.titleRow}>
                    <Text numberOfLines={1} style={[styles.title, styles.flex, { color: f.done ? c.textSecondary : c.text }]}>
                      {/* Lot 12 : pas de ✓ après le titre, le rond coché de la frise suffit. */}
                      {f.title}
                    </Text>
                    <Text style={[styles.chevron, { color: c.textSecondary }]}>{f.open ? '⌃' : '⌄'}</Text>
                  </View>
                  <Text numberOfLines={1} style={[styles.detail, { color: current ? c.accent : c.textSecondary }]}>
                    {f.detail}
                  </Text>
                </Pressable>
              </View>
              {/* Lot 11 : un résumé déplié reste dans la colonne des titres (la ligne des heures continue) ; un formulaire prend toute la largeur. */}
              {f.open && f.wide ? <View style={styles.body}>{f.body}</View> : null}
              {f.open && !f.wide ? (
                <View style={styles.bodyRow}>
                  <View style={styles.time} />
                  <View style={styles.rail}>{i < items.length - 1 ? <View style={[styles.line, { backgroundColor: c.line }]} /> : null}</View>
                  <View style={[styles.body, styles.flex]}>{f.body}</View>
                </View>
              ) : null}
            </View>
          );
        }
        const s = item.slot;
        const current = s.id === currentId;
        const detail = detailOf(a.data, s);
        return (
          <LongPressRow key={s.id} slot={s} open={menu === s.id} onClose={() => setMenu(null)} onRemove={a.onRemove}>
            <View style={styles.row}>
              {timeText(s.start, s.done, current)}
              {rail(i, s.done, current, () => a.onToggle(s), `Marquer ${s.title} comme fait`, s.done)}
              <Pressable style={styles.main} onPress={() => a.onOpen(s)} onLongPress={() => setMenu(s.id)} accessibilityHint="Appui long : retirer" accessibilityRole="button" accessibilityLabel={`${s.title}, ${s.start} à ${s.end}. Ouvrir`}>
                <View style={styles.titleRow}>
                  <CategoryDot data={a.data} slot={s} />
                  <Text numberOfLines={2} style={[styles.title, styles.flex, { color: s.done ? c.textSecondary : c.text }]}>
                    {s.title}
                  </Text>
                  {s.habitId ? <HabitBadge /> : null}
                </View>
                {detail ? (
                  <Text numberOfLines={1} style={[styles.detail, { color: current ? c.accent : c.textSecondary }]}>
                    {detail}
                  </Text>
                ) : null}
              </Pressable>
            </View>
          </LongPressRow>
        );
  }
}

/** Case fine d'une tâche sans heure ; une fois cochée, elle s'efface (gris, sans jaune) comme la tâche. */
function Check({ on }: { on: boolean }) {
  const c = useTheme();
  return (
    <View style={[styles.check, { borderColor: on ? c.faint : c.textSecondary }]}>
      {on ? <Text style={[styles.checkMark, { color: c.textSecondary }]}>✓</Text> : null}
    </View>
  );
}

/**
 * « Sans horaire », en tête de la frise : tâches et blocs sans heure (séance importée sans heure comprise),
 * ce qui reste à faire d'abord. Case carrée à cocher, toucher le titre ouvre le bloc, appui long → « Planifier »
 * (le bloc reçoit une heure et descend dans la frise : pas de doublon), ou « Retirer ».
 * En bas, la ligne « + » discrète ajoute une tâche sans heure en un geste (lot 10). Pas de titre de section
 * (jugé inutile par l'utilisateur) : les tâches sans heure sont simplement en tête de la frise, sans heure.
 * Sans tâche sans heure, il ne reste que la ligne « + », sans trait de séparation.
 */
function UntimedSection({
  slots,
  onPlan,
  onAdd,
  menu,
  setMenu,
  ...a
}: RowActions & { slots: Slot[]; onPlan?: (s: Slot) => void; onAdd?: (title: string) => void; menu: string | null; setMenu: (id: string | null) => void }) {
  const c = useTheme();
  const sorted = [...slots.filter((s) => !s.done), ...slots.filter((s) => s.done)];
  return (
    <View style={styles.untimed}>
      {sorted.map((s) => {
        const detail = [carriedLabel(s.carried), detailOf(a.data, s)].filter(Boolean).join(" · ");
        return (
          <View key={s.id}>
            <LongPressRow slot={s} open={menu === s.id} onClose={() => setMenu(null)} onRemove={a.onRemove} onPlan={onPlan}>
              <View style={styles.untimedRow}>
                <Pressable
                  onPress={() => a.onToggle(s)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: s.done }}
                  aria-checked={s.done}
                  accessibilityLabel={`Marquer ${s.title} comme fait`}
                  hitSlop={6}
                  style={styles.untimedCheck}>
                  <Check on={s.done} />
                </Pressable>
                <Pressable
                  style={[styles.main, styles.untimedMain]}
                  onPress={() => a.onOpen(s)}
                  onLongPress={() => setMenu(s.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.title}, sans horaire. Ouvrir`}
                  accessibilityHint="Appui long : planifier à une heure ou retirer">
                  <View style={styles.titleRow}>
                    <CategoryDot data={a.data} slot={s} />
                    <Text numberOfLines={2} style={[styles.title, styles.flex, { color: s.done ? c.textSecondary : c.text, textDecorationLine: s.done ? "line-through" : "none" }]}>
                      {s.title}
                    </Text>
                    {s.habitId ? <HabitBadge /> : null}
                  </View>
                  {detail ? (
                    <Text numberOfLines={1} style={[styles.detail, { color: c.textSecondary }]}>
                      {detail}
                    </Text>
                  ) : null}
                </Pressable>
              </View>
            </LongPressRow>
          </View>
        );
      })}
      {onAdd ? <QuickAdd onAdd={onAdd} /> : null}
      <View style={[styles.sectionLine, { backgroundColor: c.line }]} />
    </View>
  );
}

/**
 * Ligne « + » discrète en tête de la frise, alignée sur les titres des blocs : « + Tâche » en petit
 * et en gris. La toucher ouvre le champ ; on valide par Entrée ou « + », comme une note, et le clavier reste
 * ouvert pour enchaîner. Le champ se referme quand on le quitte vide.
 */
function QuickAdd({ onAdd }: { onAdd: (title: string) => void }) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const ok = !!draft.trim();
  const add = () => {
    const t = draft.trim();
    if (!t) return;
    onAdd(t);
    setDraft("");
  };
  if (!open)
    return (
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="Ajouter une tâche sans heure" style={styles.quickRow}>
        {/* Lot 12 : « + » dans la colonne des cases, « Tâche » dans celle des titres : aligné avec ou sans tâches. */}
        <Text style={[styles.quickPlus, { color: c.textSecondary }]}>+</Text>
        <Text style={[styles.quickLabel, { color: c.textSecondary }]}>Tâche</Text>
      </Pressable>
    );
  return (
    <View style={[styles.quickRow, { paddingLeft: 32, gap: 8 }]}>
      <TextInput
        autoFocus
        value={draft}
        onChangeText={setDraft}
        onSubmitEditing={add}
        onBlur={() => {
          if (!draft.trim()) setOpen(false);
        }}
        submitBehavior="submit"
        // La version web ne connaît que l’ancien nom : sans lui, Entrée ferait perdre le curseur.
        {...({ blurOnSubmit: false } as object)}
        returnKeyType="done"
        placeholder="Tâche"
        placeholderTextColor={c.textSecondary}
        accessibilityLabel="Nouvelle tâche sans horaire"
        style={[styles.quickInput, { color: c.text, borderBottomColor: c.line }]}
      />
      {ok ? (
        <Pressable
          onPress={add}
          accessibilityRole="button"
          accessibilityLabel="Ajouter la tâche sans horaire"
          style={({ pressed }) => [styles.quickBtn, { backgroundColor: c.accent }, pressed && { opacity: 0.7 }]}>
          <Text style={[styles.quickBtnText, { color: c.onAccent }]}>+</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  untimed: { marginBottom: Spacing.one },
  // Tâches sans heure (lot 11) : liste compacte au bord gauche, comme les habitudes ; trait pleine largeur avant la frise.
  sectionLine: { height: StyleSheet.hairlineWidth, marginTop: Spacing.one },
  untimedRow: { flexDirection: "row", alignItems: "stretch", minHeight: 44 },
  untimedCheck: { width: 32, justifyContent: "center" },
  untimedMain: { paddingVertical: 6 },
  bodyRow: { flexDirection: "row", alignItems: "stretch" },
  row: { flexDirection: "row", alignItems: "stretch", minHeight: 60 },
  time: {
    width: 46,
    paddingTop: 12,
    fontFamily: Display.medium,
    fontSize: 14,
    fontVariant: ["tabular-nums"],
  },
  rail: { width: 44, alignItems: "center" },
  line: { position: "absolute", top: 0, bottom: 0, width: 1 },
  lineFirst: { top: 18 },
  lineLast: { bottom: undefined, height: 18 },
  flex: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  chevron: { fontSize: 14, width: 16, textAlign: "center" },
  body: { paddingTop: 4, paddingBottom: 12, gap: 10 },
  doneDot: {
    marginTop: 11,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  doneMark: { fontSize: 10, lineHeight: 12, fontWeight: "700" },
  dot: {
    marginTop: 13,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 1.5,
  },
  main: { flex: 1, paddingVertical: 9, gap: 2, justifyContent: "center" },
  title: { fontSize: 16, fontWeight: "500" },
  detail: { fontSize: 13 },
  check: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  checkMark: { fontSize: 12, fontWeight: "700" },
  // Aligné sur les titres des tâches (case de 32).
  quickRow: { flexDirection: "row", alignItems: "center", minHeight: 40 },
  quickPlus: { width: 32, paddingLeft: 4, fontSize: 18 },
  quickLabel: { fontSize: 14 },
  quickInput: { flex: 1, minWidth: 0, fontSize: 15, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  quickBtn: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  quickBtnText: { fontSize: 20, fontWeight: "700" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingLeft: 90, paddingTop: 6, paddingBottom: Spacing.two },
  cancel: { borderWidth: 1 },
  lift: { borderWidth: 1, borderRadius: 12 },
  action: {
    minHeight: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  actionText: { fontSize: 13, fontWeight: "600", textAlign: "center" },
  badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 },
  badgeText: { fontSize: 10, fontWeight: "600", letterSpacing: 0.4 },
  catDot: { width: 8, height: 8, borderRadius: 4 },
  nowRow: { flexDirection: "row", alignItems: "center", height: 22 },
  nowTime: { width: 46, fontFamily: Display.semibold, fontSize: 12, fontVariant: ["tabular-nums"] },
  nowDot: { width: 10, height: 10, borderRadius: 5, marginLeft: 17, marginRight: -2 },
  nowLine: { flex: 1, height: 2, borderRadius: 1 },
});
