import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Ellipse,
  G,
  Path,
} from 'react-native-svg';
import { FONTS, getPalette, type EnvMode } from '../theme/tokens';

export type PoppyAvatarMode = 'idle' | 'speaking' | 'listening' | 'thinking';

export interface PoppyAvatarCallProps {
  env: EnvMode;
  mode: PoppyAvatarMode;
  reduceMotion: boolean;
  onPress?: () => void;
}

const STATUS_LABEL: Record<PoppyAvatarMode, string> = {
  speaking: 'Hablando',
  listening: 'Escuchando',
  thinking: 'Pensando',
  idle: 'Hablar',
};

/**
 * Unslopped no-op: screen-edge neon glow removed per unslop craft pass.
 */
export const SiriEdgeGlow: React.FC<{
  env: EnvMode;
  mode: PoppyAvatarMode;
  reduceMotion: boolean;
}> = () => null;

export const PoppyAvatarCall: React.FC<PoppyAvatarCallProps> = ({
  env,
  mode,
  reduceMotion,
  onPress,
}) => {
  const palette = getPalette(env);
  const [isBlinking, setIsBlinking] = useState(false);
  const [mouthFrame, setMouthFrame] = useState(0);

  // Entrance spring animation
  const enterScale = useSharedValue(reduceMotion ? 1 : 0.85);
  const enterTranslateY = useSharedValue(reduceMotion ? 0 : -16);
  const enterOpacity = useSharedValue(reduceMotion ? 1 : 0);

  // Character motion
  const bobY = useSharedValue(0);
  const tiltDeg = useSharedValue(0);

  // Spring entrance on mount
  useEffect(() => {
    if (reduceMotion) {
      enterScale.value = 1;
      enterTranslateY.value = 0;
      enterOpacity.value = 1;
      return;
    }
    enterScale.value = withSpring(1, { damping: 15, stiffness: 160 });
    enterTranslateY.value = withSpring(0, { damping: 15, stiffness: 160 });
    enterOpacity.value = withTiming(1, { duration: 240 });
  }, [enterOpacity, enterScale, enterTranslateY, reduceMotion]);

  // Natural blinking every ~3.2s for 140ms
  useEffect(() => {
    if (reduceMotion) {
      setIsBlinking(false);
      return;
    }
    let blinkTimeout: ReturnType<typeof setTimeout> | null = null;
    const interval = setInterval(() => {
      setIsBlinking(true);
      blinkTimeout = setTimeout(() => {
        setIsBlinking(false);
      }, 140);
    }, 3200);

    return () => {
      clearInterval(interval);
      if (blinkTimeout) clearTimeout(blinkTimeout);
    };
  }, [reduceMotion]);

  // Animated lip-sync mouth frames when speaking
  useEffect(() => {
    if (mode !== 'speaking' || reduceMotion) {
      setMouthFrame(0);
      return;
    }
    const interval = setInterval(() => {
      setMouthFrame((prev) => (prev + 1) % 4);
    }, 140);
    return () => clearInterval(interval);
  }, [mode, reduceMotion]);

  // Gentle head bob and tilt that communicate speaking, listening and thinking
  useEffect(() => {
    cancelAnimation(bobY);
    cancelAnimation(tiltDeg);

    if (reduceMotion) {
      bobY.value = 0;
      tiltDeg.value = mode === 'listening' ? 3 : 0;
      return;
    }

    if (mode === 'speaking') {
      bobY.value = withRepeat(
        withSequence(
          withTiming(-2.5, { duration: 420, easing: Easing.inOut(Easing.sin) }),
          withTiming(2.0, { duration: 420, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      );
      tiltDeg.value = withRepeat(
        withSequence(
          withTiming(-2, { duration: 680, easing: Easing.inOut(Easing.sin) }),
          withTiming(2, { duration: 680, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      );
    } else if (mode === 'listening') {
      bobY.value = withRepeat(
        withSequence(
          withTiming(-1.5, { duration: 900, easing: Easing.inOut(Easing.sin) }),
          withTiming(1.5, { duration: 900, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      );
      tiltDeg.value = withTiming(4, { duration: 300, easing: Easing.out(Easing.quad) });
    } else if (mode === 'thinking') {
      bobY.value = withRepeat(
        withSequence(
          withTiming(-1.8, { duration: 750, easing: Easing.inOut(Easing.sin) }),
          withTiming(1.2, { duration: 750, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      );
      tiltDeg.value = withTiming(-3, { duration: 320 });
    } else {
      bobY.value = withRepeat(
        withSequence(
          withTiming(-2, { duration: 1400, easing: Easing.inOut(Easing.sin) }),
          withTiming(2, { duration: 1400, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      );
      tiltDeg.value = withRepeat(
        withSequence(
          withTiming(-1.2, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
          withTiming(1.2, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      );
    }
  }, [bobY, mode, reduceMotion, tiltDeg]);

  const entranceStyle = useAnimatedStyle(() => ({
    opacity: enterOpacity.value,
    transform: [{ translateY: enterTranslateY.value }, { scale: enterScale.value }],
  }));

  const headAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: bobY.value }, { rotate: `${tiltDeg.value}deg` }],
  }));

  const isActive = mode !== 'idle';

  const renderMouth = () => {
    if (mode !== 'speaking') {
      if (mode === 'listening') {
        return (
          <Path
            d="M 52 79 Q 60 85 68 79"
            stroke="#8a3d35"
            strokeWidth={2.4}
            strokeLinecap="round"
            fill="none"
          />
        );
      }
      if (mode === 'thinking') {
        return (
          <Path
            d="M 55 80 Q 60 82 65 79"
            stroke="#8a3d35"
            strokeWidth={2.2}
            strokeLinecap="round"
            fill="none"
          />
        );
      }
      return (
        <Path
          d="M 51 78 Q 60 86 69 78"
          stroke="#8a3d35"
          strokeWidth={2.5}
          strokeLinecap="round"
          fill="none"
        />
      );
    }

    switch (mouthFrame) {
      case 1:
        return (
          <Ellipse
            cx={60}
            cy={80.5}
            rx={4.5}
            ry={4.2}
            fill="#a94442"
            stroke="#7d2f2d"
            strokeWidth={1.3}
          />
        );
      case 2:
        return (
          <Path
            d="M 52 77.5 Q 60 88.5 68 77.5 Q 60 76 52 77.5 Z"
            fill="#a94442"
            stroke="#7d2f2d"
            strokeWidth={1.3}
          />
        );
      case 3:
        return (
          <Path
            d="M 53 78.5 Q 60 84.5 67 78.5 Q 60 77.5 53 78.5 Z"
            fill="#b84e4a"
            stroke="#7d2f2d"
            strokeWidth={1.3}
          />
        );
      default:
        return (
          <Path
            d="M 51.5 78 Q 60 85.5 68.5 78"
            stroke="#8a3d35"
            strokeWidth={2.5}
            strokeLinecap="round"
            fill="none"
          />
        );
    }
  };

  return (
    <Animated.View style={[styles.wrapper, entranceStyle]} pointerEvents="box-none">
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={
          mode === 'idle'
            ? 'Amapola. Toca para hablar'
            : `Amapola: ${STATUS_LABEL[mode]}. Toca para detener`
        }
        style={({ pressed }) => [
          styles.card,
          {
            backgroundColor: palette.light,
            borderColor: isActive ? palette.accent : palette.line,
            opacity: pressed ? 0.94 : 1,
          },
        ]}
      >
        {/* Animated Poppy Character SVG */}
        <Animated.View style={[styles.avatarBox, headAnimatedStyle]}>
          <Svg width={104} height={112} viewBox="0 0 120 130">
            {/* Soft warm halo */}
            <Circle cx={60} cy={62} r={48} fill={palette.soft} opacity={0.62} />

            {/* Back & crown poppy petals framing her head like wavy floral hair */}
            <Path
              d="M 60 12 C 42 8, 22 22, 22 44 C 14 52, 14 72, 26 84 C 34 94, 48 94, 60 90 C 72 94, 86 94, 94 84 C 106 72, 106 52, 98 44 C 98 22, 78 8, 60 12 Z"
              fill={palette.shade}
            />
            <Ellipse
              cx={36}
              cy={34}
              rx={22}
              ry={18}
              transform="rotate(-24 36 34)"
              fill={palette.petal}
            />
            <Ellipse
              cx={84}
              cy={34}
              rx={22}
              ry={18}
              transform="rotate(24 84 34)"
              fill={palette.petal}
            />
            <Ellipse cx={60} cy={24} rx={22} ry={15} fill={palette.accent} />

            {/* Side petal waves */}
            <Ellipse
              cx={26}
              cy={62}
              rx={13}
              ry={18}
              transform="rotate(-10 26 62)"
              fill={palette.petal}
            />
            <Ellipse
              cx={94}
              cy={62}
              rx={13}
              ry={18}
              transform="rotate(10 94 62)"
              fill={palette.petal}
            />

            {/* Cozy dress neckline & botanical leaf collar/shoulders */}
            <Path
              d="M 24 128 C 28 106, 42 98, 60 98 C 78 98, 92 106, 96 128 Z"
              fill={palette.cta}
            />
            <Path
              d="M 60 100 C 48 98, 38 104, 34 114 C 44 114, 54 110, 60 104 Z"
              fill={palette.leaf}
            />
            <Path
              d="M 60 100 C 72 98, 82 104, 86 114 C 76 114, 66 110, 60 104 Z"
              fill={palette.leaf}
            />
            <Path
              d="M 46 105 Q 60 112 74 105"
              stroke={palette.stem}
              strokeWidth={2}
              fill="none"
            />

            {/* Neck */}
            <Path
              d="M 52 88 L 52 101 Q 60 106 68 101 L 68 88 Z"
              fill="#ecc5ab"
            />

            {/* Warm friendly face */}
            <Ellipse cx={60} cy={64} rx={26} ry={28} fill="#f7d9c4" />

            {/* Soft floral bangs / petal fringe */}
            <Path
              d="M 35 54 C 42 40, 56 36, 60 44 C 66 36, 80 40, 85 54 C 78 46, 68 45, 60 49 C 52 45, 42 46, 35 54 Z"
              fill={palette.accent}
            />

            {/* Gentle blush cheeks */}
            <Ellipse cx={43} cy={71} rx={5.5} ry={3.4} fill="#f09a9a" opacity={0.35} />
            <Ellipse cx={77} cy={71} rx={5.5} ry={3.4} fill="#f09a9a" opacity={0.35} />

            {/* Curved friendly eyebrows */}
            <Path
              d="M 43 54 Q 49 50.5 54 53.5"
              stroke="#5b342b"
              strokeWidth={2}
              strokeLinecap="round"
              fill="none"
            />
            <Path
              d="M 66 53.5 Q 71 50.5 77 54"
              stroke="#5b342b"
              strokeWidth={2}
              strokeLinecap="round"
              fill="none"
            />

            {/* Natural blinking eyes */}
            {isBlinking ? (
              <G>
                <Path
                  d="M 44 63 Q 49 67 54 63"
                  stroke="#3b231d"
                  strokeWidth={2.3}
                  strokeLinecap="round"
                  fill="none"
                />
                <Path
                  d="M 66 63 Q 71 67 76 63"
                  stroke="#3b231d"
                  strokeWidth={2.3}
                  strokeLinecap="round"
                  fill="none"
                />
              </G>
            ) : (
              <G>
                <Circle cx={49} cy={63} r={3.6} fill="#3b231d" />
                <Circle cx={50.2} cy={61.7} r={1.2} fill="#ffffff" />
                <Circle cx={71} cy={63} r={3.6} fill="#3b231d" />
                <Circle cx={72.2} cy={61.7} r={1.2} fill="#ffffff" />
              </G>
            )}

            {/* Subtle cute nose */}
            <Path
              d="M 59 68 Q 60 71 61.5 70"
              stroke="#c9987d"
              strokeWidth={1.6}
              strokeLinecap="round"
              fill="none"
            />

            {/* Expressive lip-sync mouth */}
            {renderMouth()}
          </Svg>
        </Animated.View>

        {/* Bottom name pill + live status */}
        <View style={[styles.footerPill, { backgroundColor: palette.bg }]}>
          <Text style={[styles.nameText, { color: palette.ink }]} numberOfLines={1}>
            Amapola
          </Text>
          <Text
            style={[styles.statusText, { color: palette.accent }]}
            numberOfLines={1}
          >
            {STATUS_LABEL[mode]}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    width: 150,
    height: 176,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: 150,
    height: 176,
    borderRadius: 24,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 14,
    elevation: 8,
  },
  avatarBox: {
    marginTop: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerPill: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    right: 6,
    borderRadius: 14,
    paddingVertical: 4,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  nameText: {
    fontFamily: FONTS.serifBold,
    fontSize: 18,
    lineHeight: 21,
  },
  statusText: {
    fontFamily: FONTS.sansBold,
    fontSize: 18,
    lineHeight: 22,
  },
});
