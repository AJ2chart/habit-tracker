import { useEffect } from 'react';

/**
 * Lot 37 : signale qu'une saisie avec son propre bouton jaune (check-in, journal du soir) est à l'écran.
 * `false` est signalé quand elle se ferme ou disparaît (temps replié, autre jour).
 */
export function useTyping(on: boolean, report?: (on: boolean) => void) {
  useEffect(() => {
    if (!on || !report) return;
    report(true);
    return () => report(false);
  }, [on, report]);
}
