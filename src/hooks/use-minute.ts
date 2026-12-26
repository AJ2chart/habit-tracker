import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { nowHM } from '@/logic';

/**
 * L'heure « HH:MM », tenue à jour : relue à chaque minute, au retour dans l'appli et quand `fresh` change (données
 * enregistrées). Elle est gardée dans un état parce que le compilateur React met en mémoire un simple `nowHM()` lu
 * pendant l'affichage (vu au lot 44d : « À 06:10 » encore affiché à 06:12).
 */
export function useMinute(fresh: unknown): string {
  const [now, setNow] = useState(nowHM);
  useEffect(() => {
    let id: ReturnType<typeof setTimeout>;
    const tick = () => {
      clearTimeout(id);
      setNow(nowHM());
      id = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    tick();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && tick());
    return () => {
      clearTimeout(id);
      sub.remove();
    };
  }, [fresh]);
  return now;
}
