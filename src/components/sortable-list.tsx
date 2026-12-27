import { useMemo, useState, type ReactNode } from 'react';
import { View, type LayoutRectangle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { dropIndex } from '@/logic';

/**
 * Liste réordonnable par glisser-déposer : un appui long sur la poignée « soulève » l'élément (contour
 * jaune, ombre, comme un bloc glissé du planning ; tout de suite avec `instant`), les autres s'écartent, et le relâcher le dépose.
 * `renderItem` reçoit la poignée (à placer dans l'élément) et l'état soulevé. Le lecteur d'écran garde
 * « Monter » / « Descendre » sur la poignée.
 */
export function SortableList<T>({
  items,
  keyOf,
  onMove,
  onDragChange,
  renderItem,
  gap,
  handleLabel,
  instant,
}: {
  items: T[];
  keyOf: (item: T, index: number) => string;
  onMove: (from: number, to: number) => void;
  /** Glisser en cours : l'écran coupe son défilement pendant ce temps */
  onDragChange?: (dragging: boolean) => void;
  renderItem: (item: T, index: number, handle: (children: ReactNode) => ReactNode, lifted: boolean) => ReactNode;
  gap: number;
  handleLabel: (item: T, index: number) => string;
  /** Lot 57a : la poignée suit le doigt dès qu'il bouge, sans appui long */
  instant?: boolean;
}) {
  const [layouts, setLayouts] = useState<LayoutRectangle[]>([]);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const dy = useSharedValue(0);

  const shiftOf = (i: number) => {
    if (!drag || i === drag.from) return 0;
    const h = (layouts[drag.from]?.height ?? 0) + gap;
    if (drag.to > drag.from && i > drag.from && i <= drag.to) return -h;
    if (drag.to < drag.from && i >= drag.to && i < drag.from) return h;
    return 0;
  };

  // Gestes gardés d'un affichage à l'autre : la place franchie change l'affichage pendant le glisser, mais ni la
  // liste, ni la taille des lignes (un déplacement ne change pas la mise en page), ni les fonctions du parent.
  const gestures = useMemo(
    () =>
      Array.from({ length: items.length }, (_, from) =>
        (instant ? Gesture.Pan().minDistance(2) : Gesture.Pan().activateAfterLongPress(250))
          .runOnJS(true)
          .onStart(() => {
            dy.set(0);
            setDrag({ from, to: from });
            onDragChange?.(true);
          })
          .onUpdate((e) => {
            dy.set(e.translationY);
            const to = dropIndex(layouts.slice(0, items.length), from, e.translationY);
            setDrag((d) => (d && d.to !== to ? { ...d, to } : d));
          })
          .onEnd((e) => {
            const to = dropIndex(layouts.slice(0, items.length), from, e.translationY);
            if (to !== from) onMove(from, to);
          })
          .onFinalize(() => {
            dy.set(0);
            setDrag(null);
            onDragChange?.(false);
          }),
      ),
    [items.length, layouts, onMove, onDragChange, dy, instant],
  );

  const lifted = useAnimatedStyle(() => ({ transform: [{ translateY: dy.get() }] }));

  return (
    <View style={{ gap }}>
      {items.map((item, i) => {
        const isDragged = drag?.from === i;
        const handle = (children: ReactNode) => (
          <GestureDetector gesture={gestures[i]}>
            <View
              accessible
              accessibilityRole="adjustable"
              accessibilityLabel={handleLabel(item, i)}
              accessibilityHint={instant ? 'Glisser pour déplacer' : 'Appui long puis glisser pour déplacer'}
              accessibilityActions={[
                ...(i > 0 ? [{ name: 'up', label: 'Monter' }] : []),
                ...(i < items.length - 1 ? [{ name: 'down', label: 'Descendre' }] : []),
              ]}
              onAccessibilityAction={(e) => onMove(i, e.nativeEvent.actionName === 'up' ? i - 1 : i + 1)}>
              {children}
            </View>
          </GestureDetector>
        );
        return (
          <Animated.View
            key={keyOf(item, i)}
            onLayout={(e) => {
              const l = e.nativeEvent.layout;
              setLayouts((all) => {
                const next = [...all];
                next[i] = l;
                return next;
              });
            }}
            style={[isDragged ? [lifted, { zIndex: 2 }] : { transform: [{ translateY: shiftOf(i) }] }]}>
            {renderItem(item, i, handle, isDragged)}
          </Animated.View>
        );
      })}
    </View>
  );
}
