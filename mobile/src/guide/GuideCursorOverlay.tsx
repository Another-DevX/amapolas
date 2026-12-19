import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import { type EnvMode, getPalette } from '../theme/tokens';
import type { TargetRect } from './types';

/**
 * Duration of the visual pointer highlight in ms (SPEC.md: 350–550 ms).
 */
export const POINTER_DURATION_MS = 450;

export interface GuideCursorOverlayProps {
  rect: TargetRect | null;
  reduceMotion: boolean;
  env?: EnvMode;
  accentColor?: string;
}

/**
 * Exact rotated arrow pointer SVG from Amapolas-A37/ui.cjs `cursor()`:
 * `M0 0 L5 36 L14 26 L21 39 L29 35 L21 23 L35 22 Z`, fill `accent`, white stroke `2.5`.
 */
const PointerArrowSvg: React.FC<{ color: string }> = ({ color }) => (
  <Svg width={44} height={48} viewBox="-6 -6 48 52" accessible={false}>
    <G rotation={-13} origin="0, 0">
      <Path
        d="M0 0 L5 36 L14 26 L21 39 L29 35 L21 23 L35 22 Z"
        fill={color}
        stroke="#ffffff"
        strokeWidth={2.5}
        strokeLinejoin="round"
      />
    </G>
  </Svg>
);

/**
 * Fullscreen visual pointer overlay.
 * - Strictly `pointerEvents="none"` so it NEVER captures user touches.
 * - Highlights & underlines the target rect with `accent` 3px stroke + rotated arrow pointer.
 * - When `reduceMotion` is true, renders crisply without animation.
 */
export const GuideCursorOverlay: React.FC<GuideCursorOverlayProps> = ({
  rect,
  reduceMotion,
  env = 'practica',
  accentColor,
}) => {
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const cursorX = useRef(new Animated.Value(0)).current;
  const cursorY = useRef(new Animated.Value(0)).current;
  const hasPositionedRef = useRef(false);
  const resolvedAccent = accentColor ?? getPalette(env).accent;

  useEffect(() => {
    if (!rect) {
      hasPositionedRef.current = false;
      return;
    }

    const targetX = Math.max(0, rect.x + rect.width - 18);
    const targetY = Math.max(0, rect.y + rect.height - 14);

    if (reduceMotion || !hasPositionedRef.current) {
      cursorX.setValue(targetX);
      cursorY.setValue(targetY);
      hasPositionedRef.current = true;
    } else {
      Animated.parallel([
        Animated.spring(cursorX, {
          toValue: targetX,
          useNativeDriver: true,
          damping: 18,
          stiffness: 170,
        }),
        Animated.spring(cursorY, {
          toValue: targetY,
          useNativeDriver: true,
          damping: 18,
          stiffness: 170,
        }),
      ]).start();
    }

    if (reduceMotion) {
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
        toValue: 0.9,
        duration: POINTER_DURATION_MS - 180,
        useNativeDriver: true,
      }),
    ]);
    anim.start();

    return () => {
      anim.stop();
    };
  }, [rect, reduceMotion, pulseAnim, cursorX, cursorY]);

  if (!rect) {
    return null;
  }

  const padding = 5;
  const boxStyle = {
    left: Math.max(0, rect.x - padding),
    top: Math.max(0, rect.y - padding),
    width: rect.width + padding * 2,
    height: rect.height + padding * 2,
    borderColor: resolvedAccent,
  };

  const underlineStyle = {
    left: Math.max(0, rect.x),
    top: rect.y + rect.height + 3,
    width: rect.width,
    backgroundColor: resolvedAccent,
  };

  const cursorStyle = {
    left: Math.max(0, rect.x + rect.width - 18),
    top: Math.max(0, rect.y + rect.height - 14),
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
        <View style={[styles.cursorWrap, cursorStyle]} pointerEvents="none">
          <PointerArrowSvg color={resolvedAccent} />
        </View>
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
      <Animated.View
        pointerEvents="none"
        style={[
          styles.cursorWrap,
          {
            left: 0,
            top: 0,
            opacity: pulseAnim,
            transform: [
              { translateX: cursorX },
              { translateY: cursorY },
            ],
          },
        ]}
      >
        <PointerArrowSvg color={resolvedAccent} />
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  highlightBox: {
    position: 'absolute',
    borderWidth: 3,
    borderRadius: 18,
    backgroundColor: 'transparent',
  },
  underline: {
    position: 'absolute',
    height: 3,
    borderRadius: 1.5,
  },
  cursorWrap: {
    position: 'absolute',
  },
});
