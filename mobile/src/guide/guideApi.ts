import { getDefaultApiBaseUrl } from '../api/client';
import type { EnvMode } from '../theme/tokens';
import {
  GuideBackendResponseSchema,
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

  // Parse backend `actions` array: `highlight` -> pointerTargetId, `fill` -> suggestedFill
  if (parsed.actions && parsed.actions.length > 0) {
    for (const action of parsed.actions) {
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

  return {
    responseText,
    transcript: parsed.transcript ?? null,
    pointerTargetId,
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
  signal?: AbortSignal;
}

export async function askGuideAudio(params: AskGuideAudioParams): Promise<NormalizedGuideReply> {
  const baseUrl = (params.baseUrl || getDefaultApiBaseUrl()).replace(/\/$/, '');
  const normalizedUri = params.audioUri.startsWith('/')
    ? `file://${params.audioUri}`
    : params.audioUri;

  const formData = new FormData();
  formData.append('screen', params.screenId);
  formData.append('allowedTargets', JSON.stringify(params.allowedTargets));
  formData.append('allowedFields', JSON.stringify(params.allowedFields));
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
}
