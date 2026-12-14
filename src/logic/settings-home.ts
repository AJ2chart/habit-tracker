import type { RecurringRule } from "./types";

/** Accueil de Réglages (lot 14) : l'état affiché à droite de chaque ligne. */

/** Heure d'un rappel (« 06:30 »), ou « Désactivé ». */
export const reminderStatus = (enabled: boolean, time: string) => (enabled ? time : "Désactivé");

/** Prénom enregistré, ou « Aucun ». */
export const firstNameStatus = (name: string) => name.trim() || "Aucun";

/** Date de la dernière sauvegarde (« 12 déc. », année ajoutée si ce n'est pas l'année en cours), ou « Jamais ». */
export const backupStatus = (iso: string | null | undefined, now: Date = new Date()) => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "Jamais";
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };
  if (d.getFullYear() !== now.getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString("fr-FR", opts);
};

/** Jours pleins depuis la dernière sauvegarde (0 si elle date d'aujourd'hui, ou de « plus tard » quand l'horloge du téléphone a reculé) ; null sans sauvegarde. */
export const daysSinceBackup = (iso: string | null | undefined, now: number = Date.now()) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? null : Math.max(0, Math.floor((now - t) / 864e5));
};

/** Tâches répétées encore en cours aujourd'hui (celles qu'on peut arrêter), de la plus tôt à la plus tard. */
export const activeRules = (rules: RecurringRule[], today: string) =>
  rules.filter((r) => !r.until || r.until >= today).sort((a, b) => a.start.localeCompare(b.start));
