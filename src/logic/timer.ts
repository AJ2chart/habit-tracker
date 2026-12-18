/**
 * Compte à rebours fiable : on garde l'heure de fin (en millisecondes), pas un compteur.
 * Le temps restant se recalcule à chaque affichage à partir de l'heure actuelle : si l'appli passe
 * en arrière-plan ou que le téléphone ralentit, le chrono reste juste au retour.
 */
export interface Countdown {
  /** Heure de fin (Date.now() en ms) ; sans effet tant que le chrono est en pause */
  endAt: number;
  /** Durée totale prévue (ms), rallonges comprises : sert à l'avancement */
  totalMs: number;
  /** En pause : temps restant figé (ms) ; null = le chrono tourne */
  pausedLeft: number | null;
}

export const startCountdown = (now: number, seconds: number): Countdown => {
  const ms = Math.max(0, Math.round(seconds * 1000));
  return { endAt: now + ms, totalMs: ms, pausedLeft: null };
};

/** Temps restant en ms : jamais négatif, ni plus que la durée totale (heure affichée pas encore rafraîchie). */
export const remainingMs = (c: Countdown, now: number) => (c.pausedLeft != null ? c.pausedLeft : Math.min(c.totalMs, Math.max(0, c.endAt - now)));

/** Secondes restantes affichées : arrondi au-dessus (« 0:01 » jusqu'à la toute fin). */
export const remainingSec = (c: Countdown, now: number) => Math.ceil(remainingMs(c, now) / 1000);

export const isFinished = (c: Countdown, now: number) => remainingMs(c, now) <= 0;

export const isPaused = (c: Countdown) => c.pausedLeft != null;

/** Temps écoulé (ms), pauses non comprises. */
export const elapsedMs = (c: Countdown, now: number) => Math.max(0, c.totalMs - remainingMs(c, now));

/** Avancement de 0 à 1. */
export const countdownProgress = (c: Countdown, now: number) => (c.totalMs > 0 ? Math.min(1, elapsedMs(c, now) / c.totalMs) : 1);

/**
 * Rallonge (« +15 s ») ou raccourci (« −15 s », secondes négatives) du temps restant ; un chrono déjà
 * fini repart pour la rallonge. Le temps déjà écoulé reste compté dans l'avancement ; jamais sous zéro.
 */
export function addSeconds(c: Countdown, now: number, seconds: number): Countdown {
  const ms = Math.round(seconds * 1000);
  if (c.pausedLeft != null) {
    const left = Math.max(0, c.pausedLeft + ms);
    return { ...c, pausedLeft: left, totalMs: Math.max(0, c.totalMs + left - c.pausedLeft) };
  }
  if (ms < 0) {
    const left = Math.max(0, c.endAt - now + ms);
    return { ...c, endAt: now + left, totalMs: Math.max(0, c.totalMs - (Math.max(0, c.endAt - now) - left)) };
  }
  const late = Math.max(0, now - c.endAt);
  return { ...c, endAt: Math.max(c.endAt, now) + ms, totalMs: c.totalMs + ms + late };
}

/** Place le chrono à `leftMs` du terme (passer à l'intervalle suivant), en pause ou non ; la durée totale ne change pas. */
export function setRemaining(c: Countdown, now: number, leftMs: number): Countdown {
  const left = Math.max(0, Math.min(c.totalMs, leftMs));
  return c.pausedLeft != null ? { ...c, pausedLeft: left } : { ...c, endAt: now + left };
}

export function pauseCountdown(c: Countdown, now: number): Countdown {
  if (c.pausedLeft != null) return c;
  return { ...c, pausedLeft: remainingMs(c, now) };
}

export function resumeCountdown(c: Countdown, now: number): Countdown {
  if (c.pausedLeft == null) return c;
  return { ...c, endAt: now + c.pausedLeft, pausedLeft: null };
}

/** Délai au-delà duquel une fin de chrono constatée n'a pas été vue en direct (on revient d'ailleurs). */
export const LIVE_END_MS = 2000;

/**
 * Fin du repos vue en direct : écran affiché, appli ouverte, et constatée moins de 2 s après l'heure de fin
 * (l'écran se rafraîchit 4 fois par seconde). Sinon, le repos a fini pendant qu'on était ailleurs.
 */
export const restEndSeenLive = (c: Countdown, now: number, visible: boolean) => visible && c.pausedLeft == null && now - c.endAt < LIVE_END_MS;

/** Heure à laquelle la notification de fin doit sonner ; null en pause ou si c'est déjà fini. */
export const countdownAlarm = (c: Countdown, now: number): Date | null =>
  c.pausedLeft == null && c.endAt > now ? new Date(c.endAt) : null;

/** « 1:30 », « 0:05 » (chrono de repos). */
export function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** « 08:00 », « 00:05 » (minuteur de méditation). */
export function formatLongClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** Durée lisible : « 45 s », « 1 min », « 1 min 30 », « 10 min ». */
export function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m} min ${String(r).padStart(2, '0')}` : `${m} min`;
}

/** Respiration guidée : 4 s pour inspirer, 4 s pour expirer, en alternance. */
export const BREATH_SEC = 4;
export const breathPhase = (elapsed: number): 'Inspire' | 'Expire' =>
  Math.floor(elapsed / (BREATH_SEC * 1000)) % 2 === 0 ? 'Inspire' : 'Expire';
