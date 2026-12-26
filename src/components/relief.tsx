import { memo } from 'react';
import { View } from 'react-native';

/** Colonnes fines sous la ligne : assez étroites pour que la ligne cache leurs marches. */
export const RELIEF_COLUMNS = 160;

/**
 * Montagne faite de Views (aucune bibliothèque de dessin dans l'appli), posée en bas de son parent. `heights` : hauteur aux
 * `RELIEF_COLUMNS + 1` bords des colonnes. Redessinée seulement si ses hauteurs ou la largeur changent.
 */
export const Relief = memo(function Relief({ heights, width, fill, line, lineWidth }: { heights: number[]; width: number; fill: string; line: string; lineWidth: number }) {
  const dx = width / RELIEF_COLUMNS;
  const columns = Array.from({ length: RELIEF_COLUMNS }, (_, i) => ({ left: i * dx, middle: (heights[i] + heights[i + 1]) / 2, rise: heights[i + 1] - heights[i] }));
  return (
    <>
      {columns.map(({ left, middle }) => (
        <View key={left} style={{ position: 'absolute', left, bottom: 0, width: dx + 0.5, height: middle, backgroundColor: fill }} />
      ))}
      {/* La ligne après toute la montagne : sinon chaque colonne cache le bout du trait d'à côté, et les pentes paraissent hachées. */}
      {columns.map(({ left, middle, rise }) => {
        const length = Math.hypot(dx, rise) + 1;
        return (
          <View
            key={left}
            style={{ position: 'absolute', left: left + (dx - length) / 2, bottom: middle - lineWidth / 2, width: length, height: lineWidth, backgroundColor: line, transform: [{ rotate: `${Math.atan2(-rise, dx)}rad` }] }}
          />
        );
      })}
    </>
  );
});
