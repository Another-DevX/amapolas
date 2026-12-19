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
import { POINTER_DURATION_MS } from './GuideCursorOverlay';
import { guideReducer, initialGuideState, type GuideAction } from './guideReducer';
import { isForbiddenGuideTarget } from './safety';
import type { FieldHandler, GuideScreenId, GuideState, TargetRect } from './types';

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
  state: GuideState;
}

interface FlowerGuideInternalApi extends FlowerGuidePublicApi {
  dispatch: React.Dispatch<GuideAction>;
  reduceMotion: boolean;
  registerTargetRect: (targetId: string, rect: TargetRect) => void;
  unregisterTargetRect: (targetId: string) => void;
  getTargetRect: (targetId: string) => TargetRect | null;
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
  const [reduceMotion, setReduceMotion] = useState(false);

  const targetRectsRef = useRef<Map<string, TargetRect>>(new Map());
  const fieldHandlersRef = useRef<Map<string, FieldHandler>>(new Map());
  const pointerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestIdCounterRef = useRef<number>(0);

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (mounted) {
          setReduceMotion(Boolean(enabled));
        }
      })
      .catch(() => {
        // Ignore if unavailable on test environment
      });

    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (enabled) => {
        setReduceMotion(Boolean(enabled));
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
    targetRectsRef.current.set(trimmed, rect);
  }, []);

  const unregisterTargetRect = useCallback((targetId: string) => {
    targetRectsRef.current.delete(targetId.trim());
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

  const pointAt = useCallback(
    (targetId: string) => {
      if (isForbiddenGuideTarget(targetId)) {
        return;
      }
      dispatch({ type: 'SET_POINTER', targetId });
      schedulePointerClear();
    },
    [schedulePointerClear],
  );

  const openGuide = useCallback(() => {
    dispatch({ type: 'OPEN_GUIDE' });
  }, []);

  const closeGuide = useCallback(() => {
    dispatch({ type: 'CLOSE_GUIDE' });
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
      state,
      dispatch,
      reduceMotion,
      registerTargetRect,
      unregisterTargetRect,
      getTargetRect,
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
      state,
      reduceMotion,
      registerTargetRect,
      unregisterTargetRect,
      getTargetRect,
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
    state,
  } = useFlowerGuideInternal();

  return {
    registerScreen,
    setExternalProtectedView,
    registerFieldHandler,
    pointAt,
    openGuide,
    closeGuide,
    state,
  };
}
