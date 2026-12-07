// Version web : pas d'écran plein au réveil.
export const wakeScreenAvailable = () => false;
export const canUseWakeScreen = () => false;
export function openWakeScreenSettings() {}
export function syncWakeScreen(_target: { day: string; at: Date } | null) {}
