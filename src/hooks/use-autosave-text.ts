import { useEffect, useRef, useState } from 'react';

import { useOnChange } from '@/hooks/use-on-change';

/**
 * Texte enregistré tout seul : 0,6 s après la dernière frappe, en quittant le champ,
 * et en quittant l'écran si une saisie attend encore. `key` : recharge le texte quand
 * on change de jour, sans écraser une saisie en cours.
 */
export function useAutosaveText(key: string, saved: string, save: (t: string) => void, delay = 600) {
  const [text, setText] = useState(saved);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useOnChange(key, () => setText(saved));

  const flush = (t: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (t !== saved) save(t);
  };

  // En quittant la carte (« Terminé », autre onglet…), enregistre la saisie encore en attente.
  const pending = useRef(() => {});
  useEffect(() => {
    pending.current = () => {
      if (timer.current) flush(text);
    };
  });
  useEffect(() => () => pending.current(), []);

  return {
    text,
    change: (t: string) => {
      setText(t);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => flush(t), delay);
    },
    blur: () => flush(text),
    /** Abandonne l'enregistrement en attente (le texte part avec un autre enregistrement, « Enregistrer » du soir) */
    cancel: () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    },
    /** Remplace le texte et l'enregistre aussitôt (étiquette touchée…) */
    set: (t: string) => {
      setText(t);
      flush(t);
    },
  };
}
