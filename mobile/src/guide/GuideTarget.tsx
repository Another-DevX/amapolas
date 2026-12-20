import React, { useCallback, useEffect, useRef } from 'react';
import { View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { useFlowerGuideInternal } from './FlowerGuideContext';
import { isForbiddenGuideTarget } from './safety';

export interface GuideTargetProps {
  targetId: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * Wraps an allowed UI element and registers its `measureInWindow` bounds
 * in the Flower Guide target registry.
 * Silently refuses to register forbidden target IDs!
 */
export const GuideTarget: React.FC<GuideTargetProps> = ({ targetId, children, style }) => {
  const { registerTargetRect, unregisterTargetRect, state } = useFlowerGuideInternal();
  const viewRef = useRef<React.ComponentRef<typeof View>>(null);
  const forbidden = isForbiddenGuideTarget(targetId);

  const measureAndRegister = useCallback(() => {
    if (forbidden || !viewRef.current) {
      return;
    }
    viewRef.current.measureInWindow((x, y, width, height) => {
      if (width > 0 && height > 0) {
        registerTargetRect(targetId, { x, y, width, height });
      }
    });
  }, [forbidden, registerTargetRect, targetId]);

  const handleLayout = useCallback(
    (_event: LayoutChangeEvent) => {
      measureAndRegister();
    },
    [measureAndRegister],
  );

  // Re-measure when this target is actively pointed at (in case of scroll/keyboard/navigation shifts)
  useEffect(() => {
    if (forbidden || state.activePointerTargetId !== targetId) {
      return;
    }
    measureAndRegister();
    const raf = requestAnimationFrame(() => measureAndRegister());
    const delayed = setTimeout(measureAndRegister, 320);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(delayed);
    };
  }, [forbidden, state.activePointerTargetId, targetId, measureAndRegister]);

  useEffect(() => {
    if (forbidden) {
      return;
    }
    return () => {
      unregisterTargetRect(targetId);
    };
  }, [forbidden, targetId, unregisterTargetRect]);

  if (forbidden) {
    return <View style={style}>{children}</View>;
  }

  return (
    <View ref={viewRef} style={style} onLayout={handleLayout} collapsable={false}>
      {children}
    </View>
  );
};
