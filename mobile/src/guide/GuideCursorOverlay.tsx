import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import type { TargetRect } from './types';

/**
 * Duration of the visual pointer highlight in ms (SPEC.md: 350–550 ms).
 */
export const POINTER_DURATION_MS = 450;

export interface GuideCursorOverlayProps {
  rect: TargetRect | null;
  reduceMotion: boolean;
  accentColor?: string;
}

/**
 * Fullscreen visual pointer overlay.
 * - Strictly `pointerEvents="none"` so it NEVER captures user touches.
 * - Highlights and underlines the target rect for 450 ms.
 * - When `reduceMotion` is true, renders a crisp static outline without animation.
 */
export const GuideCursorOverlay: React.FC<GuideCursorOverlayProps> = ({
  rect,
  reduceMotion,
  accentColor = '#DC2626',
}) => {
  const pulseAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!rect || reduceMotion) {
      pulseAnim.setValue(1);
      return;
    }

    pulseAnim.setValue(0.2);
    const anim = Animated.sequence([
      Animated.timing(pulseAnim, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(pulseAnim, {
        toValue: 0.85,
        duration: POINTER_DURATION_MS - 180,
        useNativeDriver: true,
      }),
    ]);
    anim.start();

    return () => {
      anim.stop();
    };
  }, [rect, reduceMotion, pulseAnim]);

  if (!rect) {
    return null;
  }

  const padding = 6;
  const boxStyle = {
    left: Math.max(0, rect.x - padding),
    top: Math.max(0, rect.y - padding),
    width: rect.width + padding * 2,
    height: rect.height + padding * 2,
    borderColor: accentColor,
  };

  const underlineStyle = {
    left: Math.max(0, rect.x),
    top: rect.y + rect.height + 4,
    width: rect.width,
    backgroundColor: accentColor,
  };

  if (reduceMotion) {
    return (
      <View
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
      >
        <View style={[styles.highlightBox, boxStyle]} pointerEvents="none" />
        <View style={[styles.underline, underlineStyle]} pointerEvents="none" />
      </View>
    );
  }

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.highlightBox,
          boxStyle,
          {
            opacity: pulseAnim,
            transform: [
              {
                scale: pulseAnim.interpolate({
                  inputRange: [0.2, 1],
                  outputRange: [0.97, 1.02],
                }),
              },
            ],
          },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[styles.underline, underlineStyle, { opacity: pulseAnim }]}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  highlightBox: {
    position: 'absolute',
    borderWidth: 3,
    borderRadius: 12,
    backgroundColor: 'rgba(220, 38, 38, 0.08)',
  },
  underline: {
    position: 'absolute',
    height: 4,
    borderRadius: 2,
  },
});
