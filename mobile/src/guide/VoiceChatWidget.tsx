import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { FONTS, getPalette, type EnvMode } from '../theme/tokens';
import { LucideIcon } from '../components/LucideIcon';
import { PoppyIcon } from './PoppyIcon';
import type { GuideStatus } from './types';

interface VoiceChatWidgetProps {
  env: EnvMode;
  status: GuideStatus;
  countdown: number | null;
  response: string | null;
  error: string | null;
  reduceMotion: boolean;
  bottom: number;
  onToggleRecording: () => void;
  onOpenConversation: () => void;
  onClose: () => void;
}

function VoicePulse({ index, color, active, reduceMotion }: {
  index: number; color: string; active: boolean; reduceMotion: boolean;
}) {
  const height = useSharedValue(6);
  useEffect(() => {
    cancelAnimation(height);
    height.value = 6;
    if (!active || reduceMotion) return;
    height.value = withRepeat(withSequence(
      withTiming(12 + (index % 3) * 6, { duration: 180 + index * 45 }),
      withTiming(5, { duration: 240 + index * 30 }),
    ), -1, true);
    return () => cancelAnimation(height);
  }, [active, height, index, reduceMotion]);
  const animation = useAnimatedStyle(() => ({ height: height.value }));
  return <Animated.View style={[styles.wave, { backgroundColor: color }, animation]} />;
}

/** Non-modal voice companion. Motion indicates activity, not measured microphone levels. */
export function VoiceChatWidget(props: VoiceChatWidgetProps) {
  const palette = getPalette(props.env);
  const [expanded, setExpanded] = useState(false);
  const active = props.status === 'recording' || props.status === 'speaking';
  const breath = useSharedValue(1);
  const roundness = useSharedValue(40);

  useEffect(() => {
    if (props.status === 'recording') setExpanded(false);
    if ((props.status === 'speaking' && props.response) || props.error) setExpanded(true);
  }, [props.error, props.response, props.status]);

  useEffect(() => {
    roundness.value = props.reduceMotion
      ? expanded ? 28 : 40
      : withTiming(expanded ? 28 : 40, { duration: 240 });
  }, [expanded, props.reduceMotion, roundness]);

  useEffect(() => {
    cancelAnimation(breath);
    breath.value = 1;
    if (!active || props.reduceMotion) return;
    breath.value = withRepeat(withSequence(
      withTiming(1.13, { duration: 580, easing: Easing.inOut(Easing.sin) }),
      withTiming(1, { duration: 720, easing: Easing.inOut(Easing.sin) }),
    ), -1, true);
    return () => cancelAnimation(breath);
  }, [active, breath, props.reduceMotion]);
  const flowerMotion = useAnimatedStyle(() => ({ transform: [{ scale: breath.value }] }));
  const capsuleMotion = useAnimatedStyle(() => ({ borderRadius: roundness.value }));
  const label = props.status === 'recording'
    ? `Te escucho${props.countdown !== null ? ` · ${props.countdown}s` : ''}`
    : props.status === 'thinking' ? 'Pensando…'
      : props.status === 'speaking' ? 'Hablando' : 'Amapola';

  return (
    <Animated.View
      testID="guide-voice-dock"
      layout={props.reduceMotion ? undefined : LinearTransition.duration(240)}
      style={[styles.widget, {
        bottom: props.bottom,
        backgroundColor: palette.bg,
        borderColor: active ? palette.accent : palette.line,
      }, capsuleMotion]}
    >
      <View style={styles.header}>
        <Animated.View style={[styles.flower, { backgroundColor: palette.light }, flowerMotion]}>
          <PoppyIcon env={props.env} size={32} />
        </Animated.View>
        <Text style={[styles.title, { color: palette.ink }]} accessibilityLiveRegion="polite">
          {label}
        </Text>
        <Pressable
          onPress={props.onToggleRecording}
          disabled={props.status === 'thinking'}
          accessibilityRole="button"
          accessibilityLabel={props.status === 'recording' ? 'Terminar de hablar' : 'Preguntar por voz'}
          accessibilityState={{ disabled: props.status === 'thinking' }}
          style={[styles.control, { backgroundColor: palette.cta, opacity: props.status === 'thinking' ? 0.6 : 1 }]}
        >
          <LucideIcon name={props.status === 'recording' ? 'Square' : 'Mic'} size={22} color="#ffffff" />
        </Pressable>
        <Pressable
          onPress={() => setExpanded(!expanded)}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Contraer chat de voz' : 'Expandir chat de voz'}
          accessibilityState={{ expanded }}
          style={styles.control}
        >
          <View style={{ transform: [{ rotate: expanded ? '0deg' : '180deg' }] }}>
            <LucideIcon name="ChevronDown" size={22} color={palette.ink} />
          </View>
        </Pressable>
        <Pressable
          onPress={props.onClose}
          accessibilityRole="button"
          accessibilityLabel="Cerrar conversación de voz"
          style={styles.control}
        >
          <LucideIcon name="X" size={22} color={palette.ink} />
        </Pressable>
      </View>
      {expanded ? (
        <View style={styles.body}>
          <Text style={[styles.caption, { color: palette.ink }]} numberOfLines={3}>
            {props.error || (props.status === 'recording'
              ? 'Habla con calma. Tu pantalla sigue disponible.'
              : props.status === 'thinking'
                ? 'Puedes seguir usando la app mientras preparo tu respuesta.'
                : props.response || 'Pregunta cuando quieras. Tú tienes el control.')}
          </Text>
          <View style={styles.footer}>
            <View
              style={styles.waves}
              importantForAccessibility="no-hide-descendants"
              accessibilityElementsHidden
            >
              {Array.from({ length: 7 }, (_, index) => (
                <VoicePulse key={index} index={index} color={palette.accent} active={active} reduceMotion={props.reduceMotion} />
              ))}
            </View>
            <Pressable
              onPress={props.onOpenConversation}
              disabled={props.status === 'recording'}
              accessibilityRole="button"
              accessibilityLabel="Ver conversación completa"
              accessibilityState={{ disabled: props.status === 'recording' }}
              style={styles.details}
            >
              <Text style={[styles.detailsText, { color: palette.ink }]}>
                {props.status === 'recording' ? 'Toca detener al terminar' : 'Ver conversación'}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  widget: {
    position: 'absolute', left: 16, right: 16, padding: 8, borderWidth: 1.5,
    elevation: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12, shadowRadius: 6,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  flower: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontFamily: FONTS.sansSemiBold, fontSize: 18, lineHeight: 24 },
  control: { minWidth: 52, minHeight: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 12, paddingTop: 12 },
  caption: { fontFamily: FONTS.sans, fontSize: 18, lineHeight: 25 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  waves: { flexDirection: 'row', height: 30, gap: 4, alignItems: 'center' },
  wave: { width: 4, borderRadius: 2 },
  details: { minHeight: 52, justifyContent: 'center', flexShrink: 1 },
  detailsText: { fontFamily: FONTS.sansSemiBold, fontSize: 16, textDecorationLine: 'underline' },
});
