import { getDefaultApiBaseUrl } from '../api/client';
import type { EnvMode } from '../theme/tokens';
import {
  GuideBackendResponseSchema,
  type GuideConversationTurn,
  type GuideScreenId,
  type GuideSource,
  type NormalizedGuideReply,
} from './types';

function mapSource(raw?: 'local' | 'server' | 'ollama' | 'local_fallback'): GuideSource {
  if (raw === 'local' || raw === 'ollama' || raw === 'local_fallback') {
    return raw;
  }
  if (raw === 'server') {
    return 'ollama';
  }
  return 'ollama';
}

export function normalizeGuidePayload(rawJson: unknown): NormalizedGuideReply {
  const parsed = GuideBackendResponseSchema.parse(rawJson);

  const responseText =
    parsed.responseText ??
    parsed.reply ??
    'No pude entender la respuesta. Puedes intentarlo de nuevo o usar una opción rápida.';

  let pointerTargetId = parsed.pointerTargetId ?? parsed.highlightTargetId ?? null;
  let navigateRoute = parsed.navigateRoute ?? null;

  let suggestedFill: { field: string; newValue: string } | null = null;
  if (parsed.pendingFill) {
    suggestedFill = {
      field: parsed.pendingFill.field,
      newValue: parsed.pendingFill.value,
    };
  } else if (parsed.suggestedFields) {
    const entries = Object.entries(parsed.suggestedFields);
    if (entries.length > 0 && entries[0]) {
      suggestedFill = {
        field: entries[0][0],
        newValue: entries[0][1],
      };
    }
  }

  // Parse backend `actions` array: `navigate` -> navigateRoute, `highlight` -> pointerTargetId, `fill` -> suggestedFill
  if (parsed.actions && parsed.actions.length > 0) {
    for (const action of parsed.actions) {
      if (action.type === 'navigate' && action.route && !navigateRoute) {
        navigateRoute = action.route;
      }
      if (action.type === 'highlight' && action.targetId && !pointerTargetId) {
        pointerTargetId = action.targetId;
      }
      if (action.type === 'fill' && action.fillFields && !suggestedFill) {
        const entries = Object.entries(action.fillFields);
        if (entries.length > 0 && entries[0]) {
          suggestedFill = {
            field: entries[0][0],
            newValue: entries[0][1],
          };
        }
      }
    }
  }

  const clarificationPrompt =
    parsed.clarificationPrompt ??
    parsed.clarificationQuestion ??
    (parsed.needsClarification ? '¿Puedes confirmar el dato exacto?' : null);

  const suggestedReplies = Array.isArray(parsed.suggestedReplies)
    ? parsed.suggestedReplies.filter((item) => typeof item === 'string' && item.trim().length > 0).slice(0, 4)
    : undefined;

  return {
    responseText,
    transcript: parsed.transcript ?? null,
    pointerTargetId,
    navigateRoute,
    suggestedReplies,
    suggestedFill,
    clarificationPrompt,
    source: mapSource(parsed.source),
  };
}

export interface AskGuideTextParams {
  baseUrl?: string;
  env: EnvMode;
  userId?: string;
  screenId: GuideScreenId;
  question: string;
  allowedTargets: string[];
  allowedFields: string[];
  history?: GuideConversationTurn[];
  practiceMode?: boolean;
  signal?: AbortSignal;
}

export async function askGuideText(params: AskGuideTextParams): Promise<NormalizedGuideReply> {
  const baseUrl = (params.baseUrl || getDefaultApiBaseUrl()).replace(/\/$/, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Env': params.env,
  };
  if (params.userId) {
    headers['X-User-Id'] = params.userId;
  }

  const response = await fetch(`${baseUrl}/guide/ask`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      text: params.question,
      screen: params.screenId,
      allowedTargets: params.allowedTargets,
      allowedFields: params.allowedFields,
      history: (params.history ?? []).slice(-6),
      practiceMode: params.practiceMode ?? params.env === 'practica',
    }),
    signal: params.signal,
  });

  if (!response.ok) {
    throw new Error(`Guide text request failed with HTTP ${response.status}`);
  }

  const json: unknown = await response.json();
  return normalizeGuidePayload(json);
}

export interface AskGuideAudioParams {
  baseUrl?: string;
  env: EnvMode;
  userId?: string;
  screenId: GuideScreenId;
  audioUri: string;
  allowedTargets: string[];
  allowedFields: string[];
  history?: GuideConversationTurn[];
  practiceMode?: boolean;
  signal?: AbortSignal;
}

export async function askGuideAudio(params: AskGuideAudioParams): Promise<NormalizedGuideReply> {
  const baseUrl = (params.baseUrl || getDefaultApiBaseUrl()).replace(/\/$/, '');
  const normalizedUri = params.audioUri.startsWith('/')
    ? `file://${params.audioUri}`
    : params.audioUri;
  const history = (params.history ?? []).slice(-6);
  const practiceMode = params.practiceMode ?? params.env === 'practica';

  let audioBase64 = '';
  try {
    const { File } = await import('expo-file-system');
    const file = new File(normalizedUri);
    audioBase64 = await file.base64();
  } catch (err) {
    console.warn('[guideApi] base64 read failed, falling back to FormData:', err);
  }

  try {
    if (audioBase64 && audioBase64.length > 0) {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Env': params.env,
      };
      if (params.userId) {
        headers['X-User-Id'] = params.userId;
      }

      const response = await fetch(`${baseUrl}/guide/ask`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          audioBase64,
          filename: 'clip.m4a',
          screen: params.screenId,
          history,
          practiceMode,
          allowedTargets: params.allowedTargets,
          allowedFields: params.allowedFields,
        }),
        signal: params.signal,
      });

      if (!response.ok) {
        throw new Error(`Guide audio request failed with HTTP ${response.status}`);
      }

      const json: unknown = await response.json();
      return normalizeGuidePayload(json);
    }

    const formData = new FormData();
    formData.append('screen', params.screenId);
    formData.append('allowedTargets', JSON.stringify(params.allowedTargets));
    formData.append('allowedFields', JSON.stringify(params.allowedFields));
    formData.append('history', JSON.stringify(history));
    formData.append('practiceMode', String(practiceMode));
    formData.append('audio', {
      uri: normalizedUri,
      name: 'clip.m4a',
      type: 'audio/mp4',
    } as unknown as Blob);

    const headers: Record<string, string> = {
      'X-Env': params.env,
    };
    if (params.userId) {
      headers['X-User-Id'] = params.userId;
    }

    const response = await fetch(`${baseUrl}/guide/ask`, {
      method: 'POST',
      headers,
      body: formData,
      signal: params.signal,
    });

    if (!response.ok) {
      throw new Error(`Guide audio request failed with HTTP ${response.status}`);
    }

    const json: unknown = await response.json();
    return normalizeGuidePayload(json);
  } catch (err) {
    console.warn('[guideApi] askGuideAudio failed:', err);
    throw err;
  }
}
