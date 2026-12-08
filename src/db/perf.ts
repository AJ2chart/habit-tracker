/**
 * Mesure de durée pour le chantier « fluidité » (version web seulement, lue par `tests/e2e/mesure.mjs`).
 * N'enregistre qu'un nom et une durée dans le navigateur (`performance.measure`), jamais de donnée.
 * Sur le téléphone, ne fait rien.
 */
export async function timed<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (process.env.EXPO_OS !== 'web' || typeof performance === 'undefined' || typeof performance.measure !== 'function') return fn();
  const start = performance.now();
  try {
    return await fn();
  } finally {
    performance.measure(`aube:${name}`, { start, end: performance.now() });
  }
}
