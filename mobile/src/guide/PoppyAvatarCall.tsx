import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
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
  speaking: 'Hablando...',
  listening: 'Te escucho...',
  thinking: 'Pensando...',
  idle: 'Toca para hablar',
};

/**
 * 5-bar fluid voice equalizer bar animated on the UI thread via Reanimated.
 */
const EqualizerBar: React.FC<{
  index: number;
  active: boolean;
  reduceMotion: boolean;
  color: string;
}> = ({ index, active, reduceMotion, color }) => {
  const heightScale = useSharedValue(0.35);

  useEffect(() => {
    cancelAnimation(heightScale);
    if (!active || reduceMotion) {
      heightScale.value = withTiming(active ? 0.65 : 0.3, { duration: 180 });
      return;
    }
    const peak = index % 2 === 0 ? 1 : 0.85;
    const min = 0.28;
    const duration = 220 + (index % 3) * 70;
    heightScale.value = withDelay(
      index * 65,
      withRepeat(
        withSequence(
          withTiming(peak, { duration, easing: Easing.inOut(Easing.sin) }),
          withTiming(min, { duration, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
  }, [active, heightScale, index, reduceMotion]);

  const barStyle = useAnimatedStyle(() => ({
    transform: [{ scaleY: heightScale.value }],
  }));

  return <Animated.View style={[styles.eqBar, { backgroundColor: color }, barStyle]} />;
};

/**
 * Subtle, non-blocking Siri-style luminous screen-edge glow when listening or speaking.
 */
export const SiriEdgeGlow: React.FC<{
  env: EnvMode;
  mode: PoppyAvatarMode;
  reduceMotion: boolean;
}> = ({ env, mode, reduceMotion }) => {
  const palette = getPalette(env);
  const glowOpacity = useSharedValue(0);
  const isGlowing = mode === 'listening' || mode === 'speaking';

  useEffect(() => {
    cancelAnimation(glowOpacity);
    if (!isGlowing) {
      glowOpacity.value = withTiming(0, { duration: 260 });
      return;
    }
    if (reduceMotion) {
      glowOpacity.value = 0.45;
      return;
    }
    glowOpacity.value = withRepeat(
      withSequence(
        withTiming(0.75, { duration: 950, easing: Easing.inOut(Easing.sin) }),
        withTiming(0.35, { duration: 950, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
      true,
    );
  }, [glowOpacity, isGlowing, reduceMotion]);

  const animatedGlowStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
  }));

  if (!isGlowing) {
    return null;
  }

  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, animatedGlowStyle]}
    >
      {/* Top edge luminous Siri tint */}
      <View style={styles.edgeGlowTop} pointerEvents="none">
        <Svg width="100%" height={42} preserveAspectRatio="none" viewBox="0 0 100 42">
          <Defs>
            <LinearGradient id="siriTopGrad" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={palette.accent} stopOpacity="0.45" />
              <Stop offset="0.55" stopColor={palette.petal} stopOpacity="0.18" />
              <Stop offset="1" stopColor={palette.petal} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={100} height={42} fill="url(#siriTopGrad)" />
        </Svg>
      </View>

      {/* Bottom edge luminous Siri tint */}
      <View style={styles.edgeGlowBottom} pointerEvents="none">
        <Svg width="100%" height={56} preserveAspectRatio="none" viewBox="0 0 100 56">
          <Defs>
            <LinearGradient id="siriBottomGrad" x1="0" y1="1" x2="0" y2="0">
              <Stop offset="0" stopColor={palette.accent} stopOpacity="0.48" />
              <Stop offset="0.55" stopColor={palette.petal} stopOpacity="0.2" />
              <Stop offset="1" stopColor={palette.petal} stopOpacity="0" />
            </LinearGradient>
          </Defs>
          <Rect x={0} y={0} width={100} height={56} fill="url(#siriBottomGrad)" />
        </Svg>
      </View>
    </Animated.View>
  );
};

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
  const ringScale = useSharedValue(1);
  const ringOpacity = useSharedValue(0);
  const sparkleOpacity = useSharedValue(0.35);

  // Liquid Siri Aurora Halo (2 counter-rotating gradient layers + spring pulse)
  const haloRotateCW = useSharedValue(0);
  const haloRotateCCW = useSharedValue(360);
  const haloScale = useSharedValue(1);

  // 3 drifting ChatGPT Voice-mode aurora orbs inside PiP frame
  const orb1Phase = useSharedValue(0);
  const orb2Phase = useSharedValue(0);
  const orb3Phase = useSharedValue(0);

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

  // Continuous 60fps counter-rotating aurora halo + drifting internal orbs
  useEffect(() => {
    cancelAnimation(haloRotateCW);
    cancelAnimation(haloRotateCCW);
    cancelAnimation(orb1Phase);
    cancelAnimation(orb2Phase);
    cancelAnimation(orb3Phase);

    if (reduceMotion) {
      haloRotateCW.value = 0;
      haloRotateCCW.value = 0;
      orb1Phase.value = 0;
      orb2Phase.value = 0;
      orb3Phase.value = 0;
      return;
    }

    haloRotateCW.value = withRepeat(
      withTiming(360, { duration: 5400, easing: Easing.linear }),
      -1,
      false,
    );
    haloRotateCCW.value = withRepeat(
      withTiming(0, { duration: 7200, easing: Easing.linear }),
      -1,
      false,
    );

    orb1Phase.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }),
        withTiming(0, { duration: 2600, easing: Easing.inOut(Easing.sin) }),
      ),
      -1,
      true,
    );
    orb2Phase.value = withDelay(
      600,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 3100, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: 3100, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
    orb3Phase.value = withDelay(
      1200,
      withRepeat(
        withSequence(
          withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: 2200, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
  }, [haloRotateCCW, haloRotateCW, orb1Phase, orb2Phase, orb3Phase, reduceMotion]);

  // Organic spring pulse on halo when speaking / listening
  useEffect(() => {
    cancelAnimation(haloScale);
    if (reduceMotion) {
      haloScale.value = 1;
      return;
    }
    if (mode === 'speaking' || mode === 'listening') {
      haloScale.value = withRepeat(
        withSequence(
          withSpring(1.07, { damping: 12, stiffness: 90, mass: 0.9 }),
          withSpring(0.98, { damping: 12, stiffness: 90, mass: 0.9 }),
        ),
        -1,
        true,
      );
    } else {
      haloScale.value = withRepeat(
        withSequence(
          withTiming(1.02, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.99, { duration: 1800, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      );
    }
  }, [haloScale, mode, reduceMotion]);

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

  // Head bob, breathing sway, listening tilt, pulse ring, and thinking sparkles
  useEffect(() => {
    cancelAnimation(bobY);
    cancelAnimation(tiltDeg);
    cancelAnimation(ringScale);
    cancelAnimation(ringOpacity);
    cancelAnimation(sparkleOpacity);

    if (reduceMotion) {
      bobY.value = 0;
      tiltDeg.value = mode === 'listening' ? 3 : 0;
      ringScale.value = 1;
      ringOpacity.value = mode === 'listening' ? 0.5 : 0;
      sparkleOpacity.value = mode === 'thinking' ? 0.85 : 0;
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
      ringOpacity.value = withTiming(0, { duration: 200 });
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
      ringScale.value = 1;
      ringOpacity.value = 0.7;
      ringScale.value = withRepeat(
        withTiming(1.13, { duration: 1100, easing: Easing.out(Easing.quad) }),
        -1,
        false,
      );
      ringOpacity.value = withRepeat(
        withSequence(
          withTiming(0.65, { duration: 150 }),
          withTiming(0, { duration: 950, easing: Easing.out(Easing.quad) }),
        ),
        -1,
        false,
      );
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
      ringOpacity.value = withTiming(0, { duration: 200 });
      sparkleOpacity.value = withRepeat(
        withSequence(
          withTiming(1, { duration: 500 }),
          withTiming(0.25, { duration: 500 }),
        ),
        -1,
        true,
      );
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
      ringOpacity.value = withTiming(0, { duration: 200 });
    }
  }, [bobY, mode, reduceMotion, ringOpacity, ringScale, sparkleOpacity, tiltDeg]);

  const entranceStyle = useAnimatedStyle(() => ({
    opacity: enterOpacity.value,
    transform: [{ translateY: enterTranslateY.value }, { scale: enterScale.value }],
  }));

  const headAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: bobY.value }, { rotate: `${tiltDeg.value}deg` }],
  }));

  const pulseRingStyle = useAnimatedStyle(() => ({
    opacity: ringOpacity.value,
    transform: [{ scale: ringScale.value }],
  }));

  const sparkleAnimatedStyle = useAnimatedStyle(() => ({
    opacity: mode === 'thinking' ? sparkleOpacity.value : 0,
  }));

  const haloCWStyle = useAnimatedStyle(() => ({
    transform: [{ scale: haloScale.value }, { rotate: `${haloRotateCW.value}deg` }],
  }));

  const haloCCWStyle = useAnimatedStyle(() => ({
    transform: [{ scale: haloScale.value }, { rotate: `${haloRotateCCW.value}deg` }],
  }));

  const orb1Style = useAnimatedStyle(() => ({
    transform: [
      { translateX: -12 + orb1Phase.value * 24 },
      { translateY: -8 + orb1Phase.value * 14 },
      { scale: 0.92 + orb1Phase.value * 0.2 },
    ],
  }));

  const orb2Style = useAnimatedStyle(() => ({
    transform: [
      { translateX: 14 - orb2Phase.value * 24 },
      { translateY: 12 - orb2Phase.value * 18 },
      { scale: 1.08 - orb2Phase.value * 0.18 },
    ],
  }));

  const orb3Style = useAnimatedStyle(() => ({
    transform: [
      { translateX: -6 + orb3Phase.value * 14 },
      { translateY: 16 - orb3Phase.value * 22 },
      { scale: 0.9 + orb3Phase.value * 0.22 },
    ],
  }));

  const isActive = mode !== 'idle';
  const isVoiceLive = mode === 'speaking' || mode === 'listening';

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
      {/* Liquid Siri Aurora Halo — Layer 1 (clockwise) */}
      <Animated.View pointerEvents="none" style={[styles.auroraHalo, haloCWStyle]}>
        <Svg width={142} height={174} viewBox="0 0 142 174">
          <Defs>
            <LinearGradient id="auroraCW" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={palette.accent} stopOpacity={isVoiceLive ? '0.68' : '0.32'} />
              <Stop offset="0.5" stopColor={palette.petal} stopOpacity={isVoiceLive ? '0.42' : '0.18'} />
              <Stop offset="1" stopColor={palette.cta} stopOpacity={isVoiceLive ? '0.58' : '0.24'} />
            </LinearGradient>
          </Defs>
          <Rect x={7} y={7} width={128} height={160} rx={28} fill="url(#auroraCW)" />
        </Svg>
      </Animated.View>

      {/* Liquid Siri Aurora Halo — Layer 2 (counter-clockwise) */}
      <Animated.View pointerEvents="none" style={[styles.auroraHalo, haloCCWStyle]}>
        <Svg width={142} height={174} viewBox="0 0 142 174">
          <Defs>
            <RadialGradient id="auroraCCW" cx="35%" cy="30%" r="65%">
              <Stop offset="0" stopColor={palette.petal} stopOpacity={isVoiceLive ? '0.55' : '0.22'} />
              <Stop offset="0.6" stopColor={palette.accent} stopOpacity={isVoiceLive ? '0.28' : '0.1'} />
              <Stop offset="1" stopColor={palette.accent} stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Circle cx={71} cy={87} r={70} fill="url(#auroraCCW)" />
        </Svg>
      </Animated.View>

      {/* Listening pulse ring */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.pulseRing,
          { borderColor: palette.accent },
          pulseRingStyle,
        ]}
      />

      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Amapola: ${STATUS_LABEL[mode]}. Toca para hablar o detener.`}
        style={[
          styles.card,
          {
            backgroundColor: palette.light,
            borderColor: isActive ? palette.accent : palette.line,
          },
        ]}
      >
        {/* 3 overlapping drifting ChatGPT Voice-mode aurora orbs behind character */}
        <Animated.View pointerEvents="none" style={[styles.orbLayer, orb1Style]}>
          <Svg width={96} height={96} viewBox="0 0 96 96">
            <Defs>
              <RadialGradient id="orb1Grad" cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={palette.petal} stopOpacity="0.42" />
                <Stop offset="1" stopColor={palette.petal} stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Circle cx={48} cy={48} r={46} fill="url(#orb1Grad)" />
          </Svg>
        </Animated.View>

        <Animated.View pointerEvents="none" style={[styles.orbLayer, orb2Style]}>
          <Svg width={92} height={92} viewBox="0 0 92 92">
            <Defs>
              <RadialGradient id="orb2Grad" cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={palette.accent} stopOpacity="0.34" />
                <Stop offset="1" stopColor={palette.accent} stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Circle cx={46} cy={46} r={44} fill="url(#orb2Grad)" />
          </Svg>
        </Animated.View>

        <Animated.View pointerEvents="none" style={[styles.orbLayer, orb3Style]}>
          <Svg width={84} height={84} viewBox="0 0 84 84">
            <Defs>
              <RadialGradient id="orb3Grad" cx="50%" cy="50%" r="50%">
                <Stop offset="0" stopColor={palette.soft} stopOpacity="0.55" />
                <Stop offset="1" stopColor={palette.soft} stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Circle cx={42} cy={42} r={40} fill="url(#orb3Grad)" />
          </Svg>
        </Animated.View>

        {/* Top row: live badge + sleek 5-bar pill voice equalizer */}
        <View style={styles.topRow} pointerEvents="none">
          <View style={[styles.liveBadge, { backgroundColor: palette.bg }]}>
            <View
              style={[
                styles.liveDot,
                { backgroundColor: mode === 'listening' ? '#d93829' : palette.accent },
              ]}
            />
            <Text style={[styles.liveText, { color: palette.ink }]}>En vivo</Text>
          </View>

          <View style={[styles.eqPill, { backgroundColor: palette.bg }]}>
            {[0, 1, 2, 3, 4].map((idx) => (
              <EqualizerBar
                key={idx}
                index={idx}
                active={isVoiceLive}
                reduceMotion={reduceMotion}
                color={mode === 'listening' ? '#d93829' : palette.accent}
              />
            ))}
          </View>
        </View>

        {/* Thinking sparkles */}
        <Animated.View
          pointerEvents="none"
          style={[styles.sparklesBadge, sparkleAnimatedStyle]}
        >
          <Text style={[styles.sparklesText, { color: palette.accent }]}>✦ ✧</Text>
        </Animated.View>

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
    width: 118,
    height: 150,
    alignItems: 'center',
    justifyContent: 'center',
  },
  auroraHalo: {
    position: 'absolute',
    width: 142,
    height: 174,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: 124,
    height: 156,
    borderRadius: 24,
    borderWidth: 2.5,
  },
  card: {
    width: 118,
    height: 150,
    borderRadius: 22,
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
  orbLayer: {
    position: 'absolute',
    top: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topRow: {
    position: 'absolute',
    top: 7,
    left: 6,
    right: 6,
    zIndex: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  liveText: {
    fontFamily: FONTS.sans,
    fontSize: 9,
    fontWeight: '700',
  },
  eqPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 5,
    paddingVertical: 3,
    borderRadius: 999,
    height: 16,
  },
  eqBar: {
    width: 2.4,
    height: 10,
    borderRadius: 2,
  },
  sparklesBadge: {
    position: 'absolute',
    top: 26,
    right: 8,
    zIndex: 4,
  },
  sparklesText: {
    fontSize: 12,
    fontWeight: '700',
  },
  avatarBox: {
    marginTop: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerPill: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    right: 6,
    borderRadius: 12,
    paddingVertical: 3,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  nameText: {
    fontFamily: FONTS.serif,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 14,
  },
  statusText: {
    fontFamily: FONTS.sans,
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 13,
  },
  edgeGlowTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 42,
  },
  edgeGlowBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 56,
  },
});
