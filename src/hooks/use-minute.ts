import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { nowHM } from '@/logic';

/**
 * L'heure « HH:MM », tenue à jour : l'écran se redessine à chaque minute et au retour dans l'appli. Sans cela,
 * Aujourd'hui gardait l'heure du dernier affichage (vu au lot 44d : « À 06:10 » encore affiché à 06:12).
 */
export function useMinute(): string {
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
  }, []);
  return now;
}
