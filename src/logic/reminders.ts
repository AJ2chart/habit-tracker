import { addDays } from './dates';
import { plannedOccurrences, sortSlots } from './recurring';
import { parseQuestions, serializeQuestions, DEFAULT_QUESTIONS, type MorningQuestion } from './questions';
import { CHECKIN_STEP, morningChecklist, parseRoutine, serializeRoutine, type RoutineStep } from './routine';
import type { Data, DayKey } from './types';

/** Ce qui compte comme une journée « remplie ». */
export type FillCriteria = 'mood' | 'mood_note' | 'mood_note_sleep';

export interface ReminderSettings {
  enabled: boolean;
  /** Heure du premier rappel, "HH:MM" */
  time: string;
  /** Relance toutes les N minutes (0 = pas de relance) */
  repeat: number;
  /** Dernière relance possible, "HH:MM" */
  until: string;
  criteria: FillCriteria;
}

export const DEFAULT_REMINDER: ReminderSettings = { enabled: false, time: '21:00', repeat: 0, until: '23:00', criteria: 'mood' };

export const CRITERIA_LABELS: Record<FillCriteria, string> = {
  mood: 'Humeur',
  mood_note: 'Humeur + note',
  mood_note_sleep: 'Humeur + note + nuit',
};

/** Lit les réglages enregistrés (table settings, clés reminder_*). */
export function parseReminderSettings(s: Record<string, string>): ReminderSettings {
  const time = /^\d{2}:\d{2}$/.test(s.reminder_time ?? '') ? s.reminder_time : DEFAULT_REMINDER.time;
  const until = /^\d{2}:\d{2}$/.test(s.reminder_until ?? '') ? s.reminder_until : DEFAULT_REMINDER.until;
  const repeat = [0, 30, 60].includes(Number(s.reminder_repeat)) ? Number(s.reminder_repeat) : 0;
  const criteria = (['mood', 'mood_note', 'mood_note_sleep'] as const).includes(s.reminder_criteria as FillCriteria)
    ? (s.reminder_criteria as FillCriteria)
    : DEFAULT_REMINDER.criteria;
  return { enabled: s.reminder_enabled === '1', time, repeat, until, criteria };
}

export function isDayFilled(data: Data, day: DayKey, criteria: FillCriteria): boolean {
  const j = data.journal[day];
  const mood = !!j && j.mood !== null;
  if (criteria === 'mood') return mood;
  const note = mood && !!j.text.trim();
  if (criteria === 'mood_note') return note;
  return note && !!data.sleep[day];
}

const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const toHM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Heures des rappels d'une journée : le premier, puis les relances jusqu'à l'heure limite incluse. */
export function reminderTimes(r: ReminderSettings): string[] {
  const start = toMin(r.time);
  if (!r.repeat) return [r.time];
  const end = Math.max(start, toMin(r.until));
  const out: string[] = [];
  for (let m = start; m <= end && m < 24 * 60; m += r.repeat) out.push(toHM(m));
  return out;
}

/**
 * Rappels à programmer sur les `days` prochains jours, à partir de `now` :
 * aucun pour un jour déjà rempli, aucun dans le passé.
 */
export function plannedReminders(data: Data, r: ReminderSettings, now: Date, days = 7): { day: DayKey; at: Date }[] {
  if (!r.enabled) return [];
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const out: { day: DayKey; at: Date }[] = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(today, i);
    if (isDayFilled(data, day, r.criteria)) continue;
    const [y, mo, d] = day.split('-').map(Number);
    for (const t of reminderTimes(r)) {
      const at = new Date(y, mo - 1, d, Number(t.slice(0, 2)), Number(t.slice(3, 5)));
      if (at > now) out.push({ day, at });
    }
  }
  return out;
}

// ——— Rappel du matin : une routine à cocher, configurable ———

export interface MorningSettings {
  enabled: boolean;
  time: string;
  /** Android : notification impossible à balayer tant que ce n'est pas fait */
  sticky: boolean;
  /** Étapes de la routine du matin, dans l'ordre (lot 44a) : « matin fait » = toutes faites */
  routine: RoutineStep[];
  /** Questions guidées d'avant le lot 8 : plus posées, gardées pour lire les anciennes réponses */
  questions: MorningQuestion[];
}

export const DEFAULT_MORNING: MorningSettings = { enabled: false, time: '08:00', sticky: true, routine: [CHECKIN_STEP], questions: DEFAULT_QUESTIONS };

export function parseMorningSettings(s: Record<string, string>): MorningSettings {
  const time = /^\d{2}:\d{2}$/.test(s.morning_time ?? '') ? s.morning_time : DEFAULT_MORNING.time;
  return { enabled: s.morning_enabled === '1', time, sticky: s.morning_sticky !== '0', routine: parseRoutine(s), questions: parseQuestions(s.morning_questions) };
}

/** Réglages à enregistrer (table settings). */
export const serializeMorningSettings = (m: MorningSettings): Record<string, string> => ({
  morning_enabled: m.enabled ? '1' : '0',
  morning_time: m.time,
  morning_sticky: m.sticky ? '1' : '0',
  morning_steps: serializeRoutine(m.routine),
  morning_questions: serializeQuestions(m.questions),
});

/** Créneaux du jour, y compris les tâches répétées pas encore créées (jours à venir). */
export function slotsForDay(data: Data, day: DayKey) {
  const existing = data.slots[day] ?? [];
  let n = 0;
  const virtual = plannedOccurrences(data, day, () => `v${n++}`);
  return sortSlots([...existing, ...virtual]);
}

/** Matin fait : toutes les étapes choisies sont faites (aucune étape = rien à rappeler). */
export function isMorningDone(data: Data, day: DayKey, m: MorningSettings): boolean {
  return morningChecklist(data, day, m).every((i) => i.done);
}

/** Texte de la notification du matin : ce qui reste à faire, puis le premier créneau du jour. `again` : rappel répété, la routine n'est toujours pas finie. */
export function morningMessage(data: Data, day: DayKey, m: MorningSettings, again = false): { title: string; body: string } {
  const left = morningChecklist(data, day, m).filter((i) => !i.done);
  const first = slotsForDay(data, day).find((s) => !s.untimed);
  const plan = first ? ` · 1er créneau à ${first.start} ${first.title}` : '';
  const todo = left.length ? `À faire : ${left.map((i) => i.label.charAt(0).toLowerCase() + i.label.slice(1)).join(', ')}.` : '';
  return { title: again ? 'Routine du matin pas finie. Fais-la maintenant.' : 'Routine du matin. Commence.', body: `${todo}${plan}`.trim() || 'Prends une minute pour préparer ta journée.' };
}

/** Rappel du matin qui s'impose : reposté toutes les 20 min pendant 2 h tant que le check-in n'est pas fait. */
export const MORNING_REPEAT_EVERY_MIN = 20;
export const MORNING_REPEATS = 6;

/**
 * Heures des rappels du matin pour un jour : l'heure réglée, puis (mode insistant) les rappels suivants,
 * pour le cas où la notification a été balayée (possible depuis Android 14). Seules les heures à venir restent.
 */
export function morningRepeats(at: Date, sticky: boolean, now: Date): { at: Date; repeat: number }[] {
  const out: { at: Date; repeat: number }[] = [];
  for (let k = 0; k <= (sticky ? MORNING_REPEATS : 0); k++) {
    const t = new Date(at.getTime() + k * MORNING_REPEAT_EVERY_MIN * 60_000);
    if (t > now) out.push({ at: t, repeat: k });
  }
  return out;
}

export function plannedMorning(data: Data, m: MorningSettings, now: Date, days = 7): { day: DayKey; at: Date }[] {
  if (!m.enabled) return [];
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const out: { day: DayKey; at: Date }[] = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(today, i);
    if (isMorningDone(data, day, m)) continue;
    const [y, mo, d] = day.split('-').map(Number);
    const at = new Date(y, mo - 1, d, Number(m.time.slice(0, 2)), Number(m.time.slice(3, 5)));
    // Mode insistant : la journée reste tant qu'un rappel répété est encore à venir.
    const last = new Date(at.getTime() + (m.sticky ? MORNING_REPEATS * MORNING_REPEAT_EVERY_MIN : 0) * 60_000);
    if (last > now) out.push({ day, at });
  }
  return out;
}

/** Jour qui a quelque chose dans le journal : soir, matin ou notes rapides. */
export const isDayNoted = (data: Data, k: DayKey) =>
  (!!data.journal[k] && (!!data.journal[k].text || data.journal[k].mood !== null)) ||
  data.morning[k]?.mood != null ||
  !!data.morning[k]?.note ||
  Object.keys(data.morning[k]?.answers ?? {}).length > 0 ||
  !!data.notes[k]?.length;

/**
 * Écran plein au réveil (phase A2) : le prochain matin dont le check-in n'est pas fait, à l'heure exacte
 * du rappel (pas aux rappels répétés, qui restent de simples notifications). null si le rappel est coupé.
 */
export function wakeScreenTarget(data: Data, m: MorningSettings, now: Date): { day: DayKey; at: Date } | null {
  return plannedMorning(data, m, now, 8).find((p) => p.at > now) ?? null;
}
