import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { AccessibilityInfo } from 'react-native';
import { Accelerometer } from 'expo-sensors';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { POINTER_DURATION_MS } from './GuideCursorOverlay';
import { guideReducer, initialGuideState, type GuideAction } from './guideReducer';
import {
  checkpointToStartIndex,
  GUIDED_PRACTICE_PATH,
  PRACTICE_SUGGESTED_REPLIES,
  type PracticeCheckpoint,
  type PracticeTourStep,
} from './practiceTours';
import { isForbiddenGuideTarget } from './safety';
import { createShakeDetector } from './shakeDetector';
import type { FieldHandler, GuideScreenId, GuideState, TargetRect } from './types';
import type { EnvMode } from '../theme/tokens';

export interface ActivePracticeTour {
  checkpoint: PracticeCheckpoint;
  stepIndex: number;
  steps: PracticeTourStep[];
  /** Environment to return to when the guided tour ends. */
  returnEnv: EnvMode;
}

export interface GuidePreferences {
  readAloud: boolean;
  reduceMotion: boolean;
  showGuideVisual: boolean;
}

const PREFERENCES_STORAGE_KEY = 'amapolas_guide_preferences_v1';
const DEFAULT_PREFERENCES: GuidePreferences = {
  readAloud: true,
  reduceMotion: false,
  showGuideVisual: true,
};

export interface FlowerGuidePublicApi {
  registerScreen: (
    screenId: GuideScreenId,
    allowedTargets: string[],
    allowedFields: string[],
  ) => void;
  setExternalProtectedView: (hidden: boolean) => void;
  registerFieldHandler: (fieldName: string, handler: FieldHandler) => () => void;
  pointAt: (targetId: string) => void;
  openGuide: () => void;
  closeGuide: () => void;
  practiceTour: ActivePracticeTour | null;
  startPracticeTour: (checkpoint: PracticeCheckpoint, returnEnv?: EnvMode) => void;
  nextPracticeStep: () => void;
  prevPracticeStep: () => void;
  exitPracticeTour: () => void;
  state: GuideState;
  preferences: GuidePreferences;
  setPreference: (key: keyof GuidePreferences, enabled: boolean) => void;
}

interface FlowerGuideInternalApi extends FlowerGuidePublicApi {
  dispatch: React.Dispatch<GuideAction>;
  reduceMotion: boolean;
  registerTargetRect: (targetId: string, rect: TargetRect) => void;
  unregisterTargetRect: (targetId: string) => void;
  getTargetRect: (targetId: string) => TargetRect | null;
  targetRectsVersion: number;
  getFieldHandler: (fieldName: string) => FieldHandler | undefined;
  schedulePointerClear: () => void;
  nextRequestId: () => number;
}

const FlowerGuideContext = createContext<FlowerGuideInternalApi | null>(null);

export interface FlowerGuideProviderProps {
  children: React.ReactNode;
}

export const FlowerGuideProvider: React.FC<FlowerGuideProviderProps> = ({ children }) => {
  const [state, dispatch] = useReducer(guideReducer, initialGuideState);
  const [systemReduceMotion, setSystemReduceMotion] = useState(false);
  const [preferences, setPreferences] = useState<GuidePreferences>(DEFAULT_PREFERENCES);
  const [practiceTour, setPracticeTour] = useState<ActivePracticeTour | null>(null);
  const [targetRectsVersion, setTargetRectsVersion] = useState(0);
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;

  const targetRectsRef = useRef<Map<string, TargetRect>>(new Map());
  const fieldHandlersRef = useRef<Map<string, FieldHandler>>(new Map());
  const pointerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdCounterRef = useRef<number>(0);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) {
          setSystemReduceMotion(Boolean(enabled));
        }
      })
      .catch(() => {
        // Ignore if unavailable on test environment
      });

    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (enabled) => {
        setSystemReduceMotion(Boolean(enabled));
      },
    );

    return () => {
      mounted = false;
      subscription?.remove?.();
      if (pointerTimerRef.current) {
        clearTimeout(pointerTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(PREFERENCES_STORAGE_KEY)
      .then((raw) => {
        if (!mounted || !raw) return;
        const parsed = JSON.parse(raw) as Partial<GuidePreferences>;
        setPreferences({
          readAloud: typeof parsed.readAloud === 'boolean' ? parsed.readAloud : DEFAULT_PREFERENCES.readAloud,
          reduceMotion:
            typeof parsed.reduceMotion === 'boolean' ? parsed.reduceMotion : DEFAULT_PREFERENCES.reduceMotion,
          showGuideVisual:
            typeof parsed.showGuideVisual === 'boolean'
              ? parsed.showGuideVisual
              : DEFAULT_PREFERENCES.showGuideVisual,
        });
      })
      .catch(() => {
        // Keep defaults when local preferences are unavailable.
      });
    return () => {
      mounted = false;
    };
  }, []);

  const stateRef = useRef(state);
  const practiceTourRef = useRef(practiceTour);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    practiceTourRef.current = practiceTour;
  }, [practiceTour]);

  // Shake the phone to wake Amapola. Re-checks the current guide state so it
  // never opens during protected external views or while a tour is active.
  useEffect(() => {
    let cancelled = false;
    let subscription: { remove: () => void } | null = null;
    const detector = createShakeDetector();

    const start = async () => {
      try {
        const available = await Accelerometer.isAvailableAsync();
        if (!available || cancelled) return;
        Accelerometer.setUpdateInterval(100);
        subscription = Accelerometer.addListener(({ x, y, z }) => {
          if (!detector.push({ x, y, z }, Date.now())) return;
          const current = stateRef.current;
          if (
            current.isExternalProtectedView ||
            current.isOpen ||
            practiceTourRef.current
          ) {
            return;
          }
          dispatch({ type: 'OPEN_GUIDE' });
        });
      } catch {
        // Sensor unavailable on this device/emulator; ignore silently.
      }
    };

    void start();
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, []);

  const setPreference = useCallback(
    (key: keyof GuidePreferences, enabled: boolean) => {
      setPreferences((prev) => {
        const next = { ...prev, [key]: enabled };
        void AsyncStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [],
  );

  const schedulePointerClear = useCallback(() => {
    if (pointerTimerRef.current) {
      clearTimeout(pointerTimerRef.current);
    }
    pointerTimerRef.current = setTimeout(() => {
      dispatch({ type: 'CLEAR_POINTER' });
      pointerTimerRef.current = null;
    }, POINTER_DURATION_MS);
  }, []);

  const registerScreen = useCallback(
    (screenId: GuideScreenId, allowedTargets: string[], allowedFields: string[]) => {
      dispatch({
        type: 'REGISTER_SCREEN',
        screenId,
        allowedTargets,
        allowedFields,
      });
    },
    [],
  );

  const setExternalProtectedView = useCallback((hidden: boolean) => {
    dispatch({ type: 'SET_EXTERNAL_PROTECTED_VIEW', hidden });
  }, []);

  const registerFieldHandler = useCallback((fieldName: string, handler: FieldHandler) => {
    const trimmed = fieldName.trim();
    if (!trimmed || isForbiddenGuideTarget(trimmed)) {
      return () => {};
    }
    fieldHandlersRef.current.set(trimmed, handler);
    return () => {
      if (fieldHandlersRef.current.get(trimmed) === handler) {
        fieldHandlersRef.current.delete(trimmed);
      }
    };
  }, []);

  const registerTargetRect = useCallback((targetId: string, rect: TargetRect) => {
    const trimmed = targetId.trim();
    if (!trimmed || isForbiddenGuideTarget(trimmed)) {
      return;
    }
    const previous = targetRectsRef.current.get(trimmed);
    if (
      previous &&
      previous.x === rect.x &&
      previous.y === rect.y &&
      previous.width === rect.width &&
      previous.height === rect.height
    ) {
      return;
    }
    targetRectsRef.current.set(trimmed, rect);
    setTargetRectsVersion((v) => v + 1);
  }, []);

  const unregisterTargetRect = useCallback((targetId: string) => {
    const trimmed = targetId.trim();
    if (targetRectsRef.current.delete(trimmed)) {
      setTargetRectsVersion((v) => v + 1);
    }
  }, []);

  const getTargetRect = useCallback((targetId: string): TargetRect | null => {
    if (isForbiddenGuideTarget(targetId)) {
      return null;
    }
    return targetRectsRef.current.get(targetId.trim()) ?? null;
  }, []);

  const getFieldHandler = useCallback((fieldName: string): FieldHandler | undefined => {
    if (isForbiddenGuideTarget(fieldName)) {
      return undefined;
    }
    return fieldHandlersRef.current.get(fieldName.trim());
  }, []);

  const pointAt = useCallback((targetId: string) => {
    if (isForbiddenGuideTarget(targetId)) {
      return;
    }
    // Pointer signals persist after appearing; they only clear when the guide
    // advances, navigates, or Amapola is dismissed.
    dispatch({ type: 'SET_POINTER', targetId });
  }, []);

  const openGuide = useCallback(() => {
    dispatch({ type: 'OPEN_GUIDE' });
  }, []);

  const closeGuide = useCallback(() => {
    dispatch({ type: 'CLOSE_GUIDE' });
  }, []);

  const startPracticeTour = useCallback((checkpoint: PracticeCheckpoint, returnEnv: EnvMode = 'practica') => {
    if (pointerTimerRef.current) {
      clearTimeout(pointerTimerRef.current);
      pointerTimerRef.current = null;
    }
    const steps = GUIDED_PRACTICE_PATH;
    const startIdx = checkpointToStartIndex(checkpoint);
    const suggested = PRACTICE_SUGGESTED_REPLIES[checkpoint] ?? PRACTICE_SUGGESTED_REPLIES.home;
    dispatch({ type: 'CLOSE_GUIDE' });
    dispatch({ type: 'CLEAR_CONVERSATION', suggestedReplies: suggested });
    const nextTour: ActivePracticeTour = {
      checkpoint,
      stepIndex: startIdx,
      steps,
      returnEnv,
    };
    practiceTourRef.current = nextTour;
    setPracticeTour(nextTour);
    const firstTarget = steps[startIdx]?.targetId ?? null;
    if (firstTarget && !isForbiddenGuideTarget(firstTarget)) {
      dispatch({ type: 'SET_POINTER', targetId: firstTarget });
    } else {
      dispatch({ type: 'CLEAR_POINTER' });
    }
  }, []);

  const movePracticeStep = useCallback((direction: 1 | -1) => {
    const prev = practiceTourRef.current;
    if (!prev) {
      return;
    }
    const nextIdx = prev.stepIndex + direction;
    if (nextIdx < 0) {
      return;
    }
    if (nextIdx >= prev.steps.length) {
      practiceTourRef.current = null;
      setPracticeTour(null);
      dispatch({ type: 'SET_HANDS_FREE', enabled: false });
      dispatch({ type: 'CLEAR_POINTER' });
      dispatch({ type: 'CLEAR_CONVERSATION' });
      return;
    }
    const nextTarget = prev.steps[nextIdx]?.targetId ?? null;
    if (nextTarget && !isForbiddenGuideTarget(nextTarget)) {
      dispatch({ type: 'SET_POINTER', targetId: nextTarget });
    } else {
      dispatch({ type: 'CLEAR_POINTER' });
    }
    const nextTour = { ...prev, stepIndex: nextIdx };
    practiceTourRef.current = nextTour;
    setPracticeTour(nextTour);
  }, []);

  const nextPracticeStep = useCallback(() => {
    movePracticeStep(1);
  }, [movePracticeStep]);

  const prevPracticeStep = useCallback(() => {
    movePracticeStep(-1);
  }, [movePracticeStep]);

  const exitPracticeTour = useCallback(() => {
    practiceTourRef.current = null;
    setPracticeTour(null);
    dispatch({ type: 'SET_HANDS_FREE', enabled: false });
    dispatch({ type: 'CLEAR_POINTER' });
    dispatch({ type: 'CLEAR_CONVERSATION' });
    dispatch({ type: 'SET_SPEAKING', speaking: false });
  }, []);

  const nextRequestId = useCallback(() => {
    requestIdCounterRef.current += 1;
    return requestIdCounterRef.current;
  }, []);

  const value = useMemo<FlowerGuideInternalApi>(
    () => ({
      registerScreen,
      setExternalProtectedView,
      registerFieldHandler,
      pointAt,
      openGuide,
      closeGuide,
      practiceTour,
      startPracticeTour,
      nextPracticeStep,
      prevPracticeStep,
      exitPracticeTour,
      state,
      preferences,
      setPreference,
      dispatch,
      reduceMotion,
      registerTargetRect,
      unregisterTargetRect,
      getTargetRect,
      targetRectsVersion,
      getFieldHandler,
      schedulePointerClear,
      nextRequestId,
    }),
    [
      registerScreen,
      setExternalProtectedView,
      registerFieldHandler,
      pointAt,
      openGuide,
      closeGuide,
      practiceTour,
      startPracticeTour,
      nextPracticeStep,
      prevPracticeStep,
      exitPracticeTour,
      state,
      preferences,
      setPreference,
      reduceMotion,
      registerTargetRect,
      unregisterTargetRect,
      getTargetRect,
      targetRectsVersion,
      getFieldHandler,
      schedulePointerClear,
      nextRequestId,
    ],
  );

  return (
    <FlowerGuideContext.Provider value={value}>
      {children}
    </FlowerGuideContext.Provider>
  );
};

export function useFlowerGuideInternal(): FlowerGuideInternalApi {
  const ctx = useContext(FlowerGuideContext);
  if (!ctx) {
    throw new Error('useFlowerGuide must be used within a FlowerGuideProvider');
  }
  return ctx;
}

export function useFlowerGuide(): FlowerGuidePublicApi {
  const {
    registerScreen,
    setExternalProtectedView,
    registerFieldHandler,
    pointAt,
    openGuide,
    closeGuide,
    practiceTour,
    startPracticeTour,
    nextPracticeStep,
    prevPracticeStep,
    exitPracticeTour,
    state,
    preferences,
    setPreference,
  } = useFlowerGuideInternal();

  return {
    registerScreen,
    setExternalProtectedView,
    registerFieldHandler,
    pointAt,
    openGuide,
    closeGuide,
    practiceTour,
    startPracticeTour,
    nextPracticeStep,
    prevPracticeStep,
    exitPracticeTour,
    state,
    preferences,
    setPreference,
  };
}
