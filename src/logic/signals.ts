/**
 * Lot 17 — Signaux des chronos : une catégorie Android (canal) par cas, réglable dans les réglages du
 * téléphone ; pas de réglage dans l'appli. Le son et l'importance d'un canal ne changent plus une fois
 * créé : pour les changer, il faut un nouvel identifiant (et supprimer l'ancien).
 */

export type SignalKind = "repos" | "intervalles" | "meditation";

export interface SignalChannel {
  id: string;
  name: string;
  description: string;
  /** Fichier livré avec l'appli (plugin expo-notifications, app.json) */
  sound: "bip.wav" | "gong.wav";
  /** « high » : son, vibration et bandeau ; « default » : son et vibration, sans bandeau */
  importance: "high" | "default";
  vibration: number[];
  /** Bandeau aussi quand l'appli est ouverte */
  banner: boolean;
}

export const SIGNAL_CHANNELS: Record<SignalKind, SignalChannel> = {
  repos: {
    id: "fin-repos",
    name: "Fin de repos",
    description: "Bip et vibration quand le repos entre deux séries est fini.",
    sound: "bip.wav",
    importance: "high",
    vibration: [0, 400, 200, 400],
    banner: true,
  },
  intervalles: {
    id: "intervalles",
    name: "Intervalles",
    description: "Bip et vibration à chaque changement d’intervalle (fractionné, stretching).",
    sound: "bip.wav",
    importance: "high",
    vibration: [0, 300, 150, 300],
    // Appli ouverte : l'écran montre déjà le changement.
    banner: false,
  },
  meditation: {
    id: "meditation",
    name: "Méditation",
    description: "Gong et vibration, sans bandeau, à chaque étape et à la fin d’une méditation.",
    sound: "gong.wav",
    importance: "default",
    vibration: [0, 500],
    banner: false,
  },
};

/** Anciens canaux (avant le lot 17), supprimés pour ne laisser que les trois ci-dessus dans Android. */
export const OLD_SIGNAL_CHANNELS = ["chrono", "intervalles-bip", "intervalles-gong"];

/** Une séquence sonne selon le son choisi dans son éditeur : gong → Méditation, bip → Intervalles. */
export const intervalSignal = (sound: "bip" | "gong"): SignalKind => (sound === "gong" ? "meditation" : "intervalles");

/** Bandeau quand l'appli est ouverte, d'après le cas noté dans la notification (sans cas : rappels, bandeau). */
export const signalBanner = (kind: unknown): boolean => {
  const k = Object.keys(SIGNAL_CHANNELS).find((x) => x === kind) as SignalKind | undefined;
  return k ? SIGNAL_CHANNELS[k].banner : true;
};
