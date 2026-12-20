import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { useEffect } from 'react';

const SOUNDS = {
  bip: require('../../assets/sounds/bip.wav'),
  gong: require('../../assets/sounds/gong.wav'),
};

/**
 * Lot 22b — Son d'une séquence joué par l'appli elle-même, appli ouverte : une notification, même immédiate,
 * arrivait encore environ 1 s après le changement sur le téléphone. Le son est chargé à l'ouverture de l'écran
 * pour partir sans délai. Il se mêle à la musique en cours sans la couper, et se tait en mode silencieux ou
 * vibreur (la vibration reste). Rend une fonction qui joue le son depuis le début.
 */
export function useSignalSound(sound: 'bip' | 'gong'): () => void {
  const player = useAudioPlayer(SOUNDS[sound]);
  useEffect(() => {
    setAudioModeAsync({ interruptionMode: 'mixWithOthers', playsInSilentMode: false, shouldPlayInBackground: false }).catch(() => {});
  }, []);
  return () => {
    try {
      // Commandes traitées dans l'ordre par le lecteur : retour au début, puis lecture (coupe un gong encore en cours).
      void player.seekTo(0).catch(() => {});
      player.play();
    } catch {
      // Un son raté ne doit jamais bloquer la séquence : la vibration a déjà eu lieu.
    }
  };
}
