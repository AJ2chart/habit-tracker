import type { Data, MorningSettings, ReminderSettings } from '@/logic';

// Version web (aperçu et contrôle visuel) : pas de rappels. expo-notifications n'est pas chargé du tout,
// ce qui évite ses avertissements « not yet fully supported on web ».

// Contrôle visuel seulement : « aube-rappels-autorises » dans le stockage du navigateur simule l'autorisation donnée,
// pour afficher les réglages d'un rappel (heure, relances).
const ALLOWED = 'aube-rappels-autorises';

export async function requestReminderPermission(): Promise<boolean> {
  return localStorage.getItem(ALLOWED) === '1';
}

export async function hasReminderPermission(): Promise<boolean> {
  return localStorage.getItem(ALLOWED) === '1';
}

export function syncReminders(_data: Data, _settings: ReminderSettings, _morning: MorningSettings): Promise<void> {
  return Promise.resolve();
}

// Contrôle visuel seulement : « aube-alarmes-refusees » dans le stockage du navigateur simule l'autorisation
// « Alarmes et rappels » refusée, pour afficher le lien qui la demande (écran Séance, repos).
const EXACT_DENIED = 'aube-alarmes-refusees';
const storage = () => (typeof localStorage === 'undefined' ? null : localStorage);

export async function hasExactAlarmPermission(): Promise<boolean> {
  return storage()?.getItem(EXACT_DENIED) !== '1';
}

export async function requestExactAlarmPermission(): Promise<boolean> {
  storage()?.removeItem(EXACT_DENIED);
  return true;
}
