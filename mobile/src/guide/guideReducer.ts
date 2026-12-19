import { filterAllowedFields, filterAllowedTargets, isForbiddenGuideTarget } from './safety';
import type {
  GuideScreenId,
  GuideSource,
  GuideState,
  PendingFill,
} from './types';

export const initialGuideState: GuideState = {
  isOpen: false,
  screenId: 'home',
  allowedTargets: [],
  allowedFields: [],
  isExternalProtectedView: false,
  status: 'idle',
  activePointerTargetId: null,
  latestRequestId: 0,
  responseText: null,
  transcript: null,
  clarificationPrompt: null,
  pendingFill: null,
  lastAppliedFill: null,
  source: 'local',
};

export type GuideAction =
  | { type: 'OPEN_GUIDE' }
  | { type: 'CLOSE_GUIDE' }
  | { type: 'TOGGLE_GUIDE' }
  | {
      type: 'REGISTER_SCREEN';
      screenId: GuideScreenId;
      allowedTargets: string[];
      allowedFields: string[];
    }
  | { type: 'SET_EXTERNAL_PROTECTED_VIEW'; hidden: boolean }
  | { type: 'START_RECORDING' }
  | { type: 'STOP_RECORDING' }
  | { type: 'START_REQUEST'; requestId?: number }
  | {
      type: 'RECEIVE_RESPONSE';
      requestId: number;
      responseText: string;
      transcript?: string | null;
      pointerTargetId?: string | null;
      clarificationPrompt?: string | null;
      pendingFill?: PendingFill | null;
      source: GuideSource;
    }
  | {
      type: 'REQUEST_ERROR';
      requestId: number;
      fallbackText: string;
      clarificationPrompt?: string | null;
    }
  | { type: 'SET_POINTER'; targetId: string | null }
  | { type: 'CLEAR_POINTER' }
  | { type: 'SET_SPEAKING'; speaking: boolean }
  | { type: 'APPLY_PENDING_FILL' }
  | { type: 'UNDO_LAST_FILL' }
  | { type: 'DISCARD_PENDING_FILL' }
  | { type: 'EDIT_PENDING_FILL'; newValue: string }
  | { type: 'RESET_FEEDBACK' };

function sanitizePointerTarget(
  targetId: string | null | undefined,
  allowedTargets: readonly string[],
): string | null {
  if (!targetId) {
    return null;
  }
  const trimmed = targetId.trim();
  if (!trimmed || isForbiddenGuideTarget(trimmed)) {
    return null;
  }
  if (!allowedTargets.includes(trimmed)) {
    return null;
  }
  return trimmed;
}

function sanitizePendingFill(
  fill: PendingFill | null | undefined,
  allowedFields: readonly string[],
): PendingFill | null {
  if (!fill) {
    return null;
  }
  const field = fill.field.trim();
  if (!field || isForbiddenGuideTarget(field)) {
    return null;
  }
  if (!allowedFields.includes(field)) {
    return null;
  }
  return {
    field,
    newValue: fill.newValue,
    previousValue: fill.previousValue,
  };
}

export function guideReducer(state: GuideState, action: GuideAction): GuideState {
  switch (action.type) {
    case 'OPEN_GUIDE': {
      if (state.isExternalProtectedView) {
        return state;
      }
      return { ...state, isOpen: true };
    }

    case 'CLOSE_GUIDE': {
      return {
        ...state,
        isOpen: false,
        status: state.status === 'recording' ? 'idle' : state.status,
      };
    }

    case 'TOGGLE_GUIDE': {
      if (state.isExternalProtectedView) {
        return { ...state, isOpen: false };
      }
      return { ...state, isOpen: !state.isOpen };
    }

    case 'REGISTER_SCREEN': {
      const safeTargets = filterAllowedTargets(action.allowedTargets);
      const safeFields = filterAllowedFields(action.allowedFields);
      const screenChanged = state.screenId !== action.screenId;
      return {
        ...state,
        screenId: action.screenId,
        allowedTargets: safeTargets,
        allowedFields: safeFields,
        activePointerTargetId:
          state.activePointerTargetId && safeTargets.includes(state.activePointerTargetId)
            ? state.activePointerTargetId
            : null,
        pendingFill: screenChanged ? null : sanitizePendingFill(state.pendingFill, safeFields),
        lastAppliedFill: screenChanged ? null : state.lastAppliedFill,
      };
    }

    case 'SET_EXTERNAL_PROTECTED_VIEW': {
      if (action.hidden) {
        return {
          ...state,
          isExternalProtectedView: true,
          isOpen: false,
          activePointerTargetId: null,
          status: 'idle',
        };
      }
      return {
        ...state,
        isExternalProtectedView: false,
      };
    }

    case 'START_RECORDING': {
      if (state.isExternalProtectedView) {
        return state;
      }
      return {
        ...state,
        status: 'recording',
        clarificationPrompt: null,
      };
    }

    case 'STOP_RECORDING': {
      return {
        ...state,
        status: state.status === 'recording' ? 'idle' : state.status,
      };
    }

    case 'START_REQUEST': {
      const nextRequestId =
        typeof action.requestId === 'number' && action.requestId > state.latestRequestId
          ? action.requestId
          : state.latestRequestId + 1;
      return {
        ...state,
        latestRequestId: nextRequestId,
        status: 'thinking',
        clarificationPrompt: null,
      };
    }

    case 'RECEIVE_RESPONSE': {
      // Ignore stale / late responses (SPEC.md: "ignorar respuestas tardías")
      if (action.requestId !== state.latestRequestId) {
        return state;
      }
      const safePointer = sanitizePointerTarget(action.pointerTargetId, state.allowedTargets);
      const safeFill = sanitizePendingFill(action.pendingFill, state.allowedFields);
      return {
        ...state,
        status: 'idle',
        responseText: action.responseText,
        transcript: action.transcript ?? state.transcript,
        activePointerTargetId: safePointer,
        clarificationPrompt: action.clarificationPrompt ?? null,
        pendingFill: safeFill,
        source: action.source,
      };
    }

    case 'REQUEST_ERROR': {
      if (action.requestId !== state.latestRequestId) {
        return state;
      }
      return {
        ...state,
        status: 'error',
        responseText: action.fallbackText,
        clarificationPrompt: action.clarificationPrompt ?? null,
        source: 'local_fallback',
      };
    }

    case 'SET_POINTER': {
      if (state.isExternalProtectedView) {
        return { ...state, activePointerTargetId: null };
      }
      const safePointer = sanitizePointerTarget(action.targetId, state.allowedTargets);
      return {
        ...state,
        activePointerTargetId: safePointer,
      };
    }

    case 'CLEAR_POINTER': {
      return {
        ...state,
        activePointerTargetId: null,
      };
    }

    case 'SET_SPEAKING': {
      return {
        ...state,
        status: action.speaking
          ? 'speaking'
          : state.status === 'speaking'
            ? 'idle'
            : state.status,
      };
    }

    case 'APPLY_PENDING_FILL': {
      if (!state.pendingFill) {
        return state;
      }
      const safeFill = sanitizePendingFill(state.pendingFill, state.allowedFields);
      if (!safeFill) {
        return { ...state, pendingFill: null };
      }
      return {
        ...state,
        pendingFill: null,
        lastAppliedFill: safeFill,
      };
    }

    case 'UNDO_LAST_FILL': {
      if (!state.lastAppliedFill) {
        return state;
      }
      return {
        ...state,
        lastAppliedFill: null,
      };
    }

    case 'DISCARD_PENDING_FILL': {
      return {
        ...state,
        pendingFill: null,
      };
    }

    case 'EDIT_PENDING_FILL': {
      if (!state.pendingFill) {
        return state;
      }
      return {
        ...state,
        pendingFill: {
          ...state.pendingFill,
          newValue: action.newValue,
        },
      };
    }

    case 'RESET_FEEDBACK': {
      return {
        ...state,
        responseText: null,
        transcript: null,
        clarificationPrompt: null,
        pendingFill: null,
        activePointerTargetId: null,
        status: 'idle',
      };
    }

    default:
      return state;
  }
}
