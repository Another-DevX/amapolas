import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { AudioModule, RecordingPresets, useAudioRecorder } from 'expo-audio';
import { File } from 'expo-file-system';
import { useRouter } from 'expo-router';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BigButton } from '../components/BigButton';
import { ListRow } from '../components/ListRow';
import { LucideIcon } from '../components/LucideIcon';
import { FONTS, getPalette, type EnvMode } from '../theme/tokens';
import { hapticLight } from '../utils/haptics';
import { useFlowerGuideInternal } from './FlowerGuideContext';
import { askGuideAudio, askGuideText } from './guideApi';
import { GuideCursorOverlay } from './GuideCursorOverlay';
import {
  getLocalQuickOptions,
  getOfflineFallbackAnswer,
  SCREEN_GUIDE_TITLE,
  type LocalQuickOption,
} from './localScripts';
import { speakWithNeuralTts, stopNeuralTts } from './neuralTts';
import {
  PoppyAvatarCall,
  SiriEdgeGlow,
  type PoppyAvatarMode,
} from './PoppyAvatarCall';
import { PoppyIcon } from './PoppyIcon';
import { screenIdToCheckpoint } from './practiceTours';
import { isForbiddenGuideTarget } from './safety';
import { shouldOfferGuideTransition } from './guideTransitions';
import { VoiceChatWidget } from './VoiceChatWidget';
import { getTransactionHint } from './transactionHints';
import type { GuideScreenId, NormalizedGuideReply, PendingFill, TargetRect } from './types';

const MAX_RECORDING_MS = 15_000;
const HANDS_FREE_RECORDING_MS = 6_500;

/**
 * Exact waveform bar heights ported from Amapolas-A37/views.cjs `voice`.
 */
const WAVEFORM_BARS = Array.from({ length: 25 }, (_, idx) => {
  const i = idx - 12;
  return Math.round(12 + Math.abs(Math.cos(i * 2.1)) * 68 * (1 - Math.abs(i) / 13));
});

/**
 * Animated recording waveform bars. Reduction of motion keeps the bars static.
 */
const WaveformBar: React.FC<{
  height: number;
  index: number;
  color: string;
  reduceMotion: boolean;
}> = ({ height, index, color, reduceMotion }) => {
  const scaleY = useSharedValue(1);

  useEffect(() => {
    cancelAnimation(scaleY);
    if (reduceMotion) {
      scaleY.value = 1;
      return;
    }
    const peak = index % 2 === 0 ? 1 : 0.82;
    const duration = 360 + (index % 5) * 90;
    scaleY.value = withDelay(
      index * 35,
      withRepeat(
        withSequence(
          withTiming(peak, { duration, easing: Easing.inOut(Easing.sin) }),
          withTiming(0.32, { duration, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );
    return () => cancelAnimation(scaleY);
  }, [index, reduceMotion, scaleY]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scaleY: scaleY.value }],
  }));

  return (
    <Animated.View
      style={[styles.waveBar, { height, backgroundColor: color }, animatedStyle]}
    />
  );
};

/**
 * Transparent touch guard: while a guide signal is active, only the highlighted
 * target (plus guide controls rendered above this layer) can receive touches.
 */
const FocusBlockers: React.FC<{ rect: TargetRect; padding?: number }> = ({
  rect,
  padding = 4,
}) => {
  const topHeight = Math.max(0, rect.y - padding);
  const leftWidth = Math.max(0, rect.x - padding);
  const holeTop = Math.max(0, rect.y - padding);
  const holeHeight = rect.height + padding * 2;
  const rightLeft = rect.x + rect.width + padding;
  const bottomTop = rect.y + rect.height + padding;
  const swallow = () => true;

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="box-none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <View
        style={[styles.focusBlocker, { top: 0, left: 0, right: 0, height: topHeight }]}
        onStartShouldSetResponder={swallow}
      />
      <View
        style={[
          styles.focusBlocker,
          { top: holeTop, left: 0, width: leftWidth, height: holeHeight },
        ]}
        onStartShouldSetResponder={swallow}
      />
      <View
        style={[
          styles.focusBlocker,
          { top: holeTop, left: rightLeft, right: 0, height: holeHeight },
        ]}
        onStartShouldSetResponder={swallow}
      />
      <View
        style={[
          styles.focusBlocker,
          { top: bottomTop, left: 0, right: 0, bottom: 0 },
        ]}
        onStartShouldSetResponder={swallow}
      />
    </View>
  );
};

export interface FlowerGuideOverlayProps {
  env?: EnvMode;
  userId?: string;
  apiBaseUrl?: string;
  onSwitchEnv?: (nextEnv: EnvMode) => Promise<void> | void;
}

export const FlowerGuideOverlay: React.FC<FlowerGuideOverlayProps> = ({
  env = 'real',
  userId,
  apiBaseUrl,
  onSwitchEnv,
}) => {
  const {
    state,
    dispatch,
    reduceMotion,
    getTargetRect,
    getFieldHandler,
    nextRequestId,
    practiceTour,
    startPracticeTour,
    nextPracticeStep,
    prevPracticeStep,
    exitPracticeTour,
    preferences,
    setPreference,
  } = useFlowerGuideInternal();

  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const palette = getPalette(env);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [questionText, setQuestionText] = useState('');
  const [showTextInput, setShowTextInput] = useState(false);
  const [isEditingFill, setIsEditingFill] = useState(false);
  const [editFillDraft, setEditFillDraft] = useState('');
  const [floatingTip, setFloatingTip] = useState<string | null>(null);
  const [showTransitionPrompt, setShowTransitionPrompt] = useState(false);
  const [voiceErrorNote, setVoiceErrorNote] = useState<string | null>(null);
  const [recordCountdownSec, setRecordCountdownSec] = useState<number | null>(null);
  const [compactVoice, setCompactVoice] = useState(false);
  const [dismissedHintScreen, setDismissedHintScreen] = useState<GuideScreenId | null>(null);

  useEffect(() => {
    setDismissedHintScreen(null);
  }, [state.screenId]);

  const recordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoListenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSpokenTourKeyRef = useRef<string | null>(null);
  const lastTourNavigationKeyRef = useRef<string | null>(null);
  const lastTourDemoFillKeyRef = useRef<string | null>(null);
  const pendingNavPointerRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const startRecordingRef = useRef<() => Promise<void>>(async () => {});
  const handsFreeRef = useRef(state.handsFreeMode);
  const practiceTourRef = useRef(practiceTour);
  const prevScreenRef = useRef<{ screenId: GuideScreenId; hadSignal: boolean }>({
    screenId: state.screenId,
    hadSignal: false,
  });

  useEffect(() => {
    handsFreeRef.current = state.handsFreeMode;
  }, [state.handsFreeMode]);

  useEffect(() => {
    practiceTourRef.current = practiceTour;
  }, [practiceTour]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      setKeyboardHeight(e.endCoordinates?.height ?? 0);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) {
        clearTimeout(recordTimerRef.current);
      }
      if (countdownIntervalRef.current) {
        clearInterval(countdownIntervalRef.current);
      }
      if (autoListenTimerRef.current) {
        clearTimeout(autoListenTimerRef.current);
      }
      abortControllerRef.current?.abort();
      stopNeuralTts();
    };
  }, []);

  const speakText = useCallback(
    (text: string, options?: { autoListenAfter?: boolean }) => {
      if (autoListenTimerRef.current) {
        clearTimeout(autoListenTimerRef.current);
        autoListenTimerRef.current = null;
      }
      stopNeuralTts();
      if (!preferences.readAloud || !text.trim()) {
        return;
      }
      void speakWithNeuralTts(text, {
        baseUrl: apiBaseUrl,
        onStart: () => dispatch({ type: 'SET_SPEAKING', speaking: true }),
        onDone: () => dispatch({ type: 'SET_SPEAKING', speaking: false }),
        onFinish: () => {
          if (
            options?.autoListenAfter &&
            handsFreeRef.current &&
            practiceTourRef.current
          ) {
            // 700ms post-speech cooldown prevents emulator speaker echo from looping back into Whisper
            autoListenTimerRef.current = setTimeout(() => {
              if (handsFreeRef.current && practiceTourRef.current) {
                void startRecordingRef.current();
              }
            }, 700);
          }
        },
      });
    },
    [apiBaseUrl, dispatch, preferences.readAloud],
  );

  const stopSpeech = useCallback(() => {
    if (autoListenTimerRef.current) {
      clearTimeout(autoListenTimerRef.current);
      autoListenTimerRef.current = null;
    }
    stopNeuralTts();
    dispatch({ type: 'SET_SPEAKING', speaking: false });
  }, [dispatch]);

  // Clear every transient piece of UI/async work so leaving a step or a screen
  // never leaves a finished-looking instruction or stale bubble behind.
  const clearTransientGuideUi = useCallback(() => {
    if (recordTimerRef.current) {
      clearTimeout(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    if (autoListenTimerRef.current) {
      clearTimeout(autoListenTimerRef.current);
      autoListenTimerRef.current = null;
    }
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    pendingNavPointerRef.current = null;
    setRecordCountdownSec(null);
    setVoiceErrorNote(null);
    setFloatingTip(null);
    setShowTransitionPrompt(false);
  }, []);

  // Speak each guided-practice step once.
  useEffect(() => {
    if (!practiceTour) {
      lastSpokenTourKeyRef.current = null;
      lastTourNavigationKeyRef.current = null;
      lastTourDemoFillKeyRef.current = null;
      return;
    }
    const step = practiceTour.steps[practiceTour.stepIndex];
    if (!step) return;

    const tourKey = `${practiceTour.stepIndex}:${step.checkpoint}:${step.targetId ?? ''}`;
    if (lastSpokenTourKeyRef.current === tourKey) {
      return;
    }
    lastSpokenTourKeyRef.current = tourKey;

    if (step.spokenText) {
      speakText(step.spokenText, { autoListenAfter: false });
    }
  }, [practiceTour, speakText]);

  // Navigate, fill demo values and keep the signal visible once the target
  // screen has mounted and registered its allowed targets.
  useEffect(() => {
    if (!practiceTour) return;
    const step = practiceTour.steps[practiceTour.stepIndex];
    if (!step) return;

    const tourKey = `${practiceTour.stepIndex}:${step.checkpoint}:${step.targetId ?? ''}`;

    if (step.route && state.screenId !== step.checkpoint) {
      if (lastTourNavigationKeyRef.current !== tourKey) {
        lastTourNavigationKeyRef.current = tourKey;
        router.replace(step.route as never);
      }
      return;
    }

    if (
      step.demoFill &&
      !isForbiddenGuideTarget(step.demoFill.field) &&
      lastTourDemoFillKeyRef.current !== tourKey
    ) {
      const handler = getFieldHandler(step.demoFill.field);
      if (handler) {
        handler.setValue(step.demoFill.value);
        lastTourDemoFillKeyRef.current = tourKey;
      }
    }

    if (step.targetId && !isForbiddenGuideTarget(step.targetId)) {
      if (
        state.allowedTargets.includes(step.targetId) &&
        state.activePointerTargetId !== step.targetId
      ) {
        dispatch({ type: 'SET_POINTER', targetId: step.targetId });
      }
    }
  }, [
    dispatch,
    getFieldHandler,
    practiceTour,
    router,
    state.activePointerTargetId,
    state.allowedTargets,
    state.screenId,
  ]);

  // Apply a pointer requested together with a navigation once the destination
  // screen has registered its allowed targets (avoids race with screen mount).
  useEffect(() => {
    const pending = pendingNavPointerRef.current;
    if (!pending) return;
    if (state.isOpen) return;
    if (!state.allowedTargets.includes(pending)) return;
    pendingNavPointerRef.current = null;
    dispatch({ type: 'SET_POINTER', targetId: pending });
  }, [dispatch, state.allowedTargets, state.isOpen, state.screenId]);

  // Keep the sheet in control when it opens (e.g. shake-to-open).
  useEffect(() => {
    if (state.isOpen && showTransitionPrompt) {
      setShowTransitionPrompt(false);
    }
  }, [showTransitionPrompt, state.isOpen]);

  // When the user follows a highlighted signal and the screen changes, the old
  // instruction is done. Clear it and offer "Continuar" or "Parar aquí".
  useEffect(() => {
    const nextHadSignal =
      !practiceTour && Boolean(floatingTip || state.activePointerTargetId);
    const prev = prevScreenRef.current;
    if (prev.screenId === state.screenId) {
      prevScreenRef.current = { screenId: state.screenId, hadSignal: nextHadSignal };
      return;
    }
    const hadActiveSignal = prev.hadSignal;
    prevScreenRef.current = { screenId: state.screenId, hadSignal: false };

    if (
      !shouldOfferGuideTransition({
        previousScreenId: prev.screenId,
        nextScreenId: state.screenId,
        hadActiveSignal,
        inPracticeTour: Boolean(practiceTour),
        hasPendingNavPointer: Boolean(pendingNavPointerRef.current),
      })
    ) {
      return;
    }

    stopSpeech();
    clearTransientGuideUi();
    dispatch({ type: 'CLEAR_POINTER' });
    dispatch({ type: 'CLEAR_CONVERSATION' });
    setShowTransitionPrompt(true);
  }, [
    clearTransientGuideUi,
    dispatch,
    floatingTip,
    practiceTour,
    state.activePointerTargetId,
    state.screenId,
    stopSpeech,
  ]);

  const handleContinueAfterTransition = useCallback(() => {
    hapticLight();
    setShowTransitionPrompt(false);
    dispatch({ type: 'CLEAR_CONVERSATION' });
    dispatch({ type: 'OPEN_GUIDE' });
  }, [dispatch]);

  const handleStopAfterTransition = useCallback(() => {
    hapticLight();
    stopSpeech();
    clearTransientGuideUi();
    dispatch({ type: 'CLEAR_POINTER' });
    dispatch({ type: 'CLOSE_GUIDE' });
    dispatch({ type: 'CLEAR_CONVERSATION' });
  }, [clearTransientGuideUi, dispatch, stopSpeech]);

  const handleNormalizedReply = useCallback(
    (requestId: number, reply: NormalizedGuideReply) => {
      let pendingFill: PendingFill | null = null;

      if (
        reply.suggestedFill &&
        !isForbiddenGuideTarget(reply.suggestedFill.field) &&
        state.allowedFields.includes(reply.suggestedFill.field)
      ) {
        const handler = getFieldHandler(reply.suggestedFill.field);
        if (handler) {
          pendingFill = {
            field: reply.suggestedFill.field,
            newValue: reply.suggestedFill.newValue,
            previousValue: handler.getValue(),
          };
        }
      }

      const willNavigate = Boolean(reply.navigateRoute);

      dispatch({
        type: 'RECEIVE_RESPONSE',
        requestId,
        responseText: reply.responseText,
        transcript: reply.transcript,
        pointerTargetId: willNavigate ? null : reply.pointerTargetId,
        navigateRoute: reply.navigateRoute ?? null,
        suggestedReplies: reply.suggestedReplies,
        clarificationPrompt: reply.clarificationPrompt,
        pendingFill,
        source: reply.source,
      });

      if (reply.navigateRoute) {
        try {
          router.push(reply.navigateRoute as never);
        } catch {
          // ignore invalid route
        }
        if (reply.pointerTargetId && !isForbiddenGuideTarget(reply.pointerTargetId)) {
          pendingNavPointerRef.current = reply.pointerTargetId;
        }
      } else if (reply.pointerTargetId && !isForbiddenGuideTarget(reply.pointerTargetId)) {
        if (!practiceTourRef.current) {
          if (!pendingFill) {
            setFloatingTip(reply.responseText);
            setShowTransitionPrompt(false);
            prevScreenRef.current = { ...prevScreenRef.current, hadSignal: true };
            dispatch({ type: 'CLOSE_GUIDE' });
          }
        }
      }

      speakText(reply.responseText, {
        autoListenAfter: Boolean(practiceTourRef.current),
      });
    },
    [dispatch, getFieldHandler, router, speakText, state.allowedFields],
  );

  const handleQuickOption = useCallback(
    (option: LocalQuickOption) => {
      const requestId = nextRequestId();
      dispatch({ type: 'START_REQUEST', requestId });
      dispatch({
        type: 'RECEIVE_RESPONSE',
        requestId,
        responseText: option.responseText,
        pointerTargetId: option.targetId ?? null,
        source: 'local',
      });
      if (option.targetId && !isForbiddenGuideTarget(option.targetId)) {
        setFloatingTip(option.responseText);
        setShowTransitionPrompt(false);
        prevScreenRef.current = { ...prevScreenRef.current, hadSignal: true };
        dispatch({ type: 'CLOSE_GUIDE' });
      } else if (!option.targetId) {
        setCompactVoice(true);
        dispatch({ type: 'CLOSE_GUIDE' });
      }
      speakText(option.responseText);
    },
    [dispatch, nextRequestId, speakText],
  );

  const sendConversationalPrompt = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed) {
        return;
      }

      stopSpeech();
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const nextHistory = [
        ...state.conversationHistory,
        { role: 'user' as const, content: trimmed },
      ].slice(-6);
      dispatch({ type: 'APPEND_TURN', turn: { role: 'user', content: trimmed } });

      const requestId = nextRequestId();
      dispatch({ type: 'START_REQUEST', requestId });

      try {
        const reply = await askGuideText({
          baseUrl: apiBaseUrl,
          env,
          userId,
          screenId: state.screenId,
          question: trimmed,
          allowedTargets: state.allowedTargets,
          allowedFields: state.allowedFields,
          history: nextHistory,
          practiceMode: Boolean(practiceTourRef.current) || env === 'practica',
          signal: controller.signal,
        });
        handleNormalizedReply(requestId, {
          ...reply,
          transcript: reply.transcript ?? trimmed,
        });
        setQuestionText('');
      } catch {
        const fallback = getOfflineFallbackAnswer(state.screenId, trimmed);
        handleNormalizedReply(requestId, fallback);
      }
    },
    [
      apiBaseUrl,
      dispatch,
      env,
      handleNormalizedReply,
      nextRequestId,
      state.allowedFields,
      state.allowedTargets,
      state.conversationHistory,
      state.screenId,
      stopSpeech,
      userId,
    ],
  );

  const handleAskText = useCallback(async () => {
    await sendConversationalPrompt(questionText);
  }, [questionText, sendConversationalPrompt]);

  const clearRecordTimers = useCallback(() => {
    if (recordTimerRef.current) {
      clearTimeout(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (countdownIntervalRef.current) {
      clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
    setRecordCountdownSec(null);
  }, []);

  const stopRecordingAndSend = useCallback(async () => {
    clearRecordTimers();

    dispatch({ type: 'STOP_RECORDING' });

    let audioUri: string | null = null;
    try {
      await recorder.stop();
      const statusUrl =
        typeof recorder.getStatus === 'function' ? recorder.getStatus()?.url : null;
      audioUri = recorder.uri ?? statusUrl ?? null;
    } catch {
      audioUri = recorder.uri ?? null;
    }

    if (audioUri && audioUri.startsWith('/')) {
      audioUri = `file://${audioUri}`;
    }

    if (!audioUri) {
      setVoiceErrorNote('No pude conectar el micrófono o el servidor de voz.');
      return;
    }

    setVoiceErrorNote(null);
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const requestId = nextRequestId();
    dispatch({ type: 'START_REQUEST', requestId });

    try {
      const reply = await askGuideAudio({
        baseUrl: apiBaseUrl,
        env,
        userId,
        screenId: state.screenId,
        audioUri,
        allowedTargets: state.allowedTargets,
        allowedFields: state.allowedFields,
        history: state.conversationHistory,
        practiceMode: Boolean(practiceTourRef.current) || env === 'practica',
        signal: controller.signal,
      });
      handleNormalizedReply(requestId, reply);
    } catch (err) {
      console.warn('[guide] recording error:', err);
      setVoiceErrorNote('No pude conectar el micrófono o el servidor de voz.');
      dispatch({
        type: 'RECEIVE_RESPONSE',
        requestId,
        responseText:
          'No pude conectar el micrófono o el servidor de voz. Puedes escribir tu pregunta o elegir una opción rápida.',
        source: 'local_fallback',
      });
    } finally {
      try {
        if (audioUri) {
          const tempFile = new File(audioUri);
          if (tempFile.exists) {
            tempFile.delete();
          }
        }
      } catch {
        // Ignore cleanup errors; backend also deletes audio after processing
      }
    }
  }, [
    apiBaseUrl,
    dispatch,
    env,
    handleNormalizedReply,
    nextRequestId,
    recorder,
    state.allowedFields,
    state.allowedTargets,
    state.conversationHistory,
    state.screenId,
    userId,
  ]);

  const cancelRecording = useCallback(async () => {
    clearRecordTimers();
    dispatch({ type: 'STOP_RECORDING' });
    try {
      await recorder.stop();
    } catch {
      // ignore
    }
  }, [clearRecordTimers, dispatch, recorder]);

  const startRecording = useCallback(async () => {
    stopNeuralTts();
    stopSpeech();
    clearRecordTimers();
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        const requestId = nextRequestId();
        dispatch({ type: 'START_REQUEST', requestId });
        dispatch({
          type: 'RECEIVE_RESPONSE',
          requestId,
          responseText:
            'Sin permiso de voz. Puedes escribir tu pregunta o elegir una opción de ayuda.',
          source: 'local',
        });
        return;
      }

      setVoiceErrorNote(null);
      setCompactVoice(true);
      setFloatingTip(null);
      setShowTransitionPrompt(false);
      Keyboard.dismiss();
      // Collapse before recording: CLOSE_GUIDE intentionally stops recording state.
      dispatch({ type: 'CLOSE_GUIDE' });
      dispatch({ type: 'CLEAR_POINTER' });
      await AudioModule.setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      dispatch({ type: 'START_RECORDING' });
      await recorder.prepareToRecordAsync();
      recorder.record();

      const durationMs = handsFreeRef.current ? HANDS_FREE_RECORDING_MS : MAX_RECORDING_MS;
      const endsAt = Date.now() + durationMs;
      setRecordCountdownSec(Math.ceil(durationMs / 1000));
      countdownIntervalRef.current = setInterval(() => {
        const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
        setRecordCountdownSec(remaining);
      }, 500);

      recordTimerRef.current = setTimeout(() => {
        void stopRecordingAndSend();
      }, durationMs);
    } catch (err) {
      console.warn('[guide] recording error:', err);
      clearRecordTimers();
      dispatch({ type: 'STOP_RECORDING' });
      setVoiceErrorNote('No pude conectar el micrófono o el servidor de voz.');
    }
  }, [clearRecordTimers, dispatch, nextRequestId, recorder, stopRecordingAndSend, stopSpeech]);

  useEffect(() => {
    startRecordingRef.current = startRecording;
  }, [startRecording]);

  const handleToggleRecording = useCallback(async () => {
    if (state.status === 'recording') {
      await stopRecordingAndSend();
      return;
    }
    await startRecording();
  }, [startRecording, state.status, stopRecordingAndSend]);

  const handleApplyPendingFill = useCallback(() => {
    if (!state.pendingFill) {
      return;
    }
    const { field, newValue } = state.pendingFill;
    if (isForbiddenGuideTarget(field) || !state.allowedFields.includes(field)) {
      dispatch({ type: 'DISCARD_PENDING_FILL' });
      return;
    }
    const handler = getFieldHandler(field);
    if (handler) {
      handler.setValue(newValue);
    }
    dispatch({ type: 'APPLY_PENDING_FILL' });
    setIsEditingFill(false);
  }, [dispatch, getFieldHandler, state.allowedFields, state.pendingFill]);

  const handleUndoLastFill = useCallback(() => {
    if (!state.lastAppliedFill) {
      return;
    }
    const { field, previousValue } = state.lastAppliedFill;
    const handler = getFieldHandler(field);
    if (handler) {
      handler.setValue(previousValue);
    }
    dispatch({ type: 'UNDO_LAST_FILL' });
  }, [dispatch, getFieldHandler, state.lastAppliedFill]);

  const handleStartEditFill = useCallback(() => {
    if (!state.pendingFill) {
      return;
    }
    setEditFillDraft(state.pendingFill.newValue);
    setIsEditingFill(true);
  }, [state.pendingFill]);

  const handleConfirmEditFill = useCallback(() => {
    dispatch({ type: 'EDIT_PENDING_FILL', newValue: editFillDraft });
    setIsEditingFill(false);
  }, [dispatch, editFillDraft]);

  // Hide completely during external protected views (e.g. Google OAuth / consent)
  if (state.isExternalProtectedView) {
    return null;
  }

  const activeRect = state.activePointerTargetId
    ? getTargetRect(state.activePointerTargetId)
    : null;
  const quickOptions = getLocalQuickOptions(state.screenId);
  const transactionHint = getTransactionHint(state.screenId);
  const sheetTitle = SCREEN_GUIDE_TITLE[state.screenId] ?? '¿Qué necesitas?';
  const bottomOffset = Math.max(insets.bottom, 10) + keyboardHeight;
  const sheetMaxHeight = Math.max(280, Math.min(540, windowHeight - bottomOffset - 130));

  const avatarMode: PoppyAvatarMode =
    state.status === 'recording'
      ? 'listening'
      : state.status === 'speaking'
        ? 'speaking'
        : state.status === 'thinking'
          ? 'thinking'
          : 'idle';
  const showAvatarCall = !practiceTour && !compactVoice && avatarMode !== 'idle';

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Subtle Siri-style screen-edge luminous glow when listening or speaking */}
      {showAvatarCall ? (
        <SiriEdgeGlow env={env} mode={avatarMode} reduceMotion={reduceMotion} />
      ) : null}

      {/* Fullscreen visual pointer overlay — NEVER captures touches */}
      {preferences.showGuideVisual ? (
        <GuideCursorOverlay
          rect={activeRect}
          reduceMotion={reduceMotion}
          env={env}
        />
      ) : null}

      {/* Touch guard: while a signal is active, only the pointed target is clickable */}
      {activeRect && state.activePointerTargetId && !state.isOpen && !compactVoice ? (
        <FocusBlockers rect={activeRect} />
      ) : null}

      {/* Floating Video-Call PiP Avatar ("Amapola") */}
      {showAvatarCall ? (
        <View
          style={{
            position: 'absolute',
            top: insets.top + 104,
            right: 14,
            zIndex: 45,
          }}
          pointerEvents="box-none"
        >
          <PoppyAvatarCall
            env={env}
            mode={avatarMode}
            reduceMotion={reduceMotion}
            onPress={() => {
              hapticLight();
              void handleToggleRecording();
            }}
          />
        </View>
      ) : null}

      {/* Pre-scripted Interactive Guided Practice Dock */}
      {!state.isOpen && practiceTour ? (
        (() => {
          const currentStep = practiceTour.steps[practiceTour.stepIndex];
          const isLastStep = practiceTour.stepIndex >= practiceTour.steps.length - 1;
          const stepNumber = practiceTour.stepIndex + 1;
          const totalSteps = practiceTour.steps.length;

          const handleExitPractice = () => {
            hapticLight();
            stopSpeech();
            void cancelRecording();
            clearTransientGuideUi();
            prevScreenRef.current = {
              screenId: prevScreenRef.current.screenId,
              hadSignal: false,
            };
            const returnEnv = practiceTour.returnEnv;
            exitPracticeTour();
            router.replace('/(app)');
            if (returnEnv === 'real' && env !== 'real') {
              void onSwitchEnv?.('real');
            }
          };

          const handleAdvanceStep = () => {
            hapticLight();
            stopSpeech();
            if (isLastStep) {
              handleExitPractice();
            } else {
              nextPracticeStep();
            }
          };

          // Subtle escape hatch once the tour has advanced: both options dismiss
          // Amapola; "Volver" also returns to the previous screen.
          const handleLeaveTour = (mode: 'previous' | 'stay') => {
            hapticLight();
            stopSpeech();
            void cancelRecording();
            clearTransientGuideUi();
            prevScreenRef.current = {
              screenId: prevScreenRef.current.screenId,
              hadSignal: false,
            };
            const prevRoute =
              practiceTour.steps[Math.max(0, practiceTour.stepIndex - 1)]?.route;
            exitPracticeTour();
            if (mode === 'previous' && prevRoute) {
              router.replace(prevRoute as never);
            }
            // "Quedarme aquí": only dismiss Amapola and stay on the current screen.
          };

          return (
            <View
              style={[
                styles.practiceHud,
                {
                  bottom: bottomOffset + 12,
                  backgroundColor: palette.bg,
                  borderColor: palette.line,
                },
              ]}
            >
              <View style={styles.practiceHudHeader}>
                <View
                  style={[
                    styles.practiceAvatar,
                    { backgroundColor: palette.soft, borderColor: palette.line },
                  ]}
                >
                  <PoppyIcon env={env} size={32} />
                </View>
                <View style={styles.practiceHeaderText}>
                  <Text
                    style={[styles.practiceStepText, { color: palette.accent }]}
                    maxFontSizeMultiplier={2}
                  >
                    Paso {stepNumber} de {totalSteps}
                  </Text>
                  <Text
                    style={[styles.practiceStatusText, { color: palette.ink }]}
                    maxFontSizeMultiplier={2}
                    accessibilityLiveRegion="polite"
                  >
                    {avatarMode === 'speaking'
                      ? 'Amapola habla'
                      : avatarMode === 'listening'
                        ? 'Amapola escucha'
                        : avatarMode === 'thinking'
                          ? 'Amapola piensa'
                          : 'Guía de práctica'}
                  </Text>
                </View>
                <Pressable
                  onPress={handleExitPractice}
                  accessibilityRole="button"
                  accessibilityLabel="Salir de práctica"
                  style={styles.practiceExitBtn}
                >
                  <Text
                    style={[styles.practiceExitText, { color: palette.ink }]}
                    maxFontSizeMultiplier={2}
                  >
                    Salir
                  </Text>
                </Pressable>
              </View>

              <Text
                style={[styles.practiceHudBody, { color: palette.ink }]}
                numberOfLines={3}
                maxFontSizeMultiplier={2}
                accessibilityLiveRegion="polite"
              >
                {voiceErrorNote
                  ? voiceErrorNote
                  : state.status === 'recording'
                    ? recordCountdownSec !== null
                      ? `Escuchando (${recordCountdownSec}s)`
                      : 'Escuchando'
                    : state.status === 'thinking'
                      ? 'Pensando'
                      : state.responseText ?? currentStep?.spokenText}
              </Text>

              <View style={styles.practicePillRow}>
                {practiceTour.stepIndex > 0 ? (
                  <Pressable
                    onPress={() => {
                      hapticLight();
                      stopSpeech();
                      prevPracticeStep();
                    }}
                    style={[
                      styles.practicePillSecondary,
                      { borderColor: palette.line, width: 52, flex: 0, paddingHorizontal: 0 },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel="Paso anterior"
                  >
                    <LucideIcon name="ArrowLeft" size={20} color={palette.ink} />
                  </Pressable>
                ) : null}

                <Pressable
                  onPress={handleAdvanceStep}
                  style={[
                    styles.practicePillPrimary,
                    { backgroundColor: palette.cta, flexDirection: 'row', gap: 6 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={currentStep?.nextLabel ?? 'Siguiente'}
                >
                  <Text style={styles.practicePillPrimaryText}>
                    {currentStep?.nextLabel ?? 'Siguiente'}
                  </Text>
                  {!isLastStep ? (
                    <LucideIcon name="ChevronRight" size={20} color="#ffffff" />
                  ) : null}
                </Pressable>

                <Pressable
                  onPress={() => {
                    hapticLight();
                    void handleToggleRecording();
                  }}
                  style={[
                    styles.practicePillSecondary,
                    {
                      borderColor:
                        state.status === 'recording' ? palette.accent : palette.line,
                      backgroundColor:
                        state.status === 'recording' ? palette.accent : palette.light,
                      width: 52,
                      flex: 0,
                      paddingHorizontal: 0,
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={
                    state.status === 'recording' ? 'Enviar pregunta por voz' : 'Preguntar por voz'
                  }
                >
                  <LucideIcon
                    name={state.status === 'recording' ? 'Square' : 'Mic'}
                    size={20}
                    color={state.status === 'recording' ? '#ffffff' : palette.ink}
                  />
                </Pressable>
              </View>

              {practiceTour.stepIndex > 0 ? (
                <View style={styles.practiceSoftRow}>
                  <Pressable
                    onPress={() => handleLeaveTour('previous')}
                    style={styles.practiceSoftBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Volver a la pantalla anterior y ocultar a Amapola"
                    testID="practice-leave-back"
                  >
                    <Text
                      style={[styles.practiceSoftText, { color: palette.textMuted }]}
                      maxFontSizeMultiplier={2}
                    >
                      Volver
                    </Text>
                  </Pressable>
                  <Text
                    style={[styles.practiceSoftDot, { color: palette.textMuted }]}
                    importantForAccessibility="no"
                  >
                    ·
                  </Text>
                  <Pressable
                    onPress={() => handleLeaveTour('stay')}
                    style={styles.practiceSoftBtn}
                    accessibilityRole="button"
                    accessibilityLabel="Quedarme en esta pantalla y ocultar a Amapola"
                    testID="practice-leave-stay"
                  >
                    <Text
                      style={[styles.practiceSoftText, { color: palette.textMuted }]}
                      maxFontSizeMultiplier={2}
                    >
                      Quedarme aquí
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          );
        })()
      ) : null}

      {/* Post-navigation choice: continue with Amapola or stop cleanly here */}
      {!state.isOpen && !practiceTour && !compactVoice && showTransitionPrompt ? (
        <View
          style={[
            styles.transitionCard,
            {
              bottom: bottomOffset + 104,
              backgroundColor: palette.soft,
              borderColor: palette.line,
            },
          ]}
        >
          <Text
            style={[styles.transitionTitle, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
          >
            ¿Seguimos con Amapola?
          </Text>
          <View style={styles.transitionActions}>
            <Pressable
              onPress={handleContinueAfterTransition}
              style={[styles.transitionBtn, { backgroundColor: palette.cta }]}
              accessibilityRole="button"
              accessibilityLabel="Continuar con la guía Amapola"
              testID="guide-transition-continue"
            >
              <Text
                style={[styles.transitionBtnText, { color: '#ffffff' }]}
                maxFontSizeMultiplier={2}
              >
                Continuar
              </Text>
            </Pressable>
            <Pressable
              onPress={handleStopAfterTransition}
              style={[
                styles.transitionBtn,
                styles.transitionBtnGhost,
                { backgroundColor: palette.bg, borderColor: palette.line },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Parar aquí y ocultar a Amapola"
              testID="guide-transition-stop"
            >
              <Text
                style={[styles.transitionBtnText, { color: palette.ink }]}
                maxFontSizeMultiplier={2}
              >
                Parar aquí
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Invitation only: no automatic speech, payment authority or blocked touches. */}
      {transactionHint && dismissedHintScreen !== state.screenId &&
        !state.isOpen && !practiceTour && !compactVoice && !floatingTip && !showTransitionPrompt ? (
        <View style={[
          styles.transactionHint,
          { bottom: bottomOffset + 104, backgroundColor: palette.soft, borderColor: palette.line },
        ]}>
          <Pressable
            style={styles.transactionHintMain}
            accessibilityRole="button"
            accessibilityLabel={`${transactionHint.title}. ${transactionHint.text} Preguntar a Amapola`}
            onPress={() => {
              dispatch({ type: 'CLEAR_CONVERSATION' });
              dispatch({ type: 'OPEN_GUIDE' });
            }}
          >
            <PoppyIcon env={env} size={40} />
            <View style={styles.transactionHintCopy}>
              <Text style={[styles.transactionHintTitle, { color: palette.ink }]}>
                {transactionHint.title}
              </Text>
              <Text style={[styles.transactionHintText, { color: palette.ink }]}>
                {transactionHint.text}
              </Text>
            </View>
          </Pressable>
          <Pressable
            style={styles.voiceToggle}
            accessibilityRole="button"
            accessibilityLabel="Ocultar consejo de Amapola"
            onPress={() => setDismissedHintScreen(state.screenId)}
          >
            <LucideIcon name="X" size={22} color={palette.ink} />
          </Pressable>
        </View>
      ) : null}

      {/* Floating guide speech bubble matching ui.cjs `guide()` */}
      {!state.isOpen && !practiceTour && !compactVoice && floatingTip ? (
        <View
          style={[
            styles.floatingBubble,
            {
              bottom: bottomOffset + 104,
              backgroundColor: palette.soft,
            },
          ]}
        >
          <Pressable
            onPress={() => speakText(floatingTip)}
            accessibilityRole="button"
            accessibilityLabel="Leer indicación en voz alta"
            style={styles.bubbleIcon}
          >
            <LucideIcon name="Volume2" size={24} color={palette.ink} />
          </Pressable>

          <Text
            style={[styles.bubbleText, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
            accessibilityLiveRegion="polite"
          >
            {floatingTip}
          </Text>

          <Pressable
            onPress={() => {
              stopSpeech();
              setFloatingTip(null);
              dispatch({ type: 'CLEAR_POINTER' });
            }}
            accessibilityRole="button"
            accessibilityLabel="Cerrar indicación"
            style={styles.bubbleClose}
          >
            <LucideIcon name="X" size={22} color={palette.ink} />
          </Pressable>
        </View>
      ) : null}

      {/* Voice is a small dock, not a sheet: the task remains visible and usable. */}
      {compactVoice && !state.isOpen && !practiceTour ? (
        <VoiceChatWidget
          env={env}
          status={state.status}
          countdown={recordCountdownSec}
          response={state.responseText}
          error={voiceErrorNote}
          reduceMotion={reduceMotion}
          bottom={bottomOffset + 8}
          onToggleRecording={() => void handleToggleRecording()}
          onOpenConversation={() => {
            setCompactVoice(false);
            dispatch({ type: 'OPEN_GUIDE' });
          }}
          onClose={() => {
            stopSpeech();
            void cancelRecording();
            clearTransientGuideUi();
            setCompactVoice(false);
            dispatch({ type: 'CLEAR_POINTER' });
            dispatch({ type: 'CLEAR_CONVERSATION' });
          }}
        />
      ) : null}

      {/* Expandable guide modal sheet matching views.cjs `¿Qué necesitas?` */}
      {state.isOpen && (
        <View
          style={[
            styles.sheetContainer,
            {
              bottom: bottomOffset + 104,
              maxHeight: sheetMaxHeight,
              backgroundColor: palette.bg,
              borderColor: palette.line,
            },
          ]}
          accessibilityViewIsModal={false}
        >
          <View style={styles.sheetHeader}>
            <Text
              style={[styles.sheetTitle, { color: palette.ink }]}
              accessibilityRole="header"
              maxFontSizeMultiplier={2}
            >
              {state.status === 'recording' ? 'Te escucho' : sheetTitle}
            </Text>

            <Pressable
              onPress={() => {
                if (state.status === 'speaking') {
                  stopSpeech();
                } else {
                  setPreference('readAloud', !preferences.readAloud);
                }
              }}
              style={[styles.voiceToggle, { backgroundColor: palette.light }]}
              accessibilityRole="button"
              accessibilityLabel={preferences.readAloud ? 'Silenciar voz' : 'Activar voz'}
              accessibilityState={{ selected: preferences.readAloud }}
            >
              <LucideIcon
                name={preferences.readAloud ? 'Volume2' : 'VolumeX'}
                size={24}
                color={preferences.readAloud ? palette.ink : palette.accent}
              />
            </Pressable>
          </View>

          {state.status === 'recording' ? (
            /* Exact recording view matching views.cjs `voice` */
            <View style={styles.recordingBody}>
              <View style={styles.waveformRow}>
                {WAVEFORM_BARS.map((h, idx) => (
                  <WaveformBar
                    key={idx}
                    height={h}
                    index={idx}
                    color={palette.accent}
                    reduceMotion={reduceMotion}
                  />
                ))}
              </View>

              <Text
                style={[styles.recordingCaption, { color: palette.ink }]}
                maxFontSizeMultiplier={2}
              >
                Habla cuando quieras.
              </Text>

              <BigButton
                label="Terminar de hablar"
                onPress={() => void stopRecordingAndSend()}
                env={env}
                icon="Square"
              />
              <BigButton
                label="Cancelar"
                onPress={() => void cancelRecording()}
                env={env}
                variant="ghost"
              />
            </View>
          ) : (
            <ScrollView
              style={styles.sheetBody}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Up to 3 local quick options as ListRow with CircleHelp */}
              <View style={styles.quickList}>
                {quickOptions.map((opt, idx) => (
                  <ListRow
                    key={opt.id}
                    title={opt.label}
                    icon="CircleHelp"
                    env={env}
                    onPress={() => handleQuickOption(opt)}
                    hideDivider={idx === quickOptions.length - 1}
                  />
                ))}
              </View>

              {/* Side-by-side outlined Hablar & Escribir buttons */}
              <View style={styles.actionRow}>
                <BigButton
                  label="Hablar"
                  onPress={() => void handleToggleRecording()}
                  env={env}
                  variant="secondary"
                  icon="Mic"
                  style={styles.halfBtn}
                />
                <BigButton
                  label="Escribir"
                  onPress={() => setShowTextInput((prev) => !prev)}
                  env={env}
                  variant="secondary"
                  icon="PenLine"
                  style={styles.halfBtn}
                />
              </View>

              {/* Text input */}
              {showTextInput && (
                <View style={styles.inputRow}>
                  <TextInput
                    value={questionText}
                    onChangeText={setQuestionText}
                    placeholder="Escribe tu pregunta..."
                    placeholderTextColor={palette.ink}
                    style={[
                      styles.textInput,
                      {
                        color: palette.ink,
                        borderColor: palette.line,
                        backgroundColor: palette.light,
                      },
                    ]}
                    returnKeyType="send"
                    onSubmitEditing={() => void handleAskText()}
                  />
                  <Pressable
                    onPress={() => void handleAskText()}
                    style={[styles.sendBtn, { backgroundColor: palette.cta }]}
                    accessibilityRole="button"
                    accessibilityLabel="Pedir ayuda"
                  >
                    <Text style={styles.sendBtnText}>Ir</Text>
                  </Pressable>
                </View>
              )}

              {/* Explicit button to enter pre-scripted Guided Practice Mode */}
              <BigButton
                label="Entrar a modo práctica"
                onPress={() => {
                  void (async () => {
                    const returnEnv = env;
                    stopSpeech();
                    clearTransientGuideUi();
                    prevScreenRef.current = {
                      screenId: prevScreenRef.current.screenId,
                      hadSignal: false,
                    };
                    if (env !== 'practica') {
                      await onSwitchEnv?.('practica');
                    }
                    startPracticeTour(screenIdToCheckpoint(state.screenId), returnEnv);
                  })();
                }}
                env={env}
                variant="secondary"
                icon="CircleHelp"
                style={styles.practiceStartBtn}
              />

              {/* Status / Response */}
              {state.status === 'thinking' && (
                <Text style={[styles.statusText, { color: palette.ink }]}>
                  Pensando…
                </Text>
              )}

              {voiceErrorNote ? (
                <Text style={[styles.voiceErrorText, { color: palette.accent }]}>
                  {voiceErrorNote}
                </Text>
              ) : null}

              {state.transcript ? (
                <Text style={[styles.transcriptText, { color: palette.ink }]}>
                  Escuché: &ldquo;{state.transcript}&rdquo;
                </Text>
              ) : null}

              {state.responseText && (
                <View
                  style={[
                    styles.responseBox,
                    { backgroundColor: palette.soft },
                  ]}
                >
                  <Text style={[styles.responseText, { color: palette.ink }]}>
                    {state.responseText}
                  </Text>
                  {state.clarificationPrompt && (
                    <Text
                      style={[styles.clarificationText, { color: palette.accent }]}
                    >
                      {state.clarificationPrompt}
                    </Text>
                  )}
                </View>
              )}

              {/* Pending fill confirmation card (Aplicar / Corregir / Descartar) */}
              {state.pendingFill && (
                <View
                  style={[
                    styles.fillCard,
                    { backgroundColor: palette.light },
                  ]}
                >
                  <Text style={[styles.fillTitle, { color: palette.ink }]}>
                    Borrador: {state.pendingFill.field}
                  </Text>
                  {isEditingFill ? (
                    <View style={styles.inputRow}>
                      <TextInput
                        value={editFillDraft}
                        onChangeText={setEditFillDraft}
                        style={[
                          styles.textInput,
                          {
                            color: palette.ink,
                            borderColor: palette.line,
                            backgroundColor: palette.bg,
                          },
                        ]}
                      />
                      <Pressable
                        onPress={handleConfirmEditFill}
                        style={[styles.sendBtn, { backgroundColor: palette.cta }]}
                        accessibilityRole="button"
                      >
                        <Text style={styles.sendBtnText}>OK</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <Text style={[styles.fillValue, { color: palette.ink }]}>
                      {state.pendingFill.newValue}
                    </Text>
                  )}

                  <View style={styles.fillActions}>
                    <Pressable
                      onPress={handleApplyPendingFill}
                      style={[styles.fillBtn, { backgroundColor: palette.cta }]}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.fillBtnText, { color: '#ffffff' }]}>
                        Aplicar
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={handleStartEditFill}
                      style={[
                        styles.fillBtn,
                        {
                          backgroundColor: palette.bg,
                          borderColor: palette.cta,
                          borderWidth: 1.5,
                        },
                      ]}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.fillBtnText, { color: palette.ink }]}>
                        Corregir
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => dispatch({ type: 'DISCARD_PENDING_FILL' })}
                      style={[
                        styles.fillBtn,
                        {
                          backgroundColor: palette.soft,
                          borderColor: palette.accent,
                          borderWidth: 1.5,
                        },
                      ]}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.fillBtnText, { color: palette.accent }]}>
                        Descartar
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {/* Undo (Deshacer) for last applied fill */}
              {state.lastAppliedFill && (
                <BigButton
                  label={`Deshacer (${state.lastAppliedFill.field})`}
                  onPress={handleUndoLastFill}
                  env={env}
                  variant="secondary"
                  style={styles.undoBtn}
                />
              )}

              {/* Ghost Cerrar button */}
              <BigButton
                label="Cerrar"
                onPress={() => {
                  stopSpeech();
                  dispatch({ type: 'CLOSE_GUIDE' });
                }}
                env={env}
                variant="ghost"
              />
            </ScrollView>
          )}
        </View>
      )}

      {/* Centered bottom circular poppy badge matching ui.cjs (68x68 circle + "Guía") */}
      {!practiceTour && (!compactVoice || state.isOpen) ? (
        <View
          style={[styles.flowerAnchor, { bottom: bottomOffset }]}
          pointerEvents="box-none"
        >
          <Pressable
            onPress={() => {
              setFloatingTip(null);
              setShowTransitionPrompt(false);
              dispatch({ type: 'TOGGLE_GUIDE' });
            }}
            accessibilityRole="button"
            accessibilityLabel="Guía Amapola"
            accessibilityState={{ expanded: state.isOpen }}
            style={styles.flowerPressable}
          >
            <View
              style={[
                styles.flowerCircle,
                {
                  backgroundColor: palette.light,
                  borderColor: palette.line,
                },
              ]}
            >
              <PoppyIcon env={env} size={46} />
            </View>
            <Text
              style={[styles.flowerLabel, { color: palette.ink }]}
              maxFontSizeMultiplier={1.5}
            >
              Guía
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  transactionHint: {
    position: 'absolute', left: 16, right: 16, borderRadius: 28,
    borderWidth: 1, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 8,
  },
  transactionHintMain: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52,
  },
  transactionHintCopy: { flex: 1, gap: 4 },
  transactionHintTitle: { fontFamily: FONTS.sansBold, fontSize: 18, lineHeight: 24 },
  transactionHintText: { fontFamily: FONTS.sans, fontSize: 18, lineHeight: 25 },
  flowerAnchor: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  flowerPressable: {
    minWidth: 72,
    minHeight: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  flowerCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 4,
  },
  flowerLabel: {
    fontFamily: FONTS.sansBold,
    fontSize: 18,
  },
  floatingBubble: {
    position: 'absolute',
    left: 20,
    right: 20,
    minHeight: 84,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
  },
  bubbleIcon: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubbleText: {
    flex: 1,
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 25,
  },
  bubbleClose: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    maxHeight: 540,
    borderRadius: 24,
    borderWidth: 1.5,
    padding: 18,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sheetTitle: {
    flex: 1,
    fontFamily: FONTS.serifBold,
    fontSize: 25,
    lineHeight: 32,
  },
  voiceToggle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBody: {
    flexGrow: 0,
  },
  quickList: {
    marginBottom: 14,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  halfBtn: {
    flex: 1,
  },
  recordingBody: {
    alignItems: 'center',
    gap: 14,
    paddingVertical: 10,
  },
  waveformRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 84,
    gap: 4,
  },
  waveBar: {
    width: 5,
    borderRadius: 2.5,
  },
  recordingCaption: {
    fontFamily: FONTS.sans,
    fontSize: 19,
    lineHeight: 26,
    textAlign: 'center',
    marginBottom: 4,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  textInput: {
    flex: 1,
    minHeight: 54,
    borderWidth: 1.5,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontFamily: FONTS.sans,
    fontSize: 18,
  },
  sendBtn: {
    minWidth: 56,
    minHeight: 54,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  sendBtnText: {
    fontFamily: FONTS.serifBold,
    fontSize: 18,
    color: '#ffffff',
  },
  statusText: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    fontStyle: 'italic',
    marginBottom: 8,
  },
  responseBox: {
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    gap: 6,
  },
  responseText: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 26,
  },
  clarificationText: {
    fontFamily: FONTS.sansBold,
    fontSize: 18,
    lineHeight: 25,
  },
  fillCard: {
    borderRadius: 18,
    padding: 14,
    marginBottom: 10,
    gap: 10,
  },
  fillTitle: {
    fontFamily: FONTS.serifBold,
    fontSize: 18,
    lineHeight: 24,
  },
  fillValue: {
    fontFamily: FONTS.serifBold,
    fontSize: 22,
    lineHeight: 28,
  },
  fillActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  fillBtn: {
    flexGrow: 1,
    flexBasis: 84,
    minHeight: 52,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  fillBtnText: {
    fontFamily: FONTS.serifBold,
    fontSize: 18,
    textAlign: 'center',
  },
  undoBtn: {
    marginBottom: 6,
  },
  practiceStartBtn: {
    marginBottom: 10,
  },
  voiceErrorText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 18,
    lineHeight: 25,
    marginBottom: 8,
  },
  transcriptText: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 25,
    fontStyle: 'italic',
    opacity: 0.88,
    marginBottom: 8,
  },
  practiceHud: {
    position: 'absolute',
    left: 14,
    right: 14,
    borderRadius: 22,
    borderWidth: 2,
    padding: 14,
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  practiceHudHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  practiceAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  practiceHeaderText: {
    flex: 1,
    gap: 1,
  },
  practiceStepText: {
    fontFamily: FONTS.sansBold,
    fontSize: 18,
    lineHeight: 23,
  },
  practiceStatusText: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 18,
    lineHeight: 23,
  },
  practiceExitBtn: {
    minWidth: 52,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  practiceExitText: {
    fontFamily: FONTS.serifBold,
    fontSize: 18,
    textDecorationLine: 'underline',
  },
  practiceHudBody: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    lineHeight: 25,
  },
  practicePillRow: {
    flexDirection: 'row',
    gap: 8,
  },
  practicePillPrimary: {
    flex: 1.2,
    minHeight: 52,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  practicePillPrimaryText: {
    fontFamily: FONTS.serifBold,
    fontSize: 18,
    color: '#ffffff',
    textAlign: 'center',
    flexShrink: 1,
  },
  practicePillSecondary: {
    flex: 1,
    minHeight: 52,
    borderRadius: 13,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  practicePillSecondaryText: {
    fontFamily: FONTS.serifBold,
    fontSize: 18,
    textAlign: 'center',
  },
  practiceSoftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  practiceSoftBtn: {
    minHeight: 52,
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  practiceSoftText: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    textDecorationLine: 'underline',
    opacity: 0.78,
  },
  practiceSoftDot: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    opacity: 0.6,
  },
  focusBlocker: {
    position: 'absolute',
  },
  transitionCard: {
    position: 'absolute',
    left: 20,
    right: 20,
    borderRadius: 20,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 10,
  },
  transitionTitle: {
    fontFamily: FONTS.sans,
    fontSize: 18,
    textAlign: 'center',
  },
  transitionActions: {
    flexDirection: 'row',
    gap: 10,
  },
  transitionBtn: {
    flex: 1,
    minHeight: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  transitionBtnGhost: {
    borderWidth: 1.5,
  },
  transitionBtnText: {
    fontFamily: FONTS.serifBold,
    fontSize: 19,
    textAlign: 'center',
  },
});
