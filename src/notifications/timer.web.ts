// Version web (aperçu et contrôle visuel) : pas de notification de fin de chrono.

export function scheduleTimerEnd(_at: Date, _title: string, _body: string): Promise<void> {
  return Promise.resolve();
}

export function cancelTimerEnd(): Promise<void> {
  return Promise.resolve();
}

export async function requestTimerPermission(): Promise<boolean> {
  return false;
}
