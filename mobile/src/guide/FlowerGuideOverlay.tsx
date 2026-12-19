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
import * as Speech from 'expo-speech';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getPalette, LAYOUT, TYPOGRAPHY, type EnvMode } from '../theme/tokens';
import { useFlowerGuideInternal } from './FlowerGuideContext';
import { askGuideAudio, askGuideText } from './guideApi';
import { GuideCursorOverlay } from './GuideCursorOverlay';
import { getLocalQuickOptions, getOfflineFallbackAnswer, type LocalQuickOption } from './localScripts';
import { PoppyIcon } from './PoppyIcon';
import { isForbiddenGuideTarget } from './safety';
import type { NormalizedGuideReply, PendingFill } from './types';

const MAX_RECORDING_MS = 15_000;

export interface FlowerGuideOverlayProps {
  env?: EnvMode;
  userId?: string;
  apiBaseUrl?: string;
}

export const FlowerGuideOverlay: React.FC<FlowerGuideOverlayProps> = ({
  env = 'practica',
  userId,
  apiBaseUrl,
}) => {
  const {
    state,
    dispatch,
    reduceMotion,
    getTargetRect,
    getFieldHandler,
    schedulePointerClear,
    nextRequestId,
  } = useFlowerGuideInternal();

  const insets = useSafeAreaInsets();
  const palette = getPalette(env);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [questionText, setQuestionText] = useState('');
  const [showTextInput, setShowTextInput] = useState(false);
  const [isEditingFill, setIsEditingFill] = useState(false);
  const [editFillDraft, setEditFillDraft] = useState('');
  const [isMuted, setIsMuted] = useState(false);

  const recordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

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
      abortControllerRef.current?.abort();
      Speech.stop();
    };
  }, []);

  const speakText = useCallback(
    (text: string) => {
      Speech.stop();
      if (isMuted || !text.trim()) {
        return;
      }
      dispatch({ type: 'SET_SPEAKING', speaking: true });
      Speech.speak(text, {
        language: 'es-CO',
        rate: 0.95,
        onDone: () => dispatch({ type: 'SET_SPEAKING', speaking: false }),
        onStopped: () => dispatch({ type: 'SET_SPEAKING', speaking: false }),
        onError: () => dispatch({ type: 'SET_SPEAKING', speaking: false }),
      });
    },
    [dispatch, isMuted],
  );

  const stopSpeech = useCallback(() => {
    Speech.stop();
    dispatch({ type: 'SET_SPEAKING', speaking: false });
  }, [dispatch]);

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

      dispatch({
        type: 'RECEIVE_RESPONSE',
        requestId,
        responseText: reply.responseText,
        transcript: reply.transcript,
        pointerTargetId: reply.pointerTargetId,
        clarificationPrompt: reply.clarificationPrompt,
        pendingFill,
        source: reply.source,
      });

      if (reply.pointerTargetId && !isForbiddenGuideTarget(reply.pointerTargetId)) {
        schedulePointerClear();
      }

      speakText(reply.responseText);
    },
    [dispatch, getFieldHandler, schedulePointerClear, speakText, state.allowedFields],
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
      }
      speakText(option.responseText);
    },
    [dispatch, nextRequestId, schedulePointerClear, speakText],
  );

  const handleAskText = useCallback(async () => {
    const trimmed = questionText.trim();
    if (!trimmed) {
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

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
        signal: controller.signal,
      });
      handleNormalizedReply(requestId, reply);
      setQuestionText('');
    } catch {
      const fallback = getOfflineFallbackAnswer(state.screenId, trimmed);
      handleNormalizedReply(requestId, fallback);
    }
  }, [
    apiBaseUrl,
    dispatch,
    env,
    handleNormalizedReply,
    nextRequestId,
    questionText,
    state.allowedFields,
    state.allowedTargets,
    state.screenId,
    userId,
  ]);

  const stopRecordingAndSend = useCallback(async () => {
    if (recordTimerRef.current) {
      clearTimeout(recordTimerRef.current);
      recordTimerRef.current = null;
    }

    dispatch({ type: 'STOP_RECORDING' });

    let audioUri: string | null = null;
    try {
      await recorder.stop();
      audioUri = recorder.uri ?? null;
    } catch {
      audioUri = recorder.uri ?? null;
    }

    if (!audioUri) {
      const requestId = nextRequestId();
      dispatch({ type: 'START_REQUEST', requestId });
      const fallback = getOfflineFallbackAnswer(state.screenId, '');
      handleNormalizedReply(requestId, fallback);
      return;
    }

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
        signal: controller.signal,
      });
      handleNormalizedReply(requestId, reply);
    } catch {
      const fallback = getOfflineFallbackAnswer(state.screenId, '');
      handleNormalizedReply(requestId, fallback);
    } finally {
      // Best-effort cleanup of temp audio clip if supported
      try {
        const fs = await import('expo-file-system');
        if (audioUri && 'deleteAsync' in fs && typeof fs.deleteAsync === 'function') {
          await fs.deleteAsync(audioUri, { idempotent: true });
        }
      } catch {
        // expo-file-system optional; backend also deletes audio after processing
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
    state.screenId,
    userId,
  ]);

  const handleToggleRecording = useCallback(async () => {
    if (state.status === 'recording') {
      await stopRecordingAndSend();
      return;
    }

    stopSpeech();
    try {
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        const requestId = nextRequestId();
        dispatch({ type: 'START_REQUEST', requestId });
        dispatch({
          type: 'RECEIVE_RESPONSE',
          requestId,
          responseText:
            'Necesito permiso de micrófono para escucharte. También puedes escribirme o usar las opciones rápidas.',
          source: 'local',
        });
        return;
      }

      dispatch({ type: 'START_RECORDING' });
      await recorder.prepareToRecordAsync();
      recorder.record();

      recordTimerRef.current = setTimeout(() => {
        void stopRecordingAndSend();
      }, MAX_RECORDING_MS);
    } catch {
      dispatch({ type: 'STOP_RECORDING' });
      const requestId = nextRequestId();
      dispatch({ type: 'START_REQUEST', requestId });
      const fallback = getOfflineFallbackAnswer(state.screenId, '');
      handleNormalizedReply(requestId, fallback);
    }
  }, [
    dispatch,
    handleNormalizedReply,
    nextRequestId,
    recorder,
    state.screenId,
    state.status,
    stopRecordingAndSend,
    stopSpeech,
  ]);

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
  const bottomOffset = Math.max(insets.bottom, 12) + keyboardHeight;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Fullscreen visual pointer overlay — NEVER captures touches */}
      <GuideCursorOverlay rect={activeRect} reduceMotion={reduceMotion} />

      {/* Expandable guide sheet */}
      {state.isOpen && (
        <View
          style={[
            styles.sheetContainer,
            {
              bottom: bottomOffset + 76,
              backgroundColor: palette.surface,
              borderColor: palette.border,
            },
          ]}
          accessibilityViewIsModal={false}
        >
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: palette.text }]}>Guía Amapola</Text>
            <View style={styles.headerActions}>
              <Pressable
                onPress={() => {
                  if (state.status === 'speaking') {
                    stopSpeech();
                  } else {
                    setIsMuted((prev) => !prev);
                  }
                }}
                style={[styles.smallBtn, { borderColor: palette.border }]}
                accessibilityRole="button"
                accessibilityLabel={isMuted ? 'Activar voz' : 'Silenciar voz'}
              >
                <Text style={[styles.smallBtnText, { color: palette.text }]}>
                  {state.status === 'speaking' ? 'Parar voz' : isMuted ? 'Sin voz' : 'Voz'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  stopSpeech();
                  dispatch({ type: 'CLOSE_GUIDE' });
                }}
                style={[styles.smallBtn, { borderColor: palette.border }]}
                accessibilityRole="button"
                accessibilityLabel="Cerrar guía Amapola"
              >
                <Text style={[styles.smallBtnText, { color: palette.text }]}>Cerrar</Text>
              </Pressable>
            </View>
          </View>

          <ScrollView style={styles.sheetBody} keyboardShouldPersistTaps="handled">
            {/* Up to 3 local quick options for current screen */}
            <View style={styles.quickList}>
              {quickOptions.map((opt) => (
                <Pressable
                  key={opt.id}
                  onPress={() => handleQuickOption(opt)}
                  style={[
                    styles.quickOptionBtn,
                    { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                  ]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.quickOptionText, { color: palette.text }]}>
                    {opt.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* Primary Hablar (<=15s) & Escribir buttons */}
            <View style={styles.actionRow}>
              <Pressable
                onPress={() => void handleToggleRecording()}
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor:
                      state.status === 'recording' ? palette.danger : palette.primary,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel={
                  state.status === 'recording' ? 'Detener grabación' : 'Hablar con la guía'
                }
              >
                <Text style={[styles.actionBtnText, { color: palette.primaryText }]}>
                  {state.status === 'recording' ? 'Detener (15s)' : 'Hablar'}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setShowTextInput((prev) => !prev)}
                style={[
                  styles.actionBtn,
                  {
                    backgroundColor: palette.surfaceAlt,
                    borderWidth: 1,
                    borderColor: palette.border,
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Escribir pregunta a la guía"
              >
                <Text style={[styles.actionBtnText, { color: palette.text }]}>Escribir</Text>
              </Pressable>
            </View>

            {/* Text input */}
            {showTextInput && (
              <View style={styles.inputRow}>
                <TextInput
                  value={questionText}
                  onChangeText={setQuestionText}
                  placeholder="Escribe tu pregunta..."
                  placeholderTextColor={palette.textMuted}
                  style={[
                    styles.textInput,
                    {
                      color: palette.text,
                      borderColor: palette.border,
                      backgroundColor: palette.bg,
                    },
                  ]}
                  returnKeyType="send"
                  onSubmitEditing={() => void handleAskText()}
                />
                <Pressable
                  onPress={() => void handleAskText()}
                  style={[styles.sendBtn, { backgroundColor: palette.primary }]}
                  accessibilityRole="button"
                  accessibilityLabel="Enviar pregunta"
                >
                  <Text style={[styles.sendBtnText, { color: palette.primaryText }]}>Ir</Text>
                </Pressable>
              </View>
            )}

            {/* Status / Response */}
            {state.status === 'thinking' && (
              <Text style={[styles.statusText, { color: palette.textMuted }]}>
                Pensando...
              </Text>
            )}

            {state.responseText && (
              <View
                style={[
                  styles.responseBox,
                  { backgroundColor: palette.bg, borderColor: palette.border },
                ]}
              >
                <Text style={[styles.responseText, { color: palette.text }]}>
                  {state.responseText}
                </Text>
                {state.clarificationPrompt && (
                  <Text style={[styles.clarificationText, { color: palette.accent }]}>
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
                  { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                ]}
              >
                <Text style={[styles.fillTitle, { color: palette.text }]}>
                  Completar campo: {state.pendingFill.field}
                </Text>
                {isEditingFill ? (
                  <View style={styles.inputRow}>
                    <TextInput
                      value={editFillDraft}
                      onChangeText={setEditFillDraft}
                      style={[
                        styles.textInput,
                        {
                          color: palette.text,
                          borderColor: palette.border,
                          backgroundColor: palette.surface,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={handleConfirmEditFill}
                      style={[styles.sendBtn, { backgroundColor: palette.primary }]}
                      accessibilityRole="button"
                    >
                      <Text style={[styles.sendBtnText, { color: palette.primaryText }]}>
                        OK
                      </Text>
                    </Pressable>
                  </View>
                ) : (
                  <Text style={[styles.fillValue, { color: palette.primary }]}>
                    {state.pendingFill.newValue}
                  </Text>
                )}

                <View style={styles.fillActions}>
                  <Pressable
                    onPress={handleApplyPendingFill}
                    style={[styles.fillBtn, { backgroundColor: palette.primary }]}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.fillBtnText, { color: palette.primaryText }]}>
                      Aplicar
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={handleStartEditFill}
                    style={[
                      styles.fillBtn,
                      { backgroundColor: palette.surface, borderColor: palette.border, borderWidth: 1 },
                    ]}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.fillBtnText, { color: palette.text }]}>Corregir</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => dispatch({ type: 'DISCARD_PENDING_FILL' })}
                    style={[
                      styles.fillBtn,
                      { backgroundColor: palette.dangerBg, borderColor: palette.danger, borderWidth: 1 },
                    ]}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.fillBtnText, { color: palette.danger }]}>Descartar</Text>
                  </Pressable>
                </View>
              </View>
            )}

            {/* Undo (Deshacer) for last applied fill */}
            {state.lastAppliedFill && (
              <Pressable
                onPress={handleUndoLastFill}
                style={[
                  styles.undoBtn,
                  { borderColor: palette.border, backgroundColor: palette.surface },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Deshacer último campo completado"
              >
                <Text style={[styles.undoBtnText, { color: palette.text }]}>
                  Deshacer ({state.lastAppliedFill.field})
                </Text>
              </Pressable>
            )}
          </ScrollView>
        </View>
      )}

      {/* Centered bottom Poppy Flower button (>= 56x56 dp) */}
      <View
        style={[styles.flowerAnchor, { bottom: bottomOffset }]}
        pointerEvents="box-none"
      >
        <Pressable
          onPress={() => dispatch({ type: 'TOGGLE_GUIDE' })}
          style={[
            styles.flowerButton,
            {
              backgroundColor: palette.surface,
              borderColor: palette.primary,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Abrir guía Amapola"
          accessibilityState={{ expanded: state.isOpen }}
        >
          <PoppyIcon size={36} />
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
  flowerButton: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 5,
  },
  sheetContainer: {
    position: 'absolute',
    left: 14,
    right: 14,
    maxHeight: 420,
    borderRadius: LAYOUT.cardRadius,
    borderWidth: 1.5,
    padding: 14,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.18,
    shadowRadius: 8,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sheetTitle: {
    fontSize: TYPOGRAPHY.bodyLarge,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  smallBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallBtnText: {
    fontSize: 15,
    fontWeight: '600',
  },
  sheetBody: {
    flexGrow: 0,
  },
  quickList: {
    gap: 8,
    marginBottom: 12,
  },
  quickOptionBtn: {
    minHeight: LAYOUT.minTouchTarget,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'center',
  },
  quickOptionText: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  actionBtn: {
    flex: 1,
    minHeight: LAYOUT.minTouchTarget,
    borderRadius: LAYOUT.buttonRadius,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  actionBtnText: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '700',
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  textInput: {
    flex: 1,
    minHeight: LAYOUT.minTouchTarget,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: TYPOGRAPHY.body,
  },
  sendBtn: {
    minWidth: 56,
    minHeight: LAYOUT.minTouchTarget,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  sendBtnText: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '700',
  },
  statusText: {
    fontSize: TYPOGRAPHY.body,
    fontStyle: 'italic',
    marginBottom: 8,
  },
  responseBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  responseText: {
    fontSize: TYPOGRAPHY.body,
    lineHeight: 25,
  },
  clarificationText: {
    fontSize: TYPOGRAPHY.body,
    fontWeight: '700',
    marginTop: 6,
  },
  fillCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  fillTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  fillValue: {
    fontSize: TYPOGRAPHY.heading,
    fontWeight: '800',
    marginBottom: 10,
  },
  fillActions: {
    flexDirection: 'row',
    gap: 8,
  },
  fillBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  fillBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  undoBtn: {
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  undoBtnText: {
    fontSize: 16,
    fontWeight: '700',
  },
});
