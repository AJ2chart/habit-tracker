// Version web (aperçu et contrôle visuel) : pas de notification de fin de chrono.

export function setupSignalChannels(): Promise<void> {
  return Promise.resolve();
}

export function scheduleTimerEnd(_at: Date, _title: string, _body: string, _kind: 'repos' | 'meditation'): Promise<void> {
  return Promise.resolve();
}

export function cancelTimerEnd(): Promise<void> {
  return Promise.resolve();
}

export async function requestTimerPermission(): Promise<boolean> {
  return false;
}

export interface IntervalChange {
  at: Date;
  title: string;
  body: string;
}

export function scheduleIntervalChanges(_changes: IntervalChange[], _sound: 'bip' | 'gong'): Promise<void> {
  return Promise.resolve();
}

export async function signalIntervalNow(_title: string, _body: string, _sound: 'bip' | 'gong'): Promise<void> {
  return Promise.resolve();
}

export function cancelIntervalChanges(): Promise<void> {
  return Promise.resolve();
}

export async function hasTimerPermission(): Promise<boolean> {
  return false;
}
