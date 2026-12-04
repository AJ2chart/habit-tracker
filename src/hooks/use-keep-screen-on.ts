import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect } from 'react';

/**
 * Garde l'écran allumé tant que l'écran (séance, méditation) est affiché et `on` vrai.
 * expo-keep-awake fait déjà partie de l'appli installée (Expo l'embarque) : aucune nouvelle version Android.
 * Un refus (navigateur sans cette fonction) est sans conséquence.
 */
export function useKeepScreenOn(tag: string, on = true) {
  useEffect(() => {
    if (!on) return;
    activateKeepAwakeAsync(tag).catch(() => {});
    return () => {
      deactivateKeepAwake(tag).catch(() => {});
    };
  }, [tag, on]);
}
