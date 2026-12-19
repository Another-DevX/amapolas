import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AudioModule, RecordingPresets, useAudioRecorder } from 'expo-audio';
import { File } from 'expo-file-system';
import { useRouter } from 'expo-router';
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
import type { NormalizedGuideReply, PendingFill } from './types';

const MAX_RECORDING_MS = 15_000;
const HANDS_FREE_RECORDING_MS = 6_500;

/**
 * Exact waveform bar heights ported from Amapolas-A37/views.cjs `voice`.
 */
const WAVEFORM_BARS = Array.from({ length: 25 }, (_, idx) => {
  const i = idx - 12;
  return Math.round(12 + Math.abs(Math.cos(i * 2.1)) * 68 * (1 - Math.abs(i) / 13));
});

export interface FlowerGuideOverlayProps {
  env?: EnvMode;
  userId?: string;
  apiBaseUrl?: string;
  onSwitchEnv?: (nextEnv: EnvMode) => void;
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
    schedulePointerClear,
    nextRequestId,
    practiceTour,
    startPracticeTour,
    nextPracticeStep,
    exitPracticeTour,
  } = useFlowerGuideInternal();

  const router = useRouter();
  const insets = useSafeAreaInsets();
  const palette = getPalette(env);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [questionText, setQuestionText] = useState('');
  const [showTextInput, setShowTextInput] = useState(false);
  const [showPracticeInput, setShowPracticeInput] = useState(false);
  const [isEditingFill, setIsEditingFill] = useState(false);
  const [editFillDraft, setEditFillDraft] = useState('');
  const [isMuted, setIsMuted] = useState(false);
  const [floatingTip, setFloatingTip] = useState<string | null>(null);
  const [voiceErrorNote, setVoiceErrorNote] = useState<string | null>(null);
  const [recordCountdownSec, setRecordCountdownSec] = useState<number | null>(null);

  const recordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const navPointerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoListenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSpokenTourKeyRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const startRecordingRef = useRef<() => Promise<void>>(async () => {});
  const handsFreeRef = useRef(state.handsFreeMode);
  const practiceTourRef = useRef(practiceTour);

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
      if (navPointerTimerRef.current) {
        clearTimeout(navPointerTimerRef.current);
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
      if (isMuted || !text.trim()) {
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
    [apiBaseUrl, dispatch, isMuted],
  );

  const stopSpeech = useCallback(() => {
    if (autoListenTimerRef.current) {
      clearTimeout(autoListenTimerRef.current);
      autoListenTimerRef.current = null;
    }
    stopNeuralTts();
    dispatch({ type: 'SET_SPEAKING', speaking: false });
  }, [dispatch]);

  // Narrate the opening greeting of Guided Practice Mode ONCE per screen/step (no duplicate triggers)
  useEffect(() => {
    if (!practiceTour) {
      lastSpokenTourKeyRef.current = null;
      return;
    }
    const step = practiceTour.steps[practiceTour.stepIndex];
    const tourKey = `${state.screenId}:${practiceTour.stepIndex}:${step?.targetId ?? ''}`;
    if (lastSpokenTourKeyRef.current === tourKey) {
      return;
    }
    lastSpokenTourKeyRef.current = tourKey;
    if (step?.spokenText) {
      speakText(step.spokenText, { autoListenAfter: true });
    }
  }, [practiceTour, speakText, state.screenId]);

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
        if (navPointerTimerRef.current) {
          clearTimeout(navPointerTimerRef.current);
        }
        if (reply.pointerTargetId && !isForbiddenGuideTarget(reply.pointerTargetId)) {
          const targetToPoint = reply.pointerTargetId;
          navPointerTimerRef.current = setTimeout(() => {
            dispatch({ type: 'SET_POINTER', targetId: targetToPoint });
            if (!practiceTourRef.current) {
              schedulePointerClear();
            }
          }, 400);
        }
      } else if (reply.pointerTargetId && !isForbiddenGuideTarget(reply.pointerTargetId)) {
        if (!practiceTourRef.current) {
          schedulePointerClear();
          if (!pendingFill) {
            setFloatingTip(reply.responseText);
            dispatch({ type: 'CLOSE_GUIDE' });
          }
        }
      }

      speakText(reply.responseText, {
        autoListenAfter: Boolean(practiceTourRef.current),
      });
    },
    [dispatch, getFieldHandler, router, schedulePointerClear, speakText, state.allowedFields],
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
        schedulePointerClear();
        setFloatingTip(option.responseText);
        dispatch({ type: 'CLOSE_GUIDE' });
      }
      speakText(option.responseText);
    },
    [dispatch, nextRequestId, schedulePointerClear, speakText],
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
  const sheetTitle = SCREEN_GUIDE_TITLE[state.screenId] ?? '¿Qué necesitas?';
  const bottomOffset = Math.max(insets.bottom, 10) + keyboardHeight;

  const avatarMode: PoppyAvatarMode =
    state.status === 'recording'
      ? 'listening'
      : state.status === 'speaking'
        ? 'speaking'
        : state.status === 'thinking'
          ? 'thinking'
          : 'idle';
  const showAvatarCall = Boolean(practiceTour) || avatarMode !== 'idle';

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Subtle Siri-style screen-edge luminous glow when listening or speaking */}
      {showAvatarCall ? (
        <SiriEdgeGlow env={env} mode={avatarMode} reduceMotion={reduceMotion} />
      ) : null}

      {/* Fullscreen visual pointer overlay — NEVER captures touches */}
      <GuideCursorOverlay
        rect={activeRect}
        reduceMotion={reduceMotion}
        env={env}
      />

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

      {/* Compact Interactive Conversational Practice HUD when Guided Practice Mode is active */}
      {!state.isOpen && practiceTour ? (
        <View
          style={[
            styles.practiceHud,
            {
              bottom: bottomOffset + 104,
              backgroundColor: palette.bg,
              borderColor: palette.accent,
            },
          ]}
          accessible
          accessibilityRole="alert"
        >
          <View style={styles.practiceHudHeader}>
            <View style={[styles.practiceStepBadge, { backgroundColor: palette.soft }]}>
              <Text style={[styles.practiceStepText, { color: palette.accent }]}>
                Práctica guiada
              </Text>
            </View>

            <Pressable
              onPress={() => {
                hapticLight();
                dispatch({ type: 'SET_HANDS_FREE', enabled: !state.handsFreeMode });
              }}
              style={[
                styles.handsFreeChip,
                {
                  backgroundColor: state.handsFreeMode ? palette.cta : palette.light,
                  borderColor: state.handsFreeMode ? palette.cta : palette.line,
                },
              ]}
              hitSlop={6}
              accessibilityRole="switch"
              accessibilityState={{ checked: state.handsFreeMode }}
              accessibilityLabel="Auto-escucha"
            >
              <Text
                style={[
                  styles.handsFreeChipText,
                  { color: state.handsFreeMode ? '#ffffff' : palette.ink },
                ]}
              >
                {state.handsFreeMode ? 'Auto-escucha activa' : 'Auto-escucha'}
              </Text>
            </Pressable>
          </View>

          {state.transcript ? (
            <Text
              style={[styles.practiceTranscriptLine, { color: palette.ink }]}
              numberOfLines={2}
              maxFontSizeMultiplier={1.8}
            >
              <Text style={styles.practiceSpeakerLabel}>Tú: </Text>
              {state.transcript}
            </Text>
          ) : null}

          <Text
            style={[styles.practiceHudBody, { color: palette.ink }]}
            maxFontSizeMultiplier={1.8}
          >
            <Text style={[styles.practiceSpeakerLabel, { color: palette.accent }]}>
              Amapola:{' '}
            </Text>
            {state.status === 'recording'
              ? state.handsFreeMode && recordCountdownSec !== null
                ? `Te escucho… ${recordCountdownSec}s · Toca para enviar`
                : 'Te escucho… toca Enviar ya cuando termines.'
              : state.status === 'thinking'
                ? 'Pensando…'
                : state.responseText ??
                  practiceTour.steps[practiceTour.stepIndex]?.spokenText}
          </Text>

          {voiceErrorNote ? (
            <Text style={[styles.voiceErrorText, { color: palette.accent }]}>
              {voiceErrorNote}
            </Text>
          ) : null}

          {/* Inline draft fill / undo chip */}
          {state.pendingFill ? (
            <View style={[styles.inlineFillRow, { backgroundColor: palette.soft }]}>
              <Text
                style={[styles.inlineFillText, { color: palette.ink }]}
                numberOfLines={1}
              >
                Borrador {state.pendingFill.field}: {state.pendingFill.newValue}
              </Text>
              <Pressable
                onPress={() => {
                  hapticLight();
                  handleApplyPendingFill();
                }}
                style={[styles.inlineFillBtn, { backgroundColor: palette.cta }]}
                accessibilityRole="button"
              >
                <Text style={styles.inlineFillBtnText}>Aplicar borrador</Text>
              </Pressable>
            </View>
          ) : state.lastAppliedFill ? (
            <View style={[styles.inlineFillRow, { backgroundColor: palette.light }]}>
              <Text
                style={[styles.inlineFillText, { color: palette.ink }]}
                numberOfLines={1}
              >
                Aplicado en {state.lastAppliedFill.field}
              </Text>
              <Pressable
                onPress={() => {
                  hapticLight();
                  handleUndoLastFill();
                }}
                style={[
                  styles.inlineFillBtn,
                  { backgroundColor: palette.bg, borderColor: palette.accent, borderWidth: 1.5 },
                ]}
                accessibilityRole="button"
              >
                <Text style={[styles.inlineFillBtnText, { color: palette.accent }]}>
                  Deshacer
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* Horizontal scrollable suggested reply chips */}
          {state.suggestedReplies.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.suggestedChipsRow}
            >
              {state.suggestedReplies.map((chip) => (
                <Pressable
                  key={chip}
                  onPress={() => {
                    hapticLight();
                    void sendConversationalPrompt(chip);
                  }}
                  style={[
                    styles.suggestedChip,
                    { backgroundColor: palette.light, borderColor: palette.line },
                  ]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.suggestedChipText, { color: palette.ink }]}>
                    {chip}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}

          {/* Compact inline text input when Escribir is toggled */}
          {showPracticeInput ? (
            <View style={styles.inputRow}>
              <TextInput
                value={questionText}
                onChangeText={setQuestionText}
                placeholder="Pregúntale a Amapola..."
                placeholderTextColor={palette.ink}
                style={[
                  styles.practiceTextInput,
                  {
                    color: palette.ink,
                    borderColor: palette.line,
                    backgroundColor: palette.light,
                  },
                ]}
                returnKeyType="send"
                onSubmitEditing={() => {
                  setShowPracticeInput(false);
                  void handleAskText();
                }}
              />
              <Pressable
                onPress={() => {
                  setShowPracticeInput(false);
                  void handleAskText();
                }}
                style={[styles.practiceSendBtn, { backgroundColor: palette.cta }]}
                accessibilityRole="button"
                accessibilityLabel="Enviar pregunta"
              >
                <Text style={styles.sendBtnText}>Ir</Text>
              </Pressable>
            </View>
          ) : null}

          <View style={styles.practicePillRow}>
            <Pressable
              onPress={() => {
                hapticLight();
                void handleToggleRecording();
              }}
              style={[
                styles.practicePillPrimary,
                {
                  backgroundColor:
                    state.status === 'recording' ? palette.accent : palette.cta,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={
                state.status === 'recording' ? 'Enviar grabación ya' : 'Hablar con Amapola'
              }
            >
              <Text style={styles.practicePillPrimaryText}>
                {state.status === 'recording' ? 'Enviar ya' : 'Hablar'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                hapticLight();
                setShowPracticeInput((prev) => !prev);
              }}
              style={[styles.practicePillSecondary, { borderColor: palette.line }]}
              accessibilityRole="button"
            >
              <Text style={[styles.practicePillSecondaryText, { color: palette.ink }]}>
                Escribir
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                hapticLight();
                stopSpeech();
                void cancelRecording();
                setShowPracticeInput(false);
                exitPracticeTour();
                onSwitchEnv?.('real');
              }}
              style={[styles.practicePillSecondary, { borderColor: palette.accent }]}
              accessibilityRole="button"
              accessibilityLabel="Salir de práctica guiada"
            >
              <Text style={[styles.practicePillSecondaryText, { color: palette.accent }]}>
                Salir
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Floating guide speech bubble matching ui.cjs `guide()` */}
      {!state.isOpen && !practiceTour && floatingTip ? (
        <View
          style={[
            styles.floatingBubble,
            {
              bottom: bottomOffset + 104,
              backgroundColor: palette.soft,
            },
          ]}
          accessible
          accessibilityRole="alert"
        >
          <Pressable
            onPress={() => speakText(floatingTip)}
            accessibilityRole="button"
            accessibilityLabel="Leer indicación en voz alta"
            hitSlop={8}
            style={styles.bubbleIcon}
          >
            <LucideIcon name="Volume2" size={22} color={palette.ink} />
          </Pressable>

          <Text
            style={[styles.bubbleText, { color: palette.ink }]}
            maxFontSizeMultiplier={2}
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
            hitSlop={10}
            style={styles.bubbleClose}
          >
            <LucideIcon name="X" size={18} color={palette.ink} />
          </Pressable>
        </View>
      ) : null}

      {/* Expandable guide modal sheet matching views.cjs `¿Qué necesitas?` */}
      {state.isOpen && (
        <View
          style={[
            styles.sheetContainer,
            {
              bottom: bottomOffset + 104,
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
                  setIsMuted((prev) => !prev);
                }
              }}
              style={[styles.voiceToggle, { backgroundColor: palette.light }]}
              accessibilityRole="button"
              accessibilityLabel={isMuted ? 'Activar voz' : 'Silenciar voz'}
            >
              <LucideIcon
                name="Volume2"
                size={20}
                color={isMuted ? palette.line : palette.ink}
              />
            </Pressable>
          </View>

          {state.status === 'recording' ? (
            /* Exact recording view matching views.cjs `voice` */
            <View style={styles.recordingBody}>
              <View style={styles.waveformRow}>
                {WAVEFORM_BARS.map((h, idx) => (
                  <View
                    key={idx}
                    style={[
                      styles.waveBar,
                      { height: h, backgroundColor: palette.accent },
                    ]}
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
            <ScrollView style={styles.sheetBody} keyboardShouldPersistTaps="handled">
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

              {/* Start Guided Practice Mode button */}
              <BigButton
                label="Iniciar práctica guiada"
                onPress={() => {
                  onSwitchEnv?.('practica');
                  startPracticeTour(screenIdToCheckpoint(state.screenId));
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
      <View
        style={[styles.flowerAnchor, { bottom: bottomOffset }]}
        pointerEvents="box-none"
      >
        <Pressable
          onPress={() => {
            setFloatingTip(null);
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
    </View>
  );
};

const styles = StyleSheet.create({
  flowerAnchor: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  flowerPressable: {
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
    fontFamily: FONTS.sans,
    fontSize: 16,
    fontWeight: '700',
  },
  floatingBubble: {
    position: 'absolute',
    left: 20,
    right: 20,
    minHeight: 74,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
  },
  bubbleIcon: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubbleText: {
    flex: 1,
    fontFamily: FONTS.sans,
    fontSize: 16,
    lineHeight: 22,
  },
  bubbleClose: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    maxHeight: 480,
    borderRadius: 22,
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
    fontFamily: FONTS.serif,
    fontSize: 25,
    fontWeight: '700',
  },
  voiceToggle: {
    width: 42,
    height: 42,
    borderRadius: 21,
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
    minHeight: 52,
    borderWidth: 1.5,
    borderRadius: 13,
    paddingHorizontal: 14,
    fontFamily: FONTS.sans,
    fontSize: 18,
  },
  sendBtn: {
    minWidth: 56,
    minHeight: 52,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  sendBtnText: {
    fontFamily: FONTS.serif,
    fontSize: 18,
    fontWeight: '700',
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
    fontSize: 17,
    lineHeight: 24,
  },
  clarificationText: {
    fontFamily: FONTS.sans,
    fontSize: 16,
    fontWeight: '700',
  },
  fillCard: {
    borderRadius: 18,
    padding: 14,
    marginBottom: 10,
    gap: 10,
  },
  fillTitle: {
    fontFamily: FONTS.serif,
    fontSize: 18,
    fontWeight: '700',
  },
  fillValue: {
    fontFamily: FONTS.serif,
    fontSize: 22,
    fontWeight: '700',
  },
  fillActions: {
    flexDirection: 'row',
    gap: 8,
  },
  fillBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  fillBtnText: {
    fontFamily: FONTS.serif,
    fontSize: 16,
    fontWeight: '700',
  },
  undoBtn: {
    marginBottom: 6,
  },
  practiceStartBtn: {
    marginBottom: 10,
  },
  voiceErrorText: {
    fontFamily: FONTS.sans,
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 8,
  },
  transcriptText: {
    fontFamily: FONTS.sans,
    fontSize: 15,
    fontStyle: 'italic',
    opacity: 0.85,
    marginBottom: 8,
  },
  practiceHud: {
    position: 'absolute',
    left: 14,
    right: 14,
    borderRadius: 20,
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
  },
  practiceStepBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  practiceStepText: {
    fontFamily: FONTS.sans,
    fontSize: 13,
    fontWeight: '700',
  },
  practiceExitLink: {
    fontFamily: FONTS.serif,
    fontSize: 15,
    fontWeight: '700',
  },
  practiceHudBody: {
    fontFamily: FONTS.sans,
    fontSize: 16,
    lineHeight: 22,
  },
  practicePillRow: {
    flexDirection: 'row',
    gap: 8,
  },
  practicePillPrimary: {
    flex: 1.2,
    minHeight: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  practicePillPrimaryText: {
    fontFamily: FONTS.serif,
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
  },
  practicePillSecondary: {
    flex: 1,
    minHeight: 40,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  practicePillSecondaryText: {
    fontFamily: FONTS.serif,
    fontSize: 15,
    fontWeight: '700',
  },
  handsFreeChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  handsFreeChipText: {
    fontFamily: FONTS.sans,
    fontSize: 12,
    fontWeight: '700',
  },
  practiceTranscriptLine: {
    fontFamily: FONTS.sans,
    fontSize: 14,
    lineHeight: 19,
    opacity: 0.85,
  },
  practiceSpeakerLabel: {
    fontWeight: '700',
  },
  inlineFillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 12,
  },
  inlineFillText: {
    flex: 1,
    fontFamily: FONTS.sans,
    fontSize: 14,
    fontWeight: '600',
  },
  inlineFillBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  inlineFillBtnText: {
    fontFamily: FONTS.serif,
    fontSize: 13,
    fontWeight: '700',
    color: '#ffffff',
  },
  suggestedChipsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  suggestedChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  suggestedChipText: {
    fontFamily: FONTS.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  practiceTextInput: {
    flex: 1,
    minHeight: 42,
    borderWidth: 1.5,
    borderRadius: 11,
    paddingHorizontal: 12,
    fontFamily: FONTS.sans,
    fontSize: 15,
  },
  practiceSendBtn: {
    minWidth: 46,
    minHeight: 42,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
});
