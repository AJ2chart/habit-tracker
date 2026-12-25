// Widgets Android (lot 6) : la copie que l'appli dépose pour les widgets « Aube · Journée » et « Aube · Semaine ».
// Le widget ne lit jamais la base chiffrée : il n'a que cette copie, limitée aux blocs des 7 prochains jours
// (heure, titre, couleur de catégorie, fait ou non, temps et icône), à la charge de Volt de chaque jour, aux bornes
// Matin / Journée / Soir et aux habitudes du jour (nom, icône, cochée ou non ; décision du 16 déc. 2026, lot 19d).
// Jamais de journal, d'humeur, de sommeil ni de texte de note.
import { addDays, fromKey, toKey } from "./dates";
import { momentOf, nameIcon, slotIcon, workBounds, type ActivityIcon, type MomentKey } from "./moments";
import { categoryOf, todoItems } from "./planning";
import { plannedOccurrences, sortSlots } from "./recurring";
import type { Data, DayKey, Slot } from "./types";

/** Nombre de jours copiés (aujourd'hui compris) : la Semaine du widget en montre autant. */
export const WIDGET_DAYS = 7;
/** Longueur maximale d'un titre dans la copie (le widget n'en montre qu'une ligne). */
export const WIDGET_TITLE_MAX = 80;
/** Longueur maximale d'un nom d'habitude dans la copie (le widget n'en montre que l'icône ou l'initiale). */
export const WIDGET_HABIT_MAX = 40;
/** Version du format de la copie, lue par le module natif (`modules/aube-widgets`). */
export const WIDGET_FORMAT = 1;

/**
 * Charge de Volt pendant la journée : part des blocs du jour (hors blocs retirés) et des habitudes faits.
 * Sans rien à faire : 100 % si la routine du matin est faite (`routineDone`), sinon 0 %.
 * Même formule pour la carte Volt de l'appli et pour le widget.
 */
export function voltCharge(slots: Pick<Slot, "done" | "skipped">[], habitsDone: number, habitsTotal: number, routineDone = false): number {
  const blocks = slots.filter((s) => !s.skipped);
  const hTotal = Math.max(0, habitsTotal);
  const hDone = Math.min(hTotal, Math.max(0, habitsDone));
  const total = blocks.length + hTotal;
  if (!total) return routineDone ? 100 : 0;
  return Math.round((100 * (blocks.filter((s) => s.done).length + hDone)) / total);
}

/**
 * Blocs d'un jour, tels que le planning les montrera : ceux déjà enregistrés (sauf retirés « juste
 * aujourd'hui ») et ceux des répétitions pas encore créés pour ce jour (jour off et retraits pris en compte).
 * Rangés comme le planning : sans heure d'abord, puis par heure de début.
 */
export function dayBlocks(data: Data, day: DayKey): Slot[] {
  let n = 0;
  const saved = (data.slots[day] ?? []).filter((s) => !s.skipped && !s.routineStep);
  return sortSlots([...saved, ...plannedOccurrences(data, day, () => `prevu-${n++}`)]);
}

/** Un bloc dans la copie du widget. */
export interface WidgetBlock {
  /** Bloc enregistré : son identifiant ; bloc répété pas encore créé : sa règle. Sert à ouvrir le bloc dans l'appli. */
  key: string;
  /** "HH:MM", vides pour un bloc sans heure */
  start: string;
  end: string;
  untimed: boolean;
  title: string;
  /** Couleur de la catégorie ("#RRGGBB"), "" sans catégorie */
  color: string;
  done: boolean;
  /** Temps du bloc (comme sur Aujourd'hui), "" pour un bloc sans heure */
  moment: MomentKey | "";
  /** Icône au trait (table de `moments.ts`) */
  icon: ActivityIcon;
}

/** Une habitude du jour dans la copie du widget (rangée du bas du format étroit). */
export interface WidgetHabit {
  name: string;
  /** Icône déduite du nom, "" si aucune : le widget montre alors `initial` */
  icon: ActivityIcon | "";
  /** Première lettre du nom, en majuscule */
  initial: string;
  done: boolean;
}

export interface WidgetDay {
  day: DayKey;
  /** « Lun 8 » : jour de la semaine abrégé et numéro du jour */
  label: string;
  blocks: WidgetBlock[];
  /** Charge de Volt de ce jour (0 à 100) */
  charge: number;
  /** Bornes de la Journée (`workBounds`) : avant `morningEnd` → Matin, à partir de `eveningStart` → Soir */
  morningEnd: string;
  eveningStart: string;
  /** Habitudes du jour (non archivées, hors celles déjà planifiées en bloc ce jour), dans l'ordre de la liste */
  habits: WidgetHabit[];
}

export interface WidgetSnapshot {
  format: number;
  days: WidgetDay[];
}

const WEEKDAYS = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];

/** « Lun 8 », sans dépendre de la langue du téléphone. */
export const widgetDayLabel = (day: DayKey) => {
  const d = fromKey(day);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()}`;
};

/**
 * Copie pour les widgets : les `WIDGET_DAYS` jours à partir du jour de `now`. Pour chaque jour, ses blocs
 * (titre tel quel, coupé à `WIDGET_TITLE_MAX`) et la charge de Volt : blocs faits et habitudes cochées de ce jour
 * (une habitude ne peut être cochée qu'au jour même : les jours à venir partent de 0).
 */
export function widgetSnapshot(data: Data, now: Date): WidgetSnapshot {
  const today = toKey(now);
  const habits = data.habits.filter((h) => !h.archived);
  const days: WidgetDay[] = [];
  for (let i = 0; i < WIDGET_DAYS; i++) {
    const day = addDays(today, i);
    const slots = dayBlocks(data, day);
    const checked = data.checks[day] ?? [];
    const habitsDone = habits.filter((h) => checked.includes(h.id)).length;
    const bounds = workBounds(data, day);
    const dayHabits = todoItems(data, day).flatMap((i) => (i.kind === "habit" ? [i] : []));
    days.push({
      day,
      label: widgetDayLabel(day),
      charge: voltCharge(slots, habitsDone, habits.length),
      morningEnd: bounds.start,
      eveningStart: bounds.end,
      habits: habits.flatMap((h) => {
        const item = dayHabits.find((i) => i.habit.id === h.id);
        if (!item) return [];
        const name = h.name.replace(/\s+/g, " ").trim().slice(0, WIDGET_HABIT_MAX);
        return [{ name, icon: nameIcon(name) ?? "", initial: (name.charAt(0) || "?").toLocaleUpperCase("fr-FR"), done: item.done }];
      }),
      blocks: slots.map((s) => ({
        key: s.id.startsWith("prevu-") && s.ruleId ? s.ruleId : s.id,
        start: s.untimed ? "" : s.start,
        end: s.untimed ? "" : s.end,
        untimed: !!s.untimed,
        title: s.title.replace(/\s+/g, " ").trim().slice(0, WIDGET_TITLE_MAX),
        color: categoryOf(data, s.categoryId)?.color ?? "",
        done: s.done,
        moment: s.untimed ? "" : momentOf(s.start, bounds),
        icon: slotIcon(data, s),
      })),
    });
  }
  return { format: WIDGET_FORMAT, days };
}

/** Bloc ouvert depuis un widget (`?block=` avec `?day=`) : le bloc enregistré, ou l'occurrence créée de la règle. */
export const findWidgetBlock = (slots: Slot[], key: string): Slot | undefined =>
  slots.find((s) => s.id === key && !s.skipped) ?? slots.find((s) => s.ruleId === key && !s.skipped);
